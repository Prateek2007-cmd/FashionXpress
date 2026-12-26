-- Commission edit (future orders only) + weekly merchant payouts.
-- Idempotent; mirrors ensure-schema.ts TRIAL_STATEMENTS additions.
ALTER TABLE users ADD COLUMN IF NOT EXISTS commission_rate numeric(5,2);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS commission_amount numeric(10,2);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS merchant_payable_amount numeric(10,2);
ALTER TABLE order_items ADD COLUMN IF NOT EXISTS commission_rate_snapshot numeric(5,2);
ALTER TABLE order_items ADD COLUMN IF NOT EXISTS commission_basis_snapshot text;
ALTER TABLE order_items ADD COLUMN IF NOT EXISTS commission_amount numeric(10,2);
ALTER TABLE order_items ADD COLUMN IF NOT EXISTS merchant_payable_amount numeric(10,2);
CREATE TABLE IF NOT EXISTS platform_settings (
  key text PRIMARY KEY, value text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS merchant_payouts (
  id serial PRIMARY KEY,
  merchant_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  week_start date NOT NULL, week_end date NOT NULL,
  gross_kept numeric(12,2) NOT NULL DEFAULT 0,
  coupon_discount numeric(12,2) NOT NULL DEFAULT 0,
  commission_amount numeric(12,2) NOT NULL DEFAULT 0,
  payable_amount numeric(12,2) NOT NULL DEFAULT 0,
  commission_rates text, order_count integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'pending',
  paid_at timestamptz, utr text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS merchant_payouts_merchant_week_idx
  ON merchant_payouts (merchant_id, week_start);
-- Freeze legacy items at current merchant/legacy-brand rate.
UPDATE order_items oi
SET commission_rate_snapshot = COALESCE(u.commission_rate, b.commission_rate)
FROM orders o, users u
LEFT JOIN brands b ON b.slug = trim(both '-' from regexp_replace(lower(u.name), '[^a-z0-9]+', '-', 'g'))
WHERE oi.order_id = o.id AND u.id = COALESCE(oi.merchant_id, o.merchant_id) AND oi.commission_rate_snapshot IS NULL
  AND COALESCE(u.commission_rate, b.commission_rate) IS NOT NULL;
