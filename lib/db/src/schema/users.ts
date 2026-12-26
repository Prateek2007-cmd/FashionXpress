import { pgTable, serial, text, timestamp, boolean, numeric } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const usersTable = pgTable("users", {
  id: serial("id").primaryKey(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  name: text("name").notNull(),
  phone: text("phone"),
  role: text("role", { enum: ["customer", "admin", "executive", "merchant"] })
    .notNull()
    .default("customer"),
  pincode: text("pincode"),
  address: text("address"),
  isActive: boolean("is_active").notNull().default(true),
  storeTimings: text("store_timings"),
  holidayMode: boolean("holiday_mode").notNull().default(false),
  // Merchant commission % (admin-editable; null = legacy brand rate / global default)
  commissionRate: numeric("commission_rate", { precision: 5, scale: 2 }),
  storeLat: numeric("store_lat", { precision: 10, scale: 6 }),
  storeLng: numeric("store_lng", { precision: 10, scale: 6 }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const insertUserSchema = createInsertSchema(usersTable).omit({
  id: true,
  createdAt: true,
});
export type InsertUser = z.infer<typeof insertUserSchema>;
export type User = typeof usersTable.$inferSelect;
