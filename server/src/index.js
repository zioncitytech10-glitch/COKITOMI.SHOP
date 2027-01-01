
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { loadConfig } from "./config.js";
import { AliExpressClient } from "./aliexpress-client.js";
import { AliExpressDiscovery } from "./aliexpress-discovery.js";
import { AccessGuard } from "./cse/access-guard.js";
import { PriceGuard } from "./cse/price-guard.js";
import { FraudMonitor } from "./cse/fraud-monitor.js";
import { PayGuard, generatePaymentUid } from "./cse/pay-guard.js";
import { OrderGuard } from "./cse/order-guard.js";
import { OrderNotifier } from "./notifier.js";
import { ParityStore } from "./parity-store.js";
import { SupabaseService } from "./supabase.js";
import { runConnectivityDiagnostic } from "./diagnostics.js";
import { MetaMarketingClient } from "./marketing/meta-client.js";
import { TikTokMarketingClient } from "./marketing/tiktok-client.js";
import {
  buildBusinessOverview,
  buildUnifiedMarketingSummary,
  buildFinanceSummary,
  buildAnalyticsSummary,
  buildWebsiteTrafficSummary,
} from "./business-analytics.js";
import {
  authenticateAdmin,
  getAdminOverviewResponse,
} from "./admin-dashboard.js";
import {
  validateProductChanges,
  validatePublishRequest,
} from "./product-management.js";

const config = loadConfig();

const supabase = new SupabaseService({
  url: config.supabaseUrl,
  publishableKey: config.supabasePublishableKey,
  serviceRoleKey: config.supabaseServiceRoleKey,
});

const aliexpress = new AliExpressClient({
  appKey: config.aliexpressAppKey,
  appSecret: config.aliexpressAppSecret,
  redirectUri: config.aliexpressRedirectUri,
  apiBaseUrl: config.aliexpressApiBaseUrl,
  oauthAuthorizeUrl: config.aliexpressOauthAuthorizeUrl,
  encryptionMaterial: config.supabaseServiceRoleKey,
  minIntervalMs: config.aliexpressRequestIntervalMs,
  orderingEnabled: config.aliexpressOrderingEnabled,
  tokenStore: supabase,
});

const aliexpressDiscovery = new AliExpressDiscovery({
  aliexpress,
  config,
  supabase,
});

const accessGuard = new AccessGuard({
  supabase,
  adminUserIds: config.adminUserIds,
  ipHashSalt: config.supabaseServiceRoleKey.slice(0, 24),
});

const priceGuard = new PriceGuard({
  supabase,
  signingSecret: config.supabaseServiceRoleKey,
});

const fraudMonitor = new FraudMonitor();

const payGuard = new PayGuard({
  stripeSecretKey: config.stripeSecretKey,
  stripeWebhookSecret: config.stripeWebhookSecret,
  storefrontBaseUrl: config.storefrontBaseUrl,
  supabase,
});

const orderGuard = new OrderGuard({
  supabase,
  aliexpress,
});

const notifier = new OrderNotifier({
  resendApiKey: config.resendApiKey,
  alertEmail: config.orderAlertEmail,
  fromEmail: config.orderFromEmail,
  webhookUrl: config.orderAlertWebhookUrl,
  storefrontBaseUrl: config.storefrontBaseUrl,
});

const parityStore = new ParityStore({ supabase });

const metaMarketing = new MetaMarketingClient({
  appId: config.metaAppId,
  appSecret: config.metaAppSecret,
  redirectUri: config.metaRedirectUri,
  graphVersion: config.metaGraphVersion,
  pixelId: config.metaPixelId,
  capiConfigured: config.metaCapiConfigured,
  writeEnabled: config.metaAdsWriteEnabled,
  supabase,
  encryptionKeySource: config.supabaseServiceRoleKey,
});

const tiktokMarketing = new TikTokMarketingClient({
  appId: config.tiktokAppId,
  appSecret: config.tiktokAppSecret,
  redirectUri: config.tiktokRedirectUri,
  pixelId: config.tiktokPixelId,
  eventsApiConfigured: config.tiktokEventsApiConfigured,
  writeEnabled: config.tiktokAdsWriteEnabled,
  supabase,
  encryptionKeySource: config.supabaseServiceRoleKey,
});

const oauthCallbackHits = new Map();
function isOauthCallbackRateLimited(ip) {
  const now = Date.now();
  const windowMs = 60_000;
  const key = String(ip || "unknown").slice(0, 80);
  const recent = (oauthCallbackHits.get(key) || []).filter((ts) => now - ts < windowMs);
  if (recent.length >= 15) {
    oauthCallbackHits.set(key, recent);
    return true;
  }
  recent.push(now);
  oauthCallbackHits.set(key, recent);
  if (oauthCallbackHits.size > 500) {
    const firstKey = oauthCallbackHits.keys().next().value;
    if (firstKey) oauthCallbackHits.delete(firstKey);
  }
  return false;
}

function sendHtml(res, status, title, message) {
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" })[c]);
  res.writeHead(status, {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'",
  });
  res.end(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title><style>body{font-family:system-ui,sans-serif;background:#f7f5f4;color:#282322;display:grid;place-items:center;min-height:100vh;margin:0;padding:24px}.card{max-width:460px;background:#fff;border:1px solid #e9e2df;border-radius:14px;padding:32px}h1{font:500 24px Georgia,serif;margin:0 0 12px}p{color:#776d69;font-size:14px;line-height:1.6;margin:0}</style></head><body><main class="card"><h1>${esc(title)}</h1><p>${esc(message)}</p></main></body></html>`);
}

const MAX_BODY = 16 * 1024;

const ORDER_STATUSES = [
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
];

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function getPagination(url) {
  const limitValue = url.searchParams.get("limit");
  const offsetValue = url.searchParams.get("offset");
  const limit = limitValue === null ? 50 : Number(limitValue);
  const offset = offsetValue === null ? 0 : Number(offsetValue);

  if (
    !Number.isSafeInteger(limit) ||
    !Number.isSafeInteger(offset) ||
    limit < 1 ||
    offset < 0
  ) return null;

  return { limit: Math.min(limit, 100), offset };
}

function send(res, status, body) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
  });

  res.end(JSON.stringify(body));
}

async function readRawBody(req, maxBytes = MAX_BODY) {
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > maxBytes) {
      throw Object.assign(new Error("Request body too large"), { status: 413 });
    }
  }
  return raw;
}

async function readJson(req) {
  const raw = await readRawBody(req, MAX_BODY);
  if (!raw) return {};

  try {
    return JSON.parse(raw);
  } catch {
    throw Object.assign(
      new Error("Invalid JSON"),
      { status: 400 },
    );
  }
}

async function requireAdmin(req) {
  return authenticateAdmin({
    authorization: req.headers.authorization,
    adminUserIds: config.adminUserIds,
    supabase,
  });
}

const server = createServer(async (req, res) => {
  const requestId = randomUUID();
  const origin = req.headers.origin;

  if (origin && config.allowedOrigins.has(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader(
      "Access-Control-Allow-Headers",
      "Authorization, Content-Type",
    );
    res.setHeader(
      "Access-Control-Allow-Methods",
      "GET, POST, PATCH, DELETE, OPTIONS",
    );
  }

  if (req.method === "OPTIONS") {
    res.writeHead(204);
    return res.end();
  }

  try {
    const url = new URL(req.url, "http://localhost");

    // Health check
    if (req.method === "GET" && url.pathname === "/healthz") {
      return send(res, 200, { ok: true });
    }

    const clientIp = accessGuard.extractClientIp(req);

    // Public checkout configuration status (no secrets)
    if (req.method === "GET" && url.pathname === "/api/checkout/config") {
      return send(res, 200, {
        paymentEnabled: payGuard.isConfigured(),
        freeUsShippingThreshold: 75,
        standardUsShippingFee: 6.99,
        internationalShippingFee: 14.99,
      });
    }

    // PriceGuard authoritative server-side cart quote
    if (req.method === "POST" && url.pathname === "/api/checkout/quote") {
      const rl = accessGuard.checkRateLimit({ bucket: "checkout_quote", subject: clientIp, maxRequests: 40, windowMs: 60_000 });
      if (!rl.allowed) {
        return send(res, 429, { error: "Too many quote requests. Please wait a moment." });
      }
      const body = await readJson(req);
      const quote = await priceGuard.calculateAuthoritativeQuote(body);
      if (quote.clientPriceTampered) {
        void accessGuard.logSecurityEvent({
          eventType: "priceguard_client_price_mismatch",
          severity: "warn",
          rawIp: clientIp,
          route: url.pathname,
          details: { total: quote.total },
        });
      }
      const { clientPriceTampered, ...publicQuote } = quote;
      return send(res, 200, { quote: publicQuote });
    }

    // Public Product Catalog Feed API (CSV, XML, JSON) for TikTok Shop, Meta Commerce & Google Merchant
    if (
      req.method === "GET" &&
      (url.pathname === "/api/catalog/feed.csv" || url.pathname === "/api/catalog/feed.xml" || url.pathname === "/api/catalog/products.json")
    ) {
      const rl = accessGuard.checkRateLimit({ bucket: "catalog_feed", subject: clientIp, maxRequests: 60, windowMs: 60_000 });
      if (!rl.allowed) return send(res, 429, { error: "Too many requests" });
      const allProducts = await supabase.listProducts(200);
      const base = config.storefrontBaseUrl.replace(/\/$/, "");
      const active = (allProducts || []).filter((p) => p.is_active === true && p.image_url && Number(p.price) > 0);
      const feedItems = active.map((p) => {
        const cols = Array.isArray(p.collection_ids) ? p.collection_ids : [];
        const isFloral = cols.includes("rose-bouquets");
        const qty = p.stock_quantity === null || p.stock_quantity === undefined ? 10 : Number(p.stock_quantity);
        const availability = qty > 0 ? "in stock" : "out of stock";
        const cleanTitle = String(p.name || "").replace(/\s+/g, " ").trim().slice(0, 150);
        const cleanDesc = String(p.description || p.detail_description || cleanTitle).replace(/\s+/g, " ").trim().slice(0, 500);
        return {
          id: String(p.id),
          slug: String(p.slug || p.id),
          title: cleanTitle,
          description: cleanDesc,
          availability,
          condition: "new",
          price: `${Number(p.price).toFixed(2)} ${String(p.currency || "USD").toUpperCase()}`,
          priceAmount: Number(p.price).toFixed(2),
          currency: String(p.currency || "USD").toUpperCase(),
          stockQuantity: qty,
          link: `${base}/product.html?id=${encodeURIComponent(p.id)}`,
          image_link: String(p.image_url),
          additional_image_link: Array.isArray(p.gallery_urls) ? p.gallery_urls.filter(Boolean).slice(0, 5).join(",") : "",
          brand: "COKITOMI",
          google_product_category: isFloral
            ? "Home & Garden > Decor > Artificial Flora"
            : "Toys & Games > Toys > Dolls, Playsets & Toy Figures > Stuffed Animals",
          collections: cols,
        };
      });

      if (url.pathname === "/api/catalog/products.json") {
        return send(res, 200, { store: "COKITOMI.SHOP", count: feedItems.length, products: feedItems });
      }

      if (url.pathname === "/api/catalog/feed.csv") {
        const csvEsc = (v) => {
          let s = String(v ?? "");
          if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
          return `"${s.replaceAll('"', '""')}"`;
        };
        const headers = ["id", "title", "description", "availability", "condition", "price", "link", "image_link", "additional_image_link", "brand", "google_product_category"];
        const lines = [headers.join(",")];
        for (const item of feedItems) {
          lines.push(headers.map((h) => csvEsc(item[h])).join(","));
        }
        res.writeHead(200, { "Content-Type": "text/csv; charset=utf-8", "Cache-Control": "public, max-age=300" });
        return res.end(lines.join("\n"));
      }

      const xmlEsc = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
      const xmlItems = feedItems.map((item) => `
    <item>
      <g:id>${xmlEsc(item.id)}</g:id>
      <g:title>${xmlEsc(item.title)}</g:title>
      <g:description>${xmlEsc(item.description)}</g:description>
      <g:link>${xmlEsc(item.link)}</g:link>
      <g:image_link>${xmlEsc(item.image_link)}</g:image_link>
      <g:condition>new</g:condition>
      <g:availability>${xmlEsc(item.availability)}</g:availability>
      <g:price>${xmlEsc(item.price)}</g:price>
      <g:brand>COKITOMI</g:brand>
      <g:google_product_category>${xmlEsc(item.google_product_category)}</g:google_product_category>
    </item>`).join("");
      const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">\n  <channel>\n    <title>COKITOMI.SHOP Product Feed</title>\n    <link>${xmlEsc(base)}</link>\n    <description>Active COKITOMI.SHOP plush and rose gift products</description>${xmlItems}\n  </channel>\n</rss>`;
      res.writeHead(200, { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=300" });
      return res.end(xml);
    }

    // Public Storefront Settings & Custom Collections
    if (req.method === "GET" && url.pathname === "/api/storefront/settings") {
      return send(res, 200, { settings: await parityStore.getSettings() });
    }
    if (req.method === "GET" && url.pathname === "/api/storefront/collections") {
      return send(res, 200, { collections: await parityStore.listCustomCollections() });
    }

    // Public Abandoned Checkout Email Capture
    if (req.method === "POST" && url.pathname === "/api/checkout/abandon") {
      const rl = accessGuard.checkRateLimit({ bucket: "checkout_abandon", subject: clientIp, maxRequests: 30, windowMs: 60_000 });
      if (!rl.allowed) return send(res, 429, { error: "Too many requests" });
      const body = await readJson(req);
      const email = String(body.email || "").trim().toLowerCase();
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return send(res, 400, { error: "Valid email required" });
      }
      const saved = await parityStore.upsertAbandonedCheckout({
        sessionId: body.sessionId || `chk-${Date.now()}`,
        email,
        customerName: body.customerName || "",
        items: body.items || [],
        subtotal: Number(body.subtotal || 0),
      });
      return send(res, 200, { ok: true, abandoned: saved });
    }

    // Public Customer Refund Request + Automated Eligibility Check
    if (req.method === "POST" && url.pathname === "/api/refunds/request") {
      const rl = accessGuard.checkRateLimit({ bucket: "refund_request", subject: clientIp, maxRequests: 10, windowMs: 60_000 });
      if (!rl.allowed) return send(res, 429, { error: "Too many refund requests. Please wait a minute." });
      const body = await readJson(req);
      const orderNumber = String(body.orderNumber || "").trim();
      const email = String(body.email || "").trim().toLowerCase();
      const reason = String(body.reason || "").trim();
      if (!orderNumber || !email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || reason.length < 6) {
        return send(res, 400, { error: "Please provide your order number, email, and a brief reason (min. 6 characters)." });
      }
      let eligibility = "review";
      let amount = 0;
      try {
        const orders = await supabase.listOrders({ limit: 20, offset: 0, search: orderNumber });
        const match = (orders || []).find((o) => String(o.order_number).toLowerCase() === orderNumber.toLowerCase() && String(o.email || "").toLowerCase() === email);
        if (match) {
          amount = Number(match.total || 0);
          const ageDays = (Date.now() - new Date(match.created_at).getTime()) / 86400000;
          if (["cancelled", "refunded"].includes(match.status) || ageDays > 30) {
            eligibility = "ineligible";
          } else if (["paid", "submitted_to_supplier", "processing", "shipped", "delivered"].includes(match.status) && ageDays <= 30) {
            eligibility = "eligible";
          }
        }
      } catch {}
      const claim = await parityStore.createRefundClaim({ order_number: orderNumber, email, reason, eligibility, amount });
      void notifier.sendAlert({
        subject: `New Refund Claim (${eligibility.toUpperCase()}): ${orderNumber}`,
        text: `Order: ${orderNumber}\nEmail: ${email}\nEligibility: ${eligibility}\nReason: ${reason}`,
        html: `<p><strong>Order:</strong> ${orderNumber}</p><p><strong>Email:</strong> ${email}</p><p><strong>Eligibility:</strong> ${eligibility}</p><p><strong>Reason:</strong> ${reason}</p>`,
      });
      return send(res, 200, { claim });
    }

    // PriceGuard + FraudMonitor + OrderGuard Reservation + PayGuard Session
    if (req.method === "POST" && url.pathname === "/api/checkout/session") {
      const rl = accessGuard.checkRateLimit({ bucket: "checkout_session", subject: clientIp, maxRequests: 12, windowMs: 60_000 });
      if (!rl.allowed) {
        return send(res, 429, { error: "Too many checkout attempts. Please wait a minute and try again." });
      }
      const body = await readJson(req);
      const customer = await accessGuard.verifyCustomer(req.headers.authorization);
      const shippingInfo = priceGuard.validateShippingInput(body);
      const quote = await priceGuard.calculateAuthoritativeQuote({
        items: body.items,
        discountCode: body.discountCode,
        shippingAddress: shippingInfo.shippingAddress,
      });

      const ipHash = accessGuard.hashIp(clientIp);
      const fraud = fraudMonitor.evaluateCheckout({
        ipHash,
        email: shippingInfo.email,
        quote,
        shippingAddress: shippingInfo.shippingAddress,
        clientPriceTampered: quote.clientPriceTampered,
      });

      if (fraud.decision === "block") {
        void accessGuard.logSecurityEvent({
          eventType: "fraudmonitor_checkout_blocked",
          severity: "high",
          actorId: customer?.id || null,
          rawIp: clientIp,
          route: url.pathname,
          details: { score: fraud.score, reasons: fraud.reasons.join(",") },
        });
        return send(res, 403, {
          error: "Checkout could not be processed automatically due to security verification. Please contact support.",
        });
      }

      if (fraud.decision === "review" || quote.clientPriceTampered) {
        void accessGuard.logSecurityEvent({
          eventType: "fraudmonitor_checkout_flagged_for_review",
          severity: "warn",
          actorId: customer?.id || null,
          rawIp: clientIp,
          route: url.pathname,
          details: { score: fraud.score, reasons: fraud.reasons.join(",") },
        });
      }

      let sessionRow;
      try {
        sessionRow = await supabase.createCheckoutSessionWithReservations({
          p_user_id: customer?.id || null,
          p_email: shippingInfo.email,
          p_currency: quote.currency,
          p_items: quote.items,
          p_shipping_name: shippingInfo.shippingName,
          p_shipping_address: shippingInfo.shippingAddress,
          p_discount_code: quote.discountCode,
          p_subtotal: quote.subtotal,
          p_discount_total: quote.discountTotal,
          p_shipping_total: quote.shippingTotal,
          p_tax_total: quote.taxTotal,
          p_total: quote.total,
          p_quote_hash: quote.quoteHash,
          p_fraud_score: fraud.score,
          p_fraud_decision: fraud.decision,
          p_fraud_reasons: fraud.reasons,
          p_ttl_minutes: 20,
        });
      } catch (error) {
        if (error.providerCode === "23514" || error.providerCode === "22023") {
          return send(res, 409, { error: "One or more items in your bag are out of stock or no longer available." });
        }
        throw error;
      }

      if (!payGuard.isConfigured()) {
        const paymentUid = generatePaymentUid();
        parityStore.recordPaymentEvent({
          paymentUid,
          orderNumber: sessionRow?.id || null,
          status: "processing",
          amount: quote.total,
          currency: quote.currency,
          idempotencyKey: `cokitomi-checkout-${sessionRow?.id || paymentUid}`,
        });
        return send(res, 503, {
          error: "Checkout quote and 20-minute stock reservation succeeded, but live card capture is awaiting Stripe gateway credentials.",
          code: "PAYMENT_PROVIDER_NOT_CONFIGURED",
          checkoutSessionId: sessionRow?.id || null,
          paymentUid,
          quote: {
            currency: quote.currency,
            subtotal: quote.subtotal,
            discountTotal: quote.discountTotal,
            shippingTotal: quote.shippingTotal,
            taxTotal: quote.taxTotal,
            total: quote.total,
          },
        });
      }

      const paymentUid = generatePaymentUid();
      const stripeCheckout = await payGuard.createStripeCheckoutForSession(sessionRow);
      parityStore.recordPaymentEvent({
        paymentUid,
        orderNumber: sessionRow.id,
        status: "processing",
        amount: quote.total,
        currency: quote.currency,
        idempotencyKey: `cokitomi-checkout-${sessionRow.id}`,
      });
      return send(res, 200, {
        checkoutSessionId: sessionRow.id,
        paymentUid,
        checkoutUrl: stripeCheckout.checkoutUrl,
        provider: stripeCheckout.provider,
      });
    }

    // PayGuard Stripe Webhook (raw body HMAC verification + idempotency ledger)
    if (req.method === "POST" && url.pathname === "/api/webhooks/stripe") {
      const rl = accessGuard.checkRateLimit({ bucket: "stripe_webhook", subject: clientIp, maxRequests: 120, windowMs: 60_000 });
      if (!rl.allowed) return send(res, 429, { error: "Too many webhook requests" });
      const signature = req.headers["stripe-signature"];
      const raw = await readRawBody(req, 64 * 1024);
      const outcome = await payGuard.handleStripeWebhook(raw, signature);
      if (outcome.processed && outcome.order) {
        const paidUid = generatePaymentUid();
        parityStore.recordPaymentEvent({
          paymentUid: paidUid,
          orderNumber: outcome.order.order_number,
          status: "paid",
          amount: outcome.order.total,
          currency: outcome.order.currency,
          idempotencyKey: outcome.order.payment_reference || paidUid,
        });
        void parityStore.markRecoveredByEmail(outcome.order.email);
        void accessGuard.logSecurityEvent({
          eventType: "payguard_order_paid",
          severity: "info",
          orderId: outcome.order.id,
          route: url.pathname,
          details: { orderNumber: outcome.order.order_number, paymentUid: paidUid, total: Number(outcome.order.total) },
        });
        void notifier.notifyOrderEvent({ kind: "paid_sale", order: outcome.order });

        // Automated AliExpress dropship submission when enabled and cleared by FraudMonitor
        if (config.aliexpressOrderingEnabled && outcome.order.fraud_decision === "allow") {
          void (async () => {
            try {
              const fullOrder = await supabase.getOrder(outcome.order.id);
              const items = fullOrder?.items || [];
              if (!items.length) return;
              const aeOrder = await aliexpress.placeDropshipOrder({
                shippingAddress: fullOrder.shipping_address || {},
                items: items.map((it) => ({
                  supplierProductId: it.supplier_product_id || it.cj_product_id,
                  skuAttr: it.supplier_variant_id || it.cj_variant_id || undefined,
                  quantity: Number(it.quantity || 1),
                })).filter((it) => it.supplierProductId),
                orderMemo: `COKITOMI ${fullOrder.order_number}`,
              });
              const supplierOrderId = Array.isArray(aeOrder?.order_list) ? String(aeOrder.order_list[0] || "") : String(aeOrder?.order_id || "");
              await orderGuard.updateOrderByAdmin(fullOrder.id, {
                status: "submitted_to_supplier",
                supplier_order_id: supplierOrderId || null,
              });
              void notifier.notifyOrderEvent({
                kind: "supplier_submitted",
                order: { ...fullOrder, status: "submitted_to_supplier" },
                note: supplierOrderId ? `AliExpress Order ID: ${supplierOrderId}` : "Submitted to AliExpress.",
              });
            } catch (err) {
              await orderGuard.updateOrderByAdmin(outcome.order.id, { status: "fulfillment_error" }).catch(() => {});
              void notifier.notifyOrderEvent({
                kind: "fulfillment_error",
                order: { ...outcome.order, status: "fulfillment_error" },
                note: err?.message || "Automated AliExpress order submission failed.",
              });
            }
          })();
        }
      }
      return send(res, 200, { received: true, duplicate: Boolean(outcome.duplicate) });
    }

    // Authenticated Customer Order History
    if (req.method === "GET" && url.pathname === "/api/orders/mine") {
      const rl = accessGuard.checkRateLimit({ bucket: "customer_orders", subject: clientIp, maxRequests: 30, windowMs: 60_000 });
      if (!rl.allowed) return send(res, 429, { error: "Too many requests" });
      const customer = await accessGuard.verifyCustomer(req.headers.authorization);
      if (!customer) {
        return send(res, 401, { error: "Customer sign-in required" });
      }
      const orders = await supabase.listCustomerOrders(customer.id);
      return send(res, 200, { orders });
    }

    // AliExpress OAuth 2.0 JSON exchange from zero-secret GitHub Pages callback relay
    if (req.method === "POST" && url.pathname === "/api/aliexpress/oauth/exchange") {
      const rl = accessGuard.checkRateLimit({ bucket: "ae_oauth_exchange", subject: clientIp, maxRequests: 12, windowMs: 60_000 });
      if (!rl.allowed) {
        return send(res, 429, { error: "Too many OAuth attempts. Please wait a minute before retrying." });
      }
      if (!aliexpress.isConfigured()) {
        return send(res, 503, { error: "AliExpress credentials are not configured on the server." });
      }
      const body = await readJson(req);
      const code = typeof body.code === "string" ? body.code.trim() : "";
      const state = typeof body.state === "string" ? body.state.trim() : "";
      if (!code || !state) {
        return send(res, 400, { error: "Missing authorization code or state parameter." });
      }
      const verifiedState = await aliexpress.verifyAndConsumeOAuthStateAsync(state);
      if (!verifiedState) {
        void accessGuard.logSecurityEvent({
          eventType: "aliexpress_oauth_invalid_state",
          severity: "warn",
          rawIp: clientIp,
          route: url.pathname,
          details: { reason: "expired_or_replayed_state" },
        });
        return send(res, 400, { error: "OAuth state validation failed or expired. Start a fresh connection from COKITOMI Admin." });
      }
      try {
        const tokenRecord = await aliexpress.exchangeCodeForToken(code, { adminId: verifiedState.adminId });
        void accessGuard.logSecurityEvent({
          eventType: "aliexpress_oauth_connected",
          severity: "info",
          actorId: verifiedState.adminId,
          rawIp: clientIp,
          route: url.pathname,
          details: { persistence: tokenRecord.persistence, sellerId: tokenRecord.sellerId || null },
        });
        return send(res, 200, {
          ok: true,
          connected: true,
          persistence: tokenRecord.persistence,
          sellerId: tokenRecord.sellerId || null,
          accessExpiresAt: tokenRecord.accessExpiresAt ? new Date(tokenRecord.accessExpiresAt).toISOString() : null,
        });
      } catch (err) {
        void accessGuard.logSecurityEvent({
          eventType: "aliexpress_oauth_exchange_failed",
          severity: "warn",
          actorId: verifiedState.adminId,
          rawIp: clientIp,
          route: url.pathname,
          details: { providerCode: err?.providerCode || "exchange_error" },
        });
        return send(res, 502, { error: "AliExpress rejected the authorization code or was unreachable. Start a new connection from COKITOMI Admin." });
      }
    }

    // AliExpress OAuth 2.0 callback (protected by signed single-use state + rate limit)
    if (req.method === "GET" && url.pathname === "/api/aliexpress/oauth/callback") {
      if (isOauthCallbackRateLimited(clientIp)) {
        return sendHtml(res, 429, "Too many requests", "Please wait a minute before retrying AliExpress authorization.");
      }
      if (!aliexpress.isConfigured()) {
        return sendHtml(res, 503, "AliExpress not configured", "Server environment credentials for AliExpress have not been configured yet.");
      }
      const code = url.searchParams.get("code");
      const state = url.searchParams.get("state");
      if (!code || !state) {
        return sendHtml(res, 400, "Authorization incomplete", "Missing authorization code or state parameter from AliExpress.");
      }
      const verifiedState = await aliexpress.verifyAndConsumeOAuthStateAsync(state);
      if (!verifiedState) {
        return sendHtml(res, 400, "Invalid or expired state", "OAuth state validation failed or expired. Return to the COKITOMI Admin dashboard and start a fresh connection.");
      }
      try {
        const tokenRecord = await aliexpress.exchangeCodeForToken(code, { adminId: verifiedState.adminId });
        void accessGuard.logSecurityEvent({
          eventType: "aliexpress_oauth_connected",
          severity: "info",
          actorId: verifiedState.adminId,
          rawIp: clientIp,
          route: url.pathname,
          details: { persistence: tokenRecord.persistence, sellerId: tokenRecord.sellerId || null },
        });
        const modeNote = tokenRecord.persistence === "supabase_encrypted"
          ? "Encrypted supplier session stored securely."
          : "Connected in server memory (apply supplier_connections migration for restart persistence).";
        return sendHtml(res, 200, "AliExpress connected", `Authorization succeeded. ${modeNote} You may close this tab and return to COKITOMI Admin.`);
      } catch {
        return sendHtml(res, 502, "Token exchange failed", "AliExpress rejected the authorization code or was unreachable. Start a new connection from COKITOMI Admin.");
      }
    }

    // Public first-party storefront web traffic telemetry (privacy-safe: no IPs or PII stored)
    if (req.method === "POST" && url.pathname === "/api/telemetry/visit") {
      const rl = accessGuard.checkRateLimit({ bucket: "telemetry_visit", subject: clientIp, maxRequests: 120, windowMs: 60_000 });
      if (!rl.allowed) return send(res, 429, { error: "Too many requests" });
      const body = await readJson(req);
      const sessionId = String(body.sessionId || "").trim().slice(0, 80);
      const eventType = ["page_view", "add_to_bag", "checkout_start"].includes(body.eventType) ? body.eventType : "page_view";
      const pagePath = String(body.pagePath || "/").trim().slice(0, 200) || "/";
      const deviceType = ["mobile", "desktop", "tablet", "agentic", "other"].includes(body.deviceType) ? body.deviceType : "desktop";
      const rawChannel = String(body.channel || "direct").trim().toLowerCase();
      const channel = ["google", "instagram", "tiktok", "shop", "direct"].includes(rawChannel) ? rawChannel : "direct";
      const countryHeader = req.headers["cf-ipcountry"] || req.headers["x-vercel-ip-country"] || "Unknown";
      const rawCountry = String(countryHeader).trim().toUpperCase();
      const country = /^[A-Z]{2}$/.test(rawCountry) ? rawCountry : "Unknown";
      if (sessionId.length >= 8) {
        await supabase.recordTrafficEvent({
          session_id: sessionId,
          event_type: eventType,
          page_path: pagePath,
          device_type: deviceType,
          channel,
          country,
        });
      }
      return send(res, 200, { ok: true });
    }

    // Administrator dashboard overview
    if (
      req.method === "GET" &&
      url.pathname === "/api/admin/overview"
    ) {
      const rl = accessGuard.checkRateLimit({ bucket: "admin_overview", subject: clientIp, maxRequests: 60, windowMs: 60_000 });
      if (!rl.allowed) return send(res, 429, { error: "Too many requests" });
      const result = await getAdminOverviewResponse({
        authorization: req.headers.authorization,
        adminUserIds: config.adminUserIds,
        supabase,
        paymentConfigured: payGuard.isConfigured(),
      });
      if (result.httpStatus === 200 && result.body?.overview) {
        const trafficEvents = await supabase.listTrafficEvents({ days: 7, limit: 2000 }).catch(() => []);
        result.body.overview.websiteTraffic = buildWebsiteTrafficSummary(trafficEvents, {
          analyticsProvider: config.analyticsProvider || "cokitomi_first_party",
          analyticsConfigured: true,
        });
      }
      if (result.httpStatus === 401) {
        const failRl = accessGuard.checkRateLimit({ bucket: "admin_auth_fail", subject: clientIp, maxRequests: 10, windowMs: 900_000 });
        void accessGuard.logSecurityEvent({
          eventType: failRl.allowed ? "admin_auth_denied" : "admin_auth_locked",
          severity: failRl.allowed ? "warn" : "high",
          rawIp: clientIp,
          route: url.pathname,
          details: { reason: "unauthorized_overview_attempt", remainingAttempts: failRl.remaining },
        });
        if (!failRl.allowed) {
          return send(res, 429, { error: `Too many failed administrator sign-in attempts. Try again in ${failRl.retryAfterSec}s.` });
        }
      }

      return send(res, result.httpStatus, result.body);
    }

    // Connectivity diagnostics
    if (
      req.method === "GET" &&
      url.pathname === "/api/admin/diagnostics/connectivity"
    ) {
      const diagRl = accessGuard.checkRateLimit({ bucket: "admin_diagnostics", subject: clientIp, maxRequests: 15, windowMs: 60_000 });
      if (!diagRl.allowed) return send(res, 429, { error: "Too many diagnostic requests" });
      const result = await runConnectivityDiagnostic({
        authorization: req.headers.authorization,
        diagnosticToken: config.diagnosticBearerToken,
        supabase,
      });

      return send(res, result.httpStatus, result.body);
    }

    // Protected administrator routes
    if (url.pathname.startsWith("/api/admin/")) {
      const adminRl = accessGuard.checkRateLimit({ bucket: "admin_api", subject: clientIp, maxRequests: 120, windowMs: 60_000 });
      if (!adminRl.allowed) {
        return send(res, 429, { error: "Too many administrator requests. Please wait a moment." });
      }
      const admin = await requireAdmin(req);

      if (!admin) {
        const failRl = accessGuard.checkRateLimit({ bucket: "admin_auth_fail", subject: clientIp, maxRequests: 10, windowMs: 900_000 });
        void accessGuard.logSecurityEvent({
          eventType: failRl.allowed ? "admin_auth_denied" : "admin_auth_locked",
          severity: failRl.allowed ? "warn" : "high",
          rawIp: clientIp,
          route: url.pathname,
          details: { method: req.method, remainingAttempts: failRl.remaining },
        });
        if (!failRl.allowed) {
          return send(res, 429, { error: `Too many failed administrator requests. Locked for ${failRl.retryAfterSec}s.` });
        }
        return send(res, 401, {
          error: "Admin authentication required",
        });
      }


      // Read-only order management
      if (req.method === "GET" && url.pathname === "/api/admin/orders") {
        const pagination = getPagination(url);
        if (!pagination) {
          return send(res, 400, { error: "Invalid pagination parameters" });
        }

        const status = url.searchParams.get("status");
        const search = url.searchParams.get("search");

        if (status && !ORDER_STATUSES.includes(status)) {
          return send(res, 400, { error: "Invalid order status" });
        }
        if (search && search.length > 120) {
          return send(res, 400, { error: "Search term is too long" });
        }

        const orders = await supabase.listOrders({
          ...pagination,
          status: status || null,
          search: search || null,
        });
        return send(res, 200, orders);
      }

      const orderMatch = url.pathname.match(
        /^\/api\/admin\/orders\/([^/]+)$/,
      );
      if (req.method === "GET" && orderMatch) {
        const id = orderMatch[1];
        if (!UUID_PATTERN.test(id)) {
          return send(res, 400, { error: "Invalid order ID" });
        }
        const order = await supabase.getOrder(id);
        if (!order) return send(res, 404, { error: "Order not found" });
        const paymentEvents = await supabase.listPaymentEventsForOrder(id).catch(() => []);
        return send(res, 200, { order: { ...order, payment_events: paymentEvents } });
      }

      if (req.method === "PATCH" && orderMatch) {
        const id = orderMatch[1];
        if (!UUID_PATTERN.test(id)) {
          return send(res, 400, { error: "Invalid order ID" });
        }
        const body = await readJson(req);
        const updated = await orderGuard.updateOrderByAdmin(id, body);
        void accessGuard.logSecurityEvent({
          eventType: "admin_order_updated",
          severity: "info",
          actorId: admin.id,
          rawIp: clientIp,
          route: url.pathname,
          orderId: id,
          details: { status: updated?.status || null, fraudDecision: updated?.fraud_decision || null },
        });
        return send(res, 200, { order: updated });
      }

      const orderFulfilMatch = url.pathname.match(/^\/api\/admin\/orders\/([^/]+)\/prepare-fulfilment$/);
      if (req.method === "POST" && orderFulfilMatch) {
        const id = orderFulfilMatch[1];
        if (!UUID_PATTERN.test(id)) return send(res, 400, { error: "Invalid order ID" });
        const order = await supabase.getOrder(id);
        if (!order) return send(res, 404, { error: "Order not found" });
        const plan = orderGuard.buildSupplierFulfilmentPlan(order);
        return send(res, 200, plan);
      }

      // Admin PriceGuard Discount Codes & CSE Security Audit Logs
      if (req.method === "GET" && url.pathname === "/api/admin/discounts") {
        return send(res, 200, { discounts: await supabase.listDiscountCodes() });
      }

      if (req.method === "POST" && url.pathname === "/api/admin/discounts") {
        const body = await readJson(req);
        const code = String(body.code || "").trim().toUpperCase();
        const discountType = body.discount_type;
        const discountValue = Number(body.discount_value);
        const minSubtotal = Number(body.min_subtotal || 0);
        if (!/^[A-Z0-9_-]{3,40}$/.test(code)) {
          return send(res, 400, { error: "Code must be 3–40 uppercase letters, numbers, hyphens or underscores" });
        }
        if (!["percent", "fixed"].includes(discountType)) {
          return send(res, 400, { error: "discount_type must be percent or fixed" });
        }
        if (!Number.isFinite(discountValue) || discountValue <= 0 || (discountType === "percent" && discountValue > 50)) {
          return send(res, 400, { error: "Invalid discount value (percent discounts are capped at 50%)" });
        }
        if (!Number.isFinite(minSubtotal) || minSubtotal < 0) {
          return send(res, 400, { error: "Invalid minimum subtotal" });
        }
        try {
          const discount = await supabase.createDiscountCode({
            code,
            description: typeof body.description === "string" ? body.description.slice(0, 300) : null,
            discount_type: discountType,
            discount_value: discountValue,
            min_subtotal: minSubtotal,
            is_active: true,
          });
          void accessGuard.logSecurityEvent({
            eventType: "admin_discount_created",
            severity: "info",
            actorId: admin.id,
            rawIp: clientIp,
            route: url.pathname,
            details: { code, discountType, discountValue },
          });
          return send(res, 201, { discount });
        } catch (error) {
          if (error.providerCode === "23505") {
            return send(res, 409, { error: "A discount code with that name already exists" });
          }
          throw error;
        }
      }

      const discountMatch = url.pathname.match(/^\/api\/admin\/discounts\/(\d+)$/);
      if (req.method === "PATCH" && discountMatch) {
        const body = await readJson(req);
        if (typeof body.is_active !== "boolean") {
          return send(res, 400, { error: "is_active boolean is required" });
        }
        const updated = await supabase.updateDiscountCode(discountMatch[1], { is_active: body.is_active });
        return updated ? send(res, 200, { discount: updated }) : send(res, 404, { error: "Discount not found" });
      }

      if (req.method === "GET" && url.pathname === "/api/admin/security/logs") {
        return send(res, 200, { logs: await supabase.listSecurityAuditLogs(80) });
      }

      // Expanded Business Overview (verified Supabase metrics, trends, bestsellers, stock alerts)
      if (req.method === "GET" && url.pathname === "/api/admin/business-overview") {
        const paymentConfigured = payGuard.isConfigured();
        const [overviewBase, orders, products] = await Promise.all([
          supabase.getAdminOverview({ paymentConfigured }),
          supabase.listOrdersForReporting({ limit: 1000 }),
          supabase.listProducts(200),
        ]);
        const paidOrderIds = orders
          .filter((o) => o.payment_reference && ["paid", "submitted_to_supplier", "processing", "shipped", "delivered"].includes(o.status))
          .map((o) => o.id);
        const orderItems = paidOrderIds.length ? await supabase.listOrderItemsForOrders(paidOrderIds) : [];
        return send(res, 200, {
          overview: buildBusinessOverview({
            overviewBase,
            orders,
            orderItems,
            products,
            paymentConfigured,
          }),
        });
      }

      // Marketing Centre (Meta & TikTok OAuth + read-only unified reporting)
      if (req.method === "GET" && url.pathname === "/api/admin/marketing/overview") {
        const startDate = url.searchParams.get("start_date") || null;
        const endDate = url.searchParams.get("end_date") || null;
        const provider = url.searchParams.get("provider") || null;
        const campaign = url.searchParams.get("campaign") || null;
        const [metaStatus, tiktokStatus, connections, snapshots] = await Promise.all([
          metaMarketing.getConnectionStatus(),
          tiktokMarketing.getConnectionStatus(),
          supabase.listMarketingConnections().catch(() => []),
          supabase.listMarketingCampaignSnapshots({ startDate, endDate, provider, campaign }).catch(() => []),
        ]);
        return send(res, 200, {
          marketing: buildUnifiedMarketingSummary({ connections, snapshots, metaStatus, tiktokStatus }),
        });
      }

      const mktStartMatch = url.pathname.match(/^\/api\/admin\/marketing\/(meta|tiktok)\/oauth\/start$/);
      if (req.method === "POST" && mktStartMatch) {
        const prov = mktStartMatch[1];
        const client = prov === "meta" ? metaMarketing : tiktokMarketing;
        const result = await client.buildAuthorizeUrl({ adminId: admin.id });
        void accessGuard.logSecurityEvent({
          eventType: "marketing_oauth_started",
          severity: "info",
          actorId: admin.id,
          rawIp: clientIp,
          route: url.pathname,
          details: { provider: prov },
        });
        return send(res, 200, { provider: prov, ...result });
      }

      const mktExchangeMatch = url.pathname.match(/^\/api\/admin\/marketing\/(meta|tiktok)\/oauth\/exchange$/);
      if (req.method === "POST" && mktExchangeMatch) {
        const prov = mktExchangeMatch[1];
        const body = await readJson(req);
        const connection = prov === "meta"
          ? await metaMarketing.exchangeCodeForToken({ code: body.code, state: body.state, adminId: admin.id })
          : await tiktokMarketing.exchangeCodeForToken({ authCode: body.auth_code || body.code, state: body.state, adminId: admin.id });
        void accessGuard.logSecurityEvent({
          eventType: "marketing_oauth_connected",
          severity: "info",
          actorId: admin.id,
          rawIp: clientIp,
          route: url.pathname,
          details: { provider: prov, account_id: connection?.account_id || null },
        });
        return send(res, 200, { provider: prov, connected: true, connection });
      }

      const mktSyncMatch = url.pathname.match(/^\/api\/admin\/marketing\/(meta|tiktok)\/sync$/);
      if (req.method === "POST" && mktSyncMatch) {
        const prov = mktSyncMatch[1];
        const body = await readJson(req).catch(() => ({}));
        const client = prov === "meta" ? metaMarketing : tiktokMarketing;
        const result = await client.syncCampaignInsights({
          startDate: typeof body.start_date === "string" ? body.start_date : undefined,
          endDate: typeof body.end_date === "string" ? body.end_date : undefined,
        });
        return send(res, 200, { provider: prov, ...result });
      }

      const mktDisconnectMatch = url.pathname.match(/^\/api\/admin\/marketing\/(meta|tiktok)\/disconnect$/);
      if (req.method === "POST" && mktDisconnectMatch) {
        const prov = mktDisconnectMatch[1];
        await supabase.deleteMarketingConnection(prov);
        void accessGuard.logSecurityEvent({
          eventType: "marketing_oauth_disconnected",
          severity: "info",
          actorId: admin.id,
          rawIp: clientIp,
          route: url.pathname,
          details: { provider: prov },
        });
        return send(res, 200, { provider: prov, disconnected: true });
      }

      // Finance Summary & Verified Expense Ledger
      if (req.method === "GET" && url.pathname === "/api/admin/finance/summary") {
        const startDate = url.searchParams.get("start_date") || null;
        const endDate = url.searchParams.get("end_date") || null;
        const sinceIso = startDate && /^\d{4}-\d{2}-\d{2}$/.test(startDate) ? `${startDate}T00:00:00.000Z` : null;
        const paymentConfigured = payGuard.isConfigured();
        const [orders, products, snapshots, expenses] = await Promise.all([
          supabase.listOrdersForReporting({ sinceIso, limit: 1000 }),
          supabase.listProducts(200),
          supabase.listMarketingCampaignSnapshots({ startDate, endDate }).catch(() => []),
          supabase.listBusinessExpenses({ startDate, endDate }).catch(() => []),
        ]);
        const filteredOrders = endDate && /^\d{4}-\d{2}-\d{2}$/.test(endDate)
          ? orders.filter((o) => String(o.created_at || "").slice(0, 10) <= endDate)
          : orders;
        const paidOrderIds = filteredOrders
          .filter((o) => o.payment_reference && ["paid", "submitted_to_supplier", "processing", "shipped", "delivered"].includes(o.status))
          .map((o) => o.id);
        const orderItems = paidOrderIds.length ? await supabase.listOrderItemsForOrders(paidOrderIds) : [];
        return send(res, 200, {
          finance: buildFinanceSummary({
            orders: filteredOrders,
            orderItems,
            products,
            marketingSnapshots: snapshots,
            expenses,
            paymentConfigured,
            paymentFeeRate: config.paymentFeeRate,
          }),
        });
      }

      if (req.method === "GET" && url.pathname === "/api/admin/finance/expenses") {
        const startDate = url.searchParams.get("start_date") || null;
        const endDate = url.searchParams.get("end_date") || null;
        const category = url.searchParams.get("category") || null;
        return send(res, 200, {
          expenses: await supabase.listBusinessExpenses({ startDate, endDate, category }),
        });
      }

      if (req.method === "POST" && url.pathname === "/api/admin/finance/expenses") {
        const body = await readJson(req);
        const category = String(body.category || "").trim();
        const description = String(body.description || "").trim();
        const expenseDate = String(body.expense_date || new Date().toISOString().slice(0, 10)).trim();
        const amount = Number(body.amount);
        if (!["supplier", "shipping", "advertising", "payment_fee", "operating", "refund_adjustment"].includes(category)) {
          return send(res, 400, { error: "Invalid expense category" });
        }
        if (!description || description.length > 300) {
          return send(res, 400, { error: "Expense description (1-300 chars) is required" });
        }
        if (!/^\d{4}-\d{2}-\d{2}$/.test(expenseDate)) {
          return send(res, 400, { error: "expense_date must be YYYY-MM-DD" });
        }
        if (!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000) {
          return send(res, 400, { error: "Expense amount must be greater than 0" });
        }
        const expense = await supabase.createBusinessExpense({
          expense_date: expenseDate,
          category,
          description,
          amount: Number(amount.toFixed(2)),
          currency: "USD",
          reference: typeof body.reference === "string" ? body.reference.trim().slice(0, 120) || null : null,
          provider: typeof body.provider === "string" ? body.provider.trim().slice(0, 60) || null : null,
          created_by: admin.id,
        });
        return send(res, 201, { expense });
      }

      const expenseMatch = url.pathname.match(/^\/api\/admin\/finance\/expenses\/(\d+)$/);
      if (req.method === "DELETE" && expenseMatch) {
        const deleted = await supabase.deleteBusinessExpense(expenseMatch[1]);
        return deleted ? send(res, 200, { deleted: true }) : send(res, 404, { error: "Expense not found" });
      }

      // ---- Refunds & Claims ----
      if (req.method === "GET" && url.pathname === "/api/admin/refunds") {
        return send(res, 200, { claims: await parityStore.listRefundClaims() });
      }
      const refundMatch = url.pathname.match(/^\/api\/admin\/refunds\/(\d+)$/);
      if (req.method === "PATCH" && refundMatch) {
        const body = await readJson(req);
        const status = body.status;
        if (!["approved", "rejected", "pending"].includes(status)) {
          return send(res, 400, { error: "Invalid claim status" });
        }
        const claims = await parityStore.listRefundClaims();
        const existingClaim = claims.find((c) => Number(c.id) === Number(refundMatch[1]));
        if (!existingClaim) return send(res, 404, { error: "Refund claim not found" });

        let stripeRefundId = null;
        if (status === "approved") {
          try {
            const orders = await supabase.listOrders({ limit: 20, offset: 0, search: existingClaim.order_number });
            const order = (orders || []).find((o) => String(o.order_number).toLowerCase() === String(existingClaim.order_number).toLowerCase());
            if (order) {
              if (order.payment_reference && payGuard.isConfigured()) {
                const sr = await payGuard.createStripeRefund({
                  paymentIntentId: order.payment_reference,
                  amount: existingClaim.amount || order.total,
                  idempotencyKey: `cokitomi-refund-${existingClaim.id}`,
                });
                if (sr.refunded) stripeRefundId = sr.refundId;
              }
              await orderGuard.updateOrderByAdmin(order.id, { status: "refunded" }).catch(() => {});
            }
          } catch {}
        }

        const updated = await parityStore.updateRefundClaim(refundMatch[1], {
          status,
          stripe_refund_id: stripeRefundId || existingClaim.stripe_refund_id || null,
          admin_note: typeof body.admin_note === "string" ? body.admin_note.trim().slice(0, 300) : null,
        });
        if (status === "approved" || status === "rejected") {
          void notifier.sendAlert({
            subject: `COKITOMI Refund ${status === "approved" ? "Approved" : "Update"}: ${existingClaim.order_number}`,
            text: `Order ${existingClaim.order_number} refund claim has been ${status}.${stripeRefundId ? ` Stripe Refund: ${stripeRefundId}` : ""}`,
            html: `<p>Your refund claim for order <strong>${existingClaim.order_number}</strong> has been <strong>${status}</strong>.</p>${stripeRefundId ? `<p>Stripe Refund ID: ${stripeRefundId}</p>` : ""}`,
          });
        }
        return send(res, 200, { claim: updated });
      }

      // ---- Abandoned Checkout Alerts & Recovery ----
      if (req.method === "GET" && url.pathname === "/api/admin/checkout-alerts") {
        return send(res, 200, { alerts: await parityStore.listAbandonedCheckouts() });
      }
      if (req.method === "POST" && url.pathname === "/api/admin/checkout-alerts/notify-all") {
        const list = (await parityStore.listAbandonedCheckouts()).filter((a) => a.status === "open");
        let sentCount = 0;
        const recoverUrl = `${config.storefrontBaseUrl.replace(/\/$/, "")}/cart.html?recover=1`;
        for (const a of list) {
          const out = await notifier.sendAlert({
            subject: "You left a thoughtful COKITOMI gift in your bag ♡",
            text: `Hi ${a.customer_name || "there"}, your COKITOMI gift bag ($${Number(a.subtotal || 0).toFixed(2)}) is waiting: ${recoverUrl}`,
            html: `<p>Hi ${a.customer_name || "there"}, your COKITOMI gift bag ($${Number(a.subtotal || 0).toFixed(2)}) is waiting for you.</p><p><a href="${recoverUrl}">Return to your bag →</a></p>`,
          });
          await parityStore.markAbandonedStatus(a.session_id, "notified", { notified_at: new Date().toISOString() });
          if (out.emailSent) sentCount += 1;
        }
        return send(res, 200, { processed: list.length, sentCount });
      }
      const abandonNotifyMatch = url.pathname.match(/^\/api\/admin\/checkout-alerts\/([^/]+)\/notify$/);
      if (req.method === "POST" && abandonNotifyMatch) {
        const sid = decodeURIComponent(abandonNotifyMatch[1]);
        const list = await parityStore.listAbandonedCheckouts();
        const item = list.find((a) => a.session_id === sid);
        if (!item) return send(res, 404, { error: "Checkout alert not found" });
        const recoverUrl = `${config.storefrontBaseUrl.replace(/\/$/, "")}/cart.html?recover=1`;
        const out = await notifier.sendAlert({
          subject: "You left a thoughtful COKITOMI gift in your bag ♡",
          text: `Hi ${item.customer_name || "there"}, your COKITOMI gift bag ($${Number(item.subtotal || 0).toFixed(2)}) is waiting: ${recoverUrl}`,
          html: `<p>Hi ${item.customer_name || "there"}, your COKITOMI gift bag ($${Number(item.subtotal || 0).toFixed(2)}) is waiting for you.</p><p><a href="${recoverUrl}">Return to your bag →</a></p>`,
        });
        const updated = await parityStore.markAbandonedStatus(sid, "notified", { notified_at: new Date().toISOString() });
        return send(res, 200, { alert: updated, emailSent: out.emailSent, reason: out.skippedReason || null });
      }

      // ---- Payment UID Audit Stream ----
      if (req.method === "GET" && url.pathname === "/api/admin/payment-audit") {
        return send(res, 200, { events: parityStore.listPaymentAudit() });
      }

      // ---- Live Storefront Settings Editor ----
      if (req.method === "PATCH" && url.pathname === "/api/admin/storefront/settings") {
        const body = await readJson(req);
        const settings = await parityStore.updateSettings(body);
        return send(res, 200, { settings });
      }

      // ---- Collections Manager ----
      if (req.method === "GET" && url.pathname === "/api/admin/collections") {
        return send(res, 200, { collections: await parityStore.listCustomCollections() });
      }
      if (req.method === "POST" && url.pathname === "/api/admin/collections") {
        const body = await readJson(req);
        const created = await parityStore.createCustomCollection(body);
        return send(res, 201, { collection: created });
      }
      const colDelMatch = url.pathname.match(/^\/api\/admin\/collections\/([a-z0-9-]+)$/i);
      if (req.method === "DELETE" && colDelMatch) {
        return send(res, 200, await parityStore.deleteCustomCollection(colDelMatch[1]));
      }

      // ---- Developer Team Access & Installed Apps ----
      if (req.method === "GET" && url.pathname === "/api/admin/team") {
        return send(res, 200, { members: await parityStore.listTeamMembers() });
      }
      if (req.method === "POST" && url.pathname === "/api/admin/team") {
        const body = await readJson(req);
        const member = await parityStore.upsertTeamMember(body);
        return send(res, 201, { member });
      }
      const teamMatch = url.pathname.match(/^\/api\/admin\/team\/(\d+)$/);
      if (req.method === "PATCH" && teamMatch) {
        const body = await readJson(req);
        const member = await parityStore.toggleTeamMember(teamMatch[1], body.is_active);
        return member ? send(res, 200, { member }) : send(res, 404, { error: "Team member not found" });
      }
      if (req.method === "DELETE" && teamMatch) {
        return send(res, 200, await parityStore.deleteTeamMember(teamMatch[1]));
      }

      // ---- Owner Password Change & 6-Digit Email Reset ----
      if (req.method === "POST" && url.pathname === "/api/admin/auth/change-password") {
        const body = await readJson(req);
        const newPassword = String(body.newPassword || "");
        if (newPassword.length < 8) {
          return send(res, 400, { error: "New password must be at least 8 characters." });
        }
        await supabase.updateAuthUserPassword(admin.id, newPassword);
        void accessGuard.logSecurityEvent({
          eventType: "admin_password_changed",
          severity: "high",
          actorId: admin.id,
          rawIp: clientIp,
          route: url.pathname,
        });
        return send(res, 200, { ok: true, message: "Password updated. Sign in again on other devices." });
      }

      if (req.method === "POST" && url.pathname === "/api/admin/auth/reset-code") {
        const targetEmail = String(admin.email || "").trim().toLowerCase();
        if (!targetEmail) return send(res, 400, { error: "Admin email not available." });
        const code = parityStore.createResetCode(targetEmail, admin.id);
        const out = await notifier.sendAlert({
          subject: "COKITOMI Admin — Your 6-Digit Password Reset Code",
          text: `Your 6-digit COKITOMI Admin password reset code is: ${code} (expires in 15 minutes).`,
          html: `<p>Your 6-digit COKITOMI Admin password reset code is:</p><h2 style="letter-spacing:4px;">${code}</h2><p>This code expires in 15 minutes.</p>`,
        });
        return send(res, 200, {
          sent: Boolean(out.emailSent),
          email: targetEmail,
          reason: out.skippedReason || null,
        });
      }

      if (req.method === "POST" && url.pathname === "/api/admin/auth/reset-confirm") {
        const body = await readJson(req);
        const targetEmail = String(body.email || admin.email || "").trim().toLowerCase();
        const code = String(body.code || "").trim();
        const newPassword = String(body.newPassword || "");
        if (newPassword.length < 8) {
          return send(res, 400, { error: "New password must be at least 8 characters." });
        }
        const check = parityStore.verifyResetCode(targetEmail, code);
        if (!check.valid) {
          return send(res, 400, { error: check.reason });
        }
        await supabase.updateAuthUserPassword(check.userId || admin.id, newPassword);
        void accessGuard.logSecurityEvent({
          eventType: "admin_password_reset_confirmed",
          severity: "high",
          actorId: admin.id,
          rawIp: clientIp,
          route: url.pathname,
        });
        return send(res, 200, { ok: true, message: "Password reset successfully." });
      }

      if (req.method === "GET" && url.pathname === "/api/admin/apps") {
        return send(res, 200, { apps: parityStore.listInstalledApps() });
      }
      if (req.method === "POST" && url.pathname === "/api/admin/apps") {
        const body = await readJson(req);
        const app = parityStore.addInstalledApp(body);
        return send(res, 201, { app });
      }
      const appMatch = url.pathname.match(/^\/api\/admin\/apps\/([a-z0-9_]+)$/i);
      if (req.method === "PATCH" && appMatch) {
        const body = await readJson(req);
        const app = parityStore.toggleInstalledApp(appMatch[1], body.enabled);
        return app ? send(res, 200, { app }) : send(res, 404, { error: "App not found" });
      }

      // Analytics Summary
      if (req.method === "GET" && url.pathname === "/api/admin/analytics/summary") {
        const paymentConfigured = payGuard.isConfigured();
        const [orders, customers, checkoutSessions, snapshots, trafficEvents] = await Promise.all([
          supabase.listOrdersForReporting({ limit: 1000 }),
          supabase.listCustomerProfilesForReporting({ limit: 1000 }),
          supabase.listCheckoutSessionsForReporting({ limit: 1000 }),
          supabase.listMarketingCampaignSnapshots({ limit: 1000 }).catch(() => []),
          supabase.listTrafficEvents({ days: 7, limit: 2000 }).catch(() => []),
        ]);
        const paidOrderIds = orders
          .filter((o) => o.payment_reference && ["paid", "submitted_to_supplier", "processing", "shipped", "delivered"].includes(o.status))
          .map((o) => o.id);
        const orderItems = paidOrderIds.length ? await supabase.listOrderItemsForOrders(paidOrderIds) : [];
        return send(res, 200, {
          analytics: buildAnalyticsSummary({
            orders,
            orderItems,
            customers,
            checkoutSessions,
            marketingSnapshots: snapshots,
            trafficEvents,
            paymentConfigured,
            analyticsProvider: config.analyticsProvider || "cokitomi_first_party",
            analyticsConfigured: true,
          }),
        });
      }

      // Security & Settings Platform Status (read-only, zero secrets)
      if (req.method === "GET" && url.pathname === "/api/admin/settings/status") {
        const [aeStatus, metaStatus, tiktokStatus] = await Promise.all([
          aliexpress.isConfigured() ? aliexpress.getConnectionStatus().catch(() => ({ connected: false })) : Promise.resolve({ configured: false, connected: false }),
          metaMarketing.getConnectionStatus(),
          tiktokMarketing.getConnectionStatus(),
        ]);
        return send(res, 200, {
          cse: {
            accessGuard: { active: true, mode: "JWT + UUID allowlist + sliding-window rate limit + audit log" },
            priceGuard: { active: true, mode: "Server-side DB price verification + signed quote_hash + max 50% discount cap" },
            payGuard: { active: payGuard.isConfigured(), mode: payGuard.isConfigured() ? "Stripe Checkout + HMAC webhook active" : "Awaiting STRIPE_SECRET_KEY & STRIPE_WEBHOOK_SECRET" },
            orderGuard: { active: true, mode: "Order FSM + HTTPS tracking validation + FraudMonitor hold enforcement" },
            fraudMonitor: { active: true, mode: "Allow / Review / Block risk scoring active on checkout" },
          },
          integrations: {
            supabase: { configured: true, rls: "Enforced (0 warnings)" },
            aliexpress: {
              configured: aliexpress.isConfigured(),
              connected: Boolean(aeStatus?.connected),
              orderingEnabled: config.aliexpressOrderingEnabled,
              targetMarginPercent: Math.round((config.targetMargin || 0.5) * 100),
            },
            stripe: { configured: payGuard.isConfigured() },
            meta: { configured: metaStatus.configured, connected: metaStatus.connected, readOnly: metaStatus.readOnlyMode },
            tiktok: { configured: tiktokStatus.configured, connected: tiktokStatus.connected, readOnly: tiktokStatus.readOnlyMode },
            webAnalytics: { configured: true, provider: config.analyticsProvider || "cokitomi_first_party" },
            notifications: notifier.getStatus(),
          },
        });
      }

      // Send a test order/sale email notification
      if (req.method === "POST" && url.pathname === "/api/admin/settings/test-email") {
        const result = await notifier.notifyOrderEvent({
          kind: "paid_sale",
          order: {
            id: "test-alert",
            order_number: "COK-TEST-0001",
            email: admin.email || "owner@cokitomi.shop",
            status: "paid",
            currency: "USD",
            total: 49.99,
          },
          note: "This is a test sale alert from COKITOMI Admin → Security & Settings.",
        });
        return send(res, 200, { sent: Boolean(result.emailSent), reason: result.skippedReason || null });
      }

      // Read-only customer management
      if (req.method === "GET" && url.pathname === "/api/admin/customers") {
        const pagination = getPagination(url);
        if (!pagination) {
          return send(res, 400, { error: "Invalid pagination parameters" });
        }

        const search = url.searchParams.get("search");
        if (search && search.length > 120) {
          return send(res, 400, { error: "Search term is too long" });
        }

        const customers = await supabase.listCustomers({
          ...pagination,
          search: search || null,
        });
        return send(res, 200, customers);
      }

      const customerMatch = url.pathname.match(
        /^\/api\/admin\/customers\/([^/]+)$/,
      );
      if (req.method === "GET" && customerMatch) {
        const id = customerMatch[1];
        if (!UUID_PATTERN.test(id)) {
          return send(res, 400, { error: "Invalid customer ID" });
        }
        const customer = await supabase.getCustomer(id);
        return customer
          ? send(res, 200, { customer })
          : send(res, 404, { error: "Customer not found" });
      }

      // AliExpress Open Service supplier endpoints
      if (req.method === "GET" && url.pathname === "/api/admin/aliexpress/status") {
        return send(res, 200, {
          aliexpress: await aliexpress.getConnectionStatus(),
        });
      }

      if (req.method === "POST" && url.pathname === "/api/admin/aliexpress/oauth/start") {
        if (!aliexpress.isConfigured()) {
          return send(res, 503, {
            error: "AliExpress credentials (ALIEXPRESS_APP_KEY, ALIEXPRESS_APP_SECRET, ALIEXPRESS_REDIRECT_URI) are not configured on the server.",
          });
        }
        return send(res, 200, await aliexpress.createAuthorizationUrlAsync({ adminId: admin.id }));
      }

      if (req.method === "POST" && url.pathname === "/api/admin/aliexpress/research") {
        if (!aliexpress.isConfigured()) {
          return send(res, 503, {
            error: "AliExpress credentials are not configured on the server.",
          });
        }
        const body = await readJson(req);
        const category = body.category === undefined ? "teddy_bears" : body.category;
        const season = body.season === undefined ? "year_round" : body.season;
        const keywords = body.keywords === undefined ? undefined : body.keywords;
        if (!["teddy_bears", "rose_bouquets", "romantic_gifts"].includes(category)) {
          return send(res, 400, { error: "Invalid research category" });
        }
        if (!["year_round", "christmas_2026", "new_year_2027", "valentines_2027"].includes(season)) {
          return send(res, 400, { error: "Invalid research occasion / season" });
        }
        if (
          keywords !== undefined &&
          (!Array.isArray(keywords) || keywords.some((x) => typeof x !== "string" || x.length > 80))
        ) {
          return send(res, 400, { error: "keywords must be an array of short search terms" });
        }
        const result = await aliexpressDiscovery.research({ category, season, keywords });
        return send(res, 200, result);
      }

      if (req.method === "POST" && url.pathname === "/api/admin/aliexpress/inventory/sync") {
        if (!aliexpress.isConfigured()) {
          return send(res, 503, { error: "AliExpress credentials are not configured on the server." });
        }
        const products = await supabase.listProducts();
        const syncSummary = await aliexpressDiscovery.syncCatalogueInventory(products);
        return send(res, 200, syncSummary);
      }

      if (req.method === "POST" && url.pathname === "/api/admin/aliexpress/orders/prepare") {
        const body = await readJson(req);
        const payload = aliexpress.buildPlaceOrderPayload(body);
        return send(res, 200, {
          prepared: true,
          orderingEnabled: config.aliexpressOrderingEnabled,
          payload,
        });
      }

      // List storefront products
      if (
        req.method === "GET" &&
        url.pathname === "/api/admin/products"
      ) {
        return send(res, 200, {
          products: await supabase.listProducts(),
        });
      }

      // Manually create a storefront product
      if (
        req.method === "POST" &&
        url.pathname === "/api/admin/products"
      ) {
        const input = validateProductChanges(await readJson(req));

        if (
          !input.name ||
          !input.slug ||
          input.price === undefined
        ) {
          return send(res, 400, {
            error: "Product name, slug and price are required",
          });
        }

        try {
          const product = await supabase.createProduct({
            ...input,
            currency: input.currency || "USD",
            is_active: false,
          });

          return send(res, 201, { product });
        } catch (error) {
          if (error.providerCode === "23505") {
            return send(res, 409, {
              error: "A product with this slug already exists",
            });
          }

          throw error;
        }
      }

      // Match individual product IDs
      const productMatch = url.pathname.match(
        /^\/api\/admin\/products\/(\d+)$/,
      );

      // Edit an existing product
      if (req.method === "PATCH" && productMatch) {
        const changes = validateProductChanges(
          await readJson(req),
        );

        try {
          const updated = await supabase.updateProduct(
            productMatch[1],
            changes,
          );

          return updated
            ? send(res, 200, { product: updated })
            : send(res, 404, { error: "Product not found" });
        } catch (error) {
          if (error.providerCode === "23514") {
            return send(res, 409, {
              error:
                "A product linked to a rejected recommendation must be approved before activation",
            });
          }

          if (error.providerCode === "23505") {
            return send(res, 409, {
              error: "A product with this slug already exists",
            });
          }

          throw error;
        }
      }

      // Delete a product
      if (req.method === "DELETE" && productMatch) {
        const deleted = await supabase.deleteProduct(
          productMatch[1],
        );

        return deleted
          ? send(res, 200, {
              deleted: true,
              id: productMatch[1],
            })
          : send(res, 404, {
              error: "Product not found",
            });
      }

      // List supplier recommendations
      if (
        req.method === "GET" &&
        url.pathname === "/api/admin/recommendations"
      ) {
        const status =
          url.searchParams.get("status") || "pending";

        const limit = Math.min(
          100,
          Math.max(
            1,
            Number(url.searchParams.get("limit") || 50),
          ),
        );

        if (
          !["pending", "approved", "rejected", "trash"].includes(status)
        ) {
          return send(res, 400, {
            error: "Invalid status",
          });
        }

        return send(res, 200, {
          recommendations: await supabase.listRecommendations(
            status,
            limit,
          ),
        });
      }

      // Move one unpublished recommendation into recoverable trash.
      const deleteRecommendationMatch = url.pathname.match(
        /^\/api\/admin\/recommendations\/([0-9a-f-]{36})$/i,
      );
      if (req.method === "DELETE" && deleteRecommendationMatch) {
        const id = deleteRecommendationMatch[1];
        if (!UUID_PATTERN.test(id)) {
          return send(res, 400, { error: "Invalid recommendation ID" });
        }
        if (url.searchParams.get("permanent") === "true") {
          const deleted = await supabase.permanentlyDeleteTrashedRecommendation(id);
          return deleted ? send(res, 200, { permanentlyDeleted: true, id: deleted.id }) : send(res, 404, { error: "Recommendation not found in Trash, or it is already published" });
        }
        const archived = await supabase.archiveRecommendation(id);
        return archived
          ? send(res, 200, { archived: true, id: archived.id })
          : send(res, 404, { error: "Recommendation not found, already in trash, or already published" });
      }

      // Bulk cleanup moves pending or rejected, unpublished recommendations into recoverable trash.
      if (req.method === "DELETE" && url.pathname === "/api/admin/recommendations") {
        const status = url.searchParams.get("status");
        if (status === "trash" && url.searchParams.get("permanent") === "true") {
          const deleted = await supabase.permanentlyDeleteTrash();
          return send(res, 200, { permanentlyDeleted: true, count: deleted.length });
        }
        if (status === "pending") {
          const archived = await supabase.archivePendingRecommendations();
          return send(res, 200, { archived: true, count: archived.length });
        }
        if (status !== "rejected") return send(res, 400, { error: "Bulk archive is only available for pending or rejected recommendations" });
        const archived = await supabase.archiveRejectedRecommendations();
        return send(res, 200, { archived: true, count: archived.length });
      }

            const restoreRecommendationMatch = url.pathname.match(
        /^\/api\/admin\/recommendations\/([0-9a-f-]{36})\/restore$/i,
      );
      if (req.method === "POST" && restoreRecommendationMatch) {
        const id = restoreRecommendationMatch[1];
        if (!UUID_PATTERN.test(id)) return send(res, 400, { error: "Invalid recommendation ID" });
        const restored = await supabase.restoreRecommendation(id);
        return restored
          ? send(res, 200, { restored: true, id: restored.id })
          : send(res, 404, { error: "Recommendation not found in trash, or it is already published" });
      }

      const requeueRecommendationMatch = url.pathname.match(
        /^\/api\/admin\/recommendations\/([0-9a-f-]{36})\/requeue$/i,
      );
      if (req.method === "POST" && requeueRecommendationMatch) {
        const id = requeueRecommendationMatch[1];
        if (!UUID_PATTERN.test(id)) return send(res, 400, { error: "Invalid recommendation ID" });
        const updated = await supabase.moveRejectedToPending(id);
        return updated ? send(res, 200, { movedToPending: true, id: updated.id }) : send(res, 404, { error: "Recommendation not found in Rejected, or already published/archived" });
      }
// Match supplier recommendation IDs
      const match = url.pathname.match(
        /^\/api\/admin\/recommendations\/([0-9a-f-]{36})$/i,
      );

      const refreshPricingMatch = url.pathname.match(
        /^\/api\/admin\/recommendations\/([0-9a-f-]{36})\/refresh-pricing$/i,
      );

      if (req.method === "POST" && refreshPricingMatch) {
        const rec = await supabase.getRecommendationById(refreshPricingMatch[1]);
        if (!rec) return send(res, 404, { error: "Recommendation not found" });
        const isAe = rec.supplier === "AliExpress"
          || rec.supplier_data?.supplier === "AliExpress"
          || String(rec.cj_product_id || "").startsWith("ae:");
        if (!isAe) {
          return send(res, 400, { error: "Live US pricing refresh is currently supported for AliExpress recommendations" });
        }
        if (!aliexpress.isConfigured()) {
          return send(res, 503, { error: "AliExpress supplier integration is not configured" });
        }
        const updated = await aliexpressDiscovery.refreshRecommendationPricing(rec);
        return send(res, 200, { recommendation: updated });
      }

      const publishMatch = url.pathname.match(
        /^\/api\/admin\/recommendations\/([0-9a-f-]{36})\/publish$/i,
      );

      // Publish an approved supplier recommendation (auto-computing 50% net-margin price if omitted)
      if (req.method === "POST" && publishMatch) {
        const input = validatePublishRequest(
          await readJson(req),
        );

        let effectivePrice = input.price;
        const pricingMode = effectivePrice === null ? "auto_50_percent_margin" : "manual_override";

        if (effectivePrice === null) {
          let rec = await supabase.getRecommendationById(publishMatch[1]);
          if (!rec) {
            return send(res, 404, { error: "Recommendation not found" });
          }
          const hasVerifiedPrice = (row) => (
            row?.supplier_data?.price_verified === true
            && row?.shipping_cost !== null
            && row?.shipping_cost !== undefined
            && Number(row?.suggested_retail_price) > 0
          );
          if (!hasVerifiedPrice(rec)) {
            const isAe = rec.supplier === "AliExpress"
              || rec.supplier_data?.supplier === "AliExpress"
              || String(rec.cj_product_id || "").startsWith("ae:");
            if (isAe && aliexpress.isConfigured()) {
              rec = await aliexpressDiscovery.refreshRecommendationPricing(rec);
            }
          }
          if (!hasVerifiedPrice(rec)) {
            return send(res, 409, {
              error: "Could not verify live US shipping and supplier cost automatically to compute the 50% profit price. Try refreshing pricing or enter a manual retail price override.",
            });
          }
          effectivePrice = Number(Number(rec.suggested_retail_price).toFixed(2));
        }

        try {
          const product = await supabase.publishRecommendation(
            publishMatch[1],
            { ...input, price: effectivePrice },
          );

          return product
            ? send(res, 200, {
                product,
                published: true,
                pricing_mode: pricingMode,
                applied_price: effectivePrice,
              })
            : send(res, 404, {
                error: "Recommendation not found",
              });
        } catch (error) {
          if (
            error.httpStatus === 409 ||
            error.providerCode === "23505"
          ) {
            return send(res, 409, {
              error:
                "A product with this supplier ID or slug already exists",
            });
          }

          if (
            error.httpStatus === 400 ||
            error.providerCode === "22023"
          ) {
            return send(res, 409, {
              error:
                "Recommendation is not publishable or its information is incomplete",
            });
          }

          throw error;
        }
      }

      // Approve, reject or return a recommendation to pending
      if (req.method === "PATCH" && match) {
        const body = await readJson(req);

        if (
          !["pending", "approved", "rejected"].includes(body.status)
        ) {
          return send(res, 400, {
            error:
              "status must be pending, approved or rejected",
          });
        }

        const notes =
          typeof body.notes === "string"
            ? body.notes.slice(0, 2000)
            : null;

        const updated = await supabase.updateRecommendation(
          match[1],
          body.status,
          admin.id,
          notes,
        );

        const recommendation = Array.isArray(updated)
          ? updated[0] || null
          : updated;

        return send(
          res,
          recommendation ? 200 : 404,
          { recommendation },
        );
      }
    }

    return send(res, 404, { error: "Not found" });

  } catch (error) {
    // Safe diagnostics. Never log request headers, tokens,
    // passwords, CJ payloads, or environment variables.
    console.error(
      JSON.stringify({
        requestId,
        method: req.method,
        path: req.url?.split("?")[0] || null,
        errorName: error?.name || "Error",
        httpStatus: error?.httpStatus || null,
        providerCode: error?.providerCode || null,
        requestStatus: error?.status || null,
        timeoutFailure: error?.timeoutFailure || false,
        networkFailure: error?.networkFailure || false,
        protocolFailure: error?.protocolFailure || false,
        discoveryDiagnostics: error?.discoveryDiagnostics || null,
      }),
    );

    return send(
      res,
      error.status || 500,
      {
        error: error.status
          ? error.message
          : "Internal service error",
        requestId,
        ...(error?.discoveryDiagnostics ? { diagnostics: error.discoveryDiagnostics } : {}),
      },
    );
  }
});

server.listen(
  config.port,
  "0.0.0.0",
  () => {
    console.log(
      JSON.stringify({
        event: "server_started",
        port: config.port,
      }),
    );

    // Scheduled 6-hour AliExpress inventory sync when connected
    if (aliexpress.isConfigured()) {
      const SIX_HOURS_MS = 6 * 60 * 60 * 1000;
      const timer = setInterval(() => {
        void aliexpressDiscovery.syncInventory?.().catch(() => {});
      }, SIX_HOURS_MS);
      if (typeof timer.unref === "function") timer.unref();
    }

    // Scheduled 30-minute abandoned checkout auto-sweep
    const THIRTY_MIN_MS = 30 * 60 * 1000;
    const sweepTimer = setInterval(() => {
      void (async () => {
        const now = Date.now();
        const recoverUrl = `${config.storefrontBaseUrl.replace(/\/$/, "")}/cart.html?recover=1`;
        const open = (await parityStore.listAbandonedCheckouts()).filter((a) => {
          const age = now - new Date(a.updated_at || a.created_at).getTime();
          return a.status === "open" && age >= THIRTY_MIN_MS;
        });
        for (const item of open) {
          await notifier.sendAlert({
            subject: "You left a thoughtful COKITOMI gift in your bag ♡",
            text: `Your COKITOMI gift bag ($${Number(item.subtotal || 0).toFixed(2)}) is waiting: ${recoverUrl}`,
            html: `<p>Your COKITOMI gift bag ($${Number(item.subtotal || 0).toFixed(2)}) is waiting.</p><p><a href="${recoverUrl}">Return to your bag →</a></p>`,
          }).catch(() => {});
          await parityStore.markAbandonedStatus(item.session_id, "notified", { notified_at: new Date().toISOString() });
        }
      })().catch(() => {});
    }, THIRTY_MIN_MS);
    if (typeof sweepTimer.unref === "function") sweepTimer.unref();
  },
);

for (const signal of ["SIGTERM", "SIGINT"]) {
  process.on(signal, () =>
    server.close(() => process.exit(0)),
  );
}
