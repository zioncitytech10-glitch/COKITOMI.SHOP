const DEFAULT_SETTINGS = {
  id: 1,
  brand_name: "COKITOMI.SHOP",
  announcement_enabled: true,
  announcement_text: "A little joy, delivered to your door ♡ Thoughtful gifts for every occasion",
  hero_title: "Gifts that make you smile.",
  hero_subtitle: "Thoughtful teddy bears, preserved rose bouquets, and keepsakes.",
  free_shipping_threshold: 75,
  delivery_window: "7–14 business days (US)",
  support_email: "support@cokitomi.shop",
  support_phone: "",
};

const DEFAULT_APPS = [
  { key: "supabase", name: "Supabase Database & Auth", category: "Core", enabled: true, status: "Connected" },
  { key: "stripe_payguard", name: "Stripe & Payment UID Guard", category: "Payments", enabled: true, status: "Active Guard" },
  { key: "resend", name: "Resend Order & Recovery Emails", category: "Messaging", enabled: true, status: "Ready" },
  { key: "aliexpress", name: "AliExpress Dropship Fulfillment", category: "Supply Chain", enabled: true, status: "Connected" },
  { key: "ai_concierge", name: "AI Gift Concierge & Date Reminders", category: "Conversion", enabled: true, status: "Active" },
  { key: "abandoned_sweep", name: "30-Min Abandoned Checkout Auto-Sweep", category: "Retention", enabled: true, status: "Active" },
  { key: "first_party_analytics", name: "First-Party Web Traffic & 3D Geo", category: "Analytics", enabled: true, status: "Connected" },
];

export class ParityStore {
  constructor({ supabase } = {}) {
    this.supabase = supabase;
    this.memRefunds = [];
    this.memAbandoned = new Map();
    this.memSettings = { ...DEFAULT_SETTINGS };
    this.memCollections = [];
    this.memTeam = [];
    this.memApps = DEFAULT_APPS.map((a) => ({ ...a }));
    this.paymentAudit = [];
    this.resetCodes = new Map();
  }

  async #query(path, options = {}) {
    if (!this.supabase?.rest) throw new Error("No rest");
    return this.supabase.rest(path, options);
  }

  recordPaymentEvent(entry) {
    this.paymentAudit.unshift({
      paymentUid: entry.paymentUid,
      orderNumber: entry.orderNumber || null,
      status: entry.status || "processing",
      amount: Number(entry.amount || 0),
      currency: entry.currency || "USD",
      idempotencyKey: entry.idempotencyKey || null,
      createdAt: new Date().toISOString(),
    });
    if (this.paymentAudit.length > 100) this.paymentAudit.length = 100;
  }

  listPaymentAudit() {
    return [...this.paymentAudit];
  }

  // ---- Storefront Settings ----
  async getSettings() {
    try {
      const rows = await this.#query("store_settings?id=eq.1&limit=1");
      if (Array.isArray(rows) && rows[0]) {
        this.memSettings = { ...DEFAULT_SETTINGS, ...rows[0] };
      }
    } catch {}
    return { ...this.memSettings };
  }

  async updateSettings(patch = {}) {
    const clean = {
      brand_name: typeof patch.brand_name === "string" && patch.brand_name.trim() ? patch.brand_name.trim().slice(0, 80) : this.memSettings.brand_name,
      announcement_enabled: patch.announcement_enabled !== undefined ? Boolean(patch.announcement_enabled) : this.memSettings.announcement_enabled,
      announcement_text: typeof patch.announcement_text === "string" ? patch.announcement_text.trim().slice(0, 200) : this.memSettings.announcement_text,
      hero_title: typeof patch.hero_title === "string" ? patch.hero_title.trim().slice(0, 140) : this.memSettings.hero_title,
      hero_subtitle: typeof patch.hero_subtitle === "string" ? patch.hero_subtitle.trim().slice(0, 300) : this.memSettings.hero_subtitle,
      free_shipping_threshold: Number.isFinite(Number(patch.free_shipping_threshold)) ? Math.max(0, Number(patch.free_shipping_threshold)) : this.memSettings.free_shipping_threshold,
      delivery_window: typeof patch.delivery_window === "string" ? patch.delivery_window.trim().slice(0, 80) : this.memSettings.delivery_window,
      support_email: typeof patch.support_email === "string" ? patch.support_email.trim().slice(0, 120) : this.memSettings.support_email,
      support_phone: typeof patch.support_phone === "string" ? patch.support_phone.trim().slice(0, 40) : this.memSettings.support_phone,
      updated_at: new Date().toISOString(),
    };
    this.memSettings = { ...this.memSettings, ...clean };
    try {
      await this.#query("store_settings?id=eq.1", { method: "PATCH", body: clean });
    } catch {}
    return { ...this.memSettings };
  }

  // ---- Refund Claims ----
  async listRefundClaims() {
    try {
      const rows = await this.#query("refund_claims?select=*&order=created_at.desc&limit=100");
      if (Array.isArray(rows)) return rows;
    } catch {}
    return [...this.memRefunds];
  }

  async createRefundClaim(claim) {
    const row = {
      id: Date.now(),
      order_number: String(claim.order_number || "").trim().slice(0, 60),
      email: String(claim.email || "").trim().toLowerCase().slice(0, 120),
      reason: String(claim.reason || "").trim().slice(0, 600),
      eligibility: ["eligible", "review", "ineligible"].includes(claim.eligibility) ? claim.eligibility : "review",
      status: "pending",
      amount: Number(claim.amount || 0),
      created_at: new Date().toISOString(),
    };
    try {
      const { id: _ignored, ...dbBody } = row;
      const inserted = await this.#query("refund_claims?select=*", { method: "POST", body: dbBody });
      if (Array.isArray(inserted) && inserted[0]) return inserted[0];
    } catch {}
    this.memRefunds.unshift(row);
    return row;
  }

  async updateRefundClaim(id, patch) {
    const parsedId = Number(id);
    try {
      const rows = await this.#query(`refund_claims?id=eq.${parsedId}&select=*`, {
        method: "PATCH",
        body: { ...patch, updated_at: new Date().toISOString() },
      });
      if (Array.isArray(rows) && rows[0]) return rows[0];
    } catch {}
    const idx = this.memRefunds.findIndex((r) => Number(r.id) === parsedId);
    if (idx === -1) return null;
    this.memRefunds[idx] = { ...this.memRefunds[idx], ...patch, updated_at: new Date().toISOString() };
    return this.memRefunds[idx];
  }

  // ---- Abandoned Checkouts ----
  async upsertAbandonedCheckout({ sessionId, email, customerName = "", items = [], subtotal = 0 }) {
    const sid = String(sessionId || "").trim().slice(0, 80);
    const em = String(email || "").trim().toLowerCase().slice(0, 120);
    if (!sid || !em) return null;
    const row = {
      id: Date.now(),
      session_id: sid,
      email: em,
      customer_name: String(customerName || "").trim().slice(0, 80),
      items: Array.isArray(items) ? items.slice(0, 20) : [],
      subtotal: Number(subtotal || 0),
      status: "open",
      notified_at: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    this.memAbandoned.set(sid, { ...(this.memAbandoned.get(sid) || {}), ...row });
    try {
      await this.#query("abandoned_checkouts?on_conflict=session_id", {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates,return=representation" },
        body: {
          session_id: row.session_id,
          email: row.email,
          customer_name: row.customer_name,
          items: row.items,
          subtotal: row.subtotal,
          status: "open",
          updated_at: row.updated_at,
        },
      });
    } catch {}
    return this.memAbandoned.get(sid);
  }

  async listAbandonedCheckouts() {
    try {
      const rows = await this.#query("abandoned_checkouts?select=*&order=updated_at.desc&limit=100");
      if (Array.isArray(rows)) return rows;
    } catch {}
    return [...this.memAbandoned.values()].sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)));
  }

  async markAbandonedStatus(sessionId, status, extra = {}) {
    const sid = String(sessionId || "").trim();
    if (!sid) return null;
    const patch = { status, ...extra, updated_at: new Date().toISOString() };
    if (this.memAbandoned.has(sid)) {
      this.memAbandoned.set(sid, { ...this.memAbandoned.get(sid), ...patch });
    }
    try {
      await this.#query(`abandoned_checkouts?session_id=eq.${encodeURIComponent(sid)}`, { method: "PATCH", body: patch });
    } catch {}
    return this.memAbandoned.get(sid) || { session_id: sid, ...patch };
  }

  async markRecoveredByEmail(email) {
    const em = String(email || "").trim().toLowerCase();
    if (!em) return;
    for (const [sid, item] of this.memAbandoned.entries()) {
      if (item.email === em && item.status !== "recovered") {
        this.memAbandoned.set(sid, { ...item, status: "recovered", updated_at: new Date().toISOString() });
      }
    }
    try {
      await this.#query(`abandoned_checkouts?email=eq.${encodeURIComponent(em)}&status=neq.recovered`, {
        method: "PATCH",
        body: { status: "recovered", updated_at: new Date().toISOString() },
      });
    } catch {}
  }

  // ---- Collections ----
  async listCustomCollections() {
    try {
      const rows = await this.#query("store_collections?select=*&order=created_at.asc");
      if (Array.isArray(rows)) return rows;
    } catch {}
    return [...this.memCollections];
  }

  async createCustomCollection({ id, name, description = "" }) {
    const cleanId = String(id || "").trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-|-$/g, "");
    const cleanName = String(name || "").trim().slice(0, 80);
    if (!cleanId || !cleanName) throw new TypeError("Collection slug and name are required");
    const row = { id: cleanId, name: cleanName, description: String(description || "").trim().slice(0, 240), created_at: new Date().toISOString() };
    try {
      const rows = await this.#query("store_collections?select=*", { method: "POST", body: row });
      if (Array.isArray(rows) && rows[0]) return rows[0];
    } catch {}
    this.memCollections.push(row);
    return row;
  }

  async deleteCustomCollection(id) {
    const cleanId = String(id || "").trim();
    try {
      await this.#query(`store_collections?id=eq.${encodeURIComponent(cleanId)}`, { method: "DELETE" });
    } catch {}
    this.memCollections = this.memCollections.filter((c) => c.id !== cleanId);
    return { deleted: true, id: cleanId };
  }

  // ---- Team & Installed Apps ----
  async listTeamMembers() {
    try {
      const rows = await this.#query("admin_team_members?select=*&order=created_at.desc");
      if (Array.isArray(rows)) return rows;
    } catch {}
    return [...this.memTeam];
  }

  async upsertTeamMember({ email, role = "developer", permissions = [] }) {
    const cleanEmail = String(email || "").trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) throw new TypeError("Valid email required");
    const validPerms = Array.isArray(permissions) ? permissions.filter((p) => typeof p === "string") : [];
    const row = {
      id: Date.now(),
      email: cleanEmail,
      role: String(role || "developer").slice(0, 40),
      permissions: validPerms,
      is_active: true,
      created_at: new Date().toISOString(),
    };
    try {
      const rows = await this.#query("admin_team_members?on_conflict=email&select=*", {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates,return=representation" },
        body: { email: row.email, role: row.role, permissions: row.permissions, is_active: true },
      });
      if (Array.isArray(rows) && rows[0]) return rows[0];
    } catch {}
    const existing = this.memTeam.findIndex((m) => m.email === cleanEmail);
    if (existing >= 0) this.memTeam[existing] = { ...this.memTeam[existing], ...row };
    else this.memTeam.unshift(row);
    return row;
  }

  async toggleTeamMember(id, isActive) {
    const parsedId = Number(id);
    try {
      const rows = await this.#query(`admin_team_members?id=eq.${parsedId}&select=*`, {
        method: "PATCH",
        body: { is_active: Boolean(isActive) },
      });
      if (Array.isArray(rows) && rows[0]) return rows[0];
    } catch {}
    const item = this.memTeam.find((m) => Number(m.id) === parsedId);
    if (item) item.is_active = Boolean(isActive);
    return item || null;
  }

  async deleteTeamMember(id) {
    const parsedId = Number(id);
    try {
      await this.#query(`admin_team_members?id=eq.${parsedId}`, { method: "DELETE" });
    } catch {}
    const before = this.memTeam.length;
    this.memTeam = this.memTeam.filter((m) => Number(m.id) !== parsedId);
    return { deleted: this.memTeam.length < before || true, id: parsedId };
  }

  createResetCode(email, userId) {
    const clean = String(email || "").trim().toLowerCase();
    const code = String(Math.floor(100000 + Math.random() * 900000));
    this.resetCodes.set(clean, {
      code,
      userId,
      expiresAt: Date.now() + 15 * 60_000,
      attempts: 0,
    });
    return code;
  }

  verifyResetCode(email, code) {
    const clean = String(email || "").trim().toLowerCase();
    const entry = this.resetCodes.get(clean);
    if (!entry) return { valid: false, reason: "No active reset code. Request a new 6-digit code." };
    if (Date.now() > entry.expiresAt) {
      this.resetCodes.delete(clean);
      return { valid: false, reason: "Reset code expired. Request a new 6-digit code." };
    }
    entry.attempts += 1;
    if (entry.attempts > 5) {
      this.resetCodes.delete(clean);
      return { valid: false, reason: "Too many invalid attempts. Request a new 6-digit code." };
    }
    if (String(code || "").trim() !== entry.code) {
      return { valid: false, reason: "Invalid 6-digit code." };
    }
    this.resetCodes.delete(clean);
    return { valid: true, userId: entry.userId };
  }

  listInstalledApps() {
    return this.memApps.map((a) => ({ ...a }));
  }

  toggleInstalledApp(key, enabled) {
    const app = this.memApps.find((a) => a.key === key);
    if (!app) return null;
    app.enabled = Boolean(enabled);
    app.status = app.enabled ? "Active" : "Paused";
    return { ...app };
  }

  addInstalledApp({ name, category = "Custom" }) {
    const cleanName = String(name || "").trim().slice(0, 60);
    if (!cleanName) throw new TypeError("App name required");
    const app = {
      key: cleanName.toLowerCase().replace(/[^a-z0-9]+/g, "_"),
      name: cleanName,
      category: String(category || "Custom").slice(0, 30),
      enabled: true,
      status: "Active",
    };
    this.memApps.push(app);
    return { ...app };
  }
}
