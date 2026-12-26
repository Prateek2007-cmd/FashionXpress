import { pgTable, serial, integer, text, timestamp, numeric, date, uniqueIndex } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { usersTable } from "./users.js";

// Admin-editable platform settings (e.g. default commission %, commission basis).
export const platformSettingsTable = pgTable("platform_settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
export type PlatformSetting = typeof platformSettingsTable.$inferSelect;

// Weekly merchant payout record. Amounts are frozen when marked paid so a
// later commission edit never rewrites a paid (or recorded) week.
export const merchantPayoutsTable = pgTable("merchant_payouts", {
  id: serial("id").primaryKey(),
  merchantId: integer("merchant_id").notNull().references(() => usersTable.id, { onDelete: "cascade" }),
  weekStart: date("week_start").notNull(),
  weekEnd: date("week_end").notNull(),
  grossKept: numeric("gross_kept", { precision: 12, scale: 2 }).notNull().default("0"),
  couponDiscount: numeric("coupon_discount", { precision: 12, scale: 2 }).notNull().default("0"),
  commissionAmount: numeric("commission_amount", { precision: 12, scale: 2 }).notNull().default("0"),
  payableAmount: numeric("payable_amount", { precision: 12, scale: 2 }).notNull().default("0"),
  commissionRates: text("commission_rates"),
  orderCount: integer("order_count").notNull().default(0),
  status: text("status", { enum: ["pending", "paid"] }).notNull().default("pending"),
  paidAt: timestamp("paid_at", { withTimezone: true }),
  utr: text("utr"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("merchant_payouts_merchant_week_idx").on(t.merchantId, t.weekStart)]);
export const insertMerchantPayoutSchema = createInsertSchema(merchantPayoutsTable).omit({ id: true, createdAt: true, updatedAt: true });
export type InsertMerchantPayout = z.infer<typeof insertMerchantPayoutSchema>;
export type MerchantPayout = typeof merchantPayoutsTable.$inferSelect;
