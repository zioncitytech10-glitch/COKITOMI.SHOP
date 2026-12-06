-- COKITOMI.SHOP — Master Production Readiness, RLS, Index & OAuth State Hardening
-- 100% additive and non-destructive migration.

-- 1. Persistent Single-Use OAuth State Nonces (survives Render cold-start restarts)
create table if not exists public.oauth_states (
  nonce text primary key check (nonce ~ '^[0-9a-f]{32}$'),
  provider varchar(40) not null check (provider ~ '^[a-z0-9_-]{2,40}$'),
  admin_id uuid not null references auth.users(id) on delete cascade,
  expires_at timestamptz not null,
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists oauth_states_expires_idx
  on public.oauth_states(expires_at)
  where consumed_at is null;
create index if not exists oauth_states_admin_id_idx
  on public.oauth_states(admin_id);

alter table public.oauth_states enable row level security;
revoke all on table public.oauth_states from public, anon, authenticated;
grant all on table public.oauth_states to service_role;

create or replace function public.consume_oauth_state(
  p_nonce text,
  p_provider text default 'aliexpress'
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_row public.oauth_states%rowtype;
begin
  update public.oauth_states
    set consumed_at = now()
    where nonce = p_nonce
      and provider = coalesce(p_provider, 'aliexpress')
      and consumed_at is null
      and expires_at > now()
    returning * into v_row;

  if not found then
    return null;
  end if;

  return jsonb_build_object(
    'nonce', v_row.nonce,
    'provider', v_row.provider,
    'admin_id', v_row.admin_id,
    'expires_at', v_row.expires_at
  );
end;
$$;

revoke all on function public.consume_oauth_state(text, text) from public, anon, authenticated;
grant execute on function public.consume_oauth_state(text, text) to service_role;

-- 2. Optimize RLS policies in-place via ALTER POLICY to use (select auth.uid())
alter policy "Customers can read own profile"
  on public.customer_profiles
  using ((select auth.uid()) = id);

alter policy "Customers can insert own profile"
  on public.customer_profiles
  with check ((select auth.uid()) = id);

alter policy "Customers can update own profile"
  on public.customer_profiles
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

alter policy "Customers can read own orders"
  on public.orders
  using ((select auth.uid()) = user_id);

alter policy "Customers can read own order items"
  on public.order_items
  using (
    exists (
      select 1
      from public.orders
      where orders.id = order_items.order_id
        and orders.user_id = (select auth.uid())
    )
  );

-- 3. Explicit deny-all RLS policies for server-only tables (clears rls_enabled_no_policy lints)
do $$
declare
  t text;
begin
  foreach t in array array[
    'checkout_sessions',
    'discount_codes',
    'inventory_reservations',
    'payment_events',
    'product_recommendations',
    'security_audit_logs',
    'supplier_connections',
    'oauth_states'
  ] loop
    if not exists (
      select 1 from pg_policies
      where schemaname = 'public' and tablename = t and policyname = 'Deny client access'
    ) then
      execute format(
        'create policy "Deny client access" on public.%I as restrictive for all to anon, authenticated using (false) with check (false)',
        t
      );
    end if;
  end loop;
end;
$$;

-- 4. Covering indexes on foreign keys (clears unindexed_foreign_keys advisor findings)
create index if not exists checkout_sessions_order_id_idx
  on public.checkout_sessions(order_id);
create index if not exists checkout_sessions_user_id_idx
  on public.checkout_sessions(user_id);
create index if not exists inventory_reservations_checkout_session_id_idx
  on public.inventory_reservations(checkout_session_id);
create index if not exists order_items_product_id_idx
  on public.order_items(product_id);
create index if not exists payment_events_order_id_idx
  on public.payment_events(order_id);
create index if not exists product_recommendations_reviewer_id_idx
  on public.product_recommendations(reviewer_id);
create index if not exists security_audit_logs_actor_id_idx
  on public.security_audit_logs(actor_id);
create index if not exists security_audit_logs_order_id_idx
  on public.security_audit_logs(order_id);
create index if not exists supplier_connections_updated_by_idx
  on public.supplier_connections(updated_by);

-- 5. Harden checkout session & order commit RPCs (session expiry + block enforcement)
create or replace function public.create_checkout_session_with_reservations(
  p_user_id uuid,
  p_email text,
  p_currency text,
  p_items jsonb,
  p_shipping_name text,
  p_shipping_address jsonb,
  p_discount_code text,
  p_subtotal numeric,
  p_discount_total numeric,
  p_shipping_total numeric,
  p_tax_total numeric,
  p_total numeric,
  p_quote_hash text,
  p_fraud_score integer,
  p_fraud_decision text,
  p_fraud_reasons jsonb,
  p_ttl_minutes integer default 20
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_expires timestamptz := now() + make_interval(mins => greatest(5, least(coalesce(p_ttl_minutes, 20), 60)));
  v_session public.checkout_sessions%rowtype;
  v_item jsonb;
  v_product public.products%rowtype;
  v_reserved integer;
  v_qty integer;
  v_pid bigint;
begin
  if coalesce(p_fraud_decision, 'allow') = 'block' then
    raise exception 'Checkout blocked by FraudMonitor' using errcode = '22023';
  end if;

  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Checkout items are required' using errcode = '22023';
  end if;

  update public.inventory_reservations
    set status = 'expired', updated_at = now()
    where status = 'active' and expires_at <= now();

  update public.checkout_sessions
    set status = 'expired', updated_at = now()
    where status in ('open', 'payment_pending') and expires_at <= now();

  for v_item in
    select value from jsonb_array_elements(p_items)
    order by (value->>'product_id')::bigint asc
  loop
    v_pid := (v_item->>'product_id')::bigint;
    v_qty := (v_item->>'quantity')::integer;
    if v_pid is null or v_qty is null or v_qty < 1 then
      raise exception 'Invalid checkout item quantity' using errcode = '22023';
    end if;

    select * into v_product from public.products where id = v_pid for update;
    if not found or v_product.is_active is not true then
      raise exception 'One or more products are no longer available' using errcode = '22023';
    end if;

    if v_product.stock_quantity is not null then
      select coalesce(sum(quantity), 0) into v_reserved
        from public.inventory_reservations
        where product_id = v_pid and status = 'active' and expires_at > now();
      if (v_product.stock_quantity - v_reserved) < v_qty then
        raise exception 'Insufficient stock for %', v_product.name using errcode = '23514';
      end if;
    end if;
  end loop;

  insert into public.checkout_sessions (
    user_id, email, currency, items, shipping_name, shipping_address,
    discount_code, subtotal, discount_total, shipping_total, tax_total, total,
    quote_hash, fraud_score, fraud_decision, fraud_reasons, status, expires_at
  ) values (
    p_user_id, p_email, coalesce(p_currency, 'USD'), p_items, p_shipping_name, coalesce(p_shipping_address, '{}'::jsonb),
    p_discount_code, p_subtotal, p_discount_total, p_shipping_total, p_tax_total, p_total,
    p_quote_hash, coalesce(p_fraud_score, 0), coalesce(p_fraud_decision, 'allow'), coalesce(p_fraud_reasons, '[]'::jsonb),
    'open', v_expires
  ) returning * into v_session;

  for v_item in select value from jsonb_array_elements(p_items) loop
    v_pid := (v_item->>'product_id')::bigint;
    v_qty := (v_item->>'quantity')::integer;
    select * into v_product from public.products where id = v_pid;
    if v_product.stock_quantity is not null then
      insert into public.inventory_reservations (checkout_session_id, product_id, quantity, status, expires_at)
      values (v_session.id, v_pid, v_qty, 'active', v_expires);
    end if;
  end loop;

  return to_jsonb(v_session);
end;
$$;

create or replace function public.commit_paid_order_from_session(
  p_session_id uuid,
  p_payment_provider text,
  p_payment_reference text,
  p_amount_paid numeric,
  p_currency text,
  p_order_number text
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_session public.checkout_sessions%rowtype;
  v_existing_order public.orders%rowtype;
  v_order public.orders%rowtype;
  v_item jsonb;
  v_pid bigint;
  v_qty integer;
  v_product public.products%rowtype;
begin
  if p_payment_reference is null or length(trim(p_payment_reference)) = 0 then
    raise exception 'Verified payment reference is required' using errcode = '22023';
  end if;

  select * into v_existing_order from public.orders where payment_reference = p_payment_reference;
  if found then
    return to_jsonb(v_existing_order);
  end if;

  select * into v_session from public.checkout_sessions where id = p_session_id for update;
  if not found then
    raise exception 'Checkout session not found' using errcode = '22023';
  end if;

  if v_session.order_id is not null then
    select * into v_existing_order from public.orders where id = v_session.order_id;
    if found then return to_jsonb(v_existing_order); end if;
  end if;

  if v_session.status = 'cancelled' or v_session.fraud_decision = 'block' then
    raise exception 'Checkout session cannot be committed' using errcode = '22023';
  end if;

  if upper(coalesce(p_currency, '')) <> upper(trim(v_session.currency)) then
    raise exception 'Payment currency mismatch' using errcode = '22023';
  end if;

  if abs(coalesce(p_amount_paid, -1) - v_session.total) > 0.01 then
    raise exception 'Paid amount does not match authoritative PriceGuard total' using errcode = '22023';
  end if;

  for v_item in
    select value from jsonb_array_elements(v_session.items)
    order by (value->>'product_id')::bigint asc
  loop
    v_pid := (v_item->>'product_id')::bigint;
    v_qty := (v_item->>'quantity')::integer;
    select * into v_product from public.products where id = v_pid for update;
    if found and v_product.stock_quantity is not null then
      if v_product.stock_quantity < v_qty then
        raise exception 'Insufficient stock at order commit for %', v_product.name using errcode = '23514';
      end if;
      update public.products
        set stock_quantity = stock_quantity - v_qty, updated_at = now()
        where id = v_pid;
    end if;
  end loop;

  if v_session.discount_code is not null then
    update public.discount_codes
      set uses_count = uses_count + 1, updated_at = now()
      where code = v_session.discount_code;
  end if;

  insert into public.orders (
    user_id, order_number, email, status, currency,
    subtotal, discount_code, discount_total, shipping_total, tax_total, total,
    shipping_name, shipping_address, payment_provider, payment_reference,
    fraud_score, fraud_decision, idempotency_key
  ) values (
    v_session.user_id, p_order_number, v_session.email, 'paid', v_session.currency,
    v_session.subtotal, v_session.discount_code, v_session.discount_total, v_session.shipping_total, v_session.tax_total, v_session.total,
    v_session.shipping_name, v_session.shipping_address, p_payment_provider, p_payment_reference,
    v_session.fraud_score, v_session.fraud_decision, 'sess:' || v_session.id::text
  ) returning * into v_order;

  for v_item in select value from jsonb_array_elements(v_session.items) loop
    insert into public.order_items (
      order_id, product_id, product_name, supplier_product_id, variant_id,
      quantity, unit_price, line_total
    ) values (
      v_order.id,
      (v_item->>'product_id')::bigint,
      coalesce(v_item->>'product_name', 'COKITOMI Gift'),
      nullif(v_item->>'supplier_product_id', ''),
      nullif(v_item->>'variant_id', ''),
      (v_item->>'quantity')::integer,
      (v_item->>'unit_price')::numeric,
      (v_item->>'line_total')::numeric
    );
  end loop;

  update public.inventory_reservations
    set status = 'committed', updated_at = now()
    where checkout_session_id = v_session.id and status = 'active';

  update public.checkout_sessions
    set status = 'completed', order_id = v_order.id, payment_provider = p_payment_provider, updated_at = now()
    where id = v_session.id;

  return to_jsonb(v_order);
end;
$$;

revoke all on function public.create_checkout_session_with_reservations(uuid, text, text, jsonb, text, jsonb, text, numeric, numeric, numeric, numeric, numeric, text, integer, text, jsonb, integer) from public, anon, authenticated;
grant execute on function public.create_checkout_session_with_reservations(uuid, text, text, jsonb, text, jsonb, text, numeric, numeric, numeric, numeric, numeric, text, integer, text, jsonb, integer) to service_role;

revoke all on function public.commit_paid_order_from_session(uuid, text, text, numeric, text, text) from public, anon, authenticated;
grant execute on function public.commit_paid_order_from_session(uuid, text, text, numeric, text, text) to service_role;
