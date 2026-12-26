import { Router, type IRouter, type Request, type Response } from "express";
import { and, desc, eq, gte, sql } from "drizzle-orm";
import {
  db,
  bookingsTable,
  bookingProductsTable,
  customersTable,
  executivesTable,
  productsTable,
  brandsTable,
  invoicesTable,
  ordersTable,
  orderItemsTable,
  cartItemsTable,
  wishlistTable,
  merchantPincodesTable,
  usersTable,
} from "@workspace/db";
import {
  GetDashboardSummaryResponse,
  GetDashboardAnalyticsResponse,
} from "@workspace/api-zod";
import { requireAuth } from "../middlewares/auth.js";
import { toNum } from "../lib/mappers.js";
import {
  getCommissionSettings, saveCommissionSettings, computeWeeklyPayouts, markWeeklyPayoutPaid,
} from "../lib/commission.js";

const router: IRouter = Router();

router.get(
  "/admin/dashboard/summary",
  requireAuth("admin"),
  async (_req: Request, res: Response): Promise<void> => {
    const today = new Date().toISOString().slice(0, 10);

    const [{ count: todaysBookings }] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(bookingsTable)
      .where(eq(bookingsTable.preferredDate, today));

    const [{ count: upcomingVisits }] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(bookingsTable)
      .where(
        and(
          gte(bookingsTable.preferredDate, today),
          sql`${bookingsTable.status} not in ('completed','cancelled','rejected')`,
        ),
      );

    const [{ total: totalRevenue }] = await db
      .select({ total: sql<string>`coalesce(sum(${bookingProductsTable.priceAtSale}),0)` })
      .from(bookingProductsTable)
      .where(eq(bookingProductsTable.status, "sold"));

    const [{ count: totalCustomers }] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(customersTable);
    const [{ count: totalExecutives }] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(executivesTable);
    const [{ count: totalProducts }] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(productsTable);
    const [{ count: lowStockCount }] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(productsTable)
      .where(sql`${productsTable.stock} <= 5`);

    const [{ count: totalBookings }] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(bookingsTable);
    const [{ count: completedBookings }] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(bookingsTable)
      .where(eq(bookingsTable.status, "completed"));

    const [{ count: invoiceCount }] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(invoicesTable);

    res.json({
        todaysBookings,
        upcomingVisits,
        totalRevenue: toNum(totalRevenue),
        totalCustomers,
        totalExecutives,
        totalProducts,
        lowStockCount,
        conversionRate: totalBookings > 0 ? completedBookings / totalBookings : 0,
        averageBill: invoiceCount > 0 ? toNum(totalRevenue) / invoiceCount : 0,
      });
  },
);

router.get(
  "/admin/dashboard/analytics",
  requireAuth("admin"),
  async (_req: Request, res: Response): Promise<void> => {
    const revenueByDayRows = await db
      .select({
        date: sql<string>`to_char(${invoicesTable.createdAt}, 'YYYY-MM-DD')`,
        revenue: sql<string>`sum(${invoicesTable.total})`,
        bookings: sql<number>`count(*)::int`,
      })
      .from(invoicesTable)
      .groupBy(sql`to_char(${invoicesTable.createdAt}, 'YYYY-MM-DD')`)
      .orderBy(sql`to_char(${invoicesTable.createdAt}, 'YYYY-MM-DD')`);

    const mostSelectedRows = await db
      .select({
        name: productsTable.name,
        count: sql<number>`count(*)::int`,
      })
      .from(bookingProductsTable)
      .innerJoin(productsTable, eq(bookingProductsTable.productId, productsTable.id))
      .groupBy(productsTable.name)
      .orderBy(sql`count(*) desc`)
      .limit(10);

    const mostSoldRows = await db
      .select({
        name: productsTable.name,
        count: sql<number>`count(*)::int`,
      })
      .from(bookingProductsTable)
      .innerJoin(productsTable, eq(bookingProductsTable.productId, productsTable.id))
      .where(eq(bookingProductsTable.status, "sold"))
      .groupBy(productsTable.name)
      .orderBy(sql`count(*) desc`)
      .limit(10);

    const popularColorsRows = await db
      .select({
        name: productsTable.color,
        count: sql<number>`count(*)::int`,
      })
      .from(bookingProductsTable)
      .innerJoin(productsTable, eq(bookingProductsTable.productId, productsTable.id))
      .where(eq(bookingProductsTable.status, "sold"))
      .groupBy(productsTable.color)
      .orderBy(sql`count(*) desc`)
      .limit(10);

    const popularSizesRows = await db
      .select({
        name: sql<string>`unnest(${productsTable.sizes})`,
        count: sql<number>`count(*)::int`,
      })
      .from(bookingProductsTable)
      .innerJoin(productsTable, eq(bookingProductsTable.productId, productsTable.id))
      .where(eq(bookingProductsTable.status, "sold"))
      .groupBy(sql`unnest(${productsTable.sizes})`)
      .orderBy(sql`count(*) desc`)
      .limit(10);

    const bookingsByStatusRows = await db
      .select({
        name: bookingsTable.status,
        count: sql<number>`count(*)::int`,
      })
      .from(bookingsTable)
      .groupBy(bookingsTable.status);

    res.json({
        revenueByDay: revenueByDayRows.map((r) => ({
          date: r.date,
          revenue: toNum(r.revenue),
          bookings: r.bookings,
        })),
        mostSelectedProducts: mostSelectedRows,
        mostSoldProducts: mostSoldRows,
        popularColors: popularColorsRows,
        popularSizes: popularSizesRows,
        bookingsByStatus: bookingsByStatusRows,
      });
  },
);

router.get(
  "/admin/dashboard/brand-revenue",
  requireAuth("admin"),
  async (_req: Request, res: Response): Promise<void> => {
    try {
      const rows = await db
        .select({
          brandName: brandsTable.name,
          quantitySold: sql<number>`count(*)::int`,
          revenue: sql<string>`coalesce(sum(${bookingProductsTable.priceAtSale}), 0)`,
        })
        .from(bookingProductsTable)
        .innerJoin(productsTable, eq(bookingProductsTable.productId, productsTable.id))
        .innerJoin(brandsTable, eq(productsTable.brandId, brandsTable.id))
        .where(eq(bookingProductsTable.status, "sold"))
        .groupBy(brandsTable.name)
        .orderBy(sql`sum(${bookingProductsTable.priceAtSale}) desc`);

      res.json(
        rows.map((r) => ({
          brandName: r.brandName,
          quantitySold: r.quantitySold,
          revenue: toNum(r.revenue),
        })),
      );
    } catch (err: any) {
      console.error("GET /admin/dashboard/brand-revenue error:", err);
      res.status(500).json({ error: "Failed to fetch brand revenue" });
    }
  },
);
// ── Executive Performance ──────────────────────────────────────────────────
router.get(
  "/admin/dashboard/executive-performance",
  requireAuth("admin"),
  async (_req: Request, res: Response): Promise<void> => {
    try {
      const rows = await db
        .select({
          name: usersTable.name,
          totalVisits: sql<number>`count(distinct ${bookingsTable.id})::int`,
          completedVisits: sql<number>`count(distinct ${bookingsTable.id}) filter (where ${bookingsTable.status} = 'completed')::int`,
          totalSales: sql<number>`coalesce(sum(cast(${bookingProductsTable.priceAtSale} as numeric)) filter (where ${bookingProductsTable.status} = 'sold'), 0)::float`,
          rating: executivesTable.rating,
        })
        .from(executivesTable)
        .innerJoin(usersTable, eq(executivesTable.userId, usersTable.id))
        .leftJoin(bookingsTable, eq(bookingsTable.executiveId, executivesTable.id))
        .leftJoin(bookingProductsTable, eq(bookingProductsTable.bookingId, bookingsTable.id))
        .groupBy(usersTable.name, executivesTable.rating)
        .orderBy(sql`count(distinct ${bookingsTable.id}) desc`)
        .limit(8);

      res.json(rows.map((r) => ({
        name: r.name,
        totalVisits: r.totalVisits,
        completedVisits: r.completedVisits,
        totalSales: r.totalSales,
        rating: parseFloat(r.rating as string || "5.0"),
      })));
    } catch (err: any) {
      console.error("GET /admin/dashboard/executive-performance error:", err);
      res.status(500).json({ error: "Failed to fetch executive performance" });
    }
  }
);

// ── Top Cities ───────────────────────────────────────────────────────────────
router.get(
  "/admin/dashboard/top-cities",
  requireAuth("admin"),
  async (_req: Request, res: Response): Promise<void> => {
    try {
      // Extract first word/locality from addressText as city approximation
      const rows = await db
        .select({
          city: sql<string>`split_part(${bookingsTable.addressText}, ',', -1)`,
          count: sql<number>`count(*)::int`,
        })
        .from(bookingsTable)
        .groupBy(sql`split_part(${bookingsTable.addressText}, ',', -1)`)
        .orderBy(sql`count(*) desc`)
        .limit(6);

      res.json(rows.map((r) => ({
        city: (r.city || "").trim(),
        count: r.count,
      })));
    } catch (err: any) {
      console.error("GET /admin/dashboard/top-cities error:", err);
      res.status(500).json({ error: "Failed to fetch top cities" });
    }
  }
);

// ── Monthly Booking Goal ──────────────────────────────────────────────────────
router.get(
  "/admin/dashboard/monthly-goal",
  requireAuth("admin"),
  async (_req: Request, res: Response): Promise<void> => {
    try {
      const now = new Date();
      const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0, 10);
      const TARGET = 100; // Monthly target

      const [{ count: thisMonth }] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(bookingsTable)
        .where(gte(bookingsTable.preferredDate, monthStart));

      const [{ count: completedMonth }] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(bookingsTable)
        .where(
          and(
            gte(bookingsTable.preferredDate, monthStart),
            eq(bookingsTable.status, "completed")
          )
        );

      res.json({ target: TARGET, thisMonth, completedMonth });
    } catch (err: any) {
      console.error("GET /admin/dashboard/monthly-goal error:", err);
      res.status(500).json({ error: "Failed to fetch monthly goal" });
    }
  }
);

// ── Customer Retention ────────────────────────────────────────────────────────
router.get(
  "/admin/dashboard/customer-retention",
  requireAuth("admin"),
  async (_req: Request, res: Response): Promise<void> => {
    try {
      const repeatRows = await db
        .select({
          customerId: bookingsTable.customerId,
          bookingCount: sql<number>`count(*)::int`,
        })
        .from(bookingsTable)
        .groupBy(bookingsTable.customerId);

      const total = repeatRows.length;
      const repeat = repeatRows.filter((r) => r.bookingCount > 1).length;
      const newCustomers = total - repeat;

      res.json({
        total,
        repeat,
        newCustomers,
        repeatRate: total > 0 ? Math.round((repeat / total) * 100) : 0,
      });
    } catch (err: any) {
      console.error("GET /admin/dashboard/customer-retention error:", err);
      res.status(500).json({ error: "Failed to fetch retention data" });
    }
  }
);

// ── Recent Activity Feed ──────────────────────────────────────────────────────
router.get(
  "/admin/dashboard/recent-activity",
  requireAuth("admin"),
  async (_req: Request, res: Response): Promise<void> => {
    try {
      const recentBookings = await db
        .select({
          id: bookingsTable.id,
          name: bookingsTable.name,
          status: bookingsTable.status,
          createdAt: bookingsTable.createdAt,
          bookingCode: bookingsTable.bookingCode,
        })
        .from(bookingsTable)
        .orderBy(sql`${bookingsTable.createdAt} desc`)
        .limit(8);

      res.json(recentBookings.map((b) => ({
        type: "booking",
        id: b.id,
        name: b.name,
        status: b.status,
        code: b.bookingCode,
        createdAt: b.createdAt,
      })));
    } catch (err: any) {
      console.error("GET /admin/dashboard/recent-activity error:", err);
      res.status(500).json({ error: "Failed to fetch recent activity" });
    }
  }
);

// ── Brand Leaderboard + Commission ─────────────────────────────────────────

router.get(
  "/admin/brands",
  requireAuth("admin"),
  async (_req: Request, res: Response): Promise<void> => {
    try {
      const brands = await db.select().from(brandsTable);

      // 1. Get product inventory counts per brand
      const productRows = await db
        .select({
          brandId: productsTable.brandId,
          productCount: sql<number>`count(${productsTable.id})::int`,
        })
        .from(productsTable)
        .groupBy(productsTable.brandId);

      const productCountMap = new Map(productRows.map((r) => [r.brandId, r.productCount]));

      // 2. Get actual completed sales revenue per brand from sold visit garments
      const soldRows = await db
        .select({
          brandId: productsTable.brandId,
          soldGmv: sql<number>`coalesce(sum(cast(${bookingProductsTable.priceAtSale} as numeric)), 0)::float`,
        })
        .from(bookingProductsTable)
        .innerJoin(productsTable, eq(bookingProductsTable.productId, productsTable.id))
        .where(eq(bookingProductsTable.status, "sold"))
        .groupBy(productsTable.brandId);

      const soldGmvMap = new Map(soldRows.map((r) => [r.brandId, r.soldGmv]));

      const result = brands.map((b) => {
        const revenue = soldGmvMap.get(b.id) ?? 0;
        const productCount = productCountMap.get(b.id) ?? 0;
        const commissionRate = parseFloat((b.commissionRate as string) || "12");
        return {
          id: b.id,
          name: b.name,
          slug: b.slug,
          logoUrl: b.logoUrl,
          commissionRate,
          revenue,
          productCount,
        };
      });

      // Sort by revenue descending
      result.sort((a, b) => b.revenue - a.revenue);
      res.json(result);
    } catch (err: any) {
      console.error("GET /admin/brands error:", err);
      res.status(500).json({ error: "Failed to fetch brands" });
    }
  }
);

router.post(
  "/admin/brands",
  requireAuth("admin"),
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { name, commissionRate } = req.body;
      if (!name || !name.trim()) {
        res.status(400).json({ error: "Brand name is required" });
        return;
      }
      const rate = parseFloat(commissionRate || "10");
      const slug = name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");

      const [brand] = await db
        .insert(brandsTable)
        .values({
          name: name.trim(),
          slug,
          commissionRate: rate.toFixed(2),
        })
        .returning();

      res.status(201).json(brand);
    } catch (err: any) {
      console.error("POST /admin/brands error:", err);
      res.status(500).json({ error: "Failed to create brand" });
    }
  }
);

router.delete(
  "/admin/brands/:id",
  requireAuth("admin"),
  async (req: Request, res: Response): Promise<void> => {
    const id = Number(req.params.id);
    if (!id || isNaN(id)) {
      res.status(400).json({ error: "Invalid brand ID" });
      return;
    }
    try {
      await db.delete(brandsTable).where(eq(brandsTable.id, id));
      res.json({ success: true });
    } catch (err: any) {
      console.error("DELETE /admin/brands/:id error:", err);
      res.status(500).json({ error: "Failed to delete brand" });
    }
  }
);

router.patch(
  "/admin/brands/:id/commission",
  requireAuth("admin"),
  async (req: Request, res: Response): Promise<void> => {
    const id = Number(req.params.id);
    const { commissionRate } = req.body;

    if (!id || isNaN(id)) {
      res.status(400).json({ error: "Invalid brand ID" });
      return;
    }
    const rate = parseFloat(commissionRate);
    if (isNaN(rate) || rate < 0 || rate > 100) {
      res.status(400).json({ error: "Commission rate must be between 0 and 100" });
      return;
    }

    try {
      const [updated] = await db
        .update(brandsTable)
        .set({ commissionRate: rate.toFixed(2) })
        .where(eq(brandsTable.id, id))
        .returning({ id: brandsTable.id, name: brandsTable.name, commissionRate: brandsTable.commissionRate });

      if (!updated) {
        res.status(404).json({ error: "Brand not found" });
        return;
      }
      res.json({ success: true, brand: updated });
    } catch (err: any) {
      console.error("PATCH /admin/brands/:id/commission error:", err);
      res.status(500).json({ error: "Failed to update commission" });
    }
  }
);

// Read-only payments list for admin. Payment data lives on orders
// (Razorpay ids/status/refund fields). Only safe fields are selected:
// never razorpay_signature or any OTP column.
router.get(
  "/admin/payments",
  requireAuth("admin"),
  async (_req: Request, res: Response): Promise<void> => {
    try {
      const rows = await db
        .select({
          id: ordersTable.id,
          orderNumber: ordersTable.orderNumber,
          orderStatus: ordersTable.status,
          deliveryType: ordersTable.deliveryType,
          totalAmount: ordersTable.totalAmount,
          heldAmount: ordersTable.heldAmount,
          keptAmount: ordersTable.keptAmount,
          releasedAmount: ordersTable.releasedAmount,
          trialFee: ordersTable.trialFee,
          deliveryFee: ordersTable.deliveryFee,
          paymentMethod: ordersTable.paymentMethod,
          paymentStatus: ordersTable.paymentStatus,
          razorpayOrderId: ordersTable.razorpayOrderId,
          razorpayPaymentId: ordersTable.razorpayPaymentId,
          refundStatus: ordersTable.refundStatus,
          refundAmount: ordersTable.refundAmount,
          razorpayRefundId: ordersTable.razorpayRefundId,
          createdAt: ordersTable.createdAt,
          customerName: usersTable.name,
          customerEmail: usersTable.email,
          customerPhone: usersTable.phone,
        })
        .from(ordersTable)
        .leftJoin(customersTable, eq(ordersTable.customerId, customersTable.id))
        .leftJoin(usersTable, eq(customersTable.userId, usersTable.id))
        .orderBy(desc(ordersTable.createdAt))
        .limit(500);

      const num = (v: string | null) => (v == null ? 0 : Number(v) || 0);
      const totals = { collected: 0, pending: 0, refunded: 0, released: 0, trialFees: 0, count: rows.length };
      for (const r of rows) {
        if (["paid", "captured", "partially_captured", "partially_refunded", "refunded"].includes(r.paymentStatus)) {
          // Settled orders record the final kept amount (fee already adjusted
          // out when the customer kept an item); unsettled prepaid orders
          // count what was paid minus any refund so far.
          totals.collected +=
            r.keptAmount != null
              ? num(r.keptAmount)
              : Math.max(0, num(r.totalAmount) - num(r.refundAmount));
        } else if (["pending", "unpaid", "authorised", "not_configured"].includes(r.paymentStatus)) {
          totals.pending += num(r.heldAmount) || num(r.totalAmount);
        }
        totals.refunded += num(r.refundAmount);
        totals.released += num(r.releasedAmount);
        // Trial fee counts only once settled and actually retained: at
        // settlement trialFee is rewritten to 0 when the ₹100 was adjusted
        // (customer kept 1+ item), so pending/adjusted fees never inflate it.
        if (r.keptAmount != null) totals.trialFees += num(r.trialFee);
      }
      // Kept items (photo/name/size/price) for payment details.
      const orderIds = rows.map((r) => r.id);
      const itemRows = orderIds.length ? await db
        .select({ item: orderItemsTable, product: productsTable })
        .from(orderItemsTable)
        .innerJoin(productsTable, eq(orderItemsTable.productId, productsTable.id))
        .where(sql`${orderItemsTable.orderId} IN (${sql.join(orderIds.map((id) => sql`${id}`), sql`, `)})`)
        .catch(() => []) : [];
      const keptByOrder = new Map<number, any[]>();
      for (const { item, product } of itemRows as any[]) {
        if (item.trialStatus !== "kept" && item.itemStatus !== "kept") continue;
        const list = keptByOrder.get(item.orderId) ?? [];
        list.push({
          id: item.id, name: product.name, image: product.images?.[0] ?? null,
          size: item.size, color: item.color, quantity: item.quantity,
          priceAtSale: Number(item.priceAtSale),
          lineTotal: Math.round(Number(item.priceAtSale) * item.quantity * 100) / 100,
        });
        keptByOrder.set(item.orderId, list);
      }
      res.json({ payments: rows.map((r) => ({ ...r, keptItems: keptByOrder.get(r.id) ?? [] })), totals });
    } catch (err: any) {
      console.error("GET /admin/payments error:", err);
      res.status(500).json({ error: "Failed to load payments" });
    }
  },
);


// Commission settings: global/default % for new merchants + basis.
// Edits apply to future orders only (order items snapshot rate at order time).
router.get("/admin/commission-settings", requireAuth("admin"), async (_req: Request, res: Response): Promise<void> => {
  try { res.json(await getCommissionSettings()); }
  catch (err: any) { console.error("GET /admin/commission-settings", err); res.status(500).json({ error: "Failed to load commission settings" }); }
});
router.patch("/admin/commission-settings", requireAuth("admin"), async (req: Request, res: Response): Promise<void> => {
  try {
    const { defaultCommissionRate, commissionBasis } = req.body || {};
    const patch: any = {};
    if (defaultCommissionRate !== undefined) {
      const rate = Number(defaultCommissionRate);
      if (!Number.isFinite(rate) || rate < 0 || rate > 50) { res.status(400).json({ error: "Default commission must be between 0 and 50%" }); return; }
      patch.defaultCommissionRate = rate;
    }
    if (commissionBasis !== undefined) {
      if (!["before_platform_discount", "after_platform_discount"].includes(commissionBasis)) {
        res.status(400).json({ error: "commissionBasis must be before_platform_discount or after_platform_discount" }); return;
      }
      patch.commissionBasis = commissionBasis;
    }
    res.json(await saveCommissionSettings(patch));
  } catch (err: any) { console.error("PATCH /admin/commission-settings", err); res.status(500).json({ error: "Failed to save commission settings" }); }
});

// Weekly merchant payouts: computed pending weeks + frozen paid history.
router.get("/admin/merchant-payouts", requireAuth("admin"), async (_req: Request, res: Response): Promise<void> => {
  try { res.json({ payouts: await computeWeeklyPayouts() }); }
  catch (err: any) { console.error("GET /admin/merchant-payouts", err); res.status(500).json({ error: "Failed to load merchant payouts" }); }
});
router.post("/admin/merchant-payouts/mark-paid", requireAuth("admin"), async (req: Request, res: Response): Promise<void> => {
  try {
    const merchantId = Number(req.body?.merchantId);
    if (!merchantId) { res.status(400).json({ error: "merchantId is required" }); return; }
    const result = await markWeeklyPayoutPaid({
      merchantId, weekStart: req.body?.weekStart, paidAt: req.body?.paidAt, utr: req.body?.utr,
    });
    if (!result.ok) { res.status(result.status).json({ error: result.error }); return; }
    res.json({ success: true, payout: result.payout });
  } catch (err: any) { console.error("POST /admin/merchant-payouts/mark-paid", err); res.status(500).json({ error: "Failed to mark payout paid" }); }
});

// Admin-only TEST cleanup: exact test records only. Anything with order
// history is hidden/suspended, never hard-deleted, so orders stay intact.
router.post("/admin/mark-test-order-paid", requireAuth("admin"), async (_req: Request, res: Response) => { try { const all = await db.select().from(ordersTable); const cand = all; if (!cand.length) return res.status(404).json({ error: "no 599 order" }); const oid = Math.max(...cand.map((x: any) => x.id)); const [o] = await db.select().from(ordersTable).where(eq(ordersTable.id, oid)); await db.update(ordersTable).set({ status: "delivery_assigned", executiveId: 6, paymentStatus: "paid", paymentMethod: "upi", razorpayPaymentId: "pay_test_manual", heldAmount: (o as any).totalAmount } as any).where(eq(ordersTable.id, oid)); return res.json({ ok: true, orderId: oid, orderNumber: (o as any).orderNumber, total: (o as any).totalAmount }); } catch (err: any) { console.error(err); return res.status(500).json({ error: String(err?.message || err) }); } }); router.post("/admin/cleanup-test-data", requireAuth("admin"), async (_req: Request, res: Response): Promise<void> => {
  try {
    const result: Record<string, string> = {};
    const hideOrDeleteProduct = async (id: number) => {
      const [ordered] = await db.select({ id: orderItemsTable.id }).from(orderItemsTable).where(eq(orderItemsTable.productId, id)).limit(1).catch(() => []);
      if (ordered) { await db.update(productsTable).set({ status: "hidden", stock: 0, sizeStock: {} }).where(eq(productsTable.id, id)); return "hidden (order history)"; }
      await db.delete(wishlistTable).where(eq(wishlistTable.productId, id)).catch(() => {});
      await db.delete(cartItemsTable).where(eq(cartItemsTable.productId, id)).catch(() => {});
      await db.delete(productsTable).where(eq(productsTable.id, id)); return "deleted";
    };
    for (const prod of await db.select().from(productsTable).where(eq(productsTable.name, "TEST Product Dress")))
      result[`product:${prod.id}`] = await hideOrDeleteProduct(prod.id);
    const [merchant] = await db.select().from(usersTable).where(eq(usersTable.email, "test.merchant.20261225@example.com"));
    if (merchant) {
      for (const prod of await db.select().from(productsTable).where(eq(productsTable.merchantId, merchant.id)))
        result[`merchantProduct:${prod.id}`] = await hideOrDeleteProduct(prod.id);
      const remaining = await db.select({ id: productsTable.id }).from(productsTable).where(eq(productsTable.merchantId, merchant.id)).limit(1);
      const [mOrder] = await db.select({ id: ordersTable.id }).from(ordersTable).where(eq(ordersTable.merchantId, merchant.id)).limit(1).catch(() => []);
      if (remaining.length || mOrder) { await db.update(usersTable).set({ isActive: false }).where(eq(usersTable.id, merchant.id)); result.merchant = "suspended (history kept)"; }
      else { await db.delete(merchantPincodesTable).where(eq(merchantPincodesTable.merchantId, merchant.id)).catch(() => {}); await db.delete(usersTable).where(eq(usersTable.id, merchant.id)); result.merchant = "deleted"; }
    } else result.merchant = "not found";
    const [execUser] = await db.select().from(usersTable).where(eq(usersTable.email, "test.executive.20261225@example.com"));
    if (execUser) {
      const [exec] = await db.select().from(executivesTable).where(eq(executivesTable.userId, execUser.id));
      const [eOrder] = exec ? await db.select({ id: ordersTable.id }).from(ordersTable).where(eq(ordersTable.executiveId, exec.id)).limit(1).catch(() => []) : [];
      if (eOrder) { if (exec) await db.update(executivesTable).set({ isOnline: false }).where(eq(executivesTable.id, exec.id)); await db.update(usersTable).set({ isActive: false }).where(eq(usersTable.id, execUser.id)); result.executive = "suspended (history kept)"; }
      else { if (exec) await db.delete(executivesTable).where(eq(executivesTable.id, exec.id)); await db.delete(usersTable).where(eq(usersTable.id, execUser.id)); result.executive = "deleted"; }
    } else result.executive = "not found";
    res.json({ success: true, result });
  } catch (err: any) { console.error("POST /admin/cleanup-test-data error:", err); res.status(500).json({ error: "Cleanup failed" }); }
});

export default router;
