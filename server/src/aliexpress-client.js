import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";

const DEFAULT_API_BASE_URL = "https://api-sg.aliexpress.com";
const DEFAULT_OAUTH_AUTHORIZE_URL = "https://api-sg.aliexpress.com/oauth/authorize";
const TOKEN_CREATE_PATH = "/auth/token/create";
const TOKEN_REFRESH_PATH = "/auth/token/refresh";
const EXPIRY_SKEW_MS = 5 * 60 * 1000;
const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;
const MAX_PENDING_STATES = 200;

const RATE_LIMIT_CODE_PATTERNS = /ApiCallLimit|FrequencyLimit|isp\.top-remote-connection-limit|isv\.access-control-exceeded|429|TOO_MANY_REQUESTS/i;
const AUTH_ERROR_CODE_PATTERNS = /IllegalAccessToken|InvalidAccessToken|AccessTokenExpired|SessionExpired|InvalidSession|27|26/i;
const PERMISSION_ERROR_PATTERNS = /InsufficientPermission|PermissionDenied|10002|isv\.permission-api-package-limit|UnauthorizedApi/i;
const SIGNATURE_ERROR_PATTERNS = /IncompleteSignature|InvalidSignature|IllegalSign|25/i;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function signAliExpressParams(params, appSecret, apiPath = "") {
  if (typeof appSecret !== "string" || !appSecret) {
    throw new Error("AliExpress appSecret is required for signing");
  }
  const keys = Object.keys(params)
    .filter((key) => key !== "sign" && params[key] !== undefined && params[key] !== null && params[key] !== "")
    .sort();
  let base = apiPath ? String(apiPath) : "";
  for (const key of keys) {
    base += `${key}${String(params[key])}`;
  }
  return createHmac("sha256", Buffer.from(appSecret, "utf8"))
    .update(Buffer.from(base, "utf8"))
    .digest("hex")
    .toUpperCase();
}

export function deriveEncryptionKey(...secrets) {
  const material = secrets.filter((s) => typeof s === "string" && s.length > 0).join("::cokitomi-ae-v1::");
  if (!material) throw new Error("Key material is required");
  return createHash("sha256").update(material, "utf8").digest();
}

export function encryptSecret(plaintext, keyBuffer) {
  if (typeof plaintext !== "string" || !plaintext) throw new Error("Plaintext token is required");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyBuffer, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1.${iv.toString("base64url")}.${tag.toString("base64url")}.${encrypted.toString("base64url")}`;
}

export function decryptSecret(payload, keyBuffer) {
  if (typeof payload !== "string" || !payload.startsWith("v1.")) {
    throw new Error("Invalid encrypted token format");
  }
  const parts = payload.split(".");
  if (parts.length !== 4) throw new Error("Malformed encrypted token");
  const iv = Buffer.from(parts[1], "base64url");
  const tag = Buffer.from(parts[2], "base64url");
  const ciphertext = Buffer.from(parts[3], "base64url");
  if (iv.length !== 12 || tag.length !== 16) throw new Error("Invalid cipher parameters");
  const decipher = createDecipheriv("aes-256-gcm", keyBuffer, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
}

export class AliExpressClient {
  constructor({
    appKey = "",
    appSecret = "",
    redirectUri = "",
    apiBaseUrl = DEFAULT_API_BASE_URL,
    oauthAuthorizeUrl = DEFAULT_OAUTH_AUTHORIZE_URL,
    encryptionMaterial = "",
    minIntervalMs = 1200,
    maxRateLimitRetries = 1,
    circuitBreakerThreshold = 2,
    cooldownBaseMs = 30_000,
    cooldownMaxMs = 300_000,
    orderingEnabled = false,
    tokenStore = null,
    fetchImpl = fetch,
    nowImpl = Date.now,
    sleepImpl = sleep,
    randomImpl = Math.random,
  } = {}) {
    this.appKey = String(appKey || "").trim();
    this.appSecret = String(appSecret || "").trim();
    this.redirectUri = String(redirectUri || "").trim();
    this.apiBaseUrl = String(apiBaseUrl || DEFAULT_API_BASE_URL).replace(/\/$/, "");
    this.oauthAuthorizeUrl = String(oauthAuthorizeUrl || DEFAULT_OAUTH_AUTHORIZE_URL);
    this.minIntervalMs = Math.max(500, Number(minIntervalMs) || 1200);
    this.maxRateLimitRetries = Math.min(3, Math.max(0, Number(maxRateLimitRetries) || 0));
    this.circuitBreakerThreshold = Math.min(10, Math.max(1, Number(circuitBreakerThreshold) || 2));
    this.cooldownBaseMs = Math.max(1000, Number(cooldownBaseMs) || 30_000);
    this.cooldownMaxMs = Math.max(this.cooldownBaseMs, Number(cooldownMaxMs) || 300_000);
    this.orderingEnabled = orderingEnabled === true;
    this.tokenStore = tokenStore;
    this.fetchImpl = fetchImpl;
    this.nowImpl = nowImpl;
    this.sleepImpl = sleepImpl;
    this.randomImpl = randomImpl;

    this.encryptionKey = this.appSecret
      ? deriveEncryptionKey(this.appSecret, encryptionMaterial || "cokitomi-default-salt")
      : null;

    this.tokenState = null; // { accessToken, refreshToken, accessExpiresAt, refreshExpiresAt, accountId, sellerId, userNick, persistence }
    this.tokenLoadPromise = null;
    this.tokenRefreshPromise = null;
    this.pendingStates = new Map();
    this.seenOutOrderIds = new Set();

    this.lastRequestAt = null;
    this.cooldownUntil = 0;
    this.requestQueue = Promise.resolve();
    this.circuitState = "closed";
    this.circuitOpenedAt = null;
    this.circuitOpenReason = null;
    this.consecutiveRateLimits = 0;
    this.metrics = {
      requestsSent: 0,
      rateLimitedResponses: 0,
      circuitBlockedRequests: 0,
      retriedRequests: 0,
      recoveredRequests: 0,
    };
  }

  isConfigured() {
    return Boolean(this.appKey && this.appSecret && this.redirectUri);
  }

  #assertConfigured() {
    if (!this.isConfigured()) {
      const error = new Error("AliExpress credentials (ALIEXPRESS_APP_KEY, ALIEXPRESS_APP_SECRET, ALIEXPRESS_REDIRECT_URI) are not configured");
      error.status = 503;
      error.code = "ALIEXPRESS_NOT_CONFIGURED";
      throw error;
    }
  }

  createAuthorizationUrl({ adminId }) {
    this.#assertConfigured();
    if (!adminId || typeof adminId !== "string") {
      throw Object.assign(new Error("Valid administrator ID is required to start OAuth"), { status: 400 });
    }
    const now = this.nowImpl();
    // Prune expired OAuth state nonces
    for (const [nonce, record] of this.pendingStates.entries()) {
      if (now >= record.expiresAt) this.pendingStates.delete(nonce);
    }
    if (this.pendingStates.size >= MAX_PENDING_STATES) {
      const oldestKey = this.pendingStates.keys().next().value;
      if (oldestKey) this.pendingStates.delete(oldestKey);
    }

    const nonce = randomBytes(16).toString("hex");
    const expiresAt = now + OAUTH_STATE_TTL_MS;
    const payload = `${nonce}.${expiresAt}`;
    const sig = createHmac("sha256", this.encryptionKey).update(payload, "utf8").digest("base64url");
    const state = `${payload}.${sig}`;
    this.pendingStates.set(nonce, { adminId, expiresAt });

    const url = new URL(this.oauthAuthorizeUrl);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("force_auth", "true");
    url.searchParams.set("client_id", this.appKey);
    url.searchParams.set("redirect_uri", this.redirectUri);
    url.searchParams.set("state", state);

    return {
      authorizationUrl: url.toString(),
      expiresAt: new Date(expiresAt).toISOString(),
      nonce,
    };
  }

  async createAuthorizationUrlAsync({ adminId }) {
    const created = this.createAuthorizationUrl({ adminId });
    if (this.tokenStore?.saveOAuthState) {
      await this.tokenStore.saveOAuthState({
        nonce: created.nonce,
        provider: "aliexpress",
        adminId,
        expiresAt: created.expiresAt,
      }).catch(() => null);
    }
    return {
      authorizationUrl: created.authorizationUrl,
      expiresAt: created.expiresAt,
    };
  }

  #verifyStateSignatureAndTtl(stateToken) {
    this.#assertConfigured();
    if (typeof stateToken !== "string" || stateToken.length > 300) return null;
    const parts = stateToken.split(".");
    if (parts.length !== 3) return null;
    const [nonce, expiresRaw, suppliedSig] = parts;
    if (!/^[0-9a-f]{32}$/.test(nonce) || !/^\d{10,16}$/.test(expiresRaw)) return null;

    const payload = `${nonce}.${expiresRaw}`;
    const expectedSig = createHmac("sha256", this.encryptionKey).update(payload, "utf8").digest("base64url");
    const suppliedBuf = Buffer.from(suppliedSig, "utf8");
    const expectedBuf = Buffer.from(expectedSig, "utf8");
    if (suppliedBuf.length !== expectedBuf.length || !timingSafeEqual(suppliedBuf, expectedBuf)) {
      return null;
    }

    const expiresAt = Number(expiresRaw);
    const now = this.nowImpl();
    if (now >= expiresAt) {
      this.pendingStates.delete(nonce);
      return null;
    }
    return { nonce, expiresAt, now };
  }

  verifyAndConsumeOAuthState(stateToken) {
    const parsed = this.#verifyStateSignatureAndTtl(stateToken);
    if (!parsed) return null;
    const record = this.pendingStates.get(parsed.nonce);
    this.pendingStates.delete(parsed.nonce); // Single-use consumption prevents replay
    if (!record || parsed.now >= record.expiresAt) {
      return null;
    }
    return { adminId: record.adminId };
  }

  async verifyAndConsumeOAuthStateAsync(stateToken) {
    const parsed = this.#verifyStateSignatureAndTtl(stateToken);
    if (!parsed) return null;
    const memRecord = this.pendingStates.get(parsed.nonce);
    this.pendingStates.delete(parsed.nonce);

    if (this.tokenStore?.consumeOAuthState) {
      const dbConsumed = await this.tokenStore.consumeOAuthState(parsed.nonce, "aliexpress").catch(() => undefined);
      if (dbConsumed && dbConsumed.admin_id) {
        return { adminId: dbConsumed.admin_id };
      }
      if (dbConsumed === null) {
        return null;
      }
    }

    if (!memRecord || parsed.now >= memRecord.expiresAt) {
      return null;
    }
    return { adminId: memRecord.adminId };
  }

  async #persistTokens(tokenData, adminId = null) {
    this.tokenState = { ...tokenData, persistence: "memory" };
    if (!this.tokenStore?.saveSupplierConnection || !this.encryptionKey) {
      return this.tokenState;
    }
    try {
      const saved = await this.tokenStore.saveSupplierConnection({
        provider: "aliexpress",
        account_id: tokenData.accountId || null,
        seller_id: tokenData.sellerId || null,
        user_nick: tokenData.userNick || null,
        access_token_ciphertext: encryptSecret(tokenData.accessToken, this.encryptionKey),
        refresh_token_ciphertext: tokenData.refreshToken
          ? encryptSecret(tokenData.refreshToken, this.encryptionKey)
          : null,
        access_expires_at: new Date(tokenData.accessExpiresAt).toISOString(),
        refresh_expires_at: tokenData.refreshExpiresAt
          ? new Date(tokenData.refreshExpiresAt).toISOString()
          : null,
        updated_by: adminId || null,
      });
      this.tokenState.persistence = saved?.migrationPending ? "memory_only_migration_pending" : "supabase_encrypted";
    } catch {
      this.tokenState.persistence = "memory_fallback";
    }
    return this.tokenState;
  }

  async #loadPersistedTokens() {
    if (this.tokenState) return this.tokenState;
    if (!this.tokenStore?.getSupplierConnection || !this.encryptionKey) return null;
    if (this.tokenLoadPromise) return this.tokenLoadPromise;

    this.tokenLoadPromise = (async () => {
      try {
        const row = await this.tokenStore.getSupplierConnection("aliexpress");
        if (!row?.access_token_ciphertext) return null;
        const accessToken = decryptSecret(row.access_token_ciphertext, this.encryptionKey);
        const refreshToken = row.refresh_token_ciphertext
          ? decryptSecret(row.refresh_token_ciphertext, this.encryptionKey)
          : null;
        this.tokenState = {
          accessToken,
          refreshToken,
          accessExpiresAt: Date.parse(row.access_expires_at) || 0,
          refreshExpiresAt: row.refresh_expires_at ? (Date.parse(row.refresh_expires_at) || 0) : 0,
          accountId: row.account_id || null,
          sellerId: row.seller_id || null,
          userNick: row.user_nick || null,
          persistence: "supabase_encrypted",
        };
        return this.tokenState;
      } catch {
        return null;
      } finally {
        this.tokenLoadPromise = null;
      }
    })();
    return this.tokenLoadPromise;
  }

  async getConnectionStatus() {
    if (!this.isConfigured()) {
      return {
        configured: false,
        connected: false,
        appStatusNote: "Set ALIEXPRESS_APP_KEY, ALIEXPRESS_APP_SECRET, and ALIEXPRESS_REDIRECT_URI in server environment.",
        circuitBreaker: this.getCircuitStatus(),
        orderingEnabled: this.orderingEnabled,
      };
    }
    const state = await this.#loadPersistedTokens();
    const now = this.nowImpl();
    const accessValid = Boolean(state?.accessToken && now < state.accessExpiresAt - EXPIRY_SKEW_MS);
    const refreshValid = Boolean(state?.refreshToken && (!state.refreshExpiresAt || now < state.refreshExpiresAt - EXPIRY_SKEW_MS));
    return {
      configured: true,
      connected: accessValid || refreshValid,
      accessTokenValid: accessValid,
      refreshAvailable: refreshValid,
      accessExpiresAt: state?.accessExpiresAt ? new Date(state.accessExpiresAt).toISOString() : null,
      refreshExpiresAt: state?.refreshExpiresAt ? new Date(state.refreshExpiresAt).toISOString() : null,
      accountId: state?.accountId || null,
      sellerId: state?.sellerId || null,
      persistence: state?.persistence || "unconnected",
      orderingEnabled: this.orderingEnabled,
      circuitBreaker: this.getCircuitStatus(),
      metrics: this.getMetrics(),
    };
  }

  getCircuitStatus() {
    const now = this.nowImpl();
    const retryAfterMs = this.cooldownUntil > now ? this.cooldownUntil - now : 0;
    const effectiveState = this.circuitState === "open" && retryAfterMs === 0 ? "half_open" : this.circuitState;
    return {
      state: effectiveState,
      openReason: this.circuitOpenReason,
      openedAt: this.circuitOpenedAt,
      cooldownUntil: this.cooldownUntil || null,
      retryAfterMs,
      consecutiveRateLimits: this.consecutiveRateLimits,
    };
  }

  getMetrics() {
    return { ...this.metrics };
  }

  #enqueue(operation) {
    const pending = this.requestQueue.then(operation);
    this.requestQueue = pending.then(() => undefined, () => undefined);
    return pending;
  }

  #computeBackoffMs(attemptIndex, retryAfterMs = 0) {
    const exponential = Math.min(this.cooldownMaxMs, this.cooldownBaseMs * (2 ** attemptIndex));
    const jitter = Math.floor(this.randomImpl() * Math.min(1000, Math.floor(exponential * 0.1)));
    return Math.min(this.cooldownMaxMs, Math.max(exponential + jitter, retryAfterMs || 0));
  }

  async #executeScheduled(endpointLabel, requestFn) {
    return this.#enqueue(async () => {
      let retryIndex = 0;
      while (true) {
        const now = this.nowImpl();
        if (this.circuitState === "open") {
          if (now < this.cooldownUntil) {
            this.metrics.circuitBlockedRequests++;
            const err = new Error("AliExpress circuit breaker is open during rate-limit cooldown");
            err.rateLimited = true;
            err.circuitOpen = true;
            err.aeEndpoint = endpointLabel;
            err.retryAfterMs = this.cooldownUntil - now;
            throw err;
          }
          this.circuitState = "half_open";
        }

        const spacingWait = this.lastRequestAt === null ? 0 : Math.max(0, this.minIntervalMs - (now - this.lastRequestAt));
        const cooldownWait = Math.max(0, this.cooldownUntil - now);
        const wait = Math.max(spacingWait, cooldownWait);
        if (wait > 0) await this.sleepImpl(wait);
        this.lastRequestAt = this.nowImpl();

        try {
          let result;
          try {
            this.metrics.requestsSent++;
            result = await requestFn();
          } finally {
            this.lastRequestAt = this.nowImpl();
          }
          if (this.circuitState === "half_open" || this.consecutiveRateLimits > 0) {
            this.metrics.recoveredRequests++;
            this.circuitState = "closed";
            this.circuitOpenedAt = null;
            this.circuitOpenReason = null;
            this.consecutiveRateLimits = 0;
            this.cooldownUntil = 0;
          }
          return result;
        } catch (error) {
          if (!error.rateLimited) throw error;
          this.metrics.rateLimitedResponses++;
          this.consecutiveRateLimits++;
          const delay = this.#computeBackoffMs(Math.max(retryIndex, this.consecutiveRateLimits - 1), error.retryAfterMs || 0);
          this.cooldownUntil = Math.max(this.cooldownUntil, this.nowImpl() + delay);

          const wasHalfOpen = this.circuitState === "half_open";
          if (wasHalfOpen || this.consecutiveRateLimits >= this.circuitBreakerThreshold) {
            this.circuitState = "open";
            this.circuitOpenedAt = this.nowImpl();
            this.circuitOpenReason = `Rate limit on ${endpointLabel}${error.providerCode ? ` (${error.providerCode})` : ""}`;
          }
          if (wasHalfOpen || this.circuitState === "open" || retryIndex >= this.maxRateLimitRetries) {
            throw error;
          }
          retryIndex++;
          this.metrics.retriedRequests++;
        }
      }
    });
  }

  async #sendRequest(url, formParams, endpointLabel) {
    let response;
    try {
      const body = new URLSearchParams(formParams).toString();
      response = await this.fetchImpl(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded;charset=utf-8",
          Accept: "application/json",
        },
        body,
        signal: AbortSignal.timeout(25_000),
      });
    } catch (cause) {
      const timeoutFailure = cause?.name === "TimeoutError" || cause?.name === "AbortError";
      const error = new Error(timeoutFailure ? "AliExpress request timed out" : "AliExpress network request failed");
      error.timeoutFailure = timeoutFailure;
      error.networkFailure = !timeoutFailure;
      error.aeEndpoint = endpointLabel;
      throw error;
    }

    let data;
    try {
      data = await response.json();
    } catch {
      const error = new Error("AliExpress returned a non-JSON response");
      error.httpStatus = response.status;
      error.protocolFailure = true;
      error.rateLimited = response.status === 429;
      error.aeEndpoint = endpointLabel;
      throw error;
    }

    const nestedResp = data?.aliexpress_ds_text_search_response
      || data?.aliexpress_ds_product_get_response
      || data?.aliexpress_ds_freight_query_response
      || data?.aliexpress_ds_recommend_feed_get_response
      || null;
    const nestedErr = nestedResp
      && nestedResp.code !== undefined
      && !["0", "00", "200", 0, 200].includes(nestedResp.code)
      && !nestedResp.data
      && !nestedResp.result
      ? nestedResp
      : null;

    const errPayload = data?.error_response
      || nestedErr
      || (data?.code && data?.code !== "0" && data?.code !== 0 && !data?.access_token && !data?.result && !nestedResp ? data : null);
    if (!response.ok || errPayload) {
      const rawCode = String(errPayload?.sub_code || errPayload?.code || response.status || "UNKNOWN");
      const safeCode = /^[A-Za-z0-9._:-]{1,64}$/.test(rawCode) ? rawCode : "PROVIDER_ERROR";
      const requestId = typeof (errPayload?.request_id || data?.request_id) === "string"
        && /^[A-Za-z0-9._:-]{1,120}$/.test(errPayload?.request_id || data?.request_id)
        ? (errPayload?.request_id || data?.request_id)
        : null;
      const error = new Error("AliExpress API request failed");
      error.httpStatus = response.status;
      error.providerCode = safeCode;
      error.aeEndpoint = endpointLabel;
      error.aeRequestId = requestId;
      error.rateLimited = response.status === 429 || RATE_LIMIT_CODE_PATTERNS.test(safeCode);
      error.authFailure = AUTH_ERROR_CODE_PATTERNS.test(safeCode);
      error.permissionDenied = PERMISSION_ERROR_PATTERNS.test(safeCode);
      error.signatureFailure = SIGNATURE_ERROR_PATTERNS.test(safeCode);
      throw error;
    }

    return data;
  }

  #parseTokenPayload(data) {
    const payload = data?.token_result || data || {};
    const accessToken = payload.access_token;
    if (typeof accessToken !== "string" || !accessToken.trim()) {
      const error = new Error("AliExpress token response did not include an access_token");
      error.protocolFailure = true;
      error.aePhase = "oauth_token";
      throw error;
    }
    const now = this.nowImpl();
    const expiresInSec = Number(payload.expires_in);
    const refreshExpiresInSec = Number(payload.refresh_expires_in);
    const accessExpiresAt = Number(payload.expire_time) > now
      ? Number(payload.expire_time)
      : now + (Number.isFinite(expiresInSec) && expiresInSec > 0 ? expiresInSec * 1000 : 24 * 3600 * 1000);
    const refreshExpiresAt = Number(payload.refresh_token_valid_time) > now
      ? Number(payload.refresh_token_valid_time)
      : (Number.isFinite(refreshExpiresInSec) && refreshExpiresInSec > 0 ? now + refreshExpiresInSec * 1000 : 0);

    return {
      accessToken: accessToken.trim(),
      refreshToken: typeof payload.refresh_token === "string" && payload.refresh_token.trim()
        ? payload.refresh_token.trim()
        : (this.tokenState?.refreshToken || null),
      accessExpiresAt,
      refreshExpiresAt,
      accountId: payload.account_id ? String(payload.account_id) : null,
      sellerId: payload.seller_id || payload.user_id ? String(payload.seller_id || payload.user_id) : null,
      userNick: payload.user_nick ? String(payload.user_nick).slice(0, 120) : null,
    };
  }

  async exchangeCodeForToken(code, { adminId = null } = {}) {
    this.#assertConfigured();
    if (typeof code !== "string" || !code.trim() || code.length > 512) {
      throw Object.assign(new Error("Invalid authorization code"), { status: 400 });
    }
    const params = {
      app_key: this.appKey,
      code: code.trim(),
      sign_method: "sha256",
      timestamp: String(this.nowImpl()),
    };
    params.sign = signAliExpressParams(params, this.appSecret, TOKEN_CREATE_PATH);
    const data = await this.#executeScheduled(
      TOKEN_CREATE_PATH,
      () => this.#sendRequest(`${this.apiBaseUrl}/rest${TOKEN_CREATE_PATH}`, params, TOKEN_CREATE_PATH),
    );
    const parsed = this.#parseTokenPayload(data);
    return this.#persistTokens(parsed, adminId);
  }

  async refreshAccessToken() {
    this.#assertConfigured();
    const current = await this.#loadPersistedTokens();
    if (!current?.refreshToken) {
      const error = new Error("AliExpress OAuth authorization is required");
      error.authFailure = true;
      error.status = 401;
      throw error;
    }
    const params = {
      app_key: this.appKey,
      refresh_token: current.refreshToken,
      sign_method: "sha256",
      timestamp: String(this.nowImpl()),
    };
    params.sign = signAliExpressParams(params, this.appSecret, TOKEN_REFRESH_PATH);
    const data = await this.#executeScheduled(
      TOKEN_REFRESH_PATH,
      () => this.#sendRequest(`${this.apiBaseUrl}/rest${TOKEN_REFRESH_PATH}`, params, TOKEN_REFRESH_PATH),
    );
    const parsed = this.#parseTokenPayload(data);
    return this.#persistTokens(parsed, null);
  }

  async getAccessToken() {
    this.#assertConfigured();
    const current = await this.#loadPersistedTokens();
    const now = this.nowImpl();
    if (current?.accessToken && now < current.accessExpiresAt - EXPIRY_SKEW_MS) {
      return current.accessToken;
    }
    if (!current?.refreshToken) {
      const error = new Error("AliExpress account is not connected via OAuth");
      error.authFailure = true;
      error.status = 401;
      throw error;
    }
    if (!this.tokenRefreshPromise) {
      this.tokenRefreshPromise = this.refreshAccessToken()
        .then((updated) => updated.accessToken)
        .finally(() => { this.tokenRefreshPromise = null; });
    }
    return this.tokenRefreshPromise;
  }

  async callMethod(method, businessParams = {}, { requireAuth = true } = {}) {
    this.#assertConfigured();
    if (typeof method !== "string" || !/^[a-z0-9.]{5,120}$/i.test(method)) {
      throw new Error("Invalid AliExpress API method name");
    }

    const invoke = async (accessToken) => {
      const serialized = {};
      for (const [key, value] of Object.entries(businessParams)) {
        if (value === undefined || value === null || value === "") continue;
        serialized[key] = typeof value === "object" ? JSON.stringify(value) : String(value);
      }
      const params = {
        ...serialized,
        app_key: this.appKey,
        method,
        sign_method: "sha256",
        timestamp: String(this.nowImpl()),
        ...(accessToken ? { access_token: accessToken } : {}),
      };
      params.sign = signAliExpressParams(params, this.appSecret, "");
      return this.#executeScheduled(
        method,
        () => this.#sendRequest(`${this.apiBaseUrl}/sync`, params, method),
      );
    };

    const token = requireAuth ? await this.getAccessToken() : null;
    try {
      return await invoke(token);
    } catch (error) {
      if (!requireAuth || !error.authFailure || !this.tokenState?.refreshToken) throw error;
      this.tokenState.accessExpiresAt = 0;
      const refreshedToken = await this.getAccessToken();
      return invoke(refreshedToken);
    }
  }

  // ==========================================
  // DROP SHIPPING PRODUCT & FREIGHT METHODS
  // ==========================================

  async searchProducts({
    keyword,
    categoryId,
    shipToCountry = "US",
    targetCurrency = "USD",
    targetLanguage = "EN",
    pageNo = 1,
    pageSize = 20,
    sort = "SALE_PRICE_ASC",
  } = {}) {
    return this.callMethod("aliexpress.ds.text.search", {
      keyWord: keyword,
      categoryId,
      countryCode: shipToCountry,
      local: `${targetLanguage.toLowerCase()}_${shipToCountry.toUpperCase()}`,
      currency: targetCurrency,
      pageIndex: pageNo,
      pageSize: Math.min(50, Math.max(1, Number(pageSize) || 20)),
      sortBy: sort,
    });
  }

  async getRecommendedFeed({
    feedName = "DS bestseller",
    categoryId,
    shipToCountry = "US",
    targetCurrency = "USD",
    targetLanguage = "EN",
    pageNo = 1,
    pageSize = 20,
  } = {}) {
    return this.callMethod("aliexpress.ds.recommend.feed.get", {
      feed_name: feedName,
      category_id: categoryId,
      country: shipToCountry,
      target_currency: targetCurrency,
      target_language: targetLanguage,
      page_no: pageNo,
      page_size: Math.min(50, Math.max(1, Number(pageSize) || 20)),
    });
  }

  async getProduct({
    productId,
    shipToCountry = "US",
    targetCurrency = "USD",
    targetLanguage = "EN",
  }) {
    if (!productId || !/^[A-Za-z0-9_-]{1,64}$/.test(String(productId))) {
      throw Object.assign(new Error("Invalid AliExpress product ID"), { status: 400 });
    }
    return this.callMethod("aliexpress.ds.product.get", {
      product_id: String(productId),
      ship_to_country: shipToCountry,
      target_currency: targetCurrency,
      target_language: targetLanguage,
    });
  }

  async queryFreight({
    productId,
    skuId,
    quantity = 1,
    shipToCountry = "US",
    currency = "USD",
    language = "en_US",
    locale = "en_US",
  }) {
    const normalizedLang = String(language || "en_US").includes("_")
      ? String(language)
      : `${String(language || "en").toLowerCase()}_${String(shipToCountry || "US").toUpperCase()}`;
    const normalizedLocale = String(locale || normalizedLang);
    const numericProductId = /^\d{1,15}$/.test(String(productId)) ? Number(productId) : String(productId);
    return this.callMethod("aliexpress.ds.freight.query", {
      queryDeliveryReq: {
        productId: numericProductId,
        selectedSkuId: skuId ? String(skuId) : undefined,
        quantity: Math.max(1, Math.floor(Number(quantity) || 1)),
        shipToCountry: String(shipToCountry || "US").toUpperCase(),
        currency: String(currency || "USD").toUpperCase(),
        locale: normalizedLocale,
        language: normalizedLang,
      },
    });
  }

  // ==========================================
  // ORDER & FULFILMENT PREPARATION (SAFE GUARDED)
  // ==========================================

  buildPlaceOrderPayload({ outOrderId, logisticsAddress, items }) {
    if (typeof outOrderId !== "string" || !/^[A-Za-z0-9_-]{4,80}$/.test(outOrderId)) {
      throw Object.assign(new Error("Valid idempotent outOrderId is required"), { status: 400 });
    }
    if (!logisticsAddress || typeof logisticsAddress !== "object") {
      throw Object.assign(new Error("Valid logisticsAddress is required"), { status: 400 });
    }
    for (const field of ["contact_person", "address", "city", "province", "zip", "country", "mobile_no"]) {
      if (typeof logisticsAddress[field] !== "string" || !logisticsAddress[field].trim()) {
        throw Object.assign(new Error(`Missing required shipping field: ${field}`), { status: 400 });
      }
    }
    if (!Array.isArray(items) || !items.length) {
      throw Object.assign(new Error("At least one order line item is required"), { status: 400 });
    }
    const productList = items.map((item) => {
      if (!item?.product_id || !Number.isSafeInteger(item.product_count) || item.product_count < 1) {
        throw Object.assign(new Error("Invalid supplier line item"), { status: 400 });
      }
      return {
        product_id: Number(item.product_id) || String(item.product_id),
        product_count: item.product_count,
        ...(item.sku_attr ? { sku_attr: String(item.sku_attr) } : {}),
        ...(item.logistics_service_name ? { logistics_service_name: String(item.logistics_service_name) } : {}),
      };
    });

    return {
      param_place_order_request4_open_api_dto: {
        out_order_id: outOrderId,
        logistics_address: {
          contact_person: logisticsAddress.contact_person.trim(),
          address: logisticsAddress.address.trim(),
          address2: String(logisticsAddress.address2 || "").trim() || undefined,
          city: logisticsAddress.city.trim(),
          province: logisticsAddress.province.trim(),
          zip: logisticsAddress.zip.trim(),
          country: logisticsAddress.country.trim().toUpperCase(),
          mobile_no: logisticsAddress.mobile_no.trim(),
          phone_country: String(logisticsAddress.phone_country || "+1").trim(),
        },
        product_list: productList,
      },
    };
  }

  async createDropshipOrder(orderInput) {
    const payload = this.buildPlaceOrderPayload(orderInput);
    const outOrderId = payload.param_place_order_request4_open_api_dto.out_order_id;
    if (!this.orderingEnabled) {
      const error = new Error("Live AliExpress order submission is disabled (ALIEXPRESS_ORDERING_ENABLED=false)");
      error.status = 403;
      error.code = "ORDERING_DISABLED";
      throw error;
    }
    if (this.seenOutOrderIds.has(outOrderId)) {
      const error = new Error("Duplicate supplier order submission blocked by idempotency guard");
      error.status = 409;
      error.code = "DUPLICATE_SUPPLIER_ORDER";
      throw error;
    }
    this.seenOutOrderIds.add(outOrderId);
    try {
      return await this.callMethod("aliexpress.trade.buy.placeorder", payload);
    } catch (error) {
      if (error.networkFailure || error.timeoutFailure) {
        // Keep idempotency lock on ambiguous network timeouts so caller checks order status first.
        throw error;
      }
      this.seenOutOrderIds.delete(outOrderId);
      throw error;
    }
  }

  async getOrderDetails({ orderId }) {
    if (!orderId || !/^\d{6,30}$/.test(String(orderId))) {
      throw Object.assign(new Error("Invalid AliExpress order ID"), { status: 400 });
    }
    return this.callMethod("aliexpress.ds.trade.order.get", {
      single_order_query: { order_id: Number(orderId) },
    });
  }

  async getOrderTracking({ orderId, logisticsNo, serviceName, toArea = "US" }) {
    if (!orderId || !logisticsNo || !serviceName) {
      throw Object.assign(new Error("orderId, logisticsNo, and serviceName are required for tracking"), { status: 400 });
    }
    return this.callMethod("aliexpress.logistics.ds.trackinginfo.query", {
      logistics_no: String(logisticsNo),
      origin: "ESCROW",
      out_ref: String(orderId),
      service_name: String(serviceName),
      to_area: String(toArea).toUpperCase(),
    });
  }
}
