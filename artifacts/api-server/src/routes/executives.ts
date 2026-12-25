import { Router, type IRouter, type Request, type Response } from "express";
import { and, eq, inArray, desc, sql } from "drizzle-orm";
import {
  db,
  usersTable,
  executivesTable,
  bookingsTable,
  bookingProductsTable,
  productsTable,
  categoriesTable,
  brandsTable,
  invoicesTable,
  ordersTable,
  orderItemsTable,
  customersTable,
  notificationsTable,
} from "@workspace/db";
import { createRazorpayRefund } from "../lib/razorpay.js";
import {
  ListExecutivesResponse,
  CreateExecutiveBody,
  CreateExecutiveResponse,
  ListMyVisitsQueryParams,
  ListMyVisitsResponse,
} from "@workspace/api-zod";
import { requireAuth, type AuthedRequest } from "../middlewares/auth.js";
import { hashPassword } from "../lib/auth.js";
import { mapBooking, mapBookingProduct } from "../lib/mappers.js";

const router: IRouter = Router();

// ── Admin: List Executives ──────────────────────────────────────────────────
router.get(
  "/executives",
  requireAuth("admin"),
  async (_req: Request, res: Response): Promise<void> => {
    const rows = await db
      .select({ executive: executivesTable, user: usersTable })
      .from(executivesTable)
      .innerJoin(usersTable, eq(executivesTable.userId, usersTable.id));

    // Pending leads assigned to executive
    const pendingCounts = await db
      .select({ executiveId: bookingsTable.executiveId })
      .from(bookingsTable)
      .where(
        inArray(bookingsTable.status as any, [
          "executive_assigned",
          "en_route",
          "arrived",
          "in_progress",
          "confirmed",
          "pending",
        ]),
      );
    const pendingMap = new Map<number, number>();
    for (const row of pendingCounts) {
      if (row.executiveId === null) continue;
      pendingMap.set(row.executiveId, (pendingMap.get(row.executiveId) ?? 0) + 1);
    }

    // Completed leads for executive
    const completedCounts = await db
      .select({ executiveId: bookingsTable.executiveId })
      .from(bookingsTable)
      .where(eq(bookingsTable.status, "completed"));
    const completedMap = new Map<number, number>();
    for (const row of completedCounts) {
      if (row.executiveId === null) continue;
      completedMap.set(row.executiveId, (completedMap.get(row.executiveId) ?? 0) + 1);
    }

    res.json(
      ListExecutivesResponse.parse(
        rows.map(({ executive, user }) => ({
          id: executive.id,
          userId: executive.userId,
          name: user.name,
          phone: user.phone,
          email: user.email,
          photoUrl: executive.photoUrl,
          rating: parseFloat(executive.rating),
          activeBookings: pendingMap.get(executive.id) ?? 0,
          pendingLeads: pendingMap.get(executive.id) ?? 0,
          completedLeads: completedMap.get(executive.id) ?? 0,
          isOnline: executive.isOnline,
          lastOnlineAt: executive.lastOnlineAt,
          createdAt: executive.createdAt,
        })),
      ),
    );
  },
);

// ── Admin: Create Executive ─────────────────────────────────────────────────
router.post(
  "/executives",
  requireAuth("admin"),
  async (req: Request, res: Response): Promise<void> => {
    const parsed = CreateExecutiveBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }
    const { name, email, phone, password, photoUrl } = parsed.data;

    const [existing] = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.email, email.toLowerCase()));
    if (existing) {
      res.status(400).json({ error: "An account with this email already exists" });
      return;
    }

    const passwordHash = await hashPassword(password);
    const [user] = await db
      .insert(usersTable)
      .values({
        name,
        email: email.toLowerCase(),
        phone,
        passwordHash,
        role: "executive",
      })
      .returning();

    const [executive] = await db
      .insert(executivesTable)
      .values({ userId: user!.id, photoUrl })
      .returning();

    res.status(201).json(
      CreateExecutiveResponse.parse({
        id: executive!.id,
        userId: executive!.userId,
        name: user!.name,
        phone: user!.phone,
        email: user!.email,
        photoUrl: executive!.photoUrl,
        rating: parseFloat(executive!.rating),
        activeBookings: 0,
        createdAt: executive!.createdAt,
      }),
    );
  },
);

// ── Executive: Get My Assigned Leads (All Active + Today's Leads) ───────────
router.get(
  "/executives/me/leads",
  requireAuth("executive"),
  async (req: AuthedRequest, res: Response): Promise<void> => {
    try {
      const [executive] = await db
        .select()
        .from(executivesTable)
        .where(eq(executivesTable.userId, req.auth!.userId));

      if (!executive) {
        res.status(404).json({ error: "Executive profile not found" });
        return;
      }

      // Fetch bookings assigned to this executive
      const bookings = await db
        .select()
        .from(bookingsTable)
        .where(eq(bookingsTable.executiveId, executive.id))
        .orderBy(desc(bookingsTable.createdAt));

      if (bookings.length === 0) {
        res.json([]);
        return;
      }

      const bookingIds = bookings.map((b) => b.id);
      const bookingProducts = await db
        .select()
        .from(bookingProductsTable)
        .where(inArray(bookingProductsTable.bookingId, bookingIds));

      const products = await db.select().from(productsTable);
      const brands = await db.select().from(brandsTable);
      const categories = await db.select().from(categoriesTable);

      const productMap = new Map(products.map((p) => [p.id, p]));
      const brandMap = new Map(brands.map((b) => [b.id, b]));
      const categoryMap = new Map(categories.map((c) => [c.id, c]));

      const linkedOrderIds = bookings
        .map((b) => b.orderId)
        .filter((id): id is number => typeof id === "number");
      const linkedOrders = linkedOrderIds.length
        ? await db.select().from(ordersTable).where(inArray(ordersTable.id, linkedOrderIds))
        : [];
      const orderMap = new Map(linkedOrders.map((o) => [o.id, o]));

      const results = bookings.map((b) => {
        const linkedOrder = b.orderId ? orderMap.get(b.orderId) : undefined;
        const bps = bookingProducts
          .filter((bp) => bp.bookingId === b.id)
          .map((bp) => {
            const product = productMap.get(bp.productId);
            const brand = product ? brandMap.get(product.brandId) : null;
            const category = product ? categoryMap.get(product.categoryId) : null;
            return {
              id: bp.id,
              bookingId: bp.bookingId,
              productId: bp.productId,
              status: bp.status,
              priceAtSale: bp.priceAtSale ? parseFloat(bp.priceAtSale) : (product ? parseFloat(product.sellingPrice) : 0),
              isRecommended: bp.isRecommended,
              product: product
                ? {
                    id: product.id,
                    name: product.name,
                    sku: product.sku,
                    sellingPrice: parseFloat(product.sellingPrice),
                    mrp: parseFloat(product.mrp),
                    images: product.images,
                    brandName: brand?.name || "The Fashion Xpress",
                    categoryName: category?.name || "Collection",
                  }
                : null,
            };
          });

        return {
          id: b.id,
          customerName: b.name,
          phone: b.phone,
          addressText: b.addressText,
          lat: b.lat ? parseFloat(b.lat) : null,
          lng: b.lng ? parseFloat(b.lng) : null,
          pincode: (b as any).pincode || null,
          preferredDate: b.preferredDate,
          preferredTime: b.preferredTime,
          preferredFit: b.preferredFit,
          topSize: b.topSize,
          bottomSize: b.bottomSize,
          notes: b.notes,
          status: b.status,
          createdAt: b.createdAt,
          products: bps,
          isPrepaid:
            !!linkedOrder &&
            (linkedOrder.paymentStatus === "paid" ||
              linkedOrder.paymentStatus === "partially_refunded" ||
              linkedOrder.paymentStatus === "refunded"),
          orderNumber: linkedOrder?.orderNumber ?? null,
          deliveryMode: linkedOrder?.deliveryMode ?? null,
          paidAmount: linkedOrder ? parseFloat(linkedOrder.totalAmount) : 0,
          discountAmount: linkedOrder ? parseFloat(linkedOrder.discountAmount || "0") : 0,
          deliveryCharge: linkedOrder ? parseFloat(linkedOrder.deliveryCharge || "0") : 0,
          couponCode: linkedOrder?.couponCode ?? null,
          paymentMethod: linkedOrder?.paymentMethod ?? null,
          paymentStatus: linkedOrder?.paymentStatus ?? null,
          refundAmount: linkedOrder ? parseFloat(linkedOrder.refundAmount || "0") : 0,
          refundStatus: linkedOrder?.refundStatus ?? "none",
          refundId: linkedOrder?.refundId ?? null,
          requiresDeliveryOtp: !!linkedOrder && linkedOrder.deliveryMode === "try_buy" && !linkedOrder.deliveryOtpVerifiedAt,
        };
      });

      res.json(results);
    } catch (err: any) {
      console.error("GET /executives/me/leads error:", err);
      res.status(500).json({ error: "Failed to fetch assigned leads" });
    }
  }
);

// ── Executive: Get Legacy Visits Route (Backwards Compatibility) ───────────
router.get(
  "/executives/me/visits",
  requireAuth("executive"),
  async (req: AuthedRequest, res: Response): Promise<void> => {
    const parsed = ListMyVisitsQueryParams.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }
    const [executive] = await db
      .select()
      .from(executivesTable)
      .where(eq(executivesTable.userId, req.auth!.userId));
    if (!executive) {
      res.status(404).json({ error: "Executive profile not found" });
      return;
    }

    const conditions = [eq(bookingsTable.executiveId, executive.id)];
    if (parsed.data.date) {
      conditions.push(eq(bookingsTable.preferredDate, parsed.data.date));
    }

    const bookings = await db
      .select()
      .from(bookingsTable)
      .where(and(...conditions));

    if (bookings.length === 0) {
      res.json([]);
      return;
    }

    const bookingProducts = await db
      .select()
      .from(bookingProductsTable)
      .where(
        inArray(
          bookingProductsTable.bookingId,
          bookings.map((b) => b.id),
        ),
      );
    const products = await db.select().from(productsTable);
    const categories = await db.select().from(categoriesTable);
    const brands = await db.select().from(brandsTable);
    const productMap = new Map(products.map((p) => [p.id, p]));
    const categoryMap = new Map(categories.map((c) => [c.id, c]));
    const brandMap = new Map(brands.map((b) => [b.id, b]));

    res.json(
      ListMyVisitsResponse.parse(
        bookings.map((b) => {
          const bps = bookingProducts
            .filter((bp) => bp.bookingId === b.id)
            .map((bp) => {
              const product = productMap.get(bp.productId)!;
              return mapBookingProduct(
                bp,
                product,
                categoryMap.get(product.categoryId),
                brandMap.get(product.brandId),
              );
            });
          return mapBooking(b, bps, executive, null);
        }),
      ),
    );
  },
);

// ── Executive: One-Tap Visit Status Update ──────────────────────────────────
router.patch(
  "/executives/me/visits/:id/status",
  requireAuth("executive"),
  async (req: AuthedRequest, res: Response): Promise<void> => {
    try {
      const id = Number(req.params.id);
      const { status } = req.body;

      const validStatuses = [
        "executive_assigned",
        "en_route",
        "arrived",
        "in_progress",
        "completed",
        "cancelled",
      ];

      if (!status || !validStatuses.includes(status)) {
        res.status(400).json({ error: "Invalid status value" });
        return;
      }

      const [executive] = await db
        .select()
        .from(executivesTable)
        .where(eq(executivesTable.userId, req.auth!.userId));

      if (!executive) {
        res.status(404).json({ error: "Executive profile not found" });
        return;
      }

      const [updated] = await db
        .update(bookingsTable)
        .set({ status })
        .where(
          and(
            eq(bookingsTable.id, id),
            eq(bookingsTable.executiveId, executive.id)
          )
        )
        .returning();

      if (!updated) {
        res.status(404).json({ error: "Booking not found or unauthorized" });
        return;
      }

      res.json({ success: true, booking: updated });
    } catch (err: any) {
      console.error("PATCH /executives/me/visits/:id/status error:", err);
      res.status(500).json({ error: "Failed to update visit status" });
    }
  }
);

// ── Executive: Doorstep Checkout & Payment Collection (Zero Manual Work) ───
router.post(
  "/executives/me/visits/:id/checkout",
  requireAuth("executive"),
  async (req: AuthedRequest, res: Response): Promise<void> => {
    try {
      const bookingId = Number(req.params.id);
      const { items, paymentMethod, deliveryOtp } = req.body || {};
      // items: Array<{ id: number (bookingProductId), status: 'sold' | 'returned', priceAtSale: number }>

      if (!items || !Array.isArray(items)) {
        res.status(400).json({ error: "Items array is required" });
        return;
      }

      const [executive] = await db
        .select()
        .from(executivesTable)
        .where(eq(executivesTable.userId, req.auth!.userId));

      if (!executive) {
        res.status(404).json({ error: "Executive profile not found" });
        return;
      }

      const [booking] = await db
        .select()
        .from(bookingsTable)
        .where(
          and(
            eq(bookingsTable.id, bookingId),
            eq(bookingsTable.executiveId, executive.id)
          )
        );

      if (!booking) {
        res.status(404).json({ error: "Booking not found or not assigned to you" });
        return;
      }

      // Check if linked to a prepaid Try & Buy order
      const [linkedOrder] = booking.orderId
        ? await db.select().from(ordersTable).where(eq(ordersTable.id, booking.orderId))
        : [undefined];

      const isPrepaidTryBuy =
        !!linkedOrder &&
        linkedOrder.deliveryMode === "try_buy" &&
        (linkedOrder.paymentStatus === "paid" || linkedOrder.paymentStatus === "partially_refunded");

      if (isPrepaidTryBuy && linkedOrder) {
        // Require customer's Try & Buy confirmation OTP (Slikk lock-in rule)
        if (!linkedOrder.deliveryOtpVerifiedAt) {
          const submittedOtp = String(deliveryOtp || "").trim();
          if (!submittedOtp) {
            res.status(400).json({
              error: "Please enter the customer's 4-digit Try & Buy confirmation OTP before finalizing.",
            });
            return;
          }
          if (linkedOrder.deliveryOtpCode && submittedOtp !== linkedOrder.deliveryOtpCode) {
            res.status(401).json({
              error: "Invalid Try & Buy OTP. Please ask the customer for the OTP shown on their order confirmation.",
            });
            return;
          }
        }
      }

      let subtotal = 0;
      let returnedGross = 0;
      const allBpRows = await db
        .select()
        .from(bookingProductsTable)
        .where(eq(bookingProductsTable.bookingId, bookingId));
      const bpMap = new Map(allBpRows.map((bp) => [bp.id, bp]));

      // 1. Update each booking product status and price
      for (const item of items) {
        const bpStatus = item.status === "sold" ? "sold" : "returned";
        const salePrice = Number(item.priceAtSale || 0);

        await db
          .update(bookingProductsTable)
          .set({
            status: bpStatus,
            priceAtSale: (bpStatus === "sold" ? salePrice : 0).toFixed(2),
          })
          .where(
            and(
              eq(bookingProductsTable.id, Number(item.id)),
              eq(bookingProductsTable.bookingId, bookingId)
            )
          );

        const bpRow = bpMap.get(Number(item.id));
        if (linkedOrder && bpRow) {
          await db
            .update(orderItemsTable)
            .set({
              itemStatus: bpStatus === "sold" ? "kept" : "returned",
              refundedAmount: (bpStatus === "returned" ? salePrice : 0).toFixed(2),
            })
            .where(
              and(
                eq(orderItemsTable.orderId, linkedOrder.id),
                eq(orderItemsTable.productId, bpRow.productId),
              ),
            );
        }

        if (bpStatus === "sold") {
          subtotal += salePrice;
        } else {
          returnedGross += salePrice;
        }
      }

      const tax = 0; // Inclusive
      let total = subtotal + tax;
      const invoiceNumber = `INV-TFX-${bookingId}-${Date.now().toString().slice(-4)}`;
      let pMethod: "cash" | "upi" | "card" | "wallet" | "razorpay" | "netbanking" =
        paymentMethod || "upi";

      let refundAmount = 0;
      let refundId: string | null = null;
      let refundStatus = "none";

      // 2. Prepaid Try & Buy: auto-refund returned items via Razorpay
      if (isPrepaidTryBuy && linkedOrder) {
        pMethod = (linkedOrder.paymentMethod as any) || "upi";
        const paidTotal = parseFloat(linkedOrder.totalAmount);
        const alreadyRefunded = parseFloat(linkedOrder.refundAmount || "0");
        const orderSubtotal = parseFloat(linkedOrder.subtotalAmount || linkedOrder.totalAmount);
        const discountAmt = parseFloat(linkedOrder.discountAmount || "0");
        const deliveryCharge = parseFloat(linkedOrder.deliveryCharge || "0");

        // Pro-rate coupon discount across kept vs returned items so refund never exceeds paid amount.
        // Coupon applies to items only, never to the ₹100 Try & Buy fee.
        const grossTotal = subtotal + returnedGross || orderSubtotal;
        const discountShareOnKept =
          grossTotal > 0 ? Math.round((subtotal / grossTotal) * discountAmt * 100) / 100 : 0;

        // ₹100 Try & Buy fee adjustment: keep 1+ piece and the fee is adjusted
        // in the final payment (refunded back, not charged extra); keep
        // nothing and only the fee is retained.
        // e.g. paid ₹599 (₹499 item + ₹100 fee): keep -> final ₹499, refund
        // ₹100; keep none -> final ₹100, refund ₹499.
        const finalPayable =
          subtotal > 0
            ? Math.max(0, Math.round((subtotal - discountShareOnKept) * 100) / 100)
            : Math.min(deliveryCharge, paidTotal);
        const refundableBase = Math.max(0, paidTotal - alreadyRefunded);
        refundAmount = Math.min(
          Math.max(0, Math.round((paidTotal - alreadyRefunded - finalPayable) * 100) / 100),
          refundableBase,
        );
        total = Math.max(0, Math.round((paidTotal - alreadyRefunded - refundAmount) * 100) / 100);

        if (refundAmount > 0 && linkedOrder.razorpayPaymentId) {
          const rfnd = await createRazorpayRefund({
            paymentId: linkedOrder.razorpayPaymentId,
            amountInPaise: Math.round(refundAmount * 100),
            notes: {
              orderNumber: linkedOrder.orderNumber,
              bookingId: String(bookingId),
              reason: "Try & Buy returned items auto-refund",
            },
          });
          refundId = rfnd.id;
          refundStatus = rfnd.status === "processed" ? "processed" : "initiated";
        }

        const totalRefundedNow = Math.round((alreadyRefunded + refundAmount) * 100) / 100;
        const nextPaymentStatus =
          subtotal === 0 && totalRefundedNow > 0
            ? "refunded"
            : totalRefundedNow > 0
              ? "partially_refunded"
              : "paid";

        await db
          .update(ordersTable)
          .set({
            status: "delivered",
            paymentStatus: nextPaymentStatus,
            refundStatus: refundAmount > 0 ? (refundStatus as any) : linkedOrder.refundStatus,
            refundId: refundId || linkedOrder.refundId,
            refundAmount: totalRefundedNow.toFixed(2),
            refundReason:
              refundAmount > 0
                ? subtotal > 0
                  ? "Try & Buy returns + ₹100 fee adjustment auto-refund"
                  : "Try & Buy returned items auto-refund (₹100 fee retained)"
                : linkedOrder.refundReason,
            // Final settled amount + fee actually retained (0 when adjusted).
            keptAmount: total.toFixed(2),
            trialFee: (subtotal > 0 ? 0 : Math.min(deliveryCharge, total)).toFixed(2),
            deliveryOtpVerifiedAt: linkedOrder.deliveryOtpVerifiedAt || new Date(),
          })
          .where(eq(ordersTable.id, linkedOrder.id));

        const [customer] = await db
          .select()
          .from(customersTable)
          .where(eq(customersTable.id, booking.customerId));
        if (customer) {
          await db.insert(notificationsTable).values({
            userId: customer.userId,
            title: `Try & Buy finalized (${linkedOrder.orderNumber})`,
            message:
              refundAmount > 0
                ? `Kept items locked (₹${total}). Auto-refund of ₹${refundAmount} initiated via Razorpay (Ref: ${refundId}).`
                : `Your kept items (₹${total}) have been locked in. Thank you for shopping with The Fashion Xpress!`,
          });
        }
      }

      // 3. Insert or update invoice
      const [existingInv] = await db
        .select()
        .from(invoicesTable)
        .where(eq(invoicesTable.bookingId, bookingId));

      if (existingInv) {
        await db
          .update(invoicesTable)
          .set({
            subtotal: subtotal.toFixed(2),
            tax: tax.toFixed(2),
            total: total.toFixed(2),
            paymentMethod: pMethod,
            paymentStatus: "paid",
          })
          .where(eq(invoicesTable.id, existingInv.id));
      } else {
        await db.insert(invoicesTable).values({
          bookingId,
          invoiceNumber,
          subtotal: subtotal.toFixed(2),
          tax: tax.toFixed(2),
          total: total.toFixed(2),
          paymentMethod: pMethod,
          paymentStatus: "paid",
        });
      }

      // 4. Mark booking completed
      await db
        .update(bookingsTable)
        .set({
          status: "completed",
          deliveryOtpVerifiedAt: isPrepaidTryBuy ? new Date() : booking.deliveryOtpVerifiedAt,
        })
        .where(eq(bookingsTable.id, bookingId));

      // 5. Review alert: ask the customer to rate kept pieces (My Orders).
      if (subtotal > 0) {
        const [cust] = await db.select().from(customersTable)
          .where(eq(customersTable.id, booking.customerId));
        if (cust) {
          await db.insert(notificationsTable).values({
            userId: cust.userId,
            title: "⭐ Rate your purchase",
            message: "Your order is complete. Please rate the pieces you kept from My Orders — it helps the shop and other customers.",
          }).catch(() => {});
        }
      }

      res.json({
        success: true,
        invoiceNumber,
        subtotal,
        total,
        paymentMethod: pMethod,
        paymentStatus: "paid",
        bookingStatus: "completed",
        isPrepaid: isPrepaidTryBuy,
        refundAmount,
        refundId,
        refundStatus,
        message:
          refundAmount > 0
            ? `Try & Buy locked! Auto-refund of ₹${refundAmount} initiated.`
            : "Visit checkout & payment processed successfully.",
      });
    } catch (err: any) {
      console.error("POST /executives/me/visits/:id/checkout error:", err);
      res.status(500).json({ error: "Failed to process visit checkout" });
    }
  }
);

// ── Executive: Daily Cash & Returns Reconciliation ─────────────────────────
router.get(
  "/executives/me/reconciliation",
  requireAuth("executive"),
  async (req: AuthedRequest, res: Response): Promise<void> => {
    try {
      const [executive] = await db
        .select()
        .from(executivesTable)
        .where(eq(executivesTable.userId, req.auth!.userId));

      if (!executive) {
        res.status(404).json({ error: "Executive profile not found" });
        return;
      }

      // Get all bookings assigned to this executive
      const bookings = await db
        .select()
        .from(bookingsTable)
        .where(eq(bookingsTable.executiveId, executive.id));

      const bookingIds = bookings.map((b) => b.id);

      if (bookingIds.length === 0) {
        res.json({
          todayCash: 0,
          todayUpi: 0,
          todayCard: 0,
          todayTotal: 0,
          totalCompletedVisits: 0,
          returnedProducts: [],
          soldProducts: [],
        });
        return;
      }

      // Fetch paid invoices
      const invoices = await db
        .select()
        .from(invoicesTable)
        .where(inArray(invoicesTable.bookingId, bookingIds));

      let todayCash = 0;
      let todayUpi = 0;
      let todayCard = 0;
      let todayTotal = 0;

      const todayStr = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
      for (const inv of invoices) {
        if (new Date(inv.createdAt).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }) !== todayStr) continue;
        const amt = parseFloat(inv.total as string || "0");
        todayTotal += amt;
        if (inv.paymentMethod === "cash") todayCash += amt;
        else if (inv.paymentMethod === "upi") todayUpi += amt;
        else if (inv.paymentMethod === "card") todayCard += amt;
      }

      // Fetch all booking products with return / sold status
      const bookingProducts = await db
        .select()
        .from(bookingProductsTable)
        .where(inArray(bookingProductsTable.bookingId, bookingIds));

      const products = await db.select().from(productsTable);
      const brands = await db.select().from(brandsTable);
      const productMap = new Map(products.map((p) => [p.id, p]));
      const brandMap = new Map(brands.map((b) => [b.id, b]));
      const bookingMap = new Map(bookings.map((b) => [b.id, b]));

      const returnedProducts: any[] = [];
      const soldProducts: any[] = [];

      for (const bp of bookingProducts) {
        const prod = productMap.get(bp.productId);
        const brand = prod ? brandMap.get(prod.brandId) : null;
        const b = bookingMap.get(bp.bookingId);

        const itemData = {
          id: bp.id,
          bookingId: bp.bookingId,
          customerName: b?.name || "Customer",
          customerPhone: b?.phone || "",
          productName: prod?.name || "Garment",
          sku: prod?.sku || "",
          image: prod?.images?.[0] || null,
          price: bp.priceAtSale ? parseFloat(bp.priceAtSale) : (prod ? parseFloat(prod.sellingPrice) : 0),
          brandName: brand?.name || "Devi Fashion",
          status: bp.status,
        };

        if (bp.status === "returned") {
          returnedProducts.push(itemData);
        } else if (bp.status === "sold") {
          soldProducts.push(itemData);
        }
      }

      res.json({
        todayCash,
        todayUpi,
        todayCard,
        todayTotal,
        totalCompletedVisits: bookings.filter((b) => b.status === "completed").length,
        returnedProducts,
        soldProducts,
      });
    } catch (err: any) {
      console.error("GET /executives/me/reconciliation error:", err);
      res.status(500).json({ error: "Failed to fetch reconciliation data" });
    }
  }
);


// ── Executive portal: dashboard, availability, profile, support ────────────
// Earnings are an ESTIMATE only (no payout system yet): completed deliveries
// × per-delivery rate (env EXECUTIVE_PAYOUT_PER_DELIVERY_INR, default ₹50).
const payoutPerDelivery = () => {
  const n = Number(process.env.EXECUTIVE_PAYOUT_PER_DELIVERY_INR ?? 50);
  return Number.isFinite(n) && n >= 0 ? n : 50;
};
const istDay = (d: Date | string | null | undefined) =>
  d ? new Date(d).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }) : null;

async function myExecutive(userId: number) {
  const [row] = await db
    .select({ executive: executivesTable, user: usersTable })
    .from(executivesTable)
    .innerJoin(usersTable, eq(executivesTable.userId, usersTable.id))
    .where(eq(executivesTable.userId, userId));
  return row ?? null;
}

router.get(
  "/executives/me/dashboard",
  requireAuth("executive"),
  async (req: AuthedRequest, res: Response): Promise<void> => {
    try {
      const me = await myExecutive(req.auth!.userId);
      if (!me) { res.status(404).json({ error: "Executive profile not found" }); return; }
      const { executive, user } = me;
      const orders = await db.select().from(ordersTable)
        .where(eq(ordersTable.executiveId, executive.id))
        .orderBy(desc(ordersTable.createdAt));
      const bookings = await db.select().from(bookingsTable)
        .where(eq(bookingsTable.executiveId, executive.id))
        .orderBy(desc(bookingsTable.createdAt));
      const today = istDay(new Date());
      const weekAgo = Date.now() - 7 * 24 * 3600 * 1000;
      const monthAgo = Date.now() - 30 * 24 * 3600 * 1000;
      const doneOrders = orders.filter((o) => ["completed", "delivered"].includes(o.status));
      const doneBookings = bookings.filter((b) => b.status === "completed");
      const completedAt = (o: any) => o.completedAt ?? o.deliveredAt ?? o.createdAt;
      const countSince = (since: number) =>
        doneOrders.filter((o) => new Date(completedAt(o)).getTime() >= since).length +
        doneBookings.filter((b) => new Date(b.createdAt).getTime() >= since).length;
      const completedToday =
        doneOrders.filter((o) => istDay(completedAt(o)) === today).length +
        doneBookings.filter((b) => b.preferredDate === today).length;
      const assignedToday =
        orders.filter((o) => istDay(o.createdAt) === today).length +
        bookings.filter((b) => b.preferredDate === today).length;
      const activeOrders = orders.filter((o) =>
        ["delivery_assigned", "picked_up", "trial_in_progress", "returning_to_merchant", "ready_for_pickup"].includes(o.status));
      const activeBookings = bookings.filter((b) =>
        ["executive_assigned", "en_route", "arrived", "in_progress", "confirmed", "pending"].includes(b.status));
      const rate = payoutPerDelivery();
      const totalCompleted = doneOrders.length + doneBookings.length;
      const cancelled = orders.filter((o) => o.status === "cancelled").length +
        bookings.filter((b) => b.status === "cancelled").length;
      const items = orders.length
        ? await db.select().from(orderItemsTable).where(inArray(orderItemsTable.orderId, orders.map((o) => o.id)))
        : [];
      const keptItems = items.filter((i) => i.trialStatus === "kept").length;
      const returnedItems = items.filter((i) => i.trialStatus === "returned").length;
      const unread = await db.select().from(notificationsTable)
        .where(and(eq(notificationsTable.userId, user.id), eq(notificationsTable.isRead, false)));
      res.json({
        profile: {
          id: executive.id, name: user.name, email: user.email, phone: user.phone,
          photoUrl: executive.photoUrl, rating: parseFloat(executive.rating),
          isOnline: executive.isOnline, lastOnlineAt: executive.lastOnlineAt,
        },
        summary: {
          assignedToday,
          activeNow: activeOrders.length + activeBookings.length,
          completedToday,
          completedWeek: countSince(weekAgo),
          completedMonth: countSince(monthAgo),
          totalCompleted,
          cancelled,
          completionRate: totalCompleted + cancelled > 0
            ? Math.round((totalCompleted / (totalCompleted + cancelled)) * 100) : 100,
          keptItems, returnedItems,
          keepRate: keptItems + returnedItems > 0
            ? Math.round((keptItems / (keptItems + returnedItems)) * 100) : 0,
          payoutPerDelivery: rate,
          earningsTodayEstimate: completedToday * rate,
          earningsWeekEstimate: countSince(weekAgo) * rate,
          earningsMonthEstimate: countSince(monthAgo) * rate,
          earningsTotalEstimate: totalCompleted * rate,
          unreadNotifications: unread.length,
        },
        activeOrders: activeOrders.slice(0, 10).map((o) => ({
          id: o.id, orderNumber: o.orderNumber, status: o.status,
          deliveryType: o.deliveryType, shippingAddress: o.shippingAddress,
          pincode: o.pincode, createdAt: o.createdAt,
        })),
        recentCompleted: doneOrders.slice(0, 10).map((o) => ({
          id: o.id, orderNumber: o.orderNumber, status: o.status,
          completedAt: completedAt(o), keptAmount: o.keptAmount,
        })),
      });
    } catch (err: any) {
      console.error("GET /executives/me/dashboard error:", err);
      res.status(500).json({ error: "Failed to load dashboard" });
    }
  },
);

router.patch(
  "/executives/me/availability",
  requireAuth("executive"),
  async (req: AuthedRequest, res: Response): Promise<void> => {
    const isOnline = req.body?.isOnline;
    if (typeof isOnline !== "boolean") {
      res.status(400).json({ error: "isOnline (true/false) is required" }); return;
    }
    const me = await myExecutive(req.auth!.userId);
    if (!me) { res.status(404).json({ error: "Executive profile not found" }); return; }
    const [updated] = await db.update(executivesTable)
      .set({ isOnline, ...(isOnline ? { lastOnlineAt: new Date() } : {}) })
      .where(eq(executivesTable.id, me.executive.id)).returning();
    res.json({ success: true, isOnline: updated!.isOnline, lastOnlineAt: updated!.lastOnlineAt });
  },
);

router.get(
  "/executives/me/profile",
  requireAuth("executive"),
  async (req: AuthedRequest, res: Response): Promise<void> => {
    const me = await myExecutive(req.auth!.userId);
    if (!me) { res.status(404).json({ error: "Executive profile not found" }); return; }
    res.json({
      id: me.executive.id, name: me.user.name, email: me.user.email,
      phone: me.user.phone, photoUrl: me.executive.photoUrl,
      rating: parseFloat(me.executive.rating),
      isOnline: me.executive.isOnline, lastOnlineAt: me.executive.lastOnlineAt,
    });
  },
);

router.patch(
  "/executives/me/profile",
  requireAuth("executive"),
  async (req: AuthedRequest, res: Response): Promise<void> => {
    const { name, phone, photoUrl } = req.body || {};
    if (name !== undefined && !String(name).trim()) {
      res.status(400).json({ error: "Name is required" }); return;
    }
    if (phone && !/^[6-9]\d{9}$/.test(String(phone).replace(/\D/g, "").slice(-10))) {
      res.status(400).json({ error: "Enter a valid 10-digit mobile number" }); return;
    }
    const me = await myExecutive(req.auth!.userId);
    if (!me) { res.status(404).json({ error: "Executive profile not found" }); return; }
    await db.update(usersTable).set({
      ...(name !== undefined ? { name: String(name).trim() } : {}),
      ...(phone !== undefined ? { phone: phone ? String(phone).replace(/\D/g, "").slice(-10) : null } : {}),
    }).where(eq(usersTable.id, me.user.id));
    if (photoUrl !== undefined) {
      await db.update(executivesTable)
        .set({ photoUrl: photoUrl ? String(photoUrl) : null })
        .where(eq(executivesTable.id, me.executive.id));
    }
    res.json({ success: true });
  },
);

router.post(
  "/executives/me/password",
  requireAuth("executive"),
  async (req: AuthedRequest, res: Response): Promise<void> => {
    const { currentPassword, newPassword } = req.body || {};
    if (!currentPassword || String(newPassword || "").length < 8) {
      res.status(400).json({ error: "New password must be at least 8 characters" }); return;
    }
    const [u] = await db.select().from(usersTable).where(eq(usersTable.id, req.auth!.userId));
    const { comparePassword } = await import("../lib/auth.js");
    if (!u || !(await comparePassword(String(currentPassword), u.passwordHash))) {
      res.status(401).json({ error: "Current password is incorrect" }); return;
    }
    await db.update(usersTable)
      .set({ passwordHash: await hashPassword(String(newPassword)) })
      .where(eq(usersTable.id, u.id));
    res.json({ success: true });
  },
);

router.get(
  "/executives/me/support",
  requireAuth("executive"),
  async (req: AuthedRequest, res: Response): Promise<void> => {
    const { supportTicketsTable } = await import("@workspace/db");
    const tickets = await db.select().from(supportTicketsTable)
      .where(eq(supportTicketsTable.userId, req.auth!.userId))
      .orderBy(desc(supportTicketsTable.createdAt));
    res.json({ tickets });
  },
);

router.post(
  "/executives/me/support",
  requireAuth("executive"),
  async (req: AuthedRequest, res: Response): Promise<void> => {
    try {
      const { supportTicketsTable } = await import("@workspace/db");
      const subject = String(req.body?.subject || "").trim();
      const message = String(req.body?.message || "").trim();
      if (!subject || !message) {
        res.status(400).json({ error: "Subject and message are required" }); return;
      }
      const [ticket] = await db.insert(supportTicketsTable)
        .values({ userId: req.auth!.userId, subject, message }).returning();
      const admins = await db.select().from(usersTable).where(eq(usersTable.role, "admin"));
      for (const admin of admins) {
        await db.insert(notificationsTable).values({
          userId: admin.id, title: "Delivery executive support request",
          message: `${subject}: ${message}`,
        }).catch(() => {});
      }
      res.status(201).json({ ticket });
    } catch (err: any) {
      res.status(500).json({ error: err.message || "Could not create support request" });
    }
  },
);

// ── Admin: Update / Delete Executive ────────────────────────────────────────
router.patch(
  "/executives/:id",
  requireAuth("admin"),
  async (req: Request, res: Response): Promise<void> => {
    const id = Number(req.params.id);
    const { name, email, phone, photoUrl } = req.body;

    const [executive] = await db
      .select()
      .from(executivesTable)
      .where(eq(executivesTable.id, id));

    if (!executive) {
      res.status(404).json({ error: "Executive not found" });
      return;
    }

    if (name || email || phone) {
      await db
        .update(usersTable)
        .set({
          ...(name && { name }),
          ...(email && { email: email.toLowerCase() }),
          ...(phone && { phone }),
        })
        .where(eq(usersTable.id, executive.userId));
    }

    if (photoUrl !== undefined) {
      await db
        .update(executivesTable)
        .set({ photoUrl })
        .where(eq(executivesTable.id, id));
    }

    res.json({ success: true });
  },
);

router.delete(
  "/executives/:id",
  requireAuth("admin"),
  async (req: Request, res: Response): Promise<void> => {
    const id = Number(req.params.id);

    const [executive] = await db
      .select()
      .from(executivesTable)
      .where(eq(executivesTable.id, id));

    if (!executive) {
      res.status(404).json({ error: "Executive not found" });
      return;
    }

    await db.delete(executivesTable).where(eq(executivesTable.id, id));
    await db.delete(usersTable).where(eq(usersTable.id, executive.userId));

    res.json({ success: true });
  },
);

export default router;
