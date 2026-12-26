import { eq } from "drizzle-orm";
import { db, couponsTable } from "@workspace/db";
import { ensureTrialSchema } from "./ensure-schema.js";

export const DEFAULT_COUPONS = [
  {
    code: "FIRST50",
    title: "Get FLAT ₹50 on your first 2 orders above ₹500.",
    description: "Save ₹50 off with this code",
    discountType: "flat" as const,
    discountValue: "50.00",
    maxDiscount: "50.00",
    minOrder: "500.00",
    isFirstOrderOnly: true,
    maxOrdersForUser: 2,
    terms: [
      "Valid on your first 2 paid orders only.",
      "Minimum cart value ₹500.",
      "Cannot be combined with other offers.",
      "Valid on all categories.",
    ],
    isActive: true,
  },
  {
    code: "STYLE10",
    title: "Get 10% off on orders above ₹1000.",
    description: "Save 10% (up to ₹300) with this code",
    discountType: "percent" as const,
    discountValue: "10.00",
    maxDiscount: "300.00",
    minOrder: "1000.00",
    isFirstOrderOnly: false,
    maxOrdersForUser: null,
    terms: [
      "Valid on all products.",
      "Minimum cart value ₹1000.",
      "Maximum discount ₹300.",
    ],
    isActive: true,
  },
];

let seedPromise: Promise<void> | null = null;

export function ensureDefaultCoupons(): Promise<void> {
  if (!seedPromise) {
    seedPromise = seedDefaultCoupons().catch(() => { seedPromise = null; });
  }
  return seedPromise;
}

async function seedDefaultCoupons() {
  try {
    await ensureTrialSchema();
    const existing = await db.select().from(couponsTable).limit(1);
    if (existing.length === 0) {
      for (const coupon of DEFAULT_COUPONS) {
        await db
          .insert(couponsTable)
          .values(coupon)
          .onConflictDoNothing({ target: couponsTable.code });
      }
    }
    // FIRST50 is ₹50 (not ₹250): correct any row seeded before the fix.
    await db.update(couponsTable).set({ title: "Get FLAT ₹50 on your first 2 orders above ₹500.", description: "Save ₹50 off with this code", discountValue: "50.00", maxDiscount: "50.00" }).where(eq(couponsTable.code, "FIRST50"));
  } catch (err) {
    console.warn("[Coupons] Could not seed default coupons:", err);
  }
}

export async function getCouponByCode(code: string) {
  await ensureDefaultCoupons();
  const normalized = code.trim().toUpperCase();
  const [found] = await db
    .select()
    .from(couponsTable)
    .where(eq(couponsTable.code, normalized));
  return found ?? null;
}

export function computeCouponDiscount(params: {
  coupon: typeof couponsTable.$inferSelect;
  subtotal: number;
  paidOrderCount: number;
  usageCount?: number;
}): { valid: boolean; discount: number; message?: string } {
  const { coupon, subtotal, paidOrderCount, usageCount } = params;

  if ((coupon as any).approvalStatus && (coupon as any).approvalStatus !== "approved") {
    return { valid: false, discount: 0, message: "This coupon is not approved yet." };
  }
  if (!coupon.isActive) {
    return { valid: false, discount: 0, message: "This coupon is no longer active." };
  }
  if (subtotal <= 0) {
    return { valid: false, discount: 0, message: (coupon as any).merchantId ? "This coupon applies only to that shop's products. Add an eligible product first." : "Add a product first." };
  }
  if (coupon.expiresAt && new Date(coupon.expiresAt).getTime() < Date.now()) {
    return { valid: false, discount: 0, message: "This coupon has expired." };
  }
  const minOrder = Number(coupon.minOrder || 0);
  if (subtotal < minOrder) {
    return {
      valid: false,
      discount: 0,
      message: `Minimum order value of ₹${minOrder} required.`,
    };
  }
  if (
    coupon.usageLimit !== null &&
    coupon.usageLimit !== undefined &&
    usageCount !== undefined &&
    usageCount >= coupon.usageLimit
  ) {
    return {
      valid: false,
      discount: 0,
      message: "This coupon has reached its usage limit.",
    };
  }
  if (
    coupon.maxOrdersForUser !== null &&
    coupon.maxOrdersForUser !== undefined &&
    paidOrderCount >= coupon.maxOrdersForUser
  ) {
    return {
      valid: false,
      discount: 0,
      message: `Valid only on your first ${coupon.maxOrdersForUser} orders.`,
    };
  }

  let discount = 0;
  const val = Number(coupon.discountValue || 0);
  if (coupon.discountType === "flat") {
    discount = val;
  } else {
    discount = Math.round((subtotal * val) / 100);
    if (coupon.maxDiscount) {
      discount = Math.min(discount, Number(coupon.maxDiscount));
    }
  }
  discount = Math.max(0, Math.min(discount, subtotal));
  return { valid: true, discount };
}
