const make = (tag, className = "", text) => {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined && text !== null) el.textContent = String(text);
  return el;
};

export async function renderSecurityView(host, api) {
  host.replaceChildren(
    make("h2", "section-title", "Security & Settings"),
    make(
      "p",
      "section-copy",
      "Inspect the 5 COKITOMI Security Engine (CSE) modules, live platform integration readiness, and recent security audit logs. Secrets are never exposed to the browser.",
    ),
  );

  const statusHost = make("div", "admin-product-list");
  host.append(statusHost);

  const logsCard = make("section", "admin-record admin-record-spaced");
  logsCard.append(make("h3", "", "Recent CSE Security Audit Logs"));
  const logsHost = make("div", "admin-product-list");
  logsCard.append(logsHost);
  host.append(logsCard);

  async function loadStatus() {
    statusHost.replaceChildren(make("p", "muted", "Loading security & integration status…"));
    try {
      const res = await api("/api/admin/settings/status");
      statusHost.replaceChildren();

      const cseCard = make("section", "admin-record");
      cseCard.append(make("h3", "", "COKITOMI Security Engine (CSE)"));
      const cseGrid = make("div", "admin-product-list");
      const cseEntries = [
        ["AccessGuard", res?.cse?.accessGuard],
        ["PriceGuard", res?.cse?.priceGuard],
        ["PayGuard", res?.cse?.payGuard],
        ["OrderGuard", res?.cse?.orderGuard],
        ["FraudMonitor", res?.cse?.fraudMonitor],
      ];
      for (const [name, info] of cseEntries) {
        const row = make("div", "supplier-variant");
        const copy = make("div", "");
        copy.append(
          make("strong", "", name),
          make("p", "record-meta", info?.mode || "Unavailable"),
        );
        const badge = make("span", `status-badge ${info?.active ? "status-paid" : "status-pending"}`, info?.active ? "Active" : "Awaiting Config");
        row.append(copy, badge);
        cseGrid.append(row);
      }
      cseCard.append(cseGrid);

      const intCard = make("section", "admin-record");
      intCard.append(make("h3", "", "Platform Integrations & Environment Readiness"));
      const intGrid = make("div", "admin-product-list");
      const i = res?.integrations || {};
      const rows = [
        ["Supabase Database & Auth", "RLS enforced across all private tables", Boolean(i.supabase?.configured), "Connected"],
        ["AliExpress Open Service", `Target margin: ${i.aliexpress?.targetMarginPercent ?? 50}% · Auto-ordering: ${i.aliexpress?.orderingEnabled ? "Enabled" : "Disabled (safe)"}`, Boolean(i.aliexpress?.connected), i.aliexpress?.connected ? "Connected" : i.aliexpress?.configured ? "OAuth Needed" : "Unconfigured"],
        ["Stripe Checkout & Webhooks", "Required for live customer payments & verified revenue", Boolean(i.stripe?.configured), i.stripe?.configured ? "Active" : "Awaiting Keys"],
        ["Meta Marketing API", `Mode: ${i.meta?.readOnly === false ? "Read/Write" : "Read-only"}`, Boolean(i.meta?.connected), i.meta?.connected ? "Connected" : i.meta?.configured ? "Ready for OAuth" : "Awaiting App Keys"],
        ["TikTok Marketing API", `Mode: ${i.tiktok?.readOnly === false ? "Read/Write" : "Read-only"}`, Boolean(i.tiktok?.connected), i.tiktok?.connected ? "Connected" : i.tiktok?.configured ? "Ready for OAuth" : "Awaiting App Keys"],
        ["Website Traffic Analytics", `Provider: ${i.webAnalytics?.provider || "cokitomi_first_party"} (First-party telemetry)`, i.webAnalytics?.configured !== false, i.webAnalytics?.configured !== false ? "Connected" : "Not configured"],
        ["Order & Sale Email Alerts", i.notifications?.emailConfigured ? "Instant Resend email alerts on new orders & paid sales" : "Set RESEND_API_KEY & ORDER_ALERT_EMAIL on Render to receive order emails", Boolean(i.notifications?.emailConfigured), i.notifications?.emailConfigured ? "Active" : "Awaiting Keys"],
      ];
      for (const [title, desc, ok, stateLabel] of rows) {
        const row = make("div", "supplier-variant");
        const copy = make("div", "");
        copy.append(make("strong", "", title), make("p", "record-meta", desc));
        row.append(copy, make("span", `status-badge ${ok ? "status-paid" : "status-pending"}`, stateLabel));
        intGrid.append(row);
      }
      intCard.append(intGrid);

      const testEmailBtn = make("button", "quiet-button", "Send Test Order Email");
      testEmailBtn.type = "button";
      const testEmailStatus = make("p", "admin-notice");
      testEmailStatus.setAttribute("role", "status");
      testEmailBtn.addEventListener("click", async () => {
        testEmailBtn.disabled = true;
        testEmailStatus.textContent = "Sending test order email…";
        try {
          const out = await api("/api/admin/settings/test-email", { method: "POST" });
          testEmailStatus.textContent = out?.sent ? "Test order email sent!" : (out?.reason || "Email keys not configured on server yet.");
        } catch (err) {
          testEmailStatus.textContent = err.message;
        } finally {
          testEmailBtn.disabled = false;
        }
      });
      intCard.append(testEmailBtn, testEmailStatus);

      statusHost.append(cseCard, intCard);
    } catch (err) {
      statusHost.replaceChildren(make("p", "admin-notice", err.message));
    }
  }

  async function loadLogs() {
    logsHost.replaceChildren(make("p", "muted", "Loading security logs…"));
    try {
      const res = await api("/api/admin/security/logs");
      const logs = res?.logs || [];
      logsHost.replaceChildren();
      if (!logs.length) {
        logsHost.append(make("p", "muted", "No security audit events recorded yet."));
        return;
      }
      for (const entry of logs) {
        const item = make("div", "supplier-variant");
        const copy = make("div", "");
        copy.append(
          make("strong", "", `[${String(entry.severity).toUpperCase()}] ${entry.event_type}`),
          make("p", "record-meta", `${new Date(entry.created_at).toLocaleString()} · Route: ${entry.route || "—"} · IP hash: ${entry.ip_hash || "—"} · ${JSON.stringify(entry.details || {})}`),
        );
        item.append(copy);
        logsHost.append(item);
      }
    } catch (err) {
      logsHost.replaceChildren(make("p", "admin-notice", err.message));
    }
  }

  await Promise.all([loadStatus(), loadLogs()]);
}
