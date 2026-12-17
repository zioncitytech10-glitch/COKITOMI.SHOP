import { createHash } from "node:crypto";

export class AccessGuard {
  constructor({ supabase, adminUserIds, ipHashSalt = "cokitomi-ip-salt", nowImpl = Date.now } = {}) {
    this.supabase = supabase;
    this.adminUserIds = adminUserIds;
    this.ipHashSalt = String(ipHashSalt || "cokitomi-ip-salt");
    this.nowImpl = nowImpl;
    this.windows = new Map();
  }

  hashIp(rawIp) {
    const normalized = String(rawIp || "unknown").trim().slice(0, 120);
    return createHash("sha256")
      .update(`${this.ipHashSalt}::${normalized}`, "utf8")
      .digest("hex")
      .slice(0, 32);
  }

  extractClientIp(req) {
    const headers = req?.headers || {};
    for (const headerName of ["cf-connecting-ip", "true-client-ip", "x-real-ip"]) {
      const val = headers[headerName];
      if (typeof val === "string" && val.trim()) {
        return val.trim().slice(0, 120);
      }
    }
    const forwarded = headers["x-forwarded-for"];
    if (typeof forwarded === "string" && forwarded.trim()) {
      const parts = forwarded.split(",").map((p) => p.trim()).filter(Boolean);
      if (parts.length) {
        // Rightmost entry is appended by the edge/reverse proxy; leftmost is client-spoofable.
        return parts[parts.length - 1].slice(0, 120);
      }
    }
    return req?.socket?.remoteAddress || "unknown";
  }

  checkRateLimit({ bucket, subject, maxRequests = 30, windowMs = 60_000 }) {
    const now = this.nowImpl();
    const key = `${bucket}:${String(subject || "anon").slice(0, 120)}`;
    const recent = (this.windows.get(key) || []).filter((ts) => now - ts < windowMs);
    if (recent.length >= maxRequests) {
      this.windows.set(key, recent);
      const retryAfterSec = Math.max(1, Math.ceil((windowMs - (now - recent[0])) / 1000));
      return { allowed: false, remaining: 0, retryAfterSec };
    }
    recent.push(now);
    this.windows.set(key, recent);
    if (this.windows.size > 2000) {
      const oldest = this.windows.keys().next().value;
      if (oldest) this.windows.delete(oldest);
    }
    return { allowed: true, remaining: Math.max(0, maxRequests - recent.length), retryAfterSec: 0 };
  }

  async verifyAdmin(authorization) {
    return this.supabase.verifyAdmin(authorization, this.adminUserIds);
  }

  async verifyCustomer(authorization) {
    if (!authorization?.startsWith("Bearer ")) return null;
    return this.supabase.verifyUser(authorization);
  }

  async logSecurityEvent({
    eventType,
    severity = "info",
    actorId = null,
    rawIp = null,
    route = null,
    orderId = null,
    details = {},
  }) {
    if (!this.supabase?.insertSecurityAuditLog) return;
    try {
      await this.supabase.insertSecurityAuditLog({
        event_type: String(eventType || "security_event").slice(0, 80),
        severity: ["info", "warn", "high", "critical"].includes(severity) ? severity : "info",
        actor_id: actorId || null,
        ip_hash: rawIp ? this.hashIp(rawIp) : null,
        route: route ? String(route).slice(0, 160) : null,
        order_id: orderId || null,
        details: sanitizeAuditDetails(details),
      });
    } catch {
      // Never crash request handling if telemetry write fails.
    }
  }
}

function sanitizeAuditDetails(details) {
  if (!details || typeof details !== "object" || Array.isArray(details)) return {};
  const redacted = {};
  const forbiddenKey = /secret|token|password|authorization|cookie|key|signature|ciphertext/i;
  const secretValuePattern = /\b(Bearer\s+[A-Za-z0-9._-]+|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}|sb_secret_[A-Za-z0-9_-]+|sk_(?:live|test)_[A-Za-z0-9]+|whsec_[A-Za-z0-9]+|v1\.[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{16,})/i;
  for (const [k, v] of Object.entries(details).slice(0, 20)) {
    if (forbiddenKey.test(k)) continue;
    if (typeof v === "string") {
      if (secretValuePattern.test(v)) continue;
      redacted[k] = v.slice(0, 300);
    } else if (typeof v === "number" || typeof v === "boolean" || v === null) {
      redacted[k] = v;
    }
  }
  return redacted;
}
