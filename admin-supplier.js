const make = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = String(text ?? "");
  return node;
};
const value = (input) => input === null || input === undefined || input === "" ? "Missing / unverified" : String(input);
const money = (input) => input !== null && input !== undefined && input !== "" && Number.isFinite(Number(input)) ? new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(Number(input)) : "Missing / unverified";
const slugify = (text) => String(text).normalize("NFKD").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 125);

export async function renderSupplierView(host, api) {
  host.replaceChildren(
    make("h2", "section-title", "Supplier product research (AliExpress & CJ)"),
    make("p", "section-copy", "Research teddy bears, rose bouquets and selected romantic gifts with a 50% target post-fee profit margin. Results stay private until you approve and explicitly publish them.")
  );

  // AliExpress OAuth & Inventory panel
  const aePanel = make("section", "status-banner");
  const aeStatusText = make("p", "", "Checking AliExpress Open Service connection…");
  const aeActions = make("div", "admin-record-actions");
  const connectBtn = make("button", "primary-button", "Connect AliExpress (OAuth)");
  connectBtn.type = "button";
  const refreshAeBtn = make("button", "quiet-button", "Refresh OAuth status");
  refreshAeBtn.type = "button";
  const syncInvBtn = make("button", "quiet-button", "Sync AliExpress inventory");
  syncInvBtn.type = "button";
  aeActions.append(connectBtn, refreshAeBtn, syncInvBtn);
  aePanel.append(make("h2", "", "AliExpress Open Service"), aeStatusText, aeActions);
  host.append(aePanel);

  const loadAeStatus = async () => {
    try {
      const res = await api("/api/admin/aliexpress/status");
      const ae = res?.aliexpress || {};
      if (!ae.configured) {
        aeStatusText.textContent = "Not configured on server yet (set ALIEXPRESS_APP_KEY, ALIEXPRESS_APP_SECRET, and ALIEXPRESS_REDIRECT_URI).";
        connectBtn.disabled = true;
        syncInvBtn.disabled = true;
        return;
      }
      connectBtn.disabled = false;
      syncInvBtn.disabled = !ae.connected;
      aeStatusText.textContent = ae.connected
        ? `Connected (${ae.persistence || "active"})${ae.sellerId ? ` · Seller/Account ${ae.sellerId}` : ""}${ae.accessExpiresAt ? ` · Token valid until ${new Date(ae.accessExpiresAt).toLocaleString()}` : ""}.`
        : "Configured, awaiting OAuth authorization. Click Connect AliExpress (OAuth) to authorize.";
    } catch (error) {
      aeStatusText.textContent = `Status check unavailable: ${error.message}`;
    }
  };
  connectBtn.addEventListener("click", async () => {
    connectBtn.disabled = true;
    try {
      const res = await api("/api/admin/aliexpress/oauth/start", { method: "POST" });
      if (res?.authorizationUrl) {
        window.open(res.authorizationUrl, "_blank", "noopener,noreferrer");
        aeStatusText.textContent = "Opened AliExpress authorization in a new tab. After approving, click Refresh OAuth status.";
      }
    } catch (error) {
      aeStatusText.textContent = error.message;
    } finally {
      connectBtn.disabled = false;
    }
  });
  refreshAeBtn.addEventListener("click", () => { void loadAeStatus(); });

  const toolbar = make("div", "supplier-toolbar");
  const providerSelect = document.createElement("select");
  providerSelect.setAttribute("aria-label", "Supplier source for research");
  for (const [key, label] of [["aliexpress", "AliExpress Open Service"], ["cj", "CJ Dropshipping (Legacy)"]]) {
    const opt = document.createElement("option");
    opt.value = key;
    opt.textContent = label;
    providerSelect.append(opt);
  }
  const category = document.createElement("select"); category.setAttribute("aria-label", "Product research category");
  for (const [key, label] of [["teddy_bears", "Teddy Bears"], ["rose_bouquets", "Roses & Flower Bouquets"], ["romantic_gifts", "Romantic Gifts & Gift Bundles"]]) {
    const option = document.createElement("option"); option.value = key; option.textContent = label; category.append(option);
  }
  const occasionSelect = document.createElement("select");
  occasionSelect.setAttribute("aria-label", "Seasonal gift occasion");
  for (const [key, label] of [
    ["year_round", "All Occasions (Year-Round)"],
    ["christmas_2026", "Christmas & Holiday Gifts"],
    ["new_year_2027", "New Year Celebration Gifts"],
    ["valentines_2027", "Valentine's Day Gifts"],
  ]) {
    const option = document.createElement("option"); option.value = key; option.textContent = label; occasionSelect.append(option);
  }
  const search = make("button", "primary-button", "Research Teddy Bears"); search.type = "button";
  const status = document.createElement("select"); status.setAttribute("aria-label", "Recommendation status");
  for (const [item, label] of [["pending","Pending recommendations"],["approved","Approved recommendations"],["rejected","Rejected recommendations"],["trash","Trash / Restore"]]) { const option = document.createElement("option"); option.value = item; option.textContent = label; status.append(option); }
  const supplierFilter = document.createElement("select");
  supplierFilter.setAttribute("aria-label", "Filter recommendations by supplier");
  for (const [item, label] of [["all", "All suppliers"], ["AliExpress", "AliExpress only"], ["CJdropshipping", "CJ Dropshipping only"]]) {
    const option = document.createElement("option"); option.value = item; option.textContent = label; supplierFilter.append(option);
  }
  const recommendationCategory = document.createElement("select");
  recommendationCategory.setAttribute("aria-label", "Filter recommendations by product category");
  for (const [item, label] of [["all","All product categories"],["teddy_bears","Teddy Bears"],["rose_bouquets","Roses & Flower Bouquets"],["romantic_gifts","Romantic Gifts & Gift Bundles"]]) {
    const option = document.createElement("option"); option.value = item; option.textContent = label; recommendationCategory.append(option);
  }
  toolbar.append(providerSelect, category, occasionSelect, search, status, supplierFilter, recommendationCategory); host.append(toolbar);
  category.addEventListener("change", () => { search.textContent = `Research ${category.options[category.selectedIndex].text}`; });
  const notice = make("p", "admin-notice"); notice.setAttribute("role", "status"); host.append(notice);
  syncInvBtn.addEventListener("click", async () => {
    syncInvBtn.disabled = true;
    notice.textContent = "Syncing live SKU stock for linked AliExpress catalogue products…";
    try {
      const res = await api("/api/admin/aliexpress/inventory/sync", { method: "POST" });
      notice.textContent = `Inventory sync checked ${res?.checked ?? 0} AliExpress catalogue product(s).`;
    } catch (error) {
      notice.textContent = error.message;
    } finally {
      syncInvBtn.disabled = false;
    }
  });
  const outcomeDetails = make("details", "variant-details"); outcomeDetails.hidden = true;
  outcomeDetails.append(make("summary", "", "Candidate evaluation details"));
  const outcomeList = make("ul", "record-meta"); outcomeDetails.append(outcomeList); host.append(outcomeDetails);
  const cleanup = make("div", "supplier-cleanup");
  const clearPending = make("button", "quiet-button danger-button", "Move all pending to Trash");
  clearPending.type = "button"; clearPending.hidden = true;
  clearPending.addEventListener("click", async () => {
    const confirmed = window.confirm("Move every pending, unpublished supplier recommendation to Trash? Approved and published products will not be touched.");
    if (!confirmed) return;
    clearPending.disabled = true;
    try {
      const result = await api("/api/admin/recommendations?status=pending", { method: "DELETE" });
      notice.textContent = `Moved ${result.count} pending recommendation record(s) to Trash.`;
      await refresh();
    } catch (error) { notice.textContent = error.message; }
    finally { clearPending.disabled = false; }
  });
  const clearRejected = make("button", "quiet-button danger-button", "Move all rejected, unpublished records to Trash");
  clearRejected.type = "button"; clearRejected.hidden = true;
  clearRejected.addEventListener("click", async () => {
    const confirmed = window.confirm("Move every rejected, unpublished supplier recommendation to Trash? You can restore them later. Published products will not be touched.");
    if (!confirmed) return;
    clearRejected.disabled = true;
    try {
      const result = await api("/api/admin/recommendations?status=rejected", { method: "DELETE" });
      notice.textContent = `Moved ${result.count} rejected, unpublished recommendation record(s) to Trash.`;
      await refresh();
    } catch (error) { notice.textContent = error.message; }
    finally { clearRejected.disabled = false; }
  });
  const emptyTrash = make("button", "quiet-button danger-button", "Permanently delete everything in Trash");
  emptyTrash.type = "button"; emptyTrash.hidden = true;
  emptyTrash.addEventListener("click", async () => {
    if (!window.confirm("PERMANENTLY DELETE every recommendation in Trash? This cannot be undone. Published products are protected.")) return;
    emptyTrash.disabled = true;
    try {
      const result = await api("/api/admin/recommendations?status=trash&permanent=true", { method: "DELETE" });
      notice.textContent = `Permanently deleted ${result.count} trashed recommendation record(s).`;
      await refresh();
    } catch (error) { notice.textContent = error.message; }
    finally { emptyTrash.disabled = false; }
  });
  cleanup.append(clearPending, clearRejected, emptyTrash); host.append(cleanup);
  const list = make("div", "admin-product-list"); host.append(list);
  const refresh = async () => {
    list.replaceChildren(make("p", "muted", "Loading recommendations…"));
    try {
      const result = await api(`/api/admin/recommendations?status=${encodeURIComponent(status.value)}&limit=100`);
      list.replaceChildren();
      const allRecommendations = result.recommendations || [];
      const bySupplier = supplierFilter.value === "all"
        ? allRecommendations
        : allRecommendations.filter((item) => (item.supplier_data?.supplier || "CJdropshipping") === supplierFilter.value);
      const filteredRecommendations = recommendationCategory.value === "all"
        ? bySupplier
        : bySupplier.filter((item) => item.research_signals?.product_category === recommendationCategory.value);
      clearPending.hidden = status.value !== "pending" || !allRecommendations.length;
      clearRejected.hidden = status.value !== "rejected" || !allRecommendations.length;
      emptyTrash.hidden = status.value !== "trash" || !allRecommendations.length;
      if (!filteredRecommendations.length) {
        const categoryLabel = recommendationCategory.options[recommendationCategory.selectedIndex].text;
        const emptyMessage = recommendationCategory.value === "all"
          ? (status.value === "trash" ? "Trash is empty. Archived records will appear here and can be restored." : `No ${status.value} recommendations.`)
          : `No ${status.value} recommendations in ${categoryLabel}.`;
        list.append(make("p", "muted", emptyMessage));
      }
      for (const recommendation of filteredRecommendations) list.append(renderRecommendation(recommendation, api, refresh));
    } catch (error) { list.replaceChildren(make("p", "admin-notice", error.message)); }
  };
  status.addEventListener("change", refresh);
  supplierFilter.addEventListener("change", refresh);
  recommendationCategory.addEventListener("change", refresh);
  search.addEventListener("click", async () => {
    const isAe = providerSelect.value === "aliexpress";
    const providerLabel = isAe ? "AliExpress" : "CJ";
    search.disabled = true; outcomeDetails.hidden = true; outcomeList.replaceChildren();
    notice.textContent = `Searching ${providerLabel} and gathering available product, variant, stock, review and US shipping data…`;
    try {
      const endpoint = isAe ? "/api/admin/aliexpress/research" : "/api/admin/cj/research";
      const result = await api(endpoint, {
        method: "POST",
        body: JSON.stringify({
          category: category.value,
          season: occasionSelect.value,
          productFlags: [0, 1],
        }),
      });
      status.value = "pending"; const d = result.diagnostics || {};
      const failureSummary = Array.isArray(d.failures) && d.failures.length
        ? " Diagnostics: " + d.failures.map((item) => `${item.phase}: ${item.classification}${item.providerCode ? ` (code ${item.providerCode})` : ""}${item.rateLimitReason ? ` [${item.rateLimitReason}]` : ""}${item.endpoint ? ` at ${item.endpoint}` : ""}${item.productId ? ` for product ${item.productId}` : ""}${item.requestId ? ` [CJ request ${item.requestId}]` : ""}${item.stage ? ` [stage ${item.stage}]` : ""}${item.errorType ? ` [${item.errorType}]` : ""}${item.referenceHint ? ` [${item.referenceHint}]` : ""}`).join("; ")
        : "";
      const reconciliation = d.reconciliation?.reconciled === false ? " Candidate accounting requires review." : "";
      const created = Number.isSafeInteger(d.recommendationsCreated) ? d.recommendationsCreated : (result.saved ?? 0);
      const refreshed = Number.isSafeInteger(d.recommendationsRefreshed) ? d.recommendationsRefreshed : 0;
      const refreshedByStatus = d.recommendationsRefreshedByStatus && typeof d.recommendationsRefreshedByStatus === "object"
        ? d.recommendationsRefreshedByStatus
        : {};
      const refreshedStatuses = Object.entries(refreshedByStatus)
        .filter(([, count]) => Number(count) > 0)
        .map(([name, count]) => `${count} ${name}`)
        .join(", ");
      const recordSummary = `${created ? `${created} new recommendation record${created === 1 ? "" : "s"} created` : "No new recommendation records created"}.${refreshed ? ` ${refreshed} existing recommendation record${refreshed === 1 ? "" : "s"} refreshed${refreshedStatuses ? ` (${refreshedStatuses})` : ""}; its existing review status was preserved.` : ""}`;
      const preferredStatus = created || refreshedByStatus.pending ? "pending"
        : refreshedByStatus.approved ? "approved"
          : refreshedByStatus.rejected ? "rejected"
            : refreshedByStatus.trash ? "trash"
              : status.value;
      status.value = preferredStatus;
      const circuitNote = d.circuitBreaker?.state === "open"
        ? ` Circuit breaker OPEN (retry in ${Math.max(1, Math.ceil((d.circuitBreaker.retryAfterMs || 0) / 1000))}s${d.circuitBreaker.openReason ? `: ${d.circuitBreaker.openReason}` : ""}).`
        : d.circuitBreaker?.state === "half_open"
          ? " Circuit breaker HALF-OPEN (recovery check)."
          : "";
      const rateLimitWarning = d.rateLimitStoppedSearch || (d.rateLimitedRequests ?? 0) > 0
        ? `${providerLabel} rate limit interrupted research for ${category.options[category.selectedIndex].text}.`
        : `Research complete (${providerLabel}) for ${category.options[category.selectedIndex].text}.`;
      const liveAttempted = d.searchesLiveAttempted ?? Math.max(0, (d.searchesAttempted ?? 0) - (d.searchesFromCache ?? 0));
      const liveSucceeded = d.searchesLiveSucceeded ?? Math.max(0, (d.searchesSucceeded ?? 0) - (d.searchesFromCache ?? 0));
      const pendingCapNote = d.pendingArchived > 0
        ? ` Pending queue automatically kept the top ${d.pendingCap ?? 12} fast-selling items (${d.pendingArchived} older/lower-ranked moved to Trash).`
        : "";
      notice.textContent = `${rateLimitWarning} ${recordSummary}${pendingCapNote} Live ${providerLabel} searches: ${liveSucceeded}/${liveAttempted} successful (cached: ${d.searchesFromCache ?? 0}, rate-limited: ${d.searchesRateLimited ?? 0}, skipped: ${d.searchesSkipped ?? 0}); products: ${d.productsReturned ?? 0}; unique: ${d.uniqueProducts ?? 0}; evaluated: ${d.productsEvaluated ?? 0} (${d.productsPassed ?? 0} passed, ${d.productsRejected ?? 0} rejected); skipped: ${d.productsSkipped ?? 0}; duplicates: ${d.duplicateRequests ?? d.duplicateSearchResults ?? 0}; API failures: ${d.apiFailures ?? d.evaluationFailures ?? 0}; rate-limited requests: ${d.rateLimitedRequests ?? 0}; rate-limit deferrals: ${d.rateLimitDeferrals ?? 0}; retries: ${d.retriedRequests ?? 0}; recoveries: ${d.recoveredRequests ?? 0}.${circuitNote}${reconciliation}${failureSummary}`;
      const outcomes = Array.isArray(d.candidateOutcomes) ? d.candidateOutcomes : [];
      for (const item of outcomes) {
        const label = `${String(item.outcome || "unknown").replaceAll("_", " ")}: ${item.title || item.productId || "CJ product"} — ${item.reason || "No reason returned"}`;
        outcomeList.append(make("li", "", label));
      }
      outcomeDetails.hidden = !outcomes.length;
      await refresh();
    } catch (error) { notice.textContent = error.message; }
    finally { search.disabled = false; }
  });
  await Promise.all([loadAeStatus(), refresh()]);
}

function renderRecommendation(rec, api, refresh) {
  const card = make("article", "admin-record");
  const head = make("div", "admin-record-head");
  if (rec.image_url) { const image = make("img", "admin-record-image"); image.src = rec.image_url; image.alt = ""; image.loading = "lazy"; head.append(image); }
  const summary = make("div", "admin-record-summary");
  const supplierName = rec.supplier_data?.supplier || (String(rec.cj_product_id || "").startsWith("ae:") ? "AliExpress" : "CJdropshipping");
  const displaySupplierId = rec.supplier_data?.supplier_product_id || String(rec.cj_product_id || "").replace(/^ae:/, "");
  summary.append(make("h3", "", rec.title), make("p", "", `${supplierName} · Product ID ${value(displaySupplierId)} · Status: ${rec.status} · Commercial score ${value(rec.commercial_score)}/100`));
  head.append(summary); card.append(head);
  const stats = make("div", "record-metrics");
  const ordersCount = Number(rec.research_signals?.orders_count);
  const metricLines = [
    `Supplier price: ${rec.supplier_data?.price_verified ? money(rec.supplier_price) : "Missing / unverified"}`,
    `Shipping to US (researched variant): ${rec.shipping_cost == null ? "Missing / unverified" : money(rec.shipping_cost)}`,
    `Delivery estimate (researched variant): ${rec.delivery_days == null ? "Missing / unverified" : `${rec.delivery_days} days (estimate)`}`,
    `Inventory: ${value(rec.inventory)}${rec.supplier_data?.inventory_verified ? " (verified)" : " (unverified)"}`,
    `US inventory: ${value(rec.us_inventory)}`,
    `Reviews: ${rec.review_count ? `${rec.review_rating ?? "Rating unavailable"} / 5 · ${rec.review_count}` : "Unavailable"}`,
    ...(Number.isFinite(ordersCount) && ordersCount > 0 ? [`Orders: ${ordersCount.toLocaleString()}`] : []),
    `Estimated landed cost: ${rec.supplier_data?.price_verified && rec.shipping_cost != null ? money(rec.estimated_landed_cost) : "Missing / unverified"} · Estimated margin: ${rec.supplier_data?.price_verified && rec.shipping_cost != null && Number.isFinite(Number(rec.estimated_margin)) ? `${(Number(rec.estimated_margin) * 100).toFixed(1)}%` : "Unavailable"}`,
    `Suggested retail (50% margin): ${rec.supplier_data?.price_verified && rec.shipping_cost != null && Number(rec.suggested_retail_price) > 0 ? money(rec.suggested_retail_price) : "Missing / unverified"} · Estimated profit (after 3% fee): ${rec.supplier_data?.price_verified && rec.shipping_cost != null && Number(rec.estimated_profit) > 0 ? money(rec.estimated_profit) : "Missing / unverified"}`,
  ];
  for (const detail of metricLines) stats.append(make("span", "", detail));
  card.append(stats);
  const variants = Array.isArray(rec.variant_data?.variants) ? rec.variant_data.variants : [];
  const details = make("details", "variant-details"); details.append(make("summary", "", `${variants.length} variant${variants.length === 1 ? "" : "s"} · all returned variants`));
  if (!variants.length) details.append(make("p", "record-meta", "CJ did not return variant details for this recommendation."));
  for (const variant of variants) {
    const row = make("div", "supplier-variant");
    if (variant.image_url) { const image = make("img", "variant-image"); image.src = variant.image_url; image.alt = ""; image.loading = "lazy"; row.append(image); }
    const description = make("div", "");
    description.append(make("strong", "", value(variant.name)), make("p", "record-meta", `Variant ID ${value(variant.id)} · ${variant.price === null ? "Price unavailable / unverified" : money(variant.price)} · stock ${value(variant.stock)}${variant.stock_verified ? " (verified)" : " (unverified)"} · US stock ${value(variant.us_stock)}${variant.us_stock_verified ? " (verified)" : " (unverified)"}`));
    if (variant.warehouses?.length) description.append(make("p", "record-meta", `Warehouse data: ${variant.warehouses.map((warehouse) => `${value(warehouse.country)} ${value(warehouse.warehouse)}: ${value(warehouse.quantity)}`).join(" · ")}`));
    row.append(description); details.append(row);
  }
  card.append(details);
  if (rec.research_signals?.product_category || rec.research_signals?.seasonal_collection) {
    const categoryLabels = { teddy_bears: "Teddy Bears", rose_bouquets: "Roses & Flower Bouquets", romantic_gifts: "Romantic Gifts & Gift Bundles" };
    const seasonLabels = { year_round: "Year-round", christmas_2026: "Christmas 2026", new_year_2027: "New Year 2027", valentines_2027: "Valentine's Day 2027" };
    card.append(make("p", "record-meta", `Category: ${categoryLabels[rec.research_signals.product_category] || rec.research_signals.product_category || "Unknown"} · Collection: ${seasonLabels[rec.research_signals.seasonal_collection] || rec.research_signals.seasonal_collection || "Unknown"}`));
  }
  if (rec.description) {
    const cleanDescription = String(rec.description).replace(/<br[^>]*>/gi, " ").replace(/<[^>]*>/g, " ").replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/\s+/g, " ").trim();
    if (cleanDescription) card.append(make("p", "record-meta", cleanDescription.slice(0, 600)));
  }
  const actions = make("div", "admin-record-actions");
  if (rec.deleted_at) {
    actions.append(action("Restore", "quiet-button", async () => {
      await api(`/api/admin/recommendations/${encodeURIComponent(rec.id)}/restore`, { method: "POST" });
      await refresh();
    }));
    actions.append(action("Permanently Delete", "quiet-button danger-button", async () => {
      if (!window.confirm(`Permanently delete "${rec.title}"? This cannot be undone.`)) return;
      await api(`/api/admin/recommendations/${encodeURIComponent(rec.id)}?permanent=true`, { method: "DELETE" });
      await refresh();
    }));
  } else {
    if (rec.status === "rejected" && !rec.published_product_id) {
      actions.append(action("Move to Pending", "quiet-button", async () => {
        if (!window.confirm(`Move "${rec.title}" back to Pending for a fresh review? It will not be published automatically.`)) return;
        await api(`/api/admin/recommendations/${encodeURIComponent(rec.id)}/requeue`, { method: "POST" });
        await refresh();
      }));
    }
    if (rec.status === "pending") {
      actions.append(action("Approve", "quiet-button", async () => { await changeStatus(api, rec.id, "approved"); await refresh(); }));
      actions.append(action("Reject", "quiet-button danger-button", async () => { await changeStatus(api, rec.id, "rejected"); await refresh(); }));
    }
    if (rec.status === "approved" && !rec.published_product_id) actions.append(makePublishForm(rec, api, refresh));
    if (!rec.published_product_id && supplierName === "AliExpress") {
      actions.append(action("Refresh live US price", "quiet-button", async () => {
        await api(`/api/admin/recommendations/${encodeURIComponent(rec.id)}/refresh-pricing`, { method: "POST" });
        await refresh();
      }));
    }
    if (!rec.published_product_id) actions.append(action("Move to Trash", "quiet-button danger-button", async () => {
      if (!window.confirm(`Move "${rec.title}" to Trash? You can restore it later.`)) return;
      await api(`/api/admin/recommendations/${encodeURIComponent(rec.id)}`, { method: "DELETE" });
      await refresh();
    }));
    else actions.append(make("p", "admin-notice", `Published as storefront product ${rec.published_product_id}${rec.published_at ? ` on ${new Date(rec.published_at).toLocaleDateString()}` : ""}. Published records are protected from deletion.`));
  }
  card.append(actions);
  return card;
}

function action(label, className, callback) {
  const button = make("button", className, label); button.type = "button";
  button.addEventListener("click", async () => { button.disabled = true; try { await callback(); } catch (error) { button.disabled = false; window.alert(error.message); } });
  return button;
}

async function changeStatus(api, id, status) {
  await api(`/api/admin/recommendations/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ status }) });
}

function suggestedStorefrontCollections(rec) {
  const title = String(rec.title || "").toLowerCase();
  const category = rec.research_signals?.product_category;
  const season = rec.research_signals?.seasonal_collection;
  const suggestions = [];
  if (/\b(rose|roses)\b/.test(title) && /\b(bouquet|bouquets|preserved|eternal|flower|flowers)\b/.test(title) && !/\b(teddy|bear)\b/.test(title)) {
    suggestions.push("rose-bouquets");
  }
  if (/\b(teddy|bear)\b/.test(title) && /\b(rose|roses)\b/.test(title)) suggestions.push("rose-teddy-bears");
  if (/\b(giant|jumbo|extra large|oversized)\b/.test(title)) suggestions.push("giant-teddy-bears");
  if (/\b(luxury|premium|deluxe)\b/.test(title)) suggestions.push("luxury-teddy-bears");
  if (/\b(birthday)\b/.test(title)) suggestions.push("birthday-gifts");
  if (/\b(anniversary|couple|romantic)\b/.test(title)) suggestions.push("anniversary-gifts");
  if (/\b(christmas|santa|xmas|holiday)\b/.test(title) || season === "christmas_2026") suggestions.push("christmas-gifts");
  if (/\b(valentine|valentines|heart)\b/.test(title) || season === "valentines_2027") suggestions.push("valentines-gifts");
  if (/\b(personali[sz]ed|customi[sz]ed|custom name)\b/.test(title)) suggestions.push("personalized-gifts");
  if (category === "rose_bouquets" && !suggestions.length) suggestions.push("rose-bouquets");
  return [...new Set(suggestions)];
}

function makePublishForm(rec, api, refresh) {
  const details = make("details", "publish-details");
  details.append(make("summary", "primary-button", "Choose collection & publish (auto 50% profit)"));
  const form = make("form", "admin-edit-form");

  const collectionGroup = make("fieldset", "publish-collection-fieldset");
  collectionGroup.append(make("legend", "", "1. Choose where this product is heading (COKITOMI collection(s))"));
  const collectionHelp = make("p", "admin-notice", "A product can appear in multiple collections. Suggested matches are preselected for review. Best Sellers is never selected automatically; use it only when popularity or sales evidence supports the label.");
  collectionGroup.append(collectionHelp);
  const suggested = new Set(suggestedStorefrontCollections(rec));
  const storefrontCollections = [
    ["best-sellers", "Best Sellers"],
    ["rose-teddy-bears", "Rose Teddy Bears"],
    ["rose-bouquets", "Rose Bouquets"],
    ["giant-teddy-bears", "Giant Teddy Bears"],
    ["birthday-gifts", "Birthday Gifts"],
    ["anniversary-gifts", "Anniversary Gifts"],
    ["christmas-gifts", "Christmas & Holiday Gifts"],
    ["valentines-gifts", "Valentine's Day Gifts"],
    ["luxury-teddy-bears", "Luxury Teddy Bears"],
    ["personalized-gifts", "Personalized Gifts"],
  ];
  for (const [id, label] of storefrontCollections) {
    const option = make("label", "publish-collection-option");
    const checkbox = make("input");
    checkbox.type = "checkbox"; checkbox.name = "collection_ids"; checkbox.value = id; checkbox.checked = suggested.has(id);
    option.append(checkbox, make("span", "", label));
    collectionGroup.append(option);
  }
  form.append(collectionGroup);

  const hasVerifiedAutoPrice = Boolean(
    rec.supplier_data?.price_verified
    && rec.shipping_cost != null
    && Number(rec.suggested_retail_price) > 0,
  );
  const pricingSummary = make(
    "p",
    "admin-notice",
    hasVerifiedAutoPrice
      ? `Automatic 50% profit retail price: ${money(rec.suggested_retail_price)} (Landed cost ${money(rec.estimated_landed_cost)} · Est. profit ${money(rec.estimated_profit)} after 3% payment fee). Leave custom price blank to apply automatically.`
      : "Automatic 50% profit retail price will be calculated live from AliExpress US shipping when you click Publish (no manual calculation needed).",
  );
  form.append(pricingSummary);

  const slug = `${slugify(rec.title)}-${slugify(rec.cj_product_id).slice(-18)}`.replace(/-+/g, "-").slice(0, 180);
  const slugWrap = make("label", "admin-field");
  slugWrap.append(make("span", "", "Storefront URL slug"));
  const slugInput = make("input"); slugInput.type = "text"; slugInput.name = "slug"; slugInput.value = slug;
  slugWrap.append(slugInput); form.append(slugWrap);

  const priceWrap = make("label", "admin-field");
  priceWrap.append(make("span", "", "Optional custom retail price override (USD — leave blank for automatic 50% profit)"));
  const priceInput = make("input");
  priceInput.type = "number";
  priceInput.name = "price";
  priceInput.min = "0.01";
  priceInput.step = "0.01";
  priceInput.value = "";
  priceInput.placeholder = hasVerifiedAutoPrice
    ? `Auto 50% profit: ${Number(rec.suggested_retail_price).toFixed(2)}`
    : "Automatic 50% profit from live US shipping";
  priceWrap.append(priceInput); form.append(priceWrap);

  const feedback = make("p", "admin-notice"); feedback.setAttribute("role", "status");
  const publish = make("button", "primary-button", "Publish with automatic 50% profit"); publish.type = "submit";
  form.append(publish, feedback);
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const data = new FormData(form);
    const collectionIds = data.getAll("collection_ids").map((value) => String(value));
    if (!collectionIds.length) {
      feedback.textContent = "Choose at least one storefront collection before publishing.";
      return;
    }
    const rawPrice = String(data.get("price") ?? "").trim();
    const payload = {
      slug: String(data.get("slug")).trim(),
      collection_ids: collectionIds,
    };
    if (rawPrice !== "") {
      payload.price = Number(rawPrice);
    }
    publish.disabled = true; feedback.textContent = "Computing 50% profit price & publishing to storefront…";
    try {
      const result = await api(`/api/admin/recommendations/${encodeURIComponent(rec.id)}/publish`, {
        method: "POST",
        body: JSON.stringify(payload),
      });
      const applied = result?.applied_price ?? result?.product?.price;
      feedback.textContent = `Published${applied != null ? ` at ${money(applied)}` : ""} to the selected COKITOMI storefront collection(s).`;
      await refresh();
    } catch (error) {
      feedback.textContent = error.message;
      publish.disabled = false;
    }
  });
  details.append(form);
  return details;
}
