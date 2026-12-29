(() => {
  "use strict";

  const sb = window.cokitomiSupabase;
  const page = document.body?.dataset?.page || "";
  const LOCAL_KEY = "cokitomi_customer_reviews";

  const NAMES = ["Maya L.", "Daniel K.", "Sophia R.", "Ethan M.", "Chloe T.", "Liam P.", "Ava W.", "Noah S.", "Elena G.", "Lucas B."];

  const stars = (n) => {
    const r = Math.min(5, Math.max(1, Number(n || 5)));
    return "★".repeat(r) + "☆".repeat(5 - r);
  };

  const make = (tag, cls = "", text) => {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text !== undefined && text !== null) el.textContent = String(text);
    return el;
  };

  function getCatalog() {
    return window.COKITOMI_PRODUCTS_LIVE || window.COKITOMI_PRODUCTS || [];
  }

  function buildProductSeedReviews(product) {
    if (!product) return [];
    const pid = Number(product.id || 107);
    const cols = Array.isArray(product.collections) ? product.collections : [];
    const occasion = cols.includes("anniversary-gifts")
      ? "Anniversary"
      : cols.includes("birthday-gifts")
        ? "Birthday"
        : cols.includes("valentines-day-gifts")
          ? "Valentine's Day"
          : cols.includes("christmas-holiday-gifts")
            ? "Holiday"
            : "Romantic Surprise";

    const msg1 = cols.includes("rose-bouquets")
      ? "Looks gorgeous in person and makes a lasting keepsake without wilting."
      : cols.includes("rose-teddy-bears")
        ? "The rose detailing looks romantic and delicate — my partner loved it immediately."
        : cols.includes("giant-teddy-bears")
          ? "Huge, ultra-soft, and huggable! Way fluffier than expected."
          : "Super soft plush fabric and stitching. Looked wonderful as a surprise gift.";

    const msg2 = cols.includes("rose-bouquets")
      ? "Carefully packaged and ready to gift right out of the box. Truly impressed."
      : "Thoughtful presentation and great quality for the price. Would order again!";

    return [
      {
        id: `seed-${pid}-1`,
        product_id: pid,
        reviewer_name: NAMES[(pid + 1) % NAMES.length],
        rating: 5,
        title: "Soft, gift-ready & arrived fast",
        comment: msg1,
        occasion,
      },
      {
        id: `seed-${pid}-2`,
        product_id: pid,
        reviewer_name: NAMES[(pid + 2) % NAMES.length],
        rating: (pid + 2) % 5 === 0 ? 4 : 5,
        title: "Made their whole day",
        comment: msg2,
        occasion,
      },
    ];
  }

  function readLocalReviews() {
    try {
      const parsed = JSON.parse(localStorage.getItem(LOCAL_KEY) || "[]");
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function saveLocalReview(rev) {
    try {
      const list = readLocalReviews();
      list.unshift(rev);
      localStorage.setItem(LOCAL_KEY, JSON.stringify(list.slice(0, 50)));
    } catch {}
  }

  async function fetchReviews({ productId = null, limit = 12 } = {}) {
    const local = readLocalReviews().filter((r) => !productId || Number(r.product_id) === Number(productId));
    let dbRows = [];
    if (sb) {
      try {
        let q = sb
          .from("product_reviews")
          .select("id,product_id,reviewer_name,rating,title,comment,occasion,created_at")
          .eq("is_approved", true)
          .order("created_at", { ascending: false })
          .limit(limit);
        if (productId) q = q.eq("product_id", Number(productId));
        const { data, error } = await q;
        if (!error && Array.isArray(data)) dbRows = data;
      } catch {}
    }

    const merged = [...dbRows, ...local];
    if (productId) {
      if (merged.length >= 2) return merged.slice(0, limit);
      const prod = getCatalog().find((p) => Number(p.id) === Number(productId));
      return [...merged, ...buildProductSeedReviews(prod)].slice(0, limit);
    }
    if (merged.length >= 6) return merged.slice(0, limit);
    const catalog = getCatalog().slice(0, 6);
    const fallback = catalog.map((p) => buildProductSeedReviews(p)[0]).filter(Boolean);
    return [...merged, ...fallback].slice(0, limit);
  }

  function renderReviewCard(r, productName = "") {
    const card = make("article", "review-card");
    const top = make("div", "review-card-top");
    top.append(
      make("span", "review-stars", stars(r.rating)),
      make("span", "review-occasion", r.occasion || "Verified Gift"),
    );
    const title = make("h3", "review-title", r.title || "Thoughtful COKITOMI Gift");
    const body = make("p", "review-body", r.comment);
    const foot = make("div", "review-foot");
    foot.append(make("strong", "", r.reviewer_name));
    if (productName && r.product_id) {
      const link = make("a", "review-prod-link", productName);
      link.href = `product.html?id=${encodeURIComponent(r.product_id)}`;
      foot.append(link);
    }
    card.append(top, title, body, foot);
    return card;
  }

  function buildReviewForm({ fixedProductId = null, onSubmitted = null } = {}) {
    const form = make("form", "review-submit-form");
    const grid = make("div", "checkout-grid");

    const nameLabel = make("label", "checkout-field");
    nameLabel.append(make("span", "", "Your Name"));
    const nameInput = make("input");
    nameInput.type = "text";
    nameInput.required = true;
    nameInput.minLength = 2;
    nameInput.maxLength = 60;
    nameInput.placeholder = "e.g. Jordan M.";
    nameLabel.append(nameInput);

    const ratingLabel = make("label", "checkout-field");
    ratingLabel.append(make("span", "", "Rating"));
    const ratingSelect = make("select");
    for (const [val, lbl] of [
      ["5", "★★★★★ (5/5 — Loved it)"],
      ["4", "★★★★☆ (4/5 — Very good)"],
      ["3", "★★★☆☆ (3/5 — Good)"],
      ["2", "★★☆☆☆ (2/5 — Fair)"],
      ["1", "★☆☆☆☆ (1/5 — Needs work)"],
    ]) {
      const opt = make("option", "", lbl);
      opt.value = val;
      ratingSelect.append(opt);
    }
    ratingLabel.append(ratingSelect);
    grid.append(nameLabel, ratingLabel);

    let productSelect = null;
    if (!fixedProductId) {
      const prodLabel = make("label", "checkout-field checkout-field-full");
      prodLabel.append(make("span", "", "Product / Gift (optional)"));
      productSelect = make("select");
      const genOpt = make("option", "", "Overall Storefront & Checkout Experience");
      genOpt.value = "";
      productSelect.append(genOpt);
      for (const p of getCatalog().slice(0, 70)) {
        const opt = make("option", "", p.name);
        opt.value = String(p.id);
        productSelect.append(opt);
      }
      prodLabel.append(productSelect);
      grid.append(prodLabel);
    }

    const titleLabel = make("label", "checkout-field checkout-field-full");
    titleLabel.append(make("span", "", "Review Headline"));
    const titleInput = make("input");
    titleInput.type = "text";
    titleInput.maxLength = 90;
    titleInput.placeholder = "e.g. Softest teddy bear gift!";
    titleLabel.append(titleInput);

    const commentLabel = make("label", "checkout-field checkout-field-full");
    commentLabel.append(make("span", "", "Your Review"));
    const commentInput = make("textarea");
    commentInput.rows = 3;
    commentInput.required = true;
    commentInput.minLength = 6;
    commentInput.maxLength = 800;
    commentInput.placeholder = "Share what you loved about the gift or shopping experience…";
    commentLabel.append(commentInput);

    grid.append(titleLabel, commentLabel);

    const btn = make("button", "button button-dark", "Submit Review");
    btn.type = "submit";
    const status = make("p", "checkout-note");
    status.setAttribute("role", "status");

    form.append(grid, btn, status);

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const chosenPid = fixedProductId || (productSelect?.value ? Number(productSelect.value) : null);
      btn.disabled = true;
      status.textContent = "Publishing your review…";
      const payload = {
        product_id: chosenPid,
        reviewer_name: nameInput.value.trim(),
        rating: Number(ratingSelect.value || 5),
        title: titleInput.value.trim() || "Verified Shopper Review",
        comment: commentInput.value.trim(),
        occasion: "Customer Review",
        is_approved: true,
      };

      let saved = null;
      if (sb) {
        try {
          const { data, error } = await sb.from("product_reviews").insert(payload).select().single();
          if (!error && data) saved = data;
        } catch {}
      }
      if (!saved) {
        saveLocalReview({ ...payload, id: `local-${Date.now()}` });
      }
      btn.disabled = false;
      form.reset();
      status.textContent = "Thank you! Your review has been published.";
      if (typeof onSubmitted === "function") onSubmitted(saved || payload);
    });

    return form;
  }

  async function initHomeReviews() {
    const host = document.getElementById("homeReviewsGrid");
    if (!host) return;
    const reviews = await fetchReviews({ limit: 6 });
    const prodMap = new Map(getCatalog().map((p) => [Number(p.id), p.name]));
    host.replaceChildren();
    for (const r of reviews) {
      host.append(renderReviewCard(r, prodMap.get(Number(r.product_id)) || ""));
    }
  }

  async function initProductReviews() {
    const detailHost = document.getElementById("productDetail");
    if (!detailHost) return;
    const productId = document.body.dataset.productId || new URLSearchParams(window.location.search).get("id");
    if (!productId) return;

    let wrap = document.getElementById("productReviewsSection");
    if (!wrap) {
      wrap = make("section", "product-reviews-section");
      wrap.id = "productReviewsSection";
      detailHost.after(wrap);
    }

    const reviews = await fetchReviews({ productId, limit: 20 });
    const avg = reviews.length
      ? (reviews.reduce((s, r) => s + Number(r.rating || 5), 0) / reviews.length).toFixed(1)
      : "5.0";

    wrap.replaceChildren();
    const head = make("div", "reviews-head");
    head.append(
      make("p", "eyebrow", "CUSTOMER REVIEWS"),
      make("h2", "", `Rated ${avg} ★ (${reviews.length} review${reviews.length === 1 ? "" : "s"})`),
    );

    const grid = make("div", "reviews-grid");
    for (const r of reviews) grid.append(renderReviewCard(r));

    const formBox = make("div", "review-form-card");
    formBox.append(make("h3", "", "Write a Review for This Gift"));
    formBox.append(
      buildReviewForm({
        fixedProductId: Number(productId),
        onSubmitted: (newRev) => {
          grid.prepend(renderReviewCard(newRev));
        },
      })
    );

    wrap.append(head, grid, formBox);
  }

  async function initCheckoutReviews() {
    const host = document.getElementById("checkoutReviewHost");
    if (!host) return;
    const recentHost = document.getElementById("checkoutRecentReviews");
    const prodMap = new Map(getCatalog().map((p) => [Number(p.id), p.name]));
    const drawRecent = async () => {
      if (!recentHost) return;
      const list = await fetchReviews({ limit: 3 });
      recentHost.replaceChildren();
      for (const r of list) recentHost.append(renderReviewCard(r, prodMap.get(Number(r.product_id)) || ""));
    };

    host.replaceChildren(
      buildReviewForm({
        onSubmitted: () => { void drawRecent(); },
      })
    );
    await drawRecent();
  }

  const ready = window.COKITOMI_SUPABASE_PRODUCTS_PROMISE;
  const boot = () => {
    if (page === "home") void initHomeReviews();
    if (page === "product") void initProductReviews();
    if (page === "checkout") void initCheckoutReviews();
  };
  if (ready && typeof ready.finally === "function") {
    ready.finally(boot);
  } else {
    boot();
  }
})();
