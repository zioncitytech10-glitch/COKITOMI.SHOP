
const ORDER_STATUSES = new Set([
  "pending",
  "payment_processing",
  "paid",
  "submitted_to_supplier",
  "processing",
  "shipped",
  "delivered",
  "cancelled",
  "refunded",
  "fulfillment_error",
]);

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function validatePage({ limit, offset }) {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
    throw new TypeError("limit must be an integer between 1 and 100");
  }
  if (!Number.isSafeInteger(offset) || offset < 0) {
    throw new TypeError("offset must be a non-negative integer");
  }
}

function validateUuid(id, label) {
  if (typeof id !== "string" || !UUID_PATTERN.test(id)) {
    throw new TypeError(`Invalid ${label} ID`);
  }
}

function cleanSearch(value) {
  if (value == null || value === "") return "";
  if (typeof value !== "string") throw new TypeError("search must be a string");
  return value
    .normalize("NFKC")
    .replace(/[^\p{L}\p{N}@+\- ]/gu, " ")
    .trim()
    .replace(/\s+/g, " ")
    .slice(0, 80);
}

export class SupabaseService {
  constructor({ url, publishableKey, serviceRoleKey, fetchImpl = fetch }) {
    this.url = url;
    this.publishableKey = publishableKey;
    this.serviceRoleKey = serviceRoleKey;
    this.fetchImpl = fetchImpl;
  }

  async verifyAdmin(authorization, allowedIds) {
    if (!authorization?.startsWith("Bearer ")) return null;

    const jwt = authorization.slice(7);

    const response = await this.fetchImpl(`${this.url}/auth/v1/user`, {
      headers: {
        apikey: this.publishableKey,
        Authorization: `Bearer ${jwt}`,
      },
      signal: AbortSignal.timeout(10000),
    }).catch(() => null);

    if (!response?.ok) return null;

    const user = await response.json().catch(() => null);

    return user?.id && allowedIds.has(user.id)
      ? { id: user.id }
      : null;
  }

  async verifyUser(authorization) {
    if (!authorization?.startsWith("Bearer ")) return null;
    const jwt = authorization.slice(7);
    const response = await this.fetchImpl(`${this.url}/auth/v1/user`, {
      headers: {
        apikey: this.publishableKey,
        Authorization: `Bearer ${jwt}`,
      },
      signal: AbortSignal.timeout(10000),
    }).catch(() => null);
    if (!response?.ok) return null;
    const user = await response.json().catch(() => null);
    return user?.id ? { id: user.id, email: user.email || null } : null;
  }

  async updateAuthUserPassword(userId, newPassword) {
    const isModernApiKey =
      this.serviceRoleKey.startsWith("sb_secret_") ||
      this.serviceRoleKey.startsWith("sb_publishable_");
    const response = await this.fetchImpl(`${this.url}/auth/v1/admin/users/${encodeURIComponent(userId)}`, {
      method: "PUT",
      headers: {
        apikey: this.serviceRoleKey,
        ...(!isModernApiKey ? { Authorization: `Bearer ${this.serviceRoleKey}` } : {}),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ password: String(newPassword) }),
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw Object.assign(new Error(err?.msg || err?.message || "Failed to update password"), { status: response.status });
    }
    return response.json().catch(() => ({ ok: true }));
  }

  async #db(path, { method = "GET", body, query = "", exactCount = false, range = "0-0" } = {}) {
    const isModernApiKey =
      this.serviceRoleKey.startsWith("sb_secret_") ||
      this.serviceRoleKey.startsWith("sb_publishable_");

    let response;

    try {
      response = await this.fetchImpl(
        `${this.url}/rest/v1/${path}${query}`,
        {
          method,
          headers: {
            apikey: this.serviceRoleKey,
            ...(!isModernApiKey
              ? { Authorization: `Bearer ${this.serviceRoleKey}` }
              : {}),
            "Content-Type": "application/json",
            Prefer: exactCount
              ? "count=exact"
              : method === "POST" && (path.startsWith("product_recommendations") || path.startsWith("supplier_connections"))
                ? "resolution=merge-duplicates,return=representation"
                : "return=representation",
            ...(exactCount ? { Range: range } : {}),
          },
          ...(body ? { body: JSON.stringify(body) } : {}),
          signal: AbortSignal.timeout(20000),
        }
      );
    } catch (cause) {
      const timeoutFailure =
        cause?.name === "TimeoutError" ||
        cause?.name === "AbortError";

      const error = new Error(
        timeoutFailure
          ? "Supabase request timed out"
          : "Supabase network request failed"
      );

      error.timeoutFailure = timeoutFailure;
      error.networkFailure = !timeoutFailure;

      throw error;
    }

    if (!response.ok) {
      let providerCode = null;

      try {
        const payload = await response.clone().json();

        if (
          typeof payload?.code === "string" &&
          /^[A-Z0-9_-]{1,32}$/.test(payload.code)
        ) {
          providerCode = payload.code;
        }
      } catch {
        // Provider response text is intentionally not retained or logged.
      }

      const error = new Error("Supabase database request failed");
      error.httpStatus = response.status;
      error.providerCode = providerCode;

      throw error;
    }

    if (response.status === 204) {
      return exactCount ? { data: [], count: 0 } : [];
    }

    try {
      const data = await response.json();

      if (!exactCount) return data;

      const contentRange = response.headers.get("content-range") || "";
      const total = contentRange.match(/\/(\d+|\*)$/)?.[1];

      return {
        data,
        count: total && total !== "*" ? Number(total) : null,
      };
    } catch {
      const error = new Error("Supabase returned an invalid response");
      error.httpStatus = response.status;
      error.protocolFailure = true;

      throw error;
    }
  }

  async rest(path, options = {}) {
    return this.#db(path, options);
  }

  async saveRecommendations(rows) {
    if (!Array.isArray(rows)) throw new TypeError("recommendation rows must be an array");
    if (!rows.length) {
      return { total: 0, created: 0, refreshed: 0, refreshedByStatus: {} };
    }

    // Read the prior review state before merging. The upsert intentionally omits
    // status so that CJ research never re-opens an approved/rejected/trashed record.
    const productIds = [...new Set(rows.map((row) => String(row?.cj_product_id || "").trim()).filter(Boolean))];
    if (productIds.length !== rows.length) throw new TypeError("every recommendation requires a CJ product ID");
    const quotedIds = productIds.map((id) => `"${id.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`);
    const previous = await this.#db(
      `product_recommendations?select=cj_product_id,status,deleted_at&cj_product_id=in.(${encodeURIComponent(quotedIds.join(","))})`
    );
    const priorByProductId = new Map(previous.map((row) => [row.cj_product_id, row]));
    const refreshedByStatus = {};
    let refreshed = 0;

    for (const productId of productIds) {
      const prior = priorByProductId.get(productId);
      if (!prior) continue;
      refreshed++;
      const status = prior.deleted_at ? "trash" : String(prior.status || "unknown");
      refreshedByStatus[status] = (refreshedByStatus[status] || 0) + 1;
    }

    // Merge by CJ product ID; preserve prior review status and admin decision.
    // Coerce explicit null estimate columns to 0 for compatibility with live NOT NULL
    // columns while keeping supplier_price/shipping_cost null and *_verified flags false.
    const NON_NULL_ESTIMATE_COLS = [
      "suggested_retail_price",
      "estimated_landed_cost",
      "estimated_profit",
      "estimated_margin",
    ];
    const sanitizedRows = rows.map(({ status, ...row }) => {
      const copy = { ...row };
      const cjKey = String(copy.cj_product_id || "").trim();
      if (cjKey.startsWith("ae:") || copy.supplier_data?.supplier === "AliExpress") {
        copy.supplier = "AliExpress";
        copy.supplier_product_id = copy.supplier_product_id
          || copy.supplier_data?.supplier_product_id
          || cjKey.replace(/^ae:/, "");
        if (copy.supplier_variant_id === undefined) {
          copy.supplier_variant_id = copy.cj_variant_id ?? null;
        }
      }
      for (const col of NON_NULL_ESTIMATE_COLS) {
        if (Object.hasOwn(copy, col) && copy[col] === null) {
          copy[col] = 0;
        }
      }
      return copy;
    });
    await this.#db("product_recommendations?on_conflict=cj_product_id", {
      method: "POST",
      body: sanitizedRows,
      query: "",
    });

    return {
      total: rows.length,
      created: rows.length - refreshed,
      refreshed,
      refreshedByStatus,
    };
  }

  async checkConnectivity() {
    return this.#db("products?select=id&limit=1");
  }

  async getAdminOverview({ paymentConfigured = false } = {}) {
    const count = async (path) => {
      try {
        const result = await this.#db(path, { exactCount: true });

        return Number.isSafeInteger(result.count) && result.count >= 0
          ? { status: "available", value: result.count }
          : { status: "unavailable", value: null };
      } catch {
        return { status: "unavailable", value: null };
      }
    };

    const [
      products,
      activeProducts,
      orders,
      customers,
      pendingRecommendations,
    ] = await Promise.all([
      count("products?select=id&limit=1"),
      count("products?select=id&is_active=eq.true&limit=1"),
      count("orders?select=id&limit=1"),
      count("customer_profiles?select=id&limit=1"),
      count("product_recommendations?select=id&status=eq.pending&deleted_at=is.null&limit=1"),
    ]);

    let revenue = {
      status: "unavailable",
      value: null,
      reason: "Payment processing is not enabled; verified revenue data is unavailable.",
    };

    if (paymentConfigured) {
      try {
        const paidRows = await this.#db(
          "orders?select=total&payment_reference=not.is.null&status=in.(paid,submitted_to_supplier,processing,shipped,delivered)&limit=1000"
        );
        const sum = paidRows.reduce((acc, row) => acc + (Number(row.total) || 0), 0);
        revenue = {
          status: "available",
          value: Math.round((sum + Number.EPSILON) * 100) / 100,
          currency: "USD",
        };
      } catch {
        revenue = {
          status: "unavailable",
          value: null,
          reason: "Verified payment totals could not be read from Supabase.",
        };
      }
    }

    return {
      catalogue: {
        total: products,
        active: activeProducts,
      },
      orders: {
        total: orders,
      },
      customers: {
        total: customers,
      },
      recommendations: {
        pending: pendingRecommendations,
      },
      revenue,
    };
  }

  async listRecommendations(status = "pending", limit = 100) {
    const params = new URLSearchParams({
      select: "*",
      order: "commercial_score.desc",
      limit: String(limit),
    });
    if (status === "trash") params.set("deleted_at", "not.is.null");
    else {
      params.set("status", `eq.${status}`);
      params.set("deleted_at", "is.null");
    }
    return this.#db(`product_recommendations?${params}`);
  }

  async getRecommendationById(id) {
    validateUuid(id, "recommendation");
    const params = new URLSearchParams({
      select: "*",
      id: `eq.${id}`,
      limit: "1",
    });
    const rows = await this.#db(`product_recommendations?${params}`);
    return rows[0] || null;
  }

  async updateRecommendationPricing(id, patch) {
    validateUuid(id, "recommendation");
    const NON_NULL_ESTIMATE_COLS = [
      "suggested_retail_price",
      "estimated_landed_cost",
      "estimated_profit",
      "estimated_margin",
    ];
    const body = { ...patch };
    for (const col of NON_NULL_ESTIMATE_COLS) {
      if (Object.hasOwn(body, col) && body[col] === null) {
        body[col] = 0;
      }
    }
    const params = new URLSearchParams({
      id: `eq.${id}`,
      select: "*",
    });
    const rows = await this.#db(`product_recommendations?${params}`, {
      method: "PATCH",
      body,
    });
    return rows[0] || null;
  }

  async updateRecommendation(id, status, reviewerId, notes) {
    return this.#db("rpc/review_product_recommendation", {
      method: "POST",
      body: {
        p_recommendation_id: id,
        p_status: status,
        p_reviewer_id: reviewerId,
        p_review_notes: notes || null,
      },
    });
  }

  // Move one unpublished recommendation into the recoverable trash.
  async archiveRecommendation(id) {
    const params = new URLSearchParams({
      id: `eq.${id}`,
      published_product_id: "is.null",
      deleted_at: "is.null",
      select: "id",
    });
    const rows = await this.#db(`product_recommendations?${params}`, {
      method: "PATCH",
      body: { deleted_at: new Date().toISOString() },
    });
    return rows[0] || null;
  }

  // Move all rejected, unpublished recommendations into recoverable trash.
  async archiveRejectedRecommendations() {
    const params = new URLSearchParams({
      status: "eq.rejected",
      published_product_id: "is.null",
      deleted_at: "is.null",
      select: "id",
    });
    return this.#db(`product_recommendations?${params}`, {
      method: "PATCH",
      body: { deleted_at: new Date().toISOString() },
    });
  }

  // Move all pending, unpublished recommendations into recoverable trash.
  async archivePendingRecommendations() {
    const params = new URLSearchParams({
      status: "eq.pending",
      published_product_id: "is.null",
      deleted_at: "is.null",
      select: "id",
    });
    return this.#db(`product_recommendations?${params}`, {
      method: "PATCH",
      body: { deleted_at: new Date().toISOString() },
    });
  }

  // Keep only the top maxKeep unpublished pending recommendations (ordered by commercial_score, then researched_at)
  // and move overflow records into recoverable trash without touching approved or published items.
  async prunePendingRecommendations(maxKeep = 12) {
    const limit = Math.max(1, Math.min(50, Number(maxKeep) || 12));
    const params = new URLSearchParams({
      select: "id",
      status: "eq.pending",
      published_product_id: "is.null",
      deleted_at: "is.null",
      order: "commercial_score.desc,researched_at.desc",
      limit: "500",
    });
    const rows = await this.#db(`product_recommendations?${params}`);
    if (!Array.isArray(rows) || rows.length <= limit) {
      return { kept: Array.isArray(rows) ? rows.length : 0, archived: 0 };
    }
    const overflowIds = rows.slice(limit).map((r) => r?.id).filter(Boolean);
    if (!overflowIds.length) {
      return { kept: limit, archived: 0 };
    }
    const archiveParams = new URLSearchParams({
      id: `in.(${overflowIds.join(",")})`,
      status: "eq.pending",
      published_product_id: "is.null",
      deleted_at: "is.null",
      select: "id",
    });
    const archivedRows = await this.#db(`product_recommendations?${archiveParams}`, {
      method: "PATCH",
      body: { deleted_at: new Date().toISOString() },
    });
    return {
      kept: limit,
      archived: Array.isArray(archivedRows) ? archivedRows.length : 0,
    };
  }

  async restoreRecommendation(id) {
    const params = new URLSearchParams({
      id: `eq.${id}`,
      deleted_at: "not.is.null",
      published_product_id: "is.null",
      select: "id",
    });
    const rows = await this.#db(`product_recommendations?${params}`, {
      method: "PATCH",
      body: { deleted_at: null },
    });
    return rows[0] || null;
  }

  async moveRejectedToPending(id) {
    const params = new URLSearchParams({ id: `eq.${id}`, status: "eq.rejected", deleted_at: "is.null", published_product_id: "is.null", select: "id" });
    const rows = await this.#db(`product_recommendations?${params}`, { method: "PATCH", body: { status: "pending", reviewer_id: null, reviewed_at: null } });
    return rows[0] || null;
  }

  async permanentlyDeleteTrashedRecommendation(id) {
    const params = new URLSearchParams({ id: `eq.${id}`, deleted_at: "not.is.null", published_product_id: "is.null", select: "id" });
    const rows = await this.#db(`product_recommendations?${params}`, { method: "DELETE" });
    return rows[0] || null;
  }

  async permanentlyDeleteTrash() {
    const params = new URLSearchParams({ deleted_at: "not.is.null", published_product_id: "is.null", select: "id" });
    return this.#db(`product_recommendations?${params}`, { method: "DELETE" });
  }
  async listProducts(limit = 200) {
    const params = new URLSearchParams({
      select: "id,supplier,supplier_product_id,slug,name,description,detail_description,price,currency,image_url,gallery_urls,collection_ids,stock_quantity,is_active,created_at,updated_at",
      order: "id.asc",
      limit: String(limit),
    });

    const products = await this.#db(`products?${params}`);

    if (!products.length) return [];

    const ids = products
      .map((product) => product.id)
      .filter(Number.isSafeInteger);

    const recParams = new URLSearchParams({
      select: "id,cj_product_id,cj_variant_id,variant_data,supplier_data,supplier_price,shipping_cost,delivery_days,inventory,us_inventory,estimated_landed_cost,estimated_profit,estimated_margin,published_product_id,published_at",
      published_product_id: `in.(${ids.join(",")})`,
    });

    const research = ids.length
      ? await this.#db(`product_recommendations?${recParams}`)
      : [];

    const byProduct = new Map(
      research.map((row) => [
        Number(row.published_product_id),
        row,
      ])
    );

    return products.map((product) => {
      const linked = byProduct.get(Number(product.id));

      return {
        ...product,

        supplier_research: linked
          ? {
              cj_product_id: linked.cj_product_id,
              cj_variant_id: linked.cj_variant_id,

              variants: Array.isArray(linked.variant_data?.variants)
                ? linked.variant_data.variants
                : [],

              supplier_price: linked.supplier_price,
              price_verified: linked.supplier_data?.price_verified === true,
              supplier_data: linked.supplier_data,
              shipping_cost: linked.shipping_cost,
              delivery_days: linked.delivery_days,
              inventory: linked.inventory,
              us_inventory: linked.us_inventory,
              estimated_landed_cost: linked.estimated_landed_cost,
              estimated_profit: linked.estimated_profit,
              estimated_margin: linked.estimated_margin,
              published_at: linked.published_at,
            }
          : null,
      };
    });
  }

  // Create a manually entered product.
  async createProduct(product) {
    const params = new URLSearchParams({
      select: "id,supplier,supplier_product_id,slug,name,description,detail_description,price,currency,image_url,gallery_urls,collection_ids,stock_quantity,is_active,created_at,updated_at",
    });

    const rows = await this.#db(`products?${params}`, {
      method: "POST",
      body: product,
    });

    return rows[0] || null;
  }

  // Delete a product by its database ID.
  async deleteProduct(id) {
    const params = new URLSearchParams({
      id: `eq.${id}`,
      select: "id",
    });

    const rows = await this.#db(`products?${params}`, {
      method: "DELETE",
    });

    return rows[0] || null;
  }

  // Edit an existing product.
  async updateProduct(id, changes) {
    const params = new URLSearchParams({
      id: `eq.${id}`,
      select: "id,supplier,supplier_product_id,slug,name,description,detail_description,price,currency,image_url,gallery_urls,collection_ids,stock_quantity,is_active,created_at,updated_at",
    });

    const rows = await this.#db(`products?${params}`, {
      method: "PATCH",
      body: {
        ...changes,
        updated_at: new Date().toISOString(),
      },
    });

    return rows[0] || null;
  }

  // Publish an approved CJ supplier recommendation.
  async publishRecommendation(id, { slug, price, collectionIds = [] }) {
    const rows = await this.#db("rpc/publish_product_recommendation", {
      method: "POST",
      body: {
        p_recommendation_id: id,
        p_slug: slug,
        p_price: price,
        p_collection_ids: collectionIds,
      },
    });

    return Array.isArray(rows) ? rows[0] || null : rows;
  }

  // Read-only administrator order listing. The caller enforces authentication.
  async listOrders({ limit = 50, offset = 0, status = null, search = null } = {}) {
    validatePage({ limit, offset });
    if (status && !ORDER_STATUSES.has(status)) {
      throw new TypeError("Invalid order status");
    }

    const params = new URLSearchParams({
      select: "id,user_id,order_number,email,status,currency,subtotal,shipping_total,tax_total,total,shipping_name,payment_provider,payment_reference,supplier_order_id,tracking_number,tracking_url,created_at,updated_at",
      order: "created_at.desc,id.desc",
      limit: String(limit),
      offset: String(offset),
    });

    if (status) params.set("status", `eq.${status}`);

    const term = cleanSearch(search);
    if (term) {
      params.set("or", `(order_number.ilike.*${term}*,email.ilike.*${term}*)`);
    }

    return this.#db(`orders?${params}`);
  }

  // Read one order and its purchased line items.
  async getOrder(id) {
    validateUuid(id, "order");
    const params = new URLSearchParams({
      select: "*",
      id: `eq.${id}`,
      limit: "1",
    });
    const rows = await this.#db(`orders?${params}`);
    if (!rows.length) return null;

    const itemParams = new URLSearchParams({
      select: "*",
      order_id: `eq.${id}`,
      order: "id.asc",
    });
    const items = await this.#db(`order_items?${itemParams}`);

    return { ...rows[0], items };
  }

  // Customer list includes order count and most recent order details for each
  // customer on the requested page. This is a read-only admin operation.
  async listCustomers({ limit = 50, offset = 0, search = null } = {}) {
    validatePage({ limit, offset });
    const params = new URLSearchParams({
      select: "id,full_name,phone,created_at,updated_at",
      order: "created_at.desc,id.desc",
      limit: String(limit),
      offset: String(offset),
    });

    const term = cleanSearch(search);
    if (term) {
      params.set("or", `(full_name.ilike.*${term}*,phone.ilike.*${term}*)`);
    }

    const customers = await this.#db(`customer_profiles?${params}`);
    if (!customers.length) return [];

    customers.forEach((customer) => validateUuid(customer.id, "customer"));

    // Fetch exact counts and latest-order metadata in small batches. This
    // avoids both Supabase response-page caps and bursts of 100 requests.
    const summaries = [];
    const batchSize = 10;

    for (let start = 0; start < customers.length; start += batchSize) {
      const batch = customers.slice(start, start + batchSize);
      const batchSummaries = await Promise.all(batch.map(async (customer) => {
        const orderParams = new URLSearchParams({
          select: "user_id,email,created_at",
          user_id: `eq.${customer.id}`,
          order: "created_at.desc",
          limit: "1",
        });
        const result = await this.#db(`orders?${orderParams}`, {
          exactCount: true,
          range: "0-0",
        });
        return {
          customerId: customer.id,
          latestOrder: result.data[0] || null,
          orderCount: result.count,
        };
      }));
      summaries.push(...batchSummaries);
    }
    const summaryByCustomer = new Map(
      summaries.map((summary) => [summary.customerId, summary])
    );

    return customers.map((customer) => {
      const summary = summaryByCustomer.get(customer.id);
      return {
        ...customer,
        email: summary?.latestOrder?.email || null,
        order_count: summary?.orderCount,
        latest_order_at: summary?.latestOrder?.created_at || null,
      };
    });
  }

  // Read one customer and the customer's order history.
  async getCustomer(id) {
    validateUuid(id, "customer");
    const params = new URLSearchParams({
      select: "id,full_name,phone,created_at,updated_at",
      id: `eq.${id}`,
      limit: "1",
    });
    const rows = await this.#db(`customer_profiles?${params}`);
    if (!rows.length) return null;

    const orderParams = new URLSearchParams({
      select: "id,order_number,email,status,currency,total,created_at",
      user_id: `eq.${id}`,
      order: "created_at.desc",
      limit: "100",
    });
    const orderResult = await this.#db(`orders?${orderParams}`, {
      exactCount: true,
      range: "0-99",
    });
    const orders = orderResult.data;
    const PAID_ORDER_STATUSES = new Set(["paid", "submitted_to_supplier", "processing", "shipped", "delivered"]);
    const paidOrders = orders.filter((o) => PAID_ORDER_STATUSES.has(o.status));
    const totalSpent = paidOrders.length
      ? Math.round((paidOrders.reduce((sum, o) => sum + (Number(o.total) || 0), 0) + Number.EPSILON) * 100) / 100
      : 0;

    return {
      ...rows[0],
      email: orders[0]?.email || null,
      account_status: "active",
      total_spent: totalSpent,
      order_count: orderResult.count,
      orders,
      orders_truncated: orderResult.count === null
        ? null
        : orderResult.count > orders.length,
    };
  }

  // ==========================================
  // SUPPLIER CONNECTIONS (ENCRYPTED SERVER-ONLY OAUTH STORE)
  // ==========================================

  async saveOAuthState({ nonce, provider = "aliexpress", adminId, expiresAt }) {
    if (typeof nonce !== "string" || !/^[0-9a-f]{32}$/.test(nonce)) {
      throw new TypeError("Invalid OAuth state nonce");
    }
    validateUuid(adminId, "admin");
    try {
      const rows = await this.#db("oauth_states", {
        method: "POST",
        body: {
          nonce,
          provider,
          admin_id: adminId,
          expires_at: expiresAt,
        },
      });
      return rows[0] || null;
    } catch (error) {
      if (["PGRST205", "42P01"].includes(error?.providerCode)) {
        return undefined;
      }
      throw error;
    }
  }

  async consumeOAuthState(nonce, provider = "aliexpress") {
    if (typeof nonce !== "string" || !/^[0-9a-f]{32}$/.test(nonce)) {
      return null;
    }
    try {
      return await this.#db("rpc/consume_oauth_state", {
        method: "POST",
        body: {
          p_nonce: nonce,
          p_provider: provider,
        },
      });
    } catch (error) {
      if (["PGRST202", "PGRST205", "42883", "42P01"].includes(error?.providerCode)) {
        return undefined;
      }
      throw error;
    }
  }

  async getCheckoutSession(sessionId) {
    validateUuid(sessionId, "checkout session");
    const params = new URLSearchParams({
      select: "id,quote_hash,total,currency,status,fraud_decision,order_id",
      id: `eq.${sessionId}`,
      limit: "1",
    });
    const rows = await this.#db(`checkout_sessions?${params}`);
    return rows[0] || null;
  }

  async getSupplierConnection(provider) {
    if (typeof provider !== "string" || !/^[a-z0-9_-]{2,40}$/.test(provider)) {
      throw new TypeError("Invalid supplier provider key");
    }
    const params = new URLSearchParams({
      select: "provider,account_id,seller_id,user_nick,access_token_ciphertext,refresh_token_ciphertext,access_expires_at,refresh_expires_at,updated_at",
      provider: `eq.${provider}`,
      limit: "1",
    });
    try {
      const rows = await this.#db(`supplier_connections?${params}`);
      return rows[0] || null;
    } catch (error) {
      if (["PGRST205", "42P01"].includes(error?.providerCode)) {
        return null;
      }
      throw error;
    }
  }

  async saveSupplierConnection(record) {
    if (!record || typeof record.provider !== "string" || !/^[a-z0-9_-]{2,40}$/.test(record.provider)) {
      throw new TypeError("Invalid supplier connection payload");
    }
    try {
      const rows = await this.#db("supplier_connections?on_conflict=provider", {
        method: "POST",
        body: [{
          ...record,
          updated_at: new Date().toISOString(),
        }],
      });
      return rows[0] || null;
      } catch (error) {
      if (["PGRST205", "42P01"].includes(error?.providerCode)) {
        return { migrationPending: true };
      }
      throw error;
    }
  }

  // ==========================================
  // COKITOMI SECURITY ENGINE (CSE) & CHECKOUT DATA ACCESS
  // ==========================================

  async getActiveProductsByIds(ids) {
    const validIds = [...new Set(ids.map(Number).filter((id) => Number.isSafeInteger(id) && id > 0))];
    if (!validIds.length) return [];
    const params = new URLSearchParams({
      select: "id,supplier,supplier_product_id,slug,name,price,currency,image_url,stock_quantity,is_active",
      id: `in.(${validIds.join(",")})`,
      is_active: "eq.true",
    });
    return this.#db(`products?${params}`);
  }

  async getDiscountCode(code) {
    const clean = String(code || "").trim().toUpperCase();
    if (!/^[A-Z0-9_-]{3,40}$/.test(clean)) return null;
    const params = new URLSearchParams({
      select: "*",
      code: `eq.${clean}`,
      limit: "1",
    });
    const rows = await this.#db(`discount_codes?${params}`);
    return rows[0] || null;
  }

  async listDiscountCodes(limit = 50) {
    const params = new URLSearchParams({
      select: "id,code,description,discount_type,discount_value,min_subtotal,max_discount,max_uses,uses_count,starts_at,expires_at,is_active,created_at",
      order: "created_at.desc",
      limit: String(Math.min(100, Math.max(1, limit))),
    });
    return this.#db(`discount_codes?${params}`);
  }

  async createDiscountCode(payload) {
    const rows = await this.#db("discount_codes", {
      method: "POST",
      body: payload,
    });
    return rows[0] || null;
  }

  async updateDiscountCode(id, patch) {
    const numId = Number(id);
    if (!Number.isSafeInteger(numId) || numId < 1) throw new TypeError("Invalid discount ID");
    const params = new URLSearchParams({ id: `eq.${numId}` });
    const rows = await this.#db(`discount_codes?${params}`, {
      method: "PATCH",
      body: { ...patch, updated_at: new Date().toISOString() },
    });
    return rows[0] || null;
  }

  async createCheckoutSessionWithReservations(payload) {
    return this.#db("rpc/create_checkout_session_with_reservations", {
      method: "POST",
      body: payload,
    });
  }

  async markCheckoutSessionPendingPayment(sessionId, patch) {
    validateUuid(sessionId, "checkout session");
    const params = new URLSearchParams({ id: `eq.${sessionId}` });
    const rows = await this.#db(`checkout_sessions?${params}`, {
      method: "PATCH",
      body: {
        ...patch,
        status: "payment_pending",
        updated_at: new Date().toISOString(),
      },
    });
    return rows[0] || null;
  }

  async commitPaidOrderFromSession({ sessionId, paymentProvider, paymentReference, amountPaid, currency, orderNumber }) {
    validateUuid(sessionId, "checkout session");
    return this.#db("rpc/commit_paid_order_from_session", {
      method: "POST",
      body: {
        p_session_id: sessionId,
        p_payment_provider: paymentProvider,
        p_payment_reference: paymentReference,
        p_amount_paid: amountPaid,
        p_currency: currency,
        p_order_number: orderNumber,
      },
    });
  }

  async getPaymentEvent(eventId) {
    const clean = String(eventId || "").trim();
    if (!clean || clean.length > 160) return null;
    const params = new URLSearchParams({
      select: "id,event_id,order_id,status",
      event_id: `eq.${clean}`,
      limit: "1",
    });
    const rows = await this.#db(`payment_events?${params}`);
    return rows[0] || null;
  }

  async recordPaymentEvent(record) {
    const rows = await this.#db("payment_events", {
      method: "POST",
      body: record,
    });
    return rows[0] || null;
  }

  async insertSecurityAuditLog(entry) {
    return this.#db("security_audit_logs", {
      method: "POST",
      body: entry,
    });
  }

  async listSecurityAuditLogs(limit = 50) {
    const params = new URLSearchParams({
      select: "id,event_type,severity,actor_id,ip_hash,route,order_id,details,created_at",
      order: "created_at.desc",
      limit: String(Math.min(100, Math.max(1, limit))),
    });
    return this.#db(`security_audit_logs?${params}`);
  }

  async updateOrder(id, patch) {
    validateUuid(id, "order");
    const params = new URLSearchParams({ id: `eq.${id}` });
    const rows = await this.#db(`orders?${params}`, {
      method: "PATCH",
      body: { ...patch, updated_at: new Date().toISOString() },
    });
    return rows[0] || null;
  }

  async listCustomerOrders(userId) {
    validateUuid(userId, "customer");
    const params = new URLSearchParams({
      select: "id,order_number,email,status,currency,subtotal,discount_total,shipping_total,tax_total,total,shipping_name,tracking_number,tracking_url,created_at",
      user_id: `eq.${userId}`,
      order: "created_at.desc",
      limit: "50",
    });
    const orders = await this.#db(`orders?${params}`);
    if (!orders.length) return [];
    const orderIds = orders.map((o) => o.id);
    const itemParams = new URLSearchParams({
      select: "order_id,product_id,product_name,quantity,unit_price,line_total",
      order_id: `in.(${orderIds.join(",")})`,
      order: "id.asc",
    });
    const items = await this.#db(`order_items?${itemParams}`);
    const byOrder = new Map();
    for (const item of items) {
      if (!byOrder.has(item.order_id)) byOrder.set(item.order_id, []);
      byOrder.get(item.order_id).push(item);
    }
    return orders.map((o) => ({ ...o, items: byOrder.get(o.id) || [] }));
  }

  // ==========================================
  // REPORTING, MARKETING & FINANCE HELPERS
  // ==========================================

  async listOrdersForReporting({ sinceIso = null, limit = 1000 } = {}) {
    const params = new URLSearchParams({
      select: "id,user_id,order_number,email,status,currency,subtotal,shipping_total,tax_total,discount_total,total,payment_provider,payment_reference,created_at,updated_at",
      order: "created_at.desc",
      limit: String(Math.min(1000, Math.max(1, Number(limit) || 1000))),
    });
    if (sinceIso) params.set("created_at", `gte.${sinceIso}`);
    return this.#db(`orders?${params}`);
  }

  async listOrderItemsForOrders(orderIds = []) {
    if (!Array.isArray(orderIds) || !orderIds.length) return [];
    const safeIds = orderIds.filter((id) => UUID_PATTERN.test(String(id || "")));
    if (!safeIds.length) return [];
    const chunks = [];
    for (let i = 0; i < safeIds.length; i += 100) {
      const slice = safeIds.slice(i, i + 100);
      const params = new URLSearchParams({
        select: "id,order_id,product_id,product_name,supplier_product_id,variant_id,quantity,unit_price,line_total,created_at",
        order_id: `in.(${slice.join(",")})`,
        limit: "1000",
      });
      const rows = await this.#db(`order_items?${params}`);
      if (Array.isArray(rows)) chunks.push(...rows);
    }
    return chunks;
  }

  async listCheckoutSessionsForReporting({ sinceIso = null, limit = 1000 } = {}) {
    const params = new URLSearchParams({
      select: "id,status,total,currency,created_at",
      order: "created_at.desc",
      limit: String(Math.min(1000, Math.max(1, Number(limit) || 1000))),
    });
    if (sinceIso) params.set("created_at", `gte.${sinceIso}`);
    return this.#db(`checkout_sessions?${params}`);
  }

  async listCustomerProfilesForReporting({ sinceIso = null, limit = 1000 } = {}) {
    const params = new URLSearchParams({
      select: "id,created_at",
      order: "created_at.desc",
      limit: String(Math.min(1000, Math.max(1, Number(limit) || 1000))),
    });
    if (sinceIso) params.set("created_at", `gte.${sinceIso}`);
    return this.#db(`customer_profiles?${params}`);
  }

  async listPaymentEventsForOrder(orderId) {
    validateUuid(orderId, "order");
    const params = new URLSearchParams({
      select: "id,provider,event_id,event_type,payment_reference,amount,currency,status,created_at",
      order_id: `eq.${orderId}`,
      order: "created_at.desc",
      limit: "25",
    });
    return this.#db(`payment_events?${params}`);
  }

  async getMarketingConnection(provider) {
    if (!["meta", "tiktok"].includes(provider)) throw new TypeError("Unsupported marketing provider");
    const params = new URLSearchParams({
      select: "provider,account_id,account_name,business_id,business_name,access_token_ciphertext,refresh_token_ciphertext,access_expires_at,refresh_expires_at,scopes,assets,write_enabled,updated_by,connected_at,updated_at",
      provider: `eq.${provider}`,
      limit: "1",
    });
    const rows = await this.#db(`marketing_connections?${params}`);
    return rows[0] || null;
  }

  async listMarketingConnections() {
    const params = new URLSearchParams({
      select: "provider,account_id,account_name,business_id,business_name,access_expires_at,refresh_expires_at,scopes,assets,write_enabled,connected_at,updated_at",
      order: "provider.asc",
    });
    return this.#db(`marketing_connections?${params}`);
  }

  async upsertMarketingConnection(row) {
    if (!["meta", "tiktok"].includes(row?.provider)) throw new TypeError("Unsupported marketing provider");
    const rows = await this.#db("marketing_connections?on_conflict=provider", {
      method: "POST",
      body: [{
        ...row,
        updated_at: new Date().toISOString(),
      }],
      query: "",
    });
    return rows[0] || null;
  }

  async deleteMarketingConnection(provider) {
    if (!["meta", "tiktok"].includes(provider)) throw new TypeError("Unsupported marketing provider");
    const params = new URLSearchParams({ provider: `eq.${provider}`, select: "provider" });
    const rows = await this.#db(`marketing_connections?${params}`, { method: "DELETE" });
    return rows[0] || null;
  }

  async upsertMarketingCampaignSnapshots(rows) {
    if (!Array.isArray(rows) || !rows.length) return [];
    return this.#db("marketing_campaign_snapshots?on_conflict=provider,account_id,campaign_id,stat_date", {
      method: "POST",
      body: rows.map((r) => ({ ...r, synced_at: new Date().toISOString() })),
      query: "",
    });
  }

  async listMarketingCampaignSnapshots({ startDate = null, endDate = null, provider = null, campaign = null, limit = 1000 } = {}) {
    const params = new URLSearchParams({
      select: "id,provider,account_id,campaign_id,campaign_name,campaign_status,stat_date,currency,spend,impressions,reach,clicks,ctr,cpc,cpm,video_views,conversions,cost_per_conversion,conversion_value,roas,synced_at",
      order: "stat_date.desc,spend.desc",
      limit: String(Math.min(1000, Math.max(1, Number(limit) || 1000))),
    });
    if (provider && ["meta", "tiktok"].includes(provider)) params.set("provider", `eq.${provider}`);
    if (startDate && /^\d{4}-\d{2}-\d{2}$/.test(startDate)) params.append("stat_date", `gte.${startDate}`);
    if (endDate && /^\d{4}-\d{2}-\d{2}$/.test(endDate)) params.append("stat_date", `lte.${endDate}`);
    const term = cleanSearch(campaign);
    if (term) params.set("campaign_name", `ilike.*${term}*`);
    return this.#db(`marketing_campaign_snapshots?${params}`);
  }

  async listBusinessExpenses({ startDate = null, endDate = null, category = null, limit = 500 } = {}) {
    const params = new URLSearchParams({
      select: "id,expense_date,category,description,amount,currency,reference,provider,created_at",
      order: "expense_date.desc,id.desc",
      limit: String(Math.min(500, Math.max(1, Number(limit) || 500))),
    });
    if (category && ["supplier", "shipping", "advertising", "payment_fee", "operating", "refund_adjustment"].includes(category)) {
      params.set("category", `eq.${category}`);
    }
    if (startDate && /^\d{4}-\d{2}-\d{2}$/.test(startDate)) params.append("expense_date", `gte.${startDate}`);
    if (endDate && /^\d{4}-\d{2}-\d{2}$/.test(endDate)) params.append("expense_date", `lte.${endDate}`);
    return this.#db(`business_expenses?${params}`);
  }

  async createBusinessExpense(expense) {
    const rows = await this.#db("business_expenses?select=id,expense_date,category,description,amount,currency,reference,provider,created_at", {
      method: "POST",
      body: expense,
      query: "",
    });
    return rows[0] || null;
  }

  async deleteBusinessExpense(id) {
    const parsedId = Number(id);
    if (!Number.isSafeInteger(parsedId) || parsedId < 1) throw new TypeError("Invalid expense ID");
    const params = new URLSearchParams({ id: `eq.${parsedId}`, select: "id" });
    const rows = await this.#db(`business_expenses?${params}`, { method: "DELETE" });
    return rows[0] || null;
  }

  async recordTrafficEvent(event) {
    try {
      const rows = await this.#db("storefront_traffic_events?select=id", {
        method: "POST",
        body: event,
        query: "",
      });
      return rows[0] || null;
    } catch {
      return null;
    }
  }

  async listTrafficEvents({ days = 7, limit = 2000 } = {}) {
    try {
      const since = new Date(Date.now() - Math.max(1, Number(days) || 7) * 86400000).toISOString();
      const params = new URLSearchParams({
        select: "session_id,event_type,page_path,device_type,channel,country,created_at",
        order: "created_at.desc",
        limit: String(Math.min(5000, Math.max(1, Number(limit) || 2000))),
      });
      params.append("created_at", `gte.${since}`);
      return await this.#db(`storefront_traffic_events?${params}`);
    } catch {
      return [];
    }
  }

}
