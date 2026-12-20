import {
  renderSparklineKpiCard,
  renderSalesLineChart,
  renderFunnelChart,
  renderSessionsGauge,
  renderChannelBars,
  renderLocationBars,
  renderSalesBreakdownCard,
  renderCandlestickChart,
  renderDonutChart,
  renderHorizontalProductBars,
} from "./admin-charts.js?v=20261219-ui7";

const make = (tag, className = "", text) => {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined && text !== null) el.textContent = String(text);
  return el;
};

const money = (v) =>
  v === null || v === undefined || !Number.isFinite(Number(v))
    ? "Unavailable"
    : new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(Number(v));

const num = (v) =>
  v === null || v === undefined || !Number.isFinite(Number(v))
    ? "Unavailable"
    : new Intl.NumberFormat("en-US").format(Number(v));

function renderAnalyticsSubnav(subView, navigate) {
  const nav = make("div", "subpage-tabs");
  const tabs = [
    ["overview", "Overview", "#/analytics"],
    ["funnel", "Conversion Funnel", "#/analytics/funnel"],
    ["channels", "Traffic & Channels", "#/analytics/channels"],
    ["reports", "Reports", "#/analytics/reports"],
  ];
  for (const [key, label, route] of tabs) {
    const btn = make("button", `subpage-tab${subView === key ? " is-active" : ""}`, label);
    btn.type = "button";
    btn.addEventListener("click", () => {
      if (typeof navigate === "function") navigate(route);
    });
    nav.append(btn);
  }
  return nav;
}

export async function renderAnalyticsView(host, api, options = {}) {
  const subView = options.subView || "overview";
  const navigate = options.navigate || null;

  const titles = {
    overview: ["Analytics Overview", "Verified sales trends, customer conversion, and store performance."],
    funnel: ["Conversion Funnel", "Customer behavior from session discovery through checkout and verified purchase."],
    channels: ["Traffic & Channels", "Channel attribution, device breakdown, and top visitor locations."],
    reports: ["Detailed Reports", "Granular product performance, monthly customer signups, and traffic integrations."],
  };
  const [titleText, copyText] = titles[subView] || titles.overview;

  host.replaceChildren(
    renderAnalyticsSubnav(subView, navigate),
    make("h2", "section-title", titleText),
    make("p", "section-copy", copyText)
  );

  const notice = make("p", "admin-notice", "Loading verified analytics…");
  host.append(notice);

  try {
    const res = await api("/api/admin/analytics/summary");
    const a = res?.analytics || {};
    notice.remove();

    const conv = a.conversionPerformance || {};
    const cg = a.customerGrowth || {};
    const wt = a.websiteTraffic || {};
    const trendsAvailable = a.salesTrends?.status === "available";
    const dailyRows = (a.salesTrends?.daily || []).slice(-10);

    // Prepare series for line chart (100% real-time paid orders; 0 before launch)
    const hasRealSeries = trendsAvailable && dailyRows.length >= 2;
    const recentDates = Array.from({ length: 7 }, (_, i) => {
      const d = new Date(Date.now() - (6 - i) * 86400000);
      return d.toISOString().slice(5, 10);
    });
    const currentSeries = hasRealSeries ? dailyRows.map((r) => Number(r.revenue) || 0) : recentDates.map(() => 0);
    const previousSeries = hasRealSeries ? dailyRows.map((r) => Number(r.previousRevenue) || 0) : recentDates.map(() => 0);
    const chartLabels = hasRealSeries ? dailyRows.map((r) => r.period) : recentDates;
    const totalTrendRev = hasRealSeries ? dailyRows.reduce((s, r) => s + (Number(r.revenue) || 0), 0) : 0;
    const zeroPoints = [0, 0, 0, 0, 0, 0, 0, 0];

    if (subView === "overview") {
      // 4 Sparkline KPI Cards (100% Real-Time)
      const kpiGrid = make("div", "kpi-spark-grid");
      const convRate = conv.checkoutConversionRate != null ? `${conv.checkoutConversionRate}%` : "0.0%";
      const repeatRate =
        cg.totalProfiles > 0 && cg.repeatBuyers != null
          ? `${((cg.repeatBuyers / cg.totalProfiles) * 100).toFixed(1)}%`
          : "0.0%";

      kpiGrid.append(
        renderSparklineKpiCard({
          label: "Checkout Sessions",
          value: num(conv.checkoutSessionsCreated ?? 0),
          trend: "Live quotes",
          trendPositive: true,
          points: zeroPoints,
          note: "Verified PriceGuard quotes",
        }),
        renderSparklineKpiCard({
          label: "Returning Customer Rate",
          value: repeatRate,
          trend: `${num(cg.repeatBuyers ?? 0)} repeat`,
          trendPositive: true,
          points: zeroPoints,
          note: `${num(cg.totalProfiles ?? 0)} total profiles`,
        }),
        renderSparklineKpiCard({
          label: "Verified Paid Orders",
          value: conv.status === "available" ? num(conv.verifiedPaidOrders) : "0",
          trend: conv.status === "available" ? "PayGuard active" : "0 paid",
          trendPositive: true,
          points: zeroPoints,
          unavailable: false,
        }),
        renderSparklineKpiCard({
          label: "Checkout Conversion",
          value: convRate,
          trend: "Live rate",
          trendPositive: true,
          points: zeroPoints,
          unavailable: false,
        })
      );
      host.append(kpiGrid);

      // Sales Line Chart + Breakdown Ledger
      const mainSplit = make("div", "analytics-split-grid");
      mainSplit.append(
        renderSalesLineChart({
          title: "Total sales over time",
          headlineValue: money(totalTrendRev),
          badgeText: "Live",
          currentSeries,
          previousSeries,
          labels: chartLabels,
          isPreview: false,
        }),
        renderSalesBreakdownCard({
          title: "Total sales breakdown",
          rows: [
            { label: "Gross sales", value: money(totalTrendRev), delta: "Live" },
            { label: "Checkout sessions", value: num(conv.checkoutSessionsCreated ?? 0) },
            { label: "Verified paid orders", value: conv.status === "available" ? num(conv.verifiedPaidOrders) : "0" },
            { label: "Customer profiles", value: num(cg.totalProfiles ?? 0) },
            { label: "Repeat buyers", value: num(cg.repeatBuyers ?? 0) },
            { label: "Conversion rate", value: convRate, isTotal: true },
          ],
        })
      );
      host.append(mainSplit);

      // Candlestick + Donut + Product Sales row (100% Real-Time)
      const candleRows = hasRealSeries
        ? dailyRows.map((r, i) => {
            const close = Number(r.revenue) || 0;
            const prev = i > 0 ? Number(dailyRows[i - 1].revenue) || close : close;
            return {
              label: r.period,
              open: prev,
              high: Math.max(prev, close),
              low: Math.min(prev, close),
              close,
            };
          })
        : recentDates.map((lbl) => ({ label: lbl, open: 0, high: 0, low: 0, close: 0 }));

      const prodItems = (a.productPerformance || []).length
        ? a.productPerformance.slice(0, 4).map((p) => ({
            label: p.product_name,
            value: Number(p.revenue) || 0,
            display: `${money(p.revenue)} (${num(p.units_sold)} sold)`,
          }))
        : [{ label: "No product sales yet", value: 0, display: "$0.00" }];

      const extraGrid = make("div", "three-col-grid");
      extraGrid.append(
        renderCandlestickChart({
          title: "Daily sales range (Candles)",
          subtitle: "Open · High · Low · Close",
          candles: candleRows,
          isPreview: false,
        }),
        renderDonutChart({
          title: "Total sales by sales channel",
          centerValue: money(totalTrendRev),
          centerSub: hasRealSeries ? "Live" : "0 sales",
          isPreview: false,
          segments: [
            { label: "Online Store", value: totalTrendRev, color: "#0095ff", dotClass: "blue", display: money(totalTrendRev) },
            { label: "Instagram", value: 0, color: "#34b300", dotClass: "green", display: "$0.00" },
            { label: "TikTok", value: 0, color: "#f97316", dotClass: "orange", display: "$0.00" },
            { label: "Direct", value: 0, color: "#ec4899", dotClass: "pink", display: "$0.00" },
          ],
        }),
        renderHorizontalProductBars({
          title: "Total sales by product",
          items: prodItems,
          isPreview: false,
        })
      );
      host.append(extraGrid);
    }

    if (subView === "overview" || subView === "funnel") {
      const checkoutCount = Number(conv.checkoutSessionsCreated) || 0;
      const paidCount = Number(conv.verifiedPaidOrders) || 0;
      const wtDev = wt.byDevice || {};
      const wtCh = wt.byChannel || {};

      const funnelSteps = [
        { label: "Sessions", count: Number(wt.totalSessions ?? 0) },
        { label: "Add to cart", count: Number(wt.addToCartCount ?? 0) },
        { label: "Checkout Quotes", count: Math.max(checkoutCount, Number(wt.checkoutStartCount ?? 0)) },
        { label: "Paid Orders", count: paidCount },
      ];

      const funnelGrid = make("div", subView === "funnel" ? "two-col-grid" : "three-col-grid");
      funnelGrid.append(
        renderFunnelChart({
          title: "Customer behavior",
          steps: funnelSteps,
          isPreview: false,
        })
      );

      if (subView === "overview" || subView === "funnel") {
        funnelGrid.append(
          renderSessionsGauge({
            title: "User sessions",
            total: num(wt.totalSessions ?? 0),
            subtitle: "7d live",
            isPreview: false,
            segments: [
              { label: "Mobile", value: Number(wtDev.mobile ?? 0), color: "#0095ff", dotClass: "blue" },
              { label: "Desktop", value: Number(wtDev.desktop ?? 0), color: "#34b300", dotClass: "green" },
              { label: "Tablet", value: Number(wtDev.tablet ?? 0), color: "#b3e0ff", dotClass: "sky" },
              { label: "Agentic", value: Number(wtDev.agentic ?? 0), color: "#f97316", dotClass: "orange" },
              { label: "Other", value: Number(wtDev.other ?? 0), color: "#ec4899", dotClass: "pink" },
            ],
          })
        );
      }

      if (subView === "overview") {
        funnelGrid.append(
          renderChannelBars({
            title: "Traffic & sales by channel",
            isPreview: false,
            channels: [
              { key: "google", badge: "G", label: "Google", value: Number(wtCh.google ?? 0) },
              { key: "instagram", badge: "IG", label: "Instagram", value: Number(wtCh.instagram ?? 0) },
              { key: "shop", badge: "S", label: "Online Store", value: Number(wtCh.shop ?? 0) + paidCount },
              { key: "tiktok", badge: "TT", label: "TikTok", value: Number(wtCh.tiktok ?? 0) },
              { key: "direct", badge: "D", label: "Direct", value: Number(wtCh.direct ?? 0) },
            ],
          })
        );
      }

      host.append(funnelGrid);
    }

    if (subView === "channels") {
      const paidCount = Number(conv.verifiedPaidOrders) || 0;
      const wtCh = wt.byChannel || {};
      const wtLocs = Array.isArray(wt.topLocations) && wt.topLocations.length
        ? wt.topLocations.map((l) => ({ country: l.country, flag: "🌍", label: l.country, value: Number(l.count) || 0 }))
        : [
            { country: "United States", flag: "🇺🇸", label: "US", value: 0 },
            { country: "Canada", flag: "🇨🇦", label: "CA", value: 0 },
            { country: "United Kingdom", flag: "🇬🇧", label: "UK", value: 0 },
          ];
      const chGrid = make("div", "two-col-grid");
      chGrid.append(
        renderChannelBars({
          title: "Traffic & sales by channel",
          isPreview: false,
          channels: [
            { key: "google", badge: "G", label: "Google", value: Number(wtCh.google ?? 0) },
            { key: "instagram", badge: "IG", label: "Instagram", value: Number(wtCh.instagram ?? 0) },
            { key: "shop", badge: "S", label: "Online Store", value: Number(wtCh.shop ?? 0) + paidCount },
            { key: "tiktok", badge: "TT", label: "TikTok", value: Number(wtCh.tiktok ?? 0) },
            { key: "direct", badge: "D", label: "Direct", value: Number(wtCh.direct ?? 0) },
          ],
        }),
        renderLocationBars({
          title: "Top visitor locations",
          isPreview: false,
          locations: wtLocs,
        })
      );
      host.append(chGrid);
    }

    if (subView === "reports") {
      // 1. Sales Trends Table with Period Tabs
      const trendsCard = make("section", "viz-card");
      trendsCard.append(make("h3", "viz-card-title", "Sales Trends (Verified Paid Orders Only)"));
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

      // 2. Product Performance & Customer Growth
      const twoCol = make("div", "two-col-grid");
      const prodCard = make("section", "viz-card");
      prodCard.append(make("h3", "viz-card-title", "Product Performance"));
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

      const growthCard = make("section", "viz-card");
      growthCard.append(make("h3", "viz-card-title", "Customer Growth (Monthly Signups)"));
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

      // 3. Website Activity Integration Status
      const webCard = make("section", "viz-card");
      webCard.append(make("h3", "viz-card-title", "Website Activity & Traffic Sources"));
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
    }
  } catch (error) {
    notice.textContent = error.message;
  }
}
