-- HaatStack Production Schema (SQLite & Cloudflare D1 Compatible)

CREATE TABLE IF NOT EXISTS sellers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  phone TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS stores (
  id TEXT PRIMARY KEY,
  seller_id TEXT NOT NULL REFERENCES sellers(id),
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  tagline TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'General',
  city TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL DEFAULT 'Assam',
  pincode_prefix TEXT NOT NULL DEFAULT '78',
  whatsapp TEXT NOT NULL DEFAULT '',
  upi_id TEXT NOT NULL DEFAULT '',
  upi_payee_name TEXT NOT NULL DEFAULT '',
  razorpay_key_id TEXT NOT NULL DEFAULT '',
  razorpay_key_secret TEXT NOT NULL DEFAULT '',
  cod_enabled INTEGER NOT NULL DEFAULT 1,
  local_shipping_fee INTEGER NOT NULL DEFAULT 50,
  national_shipping_fee INTEGER NOT NULL DEFAULT 99,
  free_shipping_min INTEGER NOT NULL DEFAULT 999,
  gstin TEXT NOT NULL DEFAULT '',
  accent_color TEXT NOT NULL DEFAULT '#1D5B43',
  is_reference INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'Featured',
  image_url TEXT NOT NULL DEFAULT '',
  badge TEXT NOT NULL DEFAULT '',
  gst_percent INTEGER NOT NULL DEFAULT 5,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS product_variants (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  store_id TEXT NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  sku TEXT NOT NULL DEFAULT '',
  price_inr INTEGER NOT NULL,
  mrp_inr INTEGER NOT NULL,
  stock INTEGER NOT NULL DEFAULT 10,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS inventory_locks (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL,
  variant_id TEXT NOT NULL REFERENCES product_variants(id) ON DELETE CASCADE,
  session_token TEXT NOT NULL,
  quantity INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_locks_variant_active ON inventory_locks(variant_id, status, expires_at);

CREATE TABLE IF NOT EXISTS coupons (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  discount_type TEXT NOT NULL,
  discount_value INTEGER NOT NULL,
  min_order_inr INTEGER NOT NULL DEFAULT 0,
  max_discount_inr INTEGER NOT NULL DEFAULT 0,
  used_count INTEGER NOT NULL DEFAULT 0,
  usage_limit INTEGER NOT NULL DEFAULT 100,
  is_active INTEGER NOT NULL DEFAULT 1,
  UNIQUE(store_id, code)
);

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  order_number TEXT NOT NULL UNIQUE,
  store_id TEXT NOT NULL REFERENCES stores(id),
  customer_name TEXT NOT NULL,
  customer_phone TEXT NOT NULL,
  customer_email TEXT NOT NULL DEFAULT '',
  shipping_address TEXT NOT NULL,
  shipping_city TEXT NOT NULL,
  shipping_state TEXT NOT NULL,
  shipping_pincode TEXT NOT NULL,
  shipping_zone TEXT NOT NULL DEFAULT 'local',
  subtotal_inr INTEGER NOT NULL,
  discount_inr INTEGER NOT NULL DEFAULT 0,
  coupon_code TEXT NOT NULL DEFAULT '',
  shipping_inr INTEGER NOT NULL DEFAULT 0,
  tax_included_inr INTEGER NOT NULL DEFAULT 0,
  total_inr INTEGER NOT NULL,
  gateway_fee_est_inr INTEGER NOT NULL DEFAULT 0,
  net_seller_inr INTEGER NOT NULL,
  payment_method TEXT NOT NULL,
  payment_status TEXT NOT NULL,
  upi_utr TEXT NOT NULL DEFAULT '',
  razorpay_payment_id TEXT NOT NULL DEFAULT '',
  fulfillment_status TEXT NOT NULL DEFAULT 'placed',
  courier_name TEXT NOT NULL DEFAULT '',
  tracking_number TEXT NOT NULL DEFAULT '',
  tracking_url TEXT NOT NULL DEFAULT '',
  buyer_note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_orders_store ON orders(store_id, created_at DESC);

CREATE TABLE IF NOT EXISTS order_items (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL,
  variant_id TEXT NOT NULL,
  product_title TEXT NOT NULL,
  variant_label TEXT NOT NULL,
  sku TEXT NOT NULL DEFAULT '',
  gst_percent INTEGER NOT NULL DEFAULT 5,
  unit_price_inr INTEGER NOT NULL,
  quantity INTEGER NOT NULL,
  line_total_inr INTEGER NOT NULL
);

-- Guard-assert table: batch transactions me 0-row guard failures ko real errors me badalta hai
-- (statement fail -> D1 batch / Node transaction pura ROLLBACK karta hai). Rows batch end me delete ho jati hain.
CREATE TABLE IF NOT EXISTS haatstack_asserts (
  v INTEGER NOT NULL CHECK (v = 1)
);

-- Phase 1: Razorpay automation (additive-only, existing tables untouched)
CREATE TABLE IF NOT EXISTS payment_refs (
  order_number TEXT PRIMARY KEY,
  razorpay_order_id TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS razorpay_webhooks (
  store_id TEXT PRIMARY KEY REFERENCES stores(id) ON DELETE CASCADE,
  webhook_secret TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL
);

-- v1.3: notification center + outbound webhook log (automation layer)
CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL,
  seller_id TEXT NOT NULL,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  order_number TEXT,
  read_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_notif_store ON notifications(store_id, created_at DESC);
CREATE TABLE IF NOT EXISTS webhook_log (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL,
  event TEXT NOT NULL,
  url TEXT NOT NULL,
  status TEXT NOT NULL,
  detail TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_webhooklog_store ON webhook_log(store_id, created_at DESC);

-- v1.4: inventory log + shipping/logistics columns
CREATE TABLE IF NOT EXISTS inventory_log (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL,
  variant_id TEXT NOT NULL,
  delta INTEGER NOT NULL,
  reason TEXT NOT NULL,
  ref_order TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_invlog_variant ON inventory_log(store_id, variant_id, created_at DESC);
