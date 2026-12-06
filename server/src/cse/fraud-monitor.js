const DISPOSABLE_EMAIL_DOMAINS = new Set([
  "mailinator.com",
  "10minutemail.com",
  "guerrillamail.com",
  "tempmail.com",
  "yopmail.com",
  "trashmail.com",
]);

const MAX_TRACKED_SUBJECTS = 5000;

export class FraudMonitor {
  constructor({ nowImpl = Date.now } = {}) {
    this.nowImpl = nowImpl;
    this.ipCheckoutHistory = new Map();
    this.emailCheckoutHistory = new Map();
  }

  #recordAttempt(store, key, now, windowMs) {
    const recent = (store.get(key) || []).filter((ts) => now - ts < windowMs);
    recent.push(now);
    store.delete(key);
    store.set(key, recent);
    if (store.size > MAX_TRACKED_SUBJECTS) {
      const oldestKey = store.keys().next().value;
      if (oldestKey !== undefined) store.delete(oldestKey);
    }
    return recent;
  }

  evaluateCheckout({
    ipHash,
    email,
    quote,
    shippingAddress,
    clientPriceTampered = false,
  }) {
    const now = this.nowImpl();
    const hourMs = 60 * 60 * 1000;
    let score = 0;
    const reasons = [];

    if (clientPriceTampered) {
      score += 45;
      reasons.push("client_price_mismatch_detected");
    }

    const emailDomain = String(email || "").split("@")[1]?.toLowerCase() || "";
    if (DISPOSABLE_EMAIL_DOMAINS.has(emailDomain)) {
      score += 35;
      reasons.push("disposable_email_domain");
    }

    const totalQty = (quote?.items || []).reduce((sum, item) => sum + (item.quantity || 0), 0);
    if (totalQty >= 12) {
      score += 25;
      reasons.push("high_item_quantity");
    }
    if (Number(quote?.total || 0) >= 500) {
      score += 25;
      reasons.push("high_order_value_review");
    }
    if (Number(quote?.total || 0) >= 1500) {
      score += 35;
      reasons.push("very_high_order_value");
    }

    if (shippingAddress?.country && shippingAddress.country !== "US") {
      score += 15;
      reasons.push("international_shipping_destination");
    }

    // Velocity tracking per IP hash & email (bounded LRU map)
    if (ipHash) {
      const ipAttempts = this.#recordAttempt(this.ipCheckoutHistory, ipHash, now, hourMs);
      if (ipAttempts.length > 12) {
        score += 50;
        reasons.push("excessive_ip_checkout_velocity");
      } else if (ipAttempts.length > 6) {
        score += 25;
        reasons.push("elevated_ip_checkout_velocity");
      }
    }

    if (email) {
      const emailKey = email.toLowerCase();
      const emailAttempts = this.#recordAttempt(this.emailCheckoutHistory, emailKey, now, hourMs);
      if (emailAttempts.length > 8) {
        score += 40;
        reasons.push("excessive_email_checkout_velocity");
      }
    }

    const boundedScore = Math.min(100, Math.max(0, score));
    const decision = boundedScore >= 75 ? "block" : boundedScore >= 40 ? "review" : "allow";

    return {
      score: boundedScore,
      decision,
      reasons,
    };
  }
}
