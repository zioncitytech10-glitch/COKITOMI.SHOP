import { createHmac } from "node:crypto";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const DISCOUNT_CODE_PATTERN = /^[A-Z0-9_-]{3,40}$/;
const FREE_US_SHIPPING_THRESHOLD = 75.00;
const STANDARD_US_SHIPPING_FEE = 6.99;
const INTERNATIONAL_SHIPPING_FEE = 14.99;

function roundMoney(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

export class PriceGuard {
  constructor({ supabase, signingSecret = "cokitomi-priceguard", nowImpl = Date.now } = {}) {
    this.supabase = supabase;
    this.signingSecret = String(signingSecret || "cokitomi-priceguard");
    this.nowImpl = nowImpl;
  }

  validateShippingInput(body) {
    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
    if (!email || email.length > 180 || !EMAIL_PATTERN.test(email)) {
      throw Object.assign(new Error("A valid email address is required"), { status: 400 });
    }
    const addr = body?.shippingAddress;
    if (!addr || typeof addr !== "object" || Array.isArray(addr)) {
      throw Object.assign(new Error("Shipping address is required"), { status: 400 });
    }
    const fullName = String(addr.fullName || body?.shippingName || "").trim();
    const line1 = String(addr.line1 || addr.address || "").trim();
    const line2 = String(addr.line2 || addr.address2 || "").trim();
    const city = String(addr.city || "").trim();
    const state = String(addr.state || addr.province || "").trim();
    const postalCode = String(addr.postalCode || addr.zip || "").trim();
    const country = String(addr.country || "US").trim().toUpperCase();
    const phone = String(addr.phone || "").trim();

    if (!fullName || fullName.length > 120) throw Object.assign(new Error("Recipient full name is required"), { status: 400 });
    if (!line1 || line1.length > 200) throw Object.assign(new Error("Street address is required"), { status: 400 });
    if (!city || city.length > 100) throw Object.assign(new Error("City is required"), { status: 400 });
    if (!state || state.length > 100) throw Object.assign(new Error("State or province is required"), { status: 400 });
    if (!postalCode || postalCode.length > 30) throw Object.assign(new Error("Postal or ZIP code is required"), { status: 400 });
    if (!/^[A-Z]{2}$/.test(country)) throw Object.assign(new Error("Country must be a 2-letter ISO code (e.g. US)"), { status: 400 });
    if (phone.length > 40) throw Object.assign(new Error("Phone number is too long"), { status: 400 });

    return {
      email,
      shippingName: fullName,
      shippingAddress: {
        fullName,
        line1,
        ...(line2 ? { line2: line2.slice(0, 200) } : {}),
        city,
        state,
        postalCode,
        country,
        ...(phone ? { phone } : {}),
      },
    };
  }

  normalizeCartItems(rawItems) {
    if (!Array.isArray(rawItems) || !rawItems.length || rawItems.length > 30) {
      throw Object.assign(new Error("Shopping bag must contain between 1 and 30 items"), { status: 400 });
    }
    const merged = new Map();
    for (const entry of rawItems) {
      // PriceGuard rule: strictly ignore any client-supplied price, discount, shipping, or total fields!
      const productId = Number(entry?.productId ?? entry?.id);
      const quantity = Number(entry?.quantity ?? entry?.qty);
      const variantId = entry?.variantId ? String(entry.variantId).trim().slice(0, 80) : null;
      if (!Number.isSafeInteger(productId) || productId < 1) {
        throw Object.assign(new Error("Invalid product identifier in bag"), { status: 400 });
      }
      if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 20) {
        throw Object.assign(new Error("Item quantity must be between 1 and 20"), { status: 400 });
      }
      const key = `${productId}::${variantId || ""}`;
      const existing = merged.get(key);
      if (existing) {
        if (existing.quantity + quantity > 20) {
          throw Object.assign(new Error("Maximum quantity of 20 per product exceeded"), { status: 400 });
        }
        existing.quantity += quantity;
      } else {
        merged.set(key, { productId, variantId, quantity });
      }
    }
    return [...merged.values()];
  }

  async calculateAuthoritativeQuote(input) {
    const requestedItems = this.normalizeCartItems(input?.items);
    const country = String(input?.shippingAddress?.country || "US").trim().toUpperCase();
    if (!/^[A-Z]{2}$/.test(country)) {
      throw Object.assign(new Error("Invalid destination country code"), { status: 400 });
    }

    const rawDiscountCode = typeof input?.discountCode === "string" && input.discountCode.trim()
      ? input.discountCode.trim().toUpperCase()
      : null;
    if (rawDiscountCode && !DISCOUNT_CODE_PATTERN.test(rawDiscountCode)) {
      throw Object.assign(new Error("Invalid discount code format"), { status: 400 });
    }

    const productIds = [...new Set(requestedItems.map((i) => i.productId))];
    const dbProducts = await this.supabase.getActiveProductsByIds(productIds);
    const byId = new Map(dbProducts.map((p) => [Number(p.id), p]));

    const lineItems = [];
    let subtotal = 0;

    for (const reqItem of requestedItems) {
      const product = byId.get(reqItem.productId);
      if (!product || product.is_active !== true) {
        throw Object.assign(
          new Error(`Product #${reqItem.productId} is unavailable or inactive`),
          { status: 409 },
        );
      }
      const currency = String(product.currency || "USD").trim().toUpperCase();
      if (currency !== "USD") {
        throw Object.assign(new Error(`Unsupported product currency for ${product.name}`), { status: 409 });
      }
      const unitPrice = Number(product.price);
      if (!Number.isFinite(unitPrice) || unitPrice <= 0) {
        throw Object.assign(new Error(`Product ${product.name} does not have a valid verified retail price`), { status: 409 });
      }
      if (product.stock_quantity !== null && product.stock_quantity !== undefined && product.stock_quantity < reqItem.quantity) {
        throw Object.assign(
          new Error(`Insufficient stock for "${product.name}" (${product.stock_quantity} remaining)`),
          { status: 409 },
        );
      }

      const lineTotal = roundMoney(unitPrice * reqItem.quantity);
      subtotal = roundMoney(subtotal + lineTotal);
      lineItems.push({
        product_id: Number(product.id),
        slug: product.slug,
        product_name: product.name,
        supplier: product.supplier || null,
        supplier_product_id: product.supplier_product_id || null,
        variant_id: reqItem.variantId || null,
        quantity: reqItem.quantity,
        unit_price: roundMoney(unitPrice),
        line_total: lineTotal,
      });
    }

    // Validate server-side discount code if provided
    let discountTotal = 0;
    let appliedDiscountCode = null;
    if (rawDiscountCode) {
      const discount = await this.supabase.getDiscountCode(rawDiscountCode);
      const now = this.nowImpl();
      if (!discount || discount.is_active !== true) {
        throw Object.assign(new Error("Discount code is invalid or inactive"), { status: 400 });
      }
      if (discount.starts_at && now < Date.parse(discount.starts_at)) {
        throw Object.assign(new Error("Discount code is not active yet"), { status: 400 });
      }
      if (discount.expires_at && now >= Date.parse(discount.expires_at)) {
        throw Object.assign(new Error("Discount code has expired"), { status: 400 });
      }
      if (discount.max_uses !== null && discount.uses_count >= discount.max_uses) {
        throw Object.assign(new Error("Discount code usage limit has been reached"), { status: 400 });
      }
      if (subtotal < Number(discount.min_subtotal || 0)) {
        throw Object.assign(
          new Error(`Discount code requires a minimum subtotal of $${Number(discount.min_subtotal).toFixed(2)}`),
          { status: 400 },
        );
      }

      const rawDiscount = discount.discount_type === "percent"
        ? roundMoney(subtotal * (Math.min(50, Number(discount.discount_value)) / 100))
        : roundMoney(Number(discount.discount_value));
      const capped = discount.max_discount !== null && discount.max_discount !== undefined
        ? Math.min(rawDiscount, Number(discount.max_discount))
        : rawDiscount;
      // Never allow a discount to exceed 50% of subtotal or reduce net merchandise below $1.00
      discountTotal = roundMoney(Math.min(capped, roundMoney(subtotal * 0.5), Math.max(0, subtotal - 1)));
      appliedDiscountCode = discount.code;
    }

    const discountedSubtotal = roundMoney(Math.max(0, subtotal - discountTotal));
    const shippingTotal = country === "US"
      ? (discountedSubtotal >= FREE_US_SHIPPING_THRESHOLD ? 0 : STANDARD_US_SHIPPING_FEE)
      : INTERNATIONAL_SHIPPING_FEE;
    const taxTotal = 0; // Tax-inclusive or calculated at gateway if Nexus enabled
    const total = roundMoney(discountedSubtotal + shippingTotal + taxTotal);

    if (total <= 0) {
      throw Object.assign(new Error("Order total must be greater than zero"), { status: 400 });
    }

    const canonicalPayload = JSON.stringify({
      currency: "USD",
      items: lineItems.map((i) => ({ p: i.product_id, v: i.variant_id, q: i.quantity, u: i.unit_price })),
      discountCode: appliedDiscountCode,
      subtotal,
      discountTotal,
      shippingTotal,
      taxTotal,
      total,
      country,
    });
    const quoteHash = createHmac("sha256", this.signingSecret).update(canonicalPayload, "utf8").digest("hex");

    return {
      currency: "USD",
      items: lineItems,
      discountCode: appliedDiscountCode,
      subtotal,
      discountTotal,
      shippingTotal,
      taxTotal,
      total,
      country,
      quoteHash,
      clientPriceTampered: Boolean(
        input?.items?.some((item) =>
          item?.price !== undefined && Number(item.price) !== byId.get(Number(item.productId ?? item.id))?.price
        )
      ),
    };
  }
}
