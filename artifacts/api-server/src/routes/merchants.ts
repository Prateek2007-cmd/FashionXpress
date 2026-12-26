import { Router, type IRouter, type Request, type Response } from "express";
import { eq, and } from "drizzle-orm";
import { db, usersTable, brandsTable, merchantPincodesTable, serviceablePincodesTable } from "@workspace/db";
import { requireAuth } from "../middlewares/auth.js";
import { hashPassword } from "../lib/auth.js";
import {
  getCommissionSettings, resolveMerchantCommissionRate, setMerchantCommissionRate,
  computeWeeklyPayouts,
} from "../lib/commission.js";

const router: IRouter = Router();

// Single default commission for new merchants (matches brands schema
// default). Existing brands keep their current rate; admin can set a
// different rate per merchant at creation or later in Brands & Commission.
export const DEFAULT_COMMISSION_RATE = "10.00";

export function parseCommissionRate(value: unknown): string | null {
  if (value === undefined || value === null || value === "") return DEFAULT_COMMISSION_RATE;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0 || n > 50) return null;
  return n.toFixed(2);
}

export async function createMerchantAccount(input: {
  name: string; email: string; phone?: string | null; password: string;
  commissionRate?: unknown; pincode?: string | null; address?: string | null;
}) {
  const cleanName = String(input.name || "").trim();
  const cleanEmail = String(input.email || "").trim().toLowerCase();
  const cleanPassword = String(input.password || "").trim();
  const cleanPhone = input.phone ? String(input.phone).trim() : null;
  const commissionRate = input.commissionRate === undefined || input.commissionRate === null || input.commissionRate === ""
    ? (await getCommissionSettings()).defaultCommissionRate.toFixed(2)
    : parseCommissionRate(input.commissionRate);
  if (!cleanName || !cleanEmail || !cleanPassword) {
    return { ok: false as const, status: 400, error: "Missing required fields" };
  }
  if (cleanPassword.length < 8) {
    return { ok: false as const, status: 400, error: "Password must be at least 8 characters" };
  }
  if (!commissionRate) {
    return { ok: false as const, status: 400, error: "Commission must be between 0 and 50%" };
  }
  const [existing] = await db.select().from(usersTable).where(eq(usersTable.email, cleanEmail));
  if (existing) {
    return { ok: false as const, status: 409, error: "An account with this email already exists" };
  }
  const passwordHash = await hashPassword(cleanPassword);
  const [user] = await db.insert(usersTable).values({
    name: cleanName, email: cleanEmail, phone: cleanPhone, passwordHash,
    role: "merchant", pincode: input.pincode || null, address: input.address || null,
    commissionRate,
  }).returning();
  try {
    const slug = cleanName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
    const [existingBrand] = await db.select().from(brandsTable).where(eq(brandsTable.slug, slug));
    if (!existingBrand) {
      await db.insert(brandsTable).values({ name: cleanName, slug, commissionRate });
    }
  } catch (err) { console.error("Auto brand sync error:", err); }
  try {
    const activePins = await db.select().from(serviceablePincodesTable).where(eq(serviceablePincodesTable.isActive, true));
    for (const pin of activePins) {
      await db.insert(merchantPincodesTable).values({ merchantId: user!.id, pincode: pin.pincode }).onConflictDoNothing?.();
    }
  } catch (err) { console.error("Auto pincode sync error:", err); }
  return { ok: true as const, user: user!, commissionRate };
}

router.get(
  "/merchants",
  requireAuth("admin"),
  async (_req: Request, res: Response): Promise<void> => {
    try {
      const merchants = await db
        .select()
        .from(usersTable)
        .where(eq(usersTable.role, "merchant"));

      res.json(await Promise.all(merchants.map(async (m) => ({
        id: m.id, name: m.name, phone: m.phone, email: m.email,
        isActive: m.isActive, createdAt: m.createdAt,
        commissionRate: await resolveMerchantCommissionRate(m),
      }))));
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  },
);

router.post(
  "/merchants",
  requireAuth("admin"),
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { name, email, phone, password, commissionRate, pincode, address } = req.body || {};
      const result = await createMerchantAccount({ name, email, phone, password, commissionRate, pincode, address });
      if (!result.ok) {
        res.status(result.status).json({ error: result.error });
        return;
      }
      const user = result.user;
      res.status(201).json({
        id: user.id, name: user.name, phone: user.phone, email: user.email,
        isActive: user.isActive, commissionRate: result.commissionRate, createdAt: user.createdAt,
      });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  },
);

router.patch(
  "/merchants/:id",
  requireAuth("admin"),
  async (req: Request, res: Response): Promise<void> => {
    try {
      const id = Number(req.params.id);
      const { name, email, phone, isActive, password, commissionRate } = req.body || {};

      const [merchant] = await db
        .select()
        .from(usersTable)
        .where(and(eq(usersTable.id, id), eq(usersTable.role, "merchant")));

      if (!merchant) {
        res.status(404).json({ error: "Merchant not found" });
        return;
      }

      if (password !== undefined && String(password).trim().length < 8) {
        res.status(400).json({ error: "Password must be at least 8 characters" });
        return;
      }
      if (commissionRate !== undefined) {
        const rate = Number(commissionRate);
        if (!Number.isFinite(rate) || rate < 0 || rate > 50) {
          res.status(400).json({ error: "Commission must be between 0 and 50%" });
          return;
        }
        // Future orders only: existing order items keep their snapshot rate.
        await setMerchantCommissionRate(id, rate);
      }
      await db
        .update(usersTable)
        .set({
          ...(name && { name }),
          ...(email && { email: String(email).toLowerCase() }),
          ...(phone && { phone }),
          ...(typeof isActive === "boolean" ? { isActive } : {}),
          ...(password ? { passwordHash: await hashPassword(String(password).trim()) } : {}),
        })
        .where(eq(usersTable.id, id));

      const [updated] = await db.select().from(usersTable).where(eq(usersTable.id, id));
      res.json({ success: true, commissionRate: updated ? await resolveMerchantCommissionRate(updated) : undefined });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  },
);

router.delete(
  "/merchants/:id",
  requireAuth("admin"),
  async (req: Request, res: Response): Promise<void> => {
    try {
      const id = Number(req.params.id);

      const [merchant] = await db
        .select()
        .from(usersTable)
        .where(and(eq(usersTable.id, id), eq(usersTable.role, "merchant")));

      if (!merchant) {
        res.status(404).json({ error: "Merchant not found" });
        return;
      }

      // Delete merchant pincodes & matching brand
      await db.delete(merchantPincodesTable).where(eq(merchantPincodesTable.merchantId, id));
      const slug = merchant.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
      await db.delete(brandsTable).where(eq(brandsTable.slug, slug));

      await db.delete(usersTable).where(eq(usersTable.id, id));
      res.json({ success: true });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  },
);


// ── Merchant portal: dashboard, profile, password, own coupons ───────────
async function merchantBrand(merchant: any) {
  const slug = merchant.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
  const [brand] = await db.select().from(brandsTable).where(eq(brandsTable.slug, slug));
  return brand ?? null;
}

router.get("/merchants/me/dashboard", requireAuth("merchant"), async (req: Request & { auth?: any }, res: Response): Promise<void> => {
  try {
    const { productsTable, orderItemsTable, ordersTable, couponsTable, notificationsTable, reviewsTable, customersTable } = await import("@workspace/db");
    const { desc, inArray } = await import("drizzle-orm");
    const { ensureTrialSchema } = await import("../lib/ensure-schema.js");
    await ensureTrialSchema();
    const merchantId = req.auth!.userId;
    const [merchant] = await db.select().from(usersTable).where(eq(usersTable.id, merchantId));
    if (!merchant) { res.status(404).json({ error: "Merchant not found" }); return; }
    const commissionRate = await resolveMerchantCommissionRate(merchant);
    const products = await db.select().from(productsTable).where(eq(productsTable.merchantId, merchantId));
    const productIds = products.map((p) => p.id);
    const items = productIds.length
      ? await db.select({ item: orderItemsTable, order: ordersTable }).from(orderItemsTable)
          .innerJoin(ordersTable, eq(orderItemsTable.orderId, ordersTable.id))
          .where(inArray(orderItemsTable.productId, productIds))
      : [];
    const couponCodes = [...new Set(items.map(({ order }) => order.couponCode).filter(Boolean))] as string[];
    const coupons = couponCodes.length ? await db.select().from(couponsTable).where(inArray(couponsTable.code, couponCodes)) : [];
    const couponByCode = new Map(coupons.map((c) => [c.code, c]));
    const productById = new Map(products.map((p) => [p.id, p]));
    const todayIst = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
    const istDay = (d: any) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date(d));
    type Agg = { order: any; gross: number; settledGross: number; keptItems: number; returnedItems: number; itemCount: number; snapCommission: number; snapPayable: number; snapCount: number; snapRates: Set<number> };
    const byOrder = new Map<number, Agg>();
    for (const { item, order } of items) {
      const gross = Number(item.priceAtSale) * item.quantity;
      const kept = item.itemStatus === "kept" || item.trialStatus === "kept";
      const returned = item.itemStatus === "returned" || item.trialStatus === "returned";
      const expressSettled = order.deliveryMode === "express" && ["delivered", "completed"].includes(order.status) && !returned;
      const agg = byOrder.get(order.id) ?? { order, gross: 0, settledGross: 0, keptItems: 0, returnedItems: 0, itemCount: 0, snapCommission: 0, snapPayable: 0, snapCount: 0, snapRates: new Set<number>() };
      agg.gross += gross; agg.itemCount += item.quantity;
      if (kept || expressSettled) { agg.settledGross += gross; agg.keptItems += item.quantity;
        if ((item as any).commissionAmount != null && (item as any).merchantPayableAmount != null) {
          agg.snapCommission += Number((item as any).commissionAmount);
          agg.snapPayable += Number((item as any).merchantPayableAmount);
          agg.snapCount += 1;
          if ((item as any).commissionRateSnapshot != null) agg.snapRates.add(Number((item as any).commissionRateSnapshot));
        } }
      if (returned) agg.returnedItems += item.quantity;
      byOrder.set(order.id, agg);
    }
    let salesKept = 0, merchantCouponDiscount = 0, commission = 0, payoutDueEstimate = 0, keptItems = 0, returnedItems = 0;
    const earnings = [...byOrder.values()].filter((a) => a.settledGross > 0).map((a) => {
      const coupon = a.order.couponCode ? couponByCode.get(a.order.couponCode) : null;
      const discount = coupon?.merchantId === merchantId && a.gross > 0
        ? Math.round(Number(a.order.discountAmount || 0) * (a.settledGross / a.gross) * 100) / 100 : 0;
      const taxable = Math.max(0, a.settledGross - discount);
      // Frozen snapshot amounts win; legacy orders estimate at current rate.
      const comm = a.snapCount > 0 ? Math.round(a.snapCommission * 100) / 100 : Math.round(taxable * commissionRate) / 100;
      const net = a.snapCount > 0 ? Math.round(a.snapPayable * 100) / 100 : Math.round((taxable - comm) * 100) / 100;
      salesKept += a.settledGross; merchantCouponDiscount += discount; commission += comm; payoutDueEstimate += net;
      keptItems += a.keptItems; returnedItems += a.returnedItems;
      return { orderId: a.order.id, orderNumber: a.order.orderNumber, date: a.order.createdAt, status: a.order.status, couponCode: a.order.couponCode, grossKept: a.settledGross, couponDiscount: discount, commission: comm, netPayout: net, commissionRates: [...a.snapRates] };
    }).sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    const all = [...byOrder.values()].sort((a, b) => new Date(b.order.createdAt).getTime() - new Date(a.order.createdAt).getTime());
    const perfMap = new Map(products.map((prod) => [prod.id, { productId: prod.id, name: prod.name, stock: prod.stock, price: Number(prod.sellingPrice), orderedQty: 0, keptQty: 0, returnedQty: 0, revenueKept: 0 }]));
    for (const { item, order } of items) {
      const perf = perfMap.get(item.productId); if (!perf) continue;
      const kept = item.itemStatus === "kept" || item.trialStatus === "kept" || (order.deliveryMode === "express" && ["delivered", "completed"].includes(order.status));
      const returned = item.itemStatus === "returned" || item.trialStatus === "returned";
      perf.orderedQty += item.quantity;
      if (kept && !returned) { perf.keptQty += item.quantity; perf.revenueKept += Number(item.priceAtSale) * item.quantity; }
      if (returned) perf.returnedQty += item.quantity;
    }
    const productPerformance = [...perfMap.values()].map((x) => ({ ...x, keepRate: x.orderedQty ? Math.round((x.keptQty / x.orderedQty) * 100) : 0 })).sort((a, b) => b.revenueKept - a.revenueKept);
    const reviewRows = productIds.length ? await db.select({ review: reviewsTable, customerName: usersTable.name }).from(reviewsTable)
      .innerJoin(customersTable, eq(reviewsTable.customerId, customersTable.id))
      .innerJoin(usersTable, eq(customersTable.userId, usersTable.id))
      .where(inArray(reviewsTable.productId, productIds)).orderBy(desc(reviewsTable.createdAt)).limit(50) : [];
    const reviews = reviewRows.map(({ review, customerName }) => ({ id: review.id, productId: review.productId, productName: productById.get(review.productId)?.name ?? "Product", customerName, rating: review.rating, comment: review.comment, createdAt: review.createdAt }));
    const notifications = await db.select().from(notificationsTable).where(eq(notificationsTable.userId, merchantId)).orderBy(desc(notificationsTable.createdAt)).limit(20);
    res.json({
      profile: { id: merchant.id, name: merchant.name, email: merchant.email, phone: merchant.phone, address: merchant.address, pincode: merchant.pincode, storeTimings: merchant.storeTimings, holidayMode: merchant.holidayMode },
      commissionRate,
      summary: {
        todayOrders: all.filter((a) => istDay(a.order.createdAt) === todayIst).length,
        pendingVerification: all.filter((a) => a.order.status === "merchant_verification").length,
        totalOrders: all.length, salesKept, merchantCouponDiscount, commission, payoutDueEstimate,
        keptItems, returnedItems, productCount: products.length,
        lowStockCount: products.filter((p) => p.stock <= 3).length,
        unreadNotifications: notifications.filter((n) => !n.isRead).length,
      },
      lowStock: products.filter((p) => p.stock <= 3).sort((a, b) => a.stock - b.stock).slice(0, 20)
        .map((p) => ({ id: p.id, name: p.name, stock: p.stock, sellingPrice: Number(p.sellingPrice), image: p.images?.[0] ?? null })),
      recentOrders: all.slice(0, 10).map((a) => ({ orderId: a.order.id, orderNumber: a.order.orderNumber, status: a.order.status, date: a.order.createdAt, itemCount: a.itemCount, gross: a.gross, settledGross: a.settledGross })),
      earnings,
      productPerformance,
      reviews,
      reviewSummary: { count: reviews.length, averageRating: reviews.length ? Math.round((reviews.reduce((a, r) => a + r.rating, 0) / reviews.length) * 10) / 10 : 0 },
      notifications,
    });
  } catch (err: any) { console.error("GET /merchants/me/dashboard", err); res.status(500).json({ error: "Failed to load merchant dashboard" }); }
});

router.get("/merchants/me/profile", requireAuth("merchant"), async (req: Request & { auth?: any }, res: Response): Promise<void> => {
  const { ensureTrialSchema } = await import("../lib/ensure-schema.js"); await ensureTrialSchema();
  const [m] = await db.select().from(usersTable).where(eq(usersTable.id, req.auth!.userId));
  if (!m) { res.status(404).json({ error: "Merchant not found" }); return; }
  const brand = await merchantBrand(m);
  res.json({ id: m.id, name: m.name, email: m.email, phone: m.phone, address: m.address, pincode: m.pincode, storeTimings: m.storeTimings, holidayMode: m.holidayMode, storeLat: m.storeLat ? Number(m.storeLat) : null, storeLng: m.storeLng ? Number(m.storeLng) : null, commissionRate: await resolveMerchantCommissionRate(m) });
});

router.patch("/merchants/me/profile", requireAuth("merchant"), async (req: Request & { auth?: any }, res: Response): Promise<void> => {
  try {
    const { ensureTrialSchema } = await import("../lib/ensure-schema.js"); await ensureTrialSchema();
    const { name, phone, address, pincode, storeTimings, holidayMode, storeLat, storeLng } = req.body || {};
    const latN = Number(storeLat), lngN = Number(storeLng);
    const hasStorePin = storeLat !== undefined && storeLng !== undefined && storeLat !== null && storeLng !== null && storeLat !== "" && storeLng !== "";
    if (hasStorePin && (!Number.isFinite(latN) || !Number.isFinite(lngN) || Math.abs(latN) > 90 || Math.abs(lngN) > 180)) { res.status(400).json({ error: "Invalid shop location pin" }); return; }
    if (name !== undefined && !String(name).trim()) { res.status(400).json({ error: "Store name is required" }); return; }
    if (phone && !/^[6-9]\d{9}$/.test(String(phone).replace(/\D/g, "").slice(-10))) { res.status(400).json({ error: "Enter a valid 10-digit mobile number" }); return; }
    if (pincode && !/^\d{6}$/.test(String(pincode).trim())) { res.status(400).json({ error: "Pincode must be 6 digits" }); return; }
    const [updated] = await db.update(usersTable).set({
      ...(name !== undefined ? { name: String(name).trim() } : {}),
      ...(phone !== undefined ? { phone: phone ? String(phone).replace(/\D/g, "").slice(-10) : null } : {}),
      ...(address !== undefined ? { address: address ? String(address).trim() : null } : {}),
      ...(pincode !== undefined ? { pincode: pincode ? String(pincode).trim() : null } : {}),
      ...(storeTimings !== undefined ? { storeTimings: storeTimings ? String(storeTimings).trim() : null } : {}),
      ...(typeof holidayMode === "boolean" ? { holidayMode } : {}),
      ...(storeLat !== undefined || storeLng !== undefined
        ? { storeLat: hasStorePin ? latN.toFixed(6) : null, storeLng: hasStorePin ? lngN.toFixed(6) : null }
        : {}),
    }).where(eq(usersTable.id, req.auth!.userId)).returning();
    res.json({ success: true, profile: { name: updated!.name, phone: updated!.phone, address: updated!.address, pincode: updated!.pincode, storeTimings: updated!.storeTimings, holidayMode: updated!.holidayMode, storeLat: updated!.storeLat ? Number(updated!.storeLat) : null, storeLng: updated!.storeLng ? Number(updated!.storeLng) : null } });
  } catch (err: any) { res.status(500).json({ error: err.message || "Could not update profile" }); }
});

router.post("/merchants/me/password", requireAuth("merchant"), async (req: Request & { auth?: any }, res: Response): Promise<void> => {
  const { currentPassword, newPassword } = req.body || {};
  if (!currentPassword || String(newPassword || "").length < 8) { res.status(400).json({ error: "New password must be at least 8 characters" }); return; }
  const [m] = await db.select().from(usersTable).where(eq(usersTable.id, req.auth!.userId));
  const { comparePassword } = await import("../lib/auth.js");
  if (!m || !(await comparePassword(String(currentPassword), m.passwordHash))) { res.status(401).json({ error: "Current password is incorrect" }); return; }
  await db.update(usersTable).set({ passwordHash: await hashPassword(String(newPassword)) }).where(eq(usersTable.id, m.id));
  res.json({ success: true });
});

router.get("/merchants/me/coupons", requireAuth("merchant"), async (req: Request & { auth?: any }, res: Response): Promise<void> => {
  const { couponsTable } = await import("@workspace/db");
  const { ensureDefaultCoupons } = await import("../lib/coupons.js"); await ensureDefaultCoupons();
  const { serializeCoupon } = await import("./coupons.js");
  const rows = await db.select().from(couponsTable).where(eq(couponsTable.merchantId, req.auth!.userId));
  res.json({ coupons: rows.sort((a, b) => b.id - a.id).map((c) => serializeCoupon(c)) });
});

router.post("/merchants/me/coupons", requireAuth("merchant"), async (req: Request & { auth?: any }, res: Response): Promise<void> => {
  try {
    const { couponsTable } = await import("@workspace/db");
    const { ensureDefaultCoupons } = await import("../lib/coupons.js"); await ensureDefaultCoupons();
    const { parseCouponInput, serializeCoupon } = await import("./coupons.js");
    const values = parseCouponInput({ ...req.body, isActive: false });
    const [created] = await db.insert(couponsTable).values({ ...values, merchantId: req.auth!.userId, approvalStatus: "pending", isActive: false } as any).returning();
    res.status(201).json(serializeCoupon(created!));
  } catch (err: any) {
    const duplicate = String(err?.message || "").toLowerCase().includes("unique");
    res.status(duplicate ? 409 : 400).json({ error: duplicate ? "A coupon with this code already exists" : err.message || "Could not create coupon" });
  }
});

router.patch("/merchants/me/coupons/:id", requireAuth("merchant"), async (req: Request & { auth?: any }, res: Response): Promise<void> => {
  try {
    const { couponsTable } = await import("@workspace/db");
    const { parseCouponInput, serializeCoupon } = await import("./coupons.js");
    const id = Number(req.params.id);
    // Editing sends coupon back for admin approval.
    const values = { ...parseCouponInput(req.body, true), approvalStatus: "pending", isActive: false };
    const [updated] = await db.update(couponsTable).set(values as any)
      .where(and(eq(couponsTable.id, id), eq(couponsTable.merchantId, req.auth!.userId))).returning();
    if (!updated) { res.status(404).json({ error: "Coupon not found" }); return; }
    res.json(serializeCoupon(updated));
  } catch (err: any) { res.status(400).json({ error: err.message || "Could not update coupon" }); }
});

router.delete("/merchants/me/coupons/:id", requireAuth("merchant"), async (req: Request & { auth?: any }, res: Response): Promise<void> => {
  const { couponsTable } = await import("@workspace/db");
  const [deleted] = await db.delete(couponsTable)
    .where(and(eq(couponsTable.id, Number(req.params.id)), eq(couponsTable.merchantId, req.auth!.userId))).returning();
  if (!deleted) { res.status(404).json({ error: "Coupon not found" }); return; }
  res.json({ ok: true });
});


router.get("/merchants/me/payouts", requireAuth("merchant"), async (req: Request & { auth?: any }, res: Response): Promise<void> => {
  try {
    const [merchant] = await db.select().from(usersTable).where(eq(usersTable.id, req.auth!.userId));
    if (!merchant) { res.status(404).json({ error: "Merchant not found" }); return; }
    res.json({
      commissionRate: await resolveMerchantCommissionRate(merchant),
      payouts: await computeWeeklyPayouts(req.auth!.userId),
    });
  } catch (err: any) { console.error("GET /merchants/me/payouts", err); res.status(500).json({ error: "Failed to load weekly payouts" }); }
});

router.get("/merchants/me/support", requireAuth("merchant"), async (req: Request & { auth?: any }, res: Response): Promise<void> => {
  const { supportTicketsTable } = await import("@workspace/db");
  const { desc } = await import("drizzle-orm");
  const { ensureTrialSchema } = await import("../lib/ensure-schema.js"); await ensureTrialSchema();
  const tickets = await db.select().from(supportTicketsTable).where(eq(supportTicketsTable.userId, req.auth!.userId)).orderBy(desc(supportTicketsTable.createdAt));
  res.json({ tickets });
});

router.post("/merchants/me/support", requireAuth("merchant"), async (req: Request & { auth?: any }, res: Response): Promise<void> => {
  try {
    const { supportTicketsTable, notificationsTable } = await import("@workspace/db");
    const { ensureTrialSchema } = await import("../lib/ensure-schema.js"); await ensureTrialSchema();
    const subject = String(req.body?.subject || "").trim();
    const message = String(req.body?.message || "").trim();
    if (subject.length < 3 || message.length < 5) { res.status(400).json({ error: "Subject and message are required" }); return; }
    const [ticket] = await db.insert(supportTicketsTable).values({ userId: req.auth!.userId, subject, message }).returning();
    const admins = await db.select().from(usersTable).where(eq(usersTable.role, "admin"));
    for (const admin of admins) {
      await db.insert(notificationsTable).values({ userId: admin.id, title: "Merchant support request", message: `${subject}: ${message}` }).catch(() => {});
    }
    res.status(201).json({ ticket });
  } catch (err: any) { res.status(500).json({ error: err.message || "Could not create support request" }); }
});

// ── Merchant: see bookings containing their products ──────────────────────
router.get(
  "/merchants/my-bookings",
  requireAuth("merchant"),
  async (req: Request & { auth?: any }, res: Response): Promise<void> => {
    try {
      const { db: database, bookingsTable, bookingProductsTable, productsTable, categoriesTable, brandsTable, customersTable, usersTable: ut } = await import("@workspace/db");
      const { eq, inArray, desc } = await import("drizzle-orm");

      const merchantId = req.auth!.userId;

      // Get all products belonging to this merchant
      const merchantProducts = await database
        .select({ id: productsTable.id, name: productsTable.name, images: productsTable.images, sellingPrice: productsTable.sellingPrice })
        .from(productsTable)
        .where(eq(productsTable.merchantId, merchantId));

      if (merchantProducts.length === 0) {
        res.json([]);
        return;
      }

      const productIds = merchantProducts.map(p => p.id);

      // Find booking_products that have those products
      const bookingProductRows = await database
        .select()
        .from(bookingProductsTable)
        .where(inArray(bookingProductsTable.productId, productIds));

      if (bookingProductRows.length === 0) {
        res.json([]);
        return;
      }

      const bookingIds = [...new Set(bookingProductRows.map(bp => bp.bookingId))];

      // Get those bookings
      const bookings = await database
        .select()
        .from(bookingsTable)
        .where(inArray(bookingsTable.id, bookingIds))
        .orderBy(desc(bookingsTable.createdAt));

      const productMap = new Map(merchantProducts.map(p => [p.id, p]));
      const bpMap = new Map<number, typeof bookingProductRows>();
      for (const bp of bookingProductRows) {
        if (!bpMap.has(bp.bookingId)) bpMap.set(bp.bookingId, []);
        bpMap.get(bp.bookingId)!.push(bp);
      }

      const result = bookings.map(b => ({
        id: b.id,
        bookingCode: b.bookingCode,
        status: b.status,
        name: b.name,
        phone: b.phone,
        email: b.email,
        addressText: b.addressText,
        preferredDate: b.preferredDate,
        preferredTime: b.preferredTime,
        createdAt: b.createdAt,
        // Only show THIS merchant's products from this booking
        myProducts: (bpMap.get(b.id) || [])
          .filter(bp => productIds.includes(bp.productId))
          .map(bp => ({
            id: bp.id,
            productId: bp.productId,
            status: bp.status,
            priceAtSale: bp.priceAtSale,
            product: productMap.get(bp.productId),
          })),
      }));

      res.json(result);
    } catch (err: any) {
      console.error("GET /merchants/my-bookings error:", err);
      res.status(500).json({ error: "Failed to fetch merchant bookings" });
    }
  }
);

export default router;
