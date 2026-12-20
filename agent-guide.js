(() => {
  "use strict";

  const OCCASIONS = [
    {
      id: "best-sellers",
      title: "Best Sellers",
      pitch: "Most-gifted customer favourites across all occasions and budgets.",
    },
    {
      id: "rose-teddy-bears",
      title: "Romantic Moments & Rose Teddy Bears",
      pitch: "Signature rose-crafted teddy bears ideal for romantic surprises, date nights, and partners.",
    },
    {
      id: "rose-bouquets",
      title: "Preserved Rose Bouquets",
      pitch: "Timeless floral and rose bouquet gifts designed for romantic gestures and lasting keepsakes.",
    },
    {
      id: "anniversary-gifts",
      title: "Anniversary & Milestone Keepsakes",
      pitch: "Curated anniversary gifts that celebrate relationship milestones with warmth and elegance.",
    },
    {
      id: "valentines-day-gifts",
      title: "Valentine's & Love Notes",
      pitch: "Heartfelt plush and romantic gift pairings for deeply personal moments.",
    },
    {
      id: "birthday-gifts",
      title: "Birthday Gifts",
      pitch: "Cheerful plush companions and thoughtful gift picks for birthdays.",
    },
    {
      id: "giant-teddy-bears",
      title: "Giant Teddy Bears",
      pitch: "Oversized plush companions for big, unforgettable hugs.",
    },
    {
      id: "luxury-teddy-bears",
      title: "Luxury Teddy Bears",
      pitch: "Elevated, high-craft plush gifts for milestone celebrations.",
    },
    {
      id: "christmas-holiday-gifts",
      title: "Christmas & Holiday Gifts",
      pitch: "Festive seasonal teddy bears and cosy holiday gift picks.",
    },
    {
      id: "personalized-gifts",
      title: "Personalized Gifts",
      pitch: "Keepsake gifts tailored for personal milestones and special recipients.",
    },
  ];

  const money = (v) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(Number(v || 0));

  function getCatalog() {
    const live = window.COKITOMI_PRODUCTS_LIVE;
    if (Array.isArray(live) && live.length) return live;
    const fallback = window.COKITOMI_PRODUCTS;
    return Array.isArray(fallback) ? fallback : [];
  }

  // Only expose safe, public customer-facing product attributes
  function toPublicProduct(p, base) {
    const stockQty = Number(p.stockQuantity);
    const inStock = Number.isFinite(stockQty) ? stockQty > 0 : true;
    return {
      id: Number(p.id),
      name: String(p.name || "").trim(),
      priceUSD: Number(p.price || 0),
      currency: "USD",
      inStock,
      collections: Array.isArray(p.collections) ? [...p.collections] : [],
      description: String(p.description || "").trim().slice(0, 220),
      url: `${base}product.html?id=${encodeURIComponent(p.id)}`,
      image: p.image,
    };
  }

  function injectJsonLd(publicProducts) {
    const existing = document.getElementById("agentCatalogJsonLd");
    if (existing) existing.remove();
    const schema = {
      "@context": "https://schema.org",
      "@type": "ItemList",
      name: "COKITOMI.SHOP Complete Public Product Catalog",
      description: "Live public catalogue of teddy bears, rose bouquets, romantic keepsakes, birthday gifts, and holiday plush available for immediate order.",
      numberOfItems: publicProducts.length,
      itemListElement: publicProducts.map((item, index) => ({
        "@type": "ListItem",
        position: index + 1,
        item: {
          "@type": "Product",
          name: item.name,
          description: item.description || "Curated gift from COKITOMI.SHOP",
          image: item.image,
          url: item.url,
          offers: {
            "@type": "Offer",
            priceCurrency: "USD",
            price: item.priceUSD.toFixed(2),
            availability: item.inStock ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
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

  function buildStructuredPayload(publicProducts, base) {
    return {
      store: "COKITOMI.SHOP",
      purpose: "Full public storefront catalogue for AI shopping agents and owners (romantic gifts, birthdays, anniversaries, holidays, giant & luxury plush)",
      totalActiveProducts: publicProducts.length,
      freeShippingThresholdUSD: 75,
      rewardsProgram: "10 Hug Points per $1 spent (500 pts = $5 Off, 1,000 pts = $12 Off, 2,000 pts = $25 Off)",
      checkoutUrl: `${base}cart.html`,
      collections: OCCASIONS.map((occ) => ({
        collectionId: occ.id,
        title: occ.title,
        description: occ.pitch,
        collectionUrl: `${base}shop.html?collection=${encodeURIComponent(occ.id)}`,
        items: publicProducts.filter((item) => item.collections.includes(occ.id)),
      })),
    };
  }

  function renderGuide() {
    const host = document.getElementById("agentOccasionsHost");
    const jsonOut = document.getElementById("agentJsonOutput");
    const copyBtn = document.getElementById("copyAgentSummaryBtn");
    const copyStatus = document.getElementById("agentCopyStatus");
    const base = new URL(".", window.location.href).href;
    const publicProducts = getCatalog().map((p) => toPublicProduct(p, base));
    if (!host) return;

    injectJsonLd(publicProducts);
    const payload = buildStructuredPayload(publicProducts, base);
    if (jsonOut) jsonOut.textContent = JSON.stringify(payload, null, 2);

    host.replaceChildren();
    for (const occ of OCCASIONS) {
      const items = publicProducts.filter((p) => p.collections.includes(occ.id));
      if (!items.length) continue;

      const sec = document.createElement("section");
      sec.className = "agent-occasion-section";
      const h2 = document.createElement("h2");
      h2.textContent = `${occ.title} (${items.length})`;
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
        price.textContent = `${money(p.priceUSD)} · ${p.inStock ? "In Stock" : "Out of Stock"}`;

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
        `COKITOMI.SHOP — Complete Storefront Catalog (${publicProducts.length} Active Products):`,
        "Free US Shipping on orders $75+ | Checkout: cart.html",
        "",
      ];
      for (const col of payload.collections) {
        if (!col.items.length) continue;
        lines.push(`• ${col.title} (${col.items.length} items): ${col.description}`);
        for (const item of col.items) {
          lines.push(`  - ${item.name} (${money(item.priceUSD)}, ${item.inStock ? "In Stock" : "Out of Stock"}) -> ${item.url}`);
        }
      }
      try {
        await navigator.clipboard.writeText(lines.join("\n"));
        if (copyStatus) copyStatus.textContent = "Copied full storefront summary to clipboard!";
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
