(() => {
  if (window.__cokitomiStorefrontInitialized) return;
  window.__cokitomiStorefrontInitialized = true;

  const demoProductsBySlug = new Map(
    (window.COKITOMI_PRODUCTS || []).map(product => [product.slug, {
      ...product,
      additionalImages: [...(product.additionalImages || [])],
      collections: [...(product.collections || [])],
      specifications: [...(product.specifications || [])]
    }])
  );
  const products = (window.COKITOMI_PRODUCTS || []).map(product => ({
    ...product,
    additionalImages: [...(product.additionalImages || [])],
    collections: [...(product.collections || [])],
    specifications: [...(product.specifications || [])]
  }));
  const collections = window.COKITOMI_COLLECTIONS || [];
  const money = value => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(value);
  const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, character => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
  const FALLBACK_IMAGE = "assets/story/frame-001.jpg";
  let supabaseSyncDone = false;
  const safeCatalogueImage = value => {
    if (typeof value !== "string") return FALLBACK_IMAGE;
    const image = value.trim();
    return /^(https:\/\/|http:\/\/|assets\/|\/)/i.test(image) && !image.startsWith("//") ? image : FALLBACK_IMAGE;
  };
  const getProduct = id => products.find(product => product.id === Number(id));
  const productUrl = id => {
    const product = getProduct(id);
    return product?.catalogueSource === "supabase" ? `product.html?id=${encodeURIComponent(product.id)}`
      : product?.slug ? `product-${product.slug}.html` : `product.html?id=${encodeURIComponent(id)}`;
  };

  function loadCart() {
    try {
      const saved = JSON.parse(localStorage.getItem("cokitomi-cart") || "[]");
      if (!Array.isArray(saved)) return [];
      return saved
        .filter(item => item && Number.isSafeInteger(Number(item.id)) && Number(item.id) > 0 && Number.isInteger(item.qty) && item.qty > 0)
        .map(item => ({
          id: Number(item.id),
          dbId: Number.isSafeInteger(Number(item.dbId)) && Number(item.dbId) > 0 ? Number(item.dbId) : Number(item.id),
          qty: item.qty
        }));
    } catch {
      return [];
    }
  }

  let cart = loadCart();
  const page = document.body.dataset.page || "home";

  function mountShell() {
    const navItems = [
      ["home", "Home", "index.html"],
      ["shop", "Shop All", "shop.html"],
      ["collections", "Collections", "collections.html"],
      ["about", "Our Story", "about.html"],
      ["faq", "FAQ", "faq.html"],
      ["contact", "Contact", "contact.html"],
      ["account", "My Account", "account.html"]
    ];
    const headerHost = document.getElementById("siteHeader");
    if (headerHost) {
      headerHost.innerHTML = `
        <div class="announcement">A little joy, delivered to your door <span>♡</span> Thoughtful gifts for every occasion</div>
        <header class="site-header">
          <a class="logo logo-with-img" href="index.html" aria-label="COKITOMI home"><img src="assets/cokitomi-logo.webp" alt="COKITOMI" class="brand-logo-img"></a>
          <button class="menu-toggle" id="menuToggle" type="button" aria-label="Open navigation menu" aria-expanded="false" aria-controls="mainNav">☰</button>
          <nav class="main-nav" id="mainNav" aria-label="Main navigation">
            ${navItems.map(([key, label, href]) => `<a href="${href}"${page === key ? ' aria-current="page"' : ""}>${label}</a>`).join("")}
            <a class="mobile-cart-link" href="cart.html">Shopping Bag</a>
          </nav>
          <button class="cart-button" id="openCart" type="button" aria-label="Open shopping bag">Bag <span id="cartCount" aria-live="polite">0</span></button>
        </header>`;
    }

    const footerHost = document.getElementById("siteFooter");
    if (footerHost) {
      footerHost.innerHTML = `
        <footer class="footer">
          <a class="logo footer-logo logo-with-img" href="index.html" aria-label="COKITOMI home"><img src="assets/cokitomi-logo.webp" alt="COKITOMI" class="brand-logo-img is-footer"></a>
          <p>For every hug that needs sending. ♡</p>
          <nav class="footer-links" aria-label="Footer navigation">
            <a href="shop.html">Shop</a><a href="collections.html">Collections</a><a href="about.html">Our story</a>
            <a href="shipping-policy.html">Shipping Policy</a><a href="refund-policy.html">Refund Policy</a>
            <a href="privacy-policy.html">Privacy Policy</a><a href="terms.html">Terms &amp; Conditions</a>
            <a href="faq.html">FAQ</a><a href="contact.html">Contact</a><a href="account.html">My account</a><a href="cart.html">Shopping bag</a>
          </nav>
          <small>© <span>${new Date().getFullYear()}</span> COKITOMI.SHOP · support@cokitomi.shop · All rights reserved.</small>
          <p class="demo-disclaimer">PriceGuard verified checkout · Free US shipping over $75</p>
        </footer>`;
    }

    const cartHost = document.getElementById("sharedCart");
    if (cartHost) {
      cartHost.innerHTML = `
        <div class="cart-overlay" id="cartOverlay" aria-hidden="true"></div>
        <aside class="cart-drawer" id="cartDrawer" role="dialog" aria-modal="true" aria-labelledby="cartTitle" aria-hidden="true" inert>
          <div class="cart-head"><h2 id="cartTitle">Your bag <span id="drawerCount">(0)</span></h2><button id="closeCart" type="button" aria-label="Close bag">×</button></div>
          <div class="cart-items" id="cartItems"></div>
          <div class="cart-bottom">
            <div class="subtotal"><span>Subtotal</span><strong id="cartSubtotal">$0.00</strong></div>
            <p>Shipping and promo codes verified at checkout.</p>
            <a class="button button-dark checkout-button" id="drawerCheckoutBtn" href="checkout.html">Proceed to Checkout</a>
            <a class="cart-page-link" href="cart.html">View shopping bag</a>
            <small>Protected by COKITOMI PriceGuard · Free US shipping over $75.</small>
          </div>
        </aside>`;
    }

    document.getElementById("menuToggle")?.addEventListener("click", toggleMenu);
    document.getElementById("openCart")?.addEventListener("click", openCart);
    document.getElementById("closeCart")?.addEventListener("click", closeCart);
    document.getElementById("cartOverlay")?.addEventListener("click", closeCart);
    document.getElementById("mainNav")?.addEventListener("click", event => {
      if (event.target.closest("a")) closeMenu();
    });
  }

  function productBadges(product) {
    return [product.isBestseller ? "Bestseller" : "", product.isNew ? "New" : "", product.cardLabel || ""]
      .filter(Boolean)
      .map(label => `<span class="badge">${escapeHtml(label)}</span>`)
      .join("");
  }

  function cleanStorefrontCopy(text) {
    return String(text || "")
      .replace(/\[xlmodel\]-\[[^\]]*\]-\[\d+\]/gi, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function productCard(product) {
    const name = escapeHtml(product.name);
    const image = escapeHtml(safeCatalogueImage(product.image));
    const url = escapeHtml(productUrl(product.id));
    const rawDesc = cleanStorefrontCopy(product.description);
    const shortDesc = rawDesc.length > 105 ? `${rawDesc.slice(0, 102).trimEnd()}…` : rawDesc;
    const colObj = collections.find(c => (product.collections || []).includes(c.id));
    const colLabel = colObj ? escapeHtml(colObj.name) : "COKITOMI";
    const qty = product.stockQuantity;
    const stockBadge = qty === 0
      ? `<span class="product-stock-pill is-out">Out of stock</span>`
      : qty !== null && qty !== undefined && Number(qty) <= 10
        ? `<span class="product-stock-pill is-low">Only ${Number(qty)} left</span>`
        : `<span class="product-stock-pill is-in">In stock · Ready to ship</span>`;
    return `<article class="product-card">
      <a class="product-image" href="${url}" aria-label="View ${name}">
        <img src="${image}" alt="${name}" loading="lazy" decoding="async" referrerpolicy="no-referrer">
        <span class="product-badges">${productBadges(product)}</span>
      </a>
      <div class="product-info">
        <span class="product-collection-tag">${colLabel}</span>
        <h3><a href="${url}">${name}</a></h3>
        <p>${escapeHtml(shortDesc)}</p>
        ${stockBadge}
        <span class="price">${money(product.price)}</span>
        <div class="product-actions">
          <a class="button button-light view-product" href="${url}">View Product</a>
          <button class="button button-dark product-add" type="button" data-add-to-bag="${product.id}" aria-label="Add ${name} to bag">Add to Bag</button>
        </div>
      </div>
    </article>`;
  }

  function collectionCard(collection) {
    const matching = products.filter(product => product.collections.includes(collection.id));
    const countLabel = matching.length
      ? `${matching.length} product${matching.length === 1 ? "" : "s"}`
      : "Coming soon";
    const colName = escapeHtml(collection.name);
    const colImage = escapeHtml(safeCatalogueImage(matching[0]?.image || collection.image));
    const colDesc = escapeHtml(collection.description);
    return `<article class="collection-card">
      <a class="collection-image" href="shop.html?collection=${encodeURIComponent(collection.id)}" aria-label="Browse ${colName}">
        <img src="${colImage}" alt="${colName}" loading="lazy" decoding="async" referrerpolicy="no-referrer">
      </a>
      <div class="collection-card-copy">
        <p class="eyebrow">${countLabel}</p>
        <h3><a href="shop.html?collection=${encodeURIComponent(collection.id)}">${colName}</a></h3>
        <p>${colDesc}</p>
        <a class="text-link" href="shop.html?collection=${encodeURIComponent(collection.id)}">Explore collection →</a>
      </div>
    </article>`;
  }

  function renderProducts(targetId, list) {
    const target = document.getElementById(targetId);
    if (target) target.innerHTML = list.length
      ? list.map(productCard).join("")
      : `<div class="catalogue-empty"><p>No products are assigned to this collection yet.</p><a class="text-link" href="shop.html">Browse all products →</a></div>`;
  }

  function initHome() {
    const featured = document.getElementById("featuredProducts");
    if (featured) {
      const seenCollections = new Set();
      const diverse = [];
      for (const p of products) {
        const c = p.collections?.[0] || "other";
        if (!seenCollections.has(c)) {
          seenCollections.add(c);
          diverse.push(p);
        }
      }
      const featuredList = diverse
        .concat(products.filter(p => !diverse.includes(p)))
        .slice(0, 8);
      renderProducts("featuredProducts", featuredList);
      const featuredSection = featured.closest(".section");
      if (featuredSection) featuredSection.hidden = featuredList.length === 0;
    }
    const bestsellers = document.getElementById("bestsellerProducts");
    if (bestsellers) {
      const bestsellersList = products.filter(product => product.isBestseller);
      renderProducts("bestsellerProducts", bestsellersList);
      const bestSection = bestsellers.closest(".home-best");
      if (bestSection) bestSection.hidden = bestsellersList.length === 0;
    }
    const featuredCollections = document.getElementById("featuredCollections");
    if (featuredCollections) featuredCollections.innerHTML = collections.slice(0, 4).map(collectionCard).join("");
  }

  function initShop() {
    const grid = document.getElementById("shopGrid");
    if (!grid) return;
    const search = document.getElementById("productSearch");
    const collectionFilter = document.getElementById("shopCollection");
    const sort = document.getElementById("shopSort");
    const params = new URLSearchParams(window.location.search);
    const initialCollection = params.get("collection");
    const initialQuery = params.get("q");
    if (initialQuery && search) search.value = initialQuery;
    collectionFilter.innerHTML = `<option value="">All Products</option>${collections.map(collection => `<option value="${escapeHtml(collection.id)}">${escapeHtml(collection.name)}</option>`).join("")}`;
    if (initialCollection && collections.some(collection => collection.id === initialCollection)) collectionFilter.value = initialCollection;

    const update = () => {
      const query = search.value.trim().toLowerCase();
      const collectionId = collectionFilter.value;
      const sortMode = sort.value;
      let list = products.filter(product =>
        (!collectionId || product.collections.includes(collectionId)) &&
        (!query || `${product.name} ${product.description} ${product.detailDescription}`.toLowerCase().includes(query))
      );
      if (sortMode === "low") list.sort((a, b) => a.price - b.price);
      if (sortMode === "high") list.sort((a, b) => b.price - a.price);
      if (sortMode === "newest") list.sort((a, b) => b.newestRank - a.newestRank);
      renderProducts("shopGrid", list);
      const status = document.getElementById("shopResultCount");
      if (status) status.textContent = `${list.length} product${list.length === 1 ? "" : "s"}`;
    };
    search.addEventListener("input", update);
    collectionFilter.addEventListener("change", update);
    sort.addEventListener("change", update);
    window.COKITOMI_REFRESH_SHOP = update;
    update();
  }

  function initCollections() {
    const target = document.getElementById("collectionGrid");
    if (target) target.innerHTML = collections.map(collectionCard).join("");
  }

  function initProductPage() {
    const target = document.getElementById("productDetail");
    if (!target) return;
    const productId = document.body.dataset.productId || new URLSearchParams(window.location.search).get("id");
    const product = getProduct(productId);
    if (!product) {
      if (!supabaseSyncDone && window.COKITOMI_SUPABASE_PRODUCTS_PROMISE) {
        target.innerHTML = `<div class="catalogue-empty"><p>Loading gift details…</p></div>`;
        return;
      }
      target.innerHTML = `<div class="catalogue-empty"><h2>We couldn’t find that product.</h2><p>This product may have been removed. Browse our available catalogue to find your gift.</p><a class="button button-dark" href="shop.html">Shop all products</a></div>`;
      return;
    }
    const images = [...new Set([product.image, ...(product.additionalImages || [])])].map(safeCatalogueImage).filter(Boolean);
    const related = products
      .filter(item => item.id !== product.id && item.collections.some(id => product.collections.includes(id)))
      .concat(products.filter(item => item.id !== product.id && !item.collections.some(id => product.collections.includes(id))))
      .slice(0, 3);
    const collection = collections.find(item => product.collections.includes(item.id));
    const breadcrumb = document.getElementById("productBreadcrumb");
    if (breadcrumb) breadcrumb.textContent = collection?.name || "Shop All";
    document.title = `${product.name} | COKITOMI`;
    const metaDesc = document.querySelector('meta[name="description"]');
    if (metaDesc) {
      metaDesc.setAttribute("content", String(cleanStorefrontCopy(product.description || product.detailDescription) || product.name).slice(0, 160));
    }
    const oldLd = document.getElementById("productSchemaJsonLd");
    if (oldLd) oldLd.remove();
    const ldScript = document.createElement("script");
    ldScript.type = "application/ld+json";
    ldScript.id = "productSchemaJsonLd";
    ldScript.textContent = JSON.stringify({
      "@context": "https://schema.org",
      "@type": "Product",
      name: product.name,
      image: images,
      description: String(cleanStorefrontCopy(product.detailDescription || product.description) || product.name).slice(0, 400),
      brand: { "@type": "Brand", name: "COKITOMI" },
      offers: {
        "@type": "Offer",
        priceCurrency: "USD",
        price: Number(product.price || 0).toFixed(2),
        availability: Number(product.stockQuantity) === 0 ? "https://schema.org/OutOfStock" : "https://schema.org/InStock",
        url: window.location.href,
      },
    });
    document.head.append(ldScript);
    const productName = escapeHtml(product.name);
    target.innerHTML = `
      <div class="product-detail-layout">
        <div class="detail-gallery">
          <img class="detail-main-image" id="detailMainImage" src="${escapeHtml(images[0])}" alt="${productName}" referrerpolicy="no-referrer">
          <div class="detail-thumbnails" id="detailThumbnails" aria-label="Product image gallery">
            ${images.map((image, index) => `<button class="detail-thumbnail${index === 0 ? " is-selected" : ""}" type="button" data-detail-image="${index}" aria-label="View image ${index + 1} of ${productName}" aria-pressed="${index === 0}"><img src="${escapeHtml(image)}" alt="" referrerpolicy="no-referrer"></button>`).join("")}
          </div>
        </div>
        <div class="detail-copy">
          <p class="eyebrow">${escapeHtml(collection?.name || "COKITOMI")}</p>
          <h1>${productName}</h1>
          <p class="detail-price">${money(product.price)}</p>
          <p class="detail-description">${escapeHtml(cleanStorefrontCopy(product.detailDescription))}</p>
          <p class="detail-availability">${product.catalogueSource === "supabase" ? "Verified storefront listing · Protected by COKITOMI PriceGuard." : "Curated gift listing · Price and stock verified at checkout."}</p>
        <section class="specifications" aria-labelledby="specificationsTitle">
          <h2 id="specificationsTitle">Product details</h2>
          <dl>${(product.specifications || []).map(specification => `<div><dt>${escapeHtml(specification.label)}</dt><dd>${escapeHtml(specification.value)}</dd></div>`).join("")}</dl>
        </section>
          <div class="detail-actions">
            <label class="quantity-label" for="productQuantity">Quantity</label>
            <input id="productQuantity" type="number" min="1" step="1" value="1" inputmode="numeric">
            <button class="button button-dark" type="button" data-add-to-bag="${product.id}" data-quantity-input="productQuantity">Add to Bag</button>
          </div>
          <p class="detail-checkout-note">Protected by COKITOMI PriceGuard · Free US shipping over $75.</p>
        </div>
      </div>
      <section class="related-section" aria-labelledby="relatedTitle">
        <div class="section-heading"><h2 id="relatedTitle">You may also love</h2><a class="text-link" href="shop.html">Shop all →</a></div>
        <div class="product-grid related-products">${related.map(productCard).join("")}</div>
      </section>`;
    target.querySelector("#detailThumbnails")?.addEventListener("click", event => {
      const button = event.target.closest("[data-detail-image]");
      if (!button) return;
      const index = Number(button.dataset.detailImage);
      document.getElementById("detailMainImage").src = images[index];
      target.querySelectorAll(".detail-thumbnail").forEach(thumbnail => {
        const selected = thumbnail === button;
        thumbnail.classList.toggle("is-selected", selected);
        thumbnail.setAttribute("aria-pressed", String(selected));
      });
    });
  }

  function emptyCartMarkup() {
    return `<div class="empty-cart cart-empty-state">
      <img src="${escapeHtml(products[0]?.image || "")}" alt="A soft teddy bear sitting with a cosy blanket">
      <h2>Your bag is waiting for a little love.</h2>
      <a class="button button-dark" href="shop.html">Continue Shopping</a>
    </div>`;
  }

  function cartRow(item, pageView = false) {
    const product = getProduct(item.id);
    const safeId = Number(item.id);
    const safeQty = Number(item.qty);
    if (!product) return `<article class="cart-item${pageView ? " cart-page-item" : ""}">
      <div class="cart-item-copy"><h3>Catalogue item unavailable</h3><p>Product details could not be loaded. This saved item remains in your bag.</p>
        <div class="cart-quantity" aria-label="Quantity controls for unavailable item">
          <button type="button" data-cart-step="-1" data-product-id="${safeId}" aria-label="Decrease unavailable item quantity">−</button>
          <span>Qty ${safeQty}</span>
          <button type="button" data-cart-step="1" data-product-id="${safeId}" aria-label="Increase unavailable item quantity">+</button>
        </div><button class="remove-item" type="button" data-remove-product="${safeId}">Remove</button>
      </div><strong class="cart-line-total">Unavailable</strong>
    </article>`;
    const name = escapeHtml(product.name);
    const image = escapeHtml(product.image);
    const url = escapeHtml(productUrl(product.id));
    return `<article class="cart-item${pageView ? " cart-page-item" : ""}">
      <a class="cart-item-image" href="${url}"><img src="${image}" alt="${name}"></a>
      <div class="cart-item-copy">
        <h3><a href="${url}">${name}</a></h3>
        <p>${money(product.price)} each</p>
        <div class="cart-quantity" aria-label="Quantity controls for ${name}">
          <button type="button" data-cart-step="-1" data-product-id="${product.id}" aria-label="Decrease ${name} quantity">−</button>
          <span>Qty ${item.qty}</span>
          <button type="button" data-cart-step="1" data-product-id="${product.id}" aria-label="Increase ${name} quantity">+</button>
        </div>
        <button class="remove-item" type="button" data-remove-product="${product.id}">Remove</button>
      </div>
      <strong class="cart-line-total">${money(product.price * item.qty)}</strong>
    </article>`;
  }

  function cartTotals() {
    const count = cart.reduce((total, item) => total + item.qty, 0);
    const hasUnavailable = cart.some(item => !getProduct(item.id));
    const subtotal = cart.reduce((total, item) => total + (getProduct(item.id)?.price || 0) * item.qty, 0);
    return { count, subtotal, hasUnavailable };
  }

  function renderCart() {
    const { count, subtotal, hasUnavailable } = cartTotals();
    const countBadge = document.getElementById("cartCount");
    if (countBadge) countBadge.textContent = count;
    const drawerCount = document.getElementById("drawerCount");
    if (drawerCount) drawerCount.textContent = `(${count})`;
    const drawerSubtotal = document.getElementById("cartSubtotal");
    if (drawerSubtotal) drawerSubtotal.textContent = hasUnavailable ? "Unavailable" : money(subtotal);
    const drawerItems = document.getElementById("cartItems");
    if (drawerItems) drawerItems.innerHTML = cart.length ? cart.map(item => cartRow(item)).join("") : emptyCartMarkup();

    const pageItems = document.getElementById("cartPageItems");
    if (pageItems) pageItems.innerHTML = cart.length ? cart.map(item => cartRow(item, true)).join("") : emptyCartMarkup();
    const pageSubtotal = document.getElementById("cartPageSubtotal");
    if (pageSubtotal) pageSubtotal.textContent = hasUnavailable ? "Unavailable" : money(subtotal);
    const pageCount = document.getElementById("cartPageCount");
    if (pageCount) pageCount.textContent = `${count} item${count === 1 ? "" : "s"}`;
    const drawerCheckoutBtn = document.getElementById("drawerCheckoutBtn");
    if (drawerCheckoutBtn) drawerCheckoutBtn.hidden = count <= 0;
    const pageCheckoutBtn = document.getElementById("pageCheckoutBtn");
    if (pageCheckoutBtn) pageCheckoutBtn.hidden = count <= 0;
  }

  function saveCart() {
    try { localStorage.setItem("cokitomi-cart", JSON.stringify(cart)); } catch { /* local cart remains in memory */ }
    renderCart();
  }

  function pruneUnavailableCartItems() {
    const nextCart = [];
    let changed = false;
    for (const item of cart) {
      const match = products.find(product =>
        product.id === Number(item.id)
        || product.databaseId === Number(item.dbId)
        || product.databaseId === Number(item.id)
      );
      if (!match) {
        changed = true;
        continue;
      }
      const nextId = match.id;
      const nextDbId = match.databaseId || match.id;
      if (nextId !== item.id || nextDbId !== item.dbId) changed = true;
      nextCart.push({ id: nextId, dbId: nextDbId, qty: item.qty });
    }
    if (changed) {
      cart = nextCart;
      try { localStorage.setItem("cokitomi-cart", JSON.stringify(cart)); } catch { /* local cart remains in memory */ }
    }
  }

  function applySupabaseProducts(rows) {
    if (!Array.isArray(rows)) return false;
    const liveProducts = [];
    const seenIds = new Set();
    rows.forEach((row, index) => {
      if (!row || row.is_active !== true || typeof row.slug !== "string") return;
      if (String(row.currency || "USD").trim().toUpperCase() !== "USD") return;
      const databaseId = Number(row.id);
      if (!Number.isSafeInteger(databaseId) || databaseId < 1 || seenIds.has(databaseId)) return;
      const demoMeta = demoProductsBySlug.get(row.slug);
      const rowCollections = Array.isArray(row.collection_ids)
        ? row.collection_ids.filter(value => typeof value === "string")
        : [];
      const primaryImage = safeCatalogueImage(row.image_url) || safeCatalogueImage(demoMeta?.image || "");
      const name = typeof row.name === "string" && row.name.trim() ? row.name.trim() : (demoMeta?.name || "");
      const price = Number(row.price);
      if (!name || !primaryImage || !Number.isFinite(price) || price < 0) return;
      const gallery = [primaryImage, ...(Array.isArray(row.gallery_urls) ? row.gallery_urls : []), ...(demoMeta?.additionalImages || [])]
        .map(safeCatalogueImage)
        .filter((image, idx, arr) => image && image !== primaryImage && arr.indexOf(image) === idx);
      seenIds.add(databaseId);
      liveProducts.push({
        id: databaseId,
        databaseId,
        slug: row.slug,
        name,
        price,
        description: typeof row.description === "string" && row.description.trim() ? row.description.trim() : (demoMeta?.description || ""),
        detailDescription: typeof row.detail_description === "string" && row.detail_description.trim() ? row.detail_description.trim() : (demoMeta?.detailDescription || ""),
        image: primaryImage,
        additionalImages: gallery,
        specifications: demoMeta?.specifications ? [...demoMeta.specifications] : [],
        collections: rowCollections.length ? rowCollections : (demoMeta?.collections ? [...demoMeta.collections] : []),
        isBestseller: rowCollections.includes("best-sellers"),
        isNew: true,
        cardLabel: demoMeta?.cardLabel || "",
        newestRank: index + 1,
        catalogueSource: "supabase",
        stockQuantity: row.stock_quantity,
      });
    });

    products.length = 0;
    products.push(...liveProducts);
    window.COKITOMI_PRODUCTS_LIVE = products;
    pruneUnavailableCartItems();
    return true;
  }

  function refreshCatalogueFromSupabase(rows) {
    supabaseSyncDone = true;
    if (!applySupabaseProducts(rows)) {
      initProductPage();
      return;
    }
    initHome();
    initCollections();
    window.COKITOMI_REFRESH_SHOP?.();
    initProductPage();
    renderCart();
    window.dispatchEvent(new CustomEvent("cokitomi:products-updated", { detail: { products } }));
  }

  function addToCart(id, quantity = 1) {
    const product = getProduct(id);
    if (!product) return;
    const number = Number(quantity);
    const amount = Number.isFinite(number) ? Math.max(1, Math.floor(number)) : 1;
    const existing = cart.find(item => item.id === product.id);
    if (existing) {
      existing.qty += amount;
      existing.dbId = product.databaseId || product.id;
    } else {
      cart.push({ id: product.id, dbId: product.databaseId || product.id, qty: amount });
    }
    saveCart();
    openCart();
  }

  function updateQuantity(id, quantity) {
    const item = cart.find(entry => entry.id === Number(id));
    if (!item) return;
    const parsed = Number(quantity);
    if (!Number.isFinite(parsed) || parsed < 1) {
      cart = cart.filter(entry => entry.id !== Number(id));
    } else {
      item.qty = Math.floor(parsed);
    }
    saveCart();
  }

  function stepQuantity(id, amount) {
    const item = cart.find(entry => entry.id === Number(id));
    if (item) updateQuantity(id, item.qty + amount);
  }

  function removeFromCart(id) {
    cart = cart.filter(item => item.id !== Number(id));
    saveCart();
  }

  function openCart() {
    const drawer = document.getElementById("cartDrawer");
    if (!drawer) return;
    drawer.inert = false;
    drawer.setAttribute("aria-hidden", "false");
    drawer.classList.add("show");
    document.getElementById("cartOverlay").classList.add("show");
    document.getElementById("closeCart").focus();
  }

  function closeCart() {
    const drawer = document.getElementById("cartDrawer");
    if (!drawer) return;
    drawer.classList.remove("show");
    document.getElementById("cartOverlay").classList.remove("show");
    drawer.setAttribute("aria-hidden", "true");
    drawer.inert = true;
    document.getElementById("openCart")?.focus();
  }

  function closeMenu() {
    const menu = document.getElementById("mainNav");
    const toggle = document.getElementById("menuToggle");
    if (!menu || !toggle) return;
    menu.classList.remove("open");
    toggle.setAttribute("aria-expanded", "false");
    toggle.setAttribute("aria-label", "Open navigation menu");
  }

  function toggleMenu() {
    const menu = document.getElementById("mainNav");
    const toggle = document.getElementById("menuToggle");
    const open = toggle.getAttribute("aria-expanded") !== "true";
    toggle.setAttribute("aria-expanded", String(open));
    toggle.setAttribute("aria-label", open ? "Close navigation menu" : "Open navigation menu");
    menu.classList.toggle("open", open);
  }

  function initContactForm() {
    const form = document.getElementById("contactForm");
    if (!form) return;
    form.addEventListener("submit", event => {
      event.preventDefault();
      document.getElementById("contactFeedback").textContent = "This demo form does not send messages yet. Please email hello@cokitomi.shop and we’ll be happy to help.";
      form.reset();
    });
  }

  function bindSharedActions() {
    document.addEventListener("error", event => {
      const img = event.target;
      if (img && img.tagName === "IMG" && !img.dataset.fallbackApplied) {
        img.dataset.fallbackApplied = "1";
        img.src = FALLBACK_IMAGE;
      }
    }, true);

    document.addEventListener("click", event => {
      const add = event.target.closest("[data-add-to-bag]");
      if (add) {
        const quantityInput = add.dataset.quantityInput ? document.getElementById(add.dataset.quantityInput) : null;
        addToCart(add.dataset.addToBag, quantityInput?.value || 1);
        return;
      }
      const step = event.target.closest("[data-cart-step]");
      if (step) { stepQuantity(step.dataset.productId, Number(step.dataset.cartStep)); return; }
      const remove = event.target.closest("[data-remove-product]");
      if (remove) removeFromCart(remove.dataset.removeProduct);
    });

    document.addEventListener("change", event => {
      const quantity = event.target.closest("[data-cart-quantity]");
      if (quantity) updateQuantity(quantity.dataset.productId, quantity.value);
    });

    document.addEventListener("keydown", event => {
      const drawer = document.getElementById("cartDrawer");
      if (event.key === "Escape") {
        if (drawer?.classList.contains("show")) closeCart();
        else closeMenu();
      }
      if (event.key === "Tab" && drawer?.classList.contains("show")) {
        const focusable = [...drawer.querySelectorAll('button:not(:disabled),a[href],select:not(:disabled),[tabindex]:not([tabindex="-1"])')];
        const first = focusable[0], last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    });
  }

  function initIntro() {
    if (page !== "home") return;

    const overlay = document.createElement("div");
    overlay.className = "cokitomi-intro";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-label", "Welcome to COKITOMI");

    const stage = document.createElement("div");
    stage.className = "intro-stage";

    const emblem = document.createElement("div");
    emblem.className = "intro-logo-emblem";
    emblem.setAttribute("aria-hidden", "true");
    emblem.innerHTML = `<svg viewBox="0 0 220 220" fill="none" xmlns="http://www.w3.org/2000/svg">
      <circle cx="110" cy="110" r="102" fill="#f8e8e3" stroke="#d98e87" stroke-width="2.5"/>
      <circle cx="110" cy="110" r="90" fill="#fff8f5" stroke="#eadbd5" stroke-width="1.5" stroke-dasharray="4 5"/>
      <circle cx="75" cy="70" r="18" fill="#f2d3ca" stroke="#d98e87" stroke-width="2"/>
      <circle cx="145" cy="70" r="18" fill="#f2d3ca" stroke="#d98e87" stroke-width="2"/>
      <circle cx="110" cy="112" r="46" fill="#fff" stroke="#d98e87" stroke-width="2.2"/>
      <path d="M110 144c-11-9-21-17-21-27a11.5 11.5 0 0 1 21-6.5A11.5 11.5 0 0 1 131 117c0 10-10 18-21 27Z" fill="#d98e87" opacity=".32"/>
      <circle cx="94" cy="105" r="3.5" fill="#302522"/>
      <circle cx="126" cy="105" r="3.5" fill="#302522"/>
      <ellipse cx="110" cy="115" rx="7" ry="5" fill="#b96d68"/>
    </svg>`;

    const wordmark = document.createElement("div");
    wordmark.className = "intro-wordmark";
    const letters = ["c", "o", "k", "i", "t", "o", "m", "i", "."];
    letters.forEach((char, idx) => {
      const span = document.createElement("span");
      span.className = `intro-letter intro-l-${idx + 1}${char === "." ? " intro-letter-dot" : ""}`;
      span.textContent = char;
      span.addEventListener("click", (event) => {
        event.stopPropagation();
        span.classList.remove("is-bounced");
        void span.offsetWidth;
        span.classList.add("is-bounced");
      });
      wordmark.append(span);
    });

    const subtitle = document.createElement("p");
    subtitle.className = "intro-subtitle";
    subtitle.textContent = "GIFTS THAT MAKE YOU SMILE";

    const skipBtn = document.createElement("button");
    skipBtn.type = "button";
    skipBtn.className = "intro-skip";
    skipBtn.textContent = "Enter Store →";

    stage.append(emblem, wordmark, subtitle, skipBtn);
    overlay.append(stage);
    document.body.classList.add("intro-active");
    document.body.append(overlay);

    let finished = false;
    const finishIntro = () => {
      if (finished) return;
      finished = true;
      try { sessionStorage.setItem("cokitomi_intro_seen", "1"); } catch {}
      overlay.classList.add("is-leaving");
      document.body.classList.remove("intro-active");
      window.setTimeout(() => overlay.remove(), 680);
    };

    skipBtn.addEventListener("click", finishIntro);
    overlay.addEventListener("click", () => {
      if (overlay.classList.contains("is-assembled")) finishIntro();
    });

    window.setTimeout(() => {
      if (!finished) overlay.classList.add("is-assembled");
    }, 1450);

    window.setTimeout(finishIntro, 3400);
  }

  initIntro();
  mountShell();
  bindSharedActions();
  initHome();
  initShop();
  initCollections();
  initProductPage();
  initContactForm();
  renderCart();
  if (window.COKITOMI_SUPABASE_PRODUCTS_PROMISE && typeof window.COKITOMI_SUPABASE_PRODUCTS_PROMISE.then === "function") {
    window.COKITOMI_SUPABASE_PRODUCTS_PROMISE
      .then(refreshCatalogueFromSupabase)
      .catch(() => console.warn("COKITOMI: Supabase catalogue unavailable; using local products."));
  }

  // First-party, cookie-free storefront web traffic analytics
  function initStorefrontTraffic() {
    const TELEMETRY_URL = "https://cokitomi-api.onrender.com/api/telemetry/visit";
    const getSid = () => {
      try {
        let sid = sessionStorage.getItem("cokitomi_sid");
        if (!sid) {
          sid = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
          sessionStorage.setItem("cokitomi_sid", sid);
        }
        return sid;
      } catch {
        return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
      }
    };
    const detectDevice = () => {
      if (navigator.webdriver || document.body.dataset.page === "agent-guide") return "agentic";
      const w = window.innerWidth || 1024;
      if (w <= 640) return "mobile";
      if (w <= 1024) return "tablet";
      return "desktop";
    };
    const detectChannel = () => {
      const qs = new URLSearchParams(window.location.search);
      const utm = (qs.get("utm_source") || "").toLowerCase();
      const ref = (document.referrer || "").toLowerCase();
      const src = `${utm} ${ref}`;
      let detected = "";
      if (qs.has("gclid") || src.includes("google")) detected = "google";
      else if (src.includes("instagram") || utm === "ig") detected = "instagram";
      else if (qs.has("fbclid") || src.includes("facebook") || src.includes("fb.") || utm === "fb" || utm === "meta") detected = "instagram";
      else if (qs.has("ttclid") || src.includes("tiktok")) detected = "tiktok";
      else if (ref && !ref.includes(window.location.hostname)) detected = "direct";
      try {
        if (detected) {
          sessionStorage.setItem("cokitomi_channel", detected);
          return detected;
        }
        return sessionStorage.getItem("cokitomi_channel") || "shop";
      } catch {
        return detected || "shop";
      }
    };
    const sendEvent = (eventType) => {
      try {
        fetch(TELEMETRY_URL, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          keepalive: true,
          body: JSON.stringify({
            sessionId: getSid(),
            eventType,
            pagePath: window.location.pathname || "/",
            deviceType: detectDevice(),
            channel: detectChannel(),
          }),
        }).catch(() => {});
      } catch {}
    };

    const pageType = document.body.dataset.page || "";
    sendEvent(pageType === "checkout" ? "checkout_start" : "page_view");
    document.addEventListener("click", (e) => {
      if (e.target.closest("[data-add-to-bag], [data-add-to-cart]")) {
        sendEvent("add_to_bag");
      }
    });
  }

  initStorefrontTraffic();

  // Apply live storefront settings from Admin -> Online Store
  fetch("https://cokitomi-api.onrender.com/api/storefront/settings")
    .then((r) => (r.ok ? r.json() : null))
    .then((data) => {
      const s = data?.settings;
      if (!s) return;
      const ann = document.querySelector(".announcement");
      if (ann) {
        if (s.announcement_enabled === false) ann.hidden = true;
        else if (s.announcement_text) ann.textContent = s.announcement_text;
      }
    })
    .catch(() => {});
})();
