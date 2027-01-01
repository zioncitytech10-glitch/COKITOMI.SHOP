const PLACEHOLDER = /^(replace_with|your-project-ref|https:\/\/your-|<|\$\{)/i;

function cleanOptionalSecret(value) {
  return typeof value === "string" && value.trim() && !PLACEHOLDER.test(value.trim())
    ? value.trim()
    : "";
}

export function loadConfig(env = process.env) {
  const required = ["SUPABASE_URL", "SUPABASE_PUBLISHABLE_KEY", "SUPABASE_SERVICE_ROLE_KEY", "ADMIN_USER_IDS", "ALIEXPRESS_APP_KEY", "ALIEXPRESS_APP_SECRET"];
  const missing = required.filter((key) => !env[key] || PLACEHOLDER.test(env[key]));
  if (missing.length) throw new Error(`Missing required server environment variables: ${missing.join(", ")}`);

  let supabaseUrl;
  try { supabaseUrl = new URL(env.SUPABASE_URL); } catch { throw new Error("SUPABASE_URL must be a valid HTTPS URL"); }
  if (supabaseUrl.protocol !== "https:") throw new Error("SUPABASE_URL must use HTTPS");

  let aliexpressApiBaseUrl;
  try { aliexpressApiBaseUrl = new URL(env.ALIEXPRESS_API_BASE_URL || "https://api-sg.aliexpress.com"); }
  catch { throw new Error("ALIEXPRESS_API_BASE_URL must be a valid HTTPS URL"); }
  if (aliexpressApiBaseUrl.protocol !== "https:") throw new Error("ALIEXPRESS_API_BASE_URL must use HTTPS");

  let aliexpressOauthAuthorizeUrl;
  try { aliexpressOauthAuthorizeUrl = new URL(env.ALIEXPRESS_OAUTH_AUTHORIZE_URL || "https://api-sg.aliexpress.com/oauth/authorize"); }
  catch { throw new Error("ALIEXPRESS_OAUTH_AUTHORIZE_URL must be a valid HTTPS URL"); }
  if (aliexpressOauthAuthorizeUrl.protocol !== "https:") throw new Error("ALIEXPRESS_OAUTH_AUTHORIZE_URL must use HTTPS");

  const rawRedirect = cleanOptionalSecret(env.ALIEXPRESS_REDIRECT_URI);
  let aliexpressRedirectUri = "";
  if (rawRedirect) {
    let parsedRedirect;
    try { parsedRedirect = new URL(rawRedirect); }
    catch { throw new Error("ALIEXPRESS_REDIRECT_URI must be a valid URL"); }
    const isLocalhost = parsedRedirect.protocol === "http:" && ["localhost", "127.0.0.1"].includes(parsedRedirect.hostname);
    if (parsedRedirect.protocol !== "https:" && !isLocalhost) {
      throw new Error("ALIEXPRESS_REDIRECT_URI must use HTTPS (or http://localhost for local development)");
    }
    aliexpressRedirectUri = parsedRedirect.toString();
  }

  const adminUserIds = env.ADMIN_USER_IDS.split(",").map((id) => id.trim()).filter(Boolean);
  if (!adminUserIds.length) throw new Error("ADMIN_USER_IDS must contain at least one user UUID");
  const rawOrigins = (env.COKITOMI_ALLOWED_ORIGINS || "").split(",").map((x) => x.trim()).filter(Boolean);
  const allowedOrigins = rawOrigins.map((origin) => {
    let parsed;
    try { parsed = new URL(origin); } catch { throw new Error("COKITOMI_ALLOWED_ORIGINS must contain exact http(s) origins, never *"); }
    if (origin === "*" || !["http:", "https:"].includes(parsed.protocol) || parsed.username || parsed.password || parsed.pathname !== "/" || parsed.search || parsed.hash) {
      throw new Error("COKITOMI_ALLOWED_ORIGINS must contain exact http(s) origins without paths, never *");
    }
    return parsed.origin;
  });
  if (adminUserIds.some((id) => !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))) {
    throw new Error("ADMIN_USER_IDS must contain comma-separated Supabase Auth user UUIDs");
  }
  const diagnosticBearerToken = cleanOptionalSecret(env.DIAGNOSTIC_BEARER_TOKEN);
  if (diagnosticBearerToken && diagnosticBearerToken.length < 32) throw new Error("DIAGNOSTIC_BEARER_TOKEN must be at least 32 characters");

  if (allowedOrigins.includes("https://zioncitytech10-glitch.github.io")) {
    for (const customOrigin of ["https://cokitomi.com", "https://www.cokitomi.com", "https://cokitomi.shop", "https://www.cokitomi.shop"]) {
      if (!allowedOrigins.includes(customOrigin)) allowedOrigins.push(customOrigin);
    }
  }
  const storefrontBaseUrl = cleanOptionalSecret(env.STOREFRONT_BASE_URL)
    || "https://cokitomi.com";

  return Object.freeze({
    aliexpressAppKey: cleanOptionalSecret(env.ALIEXPRESS_APP_KEY),
    aliexpressAppSecret: cleanOptionalSecret(env.ALIEXPRESS_APP_SECRET),
    aliexpressRedirectUri,
    aliexpressApiBaseUrl: aliexpressApiBaseUrl.toString().replace(/\/$/, ""),
    aliexpressOauthAuthorizeUrl: aliexpressOauthAuthorizeUrl.toString(),
    aliexpressRequestIntervalMs: Math.max(500, Number(env.ALIEXPRESS_REQUEST_INTERVAL_MS || 1200)),
    aliexpressOrderingEnabled: String(env.ALIEXPRESS_ORDERING_ENABLED || "false").toLowerCase() === "true",
    stripeSecretKey: cleanOptionalSecret(env.STRIPE_SECRET_KEY),
    stripeWebhookSecret: cleanOptionalSecret(env.STRIPE_WEBHOOK_SECRET),
    storefrontBaseUrl,
    metaAppId: cleanOptionalSecret(env.META_APP_ID),
    metaAppSecret: cleanOptionalSecret(env.META_APP_SECRET),
    metaRedirectUri: cleanOptionalSecret(env.META_REDIRECT_URI) || `${storefrontBaseUrl.replace(/\/$/, "")}/marketing-callback.html?provider=meta`,
    metaGraphVersion: cleanOptionalSecret(env.META_GRAPH_VERSION) || "v21.0",
    metaPixelId: cleanOptionalSecret(env.META_PIXEL_ID),
    metaCapiConfigured: Boolean(cleanOptionalSecret(env.META_PIXEL_ID) && cleanOptionalSecret(env.META_CAPI_ACCESS_TOKEN)),
    metaAdsWriteEnabled: String(env.META_ADS_WRITE_ENABLED || "false").toLowerCase() === "true",
    tiktokAppId: cleanOptionalSecret(env.TIKTOK_APP_ID),
    tiktokAppSecret: cleanOptionalSecret(env.TIKTOK_APP_SECRET),
    tiktokRedirectUri: cleanOptionalSecret(env.TIKTOK_REDIRECT_URI) || `${storefrontBaseUrl.replace(/\/$/, "")}/marketing-callback.html?provider=tiktok`,
    tiktokPixelId: cleanOptionalSecret(env.TIKTOK_PIXEL_ID),
    tiktokEventsApiConfigured: Boolean(cleanOptionalSecret(env.TIKTOK_PIXEL_ID) && cleanOptionalSecret(env.TIKTOK_EVENTS_ACCESS_TOKEN)),
    tiktokAdsWriteEnabled: String(env.TIKTOK_ADS_WRITE_ENABLED || "false").toLowerCase() === "true",
    analyticsProvider: cleanOptionalSecret(env.ANALYTICS_PROVIDER),
    analyticsConfigured: Boolean(cleanOptionalSecret(env.ANALYTICS_PROPERTY_ID) || cleanOptionalSecret(env.GA4_PROPERTY_ID)),
    resendApiKey: cleanOptionalSecret(env.RESEND_API_KEY),
    orderAlertEmail: cleanOptionalSecret(env.ORDER_ALERT_EMAIL),
    orderFromEmail: cleanOptionalSecret(env.ORDER_FROM_EMAIL) || "COKITOMI Orders <orders@cokitomi.shop>",
    orderAlertWebhookUrl: cleanOptionalSecret(env.ORDER_ALERT_WEBHOOK_URL),
    supabaseUrl: supabaseUrl.toString().replace(/\/$/, ""),
    supabasePublishableKey: env.SUPABASE_PUBLISHABLE_KEY,
    supabaseServiceRoleKey: env.SUPABASE_SERVICE_ROLE_KEY,
    adminUserIds: new Set(adminUserIds),
    diagnosticBearerToken,
    allowedOrigins: new Set(allowedOrigins),
    port: Number(env.PORT || 10000),
    aliexpressMaxResultsPerRun: Math.min(20, Math.max(5, Number(env.ALIEXPRESS_MAX_RESULTS_PER_RUN || 12))),
    maxPendingRecommendations: Math.min(25, Math.max(5, Number(env.DISCOVERY_MAX_PENDING || 12))),
    targetMargin: Math.min(0.75, Math.max(0, Number(env.DISCOVERY_TARGET_MARGIN || 0.5))),
    paymentFeeRate: Math.min(0.2, Math.max(0, Number(env.ESTIMATED_PAYMENT_FEE_RATE || 0.03))),
  });
}
