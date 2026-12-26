import { Router, type IRouter, type Request, type Response } from "express";
import { and, eq, inArray } from "drizzle-orm";
import { db, couponsTable, ordersTable, productsTable } from "@workspace/db";
import { requireAuth, type AuthedRequest } from "../middlewares/auth.js";
import { getOrCreateCustomer } from "./customers.js";
import {
  ensureDefaultCoupons,
  getCouponByCode,
  computeCouponDiscount,
} from "../lib/coupons.js";

const router: IRouter = Router();

type CouponRow = typeof couponsTable.$inferSelect;

export function serializeCoupon(c: CouponRow, usedCount = 0) {
  return {
    id: c.id,
    code: c.code,
    title: c.title,
    description: c.description,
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
    usageLimit: c.usageLimit,
    usedCount,
    terms: c.terms || [],
    merchantId: c.merchantId ?? null,
    approvalStatus: c.approvalStatus ?? "approved",
    isActive: c.isActive,
    expiresAt: c.expiresAt,
    createdAt: c.createdAt,
  };
}

async function couponUsageCounts(): Promise<Map<string, number>> {
  const rows = await db
    .select({ couponCode: ordersTable.couponCode })
    .from(ordersTable)
    .where(
      inArray(ordersTable.paymentStatus, [
        "paid",
        "partially_refunded",
        "refunded",
      ]),
    );
  const counts = new Map<string, number>();
  for (const row of rows) {
    if (!row.couponCode) continue;
    counts.set(row.couponCode, (counts.get(row.couponCode) || 0) + 1);
  }
  return counts;
}

export function parseCouponInput(body: any, partial = false) {
  const out: Record<string, any> = {};
  const has = (key: string) => body?.[key] !== undefined;
  if (!partial || has("code")) {
    const code = String(body?.code || "").trim().toUpperCase();
    if (!/^[A-Z0-9_-]{3,32}$/.test(code)) throw new Error("Coupon code must be 3–32 letters, numbers, - or _");
    out.code = code;
  }
  if (!partial || has("title")) {
    const title = String(body?.title || "").trim();
    if (!title) throw new Error("Coupon title is required");
    out.title = title;
  }
  if (has("description")) out.description = body.description ? String(body.description).trim() : null;
  if (!partial || has("discountType")) {
    if (!["flat", "percent"].includes(body?.discountType)) throw new Error("Discount type must be flat or percent");
    out.discountType = body.discountType;
  }
  if (!partial || has("discountValue")) {
    const value = Number(body?.discountValue);
    if (!Number.isFinite(value) || value <= 0) throw new Error("Discount value must be greater than 0");
    if ((out.discountType || body?.discountType) === "percent" && value > 100) throw new Error("Percent discount cannot exceed 100");
    out.discountValue = value.toFixed(2);
  }
  for (const [key, column] of [["maxDiscount", "maxDiscount"], ["minOrder", "minOrder"]] as const) {
    if (has(key)) {
      if (body[key] === null || body[key] === "") {
        out[column] = key === "minOrder" ? "0.00" : null;
      } else {
        const value = Number(body[key]);
        if (!Number.isFinite(value) || value < 0) throw new Error(`${key} cannot be negative`);
        out[column] = value.toFixed(2);
      }
    } else if (!partial && key === "minOrder") out[column] = "0.00";
  }
  for (const key of ["maxOrdersForUser", "usageLimit"] as const) {
    if (has(key)) {
      if (body[key] === null || body[key] === "") out[key] = null;
      else {
        const value = Number(body[key]);
        if (!Number.isInteger(value) || value <= 0) throw new Error(`${key} must be a positive whole number`);
        out[key] = value;
      }
    }
  }
  if (has("maxOrdersForUser") || !partial) {
    out.isFirstOrderOnly = Boolean(out.maxOrdersForUser);
  }
  if (has("terms")) {
    out.terms = Array.isArray(body.terms)
      ? body.terms.map((t: any) => String(t).trim()).filter(Boolean)
      : String(body.terms || "").split("\n").map((t: string) => t.trim()).filter(Boolean);
  } else if (!partial) out.terms = [];
  if (has("isActive")) out.isActive = body.isActive !== false;
  else if (!partial) out.isActive = true;
  if (has("expiresAt")) {
    if (!body.expiresAt) out.expiresAt = null;
    else {
      const date = new Date(body.expiresAt);
      if (Number.isNaN(date.getTime())) throw new Error("Expiry date is invalid");
      out.expiresAt = date;
    }
  }
  return out;
}

router.get("/coupons", async (_req: Request, res: Response): Promise<void> => {
  try {
    await ensureDefaultCoupons();
    const coupons = await db
      .select()
      .from(couponsTable)
      .where(and(eq(couponsTable.isActive, true), eq(couponsTable.approvalStatus, "approved")));

    const now = Date.now();
    const usage = await couponUsageCounts();
    const active = coupons
      .filter((c) => !c.expiresAt || new Date(c.expiresAt).getTime() >= now)
      .filter((c) => !c.usageLimit || (usage.get(c.code) || 0) < c.usageLimit)
      .map((c) => serializeCoupon(c, usage.get(c.code) || 0));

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

      // Merchant coupons only discount that merchant's items.
      let eligibleSubtotal = subtotal;
      if (coupon.merchantId) {
        const items = Array.isArray(req.body?.items) ? req.body.items : [];
        eligibleSubtotal = 0;
        for (const item of items) {
          const productId = Number(item?.productId ?? item?.id);
          const quantity = Math.max(1, Number(item?.quantity || 1));
          if (!Number.isInteger(productId)) continue;
          const [product] = await db.select().from(productsTable).where(eq(productsTable.id, productId));
          if (product && product.merchantId === coupon.merchantId) {
            eligibleSubtotal += Number(product.sellingPrice) * quantity;
          }
        }
        eligibleSubtotal = Math.round(eligibleSubtotal * 100) / 100;
      }
      const usage = await couponUsageCounts();
      const check = computeCouponDiscount({
        coupon,
        subtotal: eligibleSubtotal,
        paidOrderCount,
        usageCount: usage.get(coupon.code) || 0,
      });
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
        merchantId: coupon.merchantId ?? null,
        eligibleSubtotal,
      });
    } catch (err: any) {
      console.error("POST /coupons/validate error:", err);
      res.status(500).json({ error: "Failed to validate coupon" });
    }
  },
);

router.get(
  "/admin/coupons",
  requireAuth("admin"),
  async (_req: AuthedRequest, res: Response): Promise<void> => {
    try {
      await ensureDefaultCoupons();
      const [coupons, usage] = await Promise.all([
        db.select().from(couponsTable),
        couponUsageCounts(),
      ]);
      coupons.sort((a, b) => b.id - a.id);
      res.json({ coupons: coupons.map((c) => serializeCoupon(c, usage.get(c.code) || 0)) });
    } catch (err: any) {
      console.error("GET /admin/coupons error:", err);
      res.status(500).json({ error: "Failed to load coupons" });
    }
  },
);

router.post(
  "/coupons",
  requireAuth("admin"),
  async (req: AuthedRequest, res: Response): Promise<void> => {
    try {
      await ensureDefaultCoupons();
      const values = parseCouponInput(req.body);
      const [created] = await db
        .insert(couponsTable)
        .values(values as any)
        .returning();
      res.status(201).json(serializeCoupon(created));
    } catch (err: any) {
      const duplicate = String(err?.message || "").toLowerCase().includes("unique");
      res.status(duplicate ? 409 : 400).json({
        error: duplicate ? "A coupon with this code already exists" : err.message || "Could not create coupon",
      });
    }
  },
);

router.patch(
  "/coupons/:id",
  requireAuth("admin"),
  async (req: AuthedRequest, res: Response): Promise<void> => {
    try {
      await ensureDefaultCoupons();
      const id = Number(req.params.id);
      if (!Number.isInteger(id)) {
        res.status(400).json({ error: "Invalid coupon id" });
        return;
      }
      const values = parseCouponInput(req.body, true);
      if (["pending", "approved", "rejected"].includes(req.body?.approvalStatus)) {
        values.approvalStatus = req.body.approvalStatus;
        if (req.body.approvalStatus === "approved" && req.body.isActive === undefined) values.isActive = true;
        if (req.body.approvalStatus !== "approved") values.isActive = false;
      }
      if (Object.keys(values).length === 0) {
        res.status(400).json({ error: "Nothing to update" });
        return;
      }
      const [updated] = await db
        .update(couponsTable)
        .set(values as any)
        .where(eq(couponsTable.id, id))
        .returning();
      if (!updated) {
        res.status(404).json({ error: "Coupon not found" });
        return;
      }
      const usage = await couponUsageCounts();
      res.json(serializeCoupon(updated, usage.get(updated.code) || 0));
    } catch (err: any) {
      const duplicate = String(err?.message || "").toLowerCase().includes("unique");
      res.status(duplicate ? 409 : 400).json({
        error: duplicate ? "A coupon with this code already exists" : err.message || "Could not update coupon",
      });
    }
  },
);

router.delete(
  "/coupons/:id",
  requireAuth("admin"),
  async (req: AuthedRequest, res: Response): Promise<void> => {
    try {
      await ensureDefaultCoupons();
      const id = Number(req.params.id);
      if (!Number.isInteger(id)) {
        res.status(400).json({ error: "Invalid coupon id" });
        return;
      }
      const [deleted] = await db
        .delete(couponsTable)
        .where(eq(couponsTable.id, id))
        .returning();
      if (!deleted) {
        res.status(404).json({ error: "Coupon not found" });
        return;
      }
      res.json({ ok: true, id: deleted.id, code: deleted.code });
    } catch (err: any) {
      res.status(400).json({ error: err.message || "Could not delete coupon" });
    }
  },
);

export default router;
