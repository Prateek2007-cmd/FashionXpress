import {
  pgTable,
  serial,
  integer,
  text,
  timestamp,
  numeric,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { customersTable } from "./customers";
import { productsTable } from "./catalog";

export const ordersTable = pgTable("orders", {
  id: serial("id").primaryKey(),
  orderNumber: text("order_number").notNull().unique(),
  customerId: integer("customer_id")
    .notNull()
    .references(() => customersTable.id, { onDelete: "cascade" }),
  status: text("status", {
    enum: ["pending", "confirmed", "processing", "shipped", "delivered", "cancelled"],
  })
    .notNull()
    .default("pending"),
  deliveryMode: text("delivery_mode", {
    enum: ["express", "try_buy"],
  })
    .notNull()
    .default("express"),
  subtotalAmount: numeric("subtotal_amount", { precision: 10, scale: 2 }),
  couponCode: text("coupon_code"),
  discountAmount: numeric("discount_amount", { precision: 10, scale: 2 })
    .notNull()
    .default("0"),
  deliveryCharge: numeric("delivery_charge", { precision: 10, scale: 2 })
    .notNull()
    .default("0"),
  totalAmount: numeric("total_amount", { precision: 10, scale: 2 }).notNull(),
  paymentMethod: text("payment_method", {
    enum: ["razorpay", "upi", "card", "wallet", "netbanking"],
  })
    .notNull()
    .default("razorpay"),
  paymentStatus: text("payment_status", {
    enum: ["pending", "paid", "failed", "refunded", "partially_refunded"],
  })
    .notNull()
    .default("pending"),
  razorpayOrderId: text("razorpay_order_id"),
  razorpayPaymentId: text("razorpay_payment_id"),
  razorpaySignature: text("razorpay_signature"),
  refundStatus: text("refund_status", {
    enum: ["none", "initiated", "processed", "failed"],
  })
    .notNull()
    .default("none"),
  refundId: text("refund_id"),
  refundAmount: numeric("refund_amount", { precision: 10, scale: 2 })
    .notNull()
    .default("0"),
  refundReason: text("refund_reason"),
  deliveryOtpCode: text("delivery_otp_code"),
  deliveryOtpVerifiedAt: timestamp("delivery_otp_verified_at", { withTimezone: true }),
  bookingId: integer("booking_id"),
  addressId: integer("address_id"),
  shippingAddress: text("shipping_address").notNull(),
  specialRequirements: text("special_requirements"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});
export const insertOrderSchema = createInsertSchema(ordersTable).omit({
  id: true,
  createdAt: true,
});
export type InsertOrder = z.infer<typeof insertOrderSchema>;
export type Order = typeof ordersTable.$inferSelect;

export const orderItemsTable = pgTable("order_items", {
  id: serial("id").primaryKey(),
  orderId: integer("order_id")
    .notNull()
    .references(() => ordersTable.id, { onDelete: "cascade" }),
  productId: integer("product_id")
    .notNull()
    .references(() => productsTable.id),
  quantity: integer("quantity").notNull().default(1),
  priceAtSale: numeric("price_at_sale", { precision: 10, scale: 2 }).notNull(),
  color: text("color").notNull(),
  size: text("size").notNull(),
  itemStatus: text("item_status", {
    enum: ["pending", "kept", "returned"],
  })
    .notNull()
    .default("pending"),
  refundedAmount: numeric("refunded_amount", { precision: 10, scale: 2 })
    .notNull()
    .default("0"),
});
export const insertOrderItemSchema = createInsertSchema(orderItemsTable).omit({
  id: true,
});
export type InsertOrderItem = z.infer<typeof insertOrderItemSchema>;
export type OrderItem = typeof orderItemsTable.$inferSelect;
