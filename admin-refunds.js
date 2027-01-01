const make = (tag, className = "", text) => {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined && text !== null) el.textContent = String(text);
  return el;
};

const money = (v) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(Number(v || 0));

export async function renderRefundsView(host, api) {
  host.replaceChildren(
    make("h2", "section-title", "Refunds & Claims"),
    make(
      "p",
      "section-copy",
      "Review customer return & refund requests, automated policy eligibility, and approve 1-click Stripe refunds with email confirmations."
    )
  );

  const listCard = make("section", "admin-record");
  listCard.append(make("h3", "", "Customer Refund Claims"));
  const listHost = make("div", "admin-product-list");
  listCard.append(listHost);
  host.append(listCard);

  async function loadClaims() {
    listHost.replaceChildren(make("p", "muted", "Loading refund claims…"));
    try {
      const res = await api("/api/admin/refunds");
      const claims = res?.claims || [];
      listHost.replaceChildren();
      if (!claims.length) {
        listHost.append(make("p", "muted", "No refund claims submitted yet."));
        return;
      }

      for (const c of claims) {
        const row = make("div", "supplier-variant");
        const info = make("div", "");
        info.append(
          make("strong", "", `Order ${c.order_number} · ${money(c.amount)} · Eligibility: ${String(c.eligibility || "review").toUpperCase()}`),
          make("p", "record-meta", `${c.email} · Status: ${c.status}${c.stripe_refund_id ? ` · Stripe Refund: ${c.stripe_refund_id}` : ""}`),
          make("p", "record-meta", `Reason: ${c.reason}`)
        );

        const actions = make("div", "admin-record-actions");
        if (c.status === "pending") {
          const approveBtn = make("button", "primary-button", "Approve & Refund");
          approveBtn.type = "button";
          approveBtn.addEventListener("click", async () => {
            approveBtn.disabled = true;
            await api(`/api/admin/refunds/${c.id}`, {
              method: "PATCH",
              body: JSON.stringify({ status: "approved" }),
            });
            await loadClaims();
          });

          const rejectBtn = make("button", "quiet-button", "Reject");
          rejectBtn.type = "button";
          rejectBtn.addEventListener("click", async () => {
            rejectBtn.disabled = true;
            await api(`/api/admin/refunds/${c.id}`, {
              method: "PATCH",
              body: JSON.stringify({ status: "rejected" }),
            });
            await loadClaims();
          });
          actions.append(approveBtn, rejectBtn);
        } else {
          const badge = make("span", `status-badge ${c.status === "approved" ? "status-paid" : "status-cancelled"}`, c.status);
          actions.append(badge);
        }

        row.append(info, actions);
        listHost.append(row);
      }
    } catch (err) {
      listHost.replaceChildren(make("p", "admin-notice", err.message));
    }
  }

  await loadClaims();
}
