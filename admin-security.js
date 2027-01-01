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

      // Installed Apps & Integrations (Pause / Enable + Add App)
      const appsCard = make("section", "admin-record");
      appsCard.append(make("h3", "", "Installed Apps & Integrations"));
      const appsList = make("div", "admin-product-list");
      const addAppForm = make("form", "admin-toolbar");
      const appNameInp = make("input"); appNameInp.placeholder = "New integration / app name"; appNameInp.required = true;
      const appCatInp = make("input"); appCatInp.placeholder = "Category (e.g. Analytics)";
      const addAppBtn = make("button", "quiet-button", "+ Add App"); addAppBtn.type = "submit";
      addAppForm.append(appNameInp, appCatInp, addAppBtn);
      appsCard.append(addAppForm, appsList);
      statusHost.append(appsCard);

      const loadApps = async () => {
        const appRes = await api("/api/admin/apps").catch(() => ({ apps: [] }));
        appsList.replaceChildren();
        for (const a of appRes?.apps || []) {
          const row = make("div", "supplier-variant");
          const info = make("div", "");
          info.append(make("strong", "", `${a.name} (${a.category})`), make("p", "record-meta", `Status: ${a.status}`));
          const tog = make("button", "quiet-button", a.enabled ? "Pause" : "Enable");
          tog.type = "button";
          tog.addEventListener("click", async () => {
            await api(`/api/admin/apps/${encodeURIComponent(a.key)}`, {
              method: "PATCH",
              body: JSON.stringify({ enabled: !a.enabled }),
            });
            await loadApps();
          });
          row.append(info, tog);
          appsList.append(row);
        }
      };
      addAppForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        await api("/api/admin/apps", {
          method: "POST",
          body: JSON.stringify({ name: appNameInp.value.trim(), category: appCatInp.value.trim() || "Custom" }),
        });
        addAppForm.reset();
        await loadApps();
      });
      await loadApps();

      // Developer Access & Granular Permissions
      const teamCard = make("section", "admin-record");
      teamCard.append(make("h3", "", "Developer Access & Granular Permissions"));
      const teamForm = make("form", "admin-toolbar");
      const devEmail = make("input"); devEmail.type = "email"; devEmail.placeholder = "developer@cokitomi.shop"; devEmail.required = true;
      const devPerms = make("input"); devPerms.value = "store_editor,products,orders,analytics,checkout_alerts,customers"; devPerms.setAttribute("aria-label", "Permissions");
      const devBtn = make("button", "primary-button", "Grant Access"); devBtn.type = "submit";
      teamForm.append(devEmail, devPerms, devBtn);
      const teamList = make("div", "admin-product-list");
      teamCard.append(teamForm, teamList);
      statusHost.append(teamCard);

      const loadTeam = async () => {
        const tr = await api("/api/admin/team").catch(() => ({ members: [] }));
        teamList.replaceChildren();
        const rows = tr?.members || [];
        if (!rows.length) {
          teamList.append(make("p", "muted", "Only the primary store owner currently has access."));
          return;
        }
        for (const m of rows) {
          const row = make("div", "supplier-variant");
          const info = make("div", "");
          info.append(
            make("strong", "", `${m.email} (${m.role})`),
            make("p", "record-meta", `Permissions: ${(m.permissions || []).join(", ")} · ${m.is_active ? "Active" : "Revoked"}`)
          );
          const btn = make("button", "quiet-button", m.is_active ? "Revoke" : "Restore");
          btn.type = "button";
          btn.addEventListener("click", async () => {
            await api(`/api/admin/team/${m.id}`, { method: "PATCH", body: JSON.stringify({ is_active: !m.is_active }) });
            await loadTeam();
          });
          row.append(info, btn);
          teamList.append(row);
        }
      };
      teamForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        await api("/api/admin/team", {
          method: "POST",
          body: JSON.stringify({
            email: devEmail.value.trim(),
            role: "developer",
            permissions: devPerms.value.split(",").map((s) => s.trim()).filter(Boolean),
          }),
        });
        devEmail.value = "";
        await loadTeam();
      });
      await loadTeam();

      // Payment UID Audit Stream
      const payAuditCard = make("section", "admin-record");
      payAuditCard.append(make("h3", "", "Payment UID Audit Stream"));
      const payRes = await api("/api/admin/payment-audit").catch(() => ({ events: [] }));
      const payEvents = payRes?.events || [];
      if (!payEvents.length) {
        payAuditCard.append(make("p", "muted", "No checkout Payment UIDs generated yet."));
      } else {
        const list = make("div", "admin-product-list");
        for (const ev of payEvents.slice(0, 12)) {
          const row = make("div", "supplier-variant");
          row.append(
            make("strong", "", `${ev.paymentUid} · ${ev.status.toUpperCase()}`),
            make("span", "record-meta", `$${Number(ev.amount || 0).toFixed(2)} ${ev.currency || "USD"} · ${new Date(ev.createdAt).toLocaleString()}`)
          );
          list.append(row);
        }
        payAuditCard.append(list);
      }
      statusHost.append(payAuditCard);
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
