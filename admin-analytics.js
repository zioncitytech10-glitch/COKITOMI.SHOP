const make = (tag, className = "", text) => {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined && text !== null) el.textContent = String(text);
  return el;
};

const money = (v) => (v === null || v === undefined || !Number.isFinite(Number(v)) ? "Unavailable" : new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(Number(v)));
const num = (v) => (v === null || v === undefined || !Number.isFinite(Number(v)) ? "Unavailable" : new Intl.NumberFormat("en-US").format(Number(v)));

export async function renderAnalyticsView(host, api) {
  host.replaceChildren(
    make("h2", "section-title", "Analytics"),
    make("p", "section-copy", "Verified sales trends, product performance, customer growth, checkout conversion, marketing attribution, and website traffic integration status."),
  );

  const notice = make("p", "admin-notice", "Loading verified analytics…");
  host.append(notice);

  try {
    const res = await api("/api/admin/analytics/summary");
    const a = res?.analytics || {};
    notice.remove();

    // 1. Sales Trends with Period Tabs
    const trendsCard = make("section", "admin-record");
    trendsCard.append(make("h3", "", "Sales Trends (Verified Paid Orders Only)"));
    const periodBar = make("div", "admin-filter-pills");
    const periods = [["daily", "Daily (14d)"], ["weekly", "Weekly (12w)"], ["monthly", "Monthly (12m)"], ["yearly", "Yearly"]];
    let activePeriod = "daily";
    const trendHost = make("div", "");

    const drawTrends = () => {
      trendHost.replaceChildren();
      if (a.salesTrends?.status !== "available") {
        trendHost.append(make("p", "notice is-warning", a.salesTrends?.reason || "Sales trends unavailable until payment processing is active."));
        return;
      }
      const rows = a.salesTrends[activePeriod] || [];
      if (!rows.length) {
        trendHost.append(make("p", "muted", "No verified paid orders recorded in this period yet."));
        return;
      }
      const wrap = make("div", "table-wrap");
      const table = make("table", "admin-table");
      const thead = make("thead");
      const hr = make("tr");
      for (const h of ["Period", "Verified Paid Orders", "Verified Revenue"]) hr.append(make("th", "", h));
      thead.append(hr);
      const tbody = make("tbody");
      for (const r of rows) {
        const tr = make("tr");
        tr.append(make("td", "", r.period), make("td", "", num(r.orders)), make("td", "", money(r.revenue)));
        tbody.append(tr);
      }
      table.append(thead, tbody);
      wrap.append(table);
      trendHost.append(wrap);
    };

    for (const [key, label] of periods) {
      const btn = make("button", `quiet-button${key === activePeriod ? " is-selected-pill" : ""}`, label);
      btn.type = "button";
      btn.addEventListener("click", () => {
        activePeriod = key;
        periodBar.querySelectorAll("button").forEach((b) => b.classList.remove("is-selected-pill"));
        btn.classList.add("is-selected-pill");
        drawTrends();
      });
      periodBar.append(btn);
    }
    trendsCard.append(periodBar, trendHost);
    drawTrends();
    host.append(trendsCard);

    // 2. Conversion & Customer Growth KPIs
    const kpiGrid = make("div", "metric-grid admin-record-spaced");
    const conv = a.conversionPerformance || {};
    const cg = a.customerGrowth || {};
    for (const [label, val, sub, unavail] of [
      ["Checkout Sessions", num(conv.checkoutSessionsCreated), "Verified PriceGuard checkout quotes", false],
      ["Verified Paid Orders", num(conv.verifiedPaidOrders), "Orders confirmed by PayGuard", conv.status !== "available"],
      ["Checkout Conversion Rate", conv.checkoutConversionRate != null ? `${conv.checkoutConversionRate}%` : "Unavailable", conv.reason || "Paid orders / checkout sessions", conv.status !== "available"],
      ["Customer Profiles", num(cg.totalProfiles), `Repeat buyers: ${num(cg.repeatBuyers)}`, false],
    ]) {
      const card = make("article", `metric-card${unavail ? " metric-unavailable" : ""}`);
      card.append(make("span", "metric-label", label), make("strong", "metric-value", val), make("span", "metric-note", sub));
      kpiGrid.append(card);
    }
    host.append(kpiGrid);

    // 3. Product Performance & Customer Growth side by side
    const twoCol = make("div", "two-col-grid admin-record-spaced");

    const prodCard = make("section", "admin-record");
    prodCard.append(make("h3", "", "Product Performance"));
    if (!(a.productPerformance || []).length) {
      prodCard.append(make("p", "muted", "No verified paid product sales recorded yet."));
    } else {
      const wrap = make("div", "table-wrap");
      const t = make("table", "admin-table");
      const th = make("thead");
      const hr = make("tr");
      for (const h of ["Product", "Units Sold", "Orders", "Revenue"]) hr.append(make("th", "", h));
      th.append(hr);
      const tb = make("tbody");
      for (const p of a.productPerformance) {
        const tr = make("tr");
        tr.append(make("td", "", p.product_name), make("td", "", num(p.units_sold)), make("td", "", num(p.order_count)), make("td", "", money(p.revenue)));
        tb.append(tr);
      }
      t.append(th, tb); wrap.append(t); prodCard.append(wrap);
    }

    const growthCard = make("section", "admin-record");
    growthCard.append(make("h3", "", "Customer Growth (Monthly Signups)"));
    if (!(cg.monthlySignups || []).length) {
      growthCard.append(make("p", "muted", "No customer profile signups recorded yet."));
    } else {
      const wrap = make("div", "table-wrap");
      const t = make("table", "admin-table");
      const th = make("thead");
      const hr = make("tr");
      for (const h of ["Month", "New Customers"]) hr.append(make("th", "", h));
      th.append(hr);
      const tb = make("tbody");
      for (const m of cg.monthlySignups) {
        const tr = make("tr");
        tr.append(make("td", "", m.period), make("td", "", num(m.new_customers)));
        tb.append(tr);
      }
      t.append(th, tb); wrap.append(t); growthCard.append(wrap);
    }
    twoCol.append(prodCard, growthCard);
    host.append(twoCol);

    // 4. Website Activity & Traffic Sources (Honest status — never fabricated)
    const webCard = make("section", "admin-record admin-record-spaced");
    webCard.append(make("h3", "", "Website Activity & Traffic Sources"));
    const wt = a.websiteTraffic || {};
    if (wt.status === "unavailable") {
      webCard.append(make("p", "notice is-warning", wt.reason));
      const ul = make("ul", "record-meta");
      for (const opt of wt.recommendedIntegrations || []) {
        ul.append(make("li", "", `${opt.name} — ${opt.privacy}`));
      }
      webCard.append(ul);
    } else {
      webCard.append(make("p", "notice is-success", `Connected provider: ${wt.provider}. ${wt.note || ""}`));
    }
    host.append(webCard);
  } catch (error) {
    notice.textContent = error.message;
  }
}
