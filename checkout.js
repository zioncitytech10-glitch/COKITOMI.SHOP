(() => {
  "use strict";

  const API_BASE = "https://cokitomi-api.onrender.com";
  const money = (v) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(Number(v || 0));

  const banner = document.getElementById("checkoutBanner");
  const shell = document.getElementById("checkoutShell");
  const form = document.getElementById("checkoutForm");
  const countrySelect = document.getElementById("checkoutCountry");
  const discountInput = document.getElementById("discountInput");
  const applyDiscountBtn = document.getElementById("applyDiscountBtn");
  const discountStatus = document.getElementById("discountStatus");
  const submitBtn = document.getElementById("submitCheckoutBtn");
  const formMessage = document.getElementById("checkoutFormMessage");
  const itemsList = document.getElementById("checkoutItemsList");
  const quoteBadge = document.getElementById("quoteBadge");

  let activeDiscountCode = "";

  function loadBag() {
    try {
      const raw = JSON.parse(localStorage.getItem("cokitomi-cart") || "[]");
      if (!Array.isArray(raw)) return [];
      return raw
        .filter((i) => i && Number.isSafeInteger(Number(i.dbId || i.id)) && Number(i.dbId || i.id) > 0 && Number.isInteger(i.qty) && i.qty > 0)
        .map((i) => {
          const rawId = Number(i.dbId || i.id);
          const productId = rawId > 1_000_000_000 ? rawId - 1_000_000_000 : rawId;
          return { productId, quantity: i.qty };
        });
    } catch {
      return [];
    }
  }

  function showBanner(text, isSuccess = false) {
    banner.hidden = false;
    banner.className = `checkout-banner${isSuccess ? " is-success" : ""}`;
    banner.textContent = text;
  }

  const urlParams = new URLSearchParams(window.location.search);
  if (urlParams.get("status") === "success") {
    try { localStorage.removeItem("cokitomi-cart"); } catch {}
    showBanner("Thank you! Your payment was received and your COKITOMI gift order is being confirmed. View your order status anytime in My Account.", true);
    shell.hidden = true;
    return;
  }
  if (urlParams.get("status") === "cancelled") {
    showBanner("Payment was cancelled. Your bag items are still saved below whenever you are ready.");
  }

  const bag = loadBag();
  if (!bag.length) {
    shell.replaceChildren();
    const empty = document.createElement("div");
    empty.className = "catalogue-empty";
    const h2 = document.createElement("h2");
    h2.textContent = "Your shopping bag is empty.";
    const link = document.createElement("a");
    link.className = "button button-dark";
    link.href = "shop.html";
    link.textContent = "Browse Teddy Bears & Gifts";
    empty.append(h2, link);
    shell.append(empty);
    return;
  }

  async function prefillCustomer() {
    if (!window.cokitomiSupabase?.auth) return;
    const { data: { session } = {} } = await window.cokitomiSupabase.auth.getSession();
    if (!session?.user) return;
    const emailInput = document.getElementById("checkoutEmail");
    if (session.user.email && !emailInput.value) emailInput.value = session.user.email;
    const { data: profile } = await window.cokitomiSupabase
      .from("customer_profiles")
      .select("full_name, phone")
      .eq("id", session.user.id)
      .maybeSingle();
    if (profile?.full_name && !document.getElementById("checkoutName").value) {
      document.getElementById("checkoutName").value = profile.full_name;
    }
    if (profile?.phone && !document.getElementById("checkoutPhone").value) {
      document.getElementById("checkoutPhone").value = profile.phone;
    }
  }

  function renderQuote(quote) {
    itemsList.replaceChildren();
    for (const item of quote.items || []) {
      const row = document.createElement("div");
      row.className = "checkout-mini-row";
      const label = document.createElement("span");
      label.textContent = `${item.product_name} × ${item.quantity}`;
      const price = document.createElement("strong");
      price.textContent = money(item.line_total);
      row.append(label, price);
      itemsList.append(row);
    }

    document.getElementById("quoteSubtotal").textContent = money(quote.subtotal);
    const discountRow = document.getElementById("quoteDiscountRow");
    if (quote.discountTotal > 0) {
      discountRow.hidden = false;
      document.getElementById("quoteDiscount").textContent = `−${money(quote.discountTotal)}`;
    } else {
      discountRow.hidden = true;
    }
    document.getElementById("quoteShipping").textContent = quote.shippingTotal === 0 ? "Free" : money(quote.shippingTotal);
    document.getElementById("quoteTax").textContent = money(quote.taxTotal);
    document.getElementById("quoteTotal").textContent = money(quote.total);
    quoteBadge.textContent = "Verified by COKITOMI PriceGuard (free US shipping over $75).";
  }

  async function refreshQuote(codeOverride) {
    quoteBadge.textContent = "Verifying authoritative prices & stock…";
    try {
      const response = await fetch(`${API_BASE}/api/checkout/quote`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: bag,
          discountCode: codeOverride !== undefined ? codeOverride : (activeDiscountCode || undefined),
          shippingAddress: { country: countrySelect.value || "US" },
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || "Unable to verify catalogue prices for one or more items in your bag.");
      }
      renderQuote(data.quote);
      submitBtn.disabled = false;
      return data.quote;
    } catch (error) {
      quoteBadge.textContent = error.message;
      return null;
    }
  }

  countrySelect.addEventListener("change", () => { void refreshQuote(); });

  const emailInp = document.getElementById("checkoutEmail");
  const nameInp = document.getElementById("checkoutFullName");
  let abandonSentFor = "";
  const captureAbandoned = () => {
    const email = String(emailInp?.value || "").trim();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email === abandonSentFor) return;
    abandonSentFor = email;
    let sid = "";
    try { sid = sessionStorage.getItem("cokitomi_sid") || `chk-${Date.now()}`; } catch { sid = `chk-${Date.now()}`; }
    const subtotal = bag.reduce((s, item) => s + Number(item.qty || 1) * Number((window.COKITOMI_PRODUCTS_LIVE || window.COKITOMI_PRODUCTS || []).find((p) => Number(p.id) === Number(item.id))?.price || 0), 0);
    fetch(`${API_BASE}/api/checkout/abandon`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sessionId: sid,
        email,
        customerName: String(nameInp?.value || "").trim(),
        items: bag,
        subtotal,
      }),
    }).catch(() => {});
  };
  emailInp?.addEventListener("blur", captureAbandoned);
  emailInp?.addEventListener("change", captureAbandoned);

  applyDiscountBtn.addEventListener("click", async () => {
    const candidate = discountInput.value.trim().toUpperCase();
    if (!candidate) {
      activeDiscountCode = "";
      discountStatus.textContent = "Promo code cleared.";
      await refreshQuote("");
      return;
    }
    applyDiscountBtn.disabled = true;
    discountStatus.textContent = "Checking promo code…";
    const quote = await refreshQuote(candidate);
    applyDiscountBtn.disabled = false;
    if (quote?.discountCode) {
      activeDiscountCode = quote.discountCode;
      discountStatus.textContent = `Applied ${quote.discountCode} (−${money(quote.discountTotal)}).`;
    } else {
      activeDiscountCode = "";
      discountStatus.textContent = quoteBadge.textContent || "Invalid promo code.";
      await refreshQuote("");
    }
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    submitBtn.disabled = true;
    formMessage.textContent = "Reserving stock & initializing secure payment…";

    try {
      const formData = new FormData(form);
      let accessToken = null;
      if (window.cokitomiSupabase?.auth) {
        const { data: { session } = {} } = await window.cokitomiSupabase.auth.getSession();
        accessToken = session?.access_token || null;
      }

      let attributionChannel = "shop";
      let sessionId = "";
      try {
        attributionChannel = sessionStorage.getItem("cokitomi_channel") || "shop";
        sessionId = sessionStorage.getItem("cokitomi_sid") || "";
      } catch {}

      const payload = {
        email: String(formData.get("email") || "").trim(),
        items: bag,
        discountCode: activeDiscountCode || undefined,
        attributionChannel,
        sessionId: sessionId || undefined,
        shippingAddress: {
          fullName: String(formData.get("fullName") || "").trim(),
          line1: String(formData.get("line1") || "").trim(),
          line2: String(formData.get("line2") || "").trim(),
          city: String(formData.get("city") || "").trim(),
          state: String(formData.get("state") || "").trim(),
          postalCode: String(formData.get("postalCode") || "").trim(),
          country: String(formData.get("country") || "US").trim(),
          phone: String(formData.get("phone") || "").trim(),
        },
      };

      const response = await fetch(`${API_BASE}/api/checkout/session`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        },
        body: JSON.stringify(payload),
      });

      const result = await response.json().catch(() => ({}));
      if (response.ok && result.checkoutUrl) {
        window.location.assign(result.checkoutUrl);
        return;
      }

      if (result.code === "PAYMENT_PROVIDER_NOT_CONFIGURED") {
        formMessage.textContent = `PriceGuard quote (${money(result.quote?.total)}) and 20-minute stock reservation succeeded (Session ${result.checkoutSessionId}). Live card capture will activate automatically once Stripe keys are added on Render.`;
      } else {
        formMessage.textContent = result.error || "Checkout could not be completed. Please review your details.";
      }
    } catch {
      formMessage.textContent = "Network connection to COKITOMI Checkout timed out. Please try again.";
    } finally {
      submitBtn.disabled = false;
    }
  });

  void prefillCustomer();
  void refreshQuote();
})();
