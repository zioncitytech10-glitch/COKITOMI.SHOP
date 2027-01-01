import { logoutAndRedirect } from "./admin-session.js?v=20261219-ui7";
import { createAdminApi } from "./admin-api.js?v=20261219-ui7";
import { renderProductsView } from "./admin-products.js?v=20261219-ui7";
import { renderSupplierView } from "./admin-supplier.js?v=20261219-ui7";
import { renderSecurityView } from "./admin-security.js?v=20270101-2";
import { renderMarketingView } from "./admin-marketing.js?v=20261219-ui7";
import { renderAnalyticsView } from "./admin-analytics.js?v=20261219-ui7";
import { renderFinanceView } from "./admin-finance.js?v=20261219-ui7";
import { renderDiscountsView } from "./admin-discounts.js?v=20261219-ui7";
import { renderOnlineStoreView } from "./admin-store.js?v=20270101-1";
import { renderRefundsView } from "./admin-refunds.js?v=20270101-1";
import { renderCheckoutAlertsView } from "./admin-alerts.js?v=20270101-1";
import {
  renderSparklineKpiCard,
  renderSalesLineChart,
  renderFunnelChart,
  renderSessionsGauge,
  renderChannelBars,
  renderLocationBars,
  renderSalesBreakdownCard,
  renderCandlestickChart,
  renderGroupedBarChart,
  renderDonutChart,
  renderHorizontalProductBars,
  renderLiveTickerBar,
  renderRotatingGlobeCard,
} from "./admin-charts.js?v=20270101-2";

(() => {
  "use strict";

  // Prevent clickjacking by refusing to run inside a cross-origin iframe
  try {
    if (window.top !== window.self) {
      window.top.location = window.self.location;
      return;
    }
  } catch {
    document.documentElement.replaceChildren();
    return;
  }

  const API_BASE = "https://cokitomi-api.onrender.com";

  const authView = document.getElementById("authView");
  const dashboardView = document.getElementById("dashboardView");
  const loginForm = document.getElementById("loginForm");
  const loginButton = document.getElementById("loginButton");
  const passwordInput = document.getElementById("password");
  const togglePasswordButton = document.getElementById("togglePassword");
  const authMessage = document.getElementById("authMessage");
  const overviewContent = document.getElementById("overviewContent");
  const pageTitle = document.getElementById("pageTitle");
  const breadcrumbTrail = document.getElementById("breadcrumbTrail");
  const ordersNavBadge = document.getElementById("ordersNavBadge");
  const sidebar = document.getElementById("adminSidebar");
  const sidebarBackdrop = document.getElementById("sidebarBackdrop");
  const sidebarDesktopToggle = document.getElementById("sidebarDesktopToggle");
  const sidekickDrawer = document.getElementById("sidekickDrawer");
  const sidekickBody = document.getElementById("sidekickBody");
  const toggleSidekickBtn = document.getElementById("toggleSidekick");
  const cmdkBackdrop = document.getElementById("cmdkBackdrop");
  const cmdkInput = document.getElementById("cmdkInput");
  const cmdkResults = document.getElementById("cmdkResults");

  const supabaseUrl = window.COKITOMI_SUPABASE_URL;
  const publishableKey = window.COKITOMI_SUPABASE_PUBLISHABLE_KEY;

  let authClient = null;
  let adminApi = null;
  let overviewData = null;
  let currentRoute = "#/overview";

  const PAGE_SIZE = 25;

  function showMessage(message, tone = "error") {
    if (!message) {
      authMessage.className = "notice";
      authMessage.textContent = "";
      return;
    }

    authMessage.className = `notice is-${tone}`;
    authMessage.textContent = message;
  }

  function resetPasswordVisibility() {
    if (!passwordInput || !togglePasswordButton) return;
    passwordInput.type = "password";
    togglePasswordButton.textContent = "Show";
    togglePasswordButton.setAttribute("aria-pressed", "false");
    togglePasswordButton.setAttribute("aria-label", "Show password");
  }

  if (passwordInput && togglePasswordButton) {
    togglePasswordButton.addEventListener("click", () => {
      const showing = passwordInput.type === "password";
      passwordInput.type = showing ? "text" : "password";
      togglePasswordButton.textContent = showing ? "Hide" : "Show";
      togglePasswordButton.setAttribute("aria-pressed", String(showing));
      togglePasswordButton.setAttribute(
        "aria-label",
        showing ? "Hide password" : "Show password"
      );
      passwordInput.focus({ preventScroll: true });
    });
  }

  const logoutResult = new URLSearchParams(
    window.location.search
  ).get("logout");

  if (logoutResult === "warning") {
    showMessage(
      "This browser is signed out, but Supabase could not confirm remote session revocation. Check your connection before signing in again.",
      "warning"
    );
  } else if (logoutResult === "success") {
    showMessage("You have been logged out securely.", "success");
  }

  // ----------------------------------------
  // SHARED HELPERS
  // ----------------------------------------

  function createElement(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined && text !== null) element.textContent = String(text);
    return element;
  }

  function createNotice(message, className = "section-copy") {
    return createElement("p", className, message);
  }

  function formatNumber(value) {
    return new Intl.NumberFormat("en-US").format(value);
  }

  function formatMoney(value, currency = "USD") {
    const amount = Number(value);
    if (!Number.isFinite(amount)) return "Unavailable";
    try {
      return new Intl.NumberFormat("en-US", {
        style: "currency",
        currency: currency || "USD",
      }).format(amount);
    } catch {
      return `${currency || ""} ${amount.toFixed(2)}`;
    }
  }

  function formatDate(value) {
    if (!value) return "Unavailable";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "Unavailable";
    return new Intl.DateTimeFormat("en-US", {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(date);
  }

  function displayValue(value) {
    if (value === null || value === undefined || value === "") {
      return "Not available";
    }
    return String(value);
  }

  function setPageLoading(message) {
    overviewContent.replaceChildren(createNotice(message));
  }

  function showPageError(error) {
    overviewContent.replaceChildren(
      createNotice(
        error?.message || "Unable to load this section. Please try again.",
        "notice"
      )
    );
  }

  function triggerPageTransition() {
    overviewContent.classList.remove("page-enter");
    void overviewContent.offsetWidth;
    overviewContent.classList.add("page-enter");
  }

  function updateBreadcrumbs(crumbs) {
    breadcrumbTrail.replaceChildren();
    crumbs.forEach((crumb, idx) => {
      if (idx > 0) {
        breadcrumbTrail.append(createElement("span", "breadcrumb-sep", "›"));
      }
      if (crumb.route) {
        const link = createElement("button", "breadcrumb-link", crumb.label);
        link.type = "button";
        link.addEventListener("click", () => navigate(crumb.route));
        breadcrumbTrail.append(link);
      } else {
        breadcrumbTrail.append(createElement("span", "breadcrumb-current", crumb.label));
      }
    });
  }

  function navigate(route) {
    const normalized = route.startsWith("#") ? route : `#${route}`;
    if (window.location.hash !== normalized) {
      window.location.hash = normalized;
    } else {
      void handleRoute();
    }
    sidebar?.classList.remove("is-mobile-open");
    if (sidebarBackdrop) sidebarBackdrop.hidden = true;
  }

  // ----------------------------------------
  // SIDEKICK DRAWER (Inspired by Image 1)
  // ----------------------------------------

  function renderSidekickContent(overview) {
    if (!sidekickBody) return;
    sidekickBody.replaceChildren();

    const pendingCount = overview?.orderBreakdown?.pending?.status === "available"
      ? Number(overview.orderBreakdown.pending.value) || 0
      : 0;
    const lowStockCount = overview?.inventoryAlerts?.lowStock?.length || 0;
    const outStockCount = overview?.inventoryAlerts?.outOfStock?.length || 0;
    const revenueActive = overview?.revenue?.status === "available";

    const tasks = [
      {
        title: pendingCount > 0 ? `${pendingCount} pending order(s) to review` : "All orders up to date",
        desc: pendingCount > 0 ? "Inspect payment & fulfilment status in Orders." : "No pending orders waiting right now.",
        route: "#/orders",
        cta: "Open Orders →",
        urgent: pendingCount > 0,
      },
      {
        title: (lowStockCount + outStockCount) > 0
          ? `${outStockCount} out-of-stock · ${lowStockCount} low-stock`
          : "Inventory stock levels healthy",
        desc: "Verify supplier inventory & update storefront SKU counts.",
        route: "#/products/inventory",
        cta: "Check Inventory →",
        urgent: (lowStockCount + outStockCount) > 0,
      },
      {
        title: revenueActive ? "PayGuard revenue tracking active" : "Payment processing not yet active",
        desc: revenueActive
          ? "Verified paid orders are reflected in Finance & Analytics."
          : "Connect Stripe / PayGuard to unlock live Gross & Net Profit.",
        route: "#/finance",
        cta: "Open Finance →",
        urgent: !revenueActive,
      },
      {
        title: "Conversion Funnel & Channels",
        desc: "Inspect drop-offs from checkout sessions to verified orders.",
        route: "#/analytics/funnel",
        cta: "View Funnel →",
        urgent: false,
      },
    ];

    const list = createElement("div", "sidekick-task-list");
    tasks.forEach((t) => {
      const card = createElement("article", `sidekick-task-card${t.urgent ? " is-urgent" : ""}`);
      card.append(
        createElement("strong", "sidekick-task-title", t.title),
        createElement("p", "sidekick-task-desc", t.desc)
      );
      const btn = createElement("button", "quiet-button sidekick-task-btn", t.cta);
      btn.type = "button";
      btn.addEventListener("click", () => {
        navigate(t.route);
        if (window.innerWidth <= 1120) setSidekickOpen(false);
      });
      card.append(btn);
      list.append(card);
    });

    const quickHead = createElement("p", "sidekick-section-label", "QUICK JUMP");
    const quickGrid = createElement("div", "sidekick-quick-grid");
    for (const [label, r] of [
      ["All Products", "#/products"],
      ["Collections", "#/products/collections"],
      ["Suppliers", "#/supplier"],
      ["Marketing", "#/marketing"],
      ["Discounts", "#/discounts"],
      ["Security", "#/security"],
    ]) {
      const qb = createElement("button", "quiet-button", label);
      qb.type = "button";
      qb.addEventListener("click", () => {
        navigate(r);
        if (window.innerWidth <= 1120) setSidekickOpen(false);
      });
      quickGrid.append(qb);
    }

    sidekickBody.append(list, quickHead, quickGrid);
  }

  function setSidekickOpen(open) {
    if (!sidekickDrawer || !toggleSidekickBtn) return;
    sidekickDrawer.hidden = !open;
    toggleSidekickBtn.setAttribute("aria-expanded", String(open));
    toggleSidekickBtn.classList.toggle("is-active", open);
    if (open) {
      renderSidekickContent(overviewData);
    }
  }

  toggleSidekickBtn?.addEventListener("click", () => {
    setSidekickOpen(sidekickDrawer.hidden);
  });
  document.getElementById("closeSidekick")?.addEventListener("click", () => {
    setSidekickOpen(false);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && sidekickDrawer && !sidekickDrawer.hidden) {
      setSidekickOpen(false);
    }
  });

  // ----------------------------------------
  // COMMAND PALETTE (⌘K / Ctrl+K)
  // ----------------------------------------

  const COMMAND_ITEMS = [
    { label: "Home — Business Overview", group: "Pages", route: "#/overview" },
    { label: "Orders — All Customer Orders", group: "Pages", route: "#/orders" },
    { label: "Products — All Products", group: "Products", route: "#/products" },
    { label: "Products — Inventory & Stock Levels", group: "Products", route: "#/products/inventory" },
    { label: "Products — Collections", group: "Products", route: "#/products/collections" },
    { label: "Suppliers — AliExpress & Margin Research", group: "Products", route: "#/supplier" },
    { label: "Refunds & Claims — Approvals", group: "Operations", route: "#/refunds" },
    { label: "Checkout Alerts — Abandoned Recovery", group: "Operations", route: "#/checkout-alerts" },
    { label: "Online Store — Live Preview & Editor", group: "Channels", route: "#/online-store" },
    { label: "Customers — Profiles & Order History", group: "Pages", route: "#/customers" },
    { label: "Analytics — Overview & KPIs", group: "Analytics", route: "#/analytics" },
    { label: "Analytics — Conversion Funnel", group: "Analytics", route: "#/analytics/funnel" },
    { label: "Analytics — Traffic & Channels", group: "Analytics", route: "#/analytics/channels" },
    { label: "Analytics — Detailed Reports", group: "Analytics", route: "#/analytics/reports" },
    { label: "Marketing — Meta & TikTok Campaigns", group: "Growth", route: "#/marketing" },
    { label: "Discounts — Promo Codes & Bundles", group: "Growth", route: "#/discounts" },
    { label: "Finance — Profit Ledger & Expenses", group: "Finance", route: "#/finance" },
    { label: "Settings & Security — Admin Access", group: "System", route: "#/security" },
    { label: "Toggle COKITOMI Sidekick Assistant", group: "Action", action: () => setSidekickOpen(sidekickDrawer.hidden) },
    { label: "Open Live Storefront in New Tab", group: "Action", action: () => window.open(new URL("index.html", import.meta.url).href, "_blank", "noopener,noreferrer") },
  ];

  let cmdkSelectedIdx = 0;
  let cmdkFiltered = [...COMMAND_ITEMS];

  function renderCmdkList() {
    if (!cmdkResults) return;
    cmdkResults.replaceChildren();
    if (!cmdkFiltered.length) {
      cmdkResults.append(createElement("li", "cmdk-empty", "No matching pages or actions."));
      return;
    }
    cmdkFiltered.forEach((item, idx) => {
      const li = createElement("li", `cmdk-item${idx === cmdkSelectedIdx ? " is-selected" : ""}`);
      li.setAttribute("role", "option");
      li.setAttribute("aria-selected", String(idx === cmdkSelectedIdx));
      li.append(
        createElement("span", "cmdk-item-label", item.label),
        createElement("span", "cmdk-item-group", item.group)
      );
      li.addEventListener("click", () => runCmdkItem(item));
      cmdkResults.append(li);
    });
  }

  function runCmdkItem(item) {
    closeCommandPalette();
    if (item.action) item.action();
    else if (item.route) navigate(item.route);
  }

  function openCommandPalette() {
    if (!cmdkBackdrop || !cmdkInput) return;
    cmdkBackdrop.hidden = false;
    cmdkInput.value = "";
    cmdkFiltered = [...COMMAND_ITEMS];
    cmdkSelectedIdx = 0;
    renderCmdkList();
    cmdkInput.focus();
  }

  function closeCommandPalette() {
    if (!cmdkBackdrop) return;
    cmdkBackdrop.hidden = true;
  }

  document.getElementById("openCommandPalette")?.addEventListener("click", openCommandPalette);
  cmdkBackdrop?.addEventListener("click", (e) => {
    if (e.target === cmdkBackdrop) closeCommandPalette();
  });

  cmdkInput?.addEventListener("input", () => {
    const q = cmdkInput.value.trim().toLowerCase();
    cmdkFiltered = !q
      ? [...COMMAND_ITEMS]
      : COMMAND_ITEMS.filter((i) => i.label.toLowerCase().includes(q) || i.group.toLowerCase().includes(q));
    cmdkSelectedIdx = 0;
    renderCmdkList();
  });

  cmdkInput?.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      cmdkSelectedIdx = (cmdkSelectedIdx + 1) % Math.max(cmdkFiltered.length, 1);
      renderCmdkList();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      cmdkSelectedIdx = (cmdkSelectedIdx - 1 + Math.max(cmdkFiltered.length, 1)) % Math.max(cmdkFiltered.length, 1);
      renderCmdkList();
    } else if (e.key === "Enter" && cmdkFiltered[cmdkSelectedIdx]) {
      e.preventDefault();
      runCmdkItem(cmdkFiltered[cmdkSelectedIdx]);
    } else if (e.key === "Escape") {
      closeCommandPalette();
    }
  });

  document.addEventListener("keydown", (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
      if (!dashboardView.hidden) {
        e.preventDefault();
        if (cmdkBackdrop.hidden) openCommandPalette();
        else closeCommandPalette();
      }
    } else if (e.key === "Escape" && cmdkBackdrop && !cmdkBackdrop.hidden) {
      closeCommandPalette();
    }
  });

  // ----------------------------------------
  // OVERVIEW (Home Dashboard)
  // ----------------------------------------

  function countLabel(metric) {
    if (!metric || metric.status !== "available" || !Number.isSafeInteger(metric.value)) {
      return "Unavailable";
    }
    return formatNumber(metric.value);
  }

  function renderOverview(overview) {
    overviewData = overview;

    // Update Orders live badge in sidebar (like Image 7)
    const pendingVal = overview.orderBreakdown?.pending?.status === "available"
      ? Number(overview.orderBreakdown.pending.value) || 0
      : 0;
    if (ordersNavBadge) {
      ordersNavBadge.textContent = String(pendingVal);
      ordersNavBadge.hidden = pendingVal <= 0;
    }

    if (sidekickDrawer && !sidekickDrawer.hidden) {
      renderSidekickContent(overview);
    }

    overviewContent.replaceChildren();

    const heading = createElement("h2", "section-title", "Business Overview");
    const intro = createElement(
      "p",
      "section-copy",
      "Live store pulse from Supabase & COKITOMI Server. Unpaid orders are excluded from verified revenue."
    );
    overviewContent.append(heading, intro);

    // 1. 4 Sparkline KPI Cards (Image 10)
    const revenueAvailable =
      overview.revenue?.status === "available" &&
      Number.isFinite(Number(overview.revenue.value));
    const aovAvailable =
      overview.averageOrderValue?.status === "available" &&
      Number.isFinite(Number(overview.averageOrderValue.value));

    const kpiGrid = createElement("div", "kpi-spark-grid");
    const revPoints = (overview.salesTrends?.daily || []).slice(-8).map((r) => Number(r.revenue) || 0);
    const ordPoints = (overview.salesTrends?.daily || []).slice(-8).map((r) => Number(r.orders) || 0);
    const zeroPoints = [0, 0, 0, 0, 0, 0, 0, 0];
    const activeCountNum = Number(overview.catalogue?.active?.value ?? 0);
    const wtTicker = overview.websiteTraffic || {};

    overviewContent.append(
      renderLiveTickerBar({
        sessions: Number(wtTicker.totalSessions ?? 0),
        pageViews: Number(wtTicker.pageViews ?? 0),
        revenue: revenueAvailable ? formatMoney(overview.revenue.value, overview.revenue.currency || "USD") : "$0.00",
        activeSkus: activeCountNum,
        freeShipping: "$75+",
      })
    );

    kpiGrid.append(
      renderSparklineKpiCard({
        label: "Total Revenue",
        value: revenueAvailable ? formatMoney(overview.revenue.value, overview.revenue.currency || "USD") : "$0.00",
        trend: revenueAvailable ? "Live verified" : "0 paid orders",
        trendPositive: revenueAvailable,
        points: revPoints.length >= 2 ? revPoints : zeroPoints,
        note: revenueAvailable ? "Paid orders via PayGuard" : "Awaiting first store order",
        unavailable: false,
        onClick: () => navigate("#/finance"),
      }),
      renderSparklineKpiCard({
        label: "Average Order Value",
        value: aovAvailable ? formatMoney(overview.averageOrderValue.value, overview.averageOrderValue.currency || "USD") : "$0.00",
        trend: aovAvailable ? "Live AOV" : "0 orders",
        trendPositive: aovAvailable,
        points: revPoints.length >= 2 ? revPoints : zeroPoints,
        note: aovAvailable ? "Across verified paid orders" : "Updates on first paid order",
        unavailable: false,
        onClick: () => navigate("#/analytics"),
      }),
      renderSparklineKpiCard({
        label: "Total Orders",
        value: countLabel(overview.orders?.total),
        trend: `${countLabel(overview.orderBreakdown?.pending)} pending`,
        trendPositive: true,
        points: ordPoints.length >= 2 ? ordPoints : zeroPoints,
        note: `${countLabel(overview.orderBreakdown?.completed)} completed`,
        unavailable: overview.orders?.total?.status !== "available",
        onClick: () => navigate("#/orders"),
      }),
      renderSparklineKpiCard({
        label: "Active Catalogue",
        value: `${countLabel(overview.catalogue?.active)} / ${countLabel(overview.catalogue?.total)}`,
        trend: `${countLabel(overview.customers?.total)} customers`,
        trendPositive: true,
        points: [activeCountNum, activeCountNum, activeCountNum, activeCountNum],
        note: "Live on storefront / total SKUs",
        unavailable: overview.catalogue?.total?.status !== "available",
        onClick: () => navigate("#/products"),
      })
    );
    overviewContent.append(kpiGrid);

    // 2. Sales Over Time Chart + Sales Breakdown Ledger (100% Real-Time Store Data)
    const trends = overview.salesTrends;
    const hasRealTrends = trends?.status === "available" && (trends.daily || []).length >= 2;
    const dailyRows = hasRealTrends ? trends.daily.slice(-10) : [];
    const recentDates = Array.from({ length: 7 }, (_, i) => {
      const d = new Date(Date.now() - (6 - i) * 86400000);
      return d.toISOString().slice(5, 10);
    });
    const currentSeries = hasRealTrends ? dailyRows.map((r) => Number(r.revenue) || 0) : recentDates.map(() => 0);
    const previousSeries = hasRealTrends ? dailyRows.map((r) => Number(r.previousRevenue) || 0) : recentDates.map(() => 0);
    const chartLabels = hasRealTrends ? dailyRows.map((r) => r.period) : recentDates;
    const totalRevNum = revenueAvailable ? Number(overview.revenue.value || 0) : 0;
    const headlineRev = hasRealTrends
      ? formatMoney(dailyRows.reduce((s, r) => s + (Number(r.revenue) || 0), 0))
      : formatMoney(totalRevNum);

    const analyticsSplit = createElement("div", "analytics-split-grid");
    analyticsSplit.append(
      renderSalesLineChart({
        title: "Gross sales",
        headlineValue: headlineRev,
        badgeText: "Live",
        currentSeries,
        previousSeries,
        labels: chartLabels,
        isPreview: false,
      }),
      renderSalesBreakdownCard({
        title: "Operations breakdown",
        rows: [
          { label: "Total revenue", value: formatMoney(totalRevNum) },
          { label: "Total orders", value: countLabel(overview.orders?.total) },
          { label: "Pending orders", value: countLabel(overview.orderBreakdown?.pending) },
          { label: "Completed orders", value: countLabel(overview.orderBreakdown?.completed) },
          { label: "Cancelled / Refunded", value: countLabel(overview.orderBreakdown?.cancelledRefunded) },
          { label: "Customer profiles", value: countLabel(overview.customers?.total), isTotal: true },
        ],
      })
    );
    overviewContent.append(analyticsSplit);

    // 3. Three-column Visual Insights (100% Real-Time Store & Web Traffic Counts)
    const totalOrdersNum = Number(overview.orders?.total?.value ?? 0);
    const completedOrdersNum = Number(overview.orderBreakdown?.completed?.value ?? 0);
    const totalCustomersNum = Number(overview.customers?.total?.value ?? 0);
    const wt = overview.websiteTraffic || {};
    const wtDev = wt.byDevice || {};
    const wtCh = wt.byChannel || {};
    const wtLocs = Array.isArray(wt.topLocations) && wt.topLocations.length
      ? wt.topLocations.map((l) => ({ country: l.country, flag: "🌍", label: l.country, value: Number(l.count) || 0 }))
      : [
          { country: "United States", flag: "🇺🇸", label: "US", value: 0 },
          { country: "Canada", flag: "🇨🇦", label: "CA", value: 0 },
          { country: "United Kingdom", flag: "🇬🇧", label: "UK", value: 0 },
        ];

    const threeCol = createElement("div", "three-col-grid");
    threeCol.append(
      renderFunnelChart({
        title: "Customer behavior",
        isPreview: false,
        steps: [
          { label: "Sessions", count: Number(wt.totalSessions ?? 0) },
          { label: "Add to cart", count: Number(wt.addToCartCount ?? 0) },
          { label: "Checkout", count: Number(wt.checkoutStartCount ?? totalOrdersNum) },
          { label: "Completed", count: completedOrdersNum },
        ],
      }),
      renderSessionsGauge({
        title: "User sessions",
        total: formatNumber(wt.totalSessions ?? 0),
        subtitle: "7d live",
        isPreview: false,
        segments: [
          { label: "Mobile", value: Number(wtDev.mobile ?? 0), color: "#0095ff", dotClass: "blue" },
          { label: "Desktop", value: Number(wtDev.desktop ?? 0), color: "#34b300", dotClass: "green" },
          { label: "Tablet", value: Number(wtDev.tablet ?? 0), color: "#b3e0ff", dotClass: "sky" },
          { label: "Agentic", value: Number(wtDev.agentic ?? 0), color: "#f97316", dotClass: "orange" },
          { label: "Other", value: Number(wtDev.other ?? 0), color: "#ec4899", dotClass: "pink" },
        ],
      }),
      renderChannelBars({
        title: "Traffic & sales by channel",
        isPreview: false,
        channels: [
          { key: "google", badge: "G", label: "Google", value: Number(wtCh.google ?? 0) },
          { key: "instagram", badge: "IG", label: "Instagram", value: Number(wtCh.instagram ?? 0) },
          { key: "shop", badge: "S", label: "Online Store", value: Number(wtCh.shop ?? 0) + totalOrdersNum },
          { key: "tiktok", badge: "TT", label: "TikTok", value: Number(wtCh.tiktok ?? 0) },
          { key: "direct", badge: "D", label: "Direct", value: Number(wtCh.direct ?? 0) },
        ],
      })
    );
    overviewContent.append(threeCol);

    // 3b. Candlestick Range Bar Chart + Grouped Orders Bar Chart (Real-time or 0)
    const candleSplit = createElement("div", "two-col-grid");
    const candleRows = hasRealTrends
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

    const orderSeries = hasRealTrends ? dailyRows.map((r) => Number(r.orders) || 0) : recentDates.map(() => 0);
    const fulfilledSeries = hasRealTrends ? dailyRows.map((r) => Number(r.fulfilled || r.orders) || 0) : recentDates.map(() => 0);

    candleSplit.append(
      renderCandlestickChart({
        title: "Daily sales range (Candlestick)",
        subtitle: "Open · High · Low · Close",
        candles: candleRows,
        isPreview: false,
      }),
      renderGroupedBarChart({
        title: "Orders vs Fulfilled volume",
        labels: chartLabels,
        seriesA: orderSeries,
        seriesB: fulfilledSeries,
        labelA: "Orders",
        labelB: "Fulfilled",
        isPreview: false,
      })
    );
    overviewContent.append(candleSplit);

    // 3c. Donut Channel Mix, Top Visitor Locations, Sales by Product (Real-time or 0)
    const bottomVizGrid = createElement("div", "three-col-grid");
    const realBest = (overview.bestSellingProducts || []).slice(0, 4);
    const productBarItems = realBest.length
      ? realBest.map((b) => ({
          label: b.product_name,
          value: Number(b.revenue) || 0,
          display: `${formatMoney(b.revenue, "USD")} (${formatNumber(b.units_sold)} sold)`,
        }))
      : [{ label: "No product sales yet", value: 0, display: "$0.00" }];

    bottomVizGrid.append(
      renderDonutChart({
        title: "Total sales by sales channel",
        centerValue: formatMoney(totalRevNum),
        centerSub: `${totalOrdersNum} orders`,
        isPreview: false,
        segments: [
          { label: "Online Store", value: totalRevNum, color: "#0095ff", dotClass: "blue", display: formatMoney(totalRevNum) },
          { label: "Instagram", value: 0, color: "#34b300", dotClass: "green", display: "$0.00" },
          { label: "TikTok", value: 0, color: "#f97316", dotClass: "orange", display: "$0.00" },
          { label: "Direct", value: 0, color: "#ec4899", dotClass: "pink", display: "$0.00" },
        ],
      }),
      renderLocationBars({
        title: "Top visitor locations",
        isPreview: false,
        locations: wtLocs,
      }),
      renderHorizontalProductBars({
        title: "Total sales by product",
        items: productBarItems,
        isPreview: false,
      })
    );
    overviewContent.append(bottomVizGrid);
    overviewContent.append(
      renderRotatingGlobeCard({
        title: "Worldwide Live Reach (3D Globe)",
        geoRegions: wt.topLocations || [],
      })
    );

    // 4. Best-Selling Products & Low-Stock Alerts
    const twoCol = createElement("div", "two-col-grid");

    const bestCard = createElement("section", "viz-card");
    bestCard.append(createElement("h3", "viz-card-title", "Best-Selling Products"));
    const best = overview.bestSellingProducts || [];
    if (!best.length) {
      bestCard.append(createElement("p", "muted", "No verified paid product sales recorded yet."));
    } else {
      const { wrapper, tbody } = createTable(["Product", "Units Sold", "Verified Revenue"]);
      best.forEach((b) => {
        const tr = createElement("tr");
        tr.append(
          createElement("td", "", b.product_name),
          createElement("td", "", formatNumber(b.units_sold)),
          createElement("td", "", formatMoney(b.revenue, "USD"))
        );
        tbody.append(tr);
      });
      bestCard.append(wrapper);
    }

    const stockCard = createElement("section", "viz-card");
    const stockHead = createElement("div", "viz-card-head");
    stockHead.append(createElement("h3", "viz-card-title", "Low-Stock & Out-of-Stock Alerts"));
    const invLink = createButton("Open Inventory →", () => navigate("#/products/inventory"));
    stockHead.append(invLink);
    stockCard.append(stockHead);

    const alerts = overview.inventoryAlerts;
    const alertRows = [
      ...(alerts?.outOfStock || []).map((p) => ({ ...p, alert: "Out of stock (0)" })),
      ...(alerts?.lowStock || []).map((p) => ({ ...p, alert: `Low stock (${p.stock_quantity})` })),
    ];
    if (!alerts) {
      stockCard.append(createElement("p", "muted", "Loading inventory alerts…"));
    } else if (!alertRows.length) {
      stockCard.append(
        createElement(
          "p",
          "muted",
          `No active low-stock (<= ${alerts.lowStockThreshold}) or out-of-stock alerts. Unverified stock items: ${alerts.counts?.unverifiedStock ?? 0}.`
        )
      );
    } else {
      const { wrapper, tbody } = createTable(["Product", "Stock Alert", "Status"]);
      alertRows.forEach((p) => {
        const tr = createElement("tr");
        tr.append(
          createElement("td", "", p.name),
          createElement("td", "", p.alert),
          createElement("td", "", p.is_active ? "Active" : "Inactive")
        );
        tbody.append(tr);
      });
      stockCard.append(wrapper);
    }

    twoCol.append(bestCard, stockCard);
    overviewContent.append(twoCol);
  }

  async function refreshBusinessOverview() {
    if (!adminApi) return;
    setPageLoading("Loading verified business overview…");
    try {
      const res = await adminApi("/api/admin/business-overview");
      if (res?.overview) renderOverview(res.overview);
      else if (overviewData) renderOverview(overviewData);
    } catch {
      if (overviewData) renderOverview(overviewData);
    }
  }

  // ----------------------------------------
  // AUTHENTICATION
  // ----------------------------------------

  async function signOut() {
    dashboardView.hidden = true;
    authView.hidden = false;
    overviewContent.replaceChildren();
    document.getElementById("adminEmail").textContent = "";
    loginForm.reset();
    resetPasswordVisibility();
    showMessage("Signing out…", "loading");
    await logoutAndRedirect(
      authClient,
      window.location.pathname,
      (path) => window.location.replace(path)
    );
  }

  async function fetchOverviewWithRetry(accessToken) {
    const requestInit = {
      method: "GET",
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: "no-store",
    };

    try {
      return await fetch(`${API_BASE}/api/admin/overview`, requestInit);
    } catch {
      showMessage("Waking up COKITOMI server… retrying in a moment.", "loading");
      await new Promise((resolve) => setTimeout(resolve, 2500));
      try {
        return await fetch(`${API_BASE}/api/admin/overview`, requestInit);
      } catch {
        if (window.location.protocol === "file:") {
          throw new Error(
            "Cannot sign in from a file:// URL. Open the admin page from your hosted site or an allowlisted HTTP origin."
          );
        }
        const host = window.location.hostname;
        if (host === "localhost" || host === "127.0.0.1") {
          throw new Error(
            `Could not reach ${API_BASE}. Either the Render server is still waking up or ${window.location.origin} is not in COKITOMI_ALLOWED_ORIGINS.`
          );
        }
        throw new Error(
          `Could not reach ${API_BASE}. The server may still be waking up from sleep—please wait 15–30 seconds and try again.`
        );
      }
    }
  }

  async function loadAuthorizedOverview(user) {
    const {
      data: { session },
    } = await authClient.auth.getSession();

    if (!session?.access_token) {
      throw new Error("Your sign-in session is no longer valid. Please sign in again.");
    }

    const response = await fetchOverviewWithRetry(session.access_token);

    if (response.status === 401 || response.status === 403) {
      await signOut();
      throw new Error("This Supabase account is not authorized as a COKITOMI administrator.");
    }

    if (!response.ok) {
      throw new Error("The admin service could not load the overview. Please try again later.");
    }

    const result = await response.json();

    if (!result?.admin?.id || result.admin.id !== user.id || !result.overview) {
      await signOut();
      throw new Error("Administrator authorization could not be confirmed.");
    }

    overviewData = result.overview;
    adminApi = createAdminApi(authClient, () => {
      void signOut();
    });

    document.getElementById("adminEmail").textContent = user.email || "Administrator";
    showMessage("Administrator access verified.", "success");

    authView.hidden = true;
    dashboardView.hidden = false;

    showMessage("");
    await handleRoute();
  }

  if (!supabaseUrl || !publishableKey || !window.supabase?.createClient) {
    showMessage("Admin sign-in is unavailable because the public Supabase configuration did not load.");
  } else {
    authClient = window.supabase.createClient(supabaseUrl, publishableKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
      },
    });

    if (!logoutResult) {
      authClient.auth.getSession().then(({ data: { session } = {} }) => {
        if (session?.user) {
          void loadAuthorizedOverview(session.user).catch(() => {});
        }
      });
    }
  }

  loginForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!authClient) return;

    const lockUntil = Number(sessionStorage.getItem("cokitomi_admin_lock_until") || 0);
    if (lockUntil > Date.now()) {
      const waitSec = Math.ceil((lockUntil - Date.now()) / 1000);
      showMessage(`Too many failed attempts. Please wait ${waitSec}s before trying again.`);
      return;
    }

    resetPasswordVisibility();
    loginButton.disabled = true;
    loginButton.textContent = "Verifying access…";
    showMessage("Signing in and verifying administrator access…", "loading");

    try {
      const form = new FormData(loginForm);
      let signInRes;
      try {
        signInRes = await authClient.auth.signInWithPassword({
          email: String(form.get("email") || "").trim(),
          password: String(form.get("password") || ""),
        });
      } catch {
        throw new Error(
          "Could not reach Supabase authentication. Check your internet connection or browser privacy blocker."
        );
      }

      if (signInRes.error) {
        const fails = Number(sessionStorage.getItem("cokitomi_admin_fail_count") || 0) + 1;
        sessionStorage.setItem("cokitomi_admin_fail_count", String(fails));
        if (fails >= 5) {
          sessionStorage.setItem("cokitomi_admin_lock_until", String(Date.now() + 60_000));
          sessionStorage.setItem("cokitomi_admin_fail_count", "0");
        }
        const msg = String(signInRes.error.message || "");
        if (/fetch|network/i.test(msg)) {
          throw new Error(
            "Could not reach Supabase authentication. Check your internet connection or browser privacy blocker."
          );
        }
        throw new Error("Sign-in failed. Check your email and password.");
      }

      const { data, error: userError } = await authClient.auth.getUser();
      if (userError || !data.user) throw new Error("Supabase could not verify this sign-in.");

      await loadAuthorizedOverview(data.user);
    } catch (error) {
      if (!dashboardView.hidden) await signOut();
      showMessage(error.message || "Sign-in could not be completed.", "error");
    } finally {
      loginButton.disabled = false;
      loginButton.textContent = "Sign in securely";
    }
  });

  document.getElementById("logoutButton").addEventListener("click", signOut);
  document.getElementById("historyBackBtn")?.addEventListener("click", () => {
    window.history.back();
  });
  document.getElementById("sidebarMobileOpen")?.addEventListener("click", () => {
    sidebar?.classList.add("is-mobile-open");
    if (sidebarBackdrop) sidebarBackdrop.hidden = false;
  });
  function closeMobileSidebar() {
    sidebar?.classList.remove("is-mobile-open");
    if (sidebarBackdrop) sidebarBackdrop.hidden = true;
  }
  document.getElementById("sidebarMobileClose")?.addEventListener("click", closeMobileSidebar);
  sidebarBackdrop?.addEventListener("click", closeMobileSidebar);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && sidebar?.classList.contains("is-mobile-open")) {
      closeMobileSidebar();
    }
  });

  // Desktop collapsible sidebar (persisted)
  if (localStorage.getItem("cokitomi_sidebar_collapsed") === "1") {
    dashboardView?.classList.add("is-sidebar-collapsed");
    sidebarDesktopToggle?.setAttribute("aria-pressed", "true");
  }
  sidebarDesktopToggle?.addEventListener("click", () => {
    const collapsed = dashboardView?.classList.toggle("is-sidebar-collapsed");
    sidebarDesktopToggle.setAttribute("aria-pressed", String(Boolean(collapsed)));
    localStorage.setItem("cokitomi_sidebar_collapsed", collapsed ? "1" : "0");
  });

  // ----------------------------------------
  // TABLE & UI HELPERS
  // ----------------------------------------

  function extractRows(result, key) {
    if (Array.isArray(result)) return result;
    if (Array.isArray(result?.[key])) return result[key];
    if (Array.isArray(result?.data)) return result.data;
    return [];
  }

  function createSectionHeading(title, description) {
    const wrapper = createElement("div", "section-header");
    wrapper.append(
      createElement("h2", "section-title", title),
      createElement("p", "section-copy", description)
    );
    return wrapper;
  }

  function createTable(headers) {
    const wrapper = createElement("div", "table-wrap");
    const table = createElement("table", "admin-table");
    const thead = createElement("thead");
    const headerRow = createElement("tr");
    headers.forEach((header) => headerRow.append(createElement("th", "", header)));
    thead.append(headerRow);
    const tbody = createElement("tbody");
    table.append(thead, tbody);
    wrapper.append(table);
    return { wrapper, tbody };
  }

  function createStatusBadge(status) {
    const safeStatus = String(status || "unknown").toLowerCase().replace(/[^a-z0-9_-]/g, "");
    return createElement(
      "span",
      `status-badge status-${safeStatus}`,
      String(status || "Unknown").replaceAll("_", " ")
    );
  }

  function createButton(label, onClick) {
    const button = createElement("button", "quiet-button", label);
    button.type = "button";
    button.addEventListener("click", onClick);
    return button;
  }

  function createSearchInput(placeholder) {
    const input = createElement("input");
    input.type = "search";
    input.placeholder = placeholder;
    input.setAttribute("aria-label", placeholder);
    return input;
  }

  function createPagination(offset, total, onPrevious, onNext) {
    const wrapper = createElement("div", "admin-pagination");
    const previous = createButton("Previous", onPrevious);
    previous.disabled = offset <= 0;
    const next = createButton("Next", onNext);
    next.disabled = typeof total === "number" && offset + PAGE_SIZE >= total;
    const label = createElement("span", "muted", `Showing records from ${offset + 1} to ${offset + PAGE_SIZE}`);
    wrapper.append(previous, label, next);
    return wrapper;
  }

  // ----------------------------------------
  // ORDERS & ORDER DETAIL (Image 1 & 7)
  // ----------------------------------------

  async function renderOrdersView(orderId = null) {
    if (orderId) {
      return renderOrderDetailPage(orderId);
    }

    overviewContent.replaceChildren();

    let offset = 0;
    let search = "";
    let status = "";

    const heading = createSectionHeading(
      "Orders",
      "Review customer orders, inspect risk scores, and manage supplier fulfilment."
    );

    const toolbar = createElement("div", "admin-toolbar");
    const searchInput = createSearchInput("Search order number or customer email");
    const statusSelect = createElement("select");
    statusSelect.setAttribute("aria-label", "Filter orders by status");

    const statuses = [
      ["", "All statuses"],
      ["pending", "Pending"],
      ["payment_processing", "Payment processing"],
      ["paid", "Paid"],
      ["submitted_to_supplier", "Submitted to supplier"],
      ["processing", "Processing"],
      ["shipped", "Shipped"],
      ["delivered", "Delivered"],
      ["cancelled", "Cancelled"],
      ["refunded", "Refunded"],
      ["fulfillment_error", "Fulfillment error"],
    ];

    statuses.forEach(([value, label]) => {
      const option = createElement("option", "", label);
      option.value = value;
      statusSelect.append(option);
    });

    toolbar.append(searchInput, statusSelect);
    const results = createElement("div", "admin-results");
    overviewContent.append(heading, toolbar, results);

    async function loadOrders() {
      results.replaceChildren(createNotice("Loading orders…"));

      try {
        const params = new URLSearchParams({
          limit: String(PAGE_SIZE),
          offset: String(offset),
        });
        if (search) params.set("search", search);
        if (status) params.set("status", status);

        const result = await adminApi(`/api/admin/orders?${params.toString()}`);
        const orders = extractRows(result, "orders");
        results.replaceChildren();

        if (!orders.length) {
          results.append(createNotice("No orders were found for this search."));
          return;
        }

        const { wrapper, tbody } = createTable(["Order", "Customer", "Total", "Status", "Date", "Action"]);

        orders.forEach((order) => {
          const row = createElement("tr", "clickable-row");
          const orderNumber = displayValue(order.order_number || order.id);
          const customer = displayValue(order.email || order.shipping_name);
          const currency = order.currency || "USD";
          const total = formatMoney(order.total, currency);
          const date = formatDate(order.created_at);

          row.append(
            createElement("td", "order-num-cell", orderNumber),
            createElement("td", "", customer),
            createElement("td", "", total)
          );

          const statusCell = createElement("td");
          statusCell.append(createStatusBadge(order.status));
          row.append(statusCell, createElement("td", "", date));

          const actionCell = createElement("td");
          actionCell.append(
            createButton("Inspect →", () => {
              navigate(`#/orders/${encodeURIComponent(order.id)}`);
            })
          );
          row.append(actionCell);
          tbody.append(row);
        });

        results.append(wrapper);

        const totalCount = Number.isSafeInteger(result?.total) ? result.total : null;
        results.append(
          createPagination(
            offset,
            totalCount,
            () => {
              offset = Math.max(0, offset - PAGE_SIZE);
              void loadOrders();
            },
            () => {
              offset += PAGE_SIZE;
              void loadOrders();
            }
          )
        );
      } catch (error) {
        showPageError(error);
      }
    }

    let searchTimer;
    searchInput.addEventListener("input", () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        search = searchInput.value.trim();
        offset = 0;
        void loadOrders();
      }, 350);
    });

    statusSelect.addEventListener("change", () => {
      status = statusSelect.value;
      offset = 0;
      void loadOrders();
    });

    await loadOrders();
  }

  async function renderOrderDetailPage(id) {
    setPageLoading("Loading order details…");

    try {
      const result = await adminApi(`/api/admin/orders/${encodeURIComponent(id)}`);
      const order = result?.order;
      if (!order) throw new Error("Order details were not returned.");

      const orderLabel = order.order_number ? `Order #${order.order_number}` : `Order ${order.id}`;
      pageTitle.textContent = orderLabel;
      document.title = `${orderLabel} — COKITOMI Admin`;
      updateBreadcrumbs([
        { label: "Orders", route: "#/orders" },
        { label: orderLabel },
      ]);

      const shell = createElement("div", "shopify-detail-shell");

      // Header with status pills
      const header = createElement("div", "order-detail-header");
      const titleRow = createElement("div", "order-detail-title-row");
      const paidBadgeText = order.status === "refunded"
        ? "Refunded"
        : order.payment_reference
          ? "Paid"
          : "Payment pending";
      const paidBadgeCls = order.status === "refunded"
        ? "status-badge status-refunded"
        : order.payment_reference
          ? "status-badge status-paid"
          : "status-badge status-pending";

      titleRow.append(
        createElement("h2", "order-detail-h2", orderLabel),
        createElement("span", paidBadgeCls, paidBadgeText),
        createStatusBadge(order.status)
      );
      header.append(
        titleRow,
        createElement("p", "section-copy", `${formatDate(order.created_at)} via Online Store`)
      );
      shell.append(header);

      // 2-Column Shopify Grid
      const grid = createElement("div", "order-detail-grid");
      const leftCol = createElement("div", "order-detail-main");
      const rightCol = createElement("div", "order-detail-rail");

      // Customer note / fraud review callout (Image 1 yellow highlight)
      if (order.notes || order.fraud_decision === "review" || order.fraud_decision === "block") {
        const noteCard = createElement("section", "viz-card order-note-card");
        noteCard.append(createElement("span", "order-note-label", "Order note / Fraud review"));
        noteCard.append(
          createElement(
            "p",
            "order-note-highlight",
            order.notes || `FraudMonitor flagged this order as "${order.fraud_decision}" (score ${order.fraud_score ?? 0}).`
          )
        );
        leftCol.append(noteCard);
      }

      // Fulfillment & Line Items Card
      const itemsCard = createElement("section", "viz-card");
      const itemsHead = createElement("div", "viz-card-head");
      itemsHead.append(
        createElement("h3", "viz-card-title", `Fulfillment · ${String(order.status || "pending").replaceAll("_", " ")}`),
        createElement("span", "record-meta", order.supplier_order_id ? `Supplier #${order.supplier_order_id}` : "COKITOMI Warehouse")
      );
      itemsCard.append(itemsHead);

      if (Array.isArray(order.items) && order.items.length) {
        const itemList = createElement("div", "order-line-items");
        order.items.forEach((item) => {
          const row = createElement("div", "order-line-item");
          const avatar = createElement("div", "order-item-avatar", (item.product_name || "P").slice(0, 2).toUpperCase());
          const info = createElement("div", "order-item-info");
          info.append(
            createElement("strong", "", displayValue(item.product_name)),
            createElement("span", "order-item-variant", displayValue(item.variant_id || "Standard"))
          );
          const pricing = createElement("div", "order-item-pricing");
          pricing.append(
            createElement("span", "muted", `${formatMoney(item.unit_price, order.currency)} × ${formatNumber(item.quantity)}`),
            createElement("strong", "", formatMoney(item.line_total, order.currency))
          );
          row.append(avatar, info, pricing);
          itemList.append(row);
        });
        itemsCard.append(itemList);
      } else {
        itemsCard.append(createElement("p", "muted", "No line items attached to this order record."));
      }
      leftCol.append(itemsCard);

      // Payment Breakdown Card (Image 1)
      const payCard = createElement("section", "viz-card");
      payCard.append(createElement("h3", "viz-card-title", "Payment"));
      const ledger = createElement("div", "breakdown-ledger");
      for (const [lbl, val, isTotal] of [
        ["Subtotal", formatMoney(order.subtotal, order.currency), false],
        ["Shipping", formatMoney(order.shipping_total, order.currency), false],
        ["Tax", formatMoney(order.tax_total, order.currency), false],
        ["Total", formatMoney(order.total, order.currency), true],
        ["Reference", displayValue(order.payment_reference), false],
      ]) {
        const r = createElement("div", `breakdown-row${isTotal ? " is-total" : ""}`);
        r.append(createElement("span", "breakdown-label", lbl), createElement("strong", "breakdown-val", val));
        ledger.append(r);
      }
      payCard.append(ledger);
      leftCol.append(payCard);

      // OrderGuard Fulfilment & Tracking Controls
      const manageSection = createElement("section", "viz-card");
      manageSection.append(createElement("h3", "viz-card-title", "OrderGuard Fulfilment & Tracking Controls"));
      const manageForm = createElement("form", "admin-edit-form");

      const statusField = createElement("label", "admin-field");
      statusField.append(createElement("span", "", "Order Status"));
      const nextStatusSelect = createElement("select");
      for (const st of ["pending", "payment_processing", "paid", "submitted_to_supplier", "processing", "shipped", "delivered", "cancelled", "refunded", "fulfillment_error"]) {
        const opt = createElement("option", "", st.replaceAll("_", " "));
        opt.value = st;
        if (st === order.status) opt.selected = true;
        nextStatusSelect.append(opt);
      }
      statusField.append(nextStatusSelect);

      const fraudField = createElement("label", "admin-field");
      fraudField.append(createElement("span", "", "FraudMonitor Decision"));
      const fraudSelect = createElement("select");
      for (const fd of ["allow", "review", "block"]) {
        const opt = createElement("option", "", fd);
        opt.value = fd;
        if (fd === (order.fraud_decision || "allow")) opt.selected = true;
        fraudSelect.append(opt);
      }
      fraudField.append(fraudSelect);

      const supOrderField = createElement("label", "admin-field");
      supOrderField.append(createElement("span", "", "Supplier Order ID"));
      const supOrderInput = createElement("input");
      supOrderInput.value = order.supplier_order_id || "";
      supOrderField.append(supOrderInput);

      const trackNumField = createElement("label", "admin-field");
      trackNumField.append(createElement("span", "", "Tracking Number"));
      const trackNumInput = createElement("input");
      trackNumInput.value = order.tracking_number || "";
      trackNumField.append(trackNumInput);

      const trackUrlField = createElement("label", "admin-field");
      trackUrlField.append(createElement("span", "", "Tracking URL (HTTPS)"));
      const trackUrlInput = createElement("input");
      trackUrlInput.value = order.tracking_url || "";
      trackUrlField.append(trackUrlInput);

      const saveOrderBtn = createElement("button", "primary-button", "Save Order Updates");
      saveOrderBtn.type = "submit";
      const prepBtn = createElement("button", "quiet-button", "Prepare AliExpress Fulfilment");
      prepBtn.type = "button";
      const orderNotice = createElement("p", "admin-notice");
      const fulfilPreview = createElement("pre", "detail-address");
      fulfilPreview.hidden = true;

      manageForm.append(statusField, fraudField, supOrderField, trackNumField, trackUrlField, saveOrderBtn, prepBtn, orderNotice);
      manageSection.append(manageForm, fulfilPreview);
      leftCol.append(manageSection);

      manageForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        saveOrderBtn.disabled = true;
        orderNotice.textContent = "Updating order via OrderGuard…";
        try {
          await adminApi(`/api/admin/orders/${encodeURIComponent(order.id)}`, {
            method: "PATCH",
            body: JSON.stringify({
              status: nextStatusSelect.value,
              fraud_decision: fraudSelect.value,
              supplier_order_id: supOrderInput.value.trim() || null,
              tracking_number: trackNumInput.value.trim() || null,
              tracking_url: trackUrlInput.value.trim() || null,
            }),
          });
          await renderOrderDetailPage(order.id);
        } catch (err) {
          orderNotice.textContent = err.message;
          saveOrderBtn.disabled = false;
        }
      });

      prepBtn.addEventListener("click", async () => {
        prepBtn.disabled = true;
        orderNotice.textContent = "Generating supplier fulfilment plan…";
        try {
          const plan = await adminApi(`/api/admin/orders/${encodeURIComponent(order.id)}/prepare-fulfilment`, {
            method: "POST",
          });
          fulfilPreview.hidden = false;
          fulfilPreview.textContent = JSON.stringify(plan, null, 2);
          orderNotice.textContent = plan.readyForAliExpress
            ? "AliExpress fulfilment payload verified."
            : (plan.reason || "No AliExpress items found on this order.");
        } catch (err) {
          orderNotice.textContent = err.message;
        } finally {
          prepBtn.disabled = false;
        }
      });

      // Right Rail: Customer, Shipping, Order Risk Meter, Timeline (Image 1)
      const custCard = createElement("section", "viz-card");
      custCard.append(
        createElement("h3", "viz-card-title", "Customer"),
        createElement("p", "rail-strong", displayValue(order.shipping_name)),
        createElement("p", "muted", displayValue(order.email))
      );
      if (order.customer_id) {
        const custBtn = createButton("View Customer Profile →", () => {
          navigate(`#/customers/${encodeURIComponent(order.customer_id)}`);
        });
        custCard.append(custBtn);
      }
      rightCol.append(custCard);

      if (order.shipping_address) {
        const addrCard = createElement("section", "viz-card");
        addrCard.append(
          createElement("h3", "viz-card-title", "Shipping address"),
          createElement("pre", "detail-address", JSON.stringify(order.shipping_address, null, 2))
        );
        rightCol.append(addrCard);
      }

      // Order Risk Meter (Low / Medium / High like Image 1)
      const riskLevel = order.fraud_decision === "block"
        ? "high"
        : order.fraud_decision === "review"
          ? "medium"
          : "low";
      const riskCard = createElement("section", "viz-card");
      riskCard.append(
        createElement("h3", "viz-card-title", "Order risk"),
        createElement("p", "muted", `FraudMonitor: ${displayValue(order.fraud_decision)} (score ${order.fraud_score ?? 0})`)
      );
      const meter = createElement("div", `risk-meter is-${riskLevel}`);
      meter.append(
        createElement("div", "risk-seg risk-low", "Low"),
        createElement("div", "risk-seg risk-medium", "Medium"),
        createElement("div", "risk-seg risk-high", "High")
      );
      riskCard.append(meter);
      rightCol.append(riskCard);

      // Timeline Card
      const timeCard = createElement("section", "viz-card");
      timeCard.append(createElement("h3", "viz-card-title", "Timeline"));
      const timeline = createElement("ul", "order-timeline");
      if (Array.isArray(order.payment_events) && order.payment_events.length) {
        order.payment_events.forEach((pe) => {
          const li = createElement("li", "timeline-item");
          li.append(
            createElement("span", "timeline-text", `${displayValue(pe.provider)} · ${displayValue(pe.event_type)} (${displayValue(pe.status)})`),
            createElement("span", "timeline-time", formatDate(pe.created_at))
          );
          timeline.append(li);
        });
      }
      const createdLi = createElement("li", "timeline-item");
      createdLi.append(
        createElement("span", "timeline-text", `Order ${displayValue(order.order_number)} created`),
        createElement("span", "timeline-time", formatDate(order.created_at))
      );
      timeline.append(createdLi);
      timeCard.append(timeline);
      rightCol.append(timeCard);

      grid.append(leftCol, rightCol);
      shell.append(grid);
      overviewContent.replaceChildren(shell);
    } catch (error) {
      showPageError(error);
    }
  }

  // ----------------------------------------
  // CUSTOMERS & CUSTOMER DETAIL
  // ----------------------------------------

  async function renderCustomersView(customerId = null) {
    if (customerId) {
      return renderCustomerDetailPage(customerId);
    }

    overviewContent.replaceChildren();

    let offset = 0;
    let search = "";

    const heading = createSectionHeading(
      "Customers",
      "View customer profiles and inspect their available account information."
    );
    const toolbar = createElement("div", "admin-toolbar");
    const searchInput = createSearchInput("Search customer name or phone number");
    toolbar.append(searchInput);

    const results = createElement("div", "admin-results");
    overviewContent.append(heading, toolbar, results);

    async function loadCustomers() {
      results.replaceChildren(createNotice("Loading customers…"));
      try {
        const params = new URLSearchParams({
          limit: String(PAGE_SIZE),
          offset: String(offset),
        });
        if (search) params.set("search", search);

        const result = await adminApi(`/api/admin/customers?${params.toString()}`);
        const customers = extractRows(result, "customers");
        results.replaceChildren();

        if (!customers.length) {
          results.append(createNotice("No customer profiles were found."));
          return;
        }

        const { wrapper, tbody } = createTable(["Customer", "Phone", "Orders", "Joined", "Action"]);

        customers.forEach((customer) => {
          const row = createElement("tr");
          row.append(
            createElement("td", "", displayValue(customer.full_name)),
            createElement("td", "", displayValue(customer.phone)),
            createElement("td", "", displayValue(customer.order_count ?? customer.orders_count ?? "Not available")),
            createElement("td", "", formatDate(customer.created_at))
          );
          const actionCell = createElement("td");
          actionCell.append(
            createButton("Inspect →", () => {
              navigate(`#/customers/${encodeURIComponent(customer.id)}`);
            })
          );
          row.append(actionCell);
          tbody.append(row);
        });

        results.append(wrapper);

        const totalCount = Number.isSafeInteger(result?.total) ? result.total : null;
        results.append(
          createPagination(
            offset,
            totalCount,
            () => {
              offset = Math.max(0, offset - PAGE_SIZE);
              void loadCustomers();
            },
            () => {
              offset += PAGE_SIZE;
              void loadCustomers();
            }
          )
        );
      } catch (error) {
        showPageError(error);
      }
    }

    let searchTimer;
    searchInput.addEventListener("input", () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        search = searchInput.value.trim();
        offset = 0;
        void loadCustomers();
      }, 350);
    });

    await loadCustomers();
  }

  async function renderCustomerDetailPage(id) {
    setPageLoading("Loading customer details…");
    try {
      const result = await adminApi(`/api/admin/customers/${encodeURIComponent(id)}`);
      const customer = result?.customer;
      if (!customer) throw new Error("Customer details were not returned.");

      const custName = displayValue(customer.full_name || customer.email || customer.id);
      pageTitle.textContent = custName;
      document.title = `${custName} — COKITOMI Admin`;
      updateBreadcrumbs([
        { label: "Customers", route: "#/customers" },
        { label: custName },
      ]);

      const panel = createElement("section", "viz-card");
      panel.append(createElement("h2", "section-title", "Customer details"));

      const fields = [
        ["Customer ID", customer.id],
        ["Account status", displayValue(customer.account_status || "active")],
        ["Full name", customer.full_name],
        ["Phone", customer.phone],
        ["Email", customer.email],
        ["Verified total spent", customer.total_spent != null ? formatMoney(customer.total_spent, "USD") : "Unavailable"],
        ["Total orders", customer.order_count != null ? formatNumber(customer.order_count) : "Unavailable"],
        ["Joined", formatDate(customer.created_at)],
      ];

      const list = createElement("dl", "detail-list");
      fields.forEach(([label, value]) => {
        list.append(createElement("dt", "", label), createElement("dd", "", displayValue(value)));
      });
      panel.append(list);

      const orders = Array.isArray(customer.orders) ? customer.orders : [];
      panel.append(createElement("h3", "viz-card-title", "Order history"));

      if (!orders.length) {
        panel.append(createNotice("No order history is available for this customer."));
      } else {
        const { wrapper, tbody } = createTable(["Order number", "Total", "Status", "Date"]);
        orders.forEach((order) => {
          const row = createElement("tr");
          row.append(
            createElement("td", "", displayValue(order.order_number)),
            createElement("td", "", formatMoney(order.total, order.currency))
          );
          const statusCell = createElement("td");
          statusCell.append(createStatusBadge(order.status));
          row.append(statusCell, createElement("td", "", formatDate(order.created_at)));
          tbody.append(row);
        });
        panel.append(wrapper);
      }

      overviewContent.replaceChildren(panel);
    } catch (error) {
      showPageError(error);
    }
  }

  // ----------------------------------------
  // MULTI-PAGE ROUTER
  // ----------------------------------------

  function syncSidebarActiveState(route) {
    const clean = route.replace(/^#\/?/, "");
    const parts = clean.split("/").filter(Boolean);
    const root = parts[0] || "overview";

    document.querySelectorAll(".nav-item[data-view]").forEach((btn) => {
      const match = btn.dataset.view === root;
      btn.classList.toggle("active", match);
      if (match) btn.setAttribute("aria-current", "page");
      else btn.removeAttribute("aria-current");
    });

    // Expand matching nav-group (Products or Analytics)
    document.querySelectorAll(".nav-group").forEach((group) => {
      const gName = group.dataset.group;
      const isOpen =
        (gName === "products" && root === "products") ||
        (gName === "analytics" && root === "analytics");
      group.classList.toggle("is-expanded", isOpen);
    });

    // Highlight exact sub-nav item
    document.querySelectorAll(".sub-nav-item[data-route]").forEach((sub) => {
      const exact = sub.dataset.route === `#/${clean}` || (clean === root && sub.dataset.route === `#/${root}`);
      sub.classList.toggle("is-active", exact);
    });
  }

  async function handleRoute() {
    if (!adminApi) return;

    const hash = window.location.hash || "#/overview";
    currentRoute = hash;
    const clean = hash.replace(/^#\/?/, "");
    const parts = clean.split("/").filter(Boolean);
    const section = parts[0] || "overview";
    const sub = parts[1] ? decodeURIComponent(parts[1]) : null;

    syncSidebarActiveState(hash);
    triggerPageTransition();

    const routeMeta = {
      overview: { title: "Home", crumbs: [{ label: "COKITOMI" }, { label: "Business Overview" }] },
      orders: { title: "Orders", crumbs: [{ label: "COKITOMI", route: "#/overview" }, { label: "Orders" }] },
      products: {
        title: sub === "inventory" ? "Inventory" : sub === "collections" ? "Collections" : "Products",
        crumbs: sub
          ? [{ label: "Products", route: "#/products" }, { label: sub === "inventory" ? "Inventory" : "Collections" }]
          : [{ label: "COKITOMI", route: "#/overview" }, { label: "Products" }],
      },
      customers: { title: "Customers", crumbs: [{ label: "COKITOMI", route: "#/overview" }, { label: "Customers" }] },
      supplier: { title: "Suppliers", crumbs: [{ label: "Products", route: "#/products" }, { label: "Suppliers" }] },
      marketing: { title: "Marketing", crumbs: [{ label: "COKITOMI", route: "#/overview" }, { label: "Marketing" }] },
      analytics: {
        title: sub === "funnel" ? "Conversion Funnel" : sub === "channels" ? "Traffic & Channels" : sub === "reports" ? "Reports" : "Analytics",
        crumbs: sub
          ? [{ label: "Analytics", route: "#/analytics" }, { label: sub === "funnel" ? "Conversion Funnel" : sub === "channels" ? "Traffic & Channels" : "Reports" }]
          : [{ label: "COKITOMI", route: "#/overview" }, { label: "Analytics" }],
      },
      finance: { title: "Finance", crumbs: [{ label: "COKITOMI", route: "#/overview" }, { label: "Finance" }] },
      discounts: { title: "Discounts", crumbs: [{ label: "COKITOMI", route: "#/overview" }, { label: "Discounts" }] },
      security: { title: "Settings & Security", crumbs: [{ label: "COKITOMI", route: "#/overview" }, { label: "Settings & Security" }] },
    };

    const meta = routeMeta[section] || routeMeta.overview;
    pageTitle.textContent = meta.title;
    document.title = `${meta.title} — COKITOMI Admin`;
    updateBreadcrumbs(meta.crumbs);

    if (section === "products") {
      return renderProductsView(overviewContent, adminApi, {
        subView: sub || "all",
        navigate,
      });
    }
    if (section === "supplier") {
      return renderSupplierView(overviewContent, adminApi);
    }
    if (section === "marketing") {
      return renderMarketingView(overviewContent, adminApi);
    }
    if (section === "analytics") {
      return renderAnalyticsView(overviewContent, adminApi, {
        subView: sub || "overview",
        navigate,
      });
    }
    if (section === "finance") {
      return renderFinanceView(overviewContent, adminApi);
    }
    if (section === "discounts") {
      return renderDiscountsView(overviewContent, adminApi);
    }
    if (section === "online-store") {
      return renderOnlineStoreView(overviewContent, navigate, adminApi);
    }
    if (section === "refunds") {
      return renderRefundsView(overviewContent, adminApi);
    }
    if (section === "checkout-alerts") {
      return renderCheckoutAlertsView(overviewContent, adminApi);
    }
    if (section === "security") {
      return renderSecurityView(overviewContent, adminApi);
    }
    if (section === "orders") {
      return renderOrdersView(sub);
    }
    if (section === "customers") {
      return renderCustomersView(sub);
    }

    return refreshBusinessOverview();
  }

  document.querySelectorAll("[data-route]").forEach((button) => {
    button.addEventListener("click", () => {
      if (!button.disabled && adminApi) {
        navigate(button.dataset.route);
      }
    });
  });

  window.addEventListener("hashchange", () => {
    if (adminApi && !dashboardView.hidden) {
      void handleRoute();
    }
  });

  function updateLiveSyncBadge() {
    const pill = document.querySelector(".env-pill");
    if (pill) {
      pill.textContent = `Live · ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}`;
    }
  }

  function parseRoute() {
    const hash = window.location.hash || "#/overview";
    const clean = hash.replace(/^#\/?/, "");
    const parts = clean.split("/").filter(Boolean);
    return {
      hash,
      section: parts[0] || "overview",
      sub: parts[1] ? decodeURIComponent(parts[1]) : null,
    };
  }

  let lastKnownOrderCount = null;
  let swRegistration = null;
  let deferredInstallPrompt = null;

  function playOrderChime() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(587.33, ctx.currentTime);
      osc.frequency.setValueAtTime(880, ctx.currentTime + 0.12);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.36);
    } catch {
      // Ignore audio autoplay blocks
    }
  }

  function notifyNewOrders(newOrdersCount) {
    playOrderChime();
    const isTest = newOrdersCount <= 0;
    const title = isTest
      ? "COKITOMI Order Alerts Active"
      : `New COKITOMI Order${newOrdersCount > 1 ? "s" : ""}!`;
    const body = isTest
      ? "You will be notified immediately whenever a new customer order arrives."
      : `${newOrdersCount} new order${newOrdersCount > 1 ? "s" : ""} just arrived. Tap to review in Orders.`;
    if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
    if (swRegistration?.showNotification) {
      void swRegistration.showNotification(title, {
        body,
        icon: "./assets/cokitomi-icon-192.png",
        badge: "./assets/cokitomi-favicon-32.png",
        tag: "cokitomi-order-alert",
        renotify: true,
        data: { url: "./admin.html#/orders" },
      });
    } else {
      new Notification(title, { body, icon: "./assets/cokitomi-icon-192.png" });
    }
  }

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./admin-sw.js").then((reg) => {
      swRegistration = reg;
    }).catch(() => {});
  }

  const installAppBtn = document.getElementById("installAppBtn");
  const isStandalone = window.matchMedia?.("(display-mode: standalone)")?.matches || window.navigator.standalone === true;
  const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent || "");

  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredInstallPrompt = event;
    if (installAppBtn && !isStandalone) {
      installAppBtn.hidden = false;
    }
  });

  if (installAppBtn && isIos && !isStandalone) {
    installAppBtn.hidden = false;
  }

  installAppBtn?.addEventListener("click", async () => {
    if (deferredInstallPrompt) {
      deferredInstallPrompt.prompt();
      const choice = await deferredInstallPrompt.userChoice;
      if (choice?.outcome === "accepted") installAppBtn.hidden = true;
      deferredInstallPrompt = null;
      return;
    }
    if (isIos) {
      window.alert("To install COKITOMI Admin on your iPhone/iPad:\n1. Tap the Share button (box with arrow) in Safari.\n2. Scroll down and tap 'Add to Home Screen'.\n3. Tap 'Add'.");
    }
  });

  const enableAlertsBtn = document.getElementById("enableAlertsBtn");
  function syncAlertsButton() {
    if (!enableAlertsBtn) return;
    if (typeof Notification === "undefined") {
      enableAlertsBtn.hidden = true;
      return;
    }
    if (Notification.permission === "granted") {
      enableAlertsBtn.textContent = "🔔 Alerts On";
    } else if (Notification.permission === "denied") {
      enableAlertsBtn.textContent = "🔕 Alerts Blocked";
    } else {
      enableAlertsBtn.textContent = "🔔 Alerts";
    }
  }
  syncAlertsButton();

  enableAlertsBtn?.addEventListener("click", async () => {
    if (typeof Notification === "undefined") return;
    const perm = await Notification.requestPermission();
    syncAlertsButton();
    if (perm === "granted") {
      notifyNewOrders(0);
    }
  });

  // Real-time store sync every 30s & on tab focus (skips while user is typing in a form)
  function runRealtimeSync() {
    if (!adminApi || dashboardView.hidden || document.hidden) return;
    const active = document.activeElement?.tagName;
    if (active === "INPUT" || active === "TEXTAREA" || active === "SELECT") return;
    const { section } = parseRoute();
    if (["overview", "orders", "customers", "analytics", "finance", "marketing"].includes(section)) {
      void Promise.resolve(handleRoute()).then(() => {
        const currentOrders = Number(overviewData?.orders?.total?.value);
        if (Number.isFinite(currentOrders)) {
          if (lastKnownOrderCount !== null && currentOrders > lastKnownOrderCount) {
            notifyNewOrders(currentOrders - lastKnownOrderCount);
          }
          lastKnownOrderCount = currentOrders;
        }
      }).finally(updateLiveSyncBadge);
    }
  }

  window.setInterval(runRealtimeSync, 30000);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) runRealtimeSync();
  });

  // Auto-lock admin session after 30 minutes of inactivity
  let lastActivityAt = Date.now();
  const touchActivity = () => { lastActivityAt = Date.now(); };
  ["mousemove", "keydown", "click", "scroll", "touchstart"].forEach((evt) => {
    document.addEventListener(evt, touchActivity, { passive: true });
  });
  window.setInterval(() => {
    if (!adminApi || dashboardView.hidden) return;
    if (Date.now() - lastActivityAt > 30 * 60_000) {
      void signOut("Session locked after 30 minutes of inactivity.");
    }
  }, 60_000);
})();
