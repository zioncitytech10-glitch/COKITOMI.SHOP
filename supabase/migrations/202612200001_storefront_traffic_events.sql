-- First-party, cookie-free storefront web traffic events (privacy-safe: no IPs or PII)
CREATE TABLE IF NOT EXISTS public.storefront_traffic_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  session_id text NOT NULL,
  event_type text NOT NULL CHECK (event_type IN ('page_view', 'add_to_bag', 'checkout_start')),
  page_path text NOT NULL DEFAULT '/',
  device_type text NOT NULL DEFAULT 'desktop' CHECK (device_type IN ('mobile', 'desktop', 'tablet', 'agentic', 'other')),
  channel text NOT NULL DEFAULT 'direct',
  country text DEFAULT 'Unknown',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_traffic_created_at ON public.storefront_traffic_events (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_traffic_session_id ON public.storefront_traffic_events (session_id);

ALTER TABLE public.storefront_traffic_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public storefront traffic insert" ON public.storefront_traffic_events;
CREATE POLICY "Allow public storefront traffic insert"
  ON public.storefront_traffic_events
  FOR INSERT
  TO anon, authenticated
  WITH CHECK (
    char_length(session_id) BETWEEN 8 AND 80
    AND char_length(page_path) BETWEEN 1 AND 200
  );
