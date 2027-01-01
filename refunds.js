(() => {
  "use strict";
  const form = document.getElementById("refundRequestForm");
  const statusEl = document.getElementById("refundRequestStatus");
  if (!form) return;

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = form.querySelector("button[type='submit']");
    if (btn) btn.disabled = true;
    if (statusEl) statusEl.textContent = "Checking order eligibility & submitting claim…";
    const fd = new FormData(form);
    try {
      const res = await fetch("https://cokitomi-api.onrender.com/api/refunds/request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderNumber: String(fd.get("orderNumber") || "").trim(),
          email: String(fd.get("email") || "").trim(),
          reason: String(fd.get("reason") || "").trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (statusEl) statusEl.textContent = data.error || "Could not submit refund claim.";
        return;
      }
      form.reset();
      const elig = String(data?.claim?.eligibility || "review").toUpperCase();
      if (statusEl) {
        statusEl.textContent = `Claim submitted! Automated eligibility check: ${elig}. Our team will email you shortly.`;
      }
    } catch {
      if (statusEl) statusEl.textContent = "Network error. Please email support@cokitomi.shop directly.";
    } finally {
      if (btn) btn.disabled = false;
    }
  });
})();
