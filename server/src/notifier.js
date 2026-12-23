const escapeHtml = (v) =>
  String(v ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));

const money = (amount, currency = "USD") => {
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency: currency || "USD" }).format(Number(amount || 0));
  } catch {
    return `${currency || "USD"} ${Number(amount || 0).toFixed(2)}`;
  }
};

export class OrderNotifier {
  constructor({
    resendApiKey = "",
    alertEmail = "",
    fromEmail = "COKITOMI Orders <orders@cokitomi.shop>",
    webhookUrl = "",
    storefrontBaseUrl = "https://zioncitytech10-glitch.github.io/COKITOMI.SHOP",
  } = {}) {
    this.resendApiKey = String(resendApiKey || "").trim();
    this.alertEmail = String(alertEmail || "").trim();
    this.fromEmail = String(fromEmail || "COKITOMI Orders <orders@cokitomi.shop>").trim();
    this.webhookUrl = String(webhookUrl || "").trim();
    this.storefrontBaseUrl = String(storefrontBaseUrl || "").replace(/\/$/, "");
  }

  isEmailConfigured() {
    return Boolean(this.resendApiKey && this.alertEmail);
  }

  getStatus() {
    return {
      emailConfigured: this.isEmailConfigured(),
      alertEmailConfigured: Boolean(this.alertEmail),
      webhookConfigured: Boolean(this.webhookUrl),
      provider: this.isEmailConfigured() ? "resend" : null,
    };
  }

  async sendAlert({ subject, html, text }) {
    const results = { emailSent: false, webhookSent: false, skippedReason: null };

    if (this.isEmailConfigured()) {
      try {
        const res = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${this.resendApiKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            from: this.fromEmail,
            to: [this.alertEmail],
            subject: String(subject || "COKITOMI Order Notification"),
            html: String(html || ""),
            text: String(text || ""),
          }),
        });
        results.emailSent = res.ok;
        if (!res.ok) {
          results.skippedReason = `Resend HTTP ${res.status}`;
        }
      } catch (err) {
        results.skippedReason = err?.message || "Email transport failed";
      }
    } else {
      results.skippedReason = "Set RESEND_API_KEY and ORDER_ALERT_EMAIL to enable email alerts.";
    }

    if (this.webhookUrl && /^https:\/\//i.test(this.webhookUrl)) {
      try {
        const res = await fetch(this.webhookUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: `${subject}\n${text}` }),
        });
        results.webhookSent = res.ok;
      } catch {
        // Non-blocking webhook alert
      }
    }

    return results;
  }

  async notifyOrderEvent({ kind = "paid_sale", order, note = "" }) {
    if (!order) return { emailSent: false, skippedReason: "Missing order" };
    const totalFmt = money(order.total, order.currency);
    const adminUrl = `${this.storefrontBaseUrl}/admin.html#/orders/${encodeURIComponent(order.id || "")}`;
    const titles = {
      new_checkout: `New Checkout Order ${order.order_number} (${totalFmt})`,
      paid_sale: `Paid Sale Confirmed: ${order.order_number} (${totalFmt})`,
      supplier_submitted: `Auto-Submitted to AliExpress: ${order.order_number}`,
      fulfillment_error: `Action Needed — Fulfillment Error: ${order.order_number}`,
    };
    const subject = titles[kind] || `COKITOMI Order Update: ${order.order_number}`;
    const lines = [
      subject,
      `Order #: ${order.order_number}`,
      `Customer Email: ${order.email || "N/A"}`,
      `Status: ${order.status || "pending"}`,
      `Total: ${totalFmt}`,
      note ? `Details: ${note}` : "",
      `Manage Order: ${adminUrl}`,
    ].filter(Boolean);

    const html = `
      <div style="font-family:sans-serif;max-width:560px;margin:0 auto;padding:20px;border:1px solid #eadbd5;border-radius:12px;">
        <h2 style="margin:0 0 12px;color:#302522;">${escapeHtml(subject)}</h2>
        <p style="margin:6px 0;color:#493a35;"><strong>Order #:</strong> ${escapeHtml(order.order_number)}</p>
        <p style="margin:6px 0;color:#493a35;"><strong>Customer:</strong> ${escapeHtml(order.email || "N/A")}</p>
        <p style="margin:6px 0;color:#493a35;"><strong>Status:</strong> ${escapeHtml(order.status || "pending")}</p>
        <p style="margin:6px 0;color:#493a35;"><strong>Total:</strong> ${escapeHtml(totalFmt)}</p>
        ${note ? `<p style="margin:10px 0;color:#806f69;">${escapeHtml(note)}</p>` : ""}
        <p style="margin:16px 0 0;"><a href="${escapeHtml(adminUrl)}" style="display:inline-block;padding:10px 16px;background:#302522;color:#fff;text-decoration:none;border-radius:8px;">Open in COKITOMI Admin →</a></p>
      </div>
    `;

    return this.sendAlert({ subject, html, text: lines.join("\n") });
  }
}
