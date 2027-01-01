const make = (tag, className = "", text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = String(text ?? "");
  return node;
};

const shown = (value) =>
  value === null || value === undefined || value === ""
    ? "Unavailable / unverified"
    : String(value);

const formatPrice = (value, currency = "USD") => {
  if (value === null || value === undefined || value === "" || !Number.isFinite(Number(value))) {
    return "Unavailable";
  }

  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency
    }).format(Number(value));
  } catch {
    return `${currency} ${Number(value).toFixed(2)}`;
  }
};

const splitLines = (value) =>
  String(value || "")
    .split(/[\n,]+/)
    .map((item) => item.trim())
    .filter(Boolean);

const field = (name, label, value = "", type = "text", required = false) => {
  const wrapper = make("label", "admin-field");
  wrapper.append(make("span", "", label));

  const input = type === "textarea" ? make("textarea") : make("input");

  if (type !== "textarea") input.type = type;

  input.name = name;
  input.value = value ?? "";
  input.required = required;

  if (type === "number") {
    input.min = "0";
    input.step = name === "stock_quantity" ? "1" : "0.01";
  }

  const errorEl = make("small", "admin-field-error");
  errorEl.setAttribute("role", "alert");
  wrapper.append(input, errorEl);
  return wrapper;
};

function createProductForm(api, onSuccess) {
  const details = make("details", "product-edit admin-create-panel");
  details.open = true;

  details.append(make("summary", "", "＋ Add a new product"));

  const form = make("form", "admin-edit-form");

  form.append(
    field("name", "Product name", "", "text", true),
    field("slug", "Product URL slug", "", "text", true),
    field("price", "Retail price (USD)", "", "number", true),
    field("stock_quantity", "Stock quantity (blank = unverified)", "", "number"),
    field("image_url", "Main image URL", ""),
    field("gallery_urls", "Additional image URLs (one per line)", "", "textarea"),
    field("collection_ids", "Collection IDs (one per line)", "", "textarea"),
    field("description", "Short description", "", "textarea"),
    field("detail_description", "Full product description", "", "textarea")
  );

  const feedback = make("p", "admin-notice");
  feedback.setAttribute("role", "status");

  const submit = make("button", "primary-button", "Create product");
  submit.type = "submit";

  form.append(submit, feedback);

  form.addEventListener("submit", async (event) => {
    event.preventDefault();

    form.querySelectorAll(".admin-field-error").forEach((el) => { el.textContent = ""; });
    const setFieldError = (fieldName, msg) => {
      const inp = form.querySelector(`[name="${fieldName}"]`);
      const err = inp?.parentElement?.querySelector(".admin-field-error");
      if (err) err.textContent = msg;
      inp?.focus();
    };

    const data = new FormData(form);
    const stock = String(data.get("stock_quantity") || "").trim();
    const nameVal = String(data.get("name") || "").trim();
    const slugVal = String(data.get("slug") || "").trim();
    const priceVal = Number(data.get("price"));
    const imageUrlVal = String(data.get("image_url") || "").trim();

    if (!nameVal) {
      setFieldError("name", "Product name is required.");
      return;
    }
    if (!slugVal || !/^[a-z0-9-]+$/i.test(slugVal)) {
      setFieldError("slug", "Slug must use only letters, numbers, and hyphens.");
      return;
    }
    if (!Number.isFinite(priceVal) || priceVal <= 0) {
      setFieldError("price", "Retail price must be greater than $0.00.");
      return;
    }
    if (imageUrlVal && !/^https:\/\//i.test(imageUrlVal)) {
      setFieldError("image_url", "Image URL must start with https://.");
      return;
    }

    const product = {
      name: nameVal,
      slug: slugVal.toLowerCase(),
      price: priceVal,
      currency: "USD",
      stock_quantity: stock ? Number(stock) : null,
      image_url: imageUrlVal || null,
      gallery_urls: splitLines(data.get("gallery_urls")),
      collection_ids: splitLines(data.get("collection_ids")),
      description: String(data.get("description")),
      detail_description: String(data.get("detail_description")),
      is_active: false
    };

    submit.disabled = true;
    feedback.textContent = "Creating product…";

    try {
      await api("/api/admin/products", {
        method: "POST",
        body: JSON.stringify(product)
      });

      form.reset();
      feedback.textContent = "Product created successfully. It is currently inactive.";
      await onSuccess();

    } catch (error) {
      feedback.textContent = error.message;
    } finally {
      submit.disabled = false;
    }
  });

  details.append(form);
  return details;
}

function renderProductsSubnav(subView, navigate) {
  const nav = make("div", "subpage-tabs");
  const tabs = [
    ["all", "All Products", "#/products"],
    ["inventory", "Inventory", "#/products/inventory"],
    ["collections", "Collections", "#/products/collections"],
    ["suppliers", "Suppliers", "#/supplier"],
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

function renderInventorySubView(host, products, api, refresh) {
  const wrap = make("section", "viz-card");
  wrap.append(
    make("h3", "viz-card-title", "Inventory & Stock Health"),
    make("p", "section-copy", "Monitor stock thresholds, out-of-stock SKUs, and update unit counts directly.")
  );

  let includeInactive = false;
  const toggleLabel = make("label", "admin-checkbox");
  const toggleBox = make("input");
  toggleBox.type = "checkbox";
  toggleLabel.append(toggleBox, make("span", "", "Include inactive / archived SKUs"));
  wrap.append(toggleLabel);

  const tableWrap = make("div", "table-wrap");
  const table = make("table", "admin-table");
  const thead = make("thead");
  const hr = make("tr");
  for (const h of ["Product", "Visibility", "Stock Level", "Status", "Quick Restock"]) {
    hr.append(make("th", "", h));
  }
  thead.append(hr);
  const tbody = make("tbody");

  const drawRows = () => {
    tbody.replaceChildren();
    const list = includeInactive ? products : products.filter((p) => p.is_active === true);
    for (const p of list) {
      const tr = make("tr");
      const qty = p.stock_quantity;
      const isNull = qty === null || qty === undefined;
      const numQty = isNull ? 0 : Number(qty);
      const statusText = isNull ? "Unverified" : numQty === 0 ? "Out of stock" : numQty <= 10 ? "Low stock" : "Healthy";
      const statusCls = isNull ? "status-badge" : numQty === 0 ? "status-badge status-cancelled" : numQty <= 10 ? "status-badge status-pending" : "status-badge status-paid";

      const nameCell = make("td");
      nameCell.append(make("strong", "", p.name), make("div", "record-meta", p.slug));

      const visCell = make("td");
      visCell.append(make("span", `status-badge ${p.is_active ? "status-paid" : ""}`, p.is_active ? "Active" : "Draft"));

      const stockCell = make("td");
      stockCell.append(make("strong", "", isNull ? "Unverified" : `${numQty} units`));

      const statusCell = make("td");
      statusCell.append(make("span", statusCls, statusText));

      const actionCell = make("td");
      const inlineForm = make("form", "inline-stock-form");
      const input = make("input", "inline-stock-input");
      input.type = "number";
      input.min = "0";
      input.step = "1";
      input.value = isNull ? "" : String(numQty);
      input.placeholder = "Qty";
      input.setAttribute("aria-label", `Stock for ${p.name}`);
      const saveBtn = make("button", "quiet-button", "Update");
      saveBtn.type = "submit";
      inlineForm.append(input, saveBtn);

      inlineForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        saveBtn.disabled = true;
        saveBtn.textContent = "Saving…";
        try {
          const val = input.value.trim();
          await api(`/api/admin/products/${encodeURIComponent(p.id)}`, {
            method: "PATCH",
            body: JSON.stringify({ stock_quantity: val === "" ? null : Number(val) }),
          });
          await refresh();
        } catch (err) {
          saveBtn.textContent = "Retry";
          saveBtn.disabled = false;
          window.alert(err.message);
        }
      });
      actionCell.append(inlineForm);

      tr.append(nameCell, visCell, stockCell, statusCell, actionCell);
      tbody.append(tr);
    }
  };

  toggleBox.addEventListener("change", () => {
    includeInactive = toggleBox.checked;
    drawRows();
  });

  drawRows();
  table.append(thead, tbody);
  tableWrap.append(table);
  wrap.append(tableWrap);
  host.append(wrap);
}

function renderCollectionsSubView(host, products, navigate, api) {
  const addCard = make("section", "admin-record");
  addCard.append(make("h3", "", "Add Custom Store Collection"));
  const colForm = make("form", "admin-toolbar");
  const slugInp = make("input"); slugInp.name = "id"; slugInp.placeholder = "Collection slug (e.g. graduation-gifts)"; slugInp.required = true;
  const nameInp = make("input"); nameInp.name = "name"; nameInp.placeholder = "Display name (e.g. Graduation Gifts)"; nameInp.required = true;
  const addBtn = make("button", "primary-button", "Add Collection"); addBtn.type = "submit";
  const colNotice = make("p", "admin-notice"); colNotice.setAttribute("role", "status");
  colForm.append(slugInp, nameInp, addBtn);
  addCard.append(colForm, colNotice);

  const customList = make("div", "admin-product-list");
  addCard.append(customList);

  const loadCustomCols = async () => {
    if (!api) return;
    try {
      const res = await api("/api/admin/collections");
      const cols = res?.collections || [];
      customList.replaceChildren();
      for (const c of cols) {
        const row = make("div", "supplier-variant");
        row.append(make("strong", "", `${c.name} (${c.id})`));
        const del = make("button", "quiet-button", "Delete");
        del.type = "button";
        del.addEventListener("click", async () => {
          await api(`/api/admin/collections/${encodeURIComponent(c.id)}`, { method: "DELETE" });
          await loadCustomCols();
        });
        row.append(del);
        customList.append(row);
      }
    } catch {}
  };

  colForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!api) return;
    addBtn.disabled = true;
    try {
      await api("/api/admin/collections", {
        method: "POST",
        body: JSON.stringify({ id: slugInp.value.trim(), name: nameInp.value.trim() }),
      });
      colForm.reset();
      colNotice.textContent = "Collection added.";
      await loadCustomCols();
    } catch (err) {
      colNotice.textContent = err.message;
    } finally {
      addBtn.disabled = false;
    }
  });
  void loadCustomCols();
  host.append(addCard);

  let includeInactive = false;
  const toggleLabel = make("label", "admin-checkbox");
  const toggleBox = make("input");
  toggleBox.type = "checkbox";
  toggleLabel.append(toggleBox, make("span", "", "Include inactive / archived SKUs"));

  const grid = make("div", "collections-grid");

  const drawCollections = () => {
    grid.replaceChildren();
    const map = new Map();
    const source = includeInactive ? products : products.filter((p) => p.is_active === true);
    for (const p of source) {
      const cols = Array.isArray(p.collection_ids) && p.collection_ids.length ? p.collection_ids : ["uncategorized"];
      for (const c of cols) {
        if (!map.has(c)) map.set(c, []);
        map.get(c).push(p);
      }
    }

    for (const [colId, items] of map.entries()) {
      const card = make("article", "viz-card collection-card");
      const activeItems = items.filter((i) => i.is_active === true);
      const displayItems = includeInactive ? items : activeItems;
      card.append(
        make("div", "collection-card-head", ""),
        make("p", "section-copy", `${activeItems.length} live on storefront${includeInactive ? ` · ${items.length} total SKUs` : ""}`)
      );
      card.firstElementChild.append(
        make("h3", "viz-card-title", colId === "uncategorized" ? "Uncategorized" : colId),
        make("span", "status-badge status-paid", `${displayItems.length} SKUs`)
      );

      const previewList = make("ul", "collection-sku-list");
      displayItems.slice(0, 4).forEach((item) => {
        previewList.append(make("li", "", `${item.name} — ${formatPrice(item.price, item.currency)}`));
      });
      if (displayItems.length > 4) {
        previewList.append(make("li", "muted", `+${displayItems.length - 4} more`));
      }
      card.append(previewList);

      const openBtn = make("button", "quiet-button", "Manage in All Products →");
      openBtn.type = "button";
      openBtn.addEventListener("click", () => {
        if (typeof navigate === "function") navigate("#/products");
      });
      card.append(openBtn);
      grid.append(card);
    }
  };

  toggleBox.addEventListener("change", () => {
    includeInactive = toggleBox.checked;
    drawCollections();
  });

  drawCollections();
  host.append(toggleLabel, grid);
}

export async function renderProductsView(host, api, options = {}) {
  const subView = options.subView || "all";
  const navigate = options.navigate || null;
  host.replaceChildren();

  const titles = {
    all: ["Storefront products", "Manage your catalogue, product information, storefront visibility and linked supplier research."],
    inventory: ["Inventory management", "Track stock thresholds, low-stock warnings, and update SKU quantities."],
    collections: ["Product collections", "Browse how your COKITOMI products are grouped across storefront collections."],
  };
  const [titleText, copyText] = titles[subView] || titles.all;

  host.append(
    renderProductsSubnav(subView, navigate),
    make("h2", "section-title", titleText),
    make("p", "section-copy", copyText)
  );

  if (subView === "all") {
    const createPanel = createProductForm(api, () => renderProductsView(host, api, options));
    host.append(createPanel);
  }

  const search = make("input", "admin-product-search");
  search.type = "search";
  search.placeholder = "Search products by name or slug…";
  search.setAttribute("aria-label", "Search products");

  if (subView === "all") {
    host.append(search);
  }

  const notice = make("p", "admin-notice", "Loading products…");
  host.append(notice);

  try {
    const result = await api("/api/admin/products");
    const products = result.products || [];

    notice.remove();

    if (!products.length) {
      host.append(make("p", "muted", "No products found. Use Add a new product to get started."));
      return;
    }

    if (subView === "inventory") {
      renderInventorySubView(host, products, api, () => renderProductsView(host, api, options));
      return;
    }

    if (subView === "collections") {
      renderCollectionsSubView(host, products, navigate, api);
      return;
    }

    const activeCount = products.filter((p) => p.is_active === true).length;
    const outOfStockCount = products.filter((p) => p.stock_quantity === 0).length;
    const lowStockCount = products.filter((p) => p.stock_quantity !== null && p.stock_quantity !== undefined && Number(p.stock_quantity) > 0 && Number(p.stock_quantity) <= 10).length;
    const unverifiedCount = products.filter((p) => p.stock_quantity === null || p.stock_quantity === undefined).length;

    const invGrid = make("div", "metric-grid");
    for (const [label, val, note, warn] of [
      ["Active Storefront", String(activeCount), `${products.length} total catalogue item(s)`, false],
      ["Low Stock (1–10)", String(lowStockCount), "Restock soon", lowStockCount > 0],
      ["Out of Stock (0)", String(outOfStockCount), "Needs supplier restock", outOfStockCount > 0],
      ["Unverified Stock", String(unverifiedCount), "Run supplier sync or edit stock", false],
    ]) {
      const card = make("article", `metric-card${warn ? " metric-unavailable" : ""}`);
      card.append(make("span", "metric-label", label), make("strong", "metric-value", val), make("span", "metric-note", note));
      invGrid.append(card);
    }
    host.append(invGrid);

    let stockFilter = "active";
    let currentPage = 1;
    const PAGE_SIZE = 12;
    const filterBar = make("div", "admin-filter-pills");
    for (const [key, label] of [
      ["all", "All products"],
      ["active", "Active only"],
      ["inactive", "Inactive"],
      ["low", "Low stock (<= 10)"],
      ["out", "Out of stock"],
    ]) {
      const btn = make("button", `quiet-button${key === stockFilter ? " is-selected-pill" : ""}`, label);
      btn.type = "button";
      btn.addEventListener("click", () => {
        stockFilter = key;
        currentPage = 1;
        filterBar.querySelectorAll("button").forEach((b) => b.classList.remove("is-selected-pill"));
        btn.classList.add("is-selected-pill");
        draw();
      });
      filterBar.append(btn);
    }
    host.append(filterBar);

    const list = make("div", "admin-product-list");
    const pager = make("div", "admin-pagination");
    host.append(list, pager);

    const draw = () => {
      list.replaceChildren();
      pager.replaceChildren();

      const query = search.value.trim().toLowerCase();

      const filtered = products.filter((product) => {
        const matchesQuery = `${product.name} ${product.slug} ${product.id}`
          .toLowerCase()
          .includes(query);
        if (!matchesQuery) return false;
        if (stockFilter === "active") return product.is_active === true;
        if (stockFilter === "inactive") return product.is_active !== true;
        if (stockFilter === "low") return product.stock_quantity !== null && product.stock_quantity !== undefined && Number(product.stock_quantity) > 0 && Number(product.stock_quantity) <= 10;
        if (stockFilter === "out") return product.stock_quantity === 0;
        return true;
      });

      if (!filtered.length) {
        list.append(make("p", "muted", "No matching products."));
        return;
      }

      const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
      if (currentPage > totalPages) currentPage = totalPages;
      const startIdx = (currentPage - 1) * PAGE_SIZE;
      const pageItems = filtered.slice(startIdx, startIdx + PAGE_SIZE);

      for (const product of pageItems) {
        list.append(renderProduct(product, api, () => renderProductsView(host, api, options)));
      }

      const info = make("span", "record-meta", `Showing ${startIdx + 1}–${startIdx + pageItems.length} of ${filtered.length} products (Page ${currentPage} of ${totalPages})`);
      const prevBtn = make("button", "quiet-button", "← Previous");
      prevBtn.type = "button";
      prevBtn.disabled = currentPage <= 1;
      prevBtn.addEventListener("click", () => {
        if (currentPage > 1) {
          currentPage -= 1;
          draw();
        }
      });
      const nextBtn = make("button", "quiet-button", "Next →");
      nextBtn.type = "button";
      nextBtn.disabled = currentPage >= totalPages;
      nextBtn.addEventListener("click", () => {
        if (currentPage < totalPages) {
          currentPage += 1;
          draw();
        }
      });
      pager.append(info, prevBtn, nextBtn);
    };

    search.addEventListener("input", () => {
      currentPage = 1;
      draw();
    });
    draw();

  } catch (error) {
    notice.textContent = error.message;
  }
}

function makeLetterTile(name) {
  const initial = String(name || "C").trim().charAt(0).toUpperCase() || "C";
  return make("div", "admin-record-letter-tile", initial);
}

function renderProduct(product, api, refresh) {
  const card = make("article", "admin-record");

  const head = make("div", "admin-record-head");

  if (product.image_url) {
    const image = make("img", "admin-record-image");
    image.src = product.image_url;
    image.alt = product.name || "Product image";
    image.referrerPolicy = "no-referrer";
    image.loading = "lazy";
    image.addEventListener("error", () => {
      image.replaceWith(makeLetterTile(product.name));
    }, { once: true });
    head.append(image);
  } else {
    head.append(makeLetterTile(product.name));
  }

  const summary = make("div", "admin-record-summary");

  summary.append(
    make("h3", "", product.name),
    make(
      "p",
      "",
      `${formatPrice(product.price, product.currency)} · Stock: ${shown(product.stock_quantity)} · ${product.is_active ? "Active" : "Inactive"}`
    ),
    make(
      "p",
      "record-meta",
      `Product ID ${product.id} · Slug ${product.slug} · Supplier ${shown(product.supplier || product.supplier_research?.supplier_data?.supplier || "AliExpress")} (${shown(product.supplier_research?.supplier_product_id || product.supplier_research?.cj_product_id || product.supplier_product_id)})`
    )
  );

  head.append(summary);
  card.append(head);

  // Supplier research information
  const research = product.supplier_research;

  if (research) {
    const metrics = make("div", "record-metrics");

    metrics.append(
      make(
        "span",
        "",
        `Supplier cost: ${research.price_verified ? formatPrice(research.supplier_price) : "Unavailable / unverified"}`
      ),
      make(
        "span",
        "",
        `US shipping: ${research.shipping_cost !== null && research.shipping_cost !== undefined ? formatPrice(research.shipping_cost) : "Unavailable / unverified"}`
      )
    );

    const marginVerified =
      research.price_verified &&
      research.shipping_cost !== null &&
      research.shipping_cost !== undefined &&
      Number.isFinite(Number(research.estimated_profit));

    metrics.append(
      make(
        "span",
        "",
        `Estimated profit: ${marginVerified ? formatPrice(research.estimated_profit) : "Unavailable / unverified"}`
      )
    );

    metrics.append(
      make(
        "span",
        "",
        `Estimated margin: ${
          marginVerified && Number.isFinite(Number(research.estimated_margin))
            ? `${(Number(research.estimated_margin) * 100).toFixed(1)}%`
            : "Unavailable / unverified"
        }`
      )
    );

    card.append(metrics);

    if (research.variants?.length) {
      const variants = make("details", "variant-details");

      variants.append(
        make("summary", "", `${research.variants.length} supplier variants`)
      );

      for (const variant of research.variants) {
        variants.append(
          make(
            "p",
            "record-meta",
            `${shown(variant.name)} · Variant ${shown(variant.id)} · ${
              variant.price === null
                ? "Price unavailable / unverified"
                : formatPrice(variant.price)
            } · Stock ${shown(variant.stock)}`
          )
        );
      }

      card.append(variants);
    }
  }

  // Edit product
  const edit = make("details", "product-edit");

  edit.append(make("summary", "", "Edit product information"));

  const form = make("form", "admin-edit-form");

  form.append(
    field("name", "Product name", product.name, "text", true),
    field("slug", "Product URL slug", product.slug, "text", true),
    field("price", "Retail price", product.price, "number", true),
    field("currency", "Currency (3-letter code)", product.currency || "USD", "text", true),
    field("stock_quantity", "Stock quantity (blank = unverified)", product.stock_quantity ?? "", "number"),
    field("image_url", "Main image URL", product.image_url || ""),
    field("gallery_urls", "Additional image URLs (one per line)", (product.gallery_urls || []).join("\n"), "textarea"),
    field("collection_ids", "Collection IDs (one per line)", (product.collection_ids || []).join("\n"), "textarea"),
    field("description", "Short description", product.description || "", "textarea"),
    field("detail_description", "Full description", product.detail_description || "", "textarea")
  );

  const activeLabel = make("label", "admin-checkbox");
  const active = make("input");

  active.type = "checkbox";
  active.checked = product.is_active === true;

  activeLabel.append(active, make("span", "", "Active in storefront"));
  form.append(activeLabel);

  const save = make("button", "primary-button", "Save product changes");
  save.type = "submit";

  const feedback = make("p", "admin-notice");
  feedback.setAttribute("role", "status");

  form.append(save, feedback);

  form.addEventListener("submit", async (event) => {
    event.preventDefault();

    const data = new FormData(form);
    const stock = String(data.get("stock_quantity") || "").trim();

    const changes = {
      name: String(data.get("name")).trim(),
      slug: String(data.get("slug")).trim(),
      price: Number(data.get("price")),
      currency: String(data.get("currency")).trim().toUpperCase(),
      stock_quantity: stock ? Number(stock) : null,
      image_url: String(data.get("image_url")).trim() || null,
      gallery_urls: splitLines(data.get("gallery_urls")),
      collection_ids: splitLines(data.get("collection_ids")),
      description: String(data.get("description")),
      detail_description: String(data.get("detail_description")),
      is_active: active.checked
    };

    save.disabled = true;
    feedback.textContent = "Saving changes…";

    try {
      await api(`/api/admin/products/${encodeURIComponent(product.id)}`, {
        method: "PATCH",
        body: JSON.stringify(changes)
      });

      await refresh();

    } catch (error) {
      feedback.textContent = error.message;
      save.disabled = false;
    }
  });

  edit.append(form);
  card.append(edit);

  // Delete product
  const actions = make("div", "admin-product-actions");

  const deleteButton = make("button", "danger-button", "Delete product");
  deleteButton.type = "button";

  deleteButton.addEventListener("click", async () => {
    const confirmed = window.confirm(
      `Are you sure you want to delete "${product.name}"?\n\nThis action cannot be undone.`
    );

    if (!confirmed) return;

    deleteButton.disabled = true;
    deleteButton.textContent = "Deleting…";

    try {
      await api(`/api/admin/products/${encodeURIComponent(product.id)}`, {
        method: "DELETE"
      });

      await refresh();

    } catch (error) {
      window.alert(error.message);
      deleteButton.disabled = false;
      deleteButton.textContent = "Delete product";
    }
  });

  actions.append(deleteButton);
  card.append(actions);

  return card;
}