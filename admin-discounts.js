const make = (tag, className = "", text) => {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined && text !== null) el.textContent = String(text);
  return el;
};

export async function renderDiscountsView(host, api) {
  host.replaceChildren(
    make("h2", "section-title", "Discounts & Promotions"),
    make(
      "p",
      "section-copy",
      "Create and toggle PriceGuard-verified promo codes. Percentage discounts are server-capped at 50% to protect your target profit margin.",
    ),
  );

  const discountCard = make("section", "admin-record");
  discountCard.append(make("h3", "", "PriceGuard Approved Discount Codes"));

  const form = make("form", "admin-edit-form");
  const codeWrap = make("label", "admin-field");
  codeWrap.append(make("span", "", "Promo Code (e.g. WELCOME10)"));
  const codeInput = make("input");
  codeInput.name = "code";
  codeInput.required = true;
  codeWrap.append(codeInput);

  const typeWrap = make("label", "admin-field");
  typeWrap.append(make("span", "", "Discount Type"));
  const typeSelect = make("select");
  typeSelect.name = "discount_type";
  for (const [val, label] of [["percent", "Percentage (capped at 50%)"], ["fixed", "Fixed USD amount"]]) {
    const opt = make("option", "", label);
    opt.value = val;
    typeSelect.append(opt);
  }
  typeWrap.append(typeSelect);

  const valWrap = make("label", "admin-field");
  valWrap.append(make("span", "", "Value"));
  const valInput = make("input");
  valInput.type = "number";
  valInput.step = "0.01";
  valInput.min = "0.01";
  valInput.name = "discount_value";
  valInput.required = true;
  const valError = make("small", "admin-field-error");
  valError.setAttribute("role", "alert");
  valWrap.append(valInput, valError);

  const minWrap = make("label", "admin-field");
  minWrap.append(make("span", "", "Minimum Subtotal (USD)"));
  const minInput = make("input");
  minInput.type = "number";
  minInput.step = "0.01";
  minInput.min = "0";
  minInput.value = "0";
  minInput.name = "min_subtotal";
  minWrap.append(minInput);

  const descWrap = make("label", "admin-field");
  descWrap.append(make("span", "", "Campaign Note (optional)"));
  const descInput = make("input");
  descInput.name = "description";
  descInput.placeholder = "e.g. Holiday 2026 campaign";
  descWrap.append(descInput);

  const createBtn = make("button", "primary-button", "Create Discount Code");
  createBtn.type = "submit";
  const discountNotice = make("p", "admin-notice");
  discountNotice.setAttribute("role", "status");

  form.append(codeWrap, typeWrap, valWrap, minWrap, descWrap, createBtn, discountNotice);
  discountCard.append(form);

  const discountList = make("div", "admin-product-list");
  discountCard.append(discountList);
  host.append(discountCard);

  async function loadDiscounts() {
    discountList.replaceChildren(make("p", "muted", "Loading discount codes…"));
    try {
      const res = await api("/api/admin/discounts");
      const rows = res?.discounts || [];
      discountList.replaceChildren();
      if (!rows.length) {
        discountList.append(make("p", "muted", "No discount codes configured."));
        return;
      }
      for (const d of rows) {
        const row = make("div", "supplier-variant");
        const label = d.discount_type === "percent" ? `${d.discount_value}% off` : `$${Number(d.discount_value).toFixed(2)} off`;
        const info = make("div", "");
        info.append(
          make("strong", "", `${d.code} · ${label}`),
          make("p", "record-meta", `Min subtotal: $${Number(d.min_subtotal || 0).toFixed(2)} · Uses: ${d.uses_count}${d.max_uses ? `/${d.max_uses}` : ""} · ${d.is_active ? "Active" : "Disabled"}${d.description ? ` · ${d.description}` : ""}`),
        );
        const toggle = make("button", "quiet-button", d.is_active ? "Disable" : "Enable");
        toggle.type = "button";
        toggle.addEventListener("click", async () => {
          toggle.disabled = true;
          try {
            await api(`/api/admin/discounts/${d.id}`, {
              method: "PATCH",
              body: JSON.stringify({ is_active: !d.is_active }),
            });
            await loadDiscounts();
          } catch (err) {
            discountNotice.textContent = err.message;
            toggle.disabled = false;
          }
        });
        row.append(info, toggle);
        discountList.append(row);
      }
    } catch (err) {
      discountList.replaceChildren(make("p", "admin-notice", err.message));
    }
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    valError.textContent = "";
    const fd = new FormData(form);
    const discountType = String(fd.get("discount_type"));
    const discountValue = Number(fd.get("discount_value"));

    if (!Number.isFinite(discountValue) || discountValue <= 0) {
      valError.textContent = "Enter a valid discount amount greater than 0.";
      valInput.focus();
      return;
    }
    if (discountType === "percent" && discountValue > 50) {
      valError.textContent = "Percentage discounts cannot exceed 50%.";
      valInput.focus();
      return;
    }

    createBtn.disabled = true;
    discountNotice.textContent = "Creating…";
    try {
      await api("/api/admin/discounts", {
        method: "POST",
        body: JSON.stringify({
          code: String(fd.get("code") || "").trim().toUpperCase(),
          discount_type: discountType,
          discount_value: discountValue,
          min_subtotal: Number(fd.get("min_subtotal") || 0),
          description: String(fd.get("description") || "").trim() || null,
        }),
      });
      form.reset();
      discountNotice.textContent = "Discount code created.";
      await loadDiscounts();
    } catch (err) {
      discountNotice.textContent = err.message;
    } finally {
      createBtn.disabled = false;
    }
  });

  await loadDiscounts();
}
