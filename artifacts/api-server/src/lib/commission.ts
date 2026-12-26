// Merchant commission + weekly payouts.
//
// Rules (confirmed by Snehil, 2026-12-27):
// - Admin edits commission % per merchant and the global/default % for new
//   merchants. Edits apply to FUTURE orders only.
// - The rate + basis are snapshotted on each order item at order time, and
//   the commission/payable amounts are snapshotted when items are kept, so
//   history (old orders, paid/unpaid past weeks) never rewrites.
// - Commission basis is an admin setting: before or after platform discount.
//   Merchant-coupon discount is always borne by the merchant (existing
//   behaviour); platform-coupon discount only reduces the taxable amount
//   when basis = after_platform_discount (default preserves old behaviour).
import { and, desc, eq, inArray } from "drizzle-orm";
import {
  db, usersTable, brandsTable, ordersTable, orderItemsTable, productsTable,
  couponsTable, platformSettingsTable, merchantPayoutsTable,
} from "@workspace/db";
import { ensureTrialSchema } from "./ensure-schema.js";

export type CommissionBasis = "before_platform_discount" | "after_platform_discount";
export interface CommissionSettings { defaultCommissionRate: number; commissionBasis: CommissionBasis; }

// Only used until admin saves a default in platform_settings; the saved
// setting is the source of truth and is editable in Admin > Merchants.
const FALLBACK_DEFAULT_RATE = 10;
const round2 = (n: number) => Math.round(n * 100) / 100;
export const merchantSlug = (name: string) =>
  name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");

export async function getCommissionSettings(): Promise<CommissionSettings> {
  await ensureTrialSchema();
  const rows = await db.select().from(platformSettingsTable)
    .where(inArray(platformSettingsTable.key, ["default_commission_rate", "commission_basis"]))
    .catch(() => []);
  const map = new Map(rows.map((r) => [r.key, r.value]));
  const rate = Number(map.get("default_commission_rate"));
  return {
    defaultCommissionRate: Number.isFinite(rate) && rate >= 0 && rate <= 50 ? rate : FALLBACK_DEFAULT_RATE,
    commissionBasis: map.get("commission_basis") === "after_platform_discount"
      ? "after_platform_discount" : "before_platform_discount",
  };
}

export async function saveCommissionSettings(patch: Partial<CommissionSettings>): Promise<CommissionSettings> {
  await ensureTrialSchema();
  const entries: Array<[string, string]> = [];
  if (patch.defaultCommissionRate !== undefined) entries.push(["default_commission_rate", Number(patch.defaultCommissionRate).toFixed(2)]);
  if (patch.commissionBasis !== undefined) entries.push(["commission_basis", patch.commissionBasis]);
  for (const [key, value] of entries) {
    await db.insert(platformSettingsTable).values({ key, value, updatedAt: new Date() })
      .onConflictDoUpdate({ target: platformSettingsTable.key, set: { value, updatedAt: new Date() } });
  }
  return getCommissionSettings();
}

/** Current rate for a merchant: explicit user rate > legacy brand-slug rate > global default. */
export async function resolveMerchantCommissionRate(merchant: { id: number; name: string; commissionRate?: string | null }): Promise<number> {
  if (merchant.commissionRate != null && merchant.commissionRate !== "") return Number(merchant.commissionRate);
  const [brand] = await db.select().from(brandsTable).where(eq(brandsTable.slug, merchantSlug(merchant.name))).catch(() => []);
  if (brand) return Number(brand.commissionRate);
  return (await getCommissionSettings()).defaultCommissionRate;
}

export async function resolveMerchantCommissionRateById(merchantId: number | null | undefined): Promise<number> {
  if (!merchantId) return (await getCommissionSettings()).defaultCommissionRate;
  const [merchant] = await db.select().from(usersTable).where(eq(usersTable.id, merchantId));
  if (!merchant) return (await getCommissionSettings()).defaultCommissionRate;
  return resolveMerchantCommissionRate(merchant);
}

/** Admin edit: applies to future orders only (existing items keep snapshots). */
export async function setMerchantCommissionRate(merchantId: number, rate: number) {
  await ensureTrialSchema();
  const [merchant] = await db.select().from(usersTable)
    .where(and(eq(usersTable.id, merchantId), eq(usersTable.role, "merchant")));
  if (!merchant) return null;
  await db.update(usersTable).set({ commissionRate: rate.toFixed(2) }).where(eq(usersTable.id, merchantId));
  // Keep the legacy brand row in sync so Brands & Commission stays consistent.
  const slug = merchantSlug(merchant.name);
  const [brand] = await db.select().from(brandsTable).where(eq(brandsTable.slug, slug));
  if (brand) await db.update(brandsTable).set({ commissionRate: rate.toFixed(2) }).where(eq(brandsTable.id, brand.id));
  else await db.insert(brandsTable).values({ name: merchant.name, slug, commissionRate: rate.toFixed(2) }).catch(() => {});
  return { ...merchant, commissionRate: rate.toFixed(2) };
}

export async function commissionSnapshotForMerchant(merchantId: number | null | undefined) {
  const [rate, settings] = await Promise.all([
    resolveMerchantCommissionRateById(merchantId), getCommissionSettings(),
  ]);
  return {
    commissionRateSnapshot: rate.toFixed(2),
    commissionBasisSnapshot: settings.commissionBasis,
  };
}

export function computeSettlement(input: {
  gross: number; discountAllocated: number; isMerchantCoupon: boolean;
  rate: number; basis: CommissionBasis;
}) {
  const discountBorne = input.isMerchantCoupon || input.basis === "after_platform_discount"
    ? Math.min(input.discountAllocated, input.gross) : 0;
  const taxable = Math.max(0, input.gross - discountBorne);
  const commission = round2((taxable * input.rate) / 100);
  return { taxable: round2(taxable), discountBorne: round2(discountBorne), commission, payable: round2(taxable - commission) };
}

/**
 * Snapshot commission amount + merchant payable on kept items of an order.
 * Uses each item's order-time rate/basis snapshot; legacy items without a
 * snapshot fall back to the merchant's current rate (and get frozen now).
 */
export async function snapshotKeptItemSettlements(order: any, keptItemIds?: number[]) {
  await ensureTrialSchema();
  const rows = await db.select({ item: orderItemsTable, product: productsTable })
    .from(orderItemsTable).innerJoin(productsTable, eq(orderItemsTable.productId, productsTable.id))
    .where(eq(orderItemsTable.orderId, order.id));
  const grossTotal = rows.reduce((s, r) => s + Number(r.item.priceAtSale) * r.item.quantity, 0);
  const discountTotal = Number(order.discountAmount || 0);
  let coupon: any = null;
  if (order.couponCode) {
    [coupon] = await db.select().from(couponsTable).where(eq(couponsTable.code, order.couponCode)).catch(() => []);
  }
  const settings = await getCommissionSettings();
  let commissionTotal = 0, payableTotal = 0, saleTotal = 0;
  for (const { item, product } of rows) {
    const kept = keptItemIds ? keptItemIds.includes(item.id)
      : item.trialStatus === "kept" || item.itemStatus === "kept";
    if (!kept) continue;
    const gross = Number(item.priceAtSale) * item.quantity;
    const merchantId = item.merchantId ?? order.merchantId ?? product.merchantId;
    const rate = item.commissionRateSnapshot != null
      ? Number(item.commissionRateSnapshot)
      : await resolveMerchantCommissionRateById(merchantId);
    const basis = (item.commissionBasisSnapshot as CommissionBasis) || settings.commissionBasis;
    const alloc = grossTotal > 0 ? (discountTotal * gross) / grossTotal : 0;
    const s = computeSettlement({
      gross, discountAllocated: alloc,
      isMerchantCoupon: !!coupon && coupon.merchantId != null && coupon.merchantId === merchantId,
      rate, basis,
    });
    await db.update(orderItemsTable).set({
      commissionRateSnapshot: rate.toFixed(2), commissionBasisSnapshot: basis,
      commissionAmount: s.commission.toFixed(2), merchantPayableAmount: s.payable.toFixed(2),
    }).where(eq(orderItemsTable.id, item.id));
    commissionTotal += s.commission; payableTotal += s.payable; saleTotal += gross;
  }
  await db.update(ordersTable).set({
    commissionAmount: round2(commissionTotal).toFixed(2),
    merchantPayableAmount: round2(payableTotal).toFixed(2),
  }).where(eq(ordersTable.id, order.id)).catch(() => {});
  return { saleTotal: round2(saleTotal), commissionTotal: round2(commissionTotal), payableTotal: round2(payableTotal) };
}

// ── Weekly payouts (Mon–Sun, Asia/Kolkata) ──────────────────────────────────
export function istWeekRange(date: Date): { weekStart: string; weekEnd: string } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit", weekday: "short",
  }).formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const ist = new Date(Date.UTC(Number(get("year")), Number(get("month")) - 1, Number(get("day"))));
  const dow = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(get("weekday"));
  const monday = new Date(ist); monday.setUTCDate(ist.getUTCDate() - ((dow + 6) % 7));
  const sunday = new Date(monday); sunday.setUTCDate(monday.getUTCDate() + 6);
  const fmt = (d: Date) => d.toISOString().slice(0, 10);
  return { weekStart: fmt(monday), weekEnd: fmt(sunday) };
}

export interface WeeklyPayout {
  id: number | null; merchantId: number; merchantName: string;
  weekStart: string; weekEnd: string; grossKept: number; couponDiscount: number;
  commission: number; payable: number; status: "pending" | "paid";
  paidAt: string | null; utr: string | null; orderCount: number; commissionRates: number[];
}

const SETTLED_ORDER_STATUSES = ["selection_done", "returning_to_merchant", "completed", "delivered", "return_requested"];

export async function computeWeeklyPayouts(onlyMerchantId?: number): Promise<WeeklyPayout[]> {
  await ensureTrialSchema();
  const rows = await db.select({ item: orderItemsTable, order: ordersTable, product: productsTable })
    .from(orderItemsTable)
    .innerJoin(ordersTable, eq(orderItemsTable.orderId, ordersTable.id))
    .innerJoin(productsTable, eq(orderItemsTable.productId, productsTable.id));
  const merchants = await db.select().from(usersTable).where(eq(usersTable.role, "merchant"));
  const merchantById = new Map(merchants.map((m) => [m.id, m]));
  const settings = await getCommissionSettings();
  const rateCache = new Map<number, number>();
  const rateFor = async (id: number) => {
    if (!rateCache.has(id)) {
      const m = merchantById.get(id);
      rateCache.set(id, m ? await resolveMerchantCommissionRate(m) : settings.defaultCommissionRate);
    }
    return rateCache.get(id)!;
  };
  const groups = new Map<string, WeeklyPayout & { orders: Set<number>; rates: Set<number> }>();
  for (const { item, order, product } of rows) {
    const kept = item.trialStatus === "kept" || item.itemStatus === "kept";
    if (!kept || !SETTLED_ORDER_STATUSES.includes(order.status)) continue;
    const merchantId = item.merchantId ?? order.merchantId ?? product.merchantId;
    if (!merchantId || (onlyMerchantId && merchantId !== onlyMerchantId)) continue;
    const when = order.completedAt ?? order.deliveredAt ?? order.selectionOtpVerifiedAt ?? order.createdAt;
    const { weekStart, weekEnd } = istWeekRange(new Date(when));
    const key = `${merchantId}:${weekStart}`;
    const gross = Number(item.priceAtSale) * item.quantity;
    const rate = item.commissionRateSnapshot != null ? Number(item.commissionRateSnapshot) : await rateFor(merchantId);
    // Prefer frozen snapshot amounts; legacy items computed from snapshot/current rate.
    const commission = item.commissionAmount != null ? Number(item.commissionAmount)
      : round2((gross * rate) / 100);
    const payable = item.merchantPayableAmount != null ? Number(item.merchantPayableAmount)
      : round2(gross - commission);
    const discountBorne = round2(Math.max(0, gross - commission - payable));
    const g = groups.get(key) ?? {
      id: null, merchantId, merchantName: merchantById.get(merchantId)?.name ?? `Merchant #${merchantId}`,
      weekStart, weekEnd, grossKept: 0, couponDiscount: 0, commission: 0, payable: 0,
      status: "pending" as const, paidAt: null, utr: null, orderCount: 0,
      commissionRates: [], orders: new Set<number>(), rates: new Set<number>(),
    };
    g.grossKept = round2(g.grossKept + gross);
    g.couponDiscount = round2(g.couponDiscount + discountBorne);
    g.commission = round2(g.commission + commission);
    g.payable = round2(g.payable + payable);
    g.orders.add(order.id); g.rates.add(rate);
    groups.set(key, g);
  }
  // Merge recorded payouts: paid records are frozen and win over recomputation.
  const records = await db.select().from(merchantPayoutsTable)
    .where(onlyMerchantId ? eq(merchantPayoutsTable.merchantId, onlyMerchantId) : undefined)
    .orderBy(desc(merchantPayoutsTable.weekStart)).catch(() => []);
  for (const r of records) {
    const key = `${r.merchantId}:${String(r.weekStart).slice(0, 10)}`;
    const existing = groups.get(key);
    const base: WeeklyPayout & { orders: Set<number>; rates: Set<number> } = existing ?? {
      id: r.id, merchantId: r.merchantId,
      merchantName: merchantById.get(r.merchantId)?.name ?? `Merchant #${r.merchantId}`,
      weekStart: String(r.weekStart).slice(0, 10), weekEnd: String(r.weekEnd).slice(0, 10),
      grossKept: 0, couponDiscount: 0, commission: 0, payable: 0, status: "pending",
      paidAt: null, utr: null, orderCount: 0, commissionRates: [],
      orders: new Set(), rates: new Set(),
    };
    base.id = r.id;
    if (r.status === "paid") {
      base.grossKept = Number(r.grossKept); base.couponDiscount = Number(r.couponDiscount);
      base.commission = Number(r.commissionAmount); base.payable = Number(r.payableAmount);
      base.orderCount = r.orderCount; base.status = "paid";
      base.paidAt = r.paidAt ? new Date(r.paidAt).toISOString() : null; base.utr = r.utr;
      base.rates = new Set((r.commissionRates ?? "").split(",").filter(Boolean).map(Number));
    }
    groups.set(key, base);
  }
  return [...groups.values()]
    .map(({ orders, rates, ...p }) => ({
      ...p, orderCount: p.status === "paid" ? p.orderCount : orders.size,
      commissionRates: [...rates].sort((a, b) => a - b),
    }))
    .sort((a, b) => b.weekStart.localeCompare(a.weekStart) || a.merchantName.localeCompare(b.merchantName));
}

export async function markWeeklyPayoutPaid(input: {
  merchantId: number; weekStart: string; paidAt?: string | null; utr?: string | null;
}): Promise<{ ok: true; payout: WeeklyPayout } | { ok: false; status: number; error: string }> {
  await ensureTrialSchema();
  const weekStart = String(input.weekStart || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(weekStart)) return { ok: false, status: 400, error: "weekStart (YYYY-MM-DD) is required" };
  const utr = String(input.utr || "").trim();
  if (!utr) return { ok: false, status: 400, error: "UTR / transaction reference is required to mark paid" };
  const paidAt = input.paidAt ? new Date(input.paidAt) : new Date();
  if (Number.isNaN(paidAt.getTime())) return { ok: false, status: 400, error: "Invalid paid date" };
  const [existing] = await db.select().from(merchantPayoutsTable)
    .where(and(eq(merchantPayoutsTable.merchantId, input.merchantId), eq(merchantPayoutsTable.weekStart, weekStart)));
  if (existing?.status === "paid") return { ok: false, status: 409, error: "This week is already marked paid" };
  const computed = (await computeWeeklyPayouts(input.merchantId)).find((p) => p.weekStart === weekStart);
  if (!computed || computed.payable <= 0) return { ok: false, status: 404, error: "No payable amount found for this merchant/week" };
  const values = {
    merchantId: input.merchantId, weekStart, weekEnd: computed.weekEnd,
    grossKept: computed.grossKept.toFixed(2), couponDiscount: computed.couponDiscount.toFixed(2),
    commissionAmount: computed.commission.toFixed(2), payableAmount: computed.payable.toFixed(2),
    commissionRates: computed.commissionRates.join(","), orderCount: computed.orderCount,
    status: "paid" as const, paidAt, utr, updatedAt: new Date(),
  };
  if (existing) await db.update(merchantPayoutsTable).set(values).where(eq(merchantPayoutsTable.id, existing.id));
  else await db.insert(merchantPayoutsTable).values(values);
  const payout = (await computeWeeklyPayouts(input.merchantId)).find((p) => p.weekStart === weekStart)!;
  return { ok: true, payout };
}
