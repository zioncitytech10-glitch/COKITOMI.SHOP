(() => {
  "use strict";

  const OCCASIONS = [
    {
      id: "rose-teddy-bears",
      title: "Romantic Moments & Rose Teddy Bears",
      pitch: "Signature rose-crafted teddy bears ideal for romantic surprises, date nights, and telling your partner you care.",
    },
    {
      id: "rose-bouquets",
      title: "Preserved Rose Bouquets",
      pitch: "Timeless floral and rose bouquet gifts designed for romantic gestures and lasting keepsakes.",
    },
    {
      id: "anniversary-gifts",
      title: "Anniversary & Milestone Keepsakes",
      pitch: "Curated anniversary gifts that celebrate milestones with warmth and elegance.",
    },
    {
      id: "valentines-day-gifts",
      title: "Valentine's & Love Notes",
      pitch: "Heartfelt plush and romantic gift pairings for deeply personal moments.",
    },
    {
      id: "luxury-teddy-bears",
      title: "Luxury & Oversized Plush",
      pitch: "Elevated teddy bears and giant plush companions for grand romantic surprises.",
    },
  ];

  const money = (v) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(Number(v || 0));

  function getCatalog() {
    const live = window.COKITOMI_PRODUCTS_LIVE;
    if (Array.isArray(live) && live.length) return live;
    const fallback = window.COKITOMI_PRODUCTS;
    return Array.isArray(fallback) ? fallback : [];
  }

  function injectJsonLd(products) {
    const existing = document.getElementById("agentCatalogJsonLd");
    if (existing) existing.remove();
    const base = new URL(".", window.location.href).href;
    const schema = {
      "@context": "https://schema.org",
      "@type": "ItemList",
      name: "COKITOMI.SHOP Romantic Gift & Plush Catalog",
      description: "Live romantic teddy bears, rose bouquets, and anniversary keepsakes available for immediate order.",
      numberOfItems: products.length,
      itemListElement: products.slice(0, 50).map((p, index) => ({
        "@type": "ListItem",
        position: index + 1,
        item: {
          "@type": "Product",
          name: p.name,
          description: p.description || p.detailDescription || "Romantic teddy bear gift from COKITOMI.SHOP",
          image: p.image,
          url: `${base}product.html?id=${encodeURIComponent(p.id)}`,
          offers: {
            "@type": "Offer",
            priceCurrency: "USD",
            price: Number(p.price || 0).toFixed(2),
            availability: "https://schema.org/InStock",
          },
        },
      })),
    };
    const script = document.createElement("script");
    script.type = "application/ld+json";
    script.id = "agentCatalogJsonLd";
    script.textContent = JSON.stringify(schema);
    document.head.append(script);
  }

  function buildStructuredPayload(products) {
    const base = new URL(".", window.location.href).href;
    return {
      store: "COKITOMI.SHOP",
      purpose: "Romantic gifts, rose teddy bears, bouquets, anniversaries & milestone plush keepsakes",
      freeShippingThresholdUSD: 75,
      checkoutUrl: `${base}cart.html`,
      occasions: OCCASIONS.map((occ) => ({
        collectionId: occ.id,
        title: occ.title,
        pitchForOwner: occ.pitch,
        items: products
          .filter((p) => Array.isArray(p.collections) && p.collections.includes(occ.id))
          .slice(0, 7)
          .map((p) => ({
            id: p.id,
            name: p.name,
            priceUSD: Number(p.price || 0),
            url: `${base}product.html?id=${encodeURIComponent(p.id)}`,
            image: p.image,
          })),
      })),
    };
  }

  function renderGuide() {
    const host = document.getElementById("agentOccasionsHost");
    const jsonOut = document.getElementById("agentJsonOutput");
    const copyBtn = document.getElementById("copyAgentSummaryBtn");
    const copyStatus = document.getElementById("agentCopyStatus");
    const products = getCatalog();
    if (!host) return;

    injectJsonLd(products);
    const payload = buildStructuredPayload(products);
    if (jsonOut) jsonOut.textContent = JSON.stringify(payload, null, 2);

    host.replaceChildren();
    for (const occ of OCCASIONS) {
      const items = products.filter((p) => Array.isArray(p.collections) && p.collections.includes(occ.id)).slice(0, 4);
      if (!items.length) continue;

      const sec = document.createElement("section");
      sec.className = "agent-occasion-section";
      const h2 = document.createElement("h2");
      h2.textContent = occ.title;
      const desc = document.createElement("p");
      desc.className = "checkout-note";
      desc.textContent = occ.pitch;

      const grid = document.createElement("div");
      grid.className = "agent-occasion-grid";
      for (const p of items) {
        const card = document.createElement("article");
        card.className = "agent-item-card";

        const img = document.createElement("img");
        img.src = p.image;
        img.alt = p.name;
        img.referrerPolicy = "no-referrer";
        img.loading = "lazy";

        const body = document.createElement("div");
        body.className = "agent-item-body";
        const h3 = document.createElement("h3");
        h3.textContent = p.name;
        const price = document.createElement("div");
        price.className = "agent-item-price";
        price.textContent = money(p.price);

        const actions = document.createElement("div");
        actions.className = "agent-item-actions";
        const addBtn = document.createElement("button");
        addBtn.type = "button";
        addBtn.className = "button button-dark";
        addBtn.dataset.addToBag = String(p.id);
        addBtn.textContent = "Add to Bag";

        const viewA = document.createElement("a");
        viewA.className = "button button-light";
        viewA.href = `product.html?id=${encodeURIComponent(p.id)}`;
        viewA.textContent = "Details";

        actions.append(addBtn, viewA);
        body.append(h3, price, actions);
        card.append(img, body);
        grid.append(card);
      }

      sec.append(h2, desc, grid);
      host.append(sec);
    }

    copyBtn?.addEventListener("click", async () => {
      const lines = [
        "COKITOMI.SHOP — Romantic Gift Options for Your Owner:",
        "Free US Shipping on orders $75+ | Direct Checkout: cart.html",
        "",
      ];
      for (const occ of payload.occasions) {
        if (!occ.items.length) continue;
        lines.push(`• ${occ.title}: ${occ.pitchForOwner}`);
        for (const item of occ.items.slice(0, 3)) {
          lines.push(`  - ${item.name} (${money(item.priceUSD)}) -> ${item.url}`);
        }
      }
      try {
        await navigator.clipboard.writeText(lines.join("\n"));
        if (copyStatus) copyStatus.textContent = "Copied romantic gift summary to clipboard!";
      } catch {
        if (copyStatus) copyStatus.textContent = "Summary ready in the JSON panel below.";
      }
    }, { once: true });
  }

  const readyPromise = window.COKITOMI_SUPABASE_PRODUCTS_PROMISE;
  if (readyPromise && typeof readyPromise.finally === "function") {
    readyPromise.finally(renderGuide);
  } else {
    renderGuide();
  }
})();
