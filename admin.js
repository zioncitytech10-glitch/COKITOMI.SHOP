import { logoutAndRedirect } from "./admin-session.js?v=20261207-ui6";
import { createAdminApi } from "./admin-api.js?v=20261207-ui6";
import { renderProductsView } from "./admin-products.js?v=20261207-ui6";
import { renderSupplierView } from "./admin-supplier.js?v=20261207-ui6";
import { renderSecurityView } from "./admin-security.js?v=20261207-ui6";
import { renderMarketingView } from "./admin-marketing.js?v=20261207-ui6";
import { renderAnalyticsView } from "./admin-analytics.js?v=20261207-ui6";
import { renderFinanceView } from "./admin-finance.js?v=20261207-ui6";
import { renderDiscountsView } from "./admin-discounts.js?v=20261207-ui6";

(() => {
  "use strict";

  const API_BASE = "https://cokitomi-api.onrender.com";

  const authView = document.getElementById("authView");
  const dashboardView = document.getElementById("dashboardView");
  const loginForm = document.getElementById("loginForm");
  const loginButton = document.getElementById("loginButton");
  const passwordInput = document.getElementById("password");
  const togglePasswordButton = document.getElementById("togglePassword");
  const authMessage = document.getElementById("authMessage");
  const overviewContent = document.getElementById("overviewContent");

  const supabaseUrl = window.COKITOMI_SUPABASE_URL;
  const publishableKey = window.COKITOMI_SUPABASE_PUBLISHABLE_KEY;

  let authClient = null;
  let adminApi = null;
  let overviewData = null;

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

    if (className) {
      element.className = className;
    }

    if (text !== undefined && text !== null) {
      element.textContent = String(text);
    }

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

    if (!Number.isFinite(amount)) {
      return "Unavailable";
    }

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

    if (Number.isNaN(date.getTime())) {
      return "Unavailable";
    }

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
    overviewContent.replaceChildren(
      createNotice(message)
    );
  }

  function showPageError(error) {
    overviewContent.replaceChildren(
      createNotice(
        error?.message || "Unable to load this section. Please try again.",
        "notice"
      )
    );
  }


  // ----------------------------------------
  // OVERVIEW
  // ----------------------------------------

  function countLabel(metric) {
    if (
      !metric ||
      metric.status !== "available" ||
      !Number.isSafeInteger(metric.value)
    ) {
      return "Unavailable";
    }

    return formatNumber(metric.value);
  }

  function addMetric(grid, label, value, note, unavailable = false) {
    const card = createElement(
      "article",
      `metric-card${unavailable ? " metric-unavailable" : ""}`
    );

    const title = createElement("span", "metric-label", label);
    const number = createElement("strong", "metric-value", value);
    const detail = createElement("span", "metric-note", note);

    card.append(title, number, detail);
    grid.append(card);
  }

  function renderOverview(overview) {
    overviewData = overview;

    overviewContent.replaceChildren();

    const heading = createElement(
      "h2",
      "section-title",
      "Business Overview"
    );

    const intro = createElement(
      "p",
      "section-copy",
      "Verified figures read directly from Supabase. Unpaid orders are excluded from revenue and AOV; unavailable metrics are shown explicitly."
    );

    const grid = createElement("div", "metric-grid");

    const revenueAvailable =
      overview.revenue?.status === "available" &&
      Number.isFinite(Number(overview.revenue.value));
    addMetric(
      grid,
      "Total revenue",
      revenueAvailable
        ? formatMoney(overview.revenue.value, overview.revenue.currency || "USD")
        : "Unavailable",
      revenueAvailable
        ? "Verified paid orders recorded via PayGuard"
        : (overview.revenue?.reason || "Verified payment data is unavailable."),
      !revenueAvailable
    );

    const aovAvailable =
      overview.averageOrderValue?.status === "available" &&
      Number.isFinite(Number(overview.averageOrderValue.value));
    addMetric(
      grid,
      "Average order value",
      aovAvailable
        ? formatMoney(overview.averageOrderValue.value, overview.averageOrderValue.currency || "USD")
        : "Unavailable",
      aovAvailable
        ? "Average across verified paid orders"
        : (overview.averageOrderValue?.reason || "Requires verified paid orders."),
      overview.averageOrderValue?.status === "unavailable"
    );

    addMetric(
      grid,
      "Total orders",
      countLabel(overview.orders?.total),
      "All order records in Supabase",
      overview.orders?.total?.status !== "available"
    );

    addMetric(
      grid,
      "Total customers",
      countLabel(overview.customers?.total),
      "Registered customer profiles",
      overview.customers?.total?.status !== "available"
    );

    addMetric(
      grid,
      "Total / Active products",
      `${countLabel(overview.catalogue?.total)} / ${countLabel(overview.catalogue?.active)}`,
      "Catalogue rows / live on storefront",
      overview.catalogue?.total?.status !== "available"
    );

    addMetric(
      grid,
      "Pending orders",
      countLabel(overview.orderBreakdown?.pending),
      "Pending or payment processing",
      overview.orderBreakdown?.pending?.status !== "available"
    );

    addMetric(
      grid,
      "Completed orders",
      countLabel(overview.orderBreakdown?.completed),
      "Paid, processing, shipped or delivered",
      overview.orderBreakdown?.completed?.status !== "available"
    );

    addMetric(
      grid,
      "Cancelled / Refunded",
      countLabel(overview.orderBreakdown?.cancelledRefunded),
      "Cancelled or refunded orders",
      overview.orderBreakdown?.cancelledRefunded?.status !== "available"
    );

    overviewContent.append(heading, intro, grid);

    // Sales Analytics (Daily / Weekly / Monthly / Yearly)
    const salesCard = createElement("section", "admin-record admin-record-spaced");
    salesCard.append(createElement("h3", "", "Sales Analytics (Daily / Weekly / Monthly / Yearly)"));
    const periodBar = createElement("div", "admin-filter-pills");
    const trendHost = createElement("div", "");
    let activePeriod = "daily";

    const drawSales = () => {
      trendHost.replaceChildren();
      const trends = overview.salesTrends;
      if (!trends || trends.status !== "available") {
        trendHost.append(createElement("p", "notice is-warning", trends?.reason || "Verified sales analytics require active payment processing."));
        return;
      }
      const rows = trends[activePeriod] || [];
      if (!rows.length) {
        trendHost.append(createElement("p", "muted", "No verified paid orders recorded in this timeframe yet."));
        return;
      }
      const { wrapper, tbody } = createTable(["Period", "Paid Orders", "Verified Revenue"]);
      rows.forEach((r) => {
        const tr = createElement("tr");
        tr.append(
          createElement("td", "", r.period),
          createElement("td", "", formatNumber(r.orders)),
          createElement("td", "", formatMoney(r.revenue, "USD")),
        );
        tbody.append(tr);
      });
      trendHost.append(wrapper);
    };

    for (const [key, label] of [["daily", "Daily"], ["weekly", "Weekly"], ["monthly", "Monthly"], ["yearly", "Yearly"]]) {
      const btn = createElement("button", `quiet-button${key === activePeriod ? " is-selected-pill" : ""}`, label);
      btn.type = "button";
      btn.addEventListener("click", () => {
        activePeriod = key;
        periodBar.querySelectorAll("button").forEach((b) => b.classList.remove("is-selected-pill"));
        btn.classList.add("is-selected-pill");
        drawSales();
      });
      periodBar.append(btn);
    }
    salesCard.append(periodBar, trendHost);
    drawSales();
    overviewContent.append(salesCard);

    // Best-Selling Products & Low-Stock Alerts
    const twoCol = createElement("div", "two-col-grid admin-record-spaced");

    const bestCard = createElement("section", "admin-record");
    bestCard.append(createElement("h3", "", "Best-Selling Products"));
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
          createElement("td", "", formatMoney(b.revenue, "USD")),
        );
        tbody.append(tr);
      });
      bestCard.append(wrapper);
    }

    const stockCard = createElement("section", "admin-record");
    stockCard.append(createElement("h3", "", "Low-Stock & Out-of-Stock Alerts"));
    const alerts = overview.inventoryAlerts;
    const alertRows = [
      ...(alerts?.outOfStock || []).map((p) => ({ ...p, alert: "Out of stock (0)" })),
      ...(alerts?.lowStock || []).map((p) => ({ ...p, alert: `Low stock (${p.stock_quantity})` })),
    ];
    if (!alerts) {
      stockCard.append(createElement("p", "muted", "Loading inventory alerts…"));
    } else if (!alertRows.length) {
      stockCard.append(createElement("p", "muted", `No active low-stock (<= ${alerts.lowStockThreshold}) or out-of-stock alerts. Unverified stock items: ${alerts.counts?.unverifiedStock ?? 0}.`));
    } else {
      const { wrapper, tbody } = createTable(["Product", "Stock Alert", "Status"]);
      alertRows.forEach((p) => {
        const tr = createElement("tr");
        tr.append(
          createElement("td", "", p.name),
          createElement("td", "", p.alert),
          createElement("td", "", p.is_active ? "Active" : "Inactive"),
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

  async function loadAuthorizedOverview(user) {
    const {
      data: { session },
    } = await authClient.auth.getSession();

    if (!session?.access_token) {
      throw new Error(
        "Your sign-in session is no longer valid. Please sign in again."
      );
    }

    const response = await fetch(
      `${API_BASE}/api/admin/overview`,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${session.access_token}`,
        },
        cache: "no-store",
      }
    );

    if (response.status === 401 || response.status === 403) {
      await signOut();

      throw new Error(
        "This Supabase account is not authorized as a COKITOMI administrator."
      );
    }

    if (!response.ok) {
      throw new Error(
        "The admin service could not load the overview. Please try again later."
      );
    }

    const result = await response.json();

    if (
      !result?.admin?.id ||
      result.admin.id !== user.id ||
      !result.overview
    ) {
      await signOut();

      throw new Error(
        "Administrator authorization could not be confirmed."
      );
    }

    renderOverview(result.overview);

    adminApi = createAdminApi(
      authClient,
      () => {
        void signOut();
      }
    );

    document.getElementById("adminEmail").textContent =
      user.email || "Administrator";

    showMessage("Administrator access verified.", "success");

    authView.hidden = true;
    dashboardView.hidden = false;

    showMessage("");
    void refreshBusinessOverview();
  }

  if (
    !supabaseUrl ||
    !publishableKey ||
    !window.supabase?.createClient
  ) {
    showMessage(
      "Admin sign-in is unavailable because the public Supabase configuration did not load."
    );
  } else {
    authClient = window.supabase.createClient(
      supabaseUrl,
      publishableKey,
      {
        auth: {
          persistSession: false,
          autoRefreshToken: true,
          detectSessionInUrl: false,
        },
      }
    );
  }

  loginForm.addEventListener("submit", async (event) => {
    event.preventDefault();

    if (!authClient) return;

    resetPasswordVisibility();
    loginButton.disabled = true;
    loginButton.textContent = "Verifying access…";

    showMessage(
      "Signing in and verifying administrator access…",
      "loading"
    );

    try {
      const form = new FormData(loginForm);

      const { error } =
        await authClient.auth.signInWithPassword({
          email: String(form.get("email") || "").trim(),
          password: String(form.get("password") || ""),
        });

      if (error) {
        throw new Error(
          "Sign-in failed. Check your email and password."
        );
      }

      const {
        data,
        error: userError,
      } = await authClient.auth.getUser();

      if (userError || !data.user) {
        throw new Error(
          "Supabase could not verify this sign-in."
        );
      }

      await loadAuthorizedOverview(data.user);

    } catch (error) {
      if (!dashboardView.hidden) {
        await signOut();
      }

      showMessage(
        error.message || "Sign-in could not be completed.",
        "error"
      );

    } finally {
      loginButton.disabled = false;
      loginButton.textContent = "Sign in securely";
    }
  });

  document
    .getElementById("logoutButton")
    .addEventListener("click", signOut);


  // ----------------------------------------
  // ORDERS
  // ----------------------------------------

  function extractRows(result, key) {
    if (Array.isArray(result)) {
      return result;
    }

    if (Array.isArray(result?.[key])) {
      return result[key];
    }

    if (Array.isArray(result?.data)) {
      return result.data;
    }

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

    headers.forEach((header) => {
      headerRow.append(
        createElement("th", "", header)
      );
    });

    thead.append(headerRow);

    const tbody = createElement("tbody");

    table.append(thead, tbody);
    wrapper.append(table);

    return { wrapper, tbody };
  }

  function createStatusBadge(status) {
    const safeStatus = String(status || "unknown")
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, "");

    const badge = createElement(
      "span",
      `status-badge status-${safeStatus}`,
      String(status || "Unknown").replaceAll("_", " ")
    );

    return badge;
  }

  function createButton(label, onClick) {
    const button = createElement(
      "button",
      "quiet-button",
      label
    );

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

    const previous = createButton(
      "Previous",
      onPrevious
    );

    previous.disabled = offset <= 0;

    const next = createButton(
      "Next",
      onNext
    );

    next.disabled =
      typeof total === "number" &&
      offset + PAGE_SIZE >= total;

    const label = createElement(
      "span",
      "muted",
      `Showing records from ${offset + 1} to ${offset + PAGE_SIZE}`
    );

    wrapper.append(previous, label, next);

    return wrapper;
  }

  async function renderOrdersView() {
    overviewContent.replaceChildren();

    let offset = 0;
    let search = "";
    let status = "";

    const heading = createSectionHeading(
      "Orders",
      "Review customer orders and inspect individual order records."
    );

    const toolbar = createElement("div", "admin-toolbar");

    const searchInput = createSearchInput(
      "Search order number or customer email"
    );

    const statusSelect = createElement("select");

    statusSelect.setAttribute(
      "aria-label",
      "Filter orders by status"
    );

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

    overviewContent.append(
      heading,
      toolbar,
      results
    );

    async function loadOrders() {
      results.replaceChildren(
        createNotice("Loading orders…")
      );

      try {
        const params = new URLSearchParams({
          limit: String(PAGE_SIZE),
          offset: String(offset),
        });

        if (search) params.set("search", search);
        if (status) params.set("status", status);

        const result = await adminApi(
          `/api/admin/orders?${params.toString()}`
        );

        const orders = extractRows(result, "orders");

        results.replaceChildren();

        if (!orders.length) {
          results.append(
            createNotice(
              "No orders were found for this search."
            )
          );

          return;
        }

        const { wrapper, tbody } = createTable([
          "Order",
          "Customer",
          "Total",
          "Status",
          "Date",
          "Action",
        ]);

        orders.forEach((order) => {
          const row = createElement("tr");

          const orderNumber = displayValue(
            order.order_number || order.id
          );

          const customer = displayValue(
            order.email || order.shipping_name
          );

          const currency = order.currency || "USD";

          const total = formatMoney(
            order.total,
            currency
          );

          const date = formatDate(order.created_at);

          const cells = [
            orderNumber,
            customer,
            total,
          ];

          cells.forEach((value) => {
            row.append(createElement("td", "", value));
          });

          const statusCell = createElement("td");
          statusCell.append(
            createStatusBadge(order.status)
          );

          row.append(statusCell);

          row.append(
            createElement("td", "", date)
          );

          const actionCell = createElement("td");

          actionCell.append(
            createButton("View", () => {
              void showOrderDetails(order.id);
            })
          );

          row.append(actionCell);

          tbody.append(row);
        });

        results.append(wrapper);

        const totalCount = Number.isSafeInteger(result?.total)
          ? result.total
          : null;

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

    async function showOrderDetails(id) {
      results.replaceChildren(
        createNotice("Loading order details…")
      );

      try {
        const result = await adminApi(
          `/api/admin/orders/${encodeURIComponent(id)}`
        );

        const order = result?.order;

        if (!order) {
          throw new Error("Order details were not returned.");
        }

        const panel = createElement("section", "detail-panel");

        panel.append(
          createElement("h2", "section-title", "Order details"),
          createElement(
            "p",
            "section-copy",
            `Order ${displayValue(order.order_number)}`
          )
        );

        const paymentStatus = order.status === "refunded"
          ? "Refunded"
          : order.payment_reference
            ? `Paid (${order.payment_provider || "verified"})`
            : "Unpaid / Pending payment";

        const fields = [
          ["Order ID", order.id],
          ["Order number", order.order_number],
          ["Customer email", order.email],
          ["Customer name", order.shipping_name],
          ["Order / Fulfilment status", order.status],
          ["Payment status", paymentStatus],
          ["Currency", order.currency],
          ["Subtotal", formatMoney(order.subtotal, order.currency)],
          ["Shipping", formatMoney(order.shipping_total, order.currency)],
          ["Tax", formatMoney(order.tax_total, order.currency)],
          ["Total", formatMoney(order.total, order.currency)],
          ["Payment reference", order.payment_reference],
          ["FraudMonitor status", `${displayValue(order.fraud_decision)} (score ${order.fraud_score ?? 0})`],
          ["Supplier order ID", order.supplier_order_id],
          ["Created", formatDate(order.created_at)],
          ["Tracking number", order.tracking_number],
          ["Tracking URL", order.tracking_url],
        ];

        const list = createElement("dl", "detail-list");

        fields.forEach(([label, value]) => {
          list.append(
            createElement("dt", "", label),
            createElement("dd", "", displayValue(value))
          );
        });

        panel.append(list);

        if (Array.isArray(order.items) && order.items.length) {
          panel.append(createElement("h3", "", "Purchased line items"));
          const { wrapper: itemsWrap, tbody: itemsBody } = createTable(["Product", "Variant", "Qty", "Unit Price", "Line Total"]);
          order.items.forEach((item) => {
            const tr = createElement("tr");
            tr.append(
              createElement("td", "", displayValue(item.product_name)),
              createElement("td", "", displayValue(item.variant_id || "Standard")),
              createElement("td", "", formatNumber(item.quantity)),
              createElement("td", "", formatMoney(item.unit_price, order.currency)),
              createElement("td", "", formatMoney(item.line_total, order.currency)),
            );
            itemsBody.append(tr);
          });
          panel.append(itemsWrap);
        }

        if (Array.isArray(order.payment_events) && order.payment_events.length) {
          panel.append(createElement("h3", "", "Payment event history"));
          const { wrapper: peWrap, tbody: peBody } = createTable(["Provider", "Event", "Status", "Amount", "Timestamp"]);
          order.payment_events.forEach((pe) => {
            const tr = createElement("tr");
            tr.append(
              createElement("td", "", displayValue(pe.provider)),
              createElement("td", "", displayValue(pe.event_type)),
              createElement("td", "", displayValue(pe.status)),
              createElement("td", "", pe.amount != null ? formatMoney(pe.amount, pe.currency || order.currency) : "—"),
              createElement("td", "", formatDate(pe.created_at)),
            );
            peBody.append(tr);
          });
          panel.append(peWrap);
        }

        if (order.shipping_address) {
          const address = createElement("section");

          address.append(
            createElement("h3", "", "Shipping address"),
            createElement(
              "pre",
              "detail-address",
              JSON.stringify(order.shipping_address, null, 2)
            )
          );

          panel.append(address);
        }

        // OrderGuard & Fulfilment Management Form
        const manageSection = createElement("section", "product-edit");
        manageSection.append(createElement("h3", "", "OrderGuard Fulfilment & Tracking Controls"));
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
        panel.append(manageSection);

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
            await showOrderDetails(order.id);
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

        panel.prepend(
          createButton("← Back to orders", () => {
            void loadOrders();
          })
        );

        results.replaceChildren(panel);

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


  // ----------------------------------------
  // CUSTOMERS
  // ----------------------------------------

  async function renderCustomersView() {
    overviewContent.replaceChildren();

    let offset = 0;
    let search = "";

    const heading = createSectionHeading(
      "Customers",
      "View customer profiles and inspect their available account information."
    );

    const toolbar = createElement("div", "admin-toolbar");

    const searchInput = createSearchInput(
      "Search customer name or phone number"
    );

    toolbar.append(searchInput);

    const results = createElement("div", "admin-results");

    overviewContent.append(
      heading,
      toolbar,
      results
    );

    async function loadCustomers() {
      results.replaceChildren(
        createNotice("Loading customers…")
      );

      try {
        const params = new URLSearchParams({
          limit: String(PAGE_SIZE),
          offset: String(offset),
        });

        if (search) params.set("search", search);

        const result = await adminApi(
          `/api/admin/customers?${params.toString()}`
        );

        const customers = extractRows(result, "customers");

        results.replaceChildren();

        if (!customers.length) {
          results.append(
            createNotice(
              "No customer profiles were found."
            )
          );

          return;
        }

        const { wrapper, tbody } = createTable([
          "Customer",
          "Phone",
          "Orders",
          "Joined",
          "Action",
        ]);

        customers.forEach((customer) => {
          const row = createElement("tr");

          row.append(
            createElement(
              "td",
              "",
              displayValue(customer.full_name)
            )
          );

          row.append(
            createElement(
              "td",
              "",
              displayValue(customer.phone)
            )
          );

          row.append(
            createElement(
              "td",
              "",
              displayValue(
                customer.order_count ??
                customer.orders_count ??
                "Not available"
              )
            )
          );

          row.append(
            createElement(
              "td",
              "",
              formatDate(customer.created_at)
            )
          );

          const actionCell = createElement("td");

          actionCell.append(
            createButton("View", () => {
              void showCustomerDetails(customer.id);
            })
          );

          row.append(actionCell);

          tbody.append(row);
        });

        results.append(wrapper);

        const totalCount = Number.isSafeInteger(result?.total)
          ? result.total
          : null;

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

    async function showCustomerDetails(id) {
      results.replaceChildren(
        createNotice("Loading customer details…")
      );

      try {
        const result = await adminApi(
          `/api/admin/customers/${encodeURIComponent(id)}`
        );

        const customer = result?.customer;

        if (!customer) {
          throw new Error("Customer details were not returned.");
        }

        const panel = createElement("section", "detail-panel");

        panel.append(
          createElement("h2", "section-title", "Customer details")
        );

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
          list.append(
            createElement("dt", "", label),
            createElement("dd", "", displayValue(value))
          );
        });

        panel.append(list);

        const orders = Array.isArray(customer.orders)
          ? customer.orders
          : [];

        panel.append(
          createElement("h3", "", "Order history")
        );

        if (!orders.length) {
          panel.append(
            createNotice(
              "No order history is available for this customer."
            )
          );
        } else {
          const { wrapper, tbody } = createTable([
            "Order number",
            "Total",
            "Status",
            "Date",
          ]);

          orders.forEach((order) => {
            const row = createElement("tr");

            row.append(
              createElement(
                "td",
                "",
                displayValue(order.order_number)
              )
            );

            row.append(
              createElement(
                "td",
                "",
                formatMoney(order.total, order.currency)
              )
            );

            const statusCell = createElement("td");

            statusCell.append(
              createStatusBadge(order.status)
            );

            row.append(statusCell);

            row.append(
              createElement(
                "td",
                "",
                formatDate(order.created_at)
              )
            );

            tbody.append(row);
          });

          panel.append(wrapper);
        }

        panel.prepend(
          createButton("← Back to customers", () => {
            void loadCustomers();
          })
        );

        results.replaceChildren(panel);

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


  // ----------------------------------------
  // NAVIGATION
  // ----------------------------------------

  async function showView(view) {
    const labels = {
      overview: "Business Overview",
      products: "Products",
      orders: "Orders",
      customers: "Customers",
      supplier: "Suppliers",
      marketing: "Marketing",
      analytics: "Analytics",
      finance: "Finance",
      discounts: "Discounts & Promotions",
      security: "Security & Settings",
    };

    document.querySelectorAll("[data-view]").forEach((button) => {
      const selected = button.dataset.view === view;

      button.classList.toggle("active", selected);

      if (selected) {
        button.setAttribute("aria-current", "page");
      } else {
        button.removeAttribute("aria-current");
      }
    });

    document.querySelector(".topbar h1").textContent =
      labels[view] || labels.overview;

    if (view === "products") {
      return renderProductsView(overviewContent, adminApi);
    }

    if (view === "supplier") {
      return renderSupplierView(overviewContent, adminApi);
    }

    if (view === "marketing") {
      return renderMarketingView(overviewContent, adminApi);
    }

    if (view === "analytics") {
      return renderAnalyticsView(overviewContent, adminApi);
    }

    if (view === "finance") {
      return renderFinanceView(overviewContent, adminApi);
    }

    if (view === "discounts") {
      return renderDiscountsView(overviewContent, adminApi);
    }

    if (view === "security") {
      return renderSecurityView(overviewContent, adminApi);
    }

    if (view === "orders") {
      return renderOrdersView();
    }

    if (view === "customers") {
      return renderCustomersView();
    }

    return refreshBusinessOverview();
  }

  document.querySelectorAll("[data-view]").forEach((button) => {
    button.addEventListener("click", () => {
      if (!button.disabled && adminApi) {
        void showView(button.dataset.view);
      }
    });
  });

})();