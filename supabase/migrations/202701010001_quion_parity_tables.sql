-- QuionHomes Parity Tables: Payment UIDs, Refund Claims, Abandoned Checkouts, Store Settings, Collections & Team

CREATE TABLE IF NOT EXISTS public.refund_claims (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_number text NOT NULL,
  email text NOT NULL,
  reason text NOT NULL,
  eligibility text NOT NULL DEFAULT 'review' CHECK (eligibility IN ('eligible', 'review', 'ineligible')),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  amount numeric(10,2) DEFAULT 0,
  stripe_refund_id text,
  admin_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.abandoned_checkouts (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  session_id text NOT NULL UNIQUE,
  email text NOT NULL,
  customer_name text,
  items jsonb NOT NULL DEFAULT '[]'::jsonb,
  subtotal numeric(10,2) NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'notified', 'recovered')),
  notified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.store_settings (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  brand_name text NOT NULL DEFAULT 'COKITOMI.SHOP',
  announcement_enabled boolean NOT NULL DEFAULT true,
  announcement_text text NOT NULL DEFAULT 'A little joy, delivered to your door ♡ Thoughtful gifts for every occasion',
  hero_title text NOT NULL DEFAULT 'Gifts that make you smile.',
  hero_subtitle text NOT NULL DEFAULT 'Thoughtful teddy bears, preserved rose bouquets, and keepsakes.',
  free_shipping_threshold numeric(10,2) NOT NULL DEFAULT 75.00,
  delivery_window text NOT NULL DEFAULT '7–14 business days (US)',
  support_email text NOT NULL DEFAULT 'support@cokitomi.shop',
  support_phone text DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.store_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.store_collections (
  id text PRIMARY KEY,
  name text NOT NULL,
  description text DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.admin_team_members (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email text NOT NULL UNIQUE,
  role text NOT NULL DEFAULT 'developer',
  permissions jsonb NOT NULL DEFAULT '["store_editor","products","orders","analytics","checkout_alerts","customers"]'::jsonb,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.refund_claims ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.abandoned_checkouts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.store_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.store_collections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_team_members ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read store settings" ON public.store_settings;
CREATE POLICY "Public read store settings" ON public.store_settings FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "Public read store collections" ON public.store_collections;
CREATE POLICY "Public read store collections" ON public.store_collections FOR SELECT TO anon, authenticated USING (true);
