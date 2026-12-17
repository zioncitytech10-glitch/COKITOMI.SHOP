import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { AccessGuard } from "../src/cse/access-guard.js";
import { PriceGuard } from "../src/cse/price-guard.js";
import { FraudMonitor } from "../src/cse/fraud-monitor.js";
import { PayGuard, verifyStripeWebhookSignature } from "../src/cse/pay-guard.js";
import { OrderGuard, isValidOrderTransition } from "../src/cse/order-guard.js";

test("PriceGuard ignores tampered client prices, enforces discount caps, and computes verified shipping", async () => {
  const supabase = {
    async getActiveProductsByIds() {
      return [
        { id: 1, slug: "amigo-classic-teddy", name: "Amigo Classic Teddy", price: 30.00, currency: "USD", stock_quantity: 10, is_active: true },
        { id: 2, slug: "rose-hug-teddy", name: "Rose Hug Teddy", price: 50.00, currency: "USD", stock_quantity: 5, is_active: true },
      ];
    },
    async getDiscountCode(code) {
      if (code === "LOVE10") {
        return { code: "LOVE10", discount_type: "percent", discount_value: 10, min_subtotal: 40, max_uses: 100, uses_count: 2, is_active: true };
      }
      return null;
    },
  };

  const pg = new PriceGuard({ supabase, signingSecret: "test-signing-key" });

  // Attempt client price tampering ($0.01 submitted vs $30.00 in DB)
  const quote1 = await pg.calculateAuthoritativeQuote({
    items: [{ productId: 1, quantity: 2, price: 0.01 }],
    shippingAddress: { country: "US" },
  });
  assert.equal(quote1.subtotal, 60.00);
  assert.equal(quote1.shippingTotal, 6.99); // < $75 US
  assert.equal(quote1.total, 66.99);
  assert.equal(quote1.clientPriceTampered, true);
  assert.match(quote1.quoteHash, /^[0-9a-f]{64}$/);

  // Free US shipping over $75 after valid 10% discount ($110 - $11 = $99 >= $75 -> $0 shipping)
  const quote2 = await pg.calculateAuthoritativeQuote({
    items: [
      { productId: 1, quantity: 2 },
      { productId: 2, quantity: 1 },
    ],
    discountCode: "love10",
    shippingAddress: { country: "US" },
  });
  assert.equal(quote2.subtotal, 110.00);
  assert.equal(quote2.discountTotal, 11.00);
  assert.equal(quote2.shippingTotal, 0);
  assert.equal(quote2.total, 99.00);
  assert.equal(quote2.clientPriceTampered, false);

  // Stock check blocks overselling
  await assert.rejects(
    pg.calculateAuthoritativeQuote({
      items: [{ productId: 2, quantity: 6 }],
      shippingAddress: { country: "US" },
    }),
    { status: 409 },
  );
});

test("AccessGuard enforces sliding-window rate limits, hashes IPs, and strips secrets from audit logs", async () => {
  let now = 1_700_000_000_000;
  const logged = [];
  const guard = new AccessGuard({
    ipHashSalt: "salt-123",
    nowImpl: () => now,
    supabase: {
      async insertSecurityAuditLog(entry) { logged.push(entry); },
    },
  });

  const ip = "203.0.113.42";
  const hash = guard.hashIp(ip);
  assert.equal(hash.length, 32);
  assert.ok(!hash.includes("203.0.113"));

  assert.equal(guard.checkRateLimit({ bucket: "test", subject: ip, maxRequests: 2, windowMs: 60_000 }).allowed, true);
  assert.equal(guard.checkRateLimit({ bucket: "test", subject: ip, maxRequests: 2, windowMs: 60_000 }).allowed, true);
  const third = guard.checkRateLimit({ bucket: "test", subject: ip, maxRequests: 2, windowMs: 60_000 });
  assert.equal(third.allowed, false);
  assert.ok(third.retryAfterSec > 0);

  await guard.logSecurityEvent({
    eventType: "test_event",
    severity: "warn",
    rawIp: ip,
    route: "/api/checkout/session",
    details: { reason: "rate_limit", access_token: "DO_NOT_LOG", apiSecret: "DO_NOT_LOG" },
  });
  assert.equal(logged.length, 1);
  assert.equal(logged[0].ip_hash, hash);
  assert.equal(logged[0].details.reason, "rate_limit");
  assert.equal(logged[0].details.access_token, undefined);
  assert.equal(logged[0].details.apiSecret, undefined);
});

test("FraudMonitor distinguishes clean, review, and block risk profiles", () => {
  const fm = new FraudMonitor();

  const clean = fm.evaluateCheckout({
    ipHash: "ip-clean",
    email: "alice@example.com",
    quote: { items: [{ quantity: 1 }], total: 39.99 },
    shippingAddress: { country: "US" },
  });
  assert.equal(clean.decision, "allow");

  const flagged = fm.evaluateCheckout({
    ipHash: "ip-tamper",
    email: "buyer@example.com",
    quote: { items: [{ quantity: 1 }], total: 39.99 },
    shippingAddress: { country: "US" },
    clientPriceTampered: true,
  });
  assert.equal(flagged.decision, "review");

  const blocked = fm.evaluateCheckout({
    ipHash: "ip-bad",
    email: "throwaway@mailinator.com",
    quote: { items: [{ quantity: 15 }], total: 1600 },
    shippingAddress: { country: "CA" },
    clientPriceTampered: true,
  });
  assert.equal(blocked.decision, "block");
});

test("PayGuard verifies Stripe HMAC signatures, blocks replays, and commits paid orders idempotently", async () => {
  const webhookSecret = "whsec_test_secret_999";
  const nowSec = 1_765_000_100;
  const payloadObj = {
    id: "evt_12345",
    type: "checkout.session.completed",
    data: {
      object: {
        id: "cs_test_999",
        payment_status: "paid",
        payment_intent: "pi_test_888",
        amount_total: 4198,
        currency: "usd",
        metadata: { cokitomi_session_id: "11111111-2222-4333-8444-555555555555" },
      },
    },
  };
  const rawBody = JSON.stringify(payloadObj);
  const validSigHex = createHmac("sha256", webhookSecret).update(`${nowSec}.${rawBody}`).digest("hex");
  const validHeader = `t=${nowSec},v1=${validSigHex}`;

  assert.equal(verifyStripeWebhookSignature(rawBody, validHeader, webhookSecret, nowSec), true);
  // Stale timestamp (>5 min) rejected
  assert.equal(verifyStripeWebhookSignature(rawBody, validHeader, webhookSecret, nowSec + 400), false);
  // Tampered body rejected
  assert.equal(verifyStripeWebhookSignature(`${rawBody} `, validHeader, webhookSecret, nowSec), false);

  const eventsSeen = new Map();
  let committedCalls = 0;
  const payGuard = new PayGuard({
    stripeSecretKey: "sk_test_123",
    stripeWebhookSecret: webhookSecret,
    nowImpl: () => nowSec * 1000,
    supabase: {
      async getPaymentEvent(id) { return eventsSeen.get(id) || null; },
      async recordPaymentEvent(rec) { eventsSeen.set(rec.event_id, rec); return rec; },
      async commitPaidOrderFromSession(args) {
        committedCalls++;
        assert.equal(args.amountPaid, 41.98);
        assert.equal(args.currency, "USD");
        return { id: "aaaa1111-bbbb-4ccc-8ddd-eeeeffff0000", order_number: args.orderNumber, total: "41.98" };
      },
    },
  });

  const first = await payGuard.handleStripeWebhook(rawBody, validHeader);
  assert.equal(first.processed, true);
  assert.equal(committedCalls, 1);

  // Replayed webhook event is ignored idempotently without re-committing order
  const replay = await payGuard.handleStripeWebhook(rawBody, validHeader);
  assert.equal(replay.duplicate, true);
  assert.equal(committedCalls, 1);
});

test("OrderGuard enforces order FSM, blocks supplier submission on FraudMonitor review hold, and validates HTTPS tracking", async () => {
  assert.equal(isValidOrderTransition("paid", "submitted_to_supplier"), true);
  assert.equal(isValidOrderTransition("delivered", "pending"), false);

  let storedOrder = {
    id: "11111111-2222-4333-8444-555555555555",
    order_number: "COK-20261205-AB12CD",
    status: "paid",
    fraud_decision: "review",
    shipping_name: "Alex Smith",
    shipping_address: { fullName: "Alex Smith", line1: "100 Main St", city: "Dallas", state: "TX", postalCode: "75201", country: "US", phone: "2145550100" },
    items: [{ supplier_product_id: "100500999", quantity: 1, variant_id: "14:193#Brown" }],
  };

  const orderGuard = new OrderGuard({
    supabase: {
      async getOrder() { return storedOrder; },
      async updateOrder(_id, patch) {
        storedOrder = { ...storedOrder, ...patch };
        return storedOrder;
      },
    },
  });

  // Cannot submit to supplier while fraud_decision === 'review'
  await assert.rejects(
    orderGuard.updateOrderByAdmin(storedOrder.id, { status: "submitted_to_supplier" }),
    { status: 409 },
  );

  // Non-HTTPS tracking URL rejected
  await assert.rejects(
    orderGuard.updateOrderByAdmin(storedOrder.id, { tracking_url: "http://insecure.example/track" }),
    { status: 400 },
  );

  // Clear fraud hold + transition to submitted_to_supplier succeeds
  const cleared = await orderGuard.updateOrderByAdmin(storedOrder.id, {
    fraud_decision: "allow",
    status: "submitted_to_supplier",
    tracking_url: "https://global.cainiao.com/detail.htm?mailNoList=LP001",
  });
  assert.equal(cleared.status, "submitted_to_supplier");
  assert.equal(cleared.fraud_decision, "allow");
});

test("CSE hardening: OrderGuard blocks FraudMonitor 'block' holds, PayGuard enforces quote_hash integrity, and AccessGuard scrubs secret values", async () => {
  // 1. OrderGuard blocks 'block' decision across fulfilment states
  const blockedOrderGuard = new OrderGuard({
    supabase: {
      async getOrder() {
        return {
          id: "11111111-2222-4333-8444-666666666666",
          order_number: "COK-20261206-BLK001",
          status: "paid",
          fraud_decision: "block",
          items: [],
        };
      },
      async updateOrder() { throw new Error("Should not update blocked order"); },
    },
  });
  for (const forbiddenStatus of ["submitted_to_supplier", "processing", "shipped"]) {
    await assert.rejects(
      blockedOrderGuard.updateOrderByAdmin("11111111-2222-4333-8444-666666666666", { status: forbiddenStatus }),
      { status: 409 },
    );
  }

  // 2. PayGuard rejects tampered quote_hash or blocked session before committing order
  const webhookSecret = "whsec_integrity_test";
  const nowSec = 1_765_000_500;
  const tamperedEvent = JSON.stringify({
    id: "evt_tamper_quote",
    type: "checkout.session.completed",
    data: {
      object: {
        id: "cs_tamper",
        payment_status: "paid",
        payment_intent: "pi_tamper",
        amount_total: 3999,
        currency: "usd",
        metadata: {
          cokitomi_session_id: "11111111-2222-4333-8444-777777777777",
          quote_hash: "tampered_hash_000",
        },
      },
    },
  });
  const sig = createHmac("sha256", webhookSecret).update(`${nowSec}.${tamperedEvent}`).digest("hex");
  const pgIntegrity = new PayGuard({
    stripeSecretKey: "sk_test_integrity",
    stripeWebhookSecret: webhookSecret,
    nowImpl: () => nowSec * 1000,
    supabase: {
      async getPaymentEvent() { return null; },
      async getCheckoutSession() {
        return {
          id: "11111111-2222-4333-8444-777777777777",
          quote_hash: "authoritative_hash_999",
          total: 39.99,
          currency: "USD",
          status: "payment_pending",
          fraud_decision: "allow",
        };
      },
      async commitPaidOrderFromSession() { throw new Error("Must never commit mismatched quote_hash"); },
    },
  });
  await assert.rejects(
    pgIntegrity.handleStripeWebhook(tamperedEvent, `t=${nowSec},v1=${sig}`),
    { status: 409 },
  );

  // 3. AccessGuard scrubs JWTs, Stripe keys, and ciphertexts even under benign field names
  const auditEntries = [];
  const ag = new AccessGuard({
    supabase: { async insertSecurityAuditLog(e) { auditEntries.push(e); } },
  });
  await ag.logSecurityEvent({
    eventType: "value_scrub_test",
    details: {
      safeNote: "normal_text",
      leakedBearer: "Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjMifQ.sig",
      leakedStripe: "sk_live_ABCDEF1234567890",
      leakedCipher: "v1.abcdefghijkl.1234567890abcdef.payload",
    },
  });
  assert.deepEqual(auditEntries[0].details, { safeNote: "normal_text" });
});

test("CSE launch hardening: AccessGuard resists X-Forwarded-For spoofing and PayGuard rejects missing quote_hash or amount mismatch", async () => {
  const ag = new AccessGuard();
  assert.equal(
    ag.extractClientIp({ headers: { "x-forwarded-for": "1.2.3.4, 198.51.100.77" } }),
    "198.51.100.77",
  );
  assert.equal(
    ag.extractClientIp({ headers: { "cf-connecting-ip": "203.0.113.9", "x-forwarded-for": "1.2.3.4, 198.51.100.77" } }),
    "203.0.113.9",
  );

  const webhookSecret = "whsec_launch_hardening";
  const nowSec = 1_765_000_800;
  const makePg = (session) => new PayGuard({
    stripeSecretKey: "sk_test_launch",
    stripeWebhookSecret: webhookSecret,
    nowImpl: () => nowSec * 1000,
    supabase: {
      async getPaymentEvent() { return null; },
      async getCheckoutSession() { return session; },
      async commitPaidOrderFromSession() { throw new Error("Should not commit"); },
    },
  });

  // Missing quote_hash when session has one
  const missingHashBody = JSON.stringify({
    id: "evt_missing_hash",
    type: "checkout.session.completed",
    data: {
      object: {
        id: "cs_missing_hash",
        payment_status: "paid",
        payment_intent: "pi_missing_hash",
        amount_total: 4999,
        currency: "usd",
        metadata: { cokitomi_session_id: "11111111-2222-4333-8444-888888888888" },
      },
    },
  });
  const sigMissing = createHmac("sha256", webhookSecret).update(`${nowSec}.${missingHashBody}`).digest("hex");
  await assert.rejects(
    makePg({
      id: "11111111-2222-4333-8444-888888888888",
      quote_hash: "expected_hash_abc",
      total: 49.99,
      currency: "USD",
      status: "payment_pending",
      fraud_decision: "allow",
    }).handleStripeWebhook(missingHashBody, `t=${nowSec},v1=${sigMissing}`),
    { status: 409 },
  );

  // Amount mismatch
  const mismatchBody = JSON.stringify({
    id: "evt_amount_mismatch",
    type: "checkout.session.completed",
    data: {
      object: {
        id: "cs_amount_mismatch",
        payment_status: "paid",
        payment_intent: "pi_amount_mismatch",
        amount_total: 100,
        currency: "usd",
        metadata: {
          cokitomi_session_id: "11111111-2222-4333-8444-888888888888",
          quote_hash: "expected_hash_abc",
        },
      },
    },
  });
  const sigMismatch = createHmac("sha256", webhookSecret).update(`${nowSec}.${mismatchBody}`).digest("hex");
  await assert.rejects(
    makePg({
      id: "11111111-2222-4333-8444-888888888888",
      quote_hash: "expected_hash_abc",
      total: 49.99,
      currency: "USD",
      status: "payment_pending",
      fraud_decision: "allow",
    }).handleStripeWebhook(mismatchBody, `t=${nowSec},v1=${sigMismatch}`),
    { status: 409 },
  );
});
