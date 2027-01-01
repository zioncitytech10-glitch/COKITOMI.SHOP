-- COKITOMI.SHOP High-Demand Luxury Catalogue (100 Unique Products: 10 per Collection)
-- Deletes all previous products and installs 100 unique, non-overlapping products.

begin;

alter table public.products
  add column if not exists detail_description text;

delete from public.products;

insert into public.products (
  slug,
  name,
  description,
  detail_description,
  price,
  currency,
  image_url,
  gallery_urls,
  collection_ids,
  stock_quantity,
  is_active
)
values
  -- =========================================================================
  -- 1. BEST SELLERS (best-sellers) - 10 products
  -- =========================================================================
  (
    'velvet-cloud-signature-bear',
    'Velvet Cloud Signature Bear',
    'Ultra-plush Belgian-velvet touch teddy with satin keepsake bow.',
    'Our #1 viral gifting favourite crafted with cloud-soft faux fur, hand-stitched nose detailing, and a weighted cuddle core. Arrives in a signature COKITOMI presentation box.',
    54.99, 'USD',
    'https://images.unsplash.com/photo-1559454403-b8fb88521f11?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1562040506-a9b32cb51b94?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['best-sellers']::text[], 68, true
  ),
  (
    'champagne-glow-heart-bear',
    'Champagne Glow Heart Bear',
    'Warm champagne plush holding an embroidered satin heart.',
    'A bestselling romantic keepsake featuring champagne-cream fur, rose-gold embroidered heart accent, and luxury gift-ready wrapping.',
    62.99, 'USD',
    'https://images.unsplash.com/photo-1562040506-a9b32cb51b94?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1559454403-b8fb88521f11?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['best-sellers']::text[], 54, true
  ),
  (
    'caramel-latte-cuddle-cub',
    'Caramel Latte Cuddle Cub',
    'Silky caramel-toned plush cub with oversized floppy paws.',
    'Designed for effortless everyday gifting, this high-demand caramel bear pairs ultra-dense micro-plush with a timeless grosgrain ribbon.',
    49.99, 'USD',
    'https://images.unsplash.com/photo-1577568315884-9372fbdd39f4?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1559454403-b8fb88521f11?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['best-sellers']::text[], 72, true
  ),
  (
    'crimson-eternity-bear-box',
    'Crimson Eternity Bear Box',
    'Boutique crimson bear paired with a velvet drawer gift box.',
    'A social-media sensation combining a 32cm plush bear with a keepsake jewellery-style drawer box for notes, rings, or bracelets.',
    79.99, 'USD',
    'https://images.unsplash.com/photo-1708360459857-9563d80d3acb?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1490750967868-88aa4486c946?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['best-sellers']::text[], 41, true
  ),
  (
    'ivory-pearl-ribbon-bear',
    'Ivory Pearl Ribbon Bear',
    'Snowy ivory plush finished with a pearl-beaded silk collar.',
    'Crisp ivory softness meets understated elegance. Consistently a top-converting gift for engagements, bridal showers, and milestone celebrations.',
    68.99, 'USD',
    'https://images.unsplash.com/photo-1559454403-b8fb88521f11?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1577568315884-9372fbdd39f4?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['best-sellers']::text[], 49, true
  ),
  (
    'blush-macaron-plush-bear',
    'Blush Macaron Plush Bear',
    'Pastel blush-pink bear with velvety paw pads and soft curl.',
    'A TikTok-favourite pastel plush crafted with hypoallergenic cloud fill and a delicate blush ribbon.',
    52.99, 'USD',
    'https://images.unsplash.com/photo-1562040506-a9b32cb51b94?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1708360459857-9563d80d3acb?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['best-sellers']::text[], 83, true
  ),
  (
    'mocha-honeycomb-teddy',
    'Mocha Honeycomb Teddy',
    'Rich mocha fur with golden-honey stitched accents.',
    'Warm, photogenic, and irresistibly soft. Built with reinforced seams and premium plush pile that keeps its loft.',
    58.99, 'USD',
    'https://images.unsplash.com/photo-1577568315884-9372fbdd39f4?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1562040506-a9b32cb51b94?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['best-sellers']::text[], 61, true
  ),
  (
    'starlight-aura-music-bear',
    'Starlight Aura Music Bear',
    'Plush keepsake bear with hidden gentle lullaby chime.',
    'A high-demand comfort gift housing a soft acoustic chime inside a velvety taupe bear—ideal for restful evenings and thoughtful surprises.',
    74.99, 'USD',
    'https://images.unsplash.com/photo-1559454403-b8fb88521f11?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1577568315884-9372fbdd39f4?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['best-sellers']::text[], 37, true
  ),
  (
    'duchess-rose-gold-bear',
    'Duchess Rose-Gold Bear',
    'Boutique edition bear with metallic rose-gold bow.',
    'Elevated gifting silhouette with brushed silk-touch fur and a sculpted rose-gold satin bow.',
    84.99, 'USD',
    'https://images.unsplash.com/photo-1708360459857-9563d80d3acb?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1562040506-a9b32cb51b94?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['best-sellers']::text[], 45, true
  ),
  (
    'solstice-velour-gift-duo',
    'Solstice Velour Gift Duo',
    'Matched pair of mini velour bears in luxury keepsake box.',
    'Two miniature heirloom bears nestled in a ribboned presentation box—perfect for couples, best friends, and high-margin bundle gifting.',
    89.99, 'USD',
    'https://images.unsplash.com/photo-1562040506-a9b32cb51b94?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1559454403-b8fb88521f11?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['best-sellers']::text[], 39, true
  ),

  -- =========================================================================
  -- 2. ROSE TEDDY BEARS (rose-teddy-bears) - 10 products
  -- =========================================================================
  (
    'imperial-crimson-rose-bear',
    'Imperial Crimson Rose Bear',
    'Hand-assembled 40cm bear sculpted from 500+ velveteen roses.',
    'An iconic luxury statement piece handcrafted from over 500 soft-touch crimson roses, presented in a crystal-clear display box with satin ribbon.',
    89.99, 'USD',
    'https://images.unsplash.com/photo-1708360459857-9563d80d3acb?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1490750967868-88aa4486c946?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['rose-teddy-bears']::text[], 44, true
  ),
  (
    'blush-petal-rose-bear',
    'Blush Petal Rose Bear',
    'Soft pastel-pink rose bear with pearl crown accent.',
    'Delicate blush-pink blooms arranged into a 40cm keepsake bear, topped with a miniature pearl-accented tiara and gift box.',
    94.99, 'USD',
    'https://images.unsplash.com/photo-1490750967868-88aa4486c946?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1708360459857-9563d80d3acb?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['rose-teddy-bears']::text[], 38, true
  ),
  (
    'obsidian-gold-heart-rose-bear',
    'Obsidian & Gold Heart Rose Bear',
    'Matte-black rose bear cradling a contrasting gold-rose heart.',
    'High-contrast editorial luxury—handcrafted matte-black foam roses framing a shimmering gold-toned heart.',
    109.99, 'USD',
    'https://images.unsplash.com/photo-1708360459857-9563d80d3acb?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1559454403-b8fb88521f11?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['rose-teddy-bears']::text[], 29, true
  ),
  (
    'ivory-bridal-rose-bear',
    'Ivory Bridal Rose Bear',
    'Pure pearl-white rose bear finished with champagne silk.',
    'Designed for proposals, weddings, and milestone anniversaries, featuring crisp ivory roses and a champagne satin bow.',
    92.99, 'USD',
    'https://images.unsplash.com/photo-1490750967868-88aa4486c946?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1708360459857-9563d80d3acb?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['rose-teddy-bears']::text[], 35, true
  ),
  (
    'royal-sapphire-rose-bear',
    'Royal Sapphire Rose Bear',
    'Deep midnight-blue rose bear with silver satin trim.',
    'A rare sapphire-blue rose bear that stands out in any room, complete with clear showcase packaging.',
    96.99, 'USD',
    'https://images.unsplash.com/photo-1708360459857-9563d80d3acb?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1490750967868-88aa4486c946?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['rose-teddy-bears']::text[], 31, true
  ),
  (
    'lavender-mist-rose-bear',
    'Lavender Mist Rose Bear',
    'Dreamy lilac-lavender rose bear with fairy-light wrap.',
    'Soft lavender roses paired with warm-white micro-LED fairy lights for an unforgettable evening unboxing.',
    99.99, 'USD',
    'https://images.unsplash.com/photo-1490750967868-88aa4486c946?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1708360459857-9563d80d3acb?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['rose-teddy-bears']::text[], 33, true
  ),
  (
    'grand-70cm-scarlet-rose-bear',
    'Grand 70cm Scarlet Rose Bear',
    'Showstopping 70cm oversized rose bear with velvet ribbon.',
    'Our largest sculptural rose bear—over 1,000 hand-placed scarlet roses standing 70cm tall for VIP celebrations.',
    149.99, 'USD',
    'https://images.unsplash.com/photo-1708360459857-9563d80d3acb?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1490750967868-88aa4486c946?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['rose-teddy-bears']::text[], 19, true
  ),
  (
    'champagne-peach-rose-bear',
    'Champagne Peach Rose Bear',
    'Sunlit peach-champagne rose bear in crystal dome box.',
    'Warm sunset-peach roses crafted into a 35cm keepsake bear with effortless warm-luxury appeal.',
    84.99, 'USD',
    'https://images.unsplash.com/photo-1490750967868-88aa4486c946?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1708360459857-9563d80d3acb?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['rose-teddy-bears']::text[], 42, true
  ),
  (
    'ruby-velvet-heart-rose-bear',
    'Ruby Velvet Heart Rose Bear',
    'Deep ruby rose bear holding a contrasting ivory heart.',
    'Rich ruby-red roses contrasted with a bright ivory centrepiece heart and gold-foil gift card.',
    95.99, 'USD',
    'https://images.unsplash.com/photo-1708360459857-9563d80d3acb?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1490750967868-88aa4486c946?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['rose-teddy-bears']::text[], 36, true
  ),
  (
    'petite-rose-bear-gift-trio',
    'Petite Rose Bear & Scented Candle Set',
    '25cm crimson rose bear paired with a rosewater soy candle.',
    'A ready-to-gift boutique box pairing a 25cm crimson rose bear with a hand-poured floral soy candle.',
    74.99, 'USD',
    'https://images.unsplash.com/photo-1490750967868-88aa4486c946?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1708360459857-9563d80d3acb?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['rose-teddy-bears']::text[], 48, true
  ),

  -- =========================================================================
  -- 3. ROSE BOUQUETS (rose-bouquets) - 10 products
  -- =========================================================================
  (
    'eternal-crimson-velvet-hatbox',
    'Eternal Crimson Velvet Hatbox',
    '24 preserved crimson roses in a suede-lined hatbox.',
    'Real roses preserved at peak bloom to last 1–3 years without water, arranged inside a structured crimson velvet hatbox.',
    139.99, 'USD',
    'https://images.unsplash.com/photo-1490750967868-88aa4486c946?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1708360459857-9563d80d3acb?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['rose-bouquets']::text[], 34, true
  ),
  (
    'enchanted-glass-dome-rose',
    'Enchanted Glass Dome Rose',
    'Single preserved Ecuadorian rose under borosilicate glass with LEDs.',
    'A timeless glass-dome rose illuminated by warm micro-LEDs on a matte-walnut base—an enduring high-demand decor and gift piece.',
    69.99, 'USD',
    'https://images.unsplash.com/photo-1490750967868-88aa4486c946?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1708360459857-9563d80d3acb?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['rose-bouquets']::text[], 58, true
  ),
  (
    'blush-peony-rose-atelier-bouquet',
    'Blush Peony & Rose Atelier Bouquet',
    'Hand-tied silk & preserved rose bouquet in French-linen wrap.',
    'Soft blush roses and fuller peony blooms wrapped in crisp ivory linen paper with a trailing satin ribbon.',
    84.99, 'USD',
    'https://images.unsplash.com/photo-1490750967868-88aa4486c946?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1708360459857-9563d80d3acb?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['rose-bouquets']::text[], 41, true
  ),
  (
    'acrylic-crystal-16-rose-cube',
    'Acrylic Crystal 16-Rose Cube',
    '16 preserved roses displayed in a museum-grade clear acrylic box.',
    'Modern architectural floral gifting—16 velvet-textured preserved roses suspended inside a crystal-clear acrylic cube with drawer.',
    129.99, 'USD',
    'https://images.unsplash.com/photo-1490750967868-88aa4486c946?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1708360459857-9563d80d3acb?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['rose-bouquets']::text[], 28, true
  ),
  (
    '24k-gold-trimmed-rose-bouquet',
    '24K Gold-Trimmed Rose Bouquet',
    'Six luminous gold-dipped eternal roses in a black presentation box.',
    'Sculpted eternal roses finished with 24K gold-leaf edges, presented in a sleek magnetic-closure gift case.',
    149.99, 'USD',
    'https://images.unsplash.com/photo-1490750967868-88aa4486c946?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1708360459857-9563d80d3acb?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['rose-bouquets']::text[], 24, true
  ),
  (
    'scented-soap-rose-heart-box',
    'Scented Soap Rose Heart Box',
    '36 delicately perfumed bath-soap roses in a heart keepsake box.',
    'Luxuriously fragrant rose petals crafted from botanical bath soap, arranged in a rigid heart-shaped display box.',
    59.99, 'USD',
    'https://images.unsplash.com/photo-1490750967868-88aa4486c946?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1708360459857-9563d80d3acb?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['rose-bouquets']::text[], 63, true
  ),
  (
    'champagne-silk-21-rose-wrap',
    'Champagne Silk 21-Rose Wrap',
    '21 champagne-ivory roses in matte black & gold Korean wrap.',
    'Editorial 21-stem arrangement featuring champagne-toned blooms wrapped in water-resistant matte charcoal paper.',
    78.99, 'USD',
    'https://images.unsplash.com/photo-1490750967868-88aa4486c946?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1708360459857-9563d80d3acb?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['rose-bouquets']::text[], 46, true
  ),
  (
    'ombre-sunset-preserved-bouquet',
    'Ombre Sunset Preserved Bouquet',
    'Gradient coral, peach, and cream preserved rose arrangement.',
    'A vibrant ombre palette of long-lasting preserved roses designed for modern home styling and joyful gifting.',
    114.99, 'USD',
    'https://images.unsplash.com/photo-1490750967868-88aa4486c946?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1708360459857-9563d80d3acb?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['rose-bouquets']::text[], 31, true
  ),
  (
    'royal-36-stem-grand-hatbox',
    'Royal 36-Stem Grand Hatbox',
    'Statement 36-rose luxury hatbox with gold foil emblem.',
    'Our grandest preserved floral centerpiece—36 full-bloom crimson roses seated in an ivory-and-gold luxury hatbox.',
    169.99, 'USD',
    'https://images.unsplash.com/photo-1490750967868-88aa4486c946?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1708360459857-9563d80d3acb?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['rose-bouquets']::text[], 21, true
  ),
  (
    'pearl-white-eternity-dome',
    'Pearl White Eternity Dome',
    'Three preserved pearl-white roses inside a tall glass cloche.',
    'Minimalist trio of pure white preserved roses under a crystal cloche, ideal for modern interiors and timeless milestones.',
    89.99, 'USD',
    'https://images.unsplash.com/photo-1490750967868-88aa4486c946?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1708360459857-9563d80d3acb?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['rose-bouquets']::text[], 39, true
  ),

  -- =========================================================================
  -- 4. GIANT TEDDY BEARS (giant-teddy-bears) - 10 products
  -- =========================================================================
  (
    'colossus-200cm-espresso-bear',
    'Colossus 200cm Espresso Bear',
    'Life-size 6.5ft giant teddy bear in rich espresso plush.',
    'An unforgettable room-filling 200cm giant teddy bear with ultra-dense hypoallergenic fill and a hand-tied satin bow.',
    249.99, 'USD',
    'https://images.unsplash.com/photo-1562040506-a9b32cb51b94?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1559454403-b8fb88521f11?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['giant-teddy-bears']::text[], 18, true
  ),
  (
    'cloud-160cm-ivory-giant-bear',
    'Cloud 160cm Ivory Giant Bear',
    '5.2ft marshmallow-soft ivory bear for dramatic unboxings.',
    'Standing 160cm tall, this snowy ivory giant bear delivers massive visual impact and cloud-like comfort.',
    189.99, 'USD',
    'https://images.unsplash.com/photo-1559454403-b8fb88521f11?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1577568315884-9372fbdd39f4?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['giant-teddy-bears']::text[], 24, true
  ),
  (
    'honey-gold-140cm-cuddle-giant',
    'Honey Gold 140cm Cuddle Giant',
    '4.6ft warm honey-fur bear with oversized stitched paws.',
    'Our bestselling mid-giant size at 140cm—easy to hug, photogenic, and finished in warm golden-honey plush.',
    149.99, 'USD',
    'https://images.unsplash.com/photo-1577568315884-9372fbdd39f4?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1562040506-a9b32cb51b94?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['giant-teddy-bears']::text[], 31, true
  ),
  (
    'blush-rose-150cm-giant-teddy',
    'Blush Rose 150cm Giant Teddy',
    '5ft pastel rose-pink giant bear with velvety ribbon.',
    'A dreamy 150cm blush-pink giant bear crafted for viral birthday and Valentine surprises.',
    169.99, 'USD',
    'https://images.unsplash.com/photo-1562040506-a9b32cb51b94?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1708360459857-9563d80d3acb?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['giant-teddy-bears']::text[], 26, true
  ),
  (
    'nordic-polar-130cm-lounger-bear',
    'Nordic Polar 130cm Lounger Bear',
    '4.3ft floppy Arctic-white plush bear built for lounging.',
    'Extra-plump limbs and ultra-soft polar fur make this 130cm bear a favourite reading and movie-night companion.',
    129.99, 'USD',
    'https://images.unsplash.com/photo-1559454403-b8fb88521f11?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1577568315884-9372fbdd39f4?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['giant-teddy-bears']::text[], 33, true
  ),
  (
    'cinnamon-120cm-heritage-giant',
    'Cinnamon 120cm Heritage Giant',
    '4ft classic cinnamon-brown giant bear with gingham bow.',
    'Classic heritage proportions at 120cm tall with warm cinnamon fur and double-stitched durability.',
    119.99, 'USD',
    'https://images.unsplash.com/photo-1577568315884-9372fbdd39f4?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1559454403-b8fb88521f11?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['giant-teddy-bears']::text[], 38, true
  ),
  (
    'lavender-dream-110cm-plush-bear',
    'Lavender Dream 110cm Plush Bear',
    '3.6ft soft lilac giant bear with embroidered heart.',
    'A soothing pastel-lavender 110cm bear with silky micro-velour fur and embroidered paw hearts.',
    109.99, 'USD',
    'https://images.unsplash.com/photo-1562040506-a9b32cb51b94?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1559454403-b8fb88521f11?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['giant-teddy-bears']::text[], 35, true
  ),
  (
    'mocha-180cm-studio-giant-bear',
    'Mocha 180cm Studio Giant Bear',
    '5.9ft statement mocha bear with cream snout.',
    'Nearly 6 feet of velvety mocha plush with a sculpted cream muzzle and luxury satin neck ribbon.',
    219.99, 'USD',
    'https://images.unsplash.com/photo-1577568315884-9372fbdd39f4?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1562040506-a9b32cb51b94?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['giant-teddy-bears']::text[], 20, true
  ),
  (
    'sandstone-100cm-studio-cub',
    'Sandstone 100cm Studio Cub',
    '3.3ft neutral sandstone bear for minimalist nurseries & rooms.',
    'Modern warm-beige aesthetic at a versatile 100cm height—ideal for studio apartments and nursery decor.',
    99.99, 'USD',
    'https://images.unsplash.com/photo-1559454403-b8fb88521f11?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1562040506-a9b32cb51b94?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['giant-teddy-bears']::text[], 47, true
  ),
  (
    'velvet-crimson-140cm-heart-giant',
    'Velvet Crimson 140cm Heart Giant',
    '4.6ft rich crimson giant bear with ivory love patch.',
    'A bold romantic centerpiece standing 140cm tall in deep crimson-berry plush.',
    159.99, 'USD',
    'https://images.unsplash.com/photo-1708360459857-9563d80d3acb?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1562040506-a9b32cb51b94?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['giant-teddy-bears']::text[], 25, true
  ),

  -- =========================================================================
  -- 5. BIRTHDAY GIFTS (birthday-gifts) - 10 products
  -- =========================================================================
  (
    'confetti-crown-birthday-bear',
    'Confetti Crown Birthday Bear',
    'Celebration plush bear wearing a satin gold birthday crown.',
    'Ready to party—a creamy vanilla plush bear crowned in metallic gold satin with a Happy Birthday embroidered sash.',
    48.99, 'USD',
    'https://images.unsplash.com/photo-1559454403-b8fb88521f11?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1562040506-a9b32cb51b94?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['birthday-gifts']::text[], 64, true
  ),
  (
    'cupcake-surprise-plush-box',
    'Cupcake Surprise Plush Box',
    'Pastel plush bear holding a scented embroidered birthday cupcake.',
    'Arrives in a pastel confetti gift box with a keepsake wish card and soft plush cupcake accessory.',
    54.99, 'USD',
    'https://images.unsplash.com/photo-1562040506-a9b32cb51b94?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1559454403-b8fb88521f11?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['birthday-gifts']::text[], 59, true
  ),
  (
    'golden-milestone-21-bear',
    'Golden Milestone Celebration Bear',
    'Champagne-fur bear with metallic gold ribbon & gift bag.',
    'Crafted for milestone birthdays (18th, 21st, 30th) with champagne-toned plush and gold-foil gift packaging.',
    64.99, 'USD',
    'https://images.unsplash.com/photo-1577568315884-9372fbdd39f4?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1559454403-b8fb88521f11?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['birthday-gifts']::text[], 51, true
  ),
  (
    'sprinkle-berry-party-cub',
    'Sprinkle Berry Party Cub',
    'Playful berry-pink bear with colourful satin party bow.',
    'Bright, joyful, and irresistibly soft—our Sprinkle Berry Cub brings instant birthday cheer.',
    44.99, 'USD',
    'https://images.unsplash.com/photo-1562040506-a9b32cb51b94?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1577568315884-9372fbdd39f4?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['birthday-gifts']::text[], 76, true
  ),
  (
    'birthday-bloom-bear-hamper',
    'Birthday Bloom Bear & Rose Hamper',
    'Curated gift hamper with plush bear, soap roses & silk ribbon.',
    'An all-in-one luxury birthday hamper combining a 30cm ivory bear with fragrant soap roses and a personalized message card.',
    89.99, 'USD',
    'https://images.unsplash.com/photo-1490750967868-88aa4486c946?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1559454403-b8fb88521f11?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['birthday-gifts']::text[], 37, true
  ),
  (
    'led-balloon-bear-keepsake',
    'LED Glow Balloon & Bear Keepsake',
    '32cm plush bear paired with an illuminated bobo-balloon wrap.',
    'Photogenic celebration centerpiece featuring a clear LED-lit keepsake wrap around a soft caramel bear.',
    69.99, 'USD',
    'https://images.unsplash.com/photo-1559454403-b8fb88521f11?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1577568315884-9372fbdd39f4?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['birthday-gifts']::text[], 43, true
  ),
  (
    'lavender-spa-birthday-bear',
    'Lavender Spa & Plush Birthday Box',
    'Relaxing lavender plush bear with botanical bath salts.',
    'Thoughtful self-care birthday gift pairing a lilac plush bear with calming lavender bath salts and sleep mask.',
    79.99, 'USD',
    'https://images.unsplash.com/photo-1562040506-a9b32cb51b94?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1490750967868-88aa4486c946?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['birthday-gifts']::text[], 40, true
  ),
  (
    'teddy-tea-party-gift-crate',
    'Teddy Tea Party Gift Crate',
    'Honey-plush bear with ceramic mug and artisan tea tin.',
    'Cozy birthday unboxing experience combining a warm honey bear, gold-rimmed mug, and floral tea blend.',
    84.99, 'USD',
    'https://images.unsplash.com/photo-1577568315884-9372fbdd39f4?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1559454403-b8fb88521f11?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['birthday-gifts']::text[], 34, true
  ),
  (
    'midnight-star-birthday-edition',
    'Midnight Star Birthday Edition',
    'Deep charcoal-navy bear with silver-embroidered stars.',
    'Sleek modern birthday gift in midnight-navy plush with shimmering silver star embroidery.',
    56.99, 'USD',
    'https://images.unsplash.com/photo-1559454403-b8fb88521f11?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1562040506-a9b32cb51b94?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['birthday-gifts']::text[], 49, true
  ),
  (
    'grand-birthday-crown-100cm-bear',
    'Grand Birthday Crown 100cm Bear',
    'Oversized 100cm cream bear with detachable satin crown.',
    'Make a big birthday statement with a 100cm plush bear wearing a removable plush gold crown.',
    109.99, 'USD',
    'https://images.unsplash.com/photo-1562040506-a9b32cb51b94?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1577568315884-9372fbdd39f4?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['birthday-gifts']::text[], 28, true
  ),

  -- =========================================================================
  -- 6. ANNIVERSARY GIFTS (anniversary-gifts) - 10 products
  -- =========================================================================
  (
    'forever-together-twin-bears',
    'Forever Together Twin Bears',
    'Magnetic-pawed couple bears that hold hands together.',
    'Two tailored plush bears—ivory and warm mocha—with hidden paw magnets so they stay hand-in-hand on your shelf.',
    89.99, 'USD',
    'https://images.unsplash.com/photo-1559454403-b8fb88521f11?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1562040506-a9b32cb51b94?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['anniversary-gifts']::text[], 46, true
  ),
  (
    'eternal-rose-pendant-bear-box',
    'Eternal Rose & Pendant Bear Box',
    'Preserved rose drawer box with sterling-plated heart pendant.',
    'An heirloom anniversary reveal box featuring a real preserved rose on top and a hidden drawer housing a heart pendant.',
    129.99, 'USD',
    'https://images.unsplash.com/photo-1490750967868-88aa4486c946?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1708360459857-9563d80d3acb?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['anniversary-gifts']::text[], 32, true
  ),
  (
    'silk-milestone-memory-bear',
    'Silk Milestone Memory Bear',
    'Champagne-silk bear with gold-threaded "Always" embroidery.',
    'Crafted to commemorate years together with silky champagne fur and understated gold embroidery.',
    69.99, 'USD',
    'https://images.unsplash.com/photo-1562040506-a9b32cb51b94?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1577568315884-9372fbdd39f4?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['anniversary-gifts']::text[], 51, true
  ),
  (
    'crimson-love-story-gift-set',
    'Crimson Love Story Gift Set',
    'Velvet bear, 9 preserved roses, and wax-sealed letter card.',
    'A complete romantic story in one box: plush crimson bear, 9 eternal roses, and a heavy cotton keepsake card.',
    139.99, 'USD',
    'https://images.unsplash.com/photo-1708360459857-9563d80d3acb?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1490750967868-88aa4486c946?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['anniversary-gifts']::text[], 27, true
  ),
  (
    'golden-anniversary-heirloom-bear',
    'Golden Anniversary Heirloom Bear',
    'Honey-gold jointed bear in a linen presentation trunk.',
    'Traditional 5-way jointed collector bear finished in warm gold plush, seated in a keepsake linen trunk.',
    114.99, 'USD',
    'https://images.unsplash.com/photo-1577568315884-9372fbdd39f4?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1559454403-b8fb88521f11?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['anniversary-gifts']::text[], 30, true
  ),
  (
    'moonlight-duo-acrylic-rose-set',
    'Moonlight Duo Acrylic Rose Set',
    '12 ivory & crimson preserved roses with matching mini bear.',
    'Balanced contrast of ivory and crimson eternal roses alongside a miniature velvet bear.',
    119.99, 'USD',
    'https://images.unsplash.com/photo-1490750967868-88aa4486c946?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1708360459857-9563d80d3acb?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['anniversary-gifts']::text[], 33, true
  ),
  (
    'rosewood-aroma-plush-set',
    'Rosewood Aroma & Plush Set',
    'Taupe cashmere-feel bear with rosewood reed diffuser.',
    'Sensory anniversary gift pairing a soft taupe bear with a long-lasting rosewood & amber home diffuser.',
    94.99, 'USD',
    'https://images.unsplash.com/photo-1559454403-b8fb88521f11?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1577568315884-9372fbdd39f4?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['anniversary-gifts']::text[], 38, true
  ),
  (
    'bridal-ivory-couple-bears',
    'Bridal Ivory Couple Bears',
    'Dressed-up satin tuxedo & pearl-veil couple bears.',
    'Beloved for wedding anniversaries and newlyweds, featuring miniature tailored satin attire.',
    99.99, 'USD',
    'https://images.unsplash.com/photo-1562040506-a9b32cb51b94?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1559454403-b8fb88521f11?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['anniversary-gifts']::text[], 29, true
  ),
  (
    'grand-anniversary-120cm-rose-bear',
    'Grand Anniversary Plush & Hatbox Suite',
    '60cm luxury bear paired with a 19-stem eternal rose box.',
    'Our flagship anniversary suite combining a 60cm boutique plush bear with a 19-rose eternal hatbox.',
    159.99, 'USD',
    'https://images.unsplash.com/photo-1708360459857-9563d80d3acb?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1490750967868-88aa4486c946?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['anniversary-gifts']::text[], 22, true
  ),
  (
    'velvet-heart-music-cloche',
    'Velvet Heart & Music Cloche',
    'Rotating musical glass dome with preserved rose & mini cub.',
    'Wind-up crystal music cloche playing a classic melody beneath a preserved rose and miniature bear.',
    104.99, 'USD',
    'https://images.unsplash.com/photo-1490750967868-88aa4486c946?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1562040506-a9b32cb51b94?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['anniversary-gifts']::text[], 35, true
  ),

  -- =========================================================================
  -- 7. CHRISTMAS & HOLIDAY GIFTS (christmas-gifts) - 10 products
  -- =========================================================================
  (
    'winter-wonderland-velvet-santa-bear',
    'Winter Wonderland Velvet Santa Bear',
    'Snow-white plush bear in tailored crimson velvet Santa coat.',
    'Festive collector edition dressed in plush-trimmed crimson velvet, bringing cosy holiday magic to any mantle.',
    59.99, 'USD',
    'https://images.unsplash.com/photo-1577568315884-9372fbdd39f4?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1559454403-b8fb88521f11?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['christmas-gifts']::text[], 62, true
  ),
  (
    'nordic-knit-sweater-holiday-cub',
    'Nordic Knit Sweater Holiday Cub',
    'Caramel bear wearing a removable snowflake cable-knit sweater.',
    'Crafted with a real knitted Fair Isle sweater and cosy winter scarf—a top Q4 holiday bestseller.',
    54.99, 'USD',
    'https://images.unsplash.com/photo-1559454403-b8fb88521f11?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1577568315884-9372fbdd39f4?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['christmas-gifts']::text[], 70, true
  ),
  (
    'frosted-pine-preserved-holiday-box',
    'Frosted Pine & Rose Holiday Box',
    'Crimson eternal roses accented with gold-dusted winter pine.',
    'Holiday floral luxury pairing preserved crimson roses with gilded pine cones in an emerald-green velvet box.',
    119.99, 'USD',
    'https://images.unsplash.com/photo-1490750967868-88aa4486c946?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1708360459857-9563d80d3acb?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['christmas-gifts']::text[], 31, true
  ),
  (
    'sugarplum-reindeer-plush-bear',
    'Sugarplum Reindeer Plush Bear',
    'Mocha teddy with soft plush antlers and tartan ribbon.',
    'Adorable holiday reindeer-hooded teddy bear with tartan neck bow and bell accent.',
    49.99, 'USD',
    'https://images.unsplash.com/photo-1577568315884-9372fbdd39f4?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1562040506-a9b32cb51b94?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['christmas-gifts']::text[], 67, true
  ),
  (
    'snow-queen-ermine-holiday-bear',
    'Snow Queen Ermine Holiday Bear',
    'Shimmering pearl-fur bear with silver-snowflake cape.',
    'Limited winter edition featuring iridescent frost-tipped fur and a satin snowflake cloak.',
    74.99, 'USD',
    'https://images.unsplash.com/photo-1559454403-b8fb88521f11?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1562040506-a9b32cb51b94?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['christmas-gifts']::text[], 41, true
  ),
  (
    'fireside-cocoa-bear-mug-set',
    'Fireside Cocoa Bear & Mug Set',
    'Cosy plush bear paired with festive ceramic cocoa mug.',
    'Gift-boxed winter warmer set featuring a cinnamon-plush bear and speckled stoneware cocoa mug.',
    69.99, 'USD',
    'https://images.unsplash.com/photo-1562040506-a9b32cb51b94?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1577568315884-9372fbdd39f4?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['christmas-gifts']::text[], 49, true
  ),
  (
    'emerald-velvet-christmas-rose-bear',
    'Emerald & Crimson Holiday Rose Bear',
    '40cm holiday rose bear with emerald-velvet ribbon.',
    'Sculptural crimson rose bear finished with a deep emerald holiday bow and gold-foil gift sleeve.',
    94.99, 'USD',
    'https://images.unsplash.com/photo-1708360459857-9563d80d3acb?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1490750967868-88aa4486c946?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['christmas-gifts']::text[], 36, true
  ),
  (
    'gingerbread-spice-plush-bear',
    'Gingerbread Spice Plush Bear',
    'Warm gingerbread-toned bear with stitched icing details.',
    'Sweet holiday edition with delicate white-stitch "icing" trim and a peppermint-striped bow.',
    52.99, 'USD',
    'https://images.unsplash.com/photo-1577568315884-9372fbdd39f4?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1559454403-b8fb88521f11?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['christmas-gifts']::text[], 58, true
  ),
  (
    'starlight-eve-stocking-trio',
    'Starlight Eve Stocking Trio',
    'Three mini holiday bears in a velvet Christmas stocking.',
    'An heirloom velvet stocking stuffed with three miniature winter bears—great for family gifting.',
    79.99, 'USD',
    'https://images.unsplash.com/photo-1559454403-b8fb88521f11?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1562040506-a9b32cb51b94?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['christmas-gifts']::text[], 44, true
  ),
  (
    'grand-holiday-120cm-winter-bear',
    'Grand Holiday 120cm Winter Bear',
    '4ft snowy plush giant bear with festive red tartan scarf.',
    'Under-the-tree showstopper standing 120cm tall with a soft brushed tartan winter scarf.',
    129.99, 'USD',
    'https://images.unsplash.com/photo-1562040506-a9b32cb51b94?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1577568315884-9372fbdd39f4?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['christmas-gifts']::text[], 23, true
  ),

  -- =========================================================================
  -- 8. VALENTINE'S DAY GIFTS (valentines-gifts) - 10 products
  -- =========================================================================
  (
    'cupid-heart-pillow-velvet-bear',
    'Cupid Heart-Pillow Velvet Bear',
    'Blush bear hugging a plush embroidered "Be Mine" heart.',
    'A Valentine classic reimagined in cloud-soft blush fur with an oversized stitched velvet heart.',
    59.99, 'USD',
    'https://images.unsplash.com/photo-1562040506-a9b32cb51b94?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1708360459857-9563d80d3acb?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['valentines-gifts']::text[], 65, true
  ),
  (
    'scarlet-kiss-heart-rose-box',
    'Scarlet Kiss Heart Rose Box',
    'Heart-shaped velvet box filled with 21 preserved scarlet roses.',
    'Pure Valentine drama: 21 eternal scarlet roses arranged inside a plush-lined heart silhouette box.',
    134.99, 'USD',
    'https://images.unsplash.com/photo-1490750967868-88aa4486c946?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1708360459857-9563d80d3acb?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['valentines-gifts']::text[], 34, true
  ),
  (
    'love-letter-drawer-bear-suite',
    'Love Letter Drawer Bear Suite',
    'Rose bear + hidden velvet drawer + 100-language projection pendant.',
    'High-converting viral Valentine bundle featuring a crystal-boxed rose bear and an "I Love You" projection necklace.',
    114.99, 'USD',
    'https://images.unsplash.com/photo-1708360459857-9563d80d3acb?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1490750967868-88aa4486c946?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['valentines-gifts']::text[], 39, true
  ),
  (
    'sweetheart-strawberry-plush-bear',
    'Sweetheart Strawberry Plush Bear',
    'Strawberry-milk pink bear with tiny embroidered love hearts.',
    'Sweet pastel strawberry-pink fur dotted with subtle embroidered hearts on each paw.',
    54.99, 'USD',
    'https://images.unsplash.com/photo-1562040506-a9b32cb51b94?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1559454403-b8fb88521f11?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['valentines-gifts']::text[], 56, true
  ),
  (
    '24k-gold-rose-velvet-bear-pair',
    '24K Gold Rose & Velvet Bear Pair',
    'Long-stem 24K gold-foil rose paired with a crimson teddy.',
    'Two timeless symbols of romance in one sleek gift box: a shimmering gold-foil rose and a crimson velvet bear.',
    89.99, 'USD',
    'https://images.unsplash.com/photo-1708360459857-9563d80d3acb?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1490750967868-88aa4486c946?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['valentines-gifts']::text[], 42, true
  ),
  (
    'crystal-heart-cloche-rose',
    'Crystal Heart Cloche & Mini Bear',
    'Illuminated glass dome with preserved red rose and mini bear.',
    'Warm LED-lit glass cloche showcasing a preserved red rose beside a miniature cream bear.',
    79.99, 'USD',
    'https://images.unsplash.com/photo-1490750967868-88aa4486c946?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1559454403-b8fb88521f11?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['valentines-gifts']::text[], 47, true
  ),
  (
    'cherry-blossom-kisses-bear',
    'Cherry Blossom Kisses Bear',
    'Soft sakura-pink bear with floral-printed satin ribbon.',
    'Delicate cherry-blossom pink plush with a keepsake floral ribbon and scented sachet.',
    64.99, 'USD',
    'https://images.unsplash.com/photo-1562040506-a9b32cb51b94?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1490750967868-88aa4486c946?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['valentines-gifts']::text[], 50, true
  ),
  (
    'date-night-truffle-bear-box',
    'Date Night Candle & Bear Box',
    'Romantic vanilla-rose candle paired with a warm mocha bear.',
    'Set the mood for Valentine evening with a hand-poured vanilla-rose candle and a velvety mocha bear.',
    74.99, 'USD',
    'https://images.unsplash.com/photo-1577568315884-9372fbdd39f4?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1562040506-a9b32cb51b94?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['valentines-gifts']::text[], 45, true
  ),
  (
    'grand-valentine-140cm-blush-bear',
    'Grand Valentine 140cm Blush Bear',
    '4.6ft blush-pink giant bear holding a removable satin heart.',
    'Deliver an unforgettable doorstep surprise with this 140cm blush-pink giant bear.',
    149.99, 'USD',
    'https://images.unsplash.com/photo-1562040506-a9b32cb51b94?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1708360459857-9563d80d3acb?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['valentines-gifts']::text[], 24, true
  ),
  (
    'velvet-xoxo-bouquet-bear-bundle',
    'Velvet XOXO Bouquet & Bear Bundle',
    '12-stem preserved rose bouquet with matching ivory bear.',
    'Two luxury Valentine favourites paired in one ribbon-tied presentation package.',
    124.99, 'USD',
    'https://images.unsplash.com/photo-1490750967868-88aa4486c946?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1559454403-b8fb88521f11?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['valentines-gifts']::text[], 31, true
  ),

  -- =========================================================================
  -- 9. LUXURY TEDDY BEARS (luxury-teddy-bears) - 10 products
  -- =========================================================================
  (
    'atelier-cashmere-touch-bear',
    'Atelier Cashmere-Touch Bear',
    'Boutique heirloom bear crafted from ultra-fine cashmere-feel yarn.',
    'Our softest luxury silhouette—woven with micro-denier cashmere-touch fibres, suede paw pads, and a numbered woven label.',
    129.99, 'USD',
    'https://images.unsplash.com/photo-1559454403-b8fb88521f11?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1577568315884-9372fbdd39f4?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['luxury-teddy-bears']::text[], 29, true
  ),
  (
    'monarch-jointed-mohair-edition',
    'Monarch Jointed Collector Bear',
    '5-way jointed collector bear with glass eyes & leather collar.',
    'Inspired by classic European collector bears—fully articulated limbs, hand-stitched nose, and a suede keepsake collar.',
    159.99, 'USD',
    'https://images.unsplash.com/photo-1577568315884-9372fbdd39f4?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1559454403-b8fb88521f11?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['luxury-teddy-bears']::text[], 21, true
  ),
  (
    'crystal-pavé-collar-pearl-bear',
    'Crystal Pavé Collar Pearl Bear',
    'Snow-pearl plush bear adorned with a crystal-pavé pendant bow.',
    'High-luxury gifting piece finished with a sparkling crystal-pavé heart charm on a champagne silk ribbon.',
    144.99, 'USD',
    'https://images.unsplash.com/photo-1562040506-a9b32cb51b94?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1559454403-b8fb88521f11?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['luxury-teddy-bears']::text[], 25, true
  ),
  (
    'weighted-lavender-linen-bear',
    'Weighted Lavender & Linen Bear',
    '2.2kg therapeutic weighted bear in Belgian-linen & plush.',
    'Designed for deep-pressure calm and luxury wellness, filled with glass micro-beads and subtle dried French lavender.',
    98.99, 'USD',
    'https://images.unsplash.com/photo-1559454403-b8fb88521f11?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1577568315884-9372fbdd39f4?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['luxury-teddy-bears']::text[], 34, true
  ),
  (
    'noir-velvet-couture-bear',
    'Noir Velvet Couture Bear',
    'Sleek jet-black velvet bear with brushed-gold satin bow.',
    'Editorial, architectural luxury—deep obsidian velvet fur accented with a metallic champagne-gold ribbon.',
    119.99, 'USD',
    'https://images.unsplash.com/photo-1708360459857-9563d80d3acb?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1562040506-a9b32cb51b94?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['luxury-teddy-bears']::text[], 27, true
  ),
  (
    'almond-silk-trunk-bear',
    'Almond Silk Trunk Bear',
    'Toasted-almond plush bear housed in a brass-latched trunk.',
    'Arrives in a bespoke fabric-lined keepsake suitcase with brass-toned clasps for lifelong storage.',
    139.99, 'USD',
    'https://images.unsplash.com/photo-1577568315884-9372fbdd39f4?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1559454403-b8fb88521f11?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['luxury-teddy-bears']::text[], 22, true
  ),
  (
    'champagne-gold-thread-bear',
    'Champagne Gold-Thread Bear',
    'Lustrous champagne plush with metallic gold-thread paw stitching.',
    'Elevated boutique craftsmanship with subtle gold-lurex embroidery on the left paw.',
    109.99, 'USD',
    'https://images.unsplash.com/photo-1562040506-a9b32cb51b94?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1577568315884-9372fbdd39f4?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['luxury-teddy-bears']::text[], 31, true
  ),
  (
    'sable-heritage-atelier-bear',
    'Sable Heritage Atelier Bear',
    'Deep sable-brown curly plush with hand-waxed linen tag.',
    'Rich textured curly-pile fur inspired by vintage European ateliers, crafted for discerning collectors.',
    124.99, 'USD',
    'https://images.unsplash.com/photo-1577568315884-9372fbdd39f4?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1559454403-b8fb88521f11?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['luxury-teddy-bears']::text[], 26, true
  ),
  (
    'royal-crown-velour-100cm-bear',
    'Royal Crown Velour 100cm Bear',
    '100cm boutique velour bear with velvet cape & presentation bag.',
    'A grand 100cm luxury plush gift draped in a removable burgundy velour cape.',
    199.99, 'USD',
    'https://images.unsplash.com/photo-1559454403-b8fb88521f11?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1562040506-a9b32cb51b94?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['luxury-teddy-bears']::text[], 18, true
  ),
  (
    'imperial-collector-reserve-bear',
    'Imperial Collector Reserve Bear',
    'Limited-run numbered collector bear in walnut display box.',
    'Our pinnacle collector piece—hand-finished ivory-and-gold bear sealed in a glass-front walnut presentation box.',
    229.99, 'USD',
    'https://images.unsplash.com/photo-1708360459857-9563d80d3acb?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1559454403-b8fb88521f11?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['luxury-teddy-bears']::text[], 18, true
  ),

  -- =========================================================================
  -- 10. PERSONALIZED GIFTS (personalized-gifts) - 10 products
  -- =========================================================================
  (
    'monogram-embroidered-paw-bear',
    'Monogram Embroidered-Paw Bear',
    'Custom-embroidered initials or name stitched onto the bear paw.',
    'Made to order with bespoke thread embroidery on the suede paw pad—choose name, initials, or milestone date.',
    64.99, 'USD',
    'https://images.unsplash.com/photo-1559454403-b8fb88521f11?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1562040506-a9b32cb51b94?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['personalized-gifts']::text[], 55, true
  ),
  (
    'voice-recordable-heartbeat-bear',
    'Voice-Recordable Heartbeat Bear',
    'Record a 30-second personal voice message inside the bear.',
    'High-demand emotional keepsake housing a crisp, re-recordable 30-second voice module inside a velvety cream bear.',
    74.99, 'USD',
    'https://images.unsplash.com/photo-1562040506-a9b32cb51b94?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1559454403-b8fb88521f11?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['personalized-gifts']::text[], 48, true
  ),
  (
    'custom-satin-ribbon-rose-bear',
    'Custom Satin-Ribbon Rose Bear',
    '40cm rose bear with gold-foil custom name printed on ribbon.',
    'Our signature 40cm rose bear personalized with your recipient''s name in metallic gold foil across the satin bow.',
    104.99, 'USD',
    'https://images.unsplash.com/photo-1708360459857-9563d80d3acb?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1490750967868-88aa4486c946?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['personalized-gifts']::text[], 36, true
  ),
  (
    'birth-stats-baby-keepsake-bear',
    'Birth-Stats Baby Keepsake Bear',
    'Newborn keepsake bear embroidered with name, date & weight.',
    'Heirloom nursery gift featuring custom-embroidered birth details on a hypoallergenic cloud-soft ivory bear.',
    69.99, 'USD',
    'https://images.unsplash.com/photo-1559454403-b8fb88521f11?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1577568315884-9372fbdd39f4?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['personalized-gifts']::text[], 52, true
  ),
  (
    'engraved-brass-tag-heritage-bear',
    'Engraved Brass-Tag Heritage Bear',
    'Mocha plush bear wearing a custom-engraved solid brass heart tag.',
    'Timeless personalization with a laser-engraved brushed-brass heart tag suspended from a velvet ribbon.',
    79.99, 'USD',
    'https://images.unsplash.com/photo-1577568315884-9372fbdd39f4?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1559454403-b8fb88521f11?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['personalized-gifts']::text[], 41, true
  ),
  (
    'custom-knit-jumper-teddy',
    'Custom Knit-Jumper Teddy',
    'Soft cream bear wearing a custom-initialed cable-knit jumper.',
    'Hand-finished miniature knit jumper featuring your chosen initial in raised bouclé lettering.',
    62.99, 'USD',
    'https://images.unsplash.com/photo-1562040506-a9b32cb51b94?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1577568315884-9372fbdd39f4?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['personalized-gifts']::text[], 47, true
  ),
  (
    'photo-locket-keepsake-bear',
    'Photo-Locket Keepsake Bear',
    'Velvet bear wearing an openable heart locket for your photo.',
    'Carries a miniature gold-plated heart locket around its neck sized for a cherished keepsake photo.',
    68.99, 'USD',
    'https://images.unsplash.com/photo-1559454403-b8fb88521f11?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1708360459857-9563d80d3acb?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['personalized-gifts']::text[], 43, true
  ),
  (
    'monogrammed-hatbox-eternal-roses',
    'Monogrammed Hatbox Eternal Roses',
    '16 preserved roses in a custom-monogrammed suede hatbox.',
    'Bespoke preserved floral box stamped with custom gold-foil initials on the front suede panel.',
    139.99, 'USD',
    'https://images.unsplash.com/photo-1490750967868-88aa4486c946?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1708360459857-9563d80d3acb?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['personalized-gifts']::text[], 28, true
  ),
  (
    'graduation-scroll-custom-bear',
    'Graduation Scroll Custom Bear',
    'Plush bear in satin cap & gown with personalized year sash.',
    'Celebrate academic milestones with a tailored graduation bear featuring custom class year embroidery.',
    54.99, 'USD',
    'https://images.unsplash.com/photo-1577568315884-9372fbdd39f4?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1559454403-b8fb88521f11?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['personalized-gifts']::text[], 50, true
  ),
  (
    'bespoke-couple-crest-gift-box',
    'Bespoke Couple-Crest Gift Box',
    'Luxury magnetic gift box stamped with custom initials & twin bears.',
    'Two miniature plush bears presented in a bespoke monogrammed keepsake box with wax-sealed love note.',
    119.99, 'USD',
    'https://images.unsplash.com/photo-1562040506-a9b32cb51b94?auto=format&fit=crop&w=1000&q=85',
    ARRAY['https://images.unsplash.com/photo-1490750967868-88aa4486c946?auto=format&fit=crop&w=1000&q=85']::text[],
    ARRAY['personalized-gifts']::text[], 32, true
  );

commit;
