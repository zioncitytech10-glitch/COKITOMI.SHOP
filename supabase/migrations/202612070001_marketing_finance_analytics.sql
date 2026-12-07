-- Additive migration for COKITOMI Marketing Centre, Finance Expense Ledger & Analytics.
-- Zero destructive statements; all tables are server-only via RLS Deny client access policies.

create table if not exists public.marketing_connections (
  provider varchar(32) primary key check (provider in ('meta', 'tiktok')),
  account_id text,
  account_name text,
  business_id text,
  business_name text,
  access_token_ciphertext text not null,
  refresh_token_ciphertext text,
  access_expires_at timestamptz,
  refresh_expires_at timestamptz,
  scopes jsonb not null default '[]'::jsonb,
  assets jsonb not null default '{}'::jsonb,
  write_enabled boolean not null default false,
  updated_by uuid references auth.users(id) on delete set null,
  connected_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.marketing_campaign_snapshots (
  id bigserial primary key,
  provider varchar(32) not null check (provider in ('meta', 'tiktok')),
  account_id text not null,
  campaign_id text not null,
  campaign_name text not null,
  campaign_status text,
  stat_date date not null,
  currency char(3) not null default 'USD',
  spend numeric(12,2) not null default 0,
  impressions bigint not null default 0,
  reach bigint,
  clicks bigint not null default 0,
  ctr numeric(8,4),
  cpc numeric(12,4),
  cpm numeric(12,4),
  video_views bigint,
  conversions numeric(12,2) not null default 0,
  cost_per_conversion numeric(12,4),
  conversion_value numeric(12,2) not null default 0,
  roas numeric(10,4),
  raw_metrics jsonb not null default '{}'::jsonb,
  synced_at timestamptz not null default now(),
  unique (provider, account_id, campaign_id, stat_date)
);

create index if not exists idx_marketing_snapshots_date_provider
  on public.marketing_campaign_snapshots (stat_date desc, provider);

create table if not exists public.business_expenses (
  id bigserial primary key,
  expense_date date not null,
  category varchar(32) not null check (category in ('supplier', 'shipping', 'advertising', 'payment_fee', 'operating', 'refund_adjustment')),
  description text not null,
  amount numeric(12,2) not null check (amount > 0),
  currency char(3) not null default 'USD',
  reference text,
  provider text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists idx_business_expenses_date_cat
  on public.business_expenses (expense_date desc, category);

create index if not exists idx_marketing_connections_updated_by
  on public.marketing_connections (updated_by);

create index if not exists idx_business_expenses_created_by
  on public.business_expenses (created_by);

alter table public.marketing_connections enable row level security;
alter table public.marketing_campaign_snapshots enable row level security;
alter table public.business_expenses enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'marketing_connections' and policyname = 'Deny client access'
  ) then
    create policy "Deny client access" on public.marketing_connections as restrictive for all to public using (false) with check (false);
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'marketing_campaign_snapshots' and policyname = 'Deny client access'
  ) then
    create policy "Deny client access" on public.marketing_campaign_snapshots as restrictive for all to public using (false) with check (false);
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'business_expenses' and policyname = 'Deny client access'
  ) then
    create policy "Deny client access" on public.business_expenses as restrictive for all to public using (false) with check (false);
  end if;
end $$;
