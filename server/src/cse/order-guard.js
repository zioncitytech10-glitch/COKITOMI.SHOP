const ALLOWED_ORDER_TRANSITIONS = Object.freeze({
  pending: new Set(["payment_processing", "paid", "cancelled"]),
  payment_processing: new Set(["paid", "cancelled"]),
  paid: new Set(["submitted_to_supplier", "processing", "cancelled", "refunded", "fulfillment_error"]),
  submitted_to_supplier: new Set(["processing", "shipped", "fulfillment_error", "cancelled", "refunded"]),
  processing: new Set(["shipped", "delivered", "fulfillment_error", "cancelled", "refunded"]),
  shipped: new Set(["delivered", "refunded"]),
  delivered: new Set(["refunded"]),
  fulfillment_error: new Set(["submitted_to_supplier", "processing", "cancelled", "refunded"]),
  cancelled: new Set([]),
  refunded: new Set([]),
});

export function isValidOrderTransition(fromStatus, toStatus) {
  if (fromStatus === toStatus) return true;
  return ALLOWED_ORDER_TRANSITIONS[fromStatus]?.has(toStatus) === true;
}

export class OrderGuard {
  constructor({ supabase, aliexpress = null } = {}) {
    this.supabase = supabase;
    this.aliexpress = aliexpress;
  }

  async updateOrderByAdmin(orderId, changes = {}) {
    const existing = await this.supabase.getOrder(orderId);
    if (!existing) {
      throw Object.assign(new Error("Order not found"), { status: 404 });
    }

    const patch = {};
    if (changes.fraud_decision !== undefined) {
      if (!["allow", "review", "block"].includes(changes.fraud_decision)) {
        throw Object.assign(new Error("Invalid fraud decision"), { status: 400 });
      }
      patch.fraud_decision = changes.fraud_decision;
    }

    if (changes.status !== undefined) {
      if (!isValidOrderTransition(existing.status, changes.status)) {
        throw Object.assign(
          new Error(`Order cannot transition directly from "${existing.status}" to "${changes.status}"`),
          { status: 409 },
        );
      }
      const effectiveFraud = patch.fraud_decision ?? existing.fraud_decision;
      if (
        ["submitted_to_supplier", "processing", "shipped"].includes(changes.status) &&
        (effectiveFraud === "review" || effectiveFraud === "block")
      ) {
        throw Object.assign(
          new Error(`Order is held by FraudMonitor (${effectiveFraud}). Clear the fraud hold before advancing fulfilment.`),
          { status: 409 },
        );
      }
      patch.status = changes.status;
    }

    if (changes.tracking_number !== undefined) {
      if (changes.tracking_number !== null && (typeof changes.tracking_number !== "string" || changes.tracking_number.length > 120)) {
        throw Object.assign(new Error("Invalid tracking number"), { status: 400 });
      }
      patch.tracking_number = changes.tracking_number ? changes.tracking_number.trim() : null;
    }

    if (changes.tracking_url !== undefined) {
      if (changes.tracking_url !== null) {
        if (typeof changes.tracking_url !== "string" || changes.tracking_url.length > 500 || !/^https:\/\//i.test(changes.tracking_url.trim())) {
          throw Object.assign(new Error("Tracking URL must use HTTPS"), { status: 400 });
        }
        patch.tracking_url = changes.tracking_url.trim();
      } else {
        patch.tracking_url = null;
      }
    }

    if (changes.supplier_order_id !== undefined) {
      if (changes.supplier_order_id !== null && (typeof changes.supplier_order_id !== "string" || changes.supplier_order_id.length > 120)) {
        throw Object.assign(new Error("Invalid supplier order ID"), { status: 400 });
      }
      patch.supplier_order_id = changes.supplier_order_id ? changes.supplier_order_id.trim() : null;
    }

    if (!Object.keys(patch).length) {
      throw Object.assign(new Error("No valid order updates provided"), { status: 400 });
    }

    return this.supabase.updateOrder(orderId, patch);
  }

  buildSupplierFulfilmentPlan(order) {
    if (!order || !Array.isArray(order.items)) {
      throw Object.assign(new Error("Order with line items is required"), { status: 400 });
    }
    if (["pending", "payment_processing", "cancelled", "refunded"].includes(order.status)) {
      throw Object.assign(new Error(`Orders in "${order.status}" state cannot be prepared for supplier fulfilment`), { status: 409 });
    }
    if (order.fraud_decision === "review" || order.fraud_decision === "block") {
      throw Object.assign(new Error("Order has an active FraudMonitor hold"), { status: 409 });
    }
    const addr = order.shipping_address || {};
    const aeItems = order.items
      .filter((i) => i.supplier_product_id && !String(i.supplier_product_id).includes("-"))
      .map((i) => ({
        product_id: String(i.supplier_product_id).replace(/^ae:/, ""),
        product_count: i.quantity,
        ...(i.variant_id ? { sku_attr: i.variant_id } : {}),
      }));

    if (!aeItems.length || !this.aliexpress) {
      return { readyForAliExpress: false, reason: "No AliExpress-linked line items on this order." };
    }

    const payload = this.aliexpress.buildPlaceOrderPayload({
      outOrderId: order.order_number,
      logisticsAddress: {
        contact_person: addr.fullName || order.shipping_name || "Customer",
        address: addr.line1 || addr.address || "",
        address2: addr.line2 || "",
        city: addr.city || "",
        province: addr.state || addr.province || "",
        zip: addr.postalCode || addr.zip || "",
        country: addr.country || "US",
        mobile_no: addr.phone || "0000000000",
      },
      items: aeItems,
    });

    return {
      readyForAliExpress: true,
      orderingEnabled: Boolean(this.aliexpress.orderingEnabled),
      payload,
    };
  }
}
