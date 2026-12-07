-- Restore missing table & sequence grants for service_role (and per-user authenticated tables)
-- Fixes PostgreSQL 42501 permission denied on orders, order_items, customer_profiles,
-- marketing_connections, marketing_campaign_snapshots, and business_expenses.

grant select, insert, update, delete on table public.orders to service_role;
grant select, insert, update, delete on table public.order_items to service_role;
grant select, insert, update, delete on table public.customer_profiles to service_role;
grant select, insert, update, delete on table public.marketing_connections to service_role;
grant select, insert, update, delete on table public.marketing_campaign_snapshots to service_role;
grant select, insert, update, delete on table public.business_expenses to service_role;

grant usage, select on all sequences in schema public to service_role;

alter default privileges in schema public grant select, insert, update, delete on tables to service_role;
alter default privileges in schema public grant usage, select on sequences to service_role;

-- Allow authenticated customers to read/update their own RLS-protected records
grant select, insert, update on table public.customer_profiles to authenticated;
grant select on table public.orders to authenticated;
grant select on table public.order_items to authenticated;
