import { Router, type IRouter, type Request, type Response } from "express";
import { and, asc, eq, gte, ilike, lte, sql } from "drizzle-orm";
import {
  db,
  categoriesTable,
  brandsTable,
  productsTable,
  reviewsTable,
  customersTable,
  usersTable,
  wishlistTable,
  cartItemsTable,
  orderItemsTable,
  bookingProductsTable,
  merchantPincodesTable,
  serviceablePincodesTable,
  ordersTable,
}  from "@workspace/db";
import {
  ListCategoriesResponse,
  ListBrandsResponse,
  ListProductsQueryParams,
  ListProductsResponse,
  CreateProductBody,
  CreateProductResponse,
  GetProductResponse,
  UpdateProductBody,
  UpdateProductResponse,
  ListProductReviewsResponse,
  CreateProductReviewBody,
  CreateProductReviewResponse,
} from "@workspace/api-zod";
import { requireAuth, type AuthedRequest } from "../middlewares/auth.js";
import { getBearerToken, verifyToken } from "../lib/auth.js";
import { ensureTrialSchema } from "../lib/ensure-schema.js";

const PRODUCT_STATUSES = ["active", "draft", "hidden"];
function cleanSizeStock(v: any): Record<string, number> {
  if (!v || typeof v !== "object" || Array.isArray(v)) return {};
  const out: Record<string, number> = {};
  for (const [k, val] of Object.entries(v)) { const n = Math.max(0, Math.floor(Number(val) || 0)); if (k.trim()) out[k.trim()] = n; }
  return out;
}
import { mapProduct } from "../lib/mappers.js";
import { getOrCreateCustomer } from "./customers.js";

// A product must belong to a real merchant shop, otherwise the merchant
// never receives its orders. Admin picks the merchant; a merchant account
// always owns its own products regardless of what the client sends.
async function resolveProductMerchant(
  role: string,
  userId: number,
  requestedMerchantId: unknown,
): Promise<{ merchant: any } | { error: string }> {
  const merchantId = role === "merchant" ? userId : Number(requestedMerchantId);
  if (!merchantId) {
    return { error: "Please select the merchant / shop this product belongs to." };
  }
  const [merchant] = await db
    .select()
    .from(usersTable)
    .where(and(eq(usersTable.id, merchantId), eq(usersTable.role, "merchant")));
  if (!merchant) return { error: "Selected merchant not found. Please choose a valid shop." };
  if ((merchant as any).isActive === false) {
    return { error: `${merchant.name} is suspended. Activate the merchant or choose another shop.` };
  }
  return { merchant };
}

// Products only show to customers in pincodes their merchant serves. A
// merchant with no pincodes (e.g. created before auto-sync) would make the
// product invisible, so backfill all active service areas like merchant
// creation does.
async function ensureMerchantServesSomewhere(merchantId: number): Promise<void> {
  try {
    const mine = await db
      .select({ pincode: merchantPincodesTable.pincode })
      .from(merchantPincodesTable)
      .where(eq(merchantPincodesTable.merchantId, merchantId))
      .limit(1);
    if (mine.length) return;
    const activePins = await db
      .select()
      .from(serviceablePincodesTable)
      .where(eq(serviceablePincodesTable.isActive, true));
    for (const pin of activePins) {
      await db
        .insert(merchantPincodesTable)
        .values({ merchantId, pincode: pin.pincode })
        .onConflictDoNothing?.();
    }
  } catch (err) {
    console.error("Merchant pincode backfill error:", err);
  }
}

const router: IRouter = Router();

router.get("/categories", async (_req: Request, res: Response): Promise<void> => {
  const categories = await db.select().from(categoriesTable);
  res.set("Cache-Control", "public, max-age=30, stale-while-revalidate=120");
  res.json(ListCategoriesResponse.parse(categories));
});

router.post(
  "/categories",
  requireAuth("admin"),
  async (req: AuthedRequest, res: Response): Promise<void> => {
    try {
      const [category] = await db
        .insert(categoriesTable)
        .values(req.body)
        .returning();
      res.status(201).json(category);
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  }
);

router.delete(
  "/categories/:id",
  requireAuth("admin"),
  async (req: AuthedRequest, res: Response): Promise<void> => {
    try {
      const id = parseInt(
        Array.isArray(req.params.id) ? req.params.id[0]! : req.params.id!,
        10
      );
      await db.delete(categoriesTable).where(eq(categoriesTable.id, id));
      res.status(204).send();
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  }
);

router.patch(
  "/categories/:id",
  requireAuth("admin"),
  async (req: AuthedRequest, res: Response): Promise<void> => {
    try {
      const id = parseInt(
        Array.isArray(req.params.id) ? req.params.id[0]! : req.params.id!,
        10
      );
      const { name, slug, imageUrl } = req.body || {};
      const updates: any = {};
      if (name !== undefined) updates.name = name;
      if (slug !== undefined) updates.slug = slug;
      if (imageUrl !== undefined) updates.imageUrl = imageUrl;

      const [updated] = await db
        .update(categoriesTable)
        .set(updates)
        .where(eq(categoriesTable.id, id))
        .returning();

      if (!updated) {
        res.status(404).json({ error: "Category not found" });
        return;
      }
      res.json(updated);
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  }
);

router.get("/brands", async (_req: Request, res: Response): Promise<void> => {
  const brands = await db.select().from(brandsTable);
  res.set("Cache-Control", "public, max-age=30, stale-while-revalidate=120");
  res.json(ListBrandsResponse.parse(brands));
});

router.get("/products", async (req: Request, res: Response): Promise<void> => {
  const parsed = ListProductsQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const {
    search,
    categoryId,
    brandId,
    color,
    size,
    occasion,
    fabric,
    minPrice,
    maxPrice,
    page,
    limit,
    merchantId,
  } = parsed.data;

  const conditions = [];
  if (search) conditions.push(ilike(productsTable.name, `%${search}%`));
  if (categoryId) conditions.push(eq(productsTable.categoryId, categoryId));
  if (brandId) conditions.push(eq(productsTable.brandId, brandId));
  if (color) conditions.push(ilike(productsTable.color, color));
  if (occasion) conditions.push(ilike(productsTable.occasion, occasion));
  if (fabric) conditions.push(ilike(productsTable.fabric, fabric));
  if (minPrice !== undefined)
    conditions.push(gte(productsTable.sellingPrice, minPrice.toString()));
  if (maxPrice !== undefined)
    conditions.push(lte(productsTable.sellingPrice, maxPrice.toString()));
  if (size)
    conditions.push(sql`${size} = ANY(${productsTable.sizes})`);
  if (merchantId)
    conditions.push(eq(productsTable.merchantId, merchantId));
  // Draft/hidden products are merchant-only: visible only to the owning
  // merchant (or admin) asking for their own list with a valid token.
  await ensureTrialSchema().catch(() => {});
  const viewer = (() => { const tok = getBearerToken(req); return tok ? verifyToken(tok) : null; })();
  const ownList = !!viewer && ((viewer.role === "merchant" && merchantId === viewer.userId) || viewer.role === "admin");
  if (!ownList) conditions.push(eq(productsTable.status, "active"));
  // Holiday mode: hide that shop's products from customers.
  try {
    const holiday = await db.select({ id: usersTable.id }).from(usersTable).where(eq(usersTable.holidayMode, true));
    if (holiday.length) conditions.push(sql`(${productsTable.merchantId} IS NULL OR ${productsTable.merchantId} NOT IN (${sql.join(holiday.map(h=>sql`${h.id}`), sql`, `)}))`);
  } catch { /* column ensured on boot */ }

  // Pincode filter: only show products from merchants who serve this pincode
  const { pincode } = req.query as { pincode?: string };
  if (pincode && pincode.trim()) {
    const merchantsInPincode = await db
      .select({ merchantId: merchantPincodesTable.merchantId })
      .from(merchantPincodesTable)
      .where(eq(merchantPincodesTable.pincode, pincode.trim()));
    const ids = merchantsInPincode.map((m) => m.merchantId);
    if (ids.length > 0) {
      conditions.push(sql`${productsTable.merchantId} = ANY(ARRAY[${sql.join(ids.map(id => sql`${id}`), sql`, `)}]::int[])`);
    } else {
      // No merchants in this pincode — return empty
      res.json({ items: [], total: 0, page, limit });
      return;
    }
  }

  const where = conditions.length > 0 ? and(...conditions) : undefined;

  // Independent queries in parallel: 4 round-trips -> 1 wait.
  const [[{ count }], rows, categories, brands] = await Promise.all([
    db.select({ count: sql<number>`count(*)::int` }).from(productsTable).where(where),
    db.select().from(productsTable).where(where)
      .orderBy(asc(productsTable.id)).limit(limit).offset((page - 1) * limit),
    db.select().from(categoriesTable),
    db.select().from(brandsTable),
  ]);
  const categoryMap = new Map(categories.map((c) => [c.id, c]));
  const brandMap = new Map(brands.map((b) => [b.id, b]));

  res.json(
    ListProductsResponse.parse({
      items: rows.map((p) =>
        mapProduct(p, categoryMap.get(p.categoryId), brandMap.get(p.brandId)),
      ),
      total: count,
      page,
      limit,
    }),
  );
});

router.post(
  "/products",
  requireAuth("admin", "merchant"),
  async (req: AuthedRequest, res: Response): Promise<void> => {
    try {
      const body = req.body || {};
      await ensureTrialSchema().catch(() => {});
      if (!body.name?.trim()) { res.status(400).json({ error: "Product name is required." }); return; }
      if (!Number(body.categoryId)) { res.status(400).json({ error: "Please select a category." }); return; }
      if (!(Number(body.sellingPrice) > 0)) { res.status(400).json({ error: "Selling price must be more than ₹0." }); return; }
      if (Number(body.mrp) > 0 && Number(body.sellingPrice) > Number(body.mrp)) { res.status(400).json({ error: "Selling price cannot be more than MRP." }); return; }
      if (!body.sku?.trim()) body.sku = "TFX-" + Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 6).toUpperCase();
      const imageList = Array.isArray(body.images) ? body.images.filter((u: unknown) => typeof u === "string" && u.trim()) : [];
      if (imageList.length === 0) { res.status(400).json({ error: "At least one product photo is required." }); return; }

      const resolved = await resolveProductMerchant(req.auth!.role, req.auth!.userId, body.merchantId);
      if ("error" in resolved) { res.status(400).json({ error: resolved.error }); return; }
      const merchant = resolved.merchant;
      if (!body.brandName?.trim()) body.brandName = merchant.name;

      let brandId = Number(body.brandId);
      if (body.brandName) {
        const trimmedBrandName = body.brandName.trim();
        const slug = trimmedBrandName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)+/g, '');
        
        // Find existing brand by name case-insensitively
        const [existingBrand] = await db
          .select()
          .from(brandsTable)
          .where(ilike(brandsTable.name, trimmedBrandName));
        
        if (existingBrand) {
          brandId = existingBrand.id;
        } else {
          // Auto create brand
          const [newBrand] = await db
            .insert(brandsTable)
            .values({
              name: trimmedBrandName,
              slug: slug || `brand-${Date.now()}`,
            })
            .returning();
          brandId = newBrand!.id;
        }
      }

      const [existingSku] = await db
        .select()
        .from(productsTable)
        .where(eq(productsTable.sku, body.sku.trim()));

      if (existingSku) {
        res.status(400).json({ error: "Product SKU already exists. Please use a unique SKU." });
        return;
      }

      const [product] = await db
        .insert(productsTable)
        .values({
          name: body.name,
          description: body.description || '',
          sku: body.sku,
          barcode: body.barcode || null,
          qrCode: body.qrCode || null,
          categoryId: Number(body.categoryId),
          brandId: brandId,
          color: body.color || '',
          sizes: body.sizes || ['S', 'M', 'L'],
          fabric: body.fabric || '',
          occasion: body.occasion || '',
          mrp: (body.mrp || 0).toString(),
          sellingPrice: (body.sellingPrice || 0).toString(),
          purchaseCost: body.purchaseCost?.toString() || null,
          supplier: body.supplier || null,
          stock: Object.keys(cleanSizeStock(body.sizeStock)).length ? Object.values(cleanSizeStock(body.sizeStock)).reduce((a, b) => a + b, 0) : Math.max(0, Number(body.stock) || 0),
          status: PRODUCT_STATUSES.includes(body.status) ? body.status : "active",
          sizeStock: cleanSizeStock(body.sizeStock),
          warehouse: body.warehouse || null,
          rack: body.rack || null,
          images: imageList,
          merchantId: merchant.id,
        })
        .returning();

      await ensureMerchantServesSomewhere(merchant.id);

      const [category] = await db
        .select()
        .from(categoriesTable)
        .where(eq(categoriesTable.id, product!.categoryId));
      const [brand] = await db
        .select()
        .from(brandsTable)
        .where(eq(brandsTable.id, product!.brandId));

      res.status(201).json(mapProduct(product!, category, brand));
    } catch (err: any) {
      console.error("POST /products error:", err);
      res.status(500).json({ error: err.message || "Failed to create product" });
    }
  },
);

router.get("/products/:id", async (req: Request, res: Response): Promise<void> => {
  const id = parseInt(
    Array.isArray(req.params.id) ? req.params.id[0]! : req.params.id!,
    10,
  );
  const [product] = await db
    .select()
    .from(productsTable)
    .where(eq(productsTable.id, id));
  if (!product) {
    res.status(404).json({ error: "Product not found" });
    return;
  }
  if ((product as any).status && (product as any).status !== "active") {
    const tok = getBearerToken(req); const viewer = tok ? verifyToken(tok) : null;
    const allowed = !!viewer && (viewer.role === "admin" || (viewer.role === "merchant" && product.merchantId === viewer.userId));
    if (!allowed) { res.status(404).json({ error: "Product not found" }); return; }
  }
  const [category] = await db
    .select()
    .from(categoriesTable)
    .where(eq(categoriesTable.id, product.categoryId));
  const [brand] = await db
    .select()
    .from(brandsTable)
    .where(eq(brandsTable.id, product.brandId));
  res.json(GetProductResponse.parse(mapProduct(product, category, brand)));
});

router.patch(
  "/products/:id",
  requireAuth("admin", "merchant"),
  async (req: AuthedRequest, res: Response): Promise<void> => {
    const id = parseInt(
      Array.isArray(req.params.id) ? req.params.id[0]! : req.params.id!,
      10,
    );

    const [existing] = await db.select().from(productsTable).where(eq(productsTable.id, id));
    if (!existing) {
      res.status(404).json({ error: "Product not found" });
      return;
    }
    if (req.auth!.role === "merchant" && existing.merchantId !== req.auth!.userId) {
      res.status(403).json({ error: "You can only edit your own products" });
      return;
    }

    const parsed = UpdateProductBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }
    const { mrp, sellingPrice, purchaseCost, merchantId: _ignoredMerchantId, ...rest } = parsed.data as any;
    await ensureTrialSchema().catch(() => {});
    // Merchant assignment: only admin may (re)assign a product to a shop.
    // Read from the raw body because UpdateProductBody strips merchantId.
    let merchantPatch: { merchantId: number } | Record<string, never> = {};
    if ((req.body as any)?.merchantId !== undefined) {
      if (req.auth!.role !== "admin") {
        if (Number((req.body as any).merchantId) !== existing.merchantId) {
          res.status(403).json({ error: "Only admin can change which shop a product belongs to." });
          return;
        }
      } else {
        const resolved = await resolveProductMerchant("admin", req.auth!.userId, (req.body as any).merchantId);
        if ("error" in resolved) { res.status(400).json({ error: resolved.error }); return; }
        merchantPatch = { merchantId: resolved.merchant.id };
        await ensureMerchantServesSomewhere(resolved.merchant.id);
      }
    }
    const finalMrp = mrp !== undefined ? Number(mrp) : Number(existing.mrp);
    const finalPrice = sellingPrice !== undefined ? Number(sellingPrice) : Number(existing.sellingPrice);
    if (sellingPrice !== undefined && !(finalPrice > 0)) { res.status(400).json({ error: "Selling price must be more than ₹0." }); return; }
    if (finalMrp > 0 && finalPrice > finalMrp) { res.status(400).json({ error: "Selling price cannot be more than MRP." }); return; }
    if (rest.sizeStock !== undefined) {
      rest.sizeStock = cleanSizeStock(rest.sizeStock);
      if (Object.keys(rest.sizeStock).length && rest.stock === undefined)
        rest.stock = Object.values(rest.sizeStock as Record<string, number>).reduce((a, b) => a + b, 0);
    }
    if (rest.stock !== undefined) rest.stock = Math.max(0, Math.floor(Number(rest.stock) || 0));
    if (rest.images !== undefined && (!Array.isArray(rest.images) || rest.images.filter((u: unknown) => typeof u === 'string' && u.trim()).length === 0)) { res.status(400).json({ error: 'At least one product photo is required.' }); return; }
    const [product] = await db
      .update(productsTable)
      .set({
        ...rest,
        ...merchantPatch,
        ...(mrp !== undefined ? { mrp: mrp.toString() } : {}),
        ...(sellingPrice !== undefined
          ? { sellingPrice: sellingPrice.toString() }
          : {}),
        ...(purchaseCost !== undefined
          ? { purchaseCost: purchaseCost.toString() }
          : {}),
      })
      .where(eq(productsTable.id, id))
      .returning();

    if (!product) {
      res.status(404).json({ error: "Product not found" });
      return;
    }

    const [category] = await db
      .select()
      .from(categoriesTable)
      .where(eq(categoriesTable.id, product.categoryId));
    const [brand] = await db
      .select()
      .from(brandsTable)
      .where(eq(brandsTable.id, product.brandId));

    res.json(UpdateProductResponse.parse(mapProduct(product, category, brand)));
  },
);

router.delete(
  "/products/:id",
  requireAuth("admin", "merchant"),
  async (req: AuthedRequest, res: Response): Promise<void> => {
    const id = parseInt(
      Array.isArray(req.params.id) ? req.params.id[0]! : req.params.id!,
      10,
    );

    const [existing] = await db.select().from(productsTable).where(eq(productsTable.id, id));
    if (!existing) {
      res.status(404).json({ error: "Product not found" });
      return;
    }
    if (req.auth!.role === "merchant" && existing.merchantId !== req.auth!.userId) {
      res.status(403).json({ error: "You can only delete your own products" });
      return;
    }
    // Never wipe order/booking history: a product that has been ordered or
    // booked cannot be hard-deleted. Merchant/admin should set stock to 0
    // (hide from sale) instead so past orders stay intact.
    const [orderedItem] = await db
      .select({ id: orderItemsTable.id })
      .from(orderItemsTable)
      .where(eq(orderItemsTable.productId, id))
      .limit(1)
      .catch(() => []);
    const [bookedItem] = await db
      .select({ id: bookingProductsTable.id })
      .from(bookingProductsTable)
      .where(eq(bookingProductsTable.productId, id))
      .limit(1)
      .catch(() => []);
    if (orderedItem || bookedItem) {
      res.status(409).json({
        error: "This product has order/booking history and cannot be deleted. Set stock to 0 to stop selling it.",
      });
      return;
    }
    await db.delete(wishlistTable).where(eq(wishlistTable.productId, id)).catch(() => {});
    await db.delete(cartItemsTable).where(eq(cartItemsTable.productId, id)).catch(() => {});

    const [product] = await db
      .delete(productsTable)
      .where(eq(productsTable.id, id))
      .returning();
    if (!product) {
      res.status(404).json({ error: "Product not found" });
      return;
    }
    res.sendStatus(204);
  },
);

router.post(
  "/products/:id/duplicate",
  requireAuth("admin", "merchant"),
  async (req: AuthedRequest, res: Response): Promise<void> => {
    await ensureTrialSchema().catch(() => {});
    const id = parseInt(Array.isArray(req.params.id) ? req.params.id[0]! : req.params.id!, 10);
    const [src] = await db.select().from(productsTable).where(eq(productsTable.id, id));
    if (!src) { res.status(404).json({ error: "Product not found" }); return; }
    if (req.auth!.role === "merchant" && src.merchantId !== req.auth!.userId) { res.status(403).json({ error: "You can only duplicate your own products" }); return; }
    const { id: _id, createdAt: _c, ...copy } = src as any;
    const [product] = await db.insert(productsTable).values({
      ...copy,
      name: `${src.name} (Copy)`,
      sku: "TFX-" + Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 6).toUpperCase(),
      status: "draft",
      rating: "0",
    }).returning();
    const [category] = await db.select().from(categoriesTable).where(eq(categoriesTable.id, product!.categoryId));
    const [brand] = await db.select().from(brandsTable).where(eq(brandsTable.id, product!.brandId));
    res.status(201).json(mapProduct(product!, category, brand));
  },
);

router.post(
  "/products/bulk",
  requireAuth("admin", "merchant"),
  async (req: AuthedRequest, res: Response): Promise<void> => {
    await ensureTrialSchema().catch(() => {});
    const ids: number[] = Array.isArray(req.body?.ids) ? req.body.ids.map(Number).filter(Boolean) : [];
    const action = req.body?.action;
    if (!ids.length || !["stock0", "hide", "show", "draft"].includes(action)) { res.status(400).json({ error: "Select products and a valid action." }); return; }
    const patch: any = action === "stock0" ? { stock: 0 } : { status: action === "hide" ? "hidden" : action === "draft" ? "draft" : "active" };
    let updated = 0;
    for (const id of ids) {
      const [existing] = await db.select().from(productsTable).where(eq(productsTable.id, id));
      if (!existing) continue;
      if (req.auth!.role === "merchant" && existing.merchantId !== req.auth!.userId) continue;
      await db.update(productsTable).set(patch).where(eq(productsTable.id, id));
      updated++;
    }
    res.json({ updated });
  },
);

router.get("/reviews/me", requireAuth("customer"), async (req: AuthedRequest, res: Response): Promise<void> => {
  await ensureTrialSchema().catch(() => {});
  const customer = await getOrCreateCustomer(req.auth!.userId);
  const rows = await db.select().from(reviewsTable).where(eq(reviewsTable.customerId, customer.id));
  res.json(rows);
});

router.get("/products/:id/reviews", async (req: Request, res: Response): Promise<void> => {
  const id = parseInt(
    Array.isArray(req.params.id) ? req.params.id[0]! : req.params.id!,
    10,
  );
  const rows = await db
    .select({
      review: reviewsTable,
      customerName: usersTable.name,
    })
    .from(reviewsTable)
    .innerJoin(customersTable, eq(reviewsTable.customerId, customersTable.id))
    .innerJoin(usersTable, eq(customersTable.userId, usersTable.id))
    .where(eq(reviewsTable.productId, id));

  res.json(
    ListProductReviewsResponse.parse(
      rows.map(({ review, customerName }) => ({
        id: review.id,
        productId: review.productId,
        customerId: review.customerId,
        customerName,
        orderId: (review as any).orderId ?? null,
        rating: review.rating,
        comment: review.comment,
        createdAt: review.createdAt,
      })),
    ),
  );
});

router.post(
  "/products/:id/reviews",
  requireAuth("customer"),
  async (req: AuthedRequest, res: Response): Promise<void> => {
    const id = parseInt(
      Array.isArray(req.params.id) ? req.params.id[0]! : req.params.id!,
      10,
    );
    const rating = Number(req.body?.rating);
    const comment = typeof req.body?.comment === "string" ? req.body.comment.trim().slice(0, 1000) : null;
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) { res.status(400).json({ error: "Please select a star rating (1-5)." }); return; }
    await ensureTrialSchema().catch(() => {});
    const customer = await getOrCreateCustomer(req.auth!.userId);
    // Verified purchase only: item kept in Try & Buy, or order delivered/completed.
    const myOrders = await db.select().from(ordersTable).where(eq(ordersTable.customerId, customer.id));
    const wantedOrderId = Number(req.body?.orderId) || null;
    let eligibleOrderId: number | null = null;
    for (const order of myOrders) {
      if (wantedOrderId && order.id !== wantedOrderId) continue;
      const items = await db.select().from(orderItemsTable).where(eq(orderItemsTable.orderId, order.id));
      const item = items.find((i) => i.productId === id);
      if (!item) continue;
      const kept = item.itemStatus === "kept" || (item as any).trialStatus === "kept";
      const delivered = ["delivered", "completed", "selection_done", "return_completed"].includes(order.status);
      if (kept || (delivered && item.itemStatus !== "returned")) { eligibleOrderId = order.id; break; }
    }
    if (!eligibleOrderId) { res.status(403).json({ error: "You can review this dress after it is delivered / kept from your trial." }); return; }
    const [existingReview] = await db.select().from(reviewsTable)
      .where(and(eq(reviewsTable.customerId, customer.id), eq(reviewsTable.productId, id), eq(reviewsTable.orderId, eligibleOrderId)));
    if (existingReview) { res.status(409).json({ error: "You already reviewed this dress for this order." }); return; }
    const [review] = await db
      .insert(reviewsTable)
      .values({ rating, comment, productId: id, customerId: customer.id, orderId: eligibleOrderId })
      .returning();
    // Refresh product average rating shown in catalog
    const all = await db.select().from(reviewsTable).where(eq(reviewsTable.productId, id));
    const avg = all.length ? all.reduce((a, r) => a + r.rating, 0) / all.length : 0;
    await db.update(productsTable).set({ rating: avg.toFixed(2) }).where(eq(productsTable.id, id)).catch(() => {});

    const [user] = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.id, req.auth!.userId));

    res.status(201).json(
      CreateProductReviewResponse.parse({
        id: review!.id,
        productId: review!.productId,
        customerId: review!.customerId,
        customerName: user?.name ?? "Customer",
        rating: review!.rating,
        comment: review!.comment,
        createdAt: review!.createdAt,
      }),
    );
  },
);

export default router;
