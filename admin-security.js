const make = (tag, className = "", text) => {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined && text !== null) el.textContent = String(text);
  return el;
};

export async function renderSecurityView(host, api) {
  host.replaceChildren(
    make("h2", "section-title", "COKITOMI Security Engine & Discounts"),
    make(
      "p",
      "section-copy",
      "Manage PriceGuard promo codes and inspect real-time AccessGuard, FraudMonitor, PayGuard, and OrderGuard audit logs."
    )
  );

  // 1. PriceGuard Discount Code Creator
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
  valWrap.append(valInput);

  const minWrap = make("label", "admin-field");
  minWrap.append(make("span", "", "Minimum Subtotal (USD)"));
  const minInput = make("input");
  minInput.type = "number";
  minInput.step = "0.01";
  minInput.min = "0";
  minInput.value = "0";
  minInput.name = "min_subtotal";
  minWrap.append(minInput);

  const createBtn = make("button", "primary-button", "Create Discount Code");
  createBtn.type = "submit";
  const discountNotice = make("p", "admin-notice");
  discountNotice.setAttribute("role", "status");

  form.append(codeWrap, typeWrap, valWrap, minWrap, createBtn, discountNotice);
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
          make("p", "record-meta", `Min subtotal: $${Number(d.min_subtotal || 0).toFixed(2)} · Uses: ${d.uses_count}${d.max_uses ? `/${d.max_uses}` : ""} · ${d.is_active ? "Active" : "Disabled"}`)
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
    createBtn.disabled = true;
    discountNotice.textContent = "Creating…";
    const fd = new FormData(form);
    try {
      await api("/api/admin/discounts", {
        method: "POST",
        body: JSON.stringify({
          code: String(fd.get("code") || "").trim().toUpperCase(),
          discount_type: String(fd.get("discount_type")),
          discount_value: Number(fd.get("discount_value")),
          min_subtotal: Number(fd.get("min_subtotal") || 0),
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

  // 2. Security Audit Logs Viewer
  const logsCard = make("section", "admin-record");
  logsCard.style.marginTop = "18px";
  logsCard.append(make("h3", "", "Recent CSE Security Audit Logs"));
  const logsHost = make("div", "admin-product-list");
  logsCard.append(logsHost);
  host.append(logsCard);

  async function loadLogs() {
    logsHost.replaceChildren(make("p", "muted", "Loading security logs…"));
    try {
      const res = await api("/api/admin/security/logs");
      const logs = res?.logs || [];
      logsHost.replaceChildren();
      if (!logs.length) {
        logsHost.append(make("p", "muted", "No security audit events recorded yet."));
        return;
      }
      for (const entry of logs) {
        const item = make("div", "supplier-variant");
        const copy = make("div", "");
        copy.append(
          make("strong", "", `[${String(entry.severity).toUpperCase()}] ${entry.event_type}`),
          make("p", "record-meta", `${new Date(entry.created_at).toLocaleString()} · Route: ${entry.route || "—"} · IP hash: ${entry.ip_hash || "—"} · ${JSON.stringify(entry.details || {})}`)
        );
        item.append(copy);
        logsHost.append(item);
      }
    } catch (err) {
      logsHost.replaceChildren(make("p", "admin-notice", err.message));
    }
  }

  await Promise.all([loadDiscounts(), loadLogs()]);
}
