import { logoutAndRedirect } from "./admin-session.js?v=20261205-ae1";
import { createAdminApi } from "./admin-api.js?v=20261205-ae1";
import { renderProductsView } from "./admin-products.js?v=20261205-ae1";
import { renderSupplierView } from "./admin-supplier.js?v=20261205-ae1";

(() => {
  "use strict";

  const API_BASE = "https://cokitomi-api.onrender.com";

  const authView = document.getElementById("authView");
  const dashboardView = document.getElementById("dashboardView");
  const loginForm = document.getElementById("loginForm");
  const loginButton = document.getElementById("loginButton");
  const authMessage = document.getElementById("authMessage");
  const overviewContent = document.getElementById("overviewContent");

  const supabaseUrl = window.COKITOMI_SUPABASE_URL;
  const publishableKey = window.COKITOMI_SUPABASE_PUBLISHABLE_KEY;

  let authClient = null;
  let adminApi = null;
  let overviewData = null;

  const PAGE_SIZE = 25;

  function showMessage(message) {
    authMessage.textContent = message;
  }

  const logoutResult = new URLSearchParams(
    window.location.search
  ).get("logout");

  if (logoutResult === "warning") {
    showMessage(
      "This browser is signed out, but Supabase could not confirm remote session revocation. Check your connection before signing in again."
    );
  } else if (logoutResult === "success") {
    showMessage("You have been logged out.");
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
      "Current business data"
    );

    const intro = createElement(
      "p",
      "section-copy",
      "Counts are read from the existing Supabase tables. Unavailable means the backend could not verify that data source."
    );

    const grid = createElement("div", "metric-grid");

    addMetric(
      grid,
      "Catalogue products",
      countLabel(overview.catalogue?.total),
      "All rows currently available to the backend",
      overview.catalogue?.total?.status !== "available"
    );

    addMetric(
      grid,
      "Active products",
      countLabel(overview.catalogue?.active),
      "Products marked active in Supabase",
      overview.catalogue?.active?.status !== "available"
    );

    addMetric(
      grid,
      "Orders",
      countLabel(overview.orders?.total),
      "Existing order records",
      overview.orders?.total?.status !== "available"
    );

    addMetric(
      grid,
      "Customer profiles",
      countLabel(overview.customers?.total),
      "Existing customer profile records",
      overview.customers?.total?.status !== "available"
    );

    addMetric(
      grid,
      "Pending CJ recommendations",
      countLabel(overview.recommendations?.pending),
      "Private recommendations awaiting review",
      overview.recommendations?.pending?.status !== "available"
    );

    addMetric(
      grid,
      "Revenue",
      "Unavailable",
      overview.revenue?.reason || "Verified payment data is unavailable.",
      true
    );

    const banner = createElement("section", "status-banner");

    const bannerTitle = createElement(
      "h2",
      "",
      "Business dashboard"
    );

    const bannerText = createElement(
      "p",
      "",
      "Manage products, inspect customer orders, review customer profiles and research CJ supplier products from this dashboard."
    );

    banner.append(bannerTitle, bannerText);

    overviewContent.append(
      heading,
      intro,
      grid,
      banner
    );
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

    showMessage("Signing out…");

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

    authView.hidden = true;
    dashboardView.hidden = false;

    showMessage("");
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

    loginButton.disabled = true;

    showMessage(
      "Signing in and verifying administrator access…"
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
        error.message || "Sign-in could not be completed."
      );

    } finally {
      loginButton.disabled = false;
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

        const fields = [
          ["Order ID", order.id],
          ["Order number", order.order_number],
          ["Customer email", order.email],
          ["Customer name", order.shipping_name],
          ["Status", order.status],
          ["Currency", order.currency],
          ["Subtotal", formatMoney(order.subtotal, order.currency)],
          ["Shipping", formatMoney(order.shipping_total, order.currency)],
          ["Tax", formatMoney(order.tax_total, order.currency)],
          ["Total", formatMoney(order.total, order.currency)],
          ["Payment provider", order.payment_provider],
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
          ["Full name", customer.full_name],
          ["Phone", customer.phone],
          ["Email", customer.email],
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
      overview: "Business overview",
      products: "Products",
      orders: "Orders",
      customers: "Customers",
      supplier: "Supplier research",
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
      return renderProductsView(
        overviewContent,
        adminApi
      );
    }

    if (view === "supplier") {
      return renderSupplierView(
        overviewContent,
        adminApi
      );
    }

    if (view === "orders") {
      return renderOrdersView();
    }

    if (view === "customers") {
      return renderCustomersView();
    }

    if (overviewData) {
      renderOverview(overviewData);
    }
  }

  document.querySelectorAll("[data-view]").forEach((button) => {
    button.addEventListener("click", () => {
      if (!button.disabled && adminApi) {
        void showView(button.dataset.view);
      }
    });
  });

})();