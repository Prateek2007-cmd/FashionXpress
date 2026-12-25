-- Consolidated idempotent migration: otp_codes + trial orders + regular delivery.
-- Safe to re-run. Run the WHOLE file once in the database SQL console
-- (Neon / Vercel Postgres) for the SAME database the API uses.
-- No explicit transaction on purpose: otp_codes is created first, so email
-- OTP login is fixed even if a later statement needs attention.
-- Existing tables/columns/data are never dropped or overwritten.

-- 1) OTP codes (email + WhatsApp login) -------------------------------------
-- Matches lib/db/src/schema/payments.ts (otpCodesTable). Email OTP rows store
-- `email:<address>` in the phone column.
CREATE TABLE IF NOT EXISTS otp_codes (
  id serial PRIMARY KEY,
  phone text NOT NULL,
  code_hash text NOT NULL,
  purpose text NOT NULL DEFAULT 'login',
  booking_id integer,
  attempts integer NOT NULL DEFAULT 0,
  verified_at timestamptz,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
-- In case an older/partial otp_codes table already exists:
ALTER TABLE otp_codes ADD COLUMN IF NOT EXISTS phone text;
ALTER TABLE otp_codes ADD COLUMN IF NOT EXISTS code_hash text;
ALTER TABLE otp_codes ADD COLUMN IF NOT EXISTS purpose text NOT NULL DEFAULT 'login';
ALTER TABLE otp_codes ADD COLUMN IF NOT EXISTS booking_id integer;
ALTER TABLE otp_codes ADD COLUMN IF NOT EXISTS attempts integer NOT NULL DEFAULT 0;
ALTER TABLE otp_codes ADD COLUMN IF NOT EXISTS verified_at timestamptz;
ALTER TABLE otp_codes ADD COLUMN IF NOT EXISTS expires_at timestamptz;
ALTER TABLE otp_codes ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();
CREATE INDEX IF NOT EXISTS otp_codes_phone_purpose_created_idx
  ON otp_codes (phone, purpose, created_at DESC);

-- 2) Trial orders (same as 2026-12-25-trial-orders.sql) ----------------------
ALTER TABLE orders ADD COLUMN IF NOT EXISTS merchant_id integer REFERENCES users(id);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS executive_id integer REFERENCES executives(id);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_status text NOT NULL DEFAULT 'unpaid';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS razorpay_order_id text;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS razorpay_payment_id text;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS razorpay_signature text;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS razorpay_refund_id text;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS refund_status text NOT NULL DEFAULT 'none';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS refund_id text;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS refund_amount numeric(10,2) NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS refund_reason text;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivery_otp_code text;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivery_otp_verified_at timestamptz;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS held_amount numeric(10,2);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS kept_amount numeric(10,2);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS released_amount numeric(10,2);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS trial_fee numeric(10,2) NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS pickup_otp text;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS arrival_otp text;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS selection_otp text;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS return_otp text;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS pickup_otp_verified_at timestamptz;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS arrival_otp_verified_at timestamptz;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS selection_otp_verified_at timestamptz;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS return_otp_verified_at timestamptz;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS merchant_confirmed_at timestamptz;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS trial_started_at timestamptz;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS trial_ends_at timestamptz;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS completed_at timestamptz;
ALTER TABLE order_items ADD COLUMN IF NOT EXISTS merchant_id integer REFERENCES users(id);
ALTER TABLE order_items ADD COLUMN IF NOT EXISTS trial_status text NOT NULL DEFAULT 'pending';
ALTER TABLE order_items ADD COLUMN IF NOT EXISTS stock_reserved boolean NOT NULL DEFAULT false;
ALTER TABLE order_items ADD COLUMN IF NOT EXISTS refunded_amount numeric(10,2) NOT NULL DEFAULT 0;
UPDATE order_items oi SET merchant_id = p.merchant_id
  FROM products p WHERE p.id = oi.product_id AND oi.merchant_id IS NULL;
UPDATE orders o SET merchant_id = sub.merchant_id FROM (
  SELECT order_id, MIN(merchant_id) AS merchant_id FROM order_items GROUP BY order_id
) sub WHERE sub.order_id = o.id AND o.merchant_id IS NULL;

-- 3) Regular delivery + serviceable pincodes --------------------------------
-- (same as 2026-12-25-regular-delivery.sql)
ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivery_type text NOT NULL DEFAULT 'try_and_buy';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivery_fee numeric(10,2) NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS pincode text;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivered_at timestamptz;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS return_type text;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS return_reason text;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS return_requested_at timestamptz;
CREATE TABLE IF NOT EXISTS serviceable_pincodes (
  id serial PRIMARY KEY,
  pincode text NOT NULL UNIQUE,
  area text NOT NULL DEFAULT 'Adilabad',
  city text NOT NULL DEFAULT 'Adilabad',
  state text NOT NULL DEFAULT 'Telangana',
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE serviceable_pincodes ADD COLUMN IF NOT EXISTS area text NOT NULL DEFAULT 'Adilabad';
ALTER TABLE serviceable_pincodes ADD COLUMN IF NOT EXISTS city text NOT NULL DEFAULT 'Adilabad';
ALTER TABLE serviceable_pincodes ADD COLUMN IF NOT EXISTS state text NOT NULL DEFAULT 'Telangana';
ALTER TABLE serviceable_pincodes ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true;
ALTER TABLE serviceable_pincodes ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();
INSERT INTO serviceable_pincodes (pincode, area, city, state) VALUES
  ('504001', 'Adilabad Main', 'Adilabad', 'Telangana'),
  ('504002', 'Adilabad North', 'Adilabad', 'Telangana'),
  ('504003', 'Adilabad', 'Adilabad', 'Telangana')
ON CONFLICT (pincode) DO NOTHING;
CREATE TABLE IF NOT EXISTS merchant_pincodes (
  id serial PRIMARY KEY,
  merchant_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  pincode text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 4) Verify (read-only; should list otp_codes + serviceable_pincodes) -------
SELECT table_name FROM information_schema.tables
WHERE table_schema = 'public'
  AND table_name IN ('otp_codes', 'serviceable_pincodes', 'merchant_pincodes', 'orders', 'order_items')
ORDER BY table_name;
