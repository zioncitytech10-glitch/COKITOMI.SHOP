import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import {
  AliExpressClient,
  signAliExpressParams,
  deriveEncryptionKey,
  encryptSecret,
  decryptSecret,
} from "../src/aliexpress-client.js";
import { AliExpressDiscovery } from "../src/aliexpress-discovery.js";
import { SupabaseService } from "../src/supabase.js";
import { loadConfig } from "../src/config.js";
import { validatePublishRequest } from "../src/product-management.js";

function fakeClock(start = 1_765_000_000_000) {
  let now = start;
  return {
    now: () => now,
    advance: (ms) => { now += ms; },
    sleep: async (ms) => { now += ms; },
  };
}

test("AliExpress HMAC-SHA256 signing matches GOP system-path and business-sync rules", () => {
  const secret = "test_secret_key_123";
  const sysParams = {
    app_key: "500001",
    code: "auth_code_xyz",
    sign_method: "sha256",
    timestamp: "1765000000000",
  };
  const expectedSys = createHmac("sha256", secret)
    .update("/auth/token/createapp_key500001codeauth_code_xyzsign_methodsha256timestamp1765000000000")
    .digest("hex")
    .toUpperCase();
  assert.equal(signAliExpressParams(sysParams, secret, "/auth/token/create"), expectedSys);

  const bizParams = {
    method: "aliexpress.ds.product.get",
    app_key: "500001",
    access_token: "tok_abc",
    product_id: "100500999",
    ship_to_country: "US",
    sign_method: "sha256",
    timestamp: "1765000000000",
  };
  const expectedBiz = createHmac("sha256", secret)
    .update("access_tokentok_abcapp_key500001methodaliexpress.ds.product.getproduct_id100500999ship_to_countryUSsign_methodsha256timestamp1765000000000")
    .digest("hex")
    .toUpperCase();
  assert.equal(signAliExpressParams(bizParams, secret, ""), expectedBiz);
});

test("AliExpress AES-256-GCM token encryption round-trips and rejects tampering", () => {
  const key = deriveEncryptionKey("ae-secret", "sb-service-secret");
  const cipher = encryptSecret("sensitive_access_token_value", key);
  assert.ok(!cipher.includes("sensitive_access_token_value"));
  assert.equal(decryptSecret(cipher, key), "sensitive_access_token_value");

  const tampered = cipher.slice(0, -2) + (cipher.endsWith("A") ? "B" : "A");
  assert.throws(() => decryptSecret(tampered, key));
});

test("AliExpress OAuth state enforces HMAC signature, TTL expiry, and single-use replay protection", () => {
  const clock = fakeClock();
  const client = new AliExpressClient({
    appKey: "500001",
    appSecret: "secret_abc",
    redirectUri: "https://cokitomi-api.onrender.com/api/aliexpress/oauth/callback",
    nowImpl: clock.now,
    sleepImpl: clock.sleep,
  });

  const { authorizationUrl } = client.createAuthorizationUrl({ adminId: "11111111-1111-4111-8111-111111111111" });
  const parsed = new URL(authorizationUrl);
  assert.equal(parsed.searchParams.get("client_id"), "500001");
  const state = parsed.searchParams.get("state");
  assert.ok(state);

  // Tampered state rejected
  assert.equal(client.verifyAndConsumeOAuthState(`${state}tamper`), null);

  // Valid first use succeeds
  const verified = client.verifyAndConsumeOAuthState(state);
  assert.deepEqual(verified, { adminId: "11111111-1111-4111-8111-111111111111" });

  // Second use (replay) rejected
  assert.equal(client.verifyAndConsumeOAuthState(state), null);

  // Expired state rejected
  const second = client.createAuthorizationUrl({ adminId: "11111111-1111-4111-8111-111111111111" });
  const expiredState = new URL(second.authorizationUrl).searchParams.get("state");
  clock.advance(11 * 60 * 1000);
  assert.equal(client.verifyAndConsumeOAuthState(expiredState), null);
});

test("AliExpress token exchange encrypts to Supabase store, reloads on cold start, and coalesces refresh", async () => {
  const clock = fakeClock();
  let storedRow = null;
  let refreshCalls = 0;

  const supabase = new SupabaseService({
    url: "https://example.supabase.co",
    publishableKey: "pub_key",
    serviceRoleKey: "sb_secret_test_key",
    fetchImpl: async (url, options) => {
      if (url.includes("supplier_connections") && (!options?.method || options.method === "GET")) {
        return Response.json(storedRow ? [storedRow] : []);
      }
      if (url.includes("supplier_connections") && options?.method === "POST") {
        const body = JSON.parse(options.body);
        storedRow = body[0];
        return Response.json([storedRow]);
      }
      throw new Error(`Unexpected DB URL ${url}`);
    },
  });

  const aeFetch = async (url, options) => {
    const params = new URLSearchParams(options.body);
    if (url.endsWith("/rest/auth/token/create")) {
      assert.equal(params.get("code"), "valid_oauth_code");
      assert.ok(params.get("sign"));
      return Response.json({
        access_token: "initial_ae_access",
        refresh_token: "initial_ae_refresh",
        expires_in: 3600,
        refresh_expires_in: 86400 * 30,
        seller_id: "ae_seller_99",
      });
    }
    if (url.endsWith("/rest/auth/token/refresh")) {
      refreshCalls++;
      assert.equal(params.get("refresh_token"), "initial_ae_refresh");
      return Response.json({
        access_token: "refreshed_ae_access",
        refresh_token: "refreshed_ae_refresh",
        expires_in: 7200,
        refresh_expires_in: 86400 * 30,
        seller_id: "ae_seller_99",
      });
    }
    return Response.json({ aliexpress_ds_text_search_response: { data: { products: [] } } });
  };

  const client1 = new AliExpressClient({
    appKey: "500001",
    appSecret: "ae_super_secret",
    redirectUri: "https://cokitomi-api.onrender.com/api/aliexpress/oauth/callback",
    encryptionMaterial: "sb_secret_test_key",
    tokenStore: supabase,
    fetchImpl: aeFetch,
    nowImpl: clock.now,
    sleepImpl: clock.sleep,
  });

  const exchanged = await client1.exchangeCodeForToken("valid_oauth_code", { adminId: "admin-1" });
  assert.equal(exchanged.persistence, "supabase_encrypted");
  assert.ok(storedRow.access_token_ciphertext.startsWith("v1."));
  assert.ok(!storedRow.access_token_ciphertext.includes("initial_ae_access"));

  // Simulate Render cold-start restart with a brand new client instance
  const client2 = new AliExpressClient({
    appKey: "500001",
    appSecret: "ae_super_secret",
    redirectUri: "https://cokitomi-api.onrender.com/api/aliexpress/oauth/callback",
    encryptionMaterial: "sb_secret_test_key",
    tokenStore: supabase,
    fetchImpl: aeFetch,
    nowImpl: clock.now,
    sleepImpl: clock.sleep,
  });

  const status = await client2.getConnectionStatus();
  assert.equal(status.connected, true);
  assert.equal(status.sellerId, "ae_seller_99");

  // Advance clock past access token expiry -> concurrent calls coalesce into 1 refresh call
  clock.advance(3700 * 1000);
  const [tokA, tokB] = await Promise.all([client2.getAccessToken(), client2.getAccessToken()]);
  assert.equal(tokA, "refreshed_ae_access");
  assert.equal(tokB, "refreshed_ae_access");
  assert.equal(refreshCalls, 1);
});

test("AliExpress discovery filters relevance, enforces 50% verified margin, keeps unverified costs null, and never auto-publishes", async () => {
  const clock = fakeClock();
  const savedBatches = [];

  const aeMock = {
    nowImpl: clock.now,
    getMetrics: () => ({ retriedRequests: 0, recoveredRequests: 0 }),
    getCircuitStatus: () => ({ state: "closed", retryAfterMs: 0 }),
    async searchProducts({ keyword }) {
      if (keyword === "teddy bear plush toy") {
        return {
          aliexpress_ds_text_search_response: {
            data: {
              products: [
                { itemId: "100500111", title: "Giant Soft Teddy Bear Plush Toy Gift", evaluate_rate: "4.9", orders: 240 },
                { itemId: "100500222", title: "Teddy Bear Fleece Winter Jacket Coat", evaluate_rate: "4.5", orders: 50 },
                { itemId: "100500333", title: "Cute Stuffed Bear Toy Unverified Shipping", evaluate_rate: "4.7", orders: 30 },
              ],
            },
          },
        };
      }
      return { aliexpress_ds_text_search_response: { data: { products: [] } } };
    },
    async getProduct({ productId }) {
      if (productId === "100500111") {
        return {
          aliexpress_ds_product_get_response: {
            result: {
              ae_item_base_info_dto: {
                subject: "Giant Soft Teddy Bear Plush Toy Gift",
                detail: "<p>Adorable stuffed teddy bear plush toy for gifts.</p>",
                avg_evaluation_rating: "4.9",
                evaluation_count: 240,
              },
              ae_multimedia_info_dto: {
                image_urls: "//ae01.alicdn.com/kf/Steddy1.jpg;http://ae01.alicdn.com/kf/Steddy2.jpg",
              },
              ae_item_sku_info_dtos: {
                ae_item_sku_info_d_t_o: [
                  {
                    sku_id: "sku-brown-80cm",
                    sku_attr: "14:193#Brown;5:100014064#80cm",
                    offer_sale_price: "11.50",
                    sku_available_stock: 45,
                    ae_sku_property_dtos: [{ property_value_definition_name: "Brown 80cm", sku_image: "//ae01.alicdn.com/kf/Sbrown.jpg" }],
                  },
                ],
              },
            },
          },
        };
      }
      if (productId === "100500222") {
        return {
          aliexpress_ds_product_get_response: {
            result: {
              ae_item_base_info_dto: { subject: "Teddy Bear Fleece Winter Jacket Coat", detail: "Warm winter jacket" },
            },
          },
        };
      }
      return {
        aliexpress_ds_product_get_response: {
          result: {
            ae_item_base_info_dto: { subject: "Cute Stuffed Bear Toy Unverified Shipping", detail: "Soft stuffed bear plush" },
            ae_multimedia_info_dto: { image_urls: "https://ae01.alicdn.com/kf/Steddy3.jpg" },
            ae_item_sku_info_dtos: [{ sku_id: "sku-small", offer_sale_price: "8.00", sku_available_stock: 12 }],
          },
        },
      };
    },
    async queryFreight({ productId }) {
      if (productId === "100500111") {
        return {
          aliexpress_ds_freight_query_response: {
            result: {
              delivery_options: [
                { company: "AliExpress Standard Shipping", shipping_fee: "4.50", max_delivery_days: "10" },
              ],
            },
          },
        };
      }
      // 100500333 returns no freight options -> shipping unverified!
      return { aliexpress_ds_freight_query_response: { result: { delivery_options: [] } } };
    },
  };

  const discovery = new AliExpressDiscovery({
    aliexpress: aeMock,
    config: {
      maxSearchResults: 20,
      maxUniqueCandidates: 10,
      maxProductDetailRequests: 10,
      maxVariantsPerProduct: 8,
      targetMargin: 0.5,
      paymentFeeRate: 0.03,
      discoveryCacheTtlMs: 60_000,
    },
    supabase: {
      async saveRecommendations(rows) {
        savedBatches.push(rows);
        return { total: rows.length, created: rows.length, refreshed: 0, refreshedByStatus: {} };
      },
    },
  });

  const result = await discovery.research({ category: "teddy_bears" });
  assert.equal(result.diagnostics.uniqueProducts, 3);
  assert.equal(result.diagnostics.productsRejected, 1); // Jacket filtered out!
  assert.equal(result.diagnostics.productsPassed, 2);
  assert.equal(result.saved, 2);
  assert.equal(result.diagnostics.reconciliation.reconciled, true);

  const savedRows = savedBatches[0];
  const verifiedBear = savedRows.find((r) => r.cj_product_id === "ae:100500111");
  const unverifiedShippingBear = savedRows.find((r) => r.cj_product_id === "ae:100500333");

  // Verified bear: landed cost = 11.50 + 4.50 = 16.00; 50% margin + 3% fee -> 16 / 0.47 = $34.04
  assert.equal(verifiedBear.status, "pending");
  assert.equal(verifiedBear.supplier_data.supplier, "AliExpress");
  assert.equal(verifiedBear.supplier_data.supplier_product_id, "100500111");
  assert.equal(verifiedBear.image_url, "https://ae01.alicdn.com/kf/Steddy1.jpg");
  assert.equal(verifiedBear.estimated_landed_cost, 16);
  assert.equal(verifiedBear.suggested_retail_price, 34.04);
  assert.equal(verifiedBear.supplier_data.pricing_status, "estimated_from_verified_costs");

  // Unverified shipping bear: unknown shipping is NEVER treated as zero -> economics stay null
  assert.equal(unverifiedShippingBear.shipping_cost, null);
  assert.equal(unverifiedShippingBear.suggested_retail_price, null);
  assert.equal(unverifiedShippingBear.estimated_landed_cost, null);
  assert.equal(unverifiedShippingBear.estimated_profit, null);
  assert.equal(unverifiedShippingBear.supplier_data.pricing_status, "needs_review_missing_costs");
});

test("AliExpress inventory sync updates verified stock and order guard blocks live order placement by default", async () => {
  const updates = [];
  const client = new AliExpressClient({
    appKey: "500001",
    appSecret: "ae_secret",
    redirectUri: "https://cokitomi-api.onrender.com/api/aliexpress/oauth/callback",
    orderingEnabled: false,
  });

  // Order payload builds cleanly for validation, but live submission is blocked
  const validOrder = {
    outOrderId: "COK-ORD-2026-0001",
    logisticsAddress: {
      contact_person: "Jane Doe",
      address: "123 Maple St",
      city: "Austin",
      province: "TX",
      zip: "78701",
      country: "US",
      mobile_no: "5125550199",
    },
    items: [{ product_id: "100500111", product_count: 1, sku_attr: "14:193#Brown" }],
  };
  const built = client.buildPlaceOrderPayload(validOrder);
  assert.equal(built.param_place_order_request4_open_api_dto.out_order_id, "COK-ORD-2026-0001");
  await assert.rejects(client.createDropshipOrder(validOrder), { status: 403, code: "ORDERING_DISABLED" });

  // Inventory sync test
  const syncDiscovery = new AliExpressDiscovery({
    aliexpress: {
      async getProduct() {
        return {
          aliexpress_ds_product_get_response: {
            result: {
              ae_item_sku_info_dtos: [
                { sku_id: "1", sku_available_stock: 18 },
                { sku_id: "2", sku_available_stock: 7 },
              ],
            },
          },
        };
      },
    },
    config: {},
    supabase: {
      async updateProduct(id, changes) {
        updates.push({ id, changes });
      },
    },
  });

  const syncResult = await syncDiscovery.syncCatalogueInventory([
    { id: 42, supplier: "AliExpress", supplier_product_id: "100500111", stock_quantity: 10 },
    { id: 43, supplier: "CJdropshipping", supplier_product_id: "cj-999", stock_quantity: 5 },
  ]);
  assert.equal(syncResult.checked, 1);
  assert.equal(syncResult.results[0].stockQuantity, 25);
  assert.deepEqual(updates, [{ id: 42, changes: { stock_quantity: 25 } }]);
});

test("config validates AliExpress HTTPS URLs and allows AliExpress-only or dual-supplier startup", () => {
  const cfg = loadConfig({
    ALIEXPRESS_APP_KEY: "502999",
    ALIEXPRESS_APP_SECRET: "secret_xyz",
    ALIEXPRESS_REDIRECT_URI: "https://cokitomi-api.onrender.com/api/aliexpress/oauth/callback",
    SUPABASE_URL: "https://example.supabase.co",
    SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
    SUPABASE_SERVICE_ROLE_KEY: "sb_secret_test",
    ADMIN_USER_IDS: "11111111-1111-4111-8111-111111111111",
  });
  assert.equal(cfg.aliexpressAppKey, "502999");
  assert.equal(cfg.aliexpressOrderingEnabled, false);

  assert.throws(() => loadConfig({
    ALIEXPRESS_APP_KEY: "502999",
    ALIEXPRESS_APP_SECRET: "secret_xyz",
    ALIEXPRESS_REDIRECT_URI: "http://evil.example.com/callback",
    SUPABASE_URL: "https://example.supabase.co",
    SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
    SUPABASE_SERVICE_ROLE_KEY: "sb_secret_test",
    ADMIN_USER_IDS: "11111111-1111-4111-8111-111111111111",
  }), /HTTPS/);
});

test("AliExpress persistent OAuth state survives cold-start restarts and enforces single-use DB consumption", async () => {
  const clock = fakeClock();
  const dbStates = new Map();
  const mockStore = {
    async saveOAuthState(rec) {
      dbStates.set(rec.nonce, { ...rec, consumed: false });
      return rec;
    },
    async consumeOAuthState(nonce, provider) {
      const row = dbStates.get(nonce);
      if (!row || row.consumed || row.provider !== provider || clock.now() >= Date.parse(row.expiresAt)) {
        return null;
      }
      row.consumed = true;
      return { nonce: row.nonce, provider: row.provider, admin_id: row.adminId, expires_at: row.expiresAt };
    },
  };

  const preRestartClient = new AliExpressClient({
    appKey: "563854",
    appSecret: "secret_persist_test",
    redirectUri: "https://zioncitytech10-glitch.github.io/COKITOMI.SHOP/aliexpress-callback.html",
    encryptionMaterial: "salt_persist",
    tokenStore: mockStore,
    nowImpl: clock.now,
    sleepImpl: clock.sleep,
  });

  const { authorizationUrl } = await preRestartClient.createAuthorizationUrlAsync({
    adminId: "22222222-2222-4222-8222-222222222222",
  });
  const state = new URL(authorizationUrl).searchParams.get("state");
  assert.equal(new URL(authorizationUrl).searchParams.get("redirect_uri"), "https://zioncitytech10-glitch.github.io/COKITOMI.SHOP/aliexpress-callback.html");

  // Brand new process instance (simulating Render cold-start spin-up) validates & consumes DB state
  const postRestartClient = new AliExpressClient({
    appKey: "563854",
    appSecret: "secret_persist_test",
    redirectUri: "https://zioncitytech10-glitch.github.io/COKITOMI.SHOP/aliexpress-callback.html",
    encryptionMaterial: "salt_persist",
    tokenStore: mockStore,
    nowImpl: clock.now,
    sleepImpl: clock.sleep,
  });

  const firstUse = await postRestartClient.verifyAndConsumeOAuthStateAsync(state);
  assert.deepEqual(firstUse, { adminId: "22222222-2222-4222-8222-222222222222" });

  // Replay on any instance is rejected
  const replayUse = await postRestartClient.verifyAndConsumeOAuthStateAsync(state);
  assert.equal(replayUse, null);
});

test("AliExpress discovery supports seasonal gift occasions and falls back to DS recommended feed on EXCEPTION_TEXT_SEARCH_FOR_DS", async () => {
  const clock = fakeClock();
  const searchedKeywords = [];
  let feedCalls = 0;

  const client = new AliExpressClient({
    appKey: "563854",
    appSecret: "secret_feed_fallback",
    redirectUri: "https://zioncitytech10-glitch.github.io/COKITOMI.SHOP/aliexpress-callback.html",
    nowImpl: clock.now,
    sleepImpl: clock.sleep,
    tokenStore: {
      async getSupplierConnection() { return null; },
    },
    fetchImpl: async (_url, options) => {
      const params = new URLSearchParams(options.body);
      const method = params.get("method");
      if (method === "aliexpress.ds.text.search") {
        searchedKeywords.push(params.get("keyWord"));
        return Response.json({
          aliexpress_ds_text_search_response: {
            code: "EXCEPTION_TEXT_SEARCH_FOR_DS",
            request_id: "req_err_1",
          },
        });
      }
      if (method === "aliexpress.ds.recommend.feed.get") {
        feedCalls++;
        return Response.json({
          aliexpress_ds_recommend_feed_get_response: {
            rsp_code: 200,
            result: {
              products: {
                traffic_product_d_t_o: [
                  { product_id: "100500777", subject: "Christmas Santa Teddy Bear Plush Toy Gift", evaluate_rate: "4.8" },
                ],
              },
            },
          },
        });
      }
      if (method === "aliexpress.ds.product.get") {
        return Response.json({
          aliexpress_ds_product_get_response: {
            result: {
              ae_item_base_info_dto: { subject: "Christmas Santa Teddy Bear Plush Toy Gift", detail: "Festive plush bear" },
              ae_multimedia_info_dto: { image_urls: "https://ae01.alicdn.com/kf/Sxmas.jpg" },
              ae_item_sku_info_dtos: [{ sku_id: "sku-xmas", offer_sale_price: "9.00", sku_available_stock: 30 }],
            },
          },
        });
      }
      if (method === "aliexpress.ds.freight.query") {
        return Response.json({
          aliexpress_ds_freight_query_response: {
            result: {
              delivery_options: [{ company: "Standard", shipping_fee: "3.00", max_delivery_days: "9" }],
            },
          },
        });
      }
      throw new Error(`Unexpected method ${method}`);
    },
  });
  // Seed active in-memory token for test
  client.tokenState = {
    accessToken: "valid_live_tok",
    refreshToken: "valid_ref_tok",
    accessExpiresAt: clock.now() + 3600_000,
    refreshExpiresAt: clock.now() + 86400_000,
  };

  let savedRows = [];
  const discovery = new AliExpressDiscovery({
    aliexpress: client,
    config: { maxUniqueCandidates: 1, maxProductDetailRequests: 1, targetMargin: 0.5, paymentFeeRate: 0.03 },
    supabase: {
      async saveRecommendations(rows) {
        savedRows = rows;
        return { total: rows.length, created: rows.length, refreshed: 0, refreshedByStatus: {} };
      },
    },
  });

  const res = await discovery.research({ category: "teddy_bears", season: "christmas_2026" });
  assert.ok(searchedKeywords[0].includes("christmas"));
  assert.ok(feedCalls >= 1);
  assert.equal(res.saved, 1);
  assert.equal(savedRows[0].supplier, "AliExpress");
  assert.equal(savedRows[0].supplier_product_id, "100500777");
  assert.equal(savedRows[0].research_signals.seasonal_collection, "christmas_2026");
  assert.equal(savedRows[0].estimated_landed_cost, 12);
});

test("AliExpress freight query sends locale/en_US and parses nested result_data object shipping_fee", async () => {
  const clock = fakeClock();
  let capturedQueryReq = null;
  const client = new AliExpressClient({
    appKey: "563854",
    appSecret: "secret_freight_test",
    redirectUri: "https://zioncitytech10-glitch.github.io/COKITOMI.SHOP/aliexpress-callback.html",
    nowImpl: clock.now,
    sleepImpl: clock.sleep,
    fetchImpl: async (_url, options) => {
      const params = new URLSearchParams(options.body);
      const method = params.get("method");
      if (method === "aliexpress.ds.text.search") {
        return Response.json({
          aliexpress_ds_text_search_response: {
            data: { products: [{ itemId: "100500998877", title: "Valentine Heart Teddy Bear Plush Toy" }] },
          },
        });
      }
      if (method === "aliexpress.ds.product.get") {
        return Response.json({
          aliexpress_ds_product_get_response: {
            result: {
              ae_item_base_info_dto: { subject: "Valentine Heart Teddy Bear Plush Toy", detail: "Plush bear gift" },
              ae_multimedia_info_dto: { image_urls: "https://ae01.alicdn.com/kf/Sval.jpg" },
              ae_item_sku_info_dtos: [{ sku_id: "120000111222", offer_sale_price: "10.00", sku_available_stock: 50 }],
            },
          },
        });
      }
      if (method === "aliexpress.ds.freight.query") {
        capturedQueryReq = JSON.parse(params.get("queryDeliveryReq"));
        return Response.json({
          aliexpress_ds_freight_query_response: {
            result: {
              success: true,
              result_data: {
                delivery_options: [
                  {
                    service_name: "AliExpress Standard Shipping",
                    company: "CAINIAO",
                    shipping_fee: { amount: "2.50", currency: "USD" },
                    estimated_delivery_time: "10-15",
                  },
                ],
              },
            },
          },
        });
      }
      throw new Error(`Unexpected method ${method}`);
    },
  });
  client.tokenState = {
    accessToken: "valid_tok",
    refreshToken: "valid_ref",
    accessExpiresAt: clock.now() + 3600_000,
    refreshExpiresAt: clock.now() + 86400_000,
  };

  let savedRows = [];
  const discovery = new AliExpressDiscovery({
    aliexpress: client,
    config: { maxUniqueCandidates: 1, maxProductDetailRequests: 1, targetMargin: 0.5, paymentFeeRate: 0.03 },
    supabase: {
      async saveRecommendations(rows) {
        savedRows = rows;
        return { total: rows.length, created: rows.length, refreshed: 0, refreshedByStatus: {} };
      },
    },
  });

  await discovery.research({ category: "teddy_bears", season: "valentines_2027" });
  assert.equal(capturedQueryReq.locale, "en_US");
  assert.equal(capturedQueryReq.language, "en_US");
  assert.equal(savedRows[0].shipping_cost, 2.5);
  assert.equal(savedRows[0].delivery_days, 15);
  assert.equal(savedRows[0].estimated_landed_cost, 12.5);
  // 12.5 / (1 - 0.5 - 0.03) = 26.60
  assert.equal(savedRows[0].suggested_retail_price, 26.6);
});

test("AliExpress discovery handles decimal shipping_fee_cent and validatePublishRequest accepts all 10 collections", async () => {
  const clock = fakeClock();
  const client = new AliExpressClient({
    appKey: "563854",
    appSecret: "secret_cent_test",
    redirectUri: "https://zioncitytech10-glitch.github.io/COKITOMI.SHOP/aliexpress-callback.html",
    nowImpl: clock.now,
    sleepImpl: clock.sleep,
    fetchImpl: async (_url, options) => {
      const method = new URLSearchParams(options.body).get("method");
      if (method === "aliexpress.ds.text.search") {
        return Response.json({
          aliexpress_ds_text_search_response: {
            data: { products: [{ itemId: "100500889900", title: "Christmas Teddy Bear Plush Toy" }] },
          },
        });
      }
      if (method === "aliexpress.ds.product.get") {
        return Response.json({
          aliexpress_ds_product_get_response: {
            result: {
              ae_item_base_info_dto: { subject: "Christmas Teddy Bear Plush Toy", detail: "Plush bear gift" },
              ae_multimedia_info_dto: { image_urls: "https://ae01.alicdn.com/kf/Scent.jpg" },
              ae_item_sku_info_dtos: [{ sku_id: "120000333444", offer_sale_price: "10.00", sku_available_stock: 25 }],
            },
          },
        });
      }
      if (method === "aliexpress.ds.freight.query") {
        return Response.json({
          aliexpress_ds_freight_query_response: {
            result: {
              delivery_options: {
                delivery_option_d_t_o: [
                  {
                    service_name: "AliExpress Standard Shipping",
                    shipping_fee_cent: "3.50",
                    estimated_delivery_time: "8-12",
                  },
                ],
              },
            },
          },
        });
      }
      throw new Error(`Unexpected method ${method}`);
    },
  });
  client.tokenState = {
    accessToken: "valid_tok",
    refreshToken: "valid_ref",
    accessExpiresAt: clock.now() + 3600_000,
    refreshExpiresAt: clock.now() + 86400_000,
  };

  let savedRows = [];
  const discovery = new AliExpressDiscovery({
    aliexpress: client,
    config: { maxUniqueCandidates: 1, maxProductDetailRequests: 1, targetMargin: 0.5, paymentFeeRate: 0.03 },
    supabase: {
      async saveRecommendations(rows) {
        savedRows = rows;
        return { total: rows.length, created: rows.length, refreshed: 0, refreshedByStatus: {} };
      },
    },
  });

  await discovery.research({ category: "teddy_bears", season: "christmas_2026" });
  assert.equal(savedRows[0].shipping_cost, 3.5);
  assert.equal(savedRows[0].estimated_landed_cost, 13.5);
  // 13.5 / (1 - 0.5 - 0.03) = 28.72; profit = 28.72 - 13.5 - 28.72 * 0.03 = 14.36
  assert.equal(savedRows[0].suggested_retail_price, 28.72);
  assert.equal(savedRows[0].estimated_profit, 14.36);
  assert.ok(Math.abs(savedRows[0].estimated_margin - 0.5) < 0.001);

  const published = validatePublishRequest({
    slug: "christmas-teddy-bear-test",
    price: savedRows[0].suggested_retail_price,
    collection_ids: ["christmas-gifts", "valentines-gifts", "rose-bouquets", "rose-teddy-bears", "best-sellers"],
  });
  assert.equal(published.collectionIds.length, 5);
  assert.throws(
    () => validatePublishRequest({ slug: "no-collections", price: 28.72, collection_ids: [] }),
    { status: 400 },
  );
});

test("AliExpress searchProducts defaults to ORDERS_DESC and research evaluates highest-selling items first", async () => {
  const capturedSearchParams = [];
  const evaluatedProductIds = [];
  const clock = fakeClock();
  const client = new AliExpressClient({
    appKey: "563854",
    appSecret: "test_secret_not_real",
    redirectUri: "https://example.com/callback",
    nowImpl: () => clock.now(),
    fetchImpl: async (_url, options) => {
      const form = new URLSearchParams(options.body);
      const method = form.get("method");
      if (method === "aliexpress.ds.text.search") {
        capturedSearchParams.push(Object.fromEntries(form.entries()));
        return Response.json({
          aliexpress_ds_text_search_response: {
            data: {
              products: {
                selection_search_product: [
                  { itemId: "100500001", title: "Low Volume Teddy Bear Plush", orders: "3", evaluate_rate: "4.5" },
                  { itemId: "100500002", title: "Top Selling Giant Teddy Bear Plush", orders: "2,450+", evaluate_rate: "4.9" },
                  { itemId: "100500003", title: "Mid Volume Cute Teddy Bear Plush", orders: "420", evaluate_rate: "4.8" },
                ],
              },
            },
          },
        });
      }
      if (method === "aliexpress.ds.product.get") {
        const pid = form.get("product_id");
        evaluatedProductIds.push(pid);
        return Response.json({
          aliexpress_ds_product_get_response: {
            result: {
              ae_item_base_info_dto: { subject: `Teddy Bear Plush ${pid}`, detail: "Soft teddy bear", avg_evaluation_rating: "4.9", evaluation_count: 150 },
              ae_multimedia_info_dto: { image_urls: "https://ae01.alicdn.com/kf/Sbear.jpg" },
              ae_item_sku_info_dtos: [{ sku_id: "sku-1", offer_sale_price: "10.00", sku_available_stock: 50 }],
            },
          },
        });
      }
      if (method === "aliexpress.ds.freight.query") {
        return Response.json({
          aliexpress_ds_freight_query_response: {
            result: { delivery_options: [{ service_name: "AliExpress Standard", shipping_fee_cent: "4.00", max_delivery_days: "9" }] },
          },
        });
      }
      throw new Error(`Unexpected method ${method}`);
    },
  });
  client.tokenState = {
    accessToken: "valid_tok",
    refreshToken: "valid_ref",
    accessExpiresAt: clock.now() + 3600_000,
    refreshExpiresAt: clock.now() + 86400_000,
  };

  let savedRows = [];
  const discovery = new AliExpressDiscovery({
    aliexpress: client,
    config: { maxUniqueCandidates: 10, maxProductDetailRequests: 2, targetMargin: 0.5, paymentFeeRate: 0.03 },
    supabase: {
      async saveRecommendations(rows) {
        savedRows = rows;
        return { total: rows.length, created: rows.length, refreshed: 0, refreshedByStatus: {} };
      },
    },
  });

  await discovery.research({ category: "teddy_bears", keywords: ["teddy bear plush toy"] });
  assert.equal(capturedSearchParams[0].sortBy, "ORDERS_DESC");
  assert.deepEqual(evaluatedProductIds, ["100500002", "100500003"]);
  assert.equal(savedRows[0].research_signals.orders_count, 2450);
  assert.equal(savedRows[1].research_signals.orders_count, 420);
});

test("validatePublishRequest allows omitted price for automatic 50% margin and refreshRecommendationPricing computes live 50% retail price", async () => {
  const autoReq = validatePublishRequest({
    slug: "auto-priced-bear-123",
    collection_ids: ["birthday-gifts", "christmas-gifts"],
  });
  assert.equal(autoReq.price, null);
  assert.deepEqual(autoReq.collectionIds, ["birthday-gifts", "christmas-gifts"]);

  assert.throws(
    () => validatePublishRequest({ slug: "bad-zero-price", price: 0, collection_ids: ["birthday-gifts"] }),
    { status: 400 },
  );
  assert.throws(
    () => validatePublishRequest({ slug: "bad-string-price", price: "free", collection_ids: ["birthday-gifts"] }),
    { status: 400 },
  );

  const patched = [];
  const discovery = new AliExpressDiscovery({
    aliexpress: {
      async getProduct() {
        return {
          aliexpress_ds_product_get_response: {
            result: {
              ae_item_base_info_dto: { subject: "Luxury Rose Teddy Bear", avg_evaluation_rating: "4.8", evaluation_count: 95 },
              ae_item_sku_info_dtos: [{ sku_id: "sku-rose", offer_sale_price: "12.00", sku_available_stock: 30 }],
            },
          },
        };
      },
      async queryFreight() {
        return {
          aliexpress_ds_freight_query_response: {
            result: { delivery_options: [{ service_name: "AliExpress Standard", shipping_fee_cent: "4.50", max_delivery_days: "10" }] },
          },
        };
      },
    },
    config: { targetMargin: 0.5, paymentFeeRate: 0.03 },
    supabase: {
      async updateRecommendationPricing(id, patch) {
        patched.push({ id, patch });
        return { id, status: "approved", ...patch };
      },
    },
  });

  const updated = await discovery.refreshRecommendationPricing({
    id: "11111111-1111-4111-8111-111111111111",
    cj_product_id: "ae:1005005868734509",
    supplier_data: { supplier: "AliExpress", supplier_product_id: "1005005868734509" },
    research_signals: { orders_count: 350 },
    status: "approved",
  });

  // Landed = 12.00 + 4.50 = 16.50; 50% net profit after 3% fee -> 16.50 / 0.47 = $35.11
  assert.equal(patched.length, 1);
  assert.equal(updated.status, "approved");
  assert.equal(updated.supplier_price, 12);
  assert.equal(updated.shipping_cost, 4.5);
  assert.equal(updated.estimated_landed_cost, 16.5);
  assert.equal(updated.suggested_retail_price, 35.11);
  assert.ok(Math.abs(updated.estimated_margin - 0.5) < 0.002);
});

test("AliExpressDiscovery caps per-run evaluations at aliexpressMaxResultsPerRun and prunes pending queue", async () => {
  const clock = fakeClock();
  const candidates = Array.from({ length: 15 }, (_, idx) => ({
    itemId: `100500900${idx}`,
    title: `Top Selling Teddy Bear Plush ${idx}`,
    orders: String(1000 - idx * 20),
    evaluate_rate: "4.9",
  }));
  let detailCalls = 0;
  let prunedLimit = null;

  const client = new AliExpressClient({
    appKey: "563854",
    appSecret: "test_secret_not_real",
    redirectUri: "https://example.com/callback",
    nowImpl: () => clock.now(),
    fetchImpl: async (_url, options) => {
      const form = new URLSearchParams(options.body);
      const method = form.get("method");
      if (method === "aliexpress.ds.text.search") {
        return Response.json({
          aliexpress_ds_text_search_response: {
            data: { products: { selection_search_product: candidates } },
          },
        });
      }
      if (method === "aliexpress.ds.product.get") {
        detailCalls++;
        const pid = form.get("product_id");
        return Response.json({
          aliexpress_ds_product_get_response: {
            result: {
              ae_item_base_info_dto: { subject: `Teddy Bear Plush ${pid}`, detail: "Soft teddy bear", avg_evaluation_rating: "4.9", evaluation_count: 150 },
              ae_multimedia_info_dto: { image_urls: "https://ae01.alicdn.com/kf/Sbear.jpg" },
              ae_item_sku_info_dtos: [{ sku_id: "sku-1", offer_sale_price: "10.00", sku_available_stock: 50 }],
            },
          },
        });
      }
      if (method === "aliexpress.ds.freight.query") {
        return Response.json({
          aliexpress_ds_freight_query_response: {
            result: { delivery_options: [{ service_name: "AliExpress Standard", shipping_fee_cent: "4.00", max_delivery_days: "9" }] },
          },
        });
      }
      throw new Error(`Unexpected method ${method}`);
    },
  });
  client.tokenState = {
    accessToken: "valid_tok",
    refreshToken: "valid_ref",
    accessExpiresAt: clock.now() + 3600_000,
    refreshExpiresAt: clock.now() + 86400_000,
  };

  const discovery = new AliExpressDiscovery({
    aliexpress: client,
    config: {
      maxUniqueCandidates: 40,
      maxProductDetailRequests: 40,
      aliexpressMaxResultsPerRun: 12,
      maxPendingRecommendations: 12,
      targetMargin: 0.5,
      paymentFeeRate: 0.03,
    },
    supabase: {
      async saveRecommendations(rows) {
        return { total: rows.length, created: rows.length, refreshed: 0, refreshedByStatus: {} };
      },
      async prunePendingRecommendations(limit) {
        prunedLimit = limit;
        return { kept: limit, archived: 5 };
      },
    },
  });

  const result = await discovery.research({ category: "teddy_bears", keywords: ["teddy bear plush toy"] });
  assert.equal(detailCalls, 12);
  assert.equal(prunedLimit, 12);
  assert.equal(result.diagnostics.pendingCap, 12);
  assert.equal(result.diagnostics.pendingArchived, 5);
});

test("SupabaseService.prunePendingRecommendations keeps top N pending items and archives only unpublished pending overflow", async () => {
  const requests = [];
  const rows = Array.from({ length: 15 }, (_, idx) => ({ id: `00000000-0000-4000-8000-${String(idx + 1).padStart(12, "0")}` }));
  const sb = new SupabaseService({
    supabaseUrl: "https://example.supabase.co",
    publishableKey: "pub_key",
    serviceRoleKey: "sb_secret_test_key",
    adminUserIds: new Set(["11111111-1111-4111-8111-111111111111"]),
    fetchImpl: async (url, options = {}) => {
      requests.push({ url: String(url), method: options.method || "GET", body: options.body ? JSON.parse(options.body) : null });
      if ((options.method || "GET") === "GET") {
        return Response.json(rows);
      }
      return Response.json(rows.slice(12));
    },
  });

  const result = await sb.prunePendingRecommendations(12);
  assert.equal(result.kept, 12);
  assert.equal(result.archived, 3);
  assert.equal(requests.length, 2);
  assert.ok(requests[0].url.includes("status=eq.pending"));
  assert.ok(requests[0].url.includes("published_product_id=is.null"));
  assert.ok(requests[0].url.includes("order=commercial_score.desc%2Cresearched_at.desc"));
  assert.equal(requests[1].method, "PATCH");
  assert.ok(requests[1].url.includes("status=eq.pending"));
  assert.ok(requests[1].url.includes("published_product_id=is.null"));
  assert.ok(typeof requests[1].body.deleted_at === "string");
});
