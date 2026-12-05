const API_KEY_PATH = "/authentication/getAccessToken";
const REFRESH_PATH = "/authentication/refreshAccessToken";
const EXPIRY_SKEW_MS = 5 * 60 * 1000;
const DEFAULT_MAX_RATE_LIMIT_RETRIES = 0;
const DEFAULT_COOLDOWN_BASE_MS = 60_000;
const DEFAULT_COOLDOWN_MAX_MS = 5 * 60_000;
const DEFAULT_CIRCUIT_BREAKER_THRESHOLD = 2;
const CONNECTIVITY_CACHE_MS = 60 * 1000;

function parseRetryAfter(value, now) {
  if (typeof value !== "string" || !value.trim()) return null;
  const trimmed = value.trim();
  const seconds = Number(trimmed);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.ceil(seconds * 1000);
  const date = Date.parse(trimmed);
  return Number.isFinite(date) ? Math.max(0, date - now) : null;
}

const sleep = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

export class CjClient {
  constructor({
    apiKey,
    baseUrl,
    minIntervalMs = 2000,
    maxRateLimitRetries = DEFAULT_MAX_RATE_LIMIT_RETRIES,
    circuitBreakerThreshold = DEFAULT_CIRCUIT_BREAKER_THRESHOLD,
    cooldownBaseMs = DEFAULT_COOLDOWN_BASE_MS,
    cooldownMaxMs = DEFAULT_COOLDOWN_MAX_MS,
    fetchImpl = fetch,
    nowImpl = Date.now,
    sleepImpl = sleep,
    randomImpl = Math.random,
  }) {
    this.apiKey = apiKey;
    this.baseUrl = baseUrl;
    this.fetchImpl = fetchImpl;
    this.minIntervalMs = Math.max(1000, Number(minIntervalMs) || 2000);
    this.maxRateLimitRetries = Math.min(3, Math.max(0, Number(maxRateLimitRetries) || 0));
    this.circuitBreakerThreshold = Math.min(10, Math.max(1, Number(circuitBreakerThreshold) || DEFAULT_CIRCUIT_BREAKER_THRESHOLD));
    this.cooldownBaseMs = Math.max(1000, Number(cooldownBaseMs) || DEFAULT_COOLDOWN_BASE_MS);
    this.cooldownMaxMs = Math.max(this.cooldownBaseMs, Number(cooldownMaxMs) || DEFAULT_COOLDOWN_MAX_MS);
    this.nowImpl = nowImpl;
    this.sleepImpl = sleepImpl;
    this.randomImpl = randomImpl;

    this.token = null;
    this.refreshToken = null;
    this.expiresAt = 0;
    this.tokenPromise = null;
    this.lastRequestAt = null;
    this.cooldownUntil = 0;
    this.requestQueue = Promise.resolve();
    this.connectivityCache = null;
    this.connectivityPromise = null;

    // Circuit breaker & telemetry state
    this.circuitState = "closed"; // "closed" | "open" | "half_open"
    this.circuitOpenedAt = null;
    this.circuitOpenReason = null;
    this.consecutiveRateLimits = 0;
    this.lastTrace = null;
    this.metrics = {
      requestsSent: 0,
      rateLimitedResponses: 0,
      circuitBlockedRequests: 0,
      retriedRequests: 0,
      recoveredRequests: 0,
    };
  }

  #expiryTime(value) {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : this.nowImpl() + 180 * 24 * 60 * 60 * 1000;
  }

  #computeBackoffMs(attemptIndex, retryAfterMs = 0) {
    const exponential = Math.min(this.cooldownMaxMs, this.cooldownBaseMs * (2 ** attemptIndex));
    const jitter = Math.floor(this.randomImpl() * Math.min(1000, Math.floor(exponential * 0.1)));
    return Math.min(this.cooldownMaxMs, Math.max(exponential + jitter, retryAfterMs || 0));
  }

  getCircuitStatus() {
    const now = this.nowImpl();
    const retryAfterMs = this.cooldownUntil > now ? this.cooldownUntil - now : 0;
    const effectiveState = this.circuitState === "open" && retryAfterMs === 0
      ? "half_open"
      : this.circuitState;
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

  getLastTrace() {
    return this.lastTrace ? { ...this.lastTrace } : null;
  }

  resetCircuitBreaker() {
    this.circuitState = "closed";
    this.circuitOpenedAt = null;
    this.circuitOpenReason = null;
    this.consecutiveRateLimits = 0;
    this.cooldownUntil = 0;
  }

  #enqueue(operation) {
    const pending = this.requestQueue.then(operation);
    this.requestQueue = pending.then(() => undefined, () => undefined);
    return pending;
  }

  async #requestOnce(path, { method = "GET", body, accessToken } = {}) {
    this.metrics.requestsSent++;
    let response;
    try {
      response = await this.fetchImpl(`${this.baseUrl}${path}`, {
        method,
        headers: { "Content-Type": "application/json", ...(accessToken ? { "CJ-Access-Token": accessToken } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(25000),
      });
    } catch (cause) {
      const timeoutFailure = cause?.name === "TimeoutError" || cause?.name === "AbortError";
      const error = new Error(timeoutFailure ? "CJ request timed out" : "CJ network request failed");
      error.timeoutFailure = timeoutFailure;
      error.networkFailure = !timeoutFailure;
      throw error;
    }
    let data;
    try { data = await response.json(); } catch {
      const error = new Error("CJ returned a non-JSON response");
      error.httpStatus = response.status;
      error.cjEndpoint = path.split("?")[0];
      const requestId = response.headers?.get("X-Request-Id") || response.headers?.get("X-Request-ID") || response.headers?.get("request-id");
      error.cjRequestId = typeof requestId === "string" && /^[A-Za-z0-9._:-]{1,120}$/.test(requestId) ? requestId : null;
      error.protocolFailure = true;
      error.rateLimited = response.status === 429;
      error.retryAfterMs = parseRetryAfter(response.headers?.get("Retry-After"), this.nowImpl());
      throw error;
    }
    if (!response.ok || data?.result === false) {
      const parsedCode = Number(data?.code);
      const err = new Error("CJ provider request failed");
      err.cjCode = Number.isInteger(parsedCode) ? parsedCode : null;
      err.httpStatus = response.status;
      err.cjEndpoint = path.split("?")[0];
      const headerRequestId = response.headers?.get("X-Request-Id")
        || response.headers?.get("X-Request-ID")
        || response.headers?.get("request-id")
        || response.headers?.get("traceparent");
      const bodyRequestId = data?.requestId || data?.requestID || data?.traceId || data?.logId;
      const requestId = headerRequestId || bodyRequestId;
      err.cjRequestId = typeof requestId === "string" && /^[A-Za-z0-9._:-]{1,120}$/.test(requestId)
        ? requestId
        : null;
      err.rateLimited = response.status === 429 || err.cjCode === 1600200;
      if (err.rateLimited) {
        err.retryAfterMs = parseRetryAfter(response.headers?.get("Retry-After"), this.nowImpl());
        const rawMsg = typeof data?.message === "string" ? data.message : "";
        err.rateLimitReason = /\bip\b/i.test(rawMsg) ? "ip_limit"
          : /\b(day|daily|quota)\b/i.test(rawMsg) ? "daily_quota_limit"
          : /\b(token|auth)\b/i.test(rawMsg) ? "auth_frequency_limit"
          : /\b(qps|second|frequency|too many|too much)\b/i.test(rawMsg) ? "qps_frequency_limit"
          : "unspecified_rate_limit";
      }
      throw err;
    }
    return data;
  }

  async #request(path, options = {}) {
    // Serialize complete attempts, including retry waits, so parallel callers
    // cannot observe the same last-request timestamp and burst past the limit.
    return this.#enqueue(async () => {
      let retryIndex = 0;
      while (true) {
        const now = this.nowImpl();

        // Circuit breaker check: fail fast while open and within cooldown.
        if (this.circuitState === "open") {
          if (now < this.cooldownUntil) {
            this.metrics.circuitBlockedRequests++;
            const err = new Error("CJ circuit breaker is open during rate-limit cooldown");
            err.rateLimited = true;
            err.circuitOpen = true;
            err.cjCode = 1600200;
            err.cjEndpoint = path.split("?")[0];
            err.retryAfterMs = this.cooldownUntil - now;
            err.circuitReason = this.circuitOpenReason;
            throw err;
          }
          // Cooldown elapsed: transition to half-open for a single controlled recovery attempt.
          this.circuitState = "half_open";
        }

        const spacingWait = this.lastRequestAt === null ? 0 : Math.max(0, this.minIntervalMs - (now - this.lastRequestAt));
        const cooldownWait = Math.max(0, this.cooldownUntil - now);
        const wait = Math.max(spacingWait, cooldownWait);
        if (wait > 0) await this.sleepImpl(wait);
        const startedAt = this.nowImpl();
        this.lastRequestAt = startedAt;
        const endpointOnly = path.split("?")[0];

        try {
          let response;
          try {
            response = await this.#requestOnce(path, options);
          } finally {
            // Stamp completion time so in-flight network latency (e.g. 1.8s on getAccessToken)
            // never collapses the post-response gap before the next CJ request (e.g. /product/listV2).
            this.lastRequestAt = this.nowImpl();
          }
          if (this.circuitState === "half_open" || this.consecutiveRateLimits > 0) {
            this.metrics.recoveredRequests++;
            this.resetCircuitBreaker();
          }
          this.lastTrace = {
            timestamp: new Date(startedAt).toISOString(),
            endpoint: endpointOnly,
            httpStatus: 200,
            cjCode: 200,
            cjRequestId: null,
            rateLimitReason: null,
            retryCount: retryIndex,
            circuitState: this.circuitState,
            cooldownMs: 0,
          };
          return response;
        } catch (error) {
          this.lastTrace = {
            timestamp: new Date(startedAt).toISOString(),
            endpoint: error.cjEndpoint || endpointOnly,
            httpStatus: error.httpStatus || null,
            cjCode: error.cjCode ?? null,
            cjRequestId: error.cjRequestId || null,
            rateLimitReason: error.rateLimitReason || null,
            retryCount: retryIndex,
            circuitState: this.circuitState,
            cooldownMs: Math.max(0, this.cooldownUntil - this.nowImpl()),
          };
          if (!error.rateLimited) throw error;

          this.metrics.rateLimitedResponses++;
          this.consecutiveRateLimits++;
          const backoffAttempt = Math.max(retryIndex, this.consecutiveRateLimits - 1);
          const delay = this.#computeBackoffMs(backoffAttempt, error.retryAfterMs || 0);
          this.cooldownUntil = Math.max(this.cooldownUntil, this.nowImpl() + delay);

          const wasHalfOpen = this.circuitState === "half_open";
          if (wasHalfOpen || this.consecutiveRateLimits >= this.circuitBreakerThreshold) {
            this.circuitState = "open";
            this.circuitOpenedAt = this.nowImpl();
            this.circuitOpenReason = error.cjCode === 1600200
              ? `CJ code 1600200 on ${error.cjEndpoint || path.split("?")[0]}`
              : `HTTP ${error.httpStatus || 429} rate limit on ${error.cjEndpoint || path.split("?")[0]}`;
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

  async checkConnectivity() {
    const now = this.nowImpl();
    if (this.connectivityCache && now < this.connectivityCache.expiresAt) {
      if (this.connectivityCache.error) throw this.connectivityCache.error;
      return { data: true };
    }
    if (this.connectivityPromise) return this.connectivityPromise;

    this.connectivityPromise = this.call("/product/getCategory").then(
      () => {
        this.connectivityCache = { expiresAt: this.nowImpl() + CONNECTIVITY_CACHE_MS, error: null };
        return { data: true };
      },
      (error) => {
        this.connectivityCache = { expiresAt: this.nowImpl() + CONNECTIVITY_CACHE_MS, error };
        throw error;
      },
    ).finally(() => { this.connectivityPromise = null; });
    return this.connectivityPromise;
  }

  async #authenticate() {
    let response;
    try { response = await this.#request(API_KEY_PATH, { method: "POST", body: { apiKey: this.apiKey } }); }
    catch (error) { error.cjPhase = "authentication"; throw error; }
    const data = response.data || {};
    if (!data.accessToken || !data.refreshToken) {
      const error = new Error("CJ authentication response was incomplete");
      error.cjPhase = "authentication";
      error.protocolFailure = true;
      throw error;
    }
    this.token = data.accessToken;
    this.refreshToken = data.refreshToken;
    this.expiresAt = this.#expiryTime(data.accessTokenExpiryDate);
    return this.token;
  }

  async #refresh() {
    if (!this.refreshToken) return this.#authenticate();
    try {
      const response = await this.#request(REFRESH_PATH, { method: "POST", body: { refreshToken: this.refreshToken } });
      const data = response.data || {};
      if (!data.accessToken) throw new Error("CJ refresh response was incomplete");
      this.token = data.accessToken;
      this.refreshToken = data.refreshToken || this.refreshToken;
      this.expiresAt = this.#expiryTime(data.accessTokenExpiryDate);
      return this.token;
    } catch (error) {
      error.cjPhase = "authentication";
      if (error.cjCode === 1600003) return this.#authenticate();
      throw error;
    }
  }

  async getToken() {
    if (this.token && this.nowImpl() < this.expiresAt - EXPIRY_SKEW_MS) return this.token;
    if (!this.tokenPromise) {
      this.tokenPromise = (this.token ? this.#refresh() : this.#authenticate()).finally(() => { this.tokenPromise = null; });
    }
    return this.tokenPromise;
  }

  async call(path, { method = "GET", query, body } = {}) {
    if (!path.startsWith("/") || path.includes("..")) throw new Error("Invalid CJ API path");
    let qs = "";
    if (query) {
      const params = new URLSearchParams();
      for (const [key, value] of Object.entries(query)) {
        if (value === undefined || value === null) continue;
        if (Array.isArray(value)) {
          for (const item of value) {
            if (item !== undefined && item !== null) params.append(key, String(item));
          }
        } else {
          params.append(key, String(value));
        }
      }
      const encoded = params.toString();
      if (encoded) qs = `?${encoded}`;
    }
    let token;
    try { token = await this.getToken(); }
    catch (error) { error.cjPhase ||= "authentication"; throw error; }
    try { return await this.#request(`${path}${qs}`, { method, body, accessToken: token }); }
    catch (error) {
      if (![1600001, 1600002].includes(error.cjCode)) throw error;
      this.expiresAt = 0;
      token = await this.getToken();
      return this.#request(`${path}${qs}`, { method, body, accessToken: token });
    }
  }
}
