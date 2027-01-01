const make = (tag, className = "", text) => {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined && text !== null) el.textContent = String(text);
  return el;
};

const money = (v) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(Number(v || 0));

export async function renderCheckoutAlertsView(host, api) {
  host.replaceChildren(
    make("h2", "section-title", "Checkout Alerts & Recovery"),
    make(
      "p",
      "section-copy",
      "Real-time abandoned checkout email capture, 30-minute Resend auto-sweep, and 1-click bag recovery links (cart.html?recover=1)."
    )
  );

  const bar = make("div", "admin-toolbar");
  const notifyAllBtn = make("button", "primary-button", "Send Email to All Open");
  notifyAllBtn.type = "button";
  const statusEl = make("p", "admin-notice");
  statusEl.setAttribute("role", "status");
  bar.append(notifyAllBtn);
  host.append(bar, statusEl);

  const listCard = make("section", "admin-record");
  listCard.append(make("h3", "", "Captured Checkouts"));
  const listHost = make("div", "admin-product-list");
  listCard.append(listHost);
  host.append(listCard);

  async function loadAlerts() {
    listHost.replaceChildren(make("p", "muted", "Loading checkout alerts…"));
    try {
      const res = await api("/api/admin/checkout-alerts");
      const alerts = res?.alerts || [];
      listHost.replaceChildren();
      if (!alerts.length) {
        listHost.append(make("p", "muted", "No abandoned checkouts captured yet."));
        return;
      }

      for (const a of alerts) {
        const row = make("div", "supplier-variant");
        const info = make("div", "");
        const itemCount = Array.isArray(a.items) ? a.items.length : 0;
        info.append(
          make("strong", "", `${a.email}${a.customer_name ? ` (${a.customer_name})` : ""} · ${money(a.subtotal)}`),
          make("p", "record-meta", `Session ${a.session_id} · ${itemCount} item(s) · Status: ${a.status}${a.notified_at ? ` · Notified ${new Date(a.notified_at).toLocaleString()}` : ""}`)
        );

        const actions = make("div", "admin-record-actions");
        if (a.status === "open") {
          const sendBtn = make("button", "quiet-button", "Send Email");
          sendBtn.type = "button";
          sendBtn.addEventListener("click", async () => {
            sendBtn.disabled = true;
            const out = await api(`/api/admin/checkout-alerts/${encodeURIComponent(a.session_id)}/notify`, { method: "POST" });
            statusEl.textContent = out?.emailSent ? `Recovery email sent to ${a.email}.` : (out?.reason || "Marked notified (configure RESEND_API_KEY on Render to deliver emails).");
            await loadAlerts();
          });
          actions.append(sendBtn);
        } else {
          actions.append(make("span", `status-badge ${a.status === "recovered" ? "status-paid" : "status-pending"}`, a.status));
        }

        row.append(info, actions);
        listHost.append(row);
      }
    } catch (err) {
      listHost.replaceChildren(make("p", "admin-notice", err.message));
    }
  }

  notifyAllBtn.addEventListener("click", async () => {
    notifyAllBtn.disabled = true;
    statusEl.textContent = "Sending recovery emails to all open checkouts…";
    try {
      const out = await api("/api/admin/checkout-alerts/notify-all", { method: "POST" });
      statusEl.textContent = `Processed ${out?.processed ?? 0} open checkout(s) (${out?.sentCount ?? 0} email(s) sent).`;
      await loadAlerts();
    } catch (err) {
      statusEl.textContent = err.message;
    } finally {
      notifyAllBtn.disabled = false;
    }
  });

  await loadAlerts();
}
