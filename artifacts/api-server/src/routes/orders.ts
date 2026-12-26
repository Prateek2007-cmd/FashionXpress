import { Router, type IRouter, type Request, type Response } from "express";
import { eq, inArray, and, desc } from "drizzle-orm";
import { db, ordersTable, orderItemsTable, productsTable, customersTable, usersTable, cartItemsTable } from "@workspace/db";
import { requireAuth, type AuthedRequest } from "../middlewares/auth.js";
import { getOrCreateCustomer } from "./customers.js";

import { ensureTrialSchema } from "../lib/ensure-schema.js";

const router: IRouter = Router();

// Ensure orders/order_items columns exist before any insert/select.
router.use(async (_req, _res, next) => {
  await ensureTrialSchema();
  next();
});

function generateOrderNumber(): string {
  const random = Math.random().toString(36).slice(2, 8).toUpperCase();
  return `ORD-${Date.now().toString().slice(-6)}${random}`;
}

router.post(
  "/orders",
  requireAuth("customer", "admin"),
  async (req: AuthedRequest, res: Response): Promise<void> => {
    try {
      const customer = await getOrCreateCustomer(req.auth!.userId);
      const { productId, quantity, color, size, shippingAddress, specialRequirements } = req.body;

      const [product] = await db
        .select()
        .from(productsTable)
        .where(eq(productsTable.id, productId));

      if (!product) {
        res.status(404).json({ error: "Product not found" });
        return;
      }

      const totalAmount = (parseFloat(product.sellingPrice) * quantity).toFixed(2);

      const [order] = await db
        .insert(ordersTable)
        .values({
          orderNumber: generateOrderNumber(),
          customerId: customer.id,
          totalAmount,
          shippingAddress,
          specialRequirements,
        })
        .returning();

      const [orderItem] = await db
        .insert(orderItemsTable)
        .values({
          orderId: order!.id,
          productId,
          quantity,
          priceAtSale: product.sellingPrice,
          color,
          size,
        })
        .returning();

      res.status(201).json({
        ...order,
        items: [{ ...orderItem, product }],
      });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  }
);

router.get(
  "/orders/me",
  requireAuth("customer", "admin"),
  async (req: AuthedRequest, res: Response): Promise<void> => {
    try {
      const customer = await getOrCreateCustomer(req.auth!.userId);
      const orders = await db
        .select()
        .from(ordersTable)
        .where(eq(ordersTable.customerId, customer.id))
        .orderBy(desc(ordersTable.createdAt));

      const items = await db.select().from(orderItemsTable);
      const products = await db.select().from(productsTable);

      const result = orders.map((o) => {
        const orderItems = items
          .filter((i) => i.orderId === o.id)
          .map((i) => ({
            ...i,
            product: products.find((p) => p.id === i.productId),
          }));
        return { ...o, items: orderItems };
      });

      res.json(result);
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  }
);

router.get(
  "/orders",
  requireAuth("admin"),
  async (req: Request, res: Response): Promise<void> => {
    try {
      const orders = await db
        .select({
          order: ordersTable,
          customer: customersTable,
          user: usersTable,
        })
        .from(ordersTable)
        .innerJoin(customersTable, eq(ordersTable.customerId, customersTable.id))
        .innerJoin(usersTable, eq(customersTable.userId, usersTable.id));

      const items = await db.select().from(orderItemsTable);
      const products = await db.select().from(productsTable);
      const merchantUsers = await db.select().from(usersTable).where(eq(usersTable.role, "merchant"));
      const merchantName = (id: any) => merchantUsers.find((m) => m.id === id)?.name ?? null;

      const result = orders.map(({ order, customer, user }) => {
        const orderItems = items
          .filter((i) => i.orderId === order.id)
          .map((i) => {
            const product = products.find((p) => p.id === i.productId);
            return { ...i, product, merchantName: merchantName((product as any)?.merchantId) };
          });
        const merchantId = (order as any).merchantId ?? (orderItems[0]?.product as any)?.merchantId ?? null;
        return {
          ...order,
          merchant: merchantId ? { id: merchantId, name: merchantName(merchantId) } : null,
          merchantName: merchantName(merchantId),
          customer: {
            ...customer,
            name: user.name,
            email: user.email,
            phone: user.phone,
          },
          items: orderItems,
        };
      });

      res.json(result);
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  }
);

router.post(
  "/orders/checkout",
  requireAuth("customer", "admin"),
  async (req: AuthedRequest, res: Response): Promise<void> => {
    res.status(400).json({
      error:
        "Cash on Delivery is not available. Please complete prepaid checkout via Razorpay (/api/payments/create-order).",
    });
  }
);

router.get(
  "/orders/merchant",
  requireAuth("merchant"),
  async (req: AuthedRequest, res: Response): Promise<void> => {
    try {
      const merchantId = req.auth!.userId;

      const items = await db
        .select({
          orderItem: orderItemsTable,
          product: productsTable,
        })
        .from(orderItemsTable)
        .innerJoin(productsTable, eq(orderItemsTable.productId, productsTable.id))
        .where(eq(productsTable.merchantId, merchantId));

      if (items.length === 0) {
        res.json([]);
        return;
      }

      const orderIds = Array.from(new Set(items.map(i => i.orderItem.orderId)));

      const orders = await db
        .select({
          order: ordersTable,
          customer: customersTable,
          user: usersTable,
        })
        .from(ordersTable)
        .innerJoin(customersTable, eq(ordersTable.customerId, customersTable.id))
        .innerJoin(usersTable, eq(customersTable.userId, usersTable.id))
        .where(inArray(ordersTable.id, orderIds));

      const result = orders.map(({ order, customer, user }) => {
        const orderItems = items
          .filter(i => i.orderItem.orderId === order.id)
          .map(i => ({
            ...i.orderItem,
            product: i.product,
          }));

        return {
          ...order,
          customer: {
            ...customer,
            name: user.name,
            email: user.email,
            phone: user.phone,
          },
          items: orderItems,
        };
      });

      res.json(result);
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  }
);

router.patch(
  "/orders/:id/status",
  requireAuth("merchant", "admin"),
  async (req: AuthedRequest, res: Response): Promise<void> => {
    try {
      const orderId = parseInt(req.params.id as string, 10);
      const { status } = req.body;

      const allowedStatuses = ["pending", "approved", "rejected", "confirmed", "processing", "shipped", "delivered", "cancelled"];
      if (!allowedStatuses.includes(status)) {
        res.status(400).json({ error: "Invalid status" });
        return;
      }

      if (req.auth!.role === "merchant") {
        const merchantId = req.auth!.userId;
        const merchantItems = await db
          .select()
          .from(orderItemsTable)
          .innerJoin(productsTable, eq(orderItemsTable.productId, productsTable.id))
          .where(and(
            eq(orderItemsTable.orderId, orderId),
            eq(productsTable.merchantId, merchantId)
          ));

        if (merchantItems.length === 0) {
          res.status(403).json({ error: "Unauthorized to update this order" });
          return;
        }
      }

      const [existingOrder] = await db.select().from(ordersTable).where(eq(ordersTable.id, orderId));
      if (!existingOrder) { res.status(404).json({ error: "Order not found" }); return; }
      const PAID = ["paid","authorised","captured","partially_captured","partially_refunded"];
      if (["approved","confirmed","processing","shipped","delivered"].includes(status) && !PAID.includes(existingOrder.paymentStatus)) {
        res.status(409).json({ error: "Payment pending — unpaid orders cannot be approved or confirmed." }); return;
      }
      const [updatedOrder] = await db
        .update(ordersTable)
        .set({ status })
        .where(eq(ordersTable.id, orderId))
        .returning();

      if (!updatedOrder) {
        res.status(404).json({ error: "Order not found" });
        return;
      }

      res.json(updatedOrder);
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  }
);

export default router;
