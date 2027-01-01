const make = (tag, className = "", text) => {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined && text !== null) el.textContent = String(text);
  return el;
};

const STOREFRONT_PAGES = [
  { file: "index.html", label: "Home Page (index.html)", desc: "Motion hero, collections, rewards tiers & AI concierge" },
  { file: "shop.html", label: "Shop Catalogue (shop.html)", desc: "All 70 active products with collection filters & cart" },
  { file: "collections.html", label: "Collections (collections.html)", desc: "All 10 curated gift & plush collections" },
  { file: "cart.html", label: "Shopping Bag (cart.html)", desc: "Cart review, Hug Points & checkout entry" },
  { file: "account.html", label: "Customer Account (account.html)", desc: "Sign In, Create Account, Orders & Human Check" },
  { file: "agent-guide.html", label: "AI Agent Guide (agent-guide.html)", desc: "Machine-readable public catalog for AI bots & owners" },
];

export async function renderOnlineStoreView(host, navigate, api = null) {
  host.replaceChildren(
    make("h2", "section-title", "Online Store — Preview & Settings"),
    make(
      "p",
      "section-copy",
      "Preview your live customer storefront on desktop or mobile (390px), inspect storefront info, and jump straight to editing products, collections, or promotions."
    )
  );

  // 1. Live Storefront Preview Card
  const previewCard = make("section", "viz-card store-preview-card");
  const previewHead = make("div", "store-preview-head");
  previewHead.append(make("h3", "viz-card-title", "Live Storefront Preview"));

  const controls = make("div", "store-preview-controls");
  const pageSelect = make("select");
  pageSelect.setAttribute("aria-label", "Preview page");
  for (const p of STOREFRONT_PAGES) {
    const opt = make("option", "", p.label);
    opt.value = p.file;
    pageSelect.append(opt);
  }

  const desktopBtn = make("button", "quiet-button is-selected-pill", "Desktop");
  desktopBtn.type = "button";
  const mobileBtn = make("button", "quiet-button", "Mobile (390px)");
  mobileBtn.type = "button";

  const openLiveLink = make("a", "primary-button store-open-btn", "Open Live Storefront ↗");
  openLiveLink.href = "index.html";
  openLiveLink.target = "_blank";
  openLiveLink.rel = "noopener noreferrer";

  controls.append(pageSelect, desktopBtn, mobileBtn, openLiveLink);
  previewHead.append(controls);
  previewCard.append(previewHead);

  const frameWrap = make("div", "store-iframe-wrap");
  const iframe = make("iframe", "store-iframe");
  iframe.title = "COKITOMI Online Store Live Preview";
  iframe.src = "index.html";
  frameWrap.append(iframe);
  previewCard.append(frameWrap);
  host.append(previewCard);

  pageSelect.addEventListener("change", () => {
    const target = pageSelect.value || "index.html";
    iframe.src = target;
    openLiveLink.href = target;
  });
  desktopBtn.addEventListener("click", () => {
    frameWrap.classList.remove("is-mobile-frame");
    desktopBtn.classList.add("is-selected-pill");
    mobileBtn.classList.remove("is-selected-pill");
  });
  mobileBtn.addEventListener("click", () => {
    frameWrap.classList.add("is-mobile-frame");
    mobileBtn.classList.add("is-selected-pill");
    desktopBtn.classList.remove("is-selected-pill");
  });

  // 2. Storefront Information & Quick Edit
  const twoCol = make("div", "two-col-grid");

  const infoCard = make("section", "admin-record");
  infoCard.append(make("h3", "", "Storefront Information & Preferences"));
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem("cokitomi_storefront_info") || "{}");
  } catch {}
  if (api) {
    try {
      const liveRes = await fetch("https://cokitomi-api.onrender.com/api/storefront/settings");
      const liveJson = await liveRes.json().catch(() => ({}));
      if (liveJson?.settings) {
        saved = {
          ...saved,
          storeName: liveJson.settings.brand_name,
          announcementText: liveJson.settings.announcement_text,
          freeShippingThreshold: liveJson.settings.free_shipping_threshold,
          supportEmail: liveJson.settings.support_email,
          deliveryWindow: liveJson.settings.delivery_window,
          heroTitle: liveJson.settings.hero_title,
          heroSubtitle: liveJson.settings.hero_subtitle,
        };
      }
    } catch {}
  }

  const form = make("form", "admin-edit-form");
  const addField = (name, label, defaultVal, type = "text") => {
    const wrap = make("label", "admin-field");
    wrap.append(make("span", "", label));
    const input = type === "textarea" ? make("textarea") : make("input");
    if (type !== "textarea") input.type = type;
    input.name = name;
    input.value = saved[name] ?? defaultVal;
    wrap.append(input);
    form.append(wrap);
  };

  addField("storeName", "Storefront Brand Name", "COKITOMI.SHOP");
  addField("storeUrl", "Live Storefront URL", "https://zioncitytech10-glitch.github.io/COKITOMI.SHOP/");
  addField("supportEmail", "Customer Support Email", "support@cokitomi.shop", "email");
  addField("freeShippingThreshold", "Free US Shipping Threshold (USD)", "75.00", "number");
  addField("announcementText", "Announcement Banner", "Free US Shipping on orders $75+ · PriceGuard Verified");
  addField("seoDescription", "SEO Store Description", "Thoughtful teddy bear gifts, preserved rose bouquets, and keepsakes for birthdays, anniversaries, and romantic moments.", "textarea");

  const saveBtn = make("button", "primary-button", "Save Storefront Info");
  saveBtn.type = "submit";
  const saveNotice = make("p", "admin-notice");
  saveNotice.setAttribute("role", "status");
  form.append(saveBtn, saveNotice);

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const payload = Object.fromEntries(fd.entries());
    try {
      localStorage.setItem("cokitomi_storefront_info", JSON.stringify(payload));
    } catch {}
    if (api) {
      saveBtn.disabled = true;
      saveNotice.textContent = "Publishing live storefront settings…";
      try {
        await api("/api/admin/storefront/settings", {
          method: "PATCH",
          body: JSON.stringify({
            brand_name: payload.storeName,
            announcement_text: payload.announcementText,
            free_shipping_threshold: Number(payload.freeShippingThreshold || 75),
            support_email: payload.supportEmail,
            hero_subtitle: payload.seoDescription,
          }),
        });
        saveNotice.textContent = "Live storefront settings published!";
      } catch (err) {
        saveNotice.textContent = err.message;
      } finally {
        saveBtn.disabled = false;
      }
    } else {
      saveNotice.textContent = "Storefront info saved locally.";
    }
  });

  infoCard.append(form);

  // 3. Quick Edit Shortcuts & Storefront Pages
  const pagesCard = make("section", "admin-record");
  pagesCard.append(make("h3", "", "Storefront Pages & Quick Edit"));

  const quickRow = make("div", "store-quick-actions");
  for (const [label, route] of [
    ["Edit Products & Prices →", "#/products"],
    ["Manage Collections →", "#/products/collections"],
    ["Edit Discounts & Promos →", "#/discounts"],
    ["View Web Traffic →", "#/analytics"],
    ["Catalog Feed CSV ↗", "https://cokitomi-api.onrender.com/api/catalog/feed.csv"],
  ]) {
    if (route.startsWith("http")) {
      const link = make("a", "quiet-button store-open-btn", label);
      link.href = route;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      quickRow.append(link);
    } else {
      const btn = make("button", "quiet-button", label);
      btn.type = "button";
      btn.addEventListener("click", () => {
        if (typeof navigate === "function") navigate(route);
      });
      quickRow.append(btn);
    }
  }
  pagesCard.append(quickRow);

  const pageList = make("div", "admin-product-list");
  for (const p of STOREFRONT_PAGES) {
    const row = make("div", "supplier-variant");
    const copy = make("div", "");
    copy.append(make("strong", "", p.label), make("p", "record-meta", p.desc));
    const btn = make("button", "quiet-button", "Preview");
    btn.type = "button";
    btn.addEventListener("click", () => {
      pageSelect.value = p.file;
      iframe.src = p.file;
      openLiveLink.href = p.file;
      previewCard.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    row.append(copy, btn);
    pageList.append(row);
  }
  pagesCard.append(pageList);

  twoCol.append(infoCard, pagesCard);
  host.append(twoCol);
}
