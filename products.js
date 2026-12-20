// Shared demonstration catalogue for every storefront page.
// Availability is intentionally unconfirmed until real supplier data is connected.
window.COKITOMI_COLLECTIONS = [
  {
    id: "best-sellers",
    name: "Best Sellers",
    description: "The little favourites that make thoughtful teddy bear gifts.",
    image: "https://ae01.alicdn.com/kf/Hc6d29335b9b64f3e8277e1cd7be01912A.jpg"
  },
  {
    id: "rose-teddy-bears",
    name: "Rose Teddy Bears",
    description: "Romantic teddy gifts for a note, a date, or a just-because hug.",
    image: "https://ae01.alicdn.com/kf/S39800e96e6f0423e94eb5b45d7e949ab1.jpg"
  },
  {
    id: "rose-bouquets",
    name: "Rose Bouquets",
    description: "Thoughtful rose bouquets and preserved flower gifts for meaningful moments.",
    image: "https://ae01.alicdn.com/kf/Sa5a4d5c092fb4582bd9f3b668ea6784dd.png"
  },
  {
    id: "giant-teddy-bears",
    name: "Giant Teddy Bears",
    description: "Oversized plush companions crafted for unforgettable hugs and room-filling surprises.",
    image: "https://ae01.alicdn.com/kf/Sd16c2ffdf2ed47d5a5ae4dd6652cab1b0.jpg"
  },
  {
    id: "birthday-gifts",
    name: "Birthday Gifts",
    description: "A soft surprise to make their birthday feel a little more special.",
    image: "https://ae01.alicdn.com/kf/H8702333ddf964defb04f01840e4633a4n.jpg"
  },
  {
    id: "anniversary-gifts",
    name: "Anniversary Gifts",
    description: "A little reminder of the love and memories you share.",
    image: "https://ae01.alicdn.com/kf/S307f9172eda14dd3a7f20b1adef72ce5z.png"
  },
  {
    id: "christmas-gifts",
    name: "Christmas & Holiday Gifts",
    description: "Festive teddy bears, cosy winter companions, and holiday gift sets.",
    image: "https://ae01.alicdn.com/kf/S5b97109035a149bf8149266a6d6a05e5c.jpg"
  },
  {
    id: "valentines-gifts",
    name: "Valentine's Day Gifts",
    description: "Heartfelt teddy bears, preserved roses, and romantic keepsakes.",
    image: "https://ae01.alicdn.com/kf/S59322c84de52448caa416cc7b651d27fp.jpg"
  },
  {
    id: "luxury-teddy-bears",
    name: "Luxury Teddy Bears",
    description: "Boutique plush companions and elevated keepsake editions.",
    image: "https://ae01.alicdn.com/kf/Se201188162464ab2ab17878e3512f421I.jpg"
  },
  {
    id: "personalized-gifts",
    name: "Personalized Gifts",
    description: "Thoughtful keepsake bears and gift boxes made for personal milestones.",
    image: "https://ae01.alicdn.com/kf/S46d02ffbdce44feea6fd27d784a990fdx.jpg"
  }
];

window.COKITOMI_PRODUCTS = [
  {
    id: 1,
    slug: "amigo-classic-teddy",
    name: "Amigo Classic Teddy",
    price: 29.99,
    description: "A timeless friend for every occasion.",
    detailDescription: "A classic teddy bear gift for birthdays, milestones, and small just-because moments. This is a demonstration listing; product specifications and fulfilment details have not been confirmed.",
    image: "https://images.unsplash.com/photo-1559454403-b8fb88521f11?auto=format&fit=crop&w=1600&q=95",
    additionalImages: ["assets/products/amigo-classic-teddy-alt.png"],
    specifications: [
      { label: "Product type", value: "Teddy bear gift" },
      { label: "Material", value: "To be confirmed" },
      { label: "Size", value: "To be confirmed" },
      { label: "Availability", value: "Demo listing · unconfirmed" }
    ],
    collections: ["best-sellers", "birthday-gifts"],
    isBestseller: true,
    isNew: false,
    availabilityStatus: "demo",
    newestRank: 1
  },
  {
    id: 2,
    slug: "blush-heart-teddy",
    name: "Blush Heart Teddy",
    price: 34.99,
    description: "A sweet little way to say I love you.",
    detailDescription: "A warm-hearted teddy gift for sharing a little affection and making an ordinary day feel special. This is a demonstration listing; product specifications and fulfilment details have not been confirmed.",
    image: "https://images.unsplash.com/photo-1562040506-a9b32cb51b94?auto=format&fit=crop&w=1000&q=85",
    additionalImages: ["assets/products/blush-heart-teddy-alt.png"],
    specifications: [
      { label: "Product type", value: "Teddy bear gift" },
      { label: "Material", value: "To be confirmed" },
      { label: "Size", value: "To be confirmed" },
      { label: "Availability", value: "Demo listing · unconfirmed" }
    ],
    collections: ["anniversary-gifts"],
    isBestseller: false,
    isNew: false,
    cardLabel: "Gift favourite",
    availabilityStatus: "demo",
    newestRank: 2
  },
  {
    id: 3,
    slug: "cuddle-cloud-bear",
    name: "Cuddle Cloud Bear",
    price: 39.99,
    description: "Extra-soft comfort for cosy moments.",
    detailDescription: "A cosy companion for quiet moments and thoughtful gifting. This is a demonstration listing; product specifications and fulfilment details have not been confirmed.",
    image: "https://images.unsplash.com/photo-1577568315884-9372fbdd39f4?auto=format&fit=crop&w=1000&q=85",
    additionalImages: ["assets/products/cuddle-cloud-bear-alt.png"],
    specifications: [
      { label: "Product type", value: "Teddy bear gift" },
      { label: "Material", value: "To be confirmed" },
      { label: "Size", value: "To be confirmed" },
      { label: "Availability", value: "Demo listing · unconfirmed" }
    ],
    collections: [],
    isBestseller: false,
    isNew: true,
    availabilityStatus: "demo",
    newestRank: 4
  },
  {
    id: 4,
    slug: "rose-hug-teddy",
    name: "Rose Hug Teddy",
    price: 44.99,
    description: "A thoughtful gift made to be remembered.",
    detailDescription: "A thoughtful teddy gift for anniversaries, birthdays, or a just-because surprise. This is a demonstration listing; product specifications and fulfilment details have not been confirmed.",
    image: "https://images.unsplash.com/photo-1708360459857-9563d80d3acb?auto=format&fit=crop&w=1000&q=85",
    additionalImages: ["assets/products/rose-hug-teddy-alt.png"],
    specifications: [
      { label: "Product type", value: "Teddy bear gift" },
      { label: "Material", value: "To be confirmed" },
      { label: "Size", value: "To be confirmed" },
      { label: "Availability", value: "Demo listing · unconfirmed" }
    ],
    collections: ["rose-teddy-bears", "anniversary-gifts"],
    isBestseller: false,
    isNew: false,
    cardLabel: "Lovely gift",
    availabilityStatus: "demo",
    newestRank: 3
  }
];
