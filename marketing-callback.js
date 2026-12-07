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
  const provider = params.get("provider") || (params.get("auth_code") ? "tiktok" : "meta");
  const code = params.get("auth_code") || params.get("code");
  const state = params.get("state");
  const oauthError = params.get("error") || params.get("error_description");

  if (window.location.search) {
    window.history.replaceState({}, document.title, window.location.pathname);
  }

  if (oauthError) {
    titleEl.textContent = "Authorization declined";
    descEl.textContent = "The marketing platform did not issue an authorization code.";
    setStatus("Authorization was cancelled or declined. Return to COKITOMI Admin → Marketing to retry.", "warning");
    return;
  }

  if (!["meta", "tiktok"].includes(provider) || !code || !state) {
    titleEl.textContent = "Authorization incomplete";
    descEl.textContent = "Missing provider, authorization code, or state parameter.";
    setStatus("Start a fresh connection from COKITOMI Admin → Marketing.", "error");
    return;
  }

  (async () => {
    try {
      const supabaseUrl = window.COKITOMI_SUPABASE_URL;
      const publishableKey = window.COKITOMI_SUPABASE_PUBLISHABLE_KEY;
      if (!supabaseUrl || !publishableKey || !window.supabase?.createClient) {
        setStatus("Public Supabase config is missing.", "error");
        return;
      }
      const authClient = window.supabase.createClient(supabaseUrl, publishableKey, {
        auth: { persistSession: true, autoRefreshToken: false, detectSessionInUrl: false },
      });
      const { data: { session } } = await authClient.auth.getSession();
      if (!session?.access_token) {
        titleEl.textContent = "Admin sign-in required";
        setStatus("Please sign in to COKITOMI Admin in this browser, then retry connecting from Marketing.", "warning");
        return;
      }

      const response = await fetch(`${API_BASE}/api/admin/marketing/${encodeURIComponent(provider)}/oauth/exchange`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ code, auth_code: code, state }),
        cache: "no-store",
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.connected) {
        titleEl.textContent = "Connection could not complete";
        setStatus(result.error || "OAuth state expired or code exchange failed. Start a new connection from COKITOMI Admin.", "error");
        return;
      }

      const label = provider === "meta" ? "Meta Business" : "TikTok Business";
      titleEl.textContent = `${label} connected`;
      descEl.textContent = `Your ${label} credentials have been encrypted with AES-256-GCM and stored on the server in read-only reporting mode.`;
      setStatus(`Connected ${result.connection?.account_name || result.connection?.account_id || label}. You can return to COKITOMI Admin → Marketing and click Sync now.`, "success");
    } catch {
      titleEl.textContent = "Connection interrupted";
      setStatus("Network timeout while contacting COKITOMI server. Please return to COKITOMI Admin and try again.", "error");
    }
  })();
})();
