-- Additive multi-supplier migration for AliExpress Open Platform integration.
-- Preserves all historical CJdropshipping products, recommendations, orders, and customers.
-- DO NOT run in production without explicit review and approval.

-- 1. Extend product_recommendations with canonical supplier columns while keeping cj_product_id intact.
alter table public.product_recommendations
  add column if not exists supplier varchar(40) not null default 'CJdropshipping',
  add column if not exists supplier_product_id text,
  add column if not exists supplier_variant_id text;

-- Allow unverified economics to remain explicitly NULL in the database.
alter table public.product_recommendations
  alter column suggested_retail_price drop not null,
  alter column suggested_retail_price drop default,
  alter column estimated_landed_cost drop not null,
  alter column estimated_landed_cost drop default,
  alter column estimated_profit drop not null,
  alter column estimated_profit drop default,
  alter column estimated_margin drop not null,
  alter column estimated_margin drop default;

-- Backfill canonical supplier_product_id / supplier_variant_id for existing CJ rows without altering statuses.
update public.product_recommendations
set
  supplier = coalesce(nullif(supplier_data->>'supplier', ''), supplier, 'CJdropshipping'),
  supplier_product_id = coalesce(supplier_product_id, cj_product_id),
  supplier_variant_id = coalesce(supplier_variant_id, cj_variant_id)
where supplier_product_id is null;

create unique index if not exists product_recommendations_supplier_product_uidx
  on public.product_recommendations(supplier, supplier_product_id)
  where supplier_product_id is not null;

create index if not exists product_recommendations_supplier_queue_idx
  on public.product_recommendations(supplier, status, commercial_score desc, researched_at desc)
  where deleted_at is null;

-- 2. Private, server-only encrypted OAuth token store for supplier integrations (AliExpress).
create table if not exists public.supplier_connections (
  provider varchar(40) primary key check (provider ~ '^[a-z0-9_-]{2,40}$'),
  account_id text,
  seller_id text,
  user_nick text,
  access_token_ciphertext text not null,
  refresh_token_ciphertext text,
  access_expires_at timestamptz not null,
  refresh_expires_at timestamptz,
  scopes jsonb not null default '[]'::jsonb,
  metadata jsonb not null default '{}'::jsonb,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.supplier_connections enable row level security;
revoke all on table public.supplier_connections from public, anon, authenticated;
grant all on table public.supplier_connections to service_role;

-- 3. Upgrade publish_product_recommendation to support both AliExpress and CJdropshipping
-- while preserving all existing duplicate, approval, HTTPS image, and verified-inventory guards.
create or replace function public.publish_product_recommendation(
  p_recommendation_id uuid,
  p_slug text,
  p_price numeric,
  p_collection_ids text[] default '{}'
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  rec public.product_recommendations%rowtype;
  product_row public.products%rowtype;
  v_supplier varchar(40);
  v_supplier_product_id text;
begin
  if p_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or length(p_slug) > 180 then
    raise exception 'Invalid product slug' using errcode = '22023';
  end if;
  if p_price is null or p_price <= 0 or p_price > 1000000 then
    raise exception 'Invalid retail price' using errcode = '22023';
  end if;
  if p_collection_ids is null then p_collection_ids := '{}'; end if;

  select * into rec from public.product_recommendations where id = p_recommendation_id for update;
  if not found then return null; end if;
  if rec.deleted_at is not null then
    raise exception 'Trashed recommendation cannot be published' using errcode = '22023';
  end if;
  if rec.status <> 'approved' then
    raise exception 'Recommendation must be approved before publishing' using errcode = '22023';
  end if;

  if rec.published_product_id is not null then
    update public.products set is_active = true, updated_at = now()
      where id = rec.published_product_id returning * into product_row;
    return to_jsonb(product_row);
  end if;

  if rec.image_url is null or rec.image_url !~ '^https://' then
    raise exception 'Recommendation has no verified HTTPS product image' using errcode = '22023';
  end if;

  v_supplier := left(coalesce(nullif(rec.supplier_data->>'supplier', ''), nullif(rec.supplier, ''), 'CJdropshipping'), 40);
  v_supplier_product_id := coalesce(nullif(rec.supplier_product_id, ''), nullif(rec.supplier_data->>'supplier_product_id', ''), rec.cj_product_id);

  -- Idempotent duplicate guard: link to an existing supplier product without overwriting it.
  select * into product_row from public.products
    where supplier_product_id = v_supplier_product_id for update;
  if found then
    if product_row.is_active is not true then
      raise exception 'An inactive catalogue product with this supplier ID already exists' using errcode = '23505';
    end if;
    update public.product_recommendations
      set published_product_id = product_row.id, published_at = coalesce(published_at, now()), updated_at = now()
      where id = p_recommendation_id returning * into rec;
    return to_jsonb(product_row);
  end if;

  insert into public.products (
    supplier, supplier_product_id, slug, name, description, detail_description, price, currency,
    image_url, gallery_urls, collection_ids, stock_quantity, is_active
  ) values (
    v_supplier, v_supplier_product_id, p_slug, rec.title, rec.description, rec.description,
    p_price, 'USD', rec.image_url,
    array(select item.value from jsonb_array_elements_text(case when jsonb_typeof(rec.gallery) = 'array' then rec.gallery else '[]'::jsonb end) as item(value) where item.value ~ '^https?://'),
    p_collection_ids,
    case
      when jsonb_typeof(rec.supplier_data->'inventory_verified') = 'boolean'
        and rec.supplier_data->'inventory_verified' = 'true'::jsonb
      then rec.inventory
      else null
    end,
    true
  ) returning * into product_row;

  update public.product_recommendations
    set published_product_id = product_row.id, published_at = now(), updated_at = now()
    where id = p_recommendation_id;
  return to_jsonb(product_row);
end;
$$;

revoke all on function public.publish_product_recommendation(uuid, text, numeric, text[]) from public, anon, authenticated;
grant execute on function public.publish_product_recommendation(uuid, text, numeric, text[]) to service_role;

-- ROLLBACK PROCEDURE (manual, non-destructive to products/orders):
-- 1. Re-run 202611150002_stage2_product_management.sql to restore CJ-only publish_product_recommendation if needed.
-- 2. drop table if exists public.supplier_connections;
-- 3. drop index if exists public.product_recommendations_supplier_queue_idx;
-- 4. drop index if exists public.product_recommendations_supplier_product_uidx;
-- 5. alter table public.product_recommendations drop column if exists supplier_variant_id, drop column if exists supplier_product_id, drop column if exists supplier;
