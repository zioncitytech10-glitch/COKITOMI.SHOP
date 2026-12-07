const make = (tag, className = "", text) => {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined && text !== null) el.textContent = String(text);
  return el;
};

const money = (v) => (v === null || v === undefined || !Number.isFinite(Number(v)) ? "Unavailable" : new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(Number(v)));

export async function renderFinanceView(host, api) {
  host.replaceChildren(
    make("h2", "section-title", "Finance & Profit Ledger"),
    make("p", "section-copy", "Verified revenue (paid orders only), supplier & shipping costs, advertising spend, payment fees, refunds, and product/campaign profitability."),
  );

  const toolbar = make("div", "admin-toolbar");
  const startDate = make("input"); startDate.type = "date"; startDate.setAttribute("aria-label", "Start date");
  const endDate = make("input"); endDate.type = "date"; endDate.setAttribute("aria-label", "End date");
  const refreshBtn = make("button", "quiet-button", "Filter period"); refreshBtn.type = "button";
  toolbar.append(startDate, endDate, refreshBtn);
  host.append(toolbar);

  const notice = make("p", "admin-notice", "Loading verified financial summary…");
  host.append(notice);
  const content = make("div", "admin-product-list");
  host.append(content);

  async function load() {
    content.replaceChildren();
    notice.textContent = "Loading verified financial data…";
    try {
      const qs = new URLSearchParams();
      if (startDate.value) qs.set("start_date", startDate.value);
      if (endDate.value) qs.set("end_date", endDate.value);
      const [sumRes, expRes] = await Promise.all([
        api(`/api/admin/finance/summary?${qs.toString()}`),
        api(`/api/admin/finance/expenses?${qs.toString()}`),
      ]);
      const f = sumRes?.finance || {};
      const m = f.metrics || {};
      notice.textContent = f.paymentConfigured
        ? "Showing verified financial totals from paid orders, supplier costs, ad spend, and logged expenses."
        : "Payment processing is not active yet — Gross Revenue, Gross Profit, and Net Profit remain Unavailable (unpaid orders are never counted as revenue).";

      const kpiGrid = make("div", "metric-grid");
      const cards = [
        ["Gross Revenue", m.grossRevenue, "Verified paid orders only"],
        ["Supplier Expenses", m.supplierExpenses, "Verified unit costs + logged supplier expenses"],
        ["Shipping Expenses", m.shippingExpenses, "Verified US shipping + logged shipping"],
        ["Advertising Spend", m.advertisingSpend, "Synced Meta/TikTok spend + logged ad spend"],
        ["Payment Fees", m.paymentFees, "3% payment fee + logged fee adjustments"],
        ["Refunds", m.refunds, "Refunded orders + adjustments"],
        ["Gross Profit", m.grossProfit, "Revenue minus supplier, shipping & refunds"],
        ["Net Profit", m.netProfit, "After payment fees, ad spend & operating"],
      ];
      for (const [label, metric, note] of cards) {
        const unavail = metric?.status === "unavailable";
        const card = make("article", `metric-card${unavail ? " metric-unavailable" : ""}`);
        card.append(
          make("span", "metric-label", label),
          make("strong", "metric-value", unavail ? "Unavailable" : money(metric?.value)),
          make("span", "metric-note", metric?.reason || note),
        );
        kpiGrid.append(card);
      }
      content.append(kpiGrid);

      // Catalog unit margin verification (50% target)
      const marginCard = make("section", "admin-record");
      marginCard.append(make("h3", "", "Product Unit Margin & 50% Target Audit"));
      const catRows = f.catalogMarginOverview || [];
      if (!catRows.length) {
        marginCard.append(make("p", "muted", "No products in catalogue yet."));
      } else {
        const wrap = make("div", "table-wrap");
        const table = make("table", "admin-table");
        const thead = make("thead");
        const hr = make("tr");
        for (const h of ["Product", "Retail Price", "Supplier Cost", "US Shipping", "Landed Cost", "Unit Net Profit", "Net Margin", "50% Target"]) {
          hr.append(make("th", "", h));
        }
        thead.append(hr);
        const tbody = make("tbody");
        for (const p of catRows) {
          const tr = make("tr");
          for (const cell of [
            p.product_name,
            money(p.retail_price),
            money(p.supplier_price),
            money(p.shipping_cost),
            money(p.landed_cost),
            money(p.unit_net_profit),
            p.unit_net_margin_percent != null ? `${p.unit_net_margin_percent}%` : "Unavailable",
            p.meets_50_target === true ? "On target" : p.meets_50_target === false ? "Below 50%" : "Unverified",
          ]) {
            tr.append(make("td", "", cell));
          }
          tbody.append(tr);
        }
        table.append(thead, tbody); wrap.append(table); marginCard.append(wrap);
      }
      content.append(marginCard);

      // Campaign profitability
      const campCard = make("section", "admin-record");
      campCard.append(make("h3", "", "Campaign-Level Profitability"));
      const campRows = f.campaignProfitability || [];
      if (!campRows.length) {
        campCard.append(make("p", "muted", "No synced Meta or TikTok campaign snapshots in this period."));
      } else {
        const wrap = make("div", "table-wrap");
        const table = make("table", "admin-table");
        const thead = make("thead");
        const hr = make("tr");
        for (const h of ["Platform", "Campaign", "Ad Spend", "Conversion Value", "Net Ad Return", "ROAS"]) {
          hr.append(make("th", "", h));
        }
        thead.append(hr);
        const tbody = make("tbody");
        for (const c of campRows) {
          const tr = make("tr");
          for (const cell of [
            c.provider.toUpperCase(),
            c.campaign_name,
            money(c.spend),
            money(c.conversion_value),
            money(c.net_ad_return),
            c.roas != null ? `${c.roas}x` : "Unavailable",
          ]) {
            tr.append(make("td", "", cell));
          }
          tbody.append(tr);
        }
        table.append(thead, tbody); wrap.append(table); campCard.append(wrap);
      }
      content.append(campCard);

      // Verified Expense Ledger
      const expCard = make("section", "admin-record");
      expCard.append(make("h3", "", "Verified Business Expense Ledger"));
      const form = make("form", "admin-edit-form");

      const dateField = make("label", "admin-field");
      dateField.append(make("span", "", "Expense Date"));
      const dateInput = make("input"); dateInput.type = "date"; dateInput.name = "expense_date"; dateInput.value = new Date().toISOString().slice(0, 10); dateInput.required = true;
      dateField.append(dateInput);

      const catField = make("label", "admin-field");
      catField.append(make("span", "", "Category"));
      const catSelect = make("select"); catSelect.name = "category";
      for (const [val, label] of [
        ["supplier", "Supplier Cost"],
        ["shipping", "Shipping Expense"],
        ["advertising", "Advertising Spend"],
        ["payment_fee", "Payment Fee"],
        ["operating", "Operating Expense"],
        ["refund_adjustment", "Refund Adjustment"],
      ]) {
        const o = make("option", "", label); o.value = val; catSelect.append(o);
      }
      catField.append(catSelect);

      const descField = make("label", "admin-field");
      descField.append(make("span", "", "Description"));
      const descInput = make("input"); descInput.name = "description"; descInput.required = true; descInput.placeholder = "e.g. Packaging boxes or Meta ad invoice";
      descField.append(descInput);

      const amtField = make("label", "admin-field");
      amtField.append(make("span", "", "Amount (USD)"));
      const amtInput = make("input"); amtInput.type = "number"; amtInput.step = "0.01"; amtInput.min = "0.01"; amtInput.name = "amount"; amtInput.required = true;
      amtField.append(amtInput);

      const addBtn = make("button", "primary-button", "Record Expense"); addBtn.type = "submit";
      const formMsg = make("p", "admin-notice");
      form.append(dateField, catField, descField, amtField, addBtn, formMsg);
      expCard.append(form);

      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        addBtn.disabled = true;
        formMsg.textContent = "Recording expense…";
        const fd = new FormData(form);
        try {
          await api("/api/admin/finance/expenses", {
            method: "POST",
            body: JSON.stringify({
              expense_date: String(fd.get("expense_date")),
              category: String(fd.get("category")),
              description: String(fd.get("description")).trim(),
              amount: Number(fd.get("amount")),
            }),
          });
          await load();
        } catch (err) {
          formMsg.textContent = err.message;
          addBtn.disabled = false;
        }
      });

      const expenses = expRes?.expenses || [];
      if (!expenses.length) {
        expCard.append(make("p", "muted", "No manual business expenses recorded yet."));
      } else {
        const list = make("div", "admin-product-list");
        for (const exp of expenses) {
          const row = make("div", "supplier-variant");
          const info = make("div", "");
          info.append(
            make("strong", "", `${exp.description} · ${money(exp.amount)}`),
            make("p", "record-meta", `${exp.expense_date} · Category: ${exp.category.replaceAll("_", " ")}`),
          );
          const del = make("button", "danger-button", "Delete");
          del.type = "button";
          del.addEventListener("click", async () => {
            if (!window.confirm(`Delete expense "${exp.description}"?`)) return;
            del.disabled = true;
            try {
              await api(`/api/admin/finance/expenses/${exp.id}`, { method: "DELETE" });
              await load();
            } catch (err) {
              formMsg.textContent = err.message;
              del.disabled = false;
            }
          });
          row.append(info, del);
          list.append(row);
        }
        expCard.append(list);
      }
      content.append(expCard);
    } catch (error) {
      notice.textContent = error.message;
    }
  }

  refreshBtn.addEventListener("click", () => void load());
  await load();
}
