import test from "node:test";
import assert from "node:assert/strict";
import { CjClient } from "../src/cj-client.js";
import { ProductDiscovery } from "../src/discovery.js";

function fakeClock(start = 1_700_000_000_000) {
  let time = start;
  const sleeps = [];
  return {
    now: () => time,
    advance: (ms) => { time += ms; },
    sleeps,
    sleep: async (ms) => {
      sleeps.push(ms);
      time += ms;
    },
  };
}

function makeFakeCjFetch(handler) {
  return async (url, options) => {
    if (url.endsWith("getAccessToken")) {
      return Response.json({
        result: true,
        data: {
          accessToken: "test-access",
          refreshToken: "test-refresh",
          accessTokenExpiryDate: "2099-01-01T00:00:00Z",
        },
      });
    }
    return handler(url, options);
  };
}

test("CJ circuit breaker opens after threshold, fails fast during cooldown, and recovers on half-open success", async () => {
  const clock = fakeClock();
  let listCalls = 0;
  const fakeFetch = makeFakeCjFetch(async (url) => {
    listCalls++;
    if (listCalls <= 2) {
      return Response.json(
        { code: 1600200, result: false, message: "Too much request", requestId: `req-${listCalls}` },
        { status: 429 },
      );
    }
    return Response.json({ result: true, data: [{ pid: "teddy-1", productNameEn: "Classic Teddy Bear" }] });
  });

  const cj = new CjClient({
    apiKey: "test-key",
    baseUrl: "https://cj.example/api",
    minIntervalMs: 2000,
    circuitBreakerThreshold: 2,
    cooldownBaseMs: 10_000,
    cooldownMaxMs: 60_000,
    fetchImpl: fakeFetch,
    nowImpl: clock.now,
    sleepImpl: clock.sleep,
    randomImpl: () => 0,
  });

  // 1st rate limit: consecutiveRateLimits = 1 (cooldown 10s), circuit still closed
  await assert.rejects(cj.call("/product/listV2"), (err) => err.cjCode === 1600200);
  assert.equal(cj.getCircuitStatus().state, "closed");

  // 2nd rate limit (waits out 10s cooldown, hits 1600200 again): circuit opens with 20s backoff
  await assert.rejects(cj.call("/product/listV2"), (err) => err.cjCode === 1600200);
  assert.equal(cj.getCircuitStatus().state, "open");
  assert.match(cj.getCircuitStatus().openReason, /1600200/);

  // 3rd call during open cooldown: fails fast WITHOUT calling CJ API
  await assert.rejects(cj.call("/product/listV2"), (err) => err.circuitOpen === true && err.rateLimited === true);
  assert.equal(listCalls, 2);
  assert.equal(cj.getMetrics().circuitBlockedRequests, 1);

  // Advance past 20s cooldown -> half_open -> succeeds -> circuit closes
  clock.advance(25_000);
  assert.equal(cj.getCircuitStatus().state, "half_open");
  const recovered = await cj.call("/product/listV2");
  assert.equal(recovered.data.length, 1);
  assert.equal(cj.getCircuitStatus().state, "closed");
  assert.equal(cj.getMetrics().recoveredRequests, 1);
});

test("CJ exponential backoff with jitter retries bounded times when configured", async () => {
  const clock = fakeClock();
  let calls = 0;
  const fakeFetch = makeFakeCjFetch(async () => {
    calls++;
    if (calls <= 2) {
      return Response.json({ code: 1600200, result: false }, { status: 429, headers: { "Retry-After": "2" } });
    }
    return Response.json({ result: true, data: [] });
  });

  const cj = new CjClient({
    apiKey: "test-key",
    baseUrl: "https://cj.example/api",
    minIntervalMs: 1000,
    maxRateLimitRetries: 2,
    circuitBreakerThreshold: 5,
    cooldownBaseMs: 3000,
    cooldownMaxMs: 30_000,
    fetchImpl: fakeFetch,
    nowImpl: clock.now,
    sleepImpl: clock.sleep,
    randomImpl: () => 0.5,
  });

  const result = await cj.call("/product/listV2");
  assert.deepEqual(result.data, []);
  assert.equal(calls, 3);
  assert.equal(cj.getMetrics().retriedRequests, 2);
  assert.equal(cj.getMetrics().recoveredRequests, 1);
});

test("CJ discovery accurately counts search rate-limit 1600200 and skips remaining searches", async () => {
  const clock = fakeClock();
  const fakeFetch = makeFakeCjFetch(async () =>
    Response.json(
      { code: 1600200, result: false, requestId: "cj-req-1600200" },
      { status: 429 },
    ),
  );
  const cj = new CjClient({
    apiKey: "test-key",
    baseUrl: "https://cj.example/api",
    minIntervalMs: 2000,
    circuitBreakerThreshold: 1,
    cooldownBaseMs: 30_000,
    fetchImpl: fakeFetch,
    nowImpl: clock.now,
    sleepImpl: clock.sleep,
    randomImpl: () => 0,
  });
  const discovery = new ProductDiscovery({
    cj,
    config: { maxSearchResults: 20, maxUniqueCandidates: 10, maxProductDetailRequests: 10, discoveryCacheTtlMs: 60_000 },
    supabase: { async saveRecommendations() { throw new Error("should not save"); } },
  });

  const result = await discovery.research({ category: "teddy_bears", productFlags: [0] });
  const d = result.diagnostics;
  assert.equal(d.searchesAttempted, 1);
  assert.equal(d.searchesSucceeded, 0);
  assert.equal(d.searchesFailed, 1);
  assert.equal(d.searchesRateLimited, 1);
  assert.equal(d.searchesSkipped, 8);
  assert.equal(d.rateLimitedRequests, 1);
  assert.equal(d.rateLimitDeferrals, 9);
  assert.equal(d.apiFailures, 0);
  assert.equal(d.rateLimitStoppedSearch, true);
  assert.equal(d.circuitBreaker.state, "open");
  assert.equal(d.failures[0].classification, "rate_limited");
  assert.equal(d.failures[0].providerCode, 1600200);
  assert.equal(d.failures[0].requestId, "cj-req-1600200");
});

test("CJ discovery deduplicates concurrent identical jobs and caches repeated identical searches", async () => {
  const clock = fakeClock();
  let listCalls = 0;
  let savedCalls = 0;
  const fakeFetch = makeFakeCjFetch(async (url) => {
    if (url.includes("/product/listV2")) {
      listCalls++;
      return Response.json({
        result: true,
        data: [{ pid: "bear-1", productNameEn: "Soft Teddy Bear Plush Toy" }],
      });
    }
    if (url.includes("/product/productDetail/query")) {
      return Response.json({
        result: true,
        data: {
          pid: "bear-1",
          productNameEn: "Soft Teddy Bear Plush Toy",
          description: "Plush stuffed teddy bear",
          variants: [{ vid: "v1", variantSku: "SKU1", variantSellPrice: 12, variantInventory: 50 }],
        },
      });
    }
    if (url.includes("/product/stock/queryByVid")) {
      return Response.json({ result: true, data: [{ countryCode: "US", totalInventoryNum: 50 }] });
    }
    if (url.includes("/product/productComments")) {
      return Response.json({ result: true, data: { total: 0, list: [] } });
    }
    if (url.includes("/logistic/freightCalculateTip")) {
      return Response.json({ result: true, data: [{ totalPostageFee: 4, logisticAging: "5-7", logisticName: "USPS" }] });
    }
    return Response.json({ result: true, data: [] });
  });

  const cj = new CjClient({
    apiKey: "test-key",
    baseUrl: "https://cj.example/api",
    minIntervalMs: 1000,
    fetchImpl: fakeFetch,
    nowImpl: clock.now,
    sleepImpl: clock.sleep,
  });
  const discovery = new ProductDiscovery({
    cj,
    config: {
      maxSearchResults: 20,
      maxUniqueCandidates: 10,
      maxProductDetailRequests: 10,
      maxVariantsPerProduct: 4,
      discoveryCacheTtlMs: 300_000,
    },
    supabase: {
      async saveRecommendations(rows) {
        savedCalls++;
        return { total: rows.length, created: rows.length, refreshed: 0, refreshedByStatus: {} };
      },
    },
  });

  // 1. Concurrent identical jobs coalesce into one CJ run
  const [firstRun, secondRun] = await Promise.all([
    discovery.research({ category: "teddy_bears", keywords: ["teddy bear plush"], productFlags: [0] }),
    discovery.research({ category: "teddy_bears", keywords: ["teddy bear plush"], productFlags: [0] }),
  ]);
  assert.equal(listCalls, 2); // bare category + 1 keyword
  assert.equal(savedCalls, 1);
  assert.equal(firstRun.saved, 1);
  assert.equal(secondRun.diagnostics.deduplicatedInFlightJob, true);

  // 2. Subsequent identical search hits TTL cache without new /product/listV2 CJ calls
  const listCallsBefore = listCalls;
  const cachedRun = await discovery.research({ category: "teddy_bears", keywords: ["teddy bear plush"], productFlags: [0] });
  assert.equal(listCalls, listCallsBefore);
  assert.equal(cachedRun.diagnostics.searchesFromCache, 2);
  assert.equal(cachedRun.diagnostics.searchesLiveAttempted, 0);
  assert.equal(cachedRun.diagnostics.searchesLiveSucceeded, 0);
  assert.equal(cachedRun.diagnostics.searchesSucceeded, 2);
  assert.equal(cachedRun.saved, 1);
});

test("CJ discovery recovers after cooldown and saves recommendations on retry", async () => {
  const clock = fakeClock();
  let attempt = 0;
  const fakeFetch = makeFakeCjFetch(async (url) => {
    if (url.includes("/product/listV2")) {
      attempt++;
      if (attempt === 1) {
        return Response.json({ code: 1600200, result: false, requestId: "req-fail-1" }, { status: 429 });
      }
      return Response.json({
        result: true,
        data: [{ pid: "bear-rec-1", productNameEn: "Recovered Teddy Bear Plush" }],
      });
    }
    if (url.includes("/product/productDetail/query")) {
      return Response.json({
        result: true,
        data: {
          pid: "bear-rec-1",
          productNameEn: "Recovered Teddy Bear Plush",
          description: "Plush stuffed bear",
          variants: [{ vid: "v1", variantSku: "SKU-R1", variantSellPrice: 10, variantInventory: 25 }],
        },
      });
    }
    if (url.includes("/product/stock/queryByVid")) {
      return Response.json({ result: true, data: [{ countryCode: "US", totalInventoryNum: 25 }] });
    }
    if (url.includes("/logistic/freightCalculateTip")) {
      return Response.json({ result: true, data: [{ totalPostageFee: 3, logisticAging: "4-6", logisticName: "CJ" }] });
    }
    return Response.json({ result: true, data: [] });
  });

  const cj = new CjClient({
    apiKey: "test-key",
    baseUrl: "https://cj.example/api",
    minIntervalMs: 1000,
    circuitBreakerThreshold: 1,
    cooldownBaseMs: 15_000,
    fetchImpl: fakeFetch,
    nowImpl: clock.now,
    sleepImpl: clock.sleep,
    randomImpl: () => 0,
  });
  const discovery = new ProductDiscovery({
    cj,
    config: { maxSearchResults: 20, maxUniqueCandidates: 10, maxProductDetailRequests: 10, discoveryCacheTtlMs: 60_000 },
    supabase: {
      async saveRecommendations(rows) {
        return { total: rows.length, created: rows.length, refreshed: 0, refreshedByStatus: {} };
      },
    },
  });

  const blocked = await discovery.research({ category: "teddy_bears", keywords: ["teddy bear plush"], productFlags: [0] });
  assert.equal(blocked.diagnostics.circuitBreaker.state, "open");
  assert.equal(blocked.saved, 0);

  // Advance past cooldown -> half_open -> succeeds -> closes circuit and saves recommendation
  clock.advance(20_000);
  const recovered = await discovery.research({ category: "teddy_bears", keywords: ["teddy bear plush"], productFlags: [0] });
  assert.equal(recovered.saved, 1);
  assert.equal(recovered.diagnostics.circuitBreaker.state, "closed");
  assert.equal(recovered.diagnostics.recoveredRequests, 1);
});

test("CJ circuit breaker re-opens with escalated cooldown when half-open recovery probe fails with 1600200", async () => {
  const clock = fakeClock();
  let calls = 0;
  const fakeFetch = makeFakeCjFetch(async () => {
    calls++;
    return Response.json({ code: 1600200, result: false, requestId: `req-${calls}` }, { status: 429 });
  });

  const cj = new CjClient({
    apiKey: "test-key",
    baseUrl: "https://cj.example/api",
    minIntervalMs: 1000,
    maxRateLimitRetries: 2,
    circuitBreakerThreshold: 1,
    cooldownBaseMs: 10_000,
    cooldownMaxMs: 60_000,
    fetchImpl: fakeFetch,
    nowImpl: clock.now,
    sleepImpl: clock.sleep,
    randomImpl: () => 0,
  });

  // 1st call trips circuit immediately (threshold=1, cooldown=10s)
  await assert.rejects(cj.call("/product/listV2"), (err) => err.cjCode === 1600200);
  assert.equal(cj.getCircuitStatus().state, "open");
  assert.equal(calls, 1);

  // Advance past 10s -> half_open -> fails with 1600200 -> immediately re-opens (no retry loop) with 20s cooldown
  clock.advance(10_500);
  assert.equal(cj.getCircuitStatus().state, "half_open");
  await assert.rejects(cj.call("/product/listV2"), (err) => err.cjCode === 1600200);
  assert.equal(calls, 2);
  assert.equal(cj.getCircuitStatus().state, "open");
  assert.ok(cj.getCircuitStatus().retryAfterMs >= 20_000);
  assert.equal(cj.getMetrics().retriedRequests, 0);
});

test("CJ scheduler enforces full minIntervalMs AFTER slow getAccessToken completes and encodes multi-value features", async () => {
  const clock = fakeClock();
  const events = [];
  const fakeFetch = async (url) => {
    const start = clock.now();
    if (url.endsWith("getAccessToken")) {
      // Simulate 1,950ms round-trip latency to CJ's auth server
      clock.advance(1950);
      events.push({ url, start, end: clock.now() });
      return Response.json({
        result: true,
        data: { accessToken: "tok-1", refreshToken: "ref-1", accessTokenExpiryDate: "2099-01-01T00:00:00Z" },
      });
    }
    clock.advance(300);
    events.push({ url, start, end: clock.now() });
    return Response.json(
      { code: 1600200, result: false, message: "Too many requests, QPS limit is 1", requestId: "trace-qps-1" },
      { status: 429 },
    );
  };

  const cj = new CjClient({
    apiKey: "test-key",
    baseUrl: "https://cj.example/api",
    minIntervalMs: 2000,
    fetchImpl: fakeFetch,
    nowImpl: clock.now,
    sleepImpl: clock.sleep,
    randomImpl: () => 0,
  });

  await assert.rejects(
    cj.call("/product/listV2", { query: { page: 1, features: ["enable_category", "enable_description"] } }),
    (err) => err.rateLimitReason === "qps_frequency_limit",
  );
  assert.equal(events.length, 2);
  // listV2 must start >= 2000ms AFTER getAccessToken finished (1950 + 2000 = 3950ms), not 50ms after!
  assert.ok(events[1].start - events[0].end >= 2000);
  assert.match(events[1].url, /features=enable_category&features=enable_description/);
  assert.equal(cj.getLastTrace().rateLimitReason, "qps_frequency_limit");
  assert.equal(cj.getLastTrace().cjRequestId, "trace-qps-1");
});
