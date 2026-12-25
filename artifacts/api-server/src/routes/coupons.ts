import { Router, type IRouter, type Request, type Response } from "express";
import { and, eq, inArray } from "drizzle-orm";
import { db, couponsTable, ordersTable } from "@workspace/db";
import { requireAuth, type AuthedRequest } from "../middlewares/auth.js";
import { getOrCreateCustomer } from "./customers.js";
import {
  ensureDefaultCoupons,
  getCouponByCode,
  computeCouponDiscount,
} from "../lib/coupons.js";

const router: IRouter = Router();

router.get("/coupons", async (_req: Request, res: Response): Promise<void> => {
  try {
    await ensureDefaultCoupons();
    const coupons = await db
      .select()
      .from(couponsTable)
      .where(eq(couponsTable.isActive, true));

    const now = Date.now();
    const active = coupons
      .filter((c) => !c.expiresAt || new Date(c.expiresAt).getTime() >= now)
      .map((c) => ({
        id: c.id,
        code: c.code,
        title: c.title,
        savings:
          c.description ||
          (c.discountType === "flat"
            ? `Save ₹${Number(c.discountValue)} off with this code`
            : `Save ${Number(c.discountValue)}% with this code`),
        discountType: c.discountType,
        discountValue: Number(c.discountValue),
        maxDiscount: c.maxDiscount ? Number(c.maxDiscount) : null,
        minOrder: Number(c.minOrder),
        isFirstOrderOnly: c.isFirstOrderOnly,
        maxOrdersForUser: c.maxOrdersForUser,
        terms: c.terms || [],
      }));

    res.json(active);
  } catch (err: any) {
    console.error("GET /coupons error:", err);
    res.status(500).json({ error: "Failed to load coupons" });
  }
});

router.post(
  "/coupons/validate",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const code = String(req.body?.code || "").trim().toUpperCase();
      const subtotal = Number(req.body?.subtotal || 0);

      if (!code) {
        res.status(400).json({ error: "Coupon code is required" });
        return;
      }

      const coupon = await getCouponByCode(code);
      if (!coupon) {
        res.status(404).json({ error: "Invalid coupon code" });
        return;
      }

      let paidOrderCount = 0;
      // Optional auth check: inspect Authorization header if present
      const authHeader = req.headers.authorization;
      if (authHeader?.startsWith("Bearer ")) {
        try {
          const { verifyToken } = await import("../lib/auth.js");
          const payload = verifyToken(authHeader.slice(7));
          if (payload?.userId) {
            const customer = await getOrCreateCustomer(payload.userId);
            const pastOrders = await db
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
            paidOrderCount = pastOrders.length;
          }
        } catch {
          // Ignore invalid optional token during coupon preview
        }
      }

      const check = computeCouponDiscount({ coupon, subtotal, paidOrderCount });
      if (!check.valid) {
        res.status(400).json({ error: check.message || "Coupon cannot be applied" });
        return;
      }

      res.json({
        valid: true,
        code: coupon.code,
        discount: check.discount,
        title: coupon.title,
        savings: coupon.description || `Save ₹${check.discount}`,
        minOrder: Number(coupon.minOrder),
      });
    } catch (err: any) {
      console.error("POST /coupons/validate error:", err);
      res.status(500).json({ error: "Failed to validate coupon" });
    }
  },
);

router.post(
  "/coupons",
  requireAuth("admin"),
  async (req: AuthedRequest, res: Response): Promise<void> => {
    try {
      const {
        code,
        title,
        description,
        discountType,
        discountValue,
        maxDiscount,
        minOrder,
        maxOrdersForUser,
        terms,
        isActive,
      } = req.body;
      if (!code || !title || !discountType || discountValue === undefined) {
        res.status(400).json({ error: "Missing required coupon fields" });
        return;
      }
      const [created] = await db
        .insert(couponsTable)
        .values({
          code: String(code).trim().toUpperCase(),
          title: String(title),
          description: description || null,
          discountType: discountType === "percent" ? "percent" : "flat",
          discountValue: Number(discountValue).toFixed(2),
          maxDiscount: maxDiscount ? Number(maxDiscount).toFixed(2) : null,
          minOrder: Number(minOrder || 0).toFixed(2),
          isFirstOrderOnly: Boolean(maxOrdersForUser && Number(maxOrdersForUser) > 0),
          maxOrdersForUser: maxOrdersForUser ? Number(maxOrdersForUser) : null,
          terms: Array.isArray(terms) ? terms : [],
          isActive: isActive !== false,
        })
        .returning();

      res.status(201).json(created);
    } catch (err: any) {
      res.status(400).json({ error: err.message || "Could not create coupon" });
    }
  },
);

export default router;
