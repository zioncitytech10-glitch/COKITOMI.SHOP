const PAID_STATUSES = new Set([
  "paid",
  "submitted_to_supplier",
  "processing",
  "shipped",
  "delivered",
]);
const PENDING_STATUSES = new Set(["pending", "payment_processing"]);
const CANCELLED_REFUNDED_STATUSES = new Set(["cancelled", "refunded"]);
const LOW_STOCK_THRESHOLD = 10;

const round2 = (value) => Math.round((Number(value) + Number.EPSILON) * 100) / 100;
const round4 = (value) => Math.round((Number(value) + Number.EPSILON) * 10000) / 10000;

export function isVerifiedPaidOrder(order) {
  return Boolean(
    order
    && PAID_STATUSES.has(order.status)
    && typeof order.payment_reference === "string"
    && order.payment_reference.trim() !== ""
  );
}

function isoDateKey(value) {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
}

function isoWeekKey(value) {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  const utc = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dayNum = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((utc - yearStart) / 86400000) + 1) / 7);
  return `${utc.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;
}

function aggregateSalesBuckets(paidOrders, keyFn) {
  const map = new Map();
  for (const order of paidOrders) {
    const key = keyFn(order.created_at);
    if (!key) continue;
    const entry = map.get(key) || { period: key, orders: 0, revenue: 0 };
    entry.orders += 1;
    entry.revenue = round2(entry.revenue + (Number(order.total) || 0));
    map.set(key, entry);
  }
  return [...map.values()].sort((a, b) => a.period.localeCompare(b.period));
}

export function buildSalesTrends(orders = [], { paymentConfigured = false } = {}) {
  if (!paymentConfigured) {
    return {
      status: "unavailable",
      reason: "Payment processing is not active; verified sales trends require paid orders.",
      daily: [],
      weekly: [],
      monthly: [],
      yearly: [],
    };
  }
  const paidOrders = orders.filter(isVerifiedPaidOrder);
  return {
    status: "available",
    daily: aggregateSalesBuckets(paidOrders, isoDateKey).slice(-14),
    weekly: aggregateSalesBuckets(paidOrders, isoWeekKey).slice(-12),
    monthly: aggregateSalesBuckets(paidOrders, (v) => isoDateKey(v)?.slice(0, 7) || null).slice(-12),
    yearly: aggregateSalesBuckets(paidOrders, (v) => isoDateKey(v)?.slice(0, 4) || null),
  };
}

export function buildInventoryAlerts(products = []) {
  const outOfStock = [];
  const lowStock = [];
  const unverifiedStock = [];

  for (const product of products) {
    const qty = product?.stock_quantity;
    const item = {
      id: product.id,
      name: product.name,
      slug: product.slug,
      stock_quantity: qty,
      is_active: product.is_active === true,
      price: Number(product.price) || 0,
    };
    if (qty === null || qty === undefined) {
      unverifiedStock.push(item);
    } else if (Number(qty) === 0) {
      outOfStock.push(item);
    } else if (Number(qty) <= LOW_STOCK_THRESHOLD) {
      lowStock.push(item);
    }
  }

  return {
    lowStockThreshold: LOW_STOCK_THRESHOLD,
    outOfStock,
    lowStock,
    unverifiedStock,
    counts: {
      outOfStock: outOfStock.length,
      lowStock: lowStock.length,
      unverifiedStock: unverifiedStock.length,
    },
  };
}

function aggregateTopProducts(paidOrders, orderItems = []) {
  const paidIds = new Set(paidOrders.map((o) => o.id));
  const byProduct = new Map();
  for (const item of orderItems) {
    if (!paidIds.has(item.order_id)) continue;
    const key = String(item.product_id || item.product_name || "unknown");
    const entry = byProduct.get(key) || {
      product_id: item.product_id || null,
      product_name: item.product_name || "Unnamed product",
      units_sold: 0,
      revenue: 0,
      orders: new Set(),
    };
    entry.units_sold += Number(item.quantity) || 0;
    entry.revenue = round2(entry.revenue + (Number(item.line_total) || 0));
    entry.orders.add(item.order_id);
    byProduct.set(key, entry);
  }
  return [...byProduct.values()]
    .map((entry) => ({
      product_id: entry.product_id,
      product_name: entry.product_name,
      units_sold: entry.units_sold,
      revenue: entry.revenue,
      order_count: entry.orders.size,
    }))
    .sort((a, b) => b.revenue - a.revenue || b.units_sold - a.units_sold)
    .slice(0, 10);
}

export function buildBusinessOverview({
  overviewBase,
  orders = [],
  orderItems = [],
  products = [],
  paymentConfigured = false,
}) {
  const pendingOrders = orders.filter((o) => PENDING_STATUSES.has(o.status));
  const completedOrders = orders.filter((o) => PAID_STATUSES.has(o.status));
  const cancelledRefundedOrders = orders.filter((o) => CANCELLED_REFUNDED_STATUSES.has(o.status));
  const paidOrders = orders.filter(isVerifiedPaidOrder);

  const aov = !paymentConfigured
    ? {
        status: "unavailable",
        value: null,
        reason: "Payment processing is not enabled; verified AOV is unavailable.",
      }
    : paidOrders.length > 0
      ? {
          status: "available",
          value: round2(paidOrders.reduce((s, o) => s + (Number(o.total) || 0), 0) / paidOrders.length),
          currency: "USD",
        }
      : {
          status: "no_paid_orders",
          value: null,
          reason: "No verified paid orders recorded yet.",
        };

  return {
    ...overviewBase,
    orderBreakdown: {
      pending: { status: "available", value: pendingOrders.length },
      completed: { status: "available", value: completedOrders.length },
      cancelledRefunded: { status: "available", value: cancelledRefundedOrders.length },
      verifiedPaid: { status: "available", value: paidOrders.length },
    },
    averageOrderValue: aov,
    salesTrends: buildSalesTrends(orders, { paymentConfigured }),
    bestSellingProducts: paymentConfigured ? aggregateTopProducts(paidOrders, orderItems) : [],
    inventoryAlerts: buildInventoryAlerts(products),
  };
}

export function buildUnifiedMarketingSummary({
  connections = [],
  snapshots = [],
  metaStatus = null,
  tiktokStatus = null,
} = {}) {
  const byProvider = {
    meta: { provider: "meta", spend: 0, impressions: 0, reach: 0, clicks: 0, video_views: 0, conversions: 0, conversion_value: 0, campaigns: new Set() },
    tiktok: { provider: "tiktok", spend: 0, impressions: 0, reach: 0, clicks: 0, video_views: 0, conversions: 0, conversion_value: 0, campaigns: new Set() },
  };
  const byCampaign = new Map();

  for (const row of snapshots) {
    const p = row.provider === "tiktok" ? "tiktok" : "meta";
    const spend = Number(row.spend) || 0;
    const impressions = Number(row.impressions) || 0;
    const reach = Number(row.reach) || 0;
    const clicks = Number(row.clicks) || 0;
    const videoViews = Number(row.video_views) || 0;
    const conversions = Number(row.conversions) || 0;
    const conversionValue = Number(row.conversion_value) || 0;

    const bucket = byProvider[p];
    bucket.spend = round2(bucket.spend + spend);
    bucket.impressions += impressions;
    bucket.reach += reach;
    bucket.clicks += clicks;
    bucket.video_views += videoViews;
    bucket.conversions = round2(bucket.conversions + conversions);
    bucket.conversion_value = round2(bucket.conversion_value + conversionValue);
    bucket.campaigns.add(row.campaign_id);

    const campKey = `${p}:${row.campaign_id}`;
    const camp = byCampaign.get(campKey) || {
      provider: p,
      campaign_id: row.campaign_id,
      campaign_name: row.campaign_name,
      campaign_status: row.campaign_status || "unknown",
      spend: 0,
      impressions: 0,
      reach: 0,
      clicks: 0,
      video_views: 0,
      conversions: 0,
      conversion_value: 0,
    };
    camp.spend = round2(camp.spend + spend);
    camp.impressions += impressions;
    camp.reach += reach;
    camp.clicks += clicks;
    camp.video_views += videoViews;
    camp.conversions = round2(camp.conversions + conversions);
    camp.conversion_value = round2(camp.conversion_value + conversionValue);
    byCampaign.set(campKey, camp);
  }

  const finalizeRow = (r) => {
    const ctr = r.impressions > 0 ? round4((r.clicks / r.impressions) * 100) : null;
    const cpc = r.clicks > 0 ? round4(r.spend / r.clicks) : null;
    const cpm = r.impressions > 0 ? round4((r.spend / r.impressions) * 1000) : null;
    const costPerConversion = r.conversions > 0 ? round4(r.spend / r.conversions) : null;
    const roas = r.spend > 0 ? round4(r.conversion_value / r.spend) : null;
    const conversionRate = r.clicks > 0 ? round4((r.conversions / r.clicks) * 100) : null;
    return {
      ...r,
      campaign_count: r.campaigns ? r.campaigns.size : undefined,
      campaigns: undefined,
      ctr,
      cpc,
      cpm,
      cost_per_conversion: costPerConversion,
      roas,
      conversion_rate: conversionRate,
    };
  };

  const platforms = [finalizeRow(byProvider.meta), finalizeRow(byProvider.tiktok)];
  const campaigns = [...byCampaign.values()]
    .map(finalizeRow)
    .sort((a, b) => (b.roas ?? -1) - (a.roas ?? -1) || b.spend - a.spend);

  const combinedSpend = round2(platforms.reduce((s, p) => s + p.spend, 0));
  const combinedRevenue = round2(platforms.reduce((s, p) => s + p.conversion_value, 0));
  const combinedClicks = platforms.reduce((s, p) => s + p.clicks, 0);
  const combinedConversions = round2(platforms.reduce((s, p) => s + p.conversions, 0));
  const hasSnapshotData = snapshots.length > 0;

  return {
    connections: {
      meta: metaStatus || { connected: connections.some((c) => c.provider === "meta") },
      tiktok: tiktokStatus || { connected: connections.some((c) => c.provider === "tiktok") },
    },
    hasData: hasSnapshotData,
    combined: {
      status: hasSnapshotData ? "available" : "unavailable",
      spend: hasSnapshotData ? combinedSpend : null,
      attributed_revenue: hasSnapshotData ? combinedRevenue : null,
      conversions: hasSnapshotData ? combinedConversions : null,
      clicks: hasSnapshotData ? combinedClicks : null,
      conversion_rate: hasSnapshotData && combinedClicks > 0 ? round4((combinedConversions / combinedClicks) * 100) : null,
      cost_per_purchase: hasSnapshotData && combinedConversions > 0 ? round4(combinedSpend / combinedConversions) : null,
      roas: hasSnapshotData && combinedSpend > 0 ? round4(combinedRevenue / combinedSpend) : null,
    },
    platforms,
    campaigns,
  };
}

export function buildFinanceSummary({
  orders = [],
  orderItems = [],
  products = [],
  marketingSnapshots = [],
  expenses = [],
  paymentConfigured = false,
  paymentFeeRate = 0.03,
} = {}) {
  const paidOrders = orders.filter(isVerifiedPaidOrder);
  const refundedOrders = orders.filter((o) => o.status === "refunded");

  const productById = new Map(products.map((p) => [Number(p.id), p]));
  const paidOrderIds = new Set(paidOrders.map((o) => o.id));

  let itemSupplierCost = 0;
  let itemShippingCost = 0;
  let hasVerifiedItemCosts = false;
  const productPerf = new Map();

  for (const item of orderItems) {
    if (!paidOrderIds.has(item.order_id)) continue;
    const prod = productById.get(Number(item.product_id));
    const research = prod?.supplier_research || null;
    const qty = Number(item.quantity) || 0;
    const revenue = Number(item.line_total) || 0;
    const unitSupplier = research?.price_verified ? Number(research.supplier_price) : null;
    const unitShipping = research?.shipping_cost !== null && research?.shipping_cost !== undefined ? Number(research.shipping_cost) : null;

    if (unitSupplier !== null && Number.isFinite(unitSupplier)) {
      itemSupplierCost = round2(itemSupplierCost + unitSupplier * qty);
      hasVerifiedItemCosts = true;
    }
    if (unitShipping !== null && Number.isFinite(unitShipping)) {
      itemShippingCost = round2(itemShippingCost + unitShipping * qty);
    }

    const key = String(item.product_id || item.product_name);
    const entry = productPerf.get(key) || {
      product_id: item.product_id || null,
      product_name: item.product_name || prod?.name || "Product",
      units_sold: 0,
      gross_revenue: 0,
      supplier_cost: 0,
      shipping_cost: 0,
      costs_verified: Boolean(unitSupplier !== null && unitShipping !== null),
    };
    entry.units_sold += qty;
    entry.gross_revenue = round2(entry.gross_revenue + revenue);
    if (unitSupplier !== null) entry.supplier_cost = round2(entry.supplier_cost + unitSupplier * qty);
    if (unitShipping !== null) entry.shipping_cost = round2(entry.shipping_cost + unitShipping * qty);
    productPerf.set(key, entry);
  }

  const expenseTotals = {
    supplier: 0,
    shipping: 0,
    advertising: 0,
    payment_fee: 0,
    operating: 0,
    refund_adjustment: 0,
  };
  for (const exp of expenses) {
    if (Object.hasOwn(expenseTotals, exp.category)) {
      expenseTotals[exp.category] = round2(expenseTotals[exp.category] + (Number(exp.amount) || 0));
    }
  }

  const syncedAdSpend = round2(marketingSnapshots.reduce((s, r) => s + (Number(r.spend) || 0), 0));
  const hasAdData = marketingSnapshots.length > 0 || expenseTotals.advertising > 0;
  const totalAdSpend = round2(syncedAdSpend + expenseTotals.advertising);

  const grossRevenueValue = paymentConfigured
    ? round2(paidOrders.reduce((s, o) => s + (Number(o.total) || 0), 0))
    : null;
  const refundsValue = paymentConfigured
    ? round2(refundedOrders.reduce((s, o) => s + (Number(o.total) || 0), 0) + expenseTotals.refund_adjustment)
    : null;

  const supplierExpensesValue = round2(itemSupplierCost + expenseTotals.supplier);
  const shippingExpensesValue = round2(itemShippingCost + expenseTotals.shipping);
  const paymentFeesValue = paymentConfigured
    ? round2((grossRevenueValue || 0) * paymentFeeRate + expenseTotals.payment_fee)
    : (expenseTotals.payment_fee > 0 ? expenseTotals.payment_fee : null);

  const grossProfitValue = grossRevenueValue !== null
    ? round2(grossRevenueValue - supplierExpensesValue - shippingExpensesValue - (refundsValue || 0))
    : null;
  const netProfitValue = grossProfitValue !== null
    ? round2(grossProfitValue - (paymentFeesValue || 0) - totalAdSpend - expenseTotals.operating)
    : null;

  const productProfitability = [...productPerf.values()].map((p) => {
    const estFees = round2(p.gross_revenue * paymentFeeRate);
    const net = p.costs_verified ? round2(p.gross_revenue - p.supplier_cost - p.shipping_cost - estFees) : null;
    return {
      ...p,
      estimated_payment_fees: estFees,
      net_profit: net,
      margin_percent: net !== null && p.gross_revenue > 0 ? round2((net / p.gross_revenue) * 100) : null,
    };
  });

  // Also include active catalog products with unit margin info even before orders arrive
  const catalogMarginOverview = products.filter((prod) => prod.is_active !== false).map((prod) => {
    const r = prod.supplier_research;
    const verified = Boolean(r?.price_verified && r?.shipping_cost !== null && r?.shipping_cost !== undefined);
    const landed = verified ? round2(Number(r.supplier_price) + Number(r.shipping_cost)) : null;
    const price = Number(prod.price) || 0;
    const fee = round2(price * paymentFeeRate);
    const unitProfit = verified ? round2(price - landed - fee) : null;
    const unitMargin = verified && price > 0 ? round2((unitProfit / price) * 100) : null;
    return {
      product_id: prod.id,
      product_name: prod.name,
      retail_price: price,
      supplier_price: verified ? Number(r.supplier_price) : null,
      shipping_cost: verified ? Number(r.shipping_cost) : null,
      landed_cost: landed,
      unit_net_profit: unitProfit,
      unit_net_margin_percent: unitMargin,
      meets_50_target: unitMargin !== null ? unitMargin >= 49.5 : null,
      costs_verified: verified,
    };
  });

  const campaignMap = new Map();
  for (const row of marketingSnapshots) {
    const key = `${row.provider}:${row.campaign_id}`;
    const c = campaignMap.get(key) || {
      provider: row.provider,
      campaign_id: row.campaign_id,
      campaign_name: row.campaign_name,
      spend: 0,
      conversion_value: 0,
      conversions: 0,
    };
    c.spend = round2(c.spend + (Number(row.spend) || 0));
    c.conversion_value = round2(c.conversion_value + (Number(row.conversion_value) || 0));
    c.conversions = round2(c.conversions + (Number(row.conversions) || 0));
    campaignMap.set(key, c);
  }
  const campaignProfitability = [...campaignMap.values()].map((c) => ({
    ...c,
    net_ad_return: round2(c.conversion_value - c.spend),
    roas: c.spend > 0 ? round4(c.conversion_value / c.spend) : null,
  }));

  return {
    currency: "USD",
    paymentConfigured,
    metrics: {
      grossRevenue: grossRevenueValue !== null
        ? { status: "available", value: grossRevenueValue }
        : { status: "unavailable", value: null, reason: "Payment processing is not enabled; unpaid orders are excluded." },
      supplierExpenses: { status: hasVerifiedItemCosts || expenseTotals.supplier > 0 ? "available" : "no_recorded_expenses", value: supplierExpensesValue },
      shippingExpenses: { status: hasVerifiedItemCosts || expenseTotals.shipping > 0 ? "available" : "no_recorded_expenses", value: shippingExpensesValue },
      advertisingSpend: hasAdData
        ? { status: "available", value: totalAdSpend }
        : { status: "unavailable", value: null, reason: "Connect Meta/TikTok Ads or log advertising expenses." },
      paymentFees: paymentFeesValue !== null
        ? { status: "available", value: paymentFeesValue }
        : { status: "unavailable", value: null, reason: "Payment processing is not enabled." },
      refunds: refundsValue !== null
        ? { status: "available", value: refundsValue }
        : { status: "unavailable", value: null, reason: "Payment processing is not enabled." },
      operatingExpenses: { status: "available", value: expenseTotals.operating },
      grossProfit: grossProfitValue !== null
        ? { status: "available", value: grossProfitValue }
        : { status: "unavailable", value: null, reason: "Requires verified payment revenue." },
      netProfit: netProfitValue !== null
        ? { status: "available", value: netProfitValue }
        : { status: "unavailable", value: null, reason: "Requires verified payment revenue." },
    },
    productProfitability,
    catalogMarginOverview,
    campaignProfitability,
    expensesCount: expenses.length,
  };
}

export function buildAnalyticsSummary({
  orders = [],
  orderItems = [],
  customers = [],
  checkoutSessions = [],
  marketingSnapshots = [],
  trafficEvents = [],
  paymentConfigured = false,
  analyticsProvider = "",
  analyticsConfigured = false,
} = {}) {
  const paidOrders = orders.filter(isVerifiedPaidOrder);

  // Customer growth by month
  const growthMap = new Map();
  for (const c of customers) {
    const month = isoDateKey(c.created_at)?.slice(0, 7);
    if (!month) continue;
    growthMap.set(month, (growthMap.get(month) || 0) + 1);
  }
  const customerGrowth = [...growthMap.entries()]
    .map(([period, new_customers]) => ({ period, new_customers }))
    .sort((a, b) => a.period.localeCompare(b.period))
    .slice(-12);

  // Repeat buyers among verified paid orders
  const ordersByUser = new Map();
  for (const o of paidOrders) {
    const key = o.user_id || o.email;
    if (!key) continue;
    ordersByUser.set(key, (ordersByUser.get(key) || 0) + 1);
  }
  const repeatBuyers = [...ordersByUser.values()].filter((c) => c > 1).length;

  const sessionsTotal = checkoutSessions.length;
  const conversionRate = sessionsTotal > 0
    ? round2((paidOrders.length / sessionsTotal) * 100)
    : null;

  const marketing = buildUnifiedMarketingSummary({ snapshots: marketingSnapshots });
  const websiteTraffic = buildWebsiteTrafficSummary(trafficEvents, {
    analyticsProvider,
    analyticsConfigured,
  });

  return {
    salesTrends: buildSalesTrends(orders, { paymentConfigured }),
    productPerformance: paymentConfigured ? aggregateTopProducts(paidOrders, orderItems) : [],
    customerGrowth: {
      totalProfiles: customers.length,
      repeatBuyers,
      monthlySignups: customerGrowth,
    },
    conversionPerformance: {
      checkoutSessionsCreated: sessionsTotal,
      verifiedPaidOrders: paidOrders.length,
      checkoutConversionRate: conversionRate,
      status: paymentConfigured ? "available" : "unavailable",
      reason: paymentConfigured ? null : "Checkout conversion rate requires active payment processing.",
    },
    marketingAttribution: {
      status: marketing.hasData ? "available" : "unavailable",
      platforms: marketing.platforms,
      combined: marketing.combined,
      reason: marketing.hasData ? null : "Connect Meta Ads or TikTok Ads and sync campaigns to view attribution.",
    },
    websiteTraffic,
  };
}

export function buildWebsiteTrafficSummary(trafficEvents = [], { analyticsProvider = "", analyticsConfigured = false } = {}) {
  const events = Array.isArray(trafficEvents) ? trafficEvents : [];
  const sessions = new Set();
  const sessionDevice = new Map();
  const sessionChannel = new Map();
  const sessionCountry = new Map();
  let pageViews = 0;
  let addToCartCount = 0;
  let checkoutStartCount = 0;

  for (const ev of events) {
    const sid = String(ev.session_id || "").trim();
    if (sid) {
      sessions.add(sid);
      if (!sessionDevice.has(sid)) sessionDevice.set(sid, String(ev.device_type || "other").toLowerCase());
      if (!sessionChannel.has(sid)) sessionChannel.set(sid, String(ev.channel || "direct").toLowerCase());
      if (!sessionCountry.has(sid) && ev.country && ev.country !== "Unknown") {
        sessionCountry.set(sid, String(ev.country));
      }
    }
    if (ev.event_type === "page_view") pageViews += 1;
    else if (ev.event_type === "add_to_bag") addToCartCount += 1;
    else if (ev.event_type === "checkout_start") checkoutStartCount += 1;
  }

  const byDevice = { mobile: 0, desktop: 0, tablet: 0, agentic: 0, other: 0 };
  for (const dev of sessionDevice.values()) {
    if (Object.hasOwn(byDevice, dev)) byDevice[dev] += 1;
    else byDevice.other += 1;
  }

  const byChannel = { google: 0, instagram: 0, tiktok: 0, direct: 0, shop: 0 };
  for (const ch of sessionChannel.values()) {
    if (ch.includes("google")) byChannel.google += 1;
    else if (ch.includes("instagram") || ch.includes("ig")) byChannel.instagram += 1;
    else if (ch.includes("tiktok")) byChannel.tiktok += 1;
    else if (ch.includes("shop") || ch.includes("store")) byChannel.shop += 1;
    else byChannel.direct += 1;
  }

  const locMap = new Map();
  for (const c of sessionCountry.values()) {
    locMap.set(c, (locMap.get(c) || 0) + 1);
  }
  const topLocations = [...locMap.entries()]
    .map(([country, count]) => ({ country, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 5);

  const hasEvents = events.length > 0;
  return {
    status: hasEvents ? "available" : (analyticsConfigured ? "configured" : "unavailable"),
    provider: hasEvents ? "cokitomi_first_party" : (analyticsConfigured ? (analyticsProvider || "custom") : null),
    totalSessions: sessions.size,
    pageViews,
    addToCartCount,
    checkoutStartCount,
    byDevice,
    byChannel,
    topLocations,
    reason: hasEvents || analyticsConfigured ? null : "Awaiting first live storefront visitor event.",
  };
}
