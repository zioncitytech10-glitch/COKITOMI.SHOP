import test from "node:test";
import assert from "node:assert/strict";
import {
  buildBusinessOverview,
  buildFinanceSummary,
  buildAnalyticsSummary,
  buildUnifiedMarketingSummary,
} from "../src/business-analytics.js";
import { MetaMarketingClient } from "../src/marketing/meta-client.js";
import { TikTokMarketingClient } from "../src/marketing/tiktok-client.js";

test("buildBusinessOverview excludes unpaid orders from revenue/AOV and computes accurate status & stock alerts", () => {
  const overviewBase = {
    catalogue: { total: { status: "available", value: 3 }, active: { status: "available", value: 2 } },
    orders: { total: { status: "available", value: 4 } },
    customers: { total: { status: "available", value: 2 } },
    recommendations: { pending: { status: "available", value: 5 } },
    revenue: { status: "available", value: 110 },
  };
  const orders = [
    { id: "o1", status: "paid", payment_reference: "pi_1", total: 60, created_at: "2026-12-06T10:00:00Z" },
    { id: "o2", status: "delivered", payment_reference: "pi_2", total: 50, created_at: "2026-12-07T10:00:00Z" },
    { id: "o3", status: "pending", payment_reference: null, total: 999, created_at: "2026-12-07T11:00:00Z" },
    { id: "o4", status: "refunded", payment_reference: "pi_4", total: 40, created_at: "2026-12-05T10:00:00Z" },
  ];
  const orderItems = [
    { order_id: "o1", product_id: 1, product_name: "Rose Teddy", quantity: 2, line_total: 60 },
    { order_id: "o2", product_id: 2, product_name: "Classic Bear", quantity: 1, line_total: 50 },
    { order_id: "o3", product_id: 1, product_name: "Rose Teddy", quantity: 10, line_total: 999 }, // unpaid -> excluded!
  ];
  const products = [
    { id: 1, name: "Rose Teddy", slug: "rose-teddy", price: 30, stock_quantity: 0, is_active: true },
    { id: 2, name: "Classic Bear", slug: "classic-bear", price: 50, stock_quantity: 5, is_active: true },
    { id: 3, name: "Draft Bear", slug: "draft-bear", price: 40, stock_quantity: null, is_active: false },
  ];

  const paidOverview = buildBusinessOverview({ overviewBase, orders, orderItems, products, paymentConfigured: true });
  assert.equal(paidOverview.orderBreakdown.pending.value, 1);
  assert.equal(paidOverview.orderBreakdown.completed.value, 2);
  assert.equal(paidOverview.orderBreakdown.cancelledRefunded.value, 1);
  assert.equal(paidOverview.averageOrderValue.status, "available");
  assert.equal(paidOverview.averageOrderValue.value, 55);
  assert.equal(paidOverview.bestSellingProducts.length, 2);
  assert.equal(paidOverview.bestSellingProducts[0].units_sold, 2);
  assert.equal(paidOverview.inventoryAlerts.counts.outOfStock, 1);
  assert.equal(paidOverview.inventoryAlerts.counts.lowStock, 1);
  assert.equal(paidOverview.inventoryAlerts.counts.unverifiedStock, 1);

  const unpaidMode = buildBusinessOverview({ overviewBase, orders, orderItems, products, paymentConfigured: false });
  assert.equal(unpaidMode.averageOrderValue.status, "unavailable");
  assert.equal(unpaidMode.salesTrends.status, "unavailable");
  assert.deepEqual(unpaidMode.bestSellingProducts, []);
});

test("buildFinanceSummary computes paid-only gross revenue, expenses, fees, refunds, gross/net profit, and 50% margin audit", () => {
  const orders = [
    { id: "o1", status: "paid", payment_reference: "pi_1", total: 100, created_at: "2026-12-06T10:00:00Z" },
    { id: "o2", status: "pending", payment_reference: null, total: 500, created_at: "2026-12-06T11:00:00Z" },
    { id: "o3", status: "refunded", payment_reference: "pi_3", total: 20, created_at: "2026-12-06T12:00:00Z" },
  ];
  const orderItems = [
    { order_id: "o1", product_id: 10, product_name: "Luxury Bear", quantity: 2, line_total: 100 },
  ];
  const products = [
    {
      id: 10,
      name: "Luxury Bear",
      price: 50,
      supplier_research: { price_verified: true, supplier_price: 18, shipping_cost: 5 },
    },
  ];
  const marketingSnapshots = [
    { provider: "meta", campaign_id: "c1", campaign_name: "Holiday Meta", spend: 15, conversion_value: 100, conversions: 2 },
  ];
  const expenses = [
    { id: 1, category: "operating", amount: 5, description: "Packaging" },
  ];

  const fin = buildFinanceSummary({
    orders,
    orderItems,
    products,
    marketingSnapshots,
    expenses,
    paymentConfigured: true,
    paymentFeeRate: 0.03,
  });

  // Gross revenue = 100; supplier = 36; shipping = 10; refunds = 20 -> grossProfit = 34
  // Payment fee = 3; adSpend = 15; operating = 5 -> netProfit = 11
  assert.equal(fin.metrics.grossRevenue.value, 100);
  assert.equal(fin.metrics.supplierExpenses.value, 36);
  assert.equal(fin.metrics.shippingExpenses.value, 10);
  assert.equal(fin.metrics.refunds.value, 20);
  assert.equal(fin.metrics.grossProfit.value, 34);
  assert.equal(fin.metrics.paymentFees.value, 3);
  assert.equal(fin.metrics.advertisingSpend.value, 15);
  assert.equal(fin.metrics.netProfit.value, 11);
  assert.equal(fin.catalogMarginOverview[0].meets_50_target, true);
  assert.equal(fin.campaignProfitability[0].net_ad_return, 85);

  const disabled = buildFinanceSummary({ orders, orderItems, products, marketingSnapshots, expenses, paymentConfigured: false });
  assert.equal(disabled.metrics.grossRevenue.status, "unavailable");
  assert.equal(disabled.metrics.netProfit.status, "unavailable");
});

test("buildAnalyticsSummary computes funnel conversion, customer growth, and honest unavailable traffic status", () => {
  const analytics = buildAnalyticsSummary({
    orders: [
      { id: "o1", user_id: "u1", status: "paid", payment_reference: "pi_1", total: 50, created_at: "2026-12-01T10:00:00Z" },
      { id: "o2", user_id: "u1", status: "delivered", payment_reference: "pi_2", total: 40, created_at: "2026-12-02T10:00:00Z" },
    ],
    orderItems: [],
    customers: [{ id: "u1", created_at: "2026-12-01T09:00:00Z" }],
    checkoutSessions: [{ id: "cs1" }, { id: "cs2" }, { id: "cs3" }, { id: "cs4" }],
    marketingSnapshots: [],
    paymentConfigured: true,
    analyticsConfigured: false,
  });
  assert.equal(analytics.customerGrowth.repeatBuyers, 1);
  assert.equal(analytics.conversionPerformance.checkoutConversionRate, 50);
  assert.equal(analytics.websiteTraffic.status, "unavailable");
});

test("MetaMarketingClient handles OAuth state, encrypted storage, insight sync, and zero secret exposure", async () => {
  const storedStates = new Map();
  let savedConnection = null;
  let syncedRows = [];

  const meta = new MetaMarketingClient({
    appId: "meta-app-123",
    appSecret: "meta-secret-xyz",
    redirectUri: "https://zioncitytech10-glitch.github.io/COKITOMI.SHOP/marketing-callback.html?provider=meta",
    pixelId: "px_999",
    capiConfigured: true,
    encryptionKeySource: "test-encryption-key-material",
    supabase: {
      async saveOAuthState(s) { storedStates.set(s.nonce, s); },
      async consumeOAuthState({ nonce, provider, adminId }) {
        const s = storedStates.get(nonce);
        if (!s || s.provider !== provider || s.adminId !== adminId) return null;
        storedStates.delete(nonce);
        return s;
      },
      async upsertMarketingConnection(row) { savedConnection = row; return row; },
      async getMarketingConnection() { return savedConnection; },
      async upsertMarketingCampaignSnapshots(rows) { syncedRows = rows; return rows; },
    },
    fetchImpl: async (url) => {
      const u = String(url);
      if (u.includes("/oauth/access_token")) {
        return Response.json({ access_token: "meta_live_tok_secret", expires_in: 3600 });
      }
      if (u.includes("/me/adaccounts")) {
        return Response.json({ data: [{ id: "act_12345", account_id: "12345", name: "COKITOMI Ads", currency: "USD", business: { id: "biz_1", name: "COKITOMI Biz" } }] });
      }
      if (u.includes("/me/accounts")) {
        return Response.json({ data: [{ id: "pg_1", name: "COKITOMI Page", instagram_business_account: { id: "ig_1", username: "cokitomi.shop" } }] });
      }
      if (u.includes("/adspixels")) {
        return Response.json({ data: [{ id: "px_999", name: "COKITOMI Pixel" }] });
      }
      if (u.includes("/me/permissions")) {
        return Response.json({ data: [{ permission: "ads_read", status: "granted" }] });
      }
      if (u.includes("/me?")) {
        return Response.json({ id: "usr_1", name: "Admin" });
      }
      if (u.includes("/campaigns")) {
        return Response.json({ data: [{ id: "cmp_1", name: "Christmas Bears", effective_status: "ACTIVE" }] });
      }
      if (u.includes("/insights")) {
        return Response.json({
          data: [{
            campaign_id: "cmp_1",
            campaign_name: "Christmas Bears",
            spend: "25.00",
            impressions: "1000",
            reach: "800",
            clicks: "50",
            ctr: "5.0",
            cpc: "0.50",
            cpm: "25.00",
            actions: [{ action_type: "purchase", value: "4" }],
            action_values: [{ action_type: "purchase", value: "160.00" }],
            purchase_roas: [{ action_type: "omni_purchase", value: "6.4" }],
            date_start: "2026-12-06",
            date_stop: "2026-12-06",
          }],
        });
      }
      return Response.json({});
    },
  });

  const auth = await meta.buildAuthorizeUrl({ adminId: "11111111-1111-4111-8111-111111111111" });
  assert.ok(auth.authorizeUrl.startsWith("https://www.facebook.com/v21.0/dialog/oauth?"));

  const conn = await meta.exchangeCodeForToken({
    code: "meta_code_abc",
    state: auth.state,
    adminId: "11111111-1111-4111-8111-111111111111",
  });
  assert.equal(conn.connected, true);
  assert.equal(conn.assets.instagram_accounts[0].username, "cokitomi.shop");
  assert.ok(!JSON.stringify(conn).includes("meta_live_tok_secret"));
  assert.notEqual(savedConnection.access_token_ciphertext, "meta_live_tok_secret");

  const sync = await meta.syncCampaignInsights({ startDate: "2026-12-01", endDate: "2026-12-07" });
  assert.equal(sync.synced, 1);
  assert.equal(syncedRows[0].conversions, 4);
  assert.equal(syncedRows[0].conversion_value, 160);
  assert.equal(syncedRows[0].roas, 6.4);

  const status = await meta.getConnectionStatus();
  assert.equal(status.readOnlyMode, true);
  assert.equal(status.capiConfigured, true);
});

test("TikTokMarketingClient handles OAuth state, encrypted storage, integrated report sync, and unified comparison", async () => {
  const storedStates = new Map();
  let savedConnection = null;
  let syncedRows = [];

  const tiktok = new TikTokMarketingClient({
    appId: "tt-app-999",
    appSecret: "tt-secret-abc",
    redirectUri: "https://zioncitytech10-glitch.github.io/COKITOMI.SHOP/marketing-callback.html?provider=tiktok",
    pixelId: "tt_px_1",
    eventsApiConfigured: false,
    encryptionKeySource: "test-encryption-key-material",
    supabase: {
      async saveOAuthState(s) { storedStates.set(s.nonce, s); },
      async consumeOAuthState({ nonce, provider, adminId }) {
        const s = storedStates.get(nonce);
        if (!s || s.provider !== provider || s.adminId !== adminId) return null;
        storedStates.delete(nonce);
        return s;
      },
      async upsertMarketingConnection(row) { savedConnection = row; return row; },
      async getMarketingConnection() { return savedConnection; },
      async upsertMarketingCampaignSnapshots(rows) { syncedRows = rows; return rows; },
    },
    fetchImpl: async (url) => {
      const u = String(url);
      if (u.includes("oauth2/access_token")) {
        return Response.json({ code: 0, data: { access_token: "tt_live_secret_tok", advertiser_ids: ["777888"] } });
      }
      if (u.includes("oauth2/advertiser/get")) {
        return Response.json({ code: 0, data: { list: [{ advertiser_id: "777888", advertiser_name: "COKITOMI TikTok" }] } });
      }
      if (u.includes("pixel/list")) {
        return Response.json({ code: 0, data: { pixels: [{ pixel_id: "tt_px_1", pixel_name: "COKITOMI TT Pixel" }] } });
      }
      if (u.includes("campaign/get")) {
        return Response.json({ code: 0, data: { list: [{ campaign_id: "tt_cmp_1", campaign_name: "Valentines Spark", operation_status: "ENABLE" }] } });
      }
      if (u.includes("report/integrated/get")) {
        return Response.json({
          code: 0,
          data: {
            list: [{
              dimensions: { campaign_id: "tt_cmp_1", stat_time_day: "2026-12-06 00:00:00" },
              metrics: {
                campaign_name: "Valentines Spark",
                spend: "30.00",
                impressions: "2000",
                clicks: "80",
                ctr: "4.0",
                cpc: "0.375",
                cpm: "15.0",
                video_views: "1500",
                conversion: "3",
                total_complete_payment_value: "120.00",
                complete_payment_roas: "4.0",
              },
            }],
          },
        });
      }
      return Response.json({ code: 0, data: {} });
    },
  });

  const auth = await tiktok.buildAuthorizeUrl({ adminId: "11111111-1111-4111-8111-111111111111" });
  assert.ok(auth.authorizeUrl.startsWith("https://business-api.tiktok.com/portal/auth?"));

  const conn = await tiktok.exchangeCodeForToken({
    authCode: "tt_auth_123",
    state: auth.state,
    adminId: "11111111-1111-4111-8111-111111111111",
  });
  assert.equal(conn.connected, true);
  assert.ok(!JSON.stringify(conn).includes("tt_live_secret_tok"));

  const sync = await tiktok.syncCampaignInsights({ startDate: "2026-12-01", endDate: "2026-12-07" });
  assert.equal(sync.synced, 1);
  assert.equal(syncedRows[0].video_views, 1500);
  assert.equal(syncedRows[0].roas, 4);

  const unified = buildUnifiedMarketingSummary({ snapshots: syncedRows });
  assert.equal(unified.combined.spend, 30);
  assert.equal(unified.combined.attributed_revenue, 120);
  assert.equal(unified.combined.roas, 4);
});
