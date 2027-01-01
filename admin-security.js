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

      // Developer Access & Granular Permissions (Grant & Remove Access)
      const teamCard = make("section", "admin-record");
      teamCard.append(
        make("h3", "", "Developer Access & Granular Permissions"),
        make("p", "record-meta", "Grant developer access with specific tab permissions, or revoke / permanently remove access anytime.")
      );
      const teamForm = make("form", "admin-edit-form");
      const devEmailWrap = make("label", "admin-field");
      devEmailWrap.append(make("span", "", "Developer Email"));
      const devEmail = make("input"); devEmail.type = "email"; devEmail.placeholder = "developer@cokitomi.shop"; devEmail.required = true;
      devEmailWrap.append(devEmail);

      const permWrap = make("fieldset", "publish-collection-fieldset");
      permWrap.append(make("legend", "", "Tab Permissions"));
      const PERM_OPTIONS = [
        ["store_editor", "Online Store Editor"],
        ["products", "Products & Collections"],
        ["orders", "Orders"],
        ["analytics", "Analytics"],
        ["checkout_alerts", "Checkout Alerts"],
        ["customers", "Customers"],
      ];
      const permChecks = [];
      for (const [val, lbl] of PERM_OPTIONS) {
        const cLabel = make("label", "admin-checkbox");
        const cb = make("input"); cb.type = "checkbox"; cb.value = val; cb.checked = true;
        cLabel.append(cb, make("span", "", lbl));
        permChecks.push(cb);
        permWrap.append(cLabel);
      }

      const devBtn = make("button", "primary-button", "Grant Access"); devBtn.type = "submit";
      const teamStatus = make("p", "admin-notice"); teamStatus.setAttribute("role", "status");
      teamForm.append(devEmailWrap, permWrap, devBtn, teamStatus);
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
            make("p", "record-meta", `Permissions: ${(m.permissions || []).join(", ") || "None"} · ${m.is_active ? "Active" : "Revoked"}`)
          );
          const acts = make("div", "admin-record-actions");
          const toggleBtn = make("button", "quiet-button", m.is_active ? "Revoke Access" : "Restore Access");
          toggleBtn.type = "button";
          toggleBtn.addEventListener("click", async () => {
            await api(`/api/admin/team/${m.id}`, { method: "PATCH", body: JSON.stringify({ is_active: !m.is_active }) });
            await loadTeam();
          });
          const removeBtn = make("button", "quiet-button", "Remove");
          removeBtn.type = "button";
          removeBtn.addEventListener("click", async () => {
            await api(`/api/admin/team/${m.id}`, { method: "DELETE" });
            teamStatus.textContent = `Removed access for ${m.email}.`;
            await loadTeam();
          });
          acts.append(toggleBtn, removeBtn);
          row.append(info, acts);
          teamList.append(row);
        }
      };
      teamForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const selectedPerms = permChecks.filter((cb) => cb.checked).map((cb) => cb.value);
        await api("/api/admin/team", {
          method: "POST",
          body: JSON.stringify({
            email: devEmail.value.trim(),
            role: "developer",
            permissions: selectedPerms,
          }),
        });
        teamStatus.textContent = `Granted access to ${devEmail.value.trim()}.`;
        devEmail.value = "";
        await loadTeam();
      });
      await loadTeam();

      // Owner Password Change & 6-Digit Email Reset
      const pwCard = make("section", "admin-record");
      pwCard.append(
        make("h3", "", "Owner Password & 6-Digit Email Reset"),
        make("p", "record-meta", "Change your admin password directly or reset it with a 6-digit verification code sent to your owner email.")
      );

      const pwForm = make("form", "admin-edit-form");
      const newPwWrap = make("label", "admin-field");
      newPwWrap.append(make("span", "", "New Password (min. 8 chars)"));
      const newPwInp = make("input"); newPwInp.type = "password"; newPwInp.minLength = 8; newPwInp.required = true;
      newPwWrap.append(newPwInp);

      const confirmPwWrap = make("label", "admin-field");
      confirmPwWrap.append(make("span", "", "Confirm New Password"));
      const confirmPwInp = make("input"); confirmPwInp.type = "password"; confirmPwInp.minLength = 8; confirmPwInp.required = true;
      confirmPwWrap.append(confirmPwInp);

      const changePwBtn = make("button", "primary-button", "Update Password"); changePwBtn.type = "submit";
      const pwStatus = make("p", "admin-notice"); pwStatus.setAttribute("role", "status");
      pwForm.append(newPwWrap, confirmPwWrap, changePwBtn, pwStatus);

      pwForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        if (newPwInp.value !== confirmPwInp.value) {
          pwStatus.textContent = "Passwords do not match.";
          return;
        }
        changePwBtn.disabled = true;
        pwStatus.textContent = "Updating password…";
        try {
          const out = await api("/api/admin/auth/change-password", {
            method: "POST",
            body: JSON.stringify({ newPassword: newPwInp.value }),
          });
          pwForm.reset();
          pwStatus.textContent = out?.message || "Password updated.";
        } catch (err) {
          pwStatus.textContent = err.message;
        } finally {
          changePwBtn.disabled = false;
        }
      });

      const resetBar = make("div", "admin-toolbar");
      const sendCodeBtn = make("button", "quiet-button", "Send 6-Digit Reset Code to Email");
      sendCodeBtn.type = "button";
      const codeInp = make("input"); codeInp.type = "text"; codeInp.maxLength = 6; codeInp.placeholder = "6-digit code";
      const resetPwInp = make("input"); resetPwInp.type = "password"; resetPwInp.minLength = 8; resetPwInp.placeholder = "New password (8+ chars)";
      const confirmResetBtn = make("button", "primary-button", "Reset Password with Code");
      confirmResetBtn.type = "button";
      const resetStatus = make("p", "admin-notice"); resetStatus.setAttribute("role", "status");
      resetBar.append(sendCodeBtn, codeInp, resetPwInp, confirmResetBtn);

      sendCodeBtn.addEventListener("click", async () => {
        sendCodeBtn.disabled = true;
        resetStatus.textContent = "Sending 6-digit code…";
        try {
          const out = await api("/api/admin/auth/reset-code", { method: "POST" });
          resetStatus.textContent = out?.sent
            ? `6-digit reset code sent to ${out.email}.`
            : (out?.reason || "Set RESEND_API_KEY & ORDER_ALERT_EMAIL on Render to deliver reset emails.");
        } catch (err) {
          resetStatus.textContent = err.message;
        } finally {
          sendCodeBtn.disabled = false;
        }
      });

      confirmResetBtn.addEventListener("click", async () => {
        confirmResetBtn.disabled = true;
        resetStatus.textContent = "Verifying 6-digit code…";
        try {
          const out = await api("/api/admin/auth/reset-confirm", {
            method: "POST",
            body: JSON.stringify({ code: codeInp.value.trim(), newPassword: resetPwInp.value }),
          });
          codeInp.value = "";
          resetPwInp.value = "";
          resetStatus.textContent = out?.message || "Password reset successfully.";
        } catch (err) {
          resetStatus.textContent = err.message;
        } finally {
          confirmResetBtn.disabled = false;
        }
      });

      pwCard.append(pwForm, resetBar, resetStatus);
      statusHost.append(pwCard);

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
