import { scoreCandidate } from "./scoring.js";
import {
  isTeddyBearCandidate,
  isRoseBouquetCandidate,
  isRomanticGiftCandidate,
} from "./discovery.js";

const CATEGORY_SEARCHES = {
  teddy_bears: [
    "teddy bear plush toy",
    "stuffed bear toy",
    "giant teddy bear plush",
    "cute soft bear plush",
    "rose teddy bear plush",
  ],
  rose_bouquets: [
    "preserved rose bouquet gift",
    "soap rose flower bouquet",
    "artificial rose bouquet box",
    "eternal rose gift box",
  ],
  romantic_gifts: [
    "teddy bear rose gift box",
    "romantic gift set bear rose",
    "couple bracelet gift set",
    "heart teddy bear gift",
  ],
};

const SEASONAL_CATEGORY_SEARCHES = {
  christmas_2026: {
    teddy_bears: [
      "christmas teddy bear plush toy",
      "santa teddy bear stuffed toy",
      "holiday plush bear gift",
      "teddy bear plush toy",
    ],
    rose_bouquets: [
      "christmas preserved rose bouquet",
      "red eternal rose gift box",
      "holiday soap rose flower bouquet",
    ],
    romantic_gifts: [
      "christmas teddy bear rose gift box",
      "holiday bear and rose gift set",
      "heart teddy bear gift",
    ],
  },
  new_year_2027: {
    teddy_bears: [
      "celebration teddy bear plush toy",
      "new year stuffed bear gift",
      "giant teddy bear plush",
      "teddy bear plush toy",
    ],
    rose_bouquets: [
      "preserved rose bouquet gift",
      "eternal rose gift box",
      "soap rose flower bouquet",
    ],
    romantic_gifts: [
      "teddy bear rose gift box",
      "romantic gift set bear rose",
      "heart teddy bear gift",
    ],
  },
  valentines_2027: {
    teddy_bears: [
      "valentine teddy bear plush toy",
      "heart teddy bear stuffed toy",
      "rose teddy bear plush",
      "giant teddy bear plush",
    ],
    rose_bouquets: [
      "valentine preserved rose bouquet",
      "eternal rose gift box",
      "soap rose flower bouquet",
    ],
    romantic_gifts: [
      "valentine teddy bear rose gift box",
      "romantic gift set bear rose",
      "couple bracelet gift set",
      "heart teddy bear gift",
    ],
  },
};

export const VALID_DISCOVERY_SEASONS = new Set([
  "year_round",
  "christmas_2026",
  "new_year_2027",
  "valentines_2027",
]);

const first = (...values) => values.find((x) => x !== undefined && x !== null && x !== "");

function parseMoney(value) {
  if (value === undefined || value === null || value === "") return null;
  const cleaned = String(value).replace(/[^0-9.-]/g, "");
  if (!cleaned) return null;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

function parseNonNegativeInt(value) {
  if (value === undefined || value === null || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : null;
}

function parseOrderVolume(value) {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value === "number") return Number.isFinite(value) && value >= 0 ? Math.floor(value) : null;
  const digits = String(value).replace(/,/g, "").match(/\d+/);
  if (!digits) return null;
  const parsed = Number(digits[0]);
  return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : null;
}

function extractOrderCount(item) {
  return parseOrderVolume(first(
    item?.orders,
    item?.sales,
    item?.lastest_volume,
    item?.volume,
    item?.trade_count,
  ));
}

function parseDeliveryDays(value) {
  if (value === undefined || value === null || value === "") return null;
  const matches = String(value).match(/\d+(?:\.\d+)?/g);
  return matches?.length ? Math.max(...matches.map(Number)) : null;
}

function normalizeHttpsUrl(raw) {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("//")) return `https:${trimmed}`;
  if (/^http:\/\//i.test(trimmed)) return trimmed.replace(/^http:\/\//i, "https://");
  return /^https:\/\//i.test(trimmed) ? trimmed : null;
}

function splitImageList(raw) {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw.map(normalizeHttpsUrl).filter(Boolean);
  if (typeof raw === "string") {
    return raw.split(/[;,|]+/).map(normalizeHttpsUrl).filter(Boolean);
  }
  return [];
}

function unwrapSearchProducts(response) {
  const root = response?.aliexpress_ds_text_search_response?.data
    || response?.aliexpress_ds_text_search_response?.result
    || response?.aliexpress_ds_recommend_feed_get_response?.result
    || response?.data
    || response?.result
    || response;
  const candidates = root?.products?.selection_search_product
    || root?.products?.traffic_product_d_t_o
    || root?.products?.product
    || root?.products
    || root?.aeop_ae_product_display_dto_list
    || root?.list
    || (Array.isArray(root) ? root : []);
  return Array.isArray(candidates) ? candidates : [];
}

function unwrapProductDetail(response) {
  return response?.aliexpress_ds_product_get_response?.result
    || response?.result
    || response?.data
    || {};
}

function unwrapSkuList(detail) {
  const container = detail?.ae_item_sku_info_dtos;
  const list = Array.isArray(container)
    ? container
    : Array.isArray(container?.ae_item_sku_info_d_t_o)
      ? container.ae_item_sku_info_d_t_o
      : Array.isArray(detail?.variants)
        ? detail.variants
        : [];
  return list;
}

function unwrapFreightOptions(response, detail) {
  const root = response?.aliexpress_ds_freight_query_response?.result
    || response?.result
    || response?.data;
  const container = root?.result_data
    || root?.freight_result
    || root;
  const rawOptions = container?.delivery_options?.delivery_option_d_t_o
    || container?.delivery_options
    || container?.aeop_freight_calculate_result_for_buyer_d_t_o_list
    || root?.delivery_options?.delivery_option_d_t_o
    || root?.delivery_options
    || (Array.isArray(container) ? container : []);
  const options = Array.isArray(rawOptions) ? rawOptions : [];
  const parsed = options
    .map((opt) => {
      const freeShipping = opt?.free_shipping === true
        || String(opt?.free_shipping).toLowerCase() === "true"
        || /free\s*shipping/i.test(String(opt?.shipping_fee_format || ""));
      const rawCent = opt?.shipping_fee_cent;
      const centVal = rawCent !== undefined && rawCent !== null && String(rawCent).trim() !== ""
        ? (String(rawCent).includes(".") ? Number(rawCent) : Number(rawCent) / 100)
        : null;
      const scalarShippingFee = (typeof opt?.shipping_fee === "string" || typeof opt?.shipping_fee === "number")
        ? opt.shipping_fee
        : null;
      const fee = freeShipping
        ? 0
        : parseMoney(first(
          centVal !== null && Number.isFinite(centVal) ? centVal : null,
          opt?.shipping_fee?.amount,
          opt?.freight_amt?.amount,
          opt?.freight?.amount,
          scalarShippingFee,
          opt?.shipping_fee_format,
          opt?.freight_amount,
          opt?.price,
        ));
      return {
        cost: fee,
        days: parseDeliveryDays(first(
          opt?.max_delivery_days,
          opt?.estimated_delivery_time,
          opt?.delivery_date_desc,
          opt?.time,
          opt?.min_delivery_days,
        )),
        name: String(first(opt?.company, opt?.service_name, opt?.code, "AliExpress Shipping")),
      };
    })
    .filter((opt) => opt.cost !== null)
    .sort((a, b) => a.cost - b.cost);

  if (parsed.length) return parsed[0];

  // Fallback to verified logistics_info_dto on product detail only if freight fee is explicitly numeric
  const logisticsDto = detail?.logistics_info_dto || detail?.ae_item_base_info_dto?.logistics_info_dto;
  const detailFee = parseMoney(first(
    logisticsDto?.freight_amount,
    logisticsDto?.shipping_fee?.amount,
    typeof logisticsDto?.shipping_fee === "string" || typeof logisticsDto?.shipping_fee === "number"
      ? logisticsDto.shipping_fee
      : null,
  ));
  if (detailFee !== null) {
    return {
      cost: detailFee,
      days: parseDeliveryDays(first(logisticsDto?.delivery_time, logisticsDto?.estimated_delivery_days)),
      name: String(first(logisticsDto?.logistics_company, "AliExpress Standard")),
    };
  }
  return null;
}

function safeFailure(phase, error) {
  const httpStatus = Number.isInteger(error?.httpStatus) ? error.httpStatus : null;
  const providerCode = typeof error?.providerCode === "string" && /^[A-Za-z0-9._:-]{1,64}$/.test(error.providerCode)
    ? error.providerCode
    : null;
  const classification = error?.timeoutFailure ? "timeout"
    : error?.networkFailure ? "network_error"
    : error?.protocolFailure ? "invalid_provider_response"
    : error?.rateLimited ? "rate_limited"
    : error?.authFailure ? "aliexpress_oauth_required"
    : error?.permissionDenied ? "aliexpress_permission_denied"
    : error?.signatureFailure ? "aliexpress_signature_error"
    : "provider_error";
  const endpoint = typeof error?.aeEndpoint === "string" && /^[A-Za-z0-9./_-]{1,120}$/.test(error.aeEndpoint)
    ? error.aeEndpoint
    : null;
  const requestId = typeof error?.aeRequestId === "string" && /^[A-Za-z0-9._:-]{1,120}$/.test(error.aeRequestId)
    ? error.aeRequestId
    : null;
  return { phase, classification, httpStatus, providerCode, endpoint, requestId };
}

export class AliExpressDiscovery {
  constructor({ aliexpress, config, supabase }) {
    this.aliexpress = aliexpress;
    this.config = config;
    this.supabase = supabase;
    this.searchCache = new Map();
    this.activeJobs = new Map();
  }

  #now() {
    return typeof this.aliexpress?.nowImpl === "function" ? this.aliexpress.nowImpl() : Date.now();
  }

  async search({ keyword, categoryId }) {
    const cacheTtlMs = Number.isFinite(Number(this.config?.discoveryCacheTtlMs))
      ? Number(this.config.discoveryCacheTtlMs)
      : 300_000;
    const cacheKey = JSON.stringify({ keyword, categoryId, pageSize: this.config.maxSearchResults || 20 });
    if (cacheTtlMs > 0) {
      const cached = this.searchCache.get(cacheKey);
      if (cached && this.#now() < cached.expiresAt) {
        return { rows: cached.rows, fromCache: true };
      }
      if (cached) this.searchCache.delete(cacheKey);
    }

    let response;
    try {
      response = await this.aliexpress.searchProducts({
        keyword,
        categoryId,
        shipToCountry: "US",
        targetCurrency: "USD",
        targetLanguage: "EN",
        pageNo: 1,
        pageSize: Math.min(50, this.config.maxSearchResults || 20),
        sort: "ORDERS_DESC",
      });
    } catch (error) {
      if (error?.providerCode === "EXCEPTION_TEXT_SEARCH_FOR_DS" && typeof this.aliexpress.getRecommendedFeed === "function") {
        response = await this.aliexpress.getRecommendedFeed({
          feedName: "DS bestseller",
          categoryId,
          shipToCountry: "US",
          targetCurrency: "USD",
          targetLanguage: "EN",
          pageNo: 1,
          pageSize: Math.min(50, this.config.maxSearchResults || 20),
        });
      } else {
        throw error;
      }
    }
    const rows = unwrapSearchProducts(response);
    if (cacheTtlMs > 0) {
      this.searchCache.set(cacheKey, { rows, expiresAt: this.#now() + cacheTtlMs });
    }
    return { rows, fromCache: false };
  }

  async research({ category = "teddy_bears", season = "year_round", keywords } = {}) {
    if (!Object.hasOwn(CATEGORY_SEARCHES, category)) {
      throw new TypeError("Unsupported product research category");
    }
    const normalizedSeason = VALID_DISCOVERY_SEASONS.has(season) ? season : "year_round";
    const seasonalDefaults = SEASONAL_CATEGORY_SEARCHES[normalizedSeason]?.[category];
    const selectedKeywords = Array.isArray(keywords) && keywords.length
      ? keywords.slice(0, 8)
      : (seasonalDefaults || CATEGORY_SEARCHES[category]);
    const jobKey = JSON.stringify({ category, season: normalizedSeason, keywords: selectedKeywords });
    if (this.activeJobs.has(jobKey)) {
      const shared = await this.activeJobs.get(jobKey);
      return {
        ...shared,
        diagnostics: {
          ...shared.diagnostics,
          deduplicatedInFlightJob: true,
          duplicateRequests: (shared.diagnostics.duplicateRequests || 0) + 1,
        },
      };
    }

    const promise = this.#runResearch({ category, season: normalizedSeason, selectedKeywords })
      .finally(() => { this.activeJobs.delete(jobKey); });
    this.activeJobs.set(jobKey, promise);
    return promise;
  }

  async #runResearch({ category, season, selectedKeywords }) {
    const startMetrics = this.aliexpress.getMetrics?.() || null;
    const isRelevant = category === "teddy_bears" ? isTeddyBearCandidate
      : category === "rose_bouquets" ? isRoseBouquetCandidate
      : isRomanticGiftCandidate;

    const diagnostics = {
      supplier: "AliExpress",
      backendVersion: "2026-12-05-ae-v1",
      searchesAttempted: 0,
      searchesLiveAttempted: 0,
      searchesSucceeded: 0,
      searchesLiveSucceeded: 0,
      searchesFailed: 0,
      searchesRateLimited: 0,
      searchesSkipped: 0,
      searchesFromCache: 0,
      productsReturned: 0,
      uniqueProducts: 0,
      productsEvaluated: 0,
      productsPassed: 0,
      productsRejected: 0,
      productsSkipped: 0,
      duplicateSearchResults: 0,
      duplicateRequests: 0,
      missingProductIdentifiers: 0,
      productDetailRequests: 0,
      apiFailures: 0,
      rateLimitedRequests: 0,
      rateLimitDeferrals: 0,
      retriedRequests: 0,
      recoveredRequests: 0,
      recommendationsSaved: 0,
      recommendationsCreated: 0,
      recommendationsRefreshed: 0,
      recommendationsRefreshedByStatus: {},
      pendingCap: this.config.maxPendingRecommendations || 12,
      pendingArchived: 0,
      productsFilteredAsIrrelevant: 0,
      candidateOutcomes: [],
      rateLimitStoppedSearch: false,
      circuitBreaker: this.aliexpress.getCircuitStatus?.() || null,
      failures: [],
    };

    const recordFailure = (phase, error) => {
      if (diagnostics.failures.length < 10) diagnostics.failures.push(safeFailure(phase, error));
    };

    const maxUniqueCandidates = this.config.maxUniqueCandidates || 20;
    const products = new Map();

    for (let i = 0; i < selectedKeywords.length; i++) {
      const keyword = selectedKeywords[i];
      if (diagnostics.rateLimitStoppedSearch || this.aliexpress.getCircuitStatus?.().state === "open") {
        const remaining = selectedKeywords.length - i;
        diagnostics.searchesSkipped += remaining;
        diagnostics.rateLimitDeferrals += remaining;
        diagnostics.rateLimitStoppedSearch = true;
        break;
      }
      if (diagnostics.searchesSucceeded > 0 && products.size >= maxUniqueCandidates) {
        diagnostics.searchesSkipped += selectedKeywords.length - i;
        break;
      }

      diagnostics.searchesAttempted++;
      try {
        const { rows, fromCache } = await this.search({ keyword });
        diagnostics.searchesSucceeded++;
        if (fromCache) diagnostics.searchesFromCache++;
        else {
          diagnostics.searchesLiveAttempted++;
          diagnostics.searchesLiveSucceeded++;
        }
        diagnostics.productsReturned += rows.length;
        for (const item of rows) {
          const rawId = first(item?.itemId, item?.product_id, item?.productId, item?.id);
          const pid = rawId == null ? "" : String(rawId).trim();
          if (!pid) {
            diagnostics.missingProductIdentifiers++;
            continue;
          }
          if (products.has(pid)) {
            diagnostics.duplicateSearchResults++;
            continue;
          }
          products.set(pid, { ...item, _aePid: pid, _searchedKeyword: keyword });
        }
      } catch (error) {
        diagnostics.searchesLiveAttempted++;
        diagnostics.searchesFailed++;
        recordFailure("ae_search", error);
        if (error?.rateLimited || error?.circuitOpen) {
          diagnostics.searchesRateLimited++;
          diagnostics.rateLimitedRequests++;
          const remaining = selectedKeywords.length - i - 1;
          diagnostics.searchesSkipped += remaining;
          diagnostics.rateLimitDeferrals += 1 + remaining;
          diagnostics.rateLimitStoppedSearch = true;
          break;
        }
        diagnostics.apiFailures++;
        if (error?.authFailure || error?.permissionDenied || error?.signatureFailure) {
          diagnostics.searchesSkipped += selectedKeywords.length - i - 1;
          break;
        }
      }
    }

    const allCandidates = [...products.values()].sort((a, b) => {
      const orderDiff = (extractOrderCount(b) ?? 0) - (extractOrderCount(a) ?? 0);
      if (orderDiff !== 0) return orderDiff;
      const ratingB = parseMoney(first(b?.evaluate_rate, b?.evaluation_rating)) ?? 0;
      const ratingA = parseMoney(first(a?.evaluate_rate, a?.evaluation_rating)) ?? 0;
      return ratingB - ratingA;
    });
    diagnostics.uniqueProducts = allCandidates.length;
    const maxDetailRequests = Math.min(
      maxUniqueCandidates,
      this.config.maxProductDetailRequests || 20,
      this.config.aliexpressMaxResultsPerRun || 12,
    );
    const toEvaluate = allCandidates.slice(0, maxDetailRequests);
    for (const skipped of allCandidates.slice(maxDetailRequests)) {
      diagnostics.productsSkipped++;
      diagnostics.candidateOutcomes.push({
        productId: skipped._aePid,
        title: String(first(skipped.title, skipped.subject, "")).slice(0, 300) || null,
        outcome: "skipped_configured_limit",
        reason: "Skipped because configured detail request limit was reached",
      });
    }

    const recommendations = [];
    for (let index = 0; index < toEvaluate.length; index++) {
      const summary = toEvaluate[index];
      diagnostics.productDetailRequests++;
      try {
        const evaluated = await this.#evaluateCandidate(summary, { isRelevant, category, season });
        if (evaluated._filtered) {
          diagnostics.candidateOutcomes.push(evaluated.check);
          if (evaluated.check.outcome === "skipped_missing_information") {
            diagnostics.productsSkipped++;
          } else {
            diagnostics.productsEvaluated++;
            diagnostics.productsRejected++;
            diagnostics.productsFilteredAsIrrelevant++;
          }
        } else {
          recommendations.push(evaluated);
          diagnostics.productsEvaluated++;
          diagnostics.productsPassed++;
          diagnostics.candidateOutcomes.push({
            productId: evaluated.supplier_data.supplier_product_id,
            title: evaluated.title,
            outcome: "evaluated_passed",
            reason: evaluated.supplier_data.pricing_status === "estimated_from_verified_costs"
              ? "Passed relevance with verified AliExpress SKU and US shipping costs"
              : "Passed relevance; supplier or US shipping cost still requires verification",
          });
        }
      } catch (error) {
        recordFailure("ae_product_evaluation", error);
        if (error?.rateLimited || error?.circuitOpen) {
          diagnostics.rateLimitedRequests++;
          const remainingCount = toEvaluate.length - index;
          diagnostics.rateLimitDeferrals += remainingCount;
          for (const rem of toEvaluate.slice(index)) {
            diagnostics.candidateOutcomes.push({
              productId: rem._aePid,
              title: String(first(rem.title, rem.subject, "")).slice(0, 300) || null,
              outcome: "deferred_rate_limited",
              reason: "Deferred because AliExpress rate limit was reached",
            });
          }
          break;
        }
        diagnostics.apiFailures++;
        diagnostics.candidateOutcomes.push({
          productId: summary._aePid,
          title: String(first(summary.title, summary.subject, "")).slice(0, 300) || null,
          outcome: "failed_api_retrieval",
          reason: "Failed during AliExpress product detail retrieval",
        });
      }
    }

    recommendations.sort((a, b) => b.commercial_score - a.commercial_score);
    if (recommendations.length) {
      const saved = await this.supabase.saveRecommendations(recommendations);
      diagnostics.recommendationsCreated = Number.isSafeInteger(saved?.created) ? saved.created : recommendations.length;
      diagnostics.recommendationsRefreshed = Number.isSafeInteger(saved?.refreshed) ? saved.refreshed : 0;
      diagnostics.recommendationsRefreshedByStatus = saved?.refreshedByStatus || {};
      diagnostics.recommendationsSaved = diagnostics.recommendationsCreated;
      if (typeof this.supabase.prunePendingRecommendations === "function") {
        const pruned = await this.supabase.prunePendingRecommendations(diagnostics.pendingCap);
        diagnostics.pendingArchived = pruned?.archived ?? 0;
      }
    }

    diagnostics.duplicateRequests = diagnostics.duplicateSearchResults + diagnostics.searchesFromCache;
    if (startMetrics && this.aliexpress.getMetrics) {
      const endMetrics = this.aliexpress.getMetrics();
      diagnostics.retriedRequests = Math.max(0, endMetrics.retriedRequests - startMetrics.retriedRequests);
      diagnostics.recoveredRequests = Math.max(0, endMetrics.recoveredRequests - startMetrics.recoveredRequests);
    }
    diagnostics.circuitBreaker = this.aliexpress.getCircuitStatus?.() || null;

    const accounted = diagnostics.productsPassed + diagnostics.productsRejected + diagnostics.productsSkipped
      + (diagnostics.candidateOutcomes.filter((o) => o.outcome === "failed_api_retrieval").length)
      + (diagnostics.candidateOutcomes.filter((o) => o.outcome === "deferred_rate_limited").length);
    diagnostics.reconciliation = {
      uniqueProducts: diagnostics.uniqueProducts,
      accountedCandidates: accounted,
      reconciled: diagnostics.uniqueProducts === accounted,
    };

    return { searched: diagnostics.uniqueProducts, saved: diagnostics.recommendationsSaved, diagnostics };
  }

  #extractVariants(detail) {
    const rawSkus = unwrapSkuList(detail);
    const maxVariants = this.config.maxVariantsPerProduct || 12;
    const variantRecords = rawSkus.slice(0, maxVariants).map((sku) => {
      const skuId = String(first(sku?.sku_id, sku?.id, "")).trim() || null;
      const skuAttr = String(first(sku?.sku_attr, sku?.id, "")).trim() || null;
      const props = Array.isArray(sku?.ae_sku_property_dtos?.ae_sku_property_d_t_o)
        ? sku.ae_sku_property_dtos.ae_sku_property_d_t_o
        : Array.isArray(sku?.ae_sku_property_dtos) ? sku.ae_sku_property_dtos : [];
      const optionLabel = props
        .map((p) => first(p?.property_value_definition_name, p?.sku_property_value))
        .filter(Boolean)
        .join(" / ") || skuAttr || "Standard";
      const propImage = normalizeHttpsUrl(first(...props.map((p) => p?.sku_image)));
      const salePrice = parseMoney(first(sku?.offer_sale_price, sku?.sku_price, sku?.price));
      const stock = parseNonNegativeInt(first(sku?.sku_available_stock, sku?.ipm_sku_stock, sku?.s_k_u_available_stock, sku?.stock));

      return {
        id: skuId,
        sku: String(first(sku?.sku_code, skuId, "")).trim() || null,
        sku_attr: skuAttr,
        name: optionLabel,
        image_url: propImage,
        price: salePrice !== null && salePrice > 0 ? salePrice : null,
        stock,
        stock_verified: stock !== null,
        us_stock: null,
        us_stock_verified: false,
        warehouses: [],
        options: optionLabel,
      };
    });
    return { rawSkus, variantRecords };
  }

  async #evaluateCandidate(summary, { isRelevant, category, season }) {
    const pid = summary._aePid;
    const detailResponse = await this.aliexpress.getProduct({ productId: pid, shipToCountry: "US" });
    const detail = unwrapProductDetail(detailResponse);

    const baseInfo = detail?.ae_item_base_info_dto || detail;
    const title = String(first(baseInfo?.subject, detail?.subject, summary?.title, summary?.subject, "")).trim();
    const categoryText = String(first(baseInfo?.category_id, summary?.category_name, summary?.categoryName, ""));
    const rawDescription = String(first(baseInfo?.detail, baseInfo?.mobile_detail, detail?.description, ""));
    const cleanDesc = rawDescription.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 5000);

    if (!title) {
      return {
        _filtered: true,
        check: {
          productId: pid,
          title: null,
          outcome: "skipped_missing_information",
          reason: "AliExpress product detail did not contain a product title",
        },
      };
    }

    if (!isRelevant(title, categoryText, cleanDesc)) {
      return {
        _filtered: true,
        check: {
          productId: pid,
          title: title.slice(0, 300),
          outcome: "evaluated_rejected",
          reason: `Did not satisfy COKITOMI ${category.replace(/_/g, " ")} relevance filter`,
        },
      };
    }

    const { rawSkus, variantRecords } = this.#extractVariants(detail);

    const selected = variantRecords.find((v) => (v.stock ?? 0) > 0 && v.price !== null)
      || variantRecords.find((v) => v.price !== null)
      || variantRecords[0]
      || null;

    const freightResponse = await this.aliexpress.queryFreight({
      productId: pid,
      skuId: selected?.id || undefined,
      quantity: 1,
      shipToCountry: "US",
      currency: "USD",
    }).catch(() => null);
    const shipping = unwrapFreightOptions(freightResponse, detail);

    const supplierPrice = selected?.price ?? null;
    const supplierPriceVerified = supplierPrice !== null && supplierPrice > 0;
    const shippingCostVerified = shipping?.cost !== null && shipping?.cost !== undefined && shipping.cost >= 0;
    const totalStock = variantRecords.some((v) => v.stock_verified)
      ? variantRecords.reduce((sum, v) => sum + (v.stock ?? 0), 0)
      : null;

    const ratingRaw = parseMoney(first(baseInfo?.avg_evaluation_rating, summary?.evaluate_rate, summary?.evaluation_rating));
    const rating = ratingRaw !== null && ratingRaw <= 5 ? ratingRaw : null;
    const ordersCount = extractOrderCount(summary);
    const reviewCount = parseNonNegativeInt(first(baseInfo?.evaluation_count, ordersCount)) ?? 0;

    const scored = scoreCandidate(
      {
        supplierPrice,
        supplierPriceVerified,
        shippingCost: shippingCostVerified ? shipping.cost : null,
        shippingCostVerified,
        inventory: totalStock ?? 0,
        usInventory: 0,
        usShippingAvailable: shippingCostVerified,
        deliveryDays: shipping?.days ?? null,
        rating,
        reviewCount,
        trending: (ordersCount ?? 0) >= 100 || reviewCount >= 50,
        newArrival: false,
      },
      this.config,
    );

    const mediaUrls = [
      ...splitImageList(detail?.ae_multimedia_info_dto?.image_urls),
      ...splitImageList(baseInfo?.image_urls),
      normalizeHttpsUrl(first(summary?.itemMainPic, summary?.image_url, summary?.product_main_image_url)),
      ...variantRecords.map((v) => v.image_url).filter(Boolean),
    ];
    const uniqueImages = [...new Set(mediaUrls.filter(Boolean))];
    const mainImage = uniqueImages[0] || null;

    // Prefix cj_product_id with "ae:" so existing unique index and pre-migration DB schema
    // remain 100% compatible without colliding with numeric/UUID CJ IDs.
    const canonicalKey = `ae:${pid}`;

    return {
      supplier: "AliExpress",
      supplier_product_id: pid,
      supplier_variant_id: selected?.id || null,
      cj_product_id: canonicalKey,
      cj_variant_id: selected?.id || null,
      title: title.slice(0, 300),
      description: cleanDesc,
      image_url: mainImage,
      gallery: uniqueImages.slice(0, 50),
      variant_data: {
        sku: selected?.sku || null,
        sku_attr: selected?.sku_attr || null,
        name: selected?.name || null,
        options: selected?.options || null,
        variants: variantRecords,
        total_variants_returned: rawSkus.length,
        variants_inspected: variantRecords.length,
        variants_truncated: rawSkus.length > variantRecords.length,
      },
      supplier_data: {
        supplier: "AliExpress",
        supplier_product_id: pid,
        country: String(first(detail?.ae_store_info?.store_country_code, "CN")).toUpperCase(),
        store_name: first(detail?.ae_store_info?.store_name, null),
        warehouse_us_inventory: 0,
        inventory_verified: totalStock !== null,
        price_verified: supplierPriceVerified,
        shipping_verified: shippingCostVerified,
        pricing_status: scored.costsVerified ? "estimated_from_verified_costs" : "needs_review_missing_costs",
      },
      supplier_price: scored.supplierPrice,
      shipping_cost: shippingCostVerified ? shipping.cost : null,
      shipping_method: shipping?.name ?? null,
      delivery_days: shipping?.days ?? null,
      inventory: totalStock ?? 0,
      us_inventory: 0,
      review_rating: rating,
      review_count: reviewCount,
      suggested_retail_price: scored.suggestedRetail,
      estimated_landed_cost: scored.landedCost,
      estimated_profit: scored.estimatedProfit,
      estimated_margin: scored.estimatedMargin,
      commercial_score: scored.score,
      score_breakdown: scored.breakdown,
      research_signals: {
        supplier: "aliexpress",
        searched_keyword: summary._searchedKeyword || null,
        orders_count: ordersCount,
        product_category: category,
        seasonal_collection: season,
        shipping_quote_available: shippingCostVerified,
        image_available: Boolean(mainImage),
        commercial_readiness: scored.costsVerified ? "verified_cost_estimate" : "needs_cost_verification",
      },
      status: "pending",
      researched_at: new Date().toISOString(),
    };
  }

  /** Refresh live AliExpress SKU + US shipping costs and recompute 50% net-margin pricing. */
  async refreshRecommendationPricing(recommendation) {
    const pid = String(
      recommendation?.supplier_data?.supplier_product_id
      || recommendation?.supplier_product_id
      || String(recommendation?.cj_product_id || "").replace(/^ae:/, "")
      || ""
    ).trim();
    if (!pid) {
      throw Object.assign(new Error("Missing AliExpress product ID"), { status: 400 });
    }

    const detailResponse = await this.aliexpress.getProduct({ productId: pid, shipToCountry: "US" });
    const detail = unwrapProductDetail(detailResponse);
    const baseInfo = detail?.ae_item_base_info_dto || detail;
    const { rawSkus, variantRecords } = this.#extractVariants(detail);

    const preferredVariantId = recommendation?.supplier_variant_id || recommendation?.cj_variant_id || null;
    const selected = (preferredVariantId
      ? variantRecords.find((v) => v.id === preferredVariantId && v.price !== null)
      : null)
      || variantRecords.find((v) => (v.stock ?? 0) > 0 && v.price !== null)
      || variantRecords.find((v) => v.price !== null)
      || variantRecords[0]
      || null;

    const freightResponse = await this.aliexpress.queryFreight({
      productId: pid,
      skuId: selected?.id || undefined,
      quantity: 1,
      shipToCountry: "US",
      currency: "USD",
    }).catch(() => null);
    const shipping = unwrapFreightOptions(freightResponse, detail);

    const supplierPrice = selected?.price ?? null;
    const supplierPriceVerified = supplierPrice !== null && supplierPrice > 0;
    const shippingCostVerified = shipping?.cost !== null && shipping?.cost !== undefined && shipping.cost >= 0;
    const totalStock = variantRecords.some((v) => v.stock_verified)
      ? variantRecords.reduce((sum, v) => sum + (v.stock ?? 0), 0)
      : null;

    const ratingRaw = parseMoney(first(baseInfo?.avg_evaluation_rating, recommendation?.review_rating));
    const rating = ratingRaw !== null && ratingRaw <= 5 ? ratingRaw : (recommendation?.review_rating ?? null);
    const ordersCount = parseOrderVolume(recommendation?.research_signals?.orders_count);
    const reviewCount = parseNonNegativeInt(first(baseInfo?.evaluation_count, recommendation?.review_count, ordersCount)) ?? 0;

    const scored = scoreCandidate(
      {
        supplierPrice,
        supplierPriceVerified,
        shippingCost: shippingCostVerified ? shipping.cost : null,
        shippingCostVerified,
        inventory: totalStock ?? recommendation?.inventory ?? 0,
        usInventory: recommendation?.us_inventory ?? 0,
        usShippingAvailable: shippingCostVerified,
        deliveryDays: shipping?.days ?? recommendation?.delivery_days ?? null,
        rating,
        reviewCount,
        trending: (ordersCount ?? 0) >= 100 || reviewCount >= 50,
        newArrival: false,
      },
      this.config,
    );

    const patch = {
      supplier_variant_id: selected?.id || recommendation?.supplier_variant_id || null,
      cj_variant_id: selected?.id || recommendation?.cj_variant_id || null,
      variant_data: {
        ...(recommendation?.variant_data || {}),
        sku: selected?.sku || null,
        sku_attr: selected?.sku_attr || null,
        name: selected?.name || null,
        options: selected?.options || null,
        variants: variantRecords.length ? variantRecords : (recommendation?.variant_data?.variants || []),
        total_variants_returned: rawSkus.length,
        variants_inspected: variantRecords.length,
        variants_truncated: rawSkus.length > variantRecords.length,
      },
      supplier_data: {
        ...(recommendation?.supplier_data || {}),
        supplier: "AliExpress",
        supplier_product_id: pid,
        inventory_verified: totalStock !== null,
        price_verified: supplierPriceVerified,
        shipping_verified: shippingCostVerified,
        pricing_status: scored.costsVerified ? "estimated_from_verified_costs" : "needs_review_missing_costs",
      },
      supplier_price: scored.supplierPrice,
      shipping_cost: shippingCostVerified ? shipping.cost : null,
      shipping_method: shipping?.name ?? recommendation?.shipping_method ?? null,
      delivery_days: shipping?.days ?? recommendation?.delivery_days ?? null,
      inventory: totalStock ?? recommendation?.inventory ?? 0,
      review_rating: rating,
      review_count: reviewCount,
      suggested_retail_price: scored.suggestedRetail,
      estimated_landed_cost: scored.landedCost,
      estimated_profit: scored.estimatedProfit,
      estimated_margin: scored.estimatedMargin,
      commercial_score: scored.score,
      score_breakdown: scored.breakdown,
      research_signals: {
        ...(recommendation?.research_signals || {}),
        shipping_quote_available: shippingCostVerified,
        commercial_readiness: scored.costsVerified ? "verified_cost_estimate" : "needs_cost_verification",
      },
      researched_at: new Date().toISOString(),
    };

    return this.supabase.updateRecommendationPricing(recommendation.id, patch);
  }

  async syncCatalogueInventory(products = []) {
    const aeProducts = products.filter((p) =>
      p && (
        p.supplier === "AliExpress"
        || String(p.supplier_product_id || "").startsWith("ae:")
        || p.supplier_research?.supplier_data?.supplier === "AliExpress"
      )
    );
    const results = [];
    for (const product of aeProducts.slice(0, 25)) {
      const rawId = String(
        product.supplier_research?.supplier_data?.supplier_product_id
        || product.supplier_product_id
        || ""
      ).replace(/^ae:/, "");
      if (!rawId) continue;
      try {
        const response = await this.aliexpress.getProduct({ productId: rawId, shipToCountry: "US" });
        const detail = unwrapProductDetail(response);
        const skus = unwrapSkuList(detail);
        const stocks = skus
          .map((s) => parseNonNegativeInt(first(s?.sku_available_stock, s?.ipm_sku_stock, s?.stock)))
          .filter((v) => v !== null);
        const verifiedStock = stocks.length ? stocks.reduce((a, b) => a + b, 0) : null;
        if (verifiedStock !== null && verifiedStock !== product.stock_quantity) {
          await this.supabase.updateProduct(product.id, { stock_quantity: verifiedStock });
        }
        results.push({
          productId: product.id,
          aliexpressProductId: rawId,
          stockQuantity: verifiedStock,
          stockVerified: verifiedStock !== null,
          updated: verifiedStock !== null && verifiedStock !== product.stock_quantity,
        });
      } catch (error) {
        results.push({
          productId: product.id,
          aliexpressProductId: rawId,
          error: safeFailure("ae_inventory_sync", error),
        });
        if (error?.rateLimited || error?.circuitOpen) break;
      }
    }
    return { checked: results.length, results };
  }
}
