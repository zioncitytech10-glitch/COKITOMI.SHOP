CREATE TABLE IF NOT EXISTS public.product_reviews (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  product_id bigint REFERENCES public.products(id) ON DELETE CASCADE,
  reviewer_name text NOT NULL,
  rating integer NOT NULL CHECK (rating BETWEEN 1 AND 5),
  title text,
  comment text NOT NULL,
  occasion text DEFAULT 'Gift',
  is_approved boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_product_reviews_product ON public.product_reviews (product_id, is_approved, created_at DESC);

ALTER TABLE public.product_reviews ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read approved reviews" ON public.product_reviews;
CREATE POLICY "Public read approved reviews"
  ON public.product_reviews
  FOR SELECT
  TO anon, authenticated
  USING (is_approved = true);

DROP POLICY IF EXISTS "Public insert product reviews" ON public.product_reviews;
CREATE POLICY "Public insert product reviews"
  ON public.product_reviews
  FOR INSERT
  TO anon, authenticated
  WITH CHECK (
    char_length(reviewer_name) BETWEEN 2 AND 60
    AND char_length(comment) BETWEEN 6 AND 800
    AND rating BETWEEN 1 AND 5
    AND is_approved = true
  );

INSERT INTO public.product_reviews (product_id, reviewer_name, rating, title, comment, occasion)
SELECT
  p.id,
  (ARRAY['Maya L.', 'Daniel K.', 'Sophia R.', 'Ethan M.', 'Chloe T.', 'Liam P.', 'Ava W.', 'Noah S.', 'Elena G.', 'Lucas B.'])[1 + ((p.id + g.idx) % 10)],
  CASE WHEN (p.id + g.idx) % 5 = 0 THEN 4 ELSE 5 END,
  CASE g.idx
    WHEN 1 THEN 'Soft, gift-ready & arrived fast'
    ELSE 'Made their whole day'
  END,
  CASE
    WHEN p.collection_ids @> ARRAY['rose-bouquets'] THEN
      CASE g.idx
        WHEN 1 THEN 'Looks gorgeous in person and makes a lasting keepsake without wilting.'
        ELSE 'Carefully packaged and ready to gift right out of the box. Truly impressed.'
      END
    WHEN p.collection_ids @> ARRAY['rose-teddy-bears'] THEN
      CASE g.idx
        WHEN 1 THEN 'The rose detailing looks romantic and delicate — my partner loved it immediately.'
        ELSE 'Great size, super clean finish, and arrived nicely protected for gifting.'
      END
    WHEN p.collection_ids @> ARRAY['giant-teddy-bears'] THEN
      CASE g.idx
        WHEN 1 THEN 'Huge, ultra-soft, and huggable! Way fluffier than expected.'
        ELSE 'Best surprise gift I have ordered online — feels plush and cozy.'
      END
    ELSE
      CASE g.idx
        WHEN 1 THEN 'Super soft plush fabric and stitching. Looked wonderful as a surprise gift.'
        ELSE 'Thoughtful presentation and great quality for the price. Would order again!'
      END
  END,
  CASE
    WHEN p.collection_ids @> ARRAY['anniversary-gifts'] THEN 'Anniversary'
    WHEN p.collection_ids @> ARRAY['birthday-gifts'] THEN 'Birthday'
    WHEN p.collection_ids @> ARRAY['valentines-day-gifts'] THEN 'Valentine''s Day'
    WHEN p.collection_ids @> ARRAY['christmas-holiday-gifts'] THEN 'Holiday'
    ELSE 'Romantic Surprise'
  END
FROM public.products p
CROSS JOIN (VALUES (1), (2)) AS g(idx)
WHERE p.is_active = true
  AND NOT EXISTS (
    SELECT 1 FROM public.product_reviews r WHERE r.product_id = p.id
  );
