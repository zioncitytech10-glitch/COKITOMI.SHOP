import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { deriveEncryptionKey, encryptSecret, decryptSecret } from "../aliexpress-client.js";

const TIKTOK_API_BASE = "https://business-api.tiktok.com/open_api/v1.3";

export class TikTokMarketingClient {
  constructor({
    appId = "",
    appSecret = "",
    redirectUri = "",
    pixelId = "",
    eventsApiConfigured = false,
    writeEnabled = false,
    supabase,
    encryptionKeySource,
    fetchImpl = fetch,
    nowImpl = Date.now,
  } = {}) {
    this.appId = String(appId || "").trim();
    this.appSecret = String(appSecret || "").trim();
    this.redirectUri = String(redirectUri || "").trim();
    this.pixelId = String(pixelId || "").trim() || null;
    this.eventsApiConfigured = Boolean(eventsApiConfigured);
    this.writeEnabled = Boolean(writeEnabled);
    this.supabase = supabase;
    this.encryptionKey = deriveEncryptionKey(encryptionKeySource || appSecret || "cokitomi-tiktok-fallback");
    this.fetchImpl = fetchImpl;
    this.nowImpl = nowImpl;
  }

  isConfigured() {
    return Boolean(this.appId && this.appSecret && this.redirectUri);
  }

  #assertConfigured() {
    if (!this.isConfigured()) {
      const err = new Error("TikTok Marketing API is not configured (TIKTOK_APP_ID, TIKTOK_APP_SECRET, and TIKTOK_REDIRECT_URI required)");
      err.status = 503;
      throw err;
    }
  }

  #signNonce(nonce, adminId) {
    return createHmac("sha256", this.appSecret || "tiktok-state")
      .update(`${nonce}:${adminId}:tiktok`, "utf8")
      .digest("hex");
  }

  async buildAuthorizeUrl({ adminId } = {}) {
    this.#assertConfigured();
    if (!adminId) throw Object.assign(new Error("Admin ID is required for TikTok OAuth"), { status: 400 });
    const nonce = randomBytes(16).toString("hex");
    const expiresAt = new Date(this.nowImpl() + 10 * 60 * 1000).toISOString();
    await this.supabase.saveOAuthState({ nonce, provider: "tiktok", adminId, expiresAt });
    const sig = this.#signNonce(nonce, adminId);
    const state = `${nonce}.${sig}`;
    const url = new URL("https://business-api.tiktok.com/portal/auth");
    url.searchParams.set("app_id", this.appId);
    url.searchParams.set("redirect_uri", this.redirectUri);
    url.searchParams.set("state", state);
    return { authorizeUrl: url.toString(), state, expiresAt };
  }

  async #apiRequest(path, { method = "GET", accessToken = "", query = {}, body = null } = {}) {
    const url = new URL(`${TIKTOK_API_BASE}/${path.replace(/^\//, "")}`);
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined && v !== null && v !== "") {
        url.searchParams.set(k, typeof v === "object" ? JSON.stringify(v) : String(v));
      }
    }
    const headers = { "Content-Type": "application/json" };
    if (accessToken) headers["Access-Token"] = accessToken;
    const res = await this.fetchImpl(url.toString(), {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(20_000),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || (data && data.code !== undefined && data.code !== 0)) {
      const err = new Error(data?.message || `TikTok Marketing API error (${res.status})`);
      err.status = res.status >= 400 ? res.status : 502;
      throw err;
    }
    return data?.data ?? {};
  }

  async exchangeCodeForToken({ authCode, state, adminId }) {
    this.#assertConfigured();
    if (!authCode || typeof authCode !== "string") throw Object.assign(new Error("Missing TikTok OAuth auth_code"), { status: 400 });
    if (!state || typeof state !== "string" || !state.includes(".")) throw Object.assign(new Error("Invalid TikTok OAuth state"), { status: 400 });

    const [nonce, sig] = state.split(".");
    if (!/^[0-9a-f]{32}$/.test(nonce) || !/^[0-9a-f]{64}$/.test(sig || "")) {
      throw Object.assign(new Error("Malformed TikTok OAuth state"), { status: 400 });
    }
    const expectedSig = this.#signNonce(nonce, adminId);
    if (!timingSafeEqual(Buffer.from(sig, "utf8"), Buffer.from(expectedSig, "utf8"))) {
      throw Object.assign(new Error("Invalid TikTok OAuth state signature"), { status: 403 });
    }
    const consumed = await this.supabase.consumeOAuthState({ nonce, provider: "tiktok", adminId });
    if (!consumed) throw Object.assign(new Error("TikTok OAuth state expired or already used"), { status: 403 });

    const tokenData = await this.#apiRequest("oauth2/access_token/", {
      method: "POST",
      body: {
        app_id: this.appId,
        secret: this.appSecret,
        auth_code: authCode,
        return_advertiser_ids: true,
        is_long_term: true,
      },
    });

    const accessToken = tokenData.access_token;
    if (!accessToken) throw Object.assign(new Error("TikTok OAuth did not return an access_token"), { status: 502 });

    const advData = await this.#apiRequest("oauth2/advertiser/get/", {
      method: "GET",
      accessToken,
      query: { app_id: this.appId, secret: this.appSecret },
    }).catch(() => ({ list: [] }));

    const advertisers = Array.isArray(advData?.list) ? advData.list : (
      Array.isArray(tokenData.advertiser_ids)
        ? tokenData.advertiser_ids.map((id) => ({ advertiser_id: String(id), advertiser_name: `Advertiser ${id}` }))
        : []
    );
    const primary = advertisers[0] || null;

    let pixels = [];
    if (primary?.advertiser_id) {
      const pixelRes = await this.#apiRequest("pixel/list/", {
        method: "GET",
        accessToken,
        query: { advertiser_id: primary.advertiser_id, page_size: 20 },
      }).catch(() => ({ pixels: [] }));
      pixels = Array.isArray(pixelRes?.pixels) ? pixelRes.pixels : [];
    }

    const saved = await this.supabase.upsertMarketingConnection({
      provider: "tiktok",
      account_id: primary?.advertiser_id ? String(primary.advertiser_id) : null,
      account_name: primary?.advertiser_name || null,
      business_id: null,
      business_name: null,
      access_token_ciphertext: encryptSecret(accessToken, this.encryptionKey),
      refresh_token_ciphertext: null,
      access_expires_at: tokenData.expires_in
        ? new Date(this.nowImpl() + Number(tokenData.expires_in) * 1000).toISOString()
        : null,
      refresh_expires_at: null,
      scopes: Array.isArray(tokenData.scope) ? tokenData.scope : [],
      assets: {
        advertisers: advertisers.map((a) => ({ advertiser_id: String(a.advertiser_id), advertiser_name: a.advertiser_name })),
        pixels: pixels.map((p) => ({ pixel_id: p.pixel_id, pixel_code: p.pixel_code, pixel_name: p.pixel_name })),
      },
      write_enabled: false,
      updated_by: adminId,
    });

    return this.#sanitizeConnection(saved);
  }

  async syncCampaignInsights({ startDate, endDate } = {}) {
    const conn = await this.supabase.getMarketingConnection("tiktok");
    if (!conn?.access_token_ciphertext) {
      throw Object.assign(new Error("TikTok Business is not connected yet"), { status: 409 });
    }
    const accessToken = decryptSecret(conn.access_token_ciphertext, this.encryptionKey);
    const advertisers = Array.isArray(conn.assets?.advertisers) && conn.assets.advertisers.length
      ? conn.assets.advertisers
      : (conn.account_id ? [{ advertiser_id: conn.account_id }] : []);

    if (!advertisers.length) {
      throw Object.assign(new Error("No TikTok Advertiser ID was found on this connection"), { status: 409 });
    }

    const until = endDate || new Date(this.nowImpl()).toISOString().slice(0, 10);
    const since = startDate || new Date(this.nowImpl() - 30 * 86400_000).toISOString().slice(0, 10);

    const allSnapshots = [];
    for (const adv of advertisers.slice(0, 5)) {
      const advId = String(adv.advertiser_id);
      const [campData, reportData] = await Promise.all([
        this.#apiRequest("campaign/get/", {
          method: "GET",
          accessToken,
          query: { advertiser_id: advId, page_size: 100 },
        }).catch(() => ({ list: [] })),
        this.#apiRequest("report/integrated/get/", {
          method: "GET",
          accessToken,
          query: {
            advertiser_id: advId,
            report_type: "BASIC",
            data_level: "AUCTION_CAMPAIGN",
            dimensions: ["campaign_id", "stat_time_day"],
            metrics: [
              "campaign_name",
              "spend",
              "impressions",
              "clicks",
              "ctr",
              "cpc",
              "cpm",
              "video_views",
              "conversion",
              "cost_per_conversion",
              "total_complete_payment_value",
              "complete_payment_roas",
            ],
            start_date: since,
            end_date: until,
            page_size: 500,
          },
        }),
      ]);

      const campInfo = new Map(
        (Array.isArray(campData?.list) ? campData.list : []).map((c) => [String(c.campaign_id), c]),
      );

      for (const row of Array.isArray(reportData?.list) ? reportData.list : []) {
        const dims = row.dimensions || {};
        const m = row.metrics || {};
        const cid = String(dims.campaign_id || "");
        if (!cid) continue;
        const spend = Number(m.spend) || 0;
        const conversions = Number(m.conversion) || 0;
        const conversionValue = Number(m.total_complete_payment_value) || 0;
        const roas = m.complete_payment_roas != null && Number.isFinite(Number(m.complete_payment_roas))
          ? Number(m.complete_payment_roas)
          : (spend > 0 ? Number((conversionValue / spend).toFixed(4)) : null);
        const info = campInfo.get(cid);

        allSnapshots.push({
          provider: "tiktok",
          account_id: advId,
          campaign_id: cid,
          campaign_name: String(m.campaign_name || info?.campaign_name || cid),
          campaign_status: info?.operation_status || info?.secondary_status || "UNKNOWN",
          stat_date: String(dims.stat_time_day || until).slice(0, 10),
          currency: "USD",
          spend: Number(spend.toFixed(2)),
          impressions: Math.max(0, Math.round(Number(m.impressions) || 0)),
          reach: null,
          clicks: Math.max(0, Math.round(Number(m.clicks) || 0)),
          ctr: m.ctr != null ? Number(Number(m.ctr).toFixed(4)) : null,
          cpc: m.cpc != null ? Number(Number(m.cpc).toFixed(4)) : null,
          cpm: m.cpm != null ? Number(Number(m.cpm).toFixed(4)) : null,
          video_views: m.video_views != null ? Math.max(0, Math.round(Number(m.video_views) || 0)) : null,
          conversions: Number(conversions.toFixed(2)),
          cost_per_conversion: conversions > 0 ? Number((spend / conversions).toFixed(4)) : null,
          conversion_value: Number(conversionValue.toFixed(2)),
          roas,
          raw_metrics: { dimensions: dims },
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
      provider: "tiktok",
      account_id: conn.account_id || null,
      account_name: conn.account_name || null,
      access_expires_at: conn.access_expires_at || null,
      scopes: Array.isArray(conn.scopes) ? conn.scopes : [],
      assets: conn.assets || {},
      write_enabled: Boolean(this.writeEnabled && conn.write_enabled),
      connected_at: conn.connected_at || null,
      updated_at: conn.updated_at || null,
    };
  }

  async getConnectionStatus() {
    const conn = await this.supabase.getMarketingConnection("tiktok").catch(() => null);
    const sanitized = this.#sanitizeConnection(conn);
    return {
      provider: "tiktok",
      configured: this.isConfigured(),
      connected: Boolean(sanitized),
      readOnlyMode: !this.writeEnabled,
      pixelId: this.pixelId || sanitized?.assets?.pixels?.[0]?.pixel_id || null,
      eventsApiConfigured: this.eventsApiConfigured,
      connection: sanitized,
    };
  }
}
