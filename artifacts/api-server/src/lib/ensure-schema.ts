// Server-side schema auto-ensure (idempotent).
// The Neon SQL editor could not connect from the browser, so the API creates
// any missing OTP / trial / serviceable-pincode schema itself on first use.
// Every statement is CREATE/ALTER ... IF NOT EXISTS or INSERT ... ON CONFLICT
// DO NOTHING (mirrors lib/db/migrations/2026-12-25-otp-and-trial-consolidated.sql),
// so re-running is safe and existing data is never dropped or overwritten.
// Cached once per process; a failed attempt clears the cache so the next
// request retries instead of being stuck on a rejected promise.
import { pool } from "@workspace/db";

const OTP_STATEMENTS: string[] = [
  "CREATE TABLE IF NOT EXISTS otp_codes (\n  id serial PRIMARY KEY,\n  phone text NOT NULL,\n  code_hash text NOT NULL,\n  purpose text NOT NULL DEFAULT 'login',\n  booking_id integer,\n  attempts integer NOT NULL DEFAULT 0,\n  verified_at timestamptz,\n  expires_at timestamptz NOT NULL,\n  created_at timestamptz NOT NULL DEFAULT now()\n);",
  "ALTER TABLE otp_codes ADD COLUMN IF NOT EXISTS phone text;",
  "ALTER TABLE otp_codes ADD COLUMN IF NOT EXISTS code_hash text;",
  "ALTER TABLE otp_codes ADD COLUMN IF NOT EXISTS purpose text NOT NULL DEFAULT 'login';",
  "ALTER TABLE otp_codes ADD COLUMN IF NOT EXISTS booking_id integer;",
  "ALTER TABLE otp_codes ADD COLUMN IF NOT EXISTS attempts integer NOT NULL DEFAULT 0;",
  "ALTER TABLE otp_codes ADD COLUMN IF NOT EXISTS verified_at timestamptz;",
  "ALTER TABLE otp_codes ADD COLUMN IF NOT EXISTS expires_at timestamptz;",
  "ALTER TABLE otp_codes ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();",
  "CREATE INDEX IF NOT EXISTS otp_codes_phone_purpose_created_idx\n  ON otp_codes (phone, purpose, created_at DESC);",
];

const TRIAL_STATEMENTS: string[] = [
  "CREATE TABLE IF NOT EXISTS coupons (\n  id serial PRIMARY KEY,\n  code text NOT NULL UNIQUE,\n  title text NOT NULL,\n  description text,\n  discount_type text NOT NULL DEFAULT 'flat',\n  discount_value numeric(10,2) NOT NULL DEFAULT 0,\n  max_discount numeric(10,2),\n  min_order numeric(10,2) NOT NULL DEFAULT 0,\n  is_first_order_only boolean NOT NULL DEFAULT false,\n  max_orders_for_user integer,\n  usage_limit integer,\n  terms text[] NOT NULL DEFAULT '{}',\n  is_active boolean NOT NULL DEFAULT true,\n  expires_at timestamptz,\n  created_at timestamptz NOT NULL DEFAULT now()\n);",
  "ALTER TABLE coupons ADD COLUMN IF NOT EXISTS title text;",
  "ALTER TABLE coupons ADD COLUMN IF NOT EXISTS description text;",
  "ALTER TABLE coupons ADD COLUMN IF NOT EXISTS discount_type text NOT NULL DEFAULT 'flat';",
  "ALTER TABLE coupons ADD COLUMN IF NOT EXISTS discount_value numeric(10,2) NOT NULL DEFAULT 0;",
  "ALTER TABLE coupons ADD COLUMN IF NOT EXISTS max_discount numeric(10,2);",
  "ALTER TABLE coupons ADD COLUMN IF NOT EXISTS min_order numeric(10,2) NOT NULL DEFAULT 0;",
  "ALTER TABLE coupons ADD COLUMN IF NOT EXISTS is_first_order_only boolean NOT NULL DEFAULT false;",
  "ALTER TABLE coupons ADD COLUMN IF NOT EXISTS max_orders_for_user integer;",
  "ALTER TABLE coupons ADD COLUMN IF NOT EXISTS usage_limit integer;",
  "ALTER TABLE coupons ADD COLUMN IF NOT EXISTS terms text[] NOT NULL DEFAULT '{}';",
  "ALTER TABLE coupons ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true;",
  "ALTER TABLE coupons ADD COLUMN IF NOT EXISTS expires_at timestamptz;",
  "ALTER TABLE coupons ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();",
  "ALTER TABLE users ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true;",
  "ALTER TABLE users ADD COLUMN IF NOT EXISTS store_timings text;",
  "ALTER TABLE users ADD COLUMN IF NOT EXISTS holiday_mode boolean NOT NULL DEFAULT false;",
  "ALTER TABLE users ADD COLUMN IF NOT EXISTS store_lat numeric(10,6);",
  "ALTER TABLE users ADD COLUMN IF NOT EXISTS store_lng numeric(10,6);",
  "ALTER TABLE executives ADD COLUMN IF NOT EXISTS is_online boolean NOT NULL DEFAULT false;",
  "ALTER TABLE executives ADD COLUMN IF NOT EXISTS last_online_at timestamptz;",
  "ALTER TABLE orders ADD COLUMN IF NOT EXISTS drop_lat numeric(10,6);",
  "ALTER TABLE orders ADD COLUMN IF NOT EXISTS drop_lng numeric(10,6);",
  "ALTER TABLE products ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'active';",
  "ALTER TABLE products ADD COLUMN IF NOT EXISTS size_stock jsonb NOT NULL DEFAULT '{}'::jsonb;",
  "ALTER TABLE reviews ADD COLUMN IF NOT EXISTS order_id integer;",
  "CREATE UNIQUE INDEX IF NOT EXISTS reviews_customer_product_order_idx ON reviews (customer_id, product_id, order_id) WHERE order_id IS NOT NULL;",
  "ALTER TABLE reviews ADD COLUMN IF NOT EXISTS order_id integer;",
  "CREATE UNIQUE INDEX IF NOT EXISTS reviews_customer_product_order_idx ON reviews (customer_id, product_id, order_id) WHERE order_id IS NOT NULL;",
  "ALTER TABLE coupons ADD COLUMN IF NOT EXISTS merchant_id integer REFERENCES users(id) ON DELETE CASCADE;",
  "ALTER TABLE coupons ADD COLUMN IF NOT EXISTS approval_status text NOT NULL DEFAULT 'approved';",
  "CREATE TABLE IF NOT EXISTS support_tickets (id serial PRIMARY KEY, user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE, subject text NOT NULL, message text NOT NULL, status text NOT NULL DEFAULT 'open', admin_reply text, created_at timestamptz NOT NULL DEFAULT now());",
  "ALTER TABLE support_tickets ADD COLUMN IF NOT EXISTS admin_reply text;",
  "ALTER TABLE partner_requests ADD COLUMN IF NOT EXISTS owner_name text;",
  "ALTER TABLE partner_requests ADD COLUMN IF NOT EXISTS phone text;",
  "ALTER TABLE partner_requests ADD COLUMN IF NOT EXISTS email text;",
  "ALTER TABLE partner_requests ADD COLUMN IF NOT EXISTS address text;",
  "ALTER TABLE partner_requests ADD COLUMN IF NOT EXISTS pincode text;",
  // Base orders/order_items columns (schema/orders.ts): returning() selects
  // every column, so any missing one 500s create-order (e.g. delivery_mode).
  "ALTER TABLE orders ADD COLUMN IF NOT EXISTS order_number text;",
  "ALTER TABLE orders ADD COLUMN IF NOT EXISTS customer_id integer;",
  "ALTER TABLE orders ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'pending';",
  "ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivery_mode text NOT NULL DEFAULT 'express';",
  "ALTER TABLE orders ADD COLUMN IF NOT EXISTS subtotal_amount numeric(10,2);",
  "ALTER TABLE orders ADD COLUMN IF NOT EXISTS coupon_code text;",
  "ALTER TABLE orders ADD COLUMN IF NOT EXISTS discount_amount numeric(10,2) NOT NULL DEFAULT 0;",
  "ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivery_charge numeric(10,2) NOT NULL DEFAULT 0;",
  "ALTER TABLE orders ADD COLUMN IF NOT EXISTS total_amount numeric(10,2) NOT NULL DEFAULT 0;",
  "ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_method text NOT NULL DEFAULT 'razorpay';",
  "ALTER TABLE orders ADD COLUMN IF NOT EXISTS booking_id integer;",
  "ALTER TABLE orders ADD COLUMN IF NOT EXISTS address_id integer;",
  "ALTER TABLE orders ADD COLUMN IF NOT EXISTS shipping_address text NOT NULL DEFAULT '';",
  "ALTER TABLE orders ADD COLUMN IF NOT EXISTS special_requirements text;",
  "ALTER TABLE orders ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();",
  "ALTER TABLE order_items ADD COLUMN IF NOT EXISTS order_id integer;",
  "ALTER TABLE order_items ADD COLUMN IF NOT EXISTS product_id integer;",
  "ALTER TABLE order_items ADD COLUMN IF NOT EXISTS quantity integer NOT NULL DEFAULT 1;",
  "ALTER TABLE order_items ADD COLUMN IF NOT EXISTS price_at_sale numeric(10,2) NOT NULL DEFAULT 0;",
  "ALTER TABLE order_items ADD COLUMN IF NOT EXISTS color text NOT NULL DEFAULT '';",
  "ALTER TABLE order_items ADD COLUMN IF NOT EXISTS size text NOT NULL DEFAULT '';",
  "ALTER TABLE order_items ADD COLUMN IF NOT EXISTS item_status text NOT NULL DEFAULT 'pending';",
  "ALTER TABLE orders ADD COLUMN IF NOT EXISTS merchant_id integer REFERENCES users(id);",
  "ALTER TABLE orders ADD COLUMN IF NOT EXISTS executive_id integer REFERENCES executives(id);",
  "ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_status text NOT NULL DEFAULT 'unpaid';",
  "ALTER TABLE orders ADD COLUMN IF NOT EXISTS razorpay_order_id text;",
  "ALTER TABLE orders ADD COLUMN IF NOT EXISTS razorpay_payment_id text;",
  "ALTER TABLE orders ADD COLUMN IF NOT EXISTS razorpay_signature text;",
  "ALTER TABLE orders ADD COLUMN IF NOT EXISTS razorpay_refund_id text;",
  "ALTER TABLE orders ADD COLUMN IF NOT EXISTS refund_status text NOT NULL DEFAULT 'none';",
  "ALTER TABLE orders ADD COLUMN IF NOT EXISTS refund_id text;",
  "ALTER TABLE orders ADD COLUMN IF NOT EXISTS refund_amount numeric(10,2) NOT NULL DEFAULT 0;",
  "ALTER TABLE orders ADD COLUMN IF NOT EXISTS refund_reason text;",
  "ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivery_otp_code text;",
  "ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivery_otp_verified_at timestamptz;",
  "ALTER TABLE orders ADD COLUMN IF NOT EXISTS held_amount numeric(10,2);",
  "ALTER TABLE orders ADD COLUMN IF NOT EXISTS kept_amount numeric(10,2);",
  "ALTER TABLE orders ADD COLUMN IF NOT EXISTS released_amount numeric(10,2);",
  "ALTER TABLE orders ADD COLUMN IF NOT EXISTS trial_fee numeric(10,2) NOT NULL DEFAULT 0;",
  "ALTER TABLE orders ADD COLUMN IF NOT EXISTS pickup_otp text;",
  "ALTER TABLE orders ADD COLUMN IF NOT EXISTS arrival_otp text;",
  "ALTER TABLE orders ADD COLUMN IF NOT EXISTS selection_otp text;",
  "ALTER TABLE orders ADD COLUMN IF NOT EXISTS return_otp text;",
  "ALTER TABLE orders ADD COLUMN IF NOT EXISTS pickup_otp_verified_at timestamptz;",
  "ALTER TABLE orders ADD COLUMN IF NOT EXISTS arrival_otp_verified_at timestamptz;",
  "ALTER TABLE orders ADD COLUMN IF NOT EXISTS selection_otp_verified_at timestamptz;",
  "ALTER TABLE orders ADD COLUMN IF NOT EXISTS return_otp_verified_at timestamptz;",
  "ALTER TABLE orders ADD COLUMN IF NOT EXISTS merchant_confirmed_at timestamptz;",
  "ALTER TABLE orders ADD COLUMN IF NOT EXISTS trial_started_at timestamptz;",
  "ALTER TABLE orders ADD COLUMN IF NOT EXISTS trial_ends_at timestamptz;",
  "ALTER TABLE orders ADD COLUMN IF NOT EXISTS completed_at timestamptz;",
  "ALTER TABLE order_items ADD COLUMN IF NOT EXISTS merchant_id integer REFERENCES users(id);",
  "ALTER TABLE order_items ADD COLUMN IF NOT EXISTS trial_status text NOT NULL DEFAULT 'pending';",
  "ALTER TABLE order_items ADD COLUMN IF NOT EXISTS stock_reserved boolean NOT NULL DEFAULT false;",
  "ALTER TABLE order_items ADD COLUMN IF NOT EXISTS refunded_amount numeric(10,2) NOT NULL DEFAULT 0;",
  "ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivery_type text NOT NULL DEFAULT 'try_and_buy';",
  "ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivery_fee numeric(10,2) NOT NULL DEFAULT 0;",
  "ALTER TABLE orders ADD COLUMN IF NOT EXISTS pincode text;",
  "ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivered_at timestamptz;",
  "ALTER TABLE orders ADD COLUMN IF NOT EXISTS return_type text;",
  "ALTER TABLE orders ADD COLUMN IF NOT EXISTS return_reason text;",
  "ALTER TABLE orders ADD COLUMN IF NOT EXISTS return_requested_at timestamptz;",
  "CREATE TABLE IF NOT EXISTS serviceable_pincodes (\n  id serial PRIMARY KEY,\n  pincode text NOT NULL UNIQUE,\n  area text NOT NULL DEFAULT 'Adilabad',\n  city text NOT NULL DEFAULT 'Adilabad',\n  state text NOT NULL DEFAULT 'Telangana',\n  is_active boolean NOT NULL DEFAULT true,\n  created_at timestamptz NOT NULL DEFAULT now()\n);",
  "ALTER TABLE serviceable_pincodes ADD COLUMN IF NOT EXISTS area text NOT NULL DEFAULT 'Adilabad';",
  "ALTER TABLE serviceable_pincodes ADD COLUMN IF NOT EXISTS city text NOT NULL DEFAULT 'Adilabad';",
  "ALTER TABLE serviceable_pincodes ADD COLUMN IF NOT EXISTS state text NOT NULL DEFAULT 'Telangana';",
  "ALTER TABLE serviceable_pincodes ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true;",
  "ALTER TABLE serviceable_pincodes ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();",
  "INSERT INTO serviceable_pincodes (pincode, area, city, state) VALUES\n  ('504001', 'Adilabad Main', 'Adilabad', 'Telangana'),\n  ('504002', 'Adilabad North', 'Adilabad', 'Telangana'),\n  ('504003', 'Adilabad', 'Adilabad', 'Telangana')\nON CONFLICT (pincode) DO NOTHING;",

  // Commission snapshots + weekly merchant payouts (2026-12-27 batch).
  "ALTER TABLE users ADD COLUMN IF NOT EXISTS commission_rate numeric(5,2);",
  "ALTER TABLE orders ADD COLUMN IF NOT EXISTS commission_amount numeric(10,2);",
  "ALTER TABLE orders ADD COLUMN IF NOT EXISTS merchant_payable_amount numeric(10,2);",
  "ALTER TABLE order_items ADD COLUMN IF NOT EXISTS commission_rate_snapshot numeric(5,2);",
  "ALTER TABLE order_items ADD COLUMN IF NOT EXISTS commission_basis_snapshot text;",
  "ALTER TABLE order_items ADD COLUMN IF NOT EXISTS commission_amount numeric(10,2);",
  "ALTER TABLE order_items ADD COLUMN IF NOT EXISTS merchant_payable_amount numeric(10,2);",
  "CREATE TABLE IF NOT EXISTS platform_settings (key text PRIMARY KEY, value text NOT NULL, updated_at timestamptz NOT NULL DEFAULT now());",
  "CREATE TABLE IF NOT EXISTS merchant_payouts (id serial PRIMARY KEY, merchant_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE, week_start date NOT NULL, week_end date NOT NULL, gross_kept numeric(12,2) NOT NULL DEFAULT 0, coupon_discount numeric(12,2) NOT NULL DEFAULT 0, commission_amount numeric(12,2) NOT NULL DEFAULT 0, payable_amount numeric(12,2) NOT NULL DEFAULT 0, commission_rates text, order_count integer NOT NULL DEFAULT 0, status text NOT NULL DEFAULT 'pending', paid_at timestamptz, utr text, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());",
  "CREATE UNIQUE INDEX IF NOT EXISTS merchant_payouts_merchant_week_idx ON merchant_payouts (merchant_id, week_start);",
  // Freeze legacy order items at the merchant's current legacy rate so a
  // later commission edit cannot rewrite orders placed before snapshots.
  "UPDATE order_items oi SET commission_rate_snapshot = COALESCE(u.commission_rate, b.commission_rate) FROM orders o, users u LEFT JOIN brands b ON b.slug = trim(both '-' from regexp_replace(lower(u.name), '[^a-z0-9]+', '-', 'g')) WHERE oi.order_id = o.id AND u.id = COALESCE(oi.merchant_id, o.merchant_id) AND oi.commission_rate_snapshot IS NULL AND COALESCE(u.commission_rate, b.commission_rate) IS NOT NULL;",
  "CREATE TABLE IF NOT EXISTS merchant_pincodes (\n  id serial PRIMARY KEY,\n  merchant_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,\n  pincode text NOT NULL,\n  created_at timestamptz NOT NULL DEFAULT now()\n);",
];

let otpReady: Promise<void> | null = null;
let trialReady: Promise<void> | null = null;

// Hot-path indexes, created in ONE batched query (not ~110 round-trips).
const INDEX_STATEMENTS = [
  "CREATE INDEX IF NOT EXISTS products_status_merchant_idx ON products (status, merchant_id)",
  "CREATE INDEX IF NOT EXISTS products_category_idx ON products (category_id)",
  "CREATE INDEX IF NOT EXISTS merchant_pincodes_pincode_idx ON merchant_pincodes (pincode)",
  "CREATE INDEX IF NOT EXISTS merchant_pincodes_merchant_idx ON merchant_pincodes (merchant_id)",
  "CREATE INDEX IF NOT EXISTS cart_items_customer_idx ON cart_items (customer_id)",
  "CREATE INDEX IF NOT EXISTS wishlist_customer_idx ON wishlist (customer_id)",
  "CREATE INDEX IF NOT EXISTS orders_customer_created_idx ON orders (customer_id, created_at DESC)",
  "CREATE INDEX IF NOT EXISTS orders_merchant_status_idx ON orders (merchant_id, status)",
  "CREATE INDEX IF NOT EXISTS order_items_order_idx ON order_items (order_id)",
  "CREATE INDEX IF NOT EXISTS notifications_user_created_idx ON notifications (user_id, created_at DESC)",
  "CREATE INDEX IF NOT EXISTS reviews_product_idx ON reviews (product_id)",
].join(";\n") + ";";

// Fast path: one catalog query instead of replaying every DDL statement on
// each serverless cold start. The old sequential replay (~110 ALTER/CREATE
// statements, each taking table locks) blocked product/cart/coupon queries
// for 15-60s. If any sentinel is missing, fall back to the full replay.
async function schemaPresent(sentinels: Array<[string, string]>): Promise<boolean> {
  const values = sentinels.map(([t, c]) => `('${t}','${c}')`).join(",");
  const { rows } = await pool.query(
    `SELECT count(*)::int AS n FROM information_schema.columns
     WHERE (table_name, column_name) IN (${values})`,
  );
  return rows[0]?.n === sentinels.length;
}

async function runStatements(statements: string[], skipFailures: boolean): Promise<void> {
  // One multi-statement round-trip first; sequential fallback preserves the
  // old skip-on-error behaviour if any single statement cannot apply.
  try {
    await pool.query(statements.join("\n"));
    return;
  } catch (err) {
    if (!skipFailures) throw err;
    console.warn("[ensure-schema] batched DDL failed, retrying individually:", (err as Error)?.message);
  }
  for (const stmt of statements) {
    try {
      await pool.query(stmt);
    } catch (err) {
      console.warn("[ensure-schema] statement skipped:", (err as Error)?.message);
    }
  }
}

/** Critical for login: throws if otp_codes cannot be ensured. */
export function ensureOtpSchema(): Promise<void> {
  if (!otpReady) {
    otpReady = (async () => {
      const present = await schemaPresent([
        ["otp_codes", "phone"], ["otp_codes", "code_hash"],
        ["otp_codes", "expires_at"], ["otp_codes", "attempts"],
      ]).catch(() => false);
      if (!present) await runStatements(OTP_STATEMENTS, false);
    })().catch((err) => {
      otpReady = null;
      throw err;
    });
  }
  return otpReady;
}

/**
 * Best-effort: trial columns + serviceable/merchant pincodes.
 * Individual failures are logged, never thrown, so login is not blocked
 * if e.g. a referenced table does not exist yet in this database.
 */
export function ensureTrialSchema(): Promise<void> {
  if (!trialReady) {
    trialReady = (async () => {
      const present = await schemaPresent([
        ["orders", "delivery_mode"], ["orders", "return_reason"],
        ["orders", "payment_status"], ["order_items", "trial_status"],
        ["coupons", "merchant_id"], ["coupons", "approval_status"],
        ["users", "holiday_mode"], ["products", "status"],
        ["products", "size_stock"], ["reviews", "order_id"],
        ["serviceable_pincodes", "pincode"], ["merchant_pincodes", "pincode"],
        ["support_tickets", "admin_reply"], ["executives", "is_online"],
        ["users", "commission_rate"], ["order_items", "commission_rate_snapshot"],
        ["merchant_payouts", "utr"], ["platform_settings", "key"],
      ]).catch(() => false);
      if (!present) await runStatements(TRIAL_STATEMENTS, true);
      // Indexes: single batched query; failures (e.g. table name differs)
      // must never block traffic.
      await pool.query(INDEX_STATEMENTS).catch((err) =>
        console.warn("[ensure-schema] index ensure skipped:", (err as Error)?.message),
      );
    })().catch((err) => {
      trialReady = null;
      console.warn("[ensure-schema] trial schema ensure failed:", err);
    });
  }
  return trialReady;
}

/** Call before any OTP query: OTP schema (critical) + trial schema (best-effort). */
export async function ensureAuthSchema(): Promise<void> {
  await Promise.all([ensureOtpSchema(), ensureTrialSchema()]);
}
