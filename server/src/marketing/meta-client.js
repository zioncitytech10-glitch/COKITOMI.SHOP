import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { deriveEncryptionKey, encryptSecret, decryptSecret } from "../aliexpress-client.js";

const DEFAULT_GRAPH_VERSION = "v21.0";
const DEFAULT_SCOPES = ["ads_read", "business_management", "pages_show_list", "instagram_basic"];

function extractActionCount(actions = [], types = ["purchase", "offsite_conversion.fb_pixel_purchase", "omni_purchase"]) {
  if (!Array.isArray(actions)) return 0;
  for (const t of types) {
    const match = actions.find((a) => a?.action_type === t);
    if (match && Number.isFinite(Number(match.value))) return Number(match.value);
  }
  return 0;
}

export class MetaMarketingClient {
  constructor({
    appId = "",
    appSecret = "",
    redirectUri = "",
    graphVersion = DEFAULT_GRAPH_VERSION,
    pixelId = "",
    capiConfigured = false,
    writeEnabled = false,
    supabase,
    encryptionKeySource,
    fetchImpl = fetch,
    nowImpl = Date.now,
  } = {}) {
    this.appId = String(appId || "").trim();
    this.appSecret = String(appSecret || "").trim();
    this.redirectUri = String(redirectUri || "").trim();
    this.graphVersion = String(graphVersion || DEFAULT_GRAPH_VERSION).trim();
    this.pixelId = String(pixelId || "").trim() || null;
    this.capiConfigured = Boolean(capiConfigured);
    this.writeEnabled = Boolean(writeEnabled);
    this.supabase = supabase;
    this.encryptionKey = deriveEncryptionKey(encryptionKeySource || appSecret || "cokitomi-meta-fallback");
    this.fetchImpl = fetchImpl;
    this.nowImpl = nowImpl;
  }

  isConfigured() {
    return Boolean(this.appId && this.appSecret && this.redirectUri);
  }

  #assertConfigured() {
    if (!this.isConfigured()) {
      const err = new Error("Meta Marketing API is not configured (META_APP_ID, META_APP_SECRET, and META_REDIRECT_URI required)");
      err.status = 503;
      throw err;
    }
  }

  #signNonce(nonce, adminId) {
    return createHmac("sha256", this.appSecret || "meta-state")
      .update(`${nonce}:${adminId}:meta`, "utf8")
      .digest("hex");
  }

  async buildAuthorizeUrl({ adminId, scopes = DEFAULT_SCOPES } = {}) {
    this.#assertConfigured();
    if (!adminId) throw Object.assign(new Error("Admin ID is required for Meta OAuth"), { status: 400 });
    const nonce = randomBytes(16).toString("hex");
    const expiresAt = new Date(this.nowImpl() + 10 * 60 * 1000).toISOString();
    await this.supabase.saveOAuthState({ nonce, provider: "meta", adminId, expiresAt });
    const sig = this.#signNonce(nonce, adminId);
    const state = `${nonce}.${sig}`;
    const url = new URL(`https://www.facebook.com/${this.graphVersion}/dialog/oauth`);
    url.searchParams.set("client_id", this.appId);
    url.searchParams.set("redirect_uri", this.redirectUri);
    url.searchParams.set("state", state);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("scope", scopes.join(","));
    return { authorizeUrl: url.toString(), state, expiresAt };
  }

  async #graphGet(path, accessToken, query = {}) {
    const url = new URL(`https://graph.facebook.com/${this.graphVersion}/${path.replace(/^\//, "")}`);
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined && v !== null && v !== "") url.searchParams.set(k, String(v));
    }
    url.searchParams.set("access_token", accessToken);
    const res = await this.fetchImpl(url.toString(), { signal: AbortSignal.timeout(20_000) });
    const data = await res.json().catch(() => null);
    if (!res.ok || data?.error) {
      const msg = data?.error?.message || `Meta Graph API error (${res.status})`;
      const err = new Error(msg);
      err.status = res.status >= 400 ? res.status : 502;
      throw err;
    }
    return data;
  }

  async exchangeCodeForToken({ code, state, adminId }) {
    this.#assertConfigured();
    if (!code || typeof code !== "string") throw Object.assign(new Error("Missing Meta OAuth authorization code"), { status: 400 });
    if (!state || typeof state !== "string" || !state.includes(".")) throw Object.assign(new Error("Invalid Meta OAuth state"), { status: 400 });

    const [nonce, sig] = state.split(".");
    if (!/^[0-9a-f]{32}$/.test(nonce) || !/^[0-9a-f]{64}$/.test(sig || "")) {
      throw Object.assign(new Error("Malformed Meta OAuth state"), { status: 400 });
    }
    const expectedSig = this.#signNonce(nonce, adminId);
    if (!timingSafeEqual(Buffer.from(sig, "utf8"), Buffer.from(expectedSig, "utf8"))) {
      throw Object.assign(new Error("Invalid Meta OAuth state signature"), { status: 403 });
    }
    const consumed = await this.supabase.consumeOAuthState({ nonce, provider: "meta", adminId });
    if (!consumed) throw Object.assign(new Error("Meta OAuth state expired or already used"), { status: 403 });

    const tokenUrl = new URL(`https://graph.facebook.com/${this.graphVersion}/oauth/access_token`);
    tokenUrl.searchParams.set("client_id", this.appId);
    tokenUrl.searchParams.set("client_secret", this.appSecret);
    tokenUrl.searchParams.set("redirect_uri", this.redirectUri);
    tokenUrl.searchParams.set("code", code);

    const tokenRes = await this.fetchImpl(tokenUrl.toString(), { signal: AbortSignal.timeout(20_000) });
    const tokenData = await tokenRes.json().catch(() => null);
    if (!tokenRes.ok || !tokenData?.access_token) {
      throw Object.assign(new Error(tokenData?.error?.message || "Meta OAuth token exchange failed"), { status: 502 });
    }

    let accessToken = tokenData.access_token;
    let expiresIn = Number(tokenData.expires_in) || 3600;

    // Attempt upgrade to long-lived user token (~60 days)
    try {
      const longUrl = new URL(`https://graph.facebook.com/${this.graphVersion}/oauth/access_token`);
      longUrl.searchParams.set("grant_type", "fb_exchange_token");
      longUrl.searchParams.set("client_id", this.appId);
      longUrl.searchParams.set("client_secret", this.appSecret);
      longUrl.searchParams.set("fb_exchange_token", accessToken);
      const longRes = await this.fetchImpl(longUrl.toString(), { signal: AbortSignal.timeout(20_000) });
      const longData = await longRes.json().catch(() => null);
      if (longRes.ok && longData?.access_token) {
        accessToken = longData.access_token;
        expiresIn = Number(longData.expires_in) || 5_184_000;
      }
    } catch { /* keep short-lived token if exchange endpoint unavailable */ }

    const [meData, adAccountsData, pagesData, permsData] = await Promise.all([
      this.#graphGet("me", accessToken, { fields: "id,name" }).catch(() => ({})),
      this.#graphGet("me/adaccounts", accessToken, { fields: "id,account_id,name,currency,account_status,business{id,name}" }).catch(() => ({ data: [] })),
      this.#graphGet("me/accounts", accessToken, { fields: "id,name,instagram_business_account{id,username,name}" }).catch(() => ({ data: [] })),
      this.#graphGet("me/permissions", accessToken).catch(() => ({ data: [] })),
    ]);

    const adAccounts = Array.isArray(adAccountsData?.data) ? adAccountsData.data : [];
    const primaryAccount = adAccounts[0] || null;
    const pages = Array.isArray(pagesData?.data) ? pagesData.data : [];
    const instagramAccounts = pages
      .filter((p) => p.instagram_business_account?.id)
      .map((p) => ({
        page_id: p.id,
        page_name: p.name,
        id: p.instagram_business_account.id,
        username: p.instagram_business_account.username || null,
        name: p.instagram_business_account.name || null,
      }));

    let pixels = [];
    if (primaryAccount?.id) {
      const pixelRes = await this.#graphGet(`${primaryAccount.id}/adspixels`, accessToken, {
        fields: "id,name,last_fired_time,is_unavailable",
      }).catch(() => ({ data: [] }));
      pixels = Array.isArray(pixelRes?.data) ? pixelRes.data : [];
    }

    const grantedScopes = (Array.isArray(permsData?.data) ? permsData.data : [])
      .filter((p) => p.status === "granted")
      .map((p) => p.permission);

    const saved = await this.supabase.upsertMarketingConnection({
      provider: "meta",
      account_id: primaryAccount?.id || primaryAccount?.account_id || null,
      account_name: primaryAccount?.name || meData?.name || null,
      business_id: primaryAccount?.business?.id || null,
      business_name: primaryAccount?.business?.name || null,
      access_token_ciphertext: encryptSecret(accessToken, this.encryptionKey),
      refresh_token_ciphertext: null,
      access_expires_at: new Date(this.nowImpl() + expiresIn * 1000).toISOString(),
      refresh_expires_at: null,
      scopes: grantedScopes,
      assets: {
        user: meData?.id ? { id: meData.id, name: meData.name } : null,
        ad_accounts: adAccounts.map((a) => ({ id: a.id, account_id: a.account_id, name: a.name, currency: a.currency, status: a.account_status })),
        pages: pages.map((p) => ({ id: p.id, name: p.name })),
        instagram_accounts: instagramAccounts,
        pixels,
      },
      write_enabled: false,
      updated_by: adminId,
    });

    return this.#sanitizeConnection(saved);
  }

  async syncCampaignInsights({ startDate, endDate } = {}) {
    const conn = await this.supabase.getMarketingConnection("meta");
    if (!conn?.access_token_ciphertext) {
      throw Object.assign(new Error("Meta Business is not connected yet"), { status: 409 });
    }
    const accessToken = decryptSecret(conn.access_token_ciphertext, this.encryptionKey);
    const adAccounts = Array.isArray(conn.assets?.ad_accounts) && conn.assets.ad_accounts.length
      ? conn.assets.ad_accounts
      : (conn.account_id ? [{ id: conn.account_id, currency: "USD" }] : []);

    if (!adAccounts.length) {
      throw Object.assign(new Error("No Meta Ad Account was found on this connection"), { status: 409 });
    }

    const until = endDate || new Date(this.nowImpl()).toISOString().slice(0, 10);
    const since = startDate || new Date(this.nowImpl() - 30 * 86400_000).toISOString().slice(0, 10);

    const allSnapshots = [];
    for (const account of adAccounts.slice(0, 5)) {
      const actId = String(account.id).startsWith("act_") ? account.id : `act_${account.id}`;
      const [campaignsRes, insightsRes] = await Promise.all([
        this.#graphGet(`${actId}/campaigns`, accessToken, { fields: "id,name,status,effective_status", limit: 100 }).catch(() => ({ data: [] })),
        this.#graphGet(`${actId}/insights`, accessToken, {
          level: "campaign",
          fields: "campaign_id,campaign_name,spend,impressions,reach,clicks,ctr,cpc,cpm,actions,action_values,purchase_roas,date_start,date_stop",
          time_range: JSON.stringify({ since, until }),
          time_increment: "1",
          use_unified_attribution_setting: "true",
          limit: 500,
        }),
      ]);

      const statusById = new Map(
        (Array.isArray(campaignsRes?.data) ? campaignsRes.data : []).map((c) => [c.id, c.effective_status || c.status || "UNKNOWN"]),
      );

      for (const row of Array.isArray(insightsRes?.data) ? insightsRes.data : []) {
        const spend = Number(row.spend) || 0;
        const purchases = extractActionCount(row.actions);
        const purchaseValue = extractActionCount(row.action_values);
        const roasEntry = Array.isArray(row.purchase_roas) ? row.purchase_roas.find((r) => Number.isFinite(Number(r?.value))) : null;
        const roas = roasEntry ? Number(roasEntry.value) : (spend > 0 ? Number((purchaseValue / spend).toFixed(4)) : null);

        allSnapshots.push({
          provider: "meta",
          account_id: actId,
          campaign_id: String(row.campaign_id),
          campaign_name: String(row.campaign_name || row.campaign_id),
          campaign_status: statusById.get(row.campaign_id) || "UNKNOWN",
          stat_date: row.date_start || until,
          currency: String(account.currency || "USD").toUpperCase().slice(0, 3),
          spend: Number(spend.toFixed(2)),
          impressions: Math.max(0, Math.round(Number(row.impressions) || 0)),
          reach: row.reach != null ? Math.max(0, Math.round(Number(row.reach) || 0)) : null,
          clicks: Math.max(0, Math.round(Number(row.clicks) || 0)),
          ctr: row.ctr != null ? Number(Number(row.ctr).toFixed(4)) : null,
          cpc: row.cpc != null ? Number(Number(row.cpc).toFixed(4)) : null,
          cpm: row.cpm != null ? Number(Number(row.cpm).toFixed(4)) : null,
          video_views: null,
          conversions: Number(purchases.toFixed(2)),
          cost_per_conversion: purchases > 0 ? Number((spend / purchases).toFixed(4)) : null,
          conversion_value: Number(purchaseValue.toFixed(2)),
          roas,
          raw_metrics: { date_start: row.date_start, date_stop: row.date_stop },
        });
      }
    }

    if (allSnapshots.length) {
      await this.supabase.upsertMarketingCampaignSnapshots(allSnapshots);
    }
    return { synced: allSnapshots.length, startDate: since, endDate: until };
  }

  #sanitizeConnection(conn) {
    if (!conn) return null;
    return {
      connected: true,
      provider: "meta",
      account_id: conn.account_id || null,
      account_name: conn.account_name || null,
      business_id: conn.business_id || null,
      business_name: conn.business_name || null,
      access_expires_at: conn.access_expires_at || null,
      scopes: Array.isArray(conn.scopes) ? conn.scopes : [],
      assets: conn.assets || {},
      write_enabled: Boolean(this.writeEnabled && conn.write_enabled),
      connected_at: conn.connected_at || null,
      updated_at: conn.updated_at || null,
    };
  }

  async getConnectionStatus() {
    const conn = await this.supabase.getMarketingConnection("meta").catch(() => null);
    const sanitized = this.#sanitizeConnection(conn);
    return {
      provider: "meta",
      configured: this.isConfigured(),
      connected: Boolean(sanitized),
      readOnlyMode: !this.writeEnabled,
      pixelId: this.pixelId || sanitized?.assets?.pixels?.[0]?.id || null,
      capiConfigured: this.capiConfigured,
      connection: sanitized,
    };
  }
}
