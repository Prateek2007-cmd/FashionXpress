import crypto from "node:crypto";

import { commissionSnapshotForMerchant } from "../lib/commission.js";import { Router, type IRouter, type Request, type Response } from "express";
import { and, eq, inArray } from "drizzle-orm";
import {
  db,
  ordersTable,
  orderItemsTable,
  cartItemsTable,
  productsTable,
  bookingsTable,
  bookingProductsTable,
  usersTable,
  addressesTable,
  invoicesTable,
} from "@workspace/db";
import { requireAuth, type AuthedRequest } from "../middlewares/auth.js";
import { getOrCreateCustomer } from "./customers.js";
import {
  getRazorpayConfig,
  createRazorpayOrder,
  verifyRazorpaySignature,
  verifyRazorpayWebhookSignature,
  createRazorpayRefund,
} from "../lib/razorpay.js";
import { getCouponByCode, computeCouponDiscount } from "../lib/coupons.js";
import { generateBookingCode } from "../lib/auth.js";
import { sendWhatsAppOtp } from "../lib/whatsapp.js";

import { ensureTrialSchema } from "../lib/ensure-schema.js";
import { notifyOnce, notifyAdmins } from "../lib/notify.js";

const router: IRouter = Router();

// Ensure orders/order_items columns exist before any insert/select.
router.use(async (_req, _res, next) => {
  await ensureTrialSchema();
  next();
});

const EXPRESS_ABOVE_300_CHARGE = Number(process.env.EXPRESS_DELIVERY_CHARGE ?? 40);
const EXPRESS_UNDER_300_CHARGE = Number(process.env.EXPRESS_UNDER_300_CHARGE ?? 100);
const TRY_BUY_DELIVERY_CHARGE = Number(process.env.TRY_BUY_DELIVERY_CHARGE ?? 100);

function computeDeliveryCharge(mode: "express" | "try_buy", subtotal: number): number {
  if (mode === "try_buy") return TRY_BUY_DELIVERY_CHARGE;
  return subtotal >= 300 ? EXPRESS_ABOVE_300_CHARGE : EXPRESS_UNDER_300_CHARGE;
}

function generateOrderNumber(): string {
  const random = Math.random().toString(36).slice(2, 7).toUpperCase();
  return `TFX-${Date.now().toString().slice(-6)}${random}`;
}

function generateDeliveryOtp(): string {
  return crypto.randomInt(1000, 10000).toString();
}

function assertNotCod(paymentMethod: unknown): boolean {
  const val = String(paymentMethod || "").trim().toLowerCase();
  return val === "cod" || val === "cash" || val === "cash_on_delivery";
}

// ── Public payment configuration (never exposes secret) ────────────────────
router.get("/payments/config", (_req: Request, res: Response): void => {
  const { keyId, mode } = getRazorpayConfig();
  res.json({
    gateway: "razorpay",
    keyId: keyId || "rzp_test_mock_local",
    mode,
    codEnabled: false,
    supportedMethods: ["upi", "card", "wallet", "netbanking"],
    deliveryCharges: {
      expressAbove300: EXPRESS_ABOVE_300_CHARGE,
      expressUnder300: EXPRESS_UNDER_300_CHARGE,
      try_buy: TRY_BUY_DELIVERY_CHARGE,
      express: EXPRESS_ABOVE_300_CHARGE,
      ruleText: `₹${EXPRESS_ABOVE_300_CHARGE} for orders above ₹300, ₹${EXPRESS_UNDER_300_CHARGE} for orders under ₹300, ₹${TRY_BUY_DELIVERY_CHARGE} Try & Buy fee (adjusted in final payment if you keep 1+ item; charged only if you keep nothing)`,
    },
    tryBuySettlement: "prepaid_auto_refund",
  });
});

// ── Step 1: Create server-verified order + Razorpay order ──────────────────
router.post(
  "/payments/create-order",
  requireAuth("customer", "admin"),
  async (req: AuthedRequest, res: Response): Promise<void> => {
    try {
      const {
        deliveryMode = "express",
        couponCode,
        addressId,
        shippingAddress,
        specialRequirements,
        paymentMethod = "razorpay",
        contactPhone,
        dropLat,
        dropLng,
      } = req.body || {};
      // Optional customer map pin (browser geolocation at checkout).
      const pinLat = Number(dropLat), pinLng = Number(dropLng);
      const hasPin =
        dropLat !== undefined && dropLng !== undefined &&
        Number.isFinite(pinLat) && Number.isFinite(pinLng) &&
        Math.abs(pinLat) <= 90 && Math.abs(pinLng) <= 180;

      if (assertNotCod(paymentMethod)) {
        res.status(400).json({
          error:
            "Cash on Delivery (COD) is not available. Please pay online via UPI, Card, Wallet, or Netbanking.",
        });
        return;
      }

      const normalizedMode: "express" | "try_buy" =
        deliveryMode === "try_buy" || deliveryMode === "try-buy"
          ? "try_buy"
          : "express";

      const customer = await getOrCreateCustomer(req.auth!.userId);

      // Resolve shipping address from saved addressId or provided text
      let resolvedAddress = String(shippingAddress || "").trim();
      let resolvedAddressId: number | null = null;
      let resolvedDropLat: string | null = hasPin ? pinLat.toFixed(6) : null;
      let resolvedDropLng: string | null = hasPin ? pinLng.toFixed(6) : null;
      if (addressId) {
        const [savedAddr] = await db
          .select()
          .from(addressesTable)
          .where(
            and(
              eq(addressesTable.id, Number(addressId)),
              eq(addressesTable.customerId, customer.id),
            ),
          );
        if (!savedAddr) {
          res.status(404).json({ error: "Selected address not found" });
          return;
        }
        resolvedAddressId = savedAddr.id;
        if (!resolvedDropLat && savedAddr.lat && savedAddr.lng) {
          resolvedDropLat = String(savedAddr.lat);
          resolvedDropLng = String(savedAddr.lng);
        }
        resolvedAddress = [
          savedAddr.line1,
          savedAddr.line2,
          savedAddr.landmark ? `Near ${savedAddr.landmark}` : null,
          `${savedAddr.city}, ${savedAddr.state} - ${savedAddr.pincode}`,
        ]
          .filter(Boolean)
          .join(", ");
      }

      const phoneDigits = String(contactPhone || "").replace(/\D/g, "").slice(-10);
      const [buyer] = await db.select().from(usersTable).where(eq(usersTable.id, req.auth!.userId));
      const effectivePhone = /^[6-9]\d{9}$/.test(phoneDigits) ? phoneDigits : String(buyer?.phone || "").replace(/\D/g, "").slice(-10);
      if (!/^[6-9]\d{9}$/.test(effectivePhone)) { res.status(400).json({ error: "Please enter a valid 10-digit mobile number for delivery." }); return; }
      if (buyer && !buyer.phone) { await db.update(usersTable).set({ phone: effectivePhone }).where(eq(usersTable.id, buyer.id)).catch(() => {}); }
      if (!resolvedAddress || resolvedAddress.length < 8) {
        res.status(400).json({ error: "Please select or enter a valid delivery address." });
        return;
      }

      // Load cart items from database (server-side source of truth)
      const cartRows = await db
        .select({
          item: cartItemsTable,
          product: productsTable,
        })
        .from(cartItemsTable)
        .innerJoin(productsTable, eq(cartItemsTable.productId, productsTable.id))
        .where(eq(cartItemsTable.customerId, customer.id));

      if (cartRows.length === 0) {
        res.status(400).json({ error: "Your cart is empty." });
        return;
      }

      // Validate stock and calculate subtotal server-side
      let subtotal = 0;
      for (const { item, product } of cartRows) {
        if (product.stock < item.quantity) {
          res.status(400).json({
            error: `Only ${product.stock} left in stock for ${product.name}.`,
          });
          return;
        }
        subtotal += parseFloat(product.sellingPrice) * item.quantity;
      }
      subtotal = Math.round(subtotal * 100) / 100;

      // Validate coupon server-side
      let appliedCouponCode: string | null = null;
      let discountAmount = 0;
      if (couponCode && String(couponCode).trim()) {
        const coupon = await getCouponByCode(String(couponCode));
        if (!coupon) {
          res.status(400).json({ error: `Invalid coupon code: ${couponCode}` });
          return;
        }
        const paidOrders = await db
          .select({ id: ordersTable.id })
          .from(ordersTable)
          .where(
            and(
              eq(ordersTable.customerId, customer.id),
              inArray(ordersTable.paymentStatus, [
                "paid",
                "partially_refunded",
                "refunded",
              ]),
            ),
          );
        const usedOrders = await db
          .select({ id: ordersTable.id })
          .from(ordersTable)
          .where(
            and(
              eq(ordersTable.couponCode, coupon.code),
              inArray(ordersTable.paymentStatus, [
                "paid",
                "partially_refunded",
                "refunded",
              ]),
            ),
          );
        const eligibleSubtotal = coupon.merchantId
          ? Math.round(cartRows.filter(({ product }) => product.merchantId === coupon.merchantId).reduce((sum, { item, product }) => sum + parseFloat(product.sellingPrice) * item.quantity, 0) * 100) / 100
          : subtotal;
        const check = computeCouponDiscount({
          coupon,
          subtotal: eligibleSubtotal,
          paidOrderCount: paidOrders.length,
          usageCount: usedOrders.length,
        });
        if (!check.valid) {
          res.status(400).json({ error: check.message || "Coupon cannot be applied." });
          return;
        }
        appliedCouponCode = coupon.code;
        discountAmount = check.discount;
      }

      const deliveryCharge = computeDeliveryCharge(normalizedMode, subtotal);
      const totalAmount = Math.max(
        1,
        Math.round((subtotal - discountAmount + deliveryCharge) * 100) / 100,
      );
      const amountInPaise = Math.round(totalAmount * 100);
      const orderNumber = generateOrderNumber();

      // Create Razorpay order (real test/live mode when keys exist, mock mode locally otherwise)
      const rzpOrder = await createRazorpayOrder({
        amountInPaise,
        receipt: orderNumber,
        notes: {
          orderNumber,
          deliveryMode: normalizedMode,
          customerId: String(customer.id),
        },
      });

      const allowedMethod =
        paymentMethod === "upi" ||
        paymentMethod === "card" ||
        paymentMethod === "wallet" ||
        paymentMethod === "netbanking"
          ? paymentMethod
          : "razorpay";

      const deliveryOtpCode =
        normalizedMode === "try_buy" ? generateDeliveryOtp() : null;

      const [order] = await db
        .insert(ordersTable)
        .values({
          orderNumber,
          customerId: customer.id,
          status: "pending",
          deliveryMode: normalizedMode,
          subtotalAmount: subtotal.toFixed(2),
          couponCode: appliedCouponCode,
          discountAmount: discountAmount.toFixed(2),
          deliveryCharge: deliveryCharge.toFixed(2),
          // Try & Buy fee is included upfront, then adjusted at settlement
          // if the customer keeps 1+ item (see executives checkout).
          trialFee: normalizedMode === "try_buy" ? deliveryCharge.toFixed(2) : "0",
          heldAmount: totalAmount.toFixed(2),
          totalAmount: totalAmount.toFixed(2),
          paymentMethod: allowedMethod,
          paymentStatus: "pending",
          razorpayOrderId: rzpOrder.id,
          deliveryOtpCode,
          addressId: resolvedAddressId,
          shippingAddress: resolvedAddress,
          dropLat: resolvedDropLat,
          dropLng: resolvedDropLng,
          specialRequirements: specialRequirements || null,
          merchantId: (() => { const ids = [...new Set(cartRows.map(({ product }) => product.merchantId).filter(Boolean))]; return ids.length === 1 ? ids[0] : null; })(),
        })
        .returning();

      for (const { item, product } of cartRows) {
        await db.insert(orderItemsTable).values({
          orderId: order!.id,
          productId: item.productId,
          quantity: item.quantity,
          priceAtSale: product.sellingPrice,
          color: product.color,
          size: item.size,
          itemStatus: "pending",
          merchantId: product.merchantId ?? null,
          ...(await commissionSnapshotForMerchant(product.merchantId)),
        });
      }

      const [user] = await db
        .select()
        .from(usersTable)
        .where(eq(usersTable.id, req.auth!.userId));

      const { keyId } = getRazorpayConfig();
      res.status(201).json({
        order: {
          id: order!.id,
          orderNumber: order!.orderNumber,
          deliveryMode: order!.deliveryMode,
          subtotalAmount: subtotal,
          couponCode: appliedCouponCode,
          discountAmount,
          deliveryCharge,
          totalAmount,
          paymentStatus: order!.paymentStatus,
        },
        razorpayOrder: rzpOrder,
        keyId: keyId || "rzp_test_mock_local",
        mode: rzpOrder.mode,
        prefill: {
          name: user?.name || "",
          email: user?.email?.includes("@whatsapp.fashion-xpress.com")
            ? ""
            : user?.email || "",
          contact: user?.phone || "",
        },
      });
    } catch (err: any) {
      console.error("POST /payments/create-order error:", err);
      res.status(500).json({ error: err.message || "Failed to initialize payment." });
    }
  },
);

// Helper: finalize a paid order (used by both /verify and webhook for idempotency)
async function finalizePaidOrder(params: {
  orderId: number;
  razorpayPaymentId: string;
  razorpaySignature?: string;
  paymentMethod?: string;
}) {
  const [order] = await db
    .select()
    .from(ordersTable)
    .where(eq(ordersTable.id, params.orderId));
  if (!order) return null;

  // Idempotent: already paid
  if (
    order.paymentStatus === "paid" ||
    order.paymentStatus === "partially_refunded" ||
    order.paymentStatus === "refunded"
  ) {
    return order;
  }

  const normalizedMethod =
    params.paymentMethod === "upi" ||
    params.paymentMethod === "card" ||
    params.paymentMethod === "wallet" ||
    params.paymentMethod === "netbanking"
      ? params.paymentMethod
      : order.paymentMethod;

  const [updated] = await db
    .update(ordersTable)
    .set({
      paymentStatus: "paid",
      status: "confirmed",
      paymentMethod: normalizedMethod,
      razorpayPaymentId: params.razorpayPaymentId,
      razorpaySignature: params.razorpaySignature ?? order.razorpaySignature,
    })
    .where(eq(ordersTable.id, order.id))
    .returning();

  // Decrement product stock
  const orderItems = await db
    .select()
    .from(orderItemsTable)
    .where(eq(orderItemsTable.orderId, order.id));

  for (const oi of orderItems) {
    const [prod] = await db
      .select()
      .from(productsTable)
      .where(eq(productsTable.id, oi.productId));
    if (prod) {
      await db
        .update(productsTable)
        .set({ stock: Math.max(0, prod.stock - oi.quantity) })
        .where(eq(productsTable.id, prod.id));
    }
  }

  // Clear customer's cart
  await db
    .delete(cartItemsTable)
    .where(eq(cartItemsTable.customerId, order.customerId));

  // If prepaid Try & Buy, create linked home visit booking so executive handles trial + refund
  const [customerUser] = await db
    .select({ user: usersTable })
    .from(usersTable)
    .innerJoin(
      (await import("@workspace/db")).customersTable,
      eq(
        usersTable.id,
        (await import("@workspace/db")).customersTable.userId,
      ),
    )
    .where(
      eq((await import("@workspace/db")).customersTable.id, order.customerId),
    );

  const user = customerUser?.user;
  let bookingId = updated!.bookingId;

  if (updated!.deliveryMode === "try_buy" && !bookingId) {
    const [booking] = await db
      .insert(bookingsTable)
      .values({
        bookingCode: generateBookingCode(),
        customerId: order.customerId,
        orderId: order.id,
        name: user?.name || "Customer",
        phone: user?.phone || "",
        email: user?.email || "not-provided@fashion-xpress.com",
        addressText: order.shippingAddress,
        gender: "not_specified",
        preferredDate: new Date().toISOString().split("T")[0]!,
        preferredTime: "Within 60 minutes (Try & Buy)",
        notes: `Prepaid Try & Buy Order ${order.orderNumber} (₹${order.totalAmount}). Returned items auto-refund after OTP verification.`,
        status: "confirmed",
      })
      .returning();

    bookingId = booking!.id;

    await db
      .update(ordersTable)
      .set({ bookingId })
      .where(eq(ordersTable.id, order.id));

    if (orderItems.length > 0) {
      await db.insert(bookingProductsTable).values(
        orderItems.map((oi) => ({
          bookingId: booking!.id,
          productId: oi.productId,
          status: "reserved" as const,
          priceAtSale: oi.priceAtSale,
          isRecommended: false,
        })),
      );
    }

    // Create initial prepaid invoice record linked to the booking
    await db
      .insert(invoicesTable)
      .values({
        bookingId: booking!.id,
        invoiceNumber: `INV-${order.orderNumber}`,
        subtotal: order.subtotalAmount || order.totalAmount,
        tax: "0.00",
        total: order.totalAmount,
        paymentMethod: normalizedMethod === "razorpay" ? "upi" : normalizedMethod,
        paymentStatus: "paid",
      })
      .onConflictDoNothing({ target: invoicesTable.bookingId });

    // Best-effort WhatsApp notification with Try & Buy delivery OTP
    if (user?.phone && updated!.deliveryOtpCode) {
      sendWhatsAppOtp(
        user.phone,
        updated!.deliveryOtpCode,
        "try_buy_delivery",
      ).catch(() => {});
    }
  }

  if (user) {
    const otpLine =
      updated!.deliveryMode === "try_buy" && updated!.deliveryOtpCode
        ? ` Share Trial OTP ${updated!.deliveryOtpCode} with your executive after trying on to lock your kept items and trigger instant auto-refund for returns.`
        : "";
    await notifyOnce(
      user.id,
      `Order ${order.orderNumber} confirmed`,
      `Payment of ₹${order.totalAmount} received via ${normalizedMethod.toUpperCase()}.${otpLine}`,
    );
  }

  // Alarm the merchant(s) whose pieces were ordered.
  const merchantIds = Array.from(new Set([
    ...orderItems.map((oi) => oi.merchantId),
    updated!.merchantId,
  ].filter((id): id is number => !!id)));
  if (merchantIds.length > 0) {
    await Promise.all(merchantIds.map((mid) => notifyOnce(
      mid,
      "🔔 New order placed",
      `Order ${order.orderNumber} (₹${order.totalAmount}) paid. Please verify the pieces and confirm so delivery can pick up.`,
    )));
  } else {
    await notifyAdmins("New order placed (no merchant)", `Order ${order.orderNumber} (₹${order.totalAmount}) paid but has no merchant. Please assign.`);
  }

  const [finalOrder] = await db
    .select()
    .from(ordersTable)
    .where(eq(ordersTable.id, order.id));
  return finalOrder;
}

// ── Step 2: Verify Razorpay payment signature ──────────────────────────────
router.post(
  "/payments/verify",
  requireAuth("customer", "admin"),
  async (req: AuthedRequest, res: Response): Promise<void> => {
    try {
      const {
        orderId,
        razorpayOrderId,
        razorpayPaymentId,
        razorpaySignature,
        paymentMethod,
      } = req.body || {};

      if (!orderId || !razorpayOrderId || !razorpayPaymentId || !razorpaySignature) {
        res.status(400).json({ error: "Missing Razorpay verification fields." });
        return;
      }

      const customer = await getOrCreateCustomer(req.auth!.userId);
      const [order] = await db
        .select()
        .from(ordersTable)
        .where(eq(ordersTable.id, Number(orderId)));

      if (!order || (order.customerId !== customer.id && req.auth!.role !== "admin")) {
        res.status(404).json({ error: "Order not found." });
        return;
      }

      if (order.razorpayOrderId !== razorpayOrderId) {
        res.status(400).json({ error: "Razorpay order mismatch." });
        return;
      }

      const valid = verifyRazorpaySignature({
        orderId: razorpayOrderId,
        paymentId: razorpayPaymentId,
        signature: razorpaySignature,
      });

      if (!valid) {
        await db
          .update(ordersTable)
          .set({ paymentStatus: "failed" })
          .where(eq(ordersTable.id, order.id));
        res.status(400).json({ error: "Payment signature verification failed." });
        return;
      }

      const finalized = await finalizePaidOrder({
        orderId: order.id,
        razorpayPaymentId,
        razorpaySignature,
        paymentMethod,
      });

      res.json({
        success: true,
        order: finalized,
        deliveryOtpCode:
          finalized?.deliveryMode === "try_buy" ? finalized.deliveryOtpCode : null,
      });
    } catch (err: any) {
      console.error("POST /payments/verify error:", err);
      res.status(500).json({ error: err.message || "Failed to verify payment." });
    }
  },
);

// ── Mark payment failed (called by client modal cancel/failure) ────────────
router.post(
  "/payments/orders/:id/mark-failed",
  requireAuth("customer", "admin"),
  async (req: AuthedRequest, res: Response): Promise<void> => {
    try {
      const orderId = Number(req.params.id);
      const customer = await getOrCreateCustomer(req.auth!.userId);
      const [order] = await db
        .select()
        .from(ordersTable)
        .where(eq(ordersTable.id, orderId));

      if (!order || (order.customerId !== customer.id && req.auth!.role !== "admin")) {
        res.status(404).json({ error: "Order not found." });
        return;
      }

      if (order.paymentStatus === "pending") {
        await db
          .update(ordersTable)
          .set({ paymentStatus: "failed" })
          .where(eq(ordersTable.id, order.id));
      }

      res.json({ success: true });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  },
);

// ── Retry payment on a failed/pending order ────────────────────────────────
router.post(
  "/payments/orders/:id/retry",
  requireAuth("customer", "admin"),
  async (req: AuthedRequest, res: Response): Promise<void> => {
    try {
      const orderId = Number(req.params.id);
      const customer = await getOrCreateCustomer(req.auth!.userId);
      const [order] = await db
        .select()
        .from(ordersTable)
        .where(eq(ordersTable.id, orderId));

      if (!order || (order.customerId !== customer.id && req.auth!.role !== "admin")) {
        res.status(404).json({ error: "Order not found." });
        return;
      }

      if (
        order.paymentStatus !== "pending" &&
        order.paymentStatus !== "failed"
      ) {
        res.status(400).json({ error: "Order is already paid or refunded." });
        return;
      }

      const amountInPaise = Math.round(parseFloat(order.totalAmount) * 100);
      const rzpOrder = await createRazorpayOrder({
        amountInPaise,
        receipt: `${order.orderNumber}-R`,
        notes: { orderNumber: order.orderNumber, retry: "true" },
      });

      await db
        .update(ordersTable)
        .set({
          razorpayOrderId: rzpOrder.id,
          paymentStatus: "pending",
        })
        .where(eq(ordersTable.id, order.id));

      const { keyId } = getRazorpayConfig();
      res.json({
        order: { ...order, razorpayOrderId: rzpOrder.id, totalAmount: parseFloat(order.totalAmount) },
        razorpayOrder: rzpOrder,
        keyId: keyId || "rzp_test_mock_local",
        mode: rzpOrder.mode,
      });
    } catch (err: any) {
      console.error("POST /payments/orders/:id/retry error:", err);
      res.status(500).json({ error: err.message || "Failed to retry payment." });
    }
  },
);

// ── Admin: Trigger full or partial Razorpay refund ─────────────────────────
router.post(
  "/payments/orders/:id/refund",
  requireAuth("admin"),
  async (req: AuthedRequest, res: Response): Promise<void> => {
    try {
      const orderId = Number(req.params.id);
      const { amount, reason } = req.body || {};
      const [order] = await db
        .select()
        .from(ordersTable)
        .where(eq(ordersTable.id, orderId));

      if (!order) {
        res.status(404).json({ error: "Order not found." });
        return;
      }
      if (!order.razorpayPaymentId) {
        res.status(400).json({ error: "Order has no captured online payment." });
        return;
      }

      const alreadyRefunded = parseFloat(order.refundAmount || "0");
      const paidTotal = parseFloat(order.totalAmount);
      const maxRefundable = Math.max(0, Math.round((paidTotal - alreadyRefunded) * 100) / 100);
      const refundAmt = amount !== undefined ? Math.min(Number(amount), maxRefundable) : maxRefundable;

      if (refundAmt <= 0) {
        res.status(400).json({ error: "No refundable balance remains on this order." });
        return;
      }

      const refund = await createRazorpayRefund({
        paymentId: order.razorpayPaymentId,
        amountInPaise: Math.round(refundAmt * 100),
        notes: { orderNumber: order.orderNumber, reason: String(reason || "Admin refund") },
      });

      const newRefundTotal = Math.round((alreadyRefunded + refundAmt) * 100) / 100;
      const isFull = newRefundTotal >= paidTotal - 0.01;

      const [updated] = await db
        .update(ordersTable)
        .set({
          refundId: refund.id,
          refundAmount: newRefundTotal.toFixed(2),
          refundStatus: refund.status === "processed" ? "processed" : "initiated",
          refundReason: reason || "Return / Cancellation refund",
          paymentStatus: isFull ? "refunded" : "partially_refunded",
        })
        .where(eq(ordersTable.id, order.id))
        .returning();

      res.json({ success: true, refund, order: updated });
    } catch (err: any) {
      console.error("POST /payments/orders/:id/refund error:", err);
      res.status(500).json({ error: err.message || "Refund failed." });
    }
  },
);

// ── Razorpay Webhook (raw-body HMAC verified) ──────────────────────────────
router.post("/payments/webhook", async (req: Request, res: Response): Promise<void> => {
  try {
    const signature = req.headers["x-razorpay-signature"] as string | undefined;
    const rawBody = (req as any).rawBody as Buffer | string | undefined;

    if (!rawBody || !verifyRazorpayWebhookSignature(rawBody, signature)) {
      res.status(400).json({ error: "Invalid webhook signature" });
      return;
    }

    const event = req.body;
    const eventType = event?.event;

    if (eventType === "payment.captured") {
      const entity = event?.payload?.payment?.entity;
      const rzpOrderId = entity?.order_id;
      if (rzpOrderId) {
        const [order] = await db
          .select()
          .from(ordersTable)
          .where(eq(ordersTable.razorpayOrderId, rzpOrderId));
        if (order) {
          await finalizePaidOrder({
            orderId: order.id,
            razorpayPaymentId: entity.id,
            paymentMethod: entity.method,
          });
        }
      }
    } else if (eventType === "payment.failed") {
      const entity = event?.payload?.payment?.entity;
      if (entity?.order_id) {
        await db
          .update(ordersTable)
          .set({ paymentStatus: "failed" })
          .where(
            and(
              eq(ordersTable.razorpayOrderId, entity.order_id),
              eq(ordersTable.paymentStatus, "pending"),
            ),
          );
      }
    } else if (eventType === "refund.processed") {
      const refundEntity = event?.payload?.refund?.entity;
      if (refundEntity?.id) {
        await db
          .update(ordersTable)
          .set({ refundStatus: "processed" })
          .where(eq(ordersTable.refundId, refundEntity.id));
      }
    } else if (eventType === "refund.failed") {
      const refundEntity = event?.payload?.refund?.entity;
      if (refundEntity?.id) {
        await db
          .update(ordersTable)
          .set({ refundStatus: "failed" })
          .where(eq(ordersTable.refundId, refundEntity.id));
      }
    }

    res.json({ received: true });
  } catch (err: any) {
    console.error("POST /payments/webhook error:", err);
    res.status(500).json({ error: "Webhook processing failed" });
  }
});

export default router;
