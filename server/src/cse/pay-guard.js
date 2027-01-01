import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const STRIPE_API_BASE = "https://api.stripe.com/v1";
const WEBHOOK_TOLERANCE_SEC = 300; // 5 minutes

export function verifyStripeWebhookSignature(rawBody, signatureHeader, webhookSecret, nowSec = Math.floor(Date.now() / 1000)) {
  if (typeof rawBody !== "string" || typeof signatureHeader !== "string" || typeof webhookSecret !== "string" || !webhookSecret) {
    return false;
  }
  const parts = signatureHeader.split(",").map((part) => part.trim());
  const timestampPart = parts.find((p) => p.startsWith("t="));
  const v1Parts = parts.filter((p) => p.startsWith("v1=")).map((p) => p.slice(3));
  if (!timestampPart || !v1Parts.length) return false;

  const timestamp = Number(timestampPart.slice(2));
  if (!Number.isSafeInteger(timestamp) || Math.abs(nowSec - timestamp) > WEBHOOK_TOLERANCE_SEC) {
    return false;
  }

  const signedPayload = `${timestamp}.${rawBody}`;
  const expectedHex = createHmac("sha256", webhookSecret).update(signedPayload, "utf8").digest("hex");
  const expectedBuf = Buffer.from(expectedHex, "utf8");

  return v1Parts.some((candidate) => {
    if (candidate.length !== expectedHex.length) return false;
    return timingSafeEqual(Buffer.from(candidate, "utf8"), expectedBuf);
  });
}

export function generatePaymentUid(now = new Date()) {
  const ymd = `${now.getUTCFullYear()}${String(now.getUTCMonth() + 1).padStart(2, "0")}${String(now.getUTCDate()).padStart(2, "0")}`;
  return `PAY-${ymd}-${randomBytes(4).toString("hex").toUpperCase()}`;
}

export function generateOrderNumber(now = new Date()) {
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, "0");
  const d = String(now.getUTCDate()).padStart(2, "0");
  const rand = randomBytes(3).toString("hex").toUpperCase();
  return `COK-${y}${m}${d}-${rand}`;
}

export class PayGuard {
  constructor({
    stripeSecretKey = "",
    stripeWebhookSecret = "",
    storefrontBaseUrl = "",
    supabase,
    fetchImpl = fetch,
    nowImpl = Date.now,
  } = {}) {
    this.stripeSecretKey = String(stripeSecretKey || "").trim();
    this.stripeWebhookSecret = String(stripeWebhookSecret || "").trim();
    this.storefrontBaseUrl = String(storefrontBaseUrl || "").replace(/\/$/, "");
    this.supabase = supabase;
    this.fetchImpl = fetchImpl;
    this.nowImpl = nowImpl;
  }

  isConfigured() {
    return Boolean(this.stripeSecretKey && this.stripeWebhookSecret);
  }

  async createStripeRefund({ paymentIntentId, amount = null, reason = "requested_by_customer", idempotencyKey = "" } = {}) {
    if (!this.stripeSecretKey) {
      return { refunded: false, reason: "Stripe key not configured" };
    }
    const pi = String(paymentIntentId || "").trim();
    if (!pi) {
      return { refunded: false, reason: "Missing Stripe payment reference" };
    }
    const params = new URLSearchParams();
    params.set("payment_intent", pi);
    if (amount && Number(amount) > 0) {
      params.set("amount", String(Math.round(Number(amount) * 100)));
    }
    if (["duplicate", "fraudulent", "requested_by_customer"].includes(reason)) {
      params.set("reason", reason);
    }
    const res = await this.fetchImpl(`${STRIPE_API_BASE}/refunds`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.stripeSecretKey}`,
        "Content-Type": "application/x-www-form-urlencoded",
        ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
      },
      body: params.toString(),
      signal: AbortSignal.timeout(20_000),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.id) {
      return { refunded: false, reason: data?.error?.message || `Stripe refund HTTP ${res.status}` };
    }
    return { refunded: true, refundId: data.id, status: data.status };
  }

  async createStripeCheckoutForSession(checkoutSession, { successUrl, cancelUrl } = {}) {
    if (!this.isConfigured()) {
      const error = new Error("Online payment processing is not yet active (STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET are required on the server).");
      error.status = 503;
      error.code = "PAYMENT_PROVIDER_NOT_CONFIGURED";
      throw error;
    }
    if (!checkoutSession?.id || Number(checkoutSession.total) <= 0) {
      throw Object.assign(new Error("Invalid checkout session"), { status: 400 });
    }

    const params = new URLSearchParams();
    params.set("mode", "payment");
    params.set("client_reference_id", checkoutSession.id);
    params.set("customer_email", checkoutSession.email);
    params.set("success_url", successUrl || `${this.storefrontBaseUrl}/checkout.html?status=success&session_id={CHECKOUT_SESSION_ID}`);
    params.set("cancel_url", cancelUrl || `${this.storefrontBaseUrl}/checkout.html?status=cancelled`);
    params.set("metadata[cokitomi_session_id]", checkoutSession.id);
    params.set("metadata[quote_hash]", checkoutSession.quote_hash);

    // Pass a single authoritative PriceGuard total or exact line items matching session.total
    const totalCents = Math.round(Number(checkoutSession.total) * 100);
    params.set("line_items[0][quantity]", "1");
    params.set("line_items[0][price_data][currency]", String(checkoutSession.currency || "USD").toLowerCase());
    params.set("line_items[0][price_data][unit_amount]", String(totalCents));
    params.set(
      "line_items[0][price_data][product_data][name]",
      `COKITOMI Order (${Array.isArray(checkoutSession.items) ? checkoutSession.items.length : 1} item${checkoutSession.items?.length === 1 ? "" : "s"}, incl. shipping)`,
    );

    const response = await this.fetchImpl(`${STRIPE_API_BASE}/checkout/sessions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.stripeSecretKey}`,
        "Content-Type": "application/x-www-form-urlencoded",
        "Idempotency-Key": `cokitomi-checkout-${checkoutSession.id}`,
      },
      body: params.toString(),
      signal: AbortSignal.timeout(20_000),
    });

    const data = await response.json().catch(() => null);
    if (!response.ok || !data?.id || !data?.url) {
      const error = new Error("Payment provider could not initialize checkout session");
      error.status = 502;
      throw error;
    }

    await this.supabase.markCheckoutSessionPendingPayment(checkoutSession.id, {
      payment_provider: "stripe",
      payment_intent_id: data.id,
    });

    return {
      provider: "stripe",
      providerSessionId: data.id,
      checkoutUrl: data.url,
    };
  }

  async handleStripeWebhook(rawBody, signatureHeader) {
    if (!this.isConfigured()) {
      throw Object.assign(new Error("Webhook endpoint not configured"), { status: 503 });
    }
    const nowSec = Math.floor(this.nowImpl() / 1000);
    const valid = verifyStripeWebhookSignature(rawBody, signatureHeader, this.stripeWebhookSecret, nowSec);
    if (!valid) {
      throw Object.assign(new Error("Invalid payment webhook signature"), { status: 400 });
    }

    let event;
    try {
      event = JSON.parse(rawBody);
    } catch {
      throw Object.assign(new Error("Malformed webhook JSON"), { status: 400 });
    }

    if (!event?.id || typeof event.type !== "string") {
      throw Object.assign(new Error("Invalid webhook payload"), { status: 400 });
    }

    // Check idempotency ledger first
    const alreadyProcessed = await this.supabase.getPaymentEvent(event.id);
    if (alreadyProcessed) {
      return { duplicate: true, orderId: alreadyProcessed.order_id || null };
    }

    if (event.type !== "checkout.session.completed") {
      await this.supabase.recordPaymentEvent({
        provider: "stripe",
        event_id: event.id,
        event_type: event.type,
        status: "ignored",
      });
      return { ignored: true, eventType: event.type };
    }

    const obj = event.data?.object || {};
    if (obj.payment_status !== "paid") {
      await this.supabase.recordPaymentEvent({
        provider: "stripe",
        event_id: event.id,
        event_type: event.type,
        status: "ignored",
      });
      return { ignored: true, reason: "not_paid" };
    }

    const cokitomiSessionId = obj.metadata?.cokitomi_session_id || obj.client_reference_id;
    if (!cokitomiSessionId) {
      throw Object.assign(new Error("Missing COKITOMI checkout session reference"), { status: 400 });
    }

    const amountPaid = Number(obj.amount_total) / 100;
    const currency = String(obj.currency || "usd").toUpperCase();
    const paymentReference = String(obj.payment_intent || obj.id);

    if (typeof this.supabase?.getCheckoutSession === "function") {
      const storedSession = await this.supabase.getCheckoutSession(cokitomiSessionId);
      if (!storedSession) {
        throw Object.assign(new Error("Referenced checkout session does not exist"), { status: 400 });
      }
      if (storedSession.status === "cancelled" || storedSession.fraud_decision === "block") {
        throw Object.assign(new Error("Checkout session was cancelled or blocked by FraudMonitor"), { status: 409 });
      }
      if (storedSession.quote_hash && obj.metadata?.quote_hash !== storedSession.quote_hash) {
        throw Object.assign(new Error("PriceGuard quote integrity hash mismatch"), { status: 409 });
      }
      if (storedSession.currency && currency !== String(storedSession.currency).toUpperCase()) {
        throw Object.assign(new Error("Payment currency mismatch"), { status: 409 });
      }
      if (storedSession.total !== undefined && storedSession.total !== null && Math.abs(amountPaid - Number(storedSession.total)) > 0.01) {
        throw Object.assign(new Error("Paid amount does not match authoritative PriceGuard total"), { status: 409 });
      }
    }

    const order = await this.supabase.commitPaidOrderFromSession({
      sessionId: cokitomiSessionId,
      paymentProvider: "stripe",
      paymentReference,
      amountPaid,
      currency,
      orderNumber: generateOrderNumber(new Date(this.nowImpl())),
    });

    await this.supabase.recordPaymentEvent({
      provider: "stripe",
      event_id: event.id,
      event_type: event.type,
      payment_reference: paymentReference,
      order_id: order?.id || null,
      amount: amountPaid,
      currency,
      status: "processed",
    });

    return { processed: true, order };
  }
}
