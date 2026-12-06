(() => {
  "use strict";

  const API_BASE = "https://cokitomi-api.onrender.com";
  const statusEl = document.getElementById("oauthStatus");
  const titleEl = document.getElementById("oauthTitle");
  const descEl = document.getElementById("oauthDescription");

  function setStatus(message, tone) {
    statusEl.className = `notice is-${tone}`;
    statusEl.textContent = message;
  }

  const params = new URLSearchParams(window.location.search);
  const code = params.get("code");
  const state = params.get("state");
  const oauthError = params.get("error") || params.get("error_description");

  // Scrub authorization parameters from browser URL bar and history immediately
  if (window.location.search) {
    window.history.replaceState({}, document.title, window.location.pathname);
  }

  if (oauthError) {
    titleEl.textContent = "Authorization declined";
    descEl.textContent = "AliExpress did not issue an authorization code.";
    setStatus("Authorization was cancelled or declined on AliExpress. Return to COKITOMI Admin to retry.", "warning");
    return;
  }

  if (!code || !state) {
    titleEl.textContent = "Authorization incomplete";
    descEl.textContent = "No active authorization parameters were found in this request.";
    setStatus("Missing authorization code or state parameter. Start a fresh connection from COKITOMI Admin → Supplier research.", "error");
    return;
  }

  (async () => {
    try {
      const response = await fetch(`${API_BASE}/api/aliexpress/oauth/exchange`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, state }),
        cache: "no-store",
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.connected) {
        titleEl.textContent = "Connection could not complete";
        descEl.textContent = "The COKITOMI server rejected or could not exchange this authorization code.";
        setStatus(result.error || "OAuth state expired or code exchange failed. Start a new connection from COKITOMI Admin.", "error");
        return;
      }

      titleEl.textContent = "AliExpress connected";
      descEl.textContent = "Your AliExpress Open Service credentials have been encrypted with AES-256-GCM and stored on the server.";
      setStatus(
        `Authorization succeeded (${result.persistence === "supabase_encrypted" ? "encrypted in Supabase" : "active in memory"})${result.sellerId ? ` · Account ${result.sellerId}` : ""}. You can close this tab and click Refresh OAuth status in COKITOMI Admin.`,
        "success"
      );
    } catch {
      titleEl.textContent = "Connection interrupted";
      descEl.textContent = "Could not reach the COKITOMI backend service.";
      setStatus("Network timeout while contacting COKITOMI server. Please return to COKITOMI Admin and try again.", "error");
    }
  })();
})();
