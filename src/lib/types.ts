export interface StorePublic {
  id: string;
  seller_id: string;
  slug: string;
  name: string;
  tagline: string;
  description: string;
  category: string;
  city: string;
  state: string;
  pincode_prefix: string;
  whatsapp: string;
  upi_id: string;
  upi_payee_name: string;
  razorpay_key_id?: string;
  razorpay_key_secret?: string;
  razorpay_enabled?: boolean;
  turnstile_site_key?: string;
  verified?: boolean;
  cod_enabled: boolean;
  local_shipping_fee: number;
  national_shipping_fee: number;
  free_shipping_min: number;
  gstin: string;
  accent_color: string;
  is_reference: boolean;
  is_active: boolean;
  product_count?: number;
  min_price_inr?: number | null;
  created_at: string;
}

export interface ProductVariant {
  id: string;
  product_id: string;
  store_id: string;
  label: string;
  sku: string;
  price_inr: number;
  mrp_inr: number;
  stock: number;
  sort_order: number;
  available_stock?: number;
  locked_by_others?: number;
  locked_by_me?: number;
  locked_qty?: number;
  next_unlock_at?: number | null;
}

export interface Product {
  id: string;
  store_id: string;
  title: string;
  description: string;
  category: string;
  image_url: string;
  badge: string;
  gst_percent: number;
  is_active: boolean;
  created_at: string;
  variants: ProductVariant[];
}

export interface Coupon {
  id?: string;
  code: string;
  discount_type: 'percent' | 'flat';
  discount_value: number;
  min_order_inr: number;
  max_discount_inr: number;
  used_count?: number;
  usage_limit?: number;
  is_active?: number | boolean;
}

export interface OrderItem {
  id: string;
  order_id: string;
  product_id: string;
  variant_id: string;
  product_title: string;
  variant_label: string;
  sku: string;
  gst_percent: number;
  unit_price_inr: number;
  quantity: number;
  line_total_inr: number;
}

export interface Order {
  id: string;
  order_number: string;
  store_id: string;
  customer_name: string;
  customer_phone: string;
  customer_email: string;
  shipping_address: string;
  shipping_city: string;
  shipping_state: string;
  shipping_pincode: string;
  shipping_zone: 'local' | 'national';
  subtotal_inr: number;
  discount_inr: number;
  coupon_code: string;
  shipping_inr: number;
  tax_included_inr: number;
  total_inr: number;
  gateway_fee_est_inr: number;
  net_seller_inr: number;
  payment_method: 'upi_direct' | 'cod' | 'razorpay';
  payment_status: 'pending' | 'utr_submitted' | 'verified' | 'cod_pending' | 'refunded';
  upi_utr: string;
  razorpay_payment_id: string;
  fulfillment_status: 'placed' | 'confirmed' | 'packed' | 'shipped' | 'delivered' | 'cancelled';
  courier_name: string;
  tracking_number: string;
  tracking_url: string;
  buyer_note: string;
  created_at: string;
  updated_at: string;
  items?: OrderItem[];
}

export interface SellerProfile {
  id: string;
  name: string;
  email: string;
  phone: string;
}
