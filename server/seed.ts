/**
 * Reference Store Seed (runtime-agnostic)
 * Node adapter aur Cloudflare D1 adapter dono pe chalta hai.
 * Idempotent: agar stores table khali nahi hai to kuch nahi karta.
 */
import type { DbAdapter } from './db-adapter.ts';
import { hashPassword } from './crypto.ts';

export async function ensureReferenceSeed(db: DbAdapter): Promise<void> {
  const existing = (await db.get<{ cnt: number }>('SELECT COUNT(*) as cnt FROM stores')) as {
    cnt: number;
  } | null;
  if ((existing?.cnt ?? 0) > 0) return;

  const now = new Date().toISOString();
  const demoPwHash = await hashPassword('haatstack2026');

  const stmts: { sql: string; params?: unknown[] }[] = [];

  // Reference Seller 1: Upper Assam Tea Estate Collective
  stmts.push({
    sql: `INSERT INTO sellers (id, name, email, password_hash, phone, created_at)
          VALUES (?, ?, ?, ?, ?, ?)`,
    params: ['sel_ref_tea', 'Rongpur Tea Collective', 'tea@haatstack.in', demoPwHash, '919864000111', now],
  });

  stmts.push({
    sql: `INSERT INTO stores (
            id, seller_id, slug, name, tagline, description, category, city, state,
            pincode_prefix, whatsapp, upi_id, upi_payee_name, cod_enabled,
            local_shipping_fee, national_shipping_fee, free_shipping_min,
            gstin, accent_color, is_reference, is_active, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    params: [
      'str_brahmaputra',
      'sel_ref_tea',
      'brahmaputra-leaf',
      'Brahmaputra Leaf Co.',
      'Single-origin Upper Assam whole leaf harvests packed within 48 hours of roasting.',
      'Direct from small tea growers across Sibsagar and Dibrugarh. Every batch lists harvest flush, garden elevation, and net grower payout—no middleman auction lag.',
      'Tea & Pantry',
      'Sibsagar',
      'Assam',
      '78',
      '919864000111',
      'brahmaputraleaf@okaxis',
      'Brahmaputra Leaf Co',
      1,
      45,
      95,
      899,
      '18AABCB2026K1Z5',
      '#1D5B43',
      1,
      1,
      now,
    ],
  });

  stmts.push({
    sql: `INSERT INTO products (id, store_id, title, description, category, image_url, badge, gst_percent, is_active, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    params: [
      'prd_orthodox_gold',
      'str_brahmaputra',
      'Second Flush Golden Tippy Orthodox',
      'Hand-plucked two leaves and a golden bud from Nazira micro-lots. Brisk malty body with wild honey notes, zero dust.',
      'Black Tea',
      '/images/orthodox-tea.jpg',
      'Batch #SF-14 · Fresh Roast',
      5,
      1,
      now,
    ],
  });

  const variantSql = `INSERT INTO product_variants (id, product_id, store_id, label, sku, price_inr, mrp_inr, stock, sort_order)
                      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`;
  stmts.push({ sql: variantSql, params: ['var_og_100', 'prd_orthodox_gold', 'str_brahmaputra', '100g Airtight Caddy', 'BL-OG-100', 380, 440, 14, 0] });
  stmts.push({ sql: variantSql, params: ['var_og_250', 'prd_orthodox_gold', 'str_brahmaputra', '250g Kraft Refill', 'BL-OG-250', 820, 960, 8, 1] });
  stmts.push({ sql: variantSql, params: ['var_og_500', 'prd_orthodox_gold', 'str_brahmaputra', '500g Estate Reserve', 'BL-OG-500', 1520, 1800, 3, 2] });

  stmts.push({
    sql: `INSERT INTO products (id, store_id, title, description, category, image_url, badge, gst_percent, is_active, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    params: [
      'prd_karbi_spice',
      'str_brahmaputra',
      'Karbi Ginger & Green Cardamom Blend',
      'Whole-leaf Assam CTC & orthodox blend infused with sun-dried Karbi Anglong heirloom ginger and crushed green cardamom.',
      'Spiced & Green',
      '/images/green-tea.jpg',
      'Small Micro-Lot',
      5,
      1,
      now,
    ],
  });

  stmts.push({ sql: variantSql, params: ['var_ks_150', 'prd_karbi_spice', 'str_brahmaputra', '150g Tin', 'BL-KS-150', 340, 399, 12, 0] });
  stmts.push({ sql: variantSql, params: ['var_ks_350', 'prd_karbi_spice', 'str_brahmaputra', '350g Family Pack', 'BL-KS-350', 690, 799, 5, 1] });

  stmts.push({
    sql: `INSERT INTO coupons (id, store_id, code, discount_type, discount_value, min_order_inr, max_discount_inr, used_count, usage_limit, is_active)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    params: ['cpn_fresh10', 'str_brahmaputra', 'FRESH10', 'percent', 10, 500, 250, 2, 100, 1],
  });

  // Reference Seller 2: Sualkuchi Handloom & Craft Studio
  stmts.push({
    sql: `INSERT INTO sellers (id, name, email, password_hash, phone, created_at)
          VALUES (?, ?, ?, ?, ?, ?)`,
    params: ['sel_ref_loom', 'Ananya Kalita', 'loom@haatstack.in', demoPwHash, '919864000222', now],
  });

  stmts.push({
    sql: `INSERT INTO stores (
            id, seller_id, slug, name, tagline, description, category, city, state,
            pincode_prefix, whatsapp, upi_id, upi_payee_name, cod_enabled,
            local_shipping_fee, national_shipping_fee, free_shipping_min,
            gstin, accent_color, is_reference, is_active, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    params: [
      'str_sualkuchi',
      'sel_ref_loom',
      'sualkuchi-loom',
      'Sualkuchi Loom Studio',
      'Handwoven Eri silk textiles and cane craft directly from master weavers.',
      'Each piece is numbered with loom hours and weaver cluster details. Limited runs of 2 to 5 pieces per motif—protected by live checkout stock reservation.',
      'Handloom & Craft',
      'Guwahati',
      'Assam',
      '78',
      '919864000222',
      'sualkuchiloom@okicici',
      'Sualkuchi Loom Studio',
      1,
      60,
      120,
      1499,
      '',
      '#9E451E',
      1,
      1,
      now,
    ],
  });

  stmts.push({
    sql: `INSERT INTO products (id, store_id, title, description, category, image_url, badge, gst_percent, is_active, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    params: [
      'prd_eri_stole',
      'str_sualkuchi',
      'Natural Indigo & Ivory Ahimsa Eri Stole',
      'Spun without harming the silkworm and dyed in plant indigo. Breathable in summer, insulating in winter. 200cm × 65cm.',
      'Handloom Textiles',
      '/images/eri-stole.jpg',
      'Only 2 Left · 18 Loom Hrs',
      5,
      1,
      now,
    ],
  });

  // Deliberately low stock (2 units) — atomic stock locking live demo ke liye!
  stmts.push({ sql: variantSql, params: ['var_eri_std', 'prd_eri_stole', 'str_sualkuchi', 'Standard 200×65cm', 'SL-ERI-01', 2150, 2490, 2, 0] });

  stmts.push({
    sql: `INSERT INTO products (id, store_id, title, description, category, image_url, badge, gst_percent, is_active, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    params: [
      'prd_cane_tote',
      'str_sualkuchi',
      'Majuli Cane & Raw Canvas Market Tote',
      'Structured everyday carry handwoven from seasoned Assam cane and heavy 14oz unbleached cotton canvas.',
      'Cane & Bamboo',
      '/images/muga-bag.jpg',
      'Artisan Cluster #04',
      12,
      1,
      now,
    ],
  });

  stmts.push({ sql: variantSql, params: ['var_tote_med', 'prd_cane_tote', 'str_sualkuchi', 'Medium Everyday', 'SL-TOTE-M', 1290, 1550, 6, 0] });
  stmts.push({ sql: variantSql, params: ['var_tote_lrg', 'prd_cane_tote', 'str_sualkuchi', 'Large Work Tote (15" Laptop)', 'SL-TOTE-L', 1650, 1950, 4, 1] });

  stmts.push({
    sql: `INSERT INTO coupons (id, store_id, code, discount_type, discount_value, min_order_inr, max_discount_inr, used_count, usage_limit, is_active)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    params: ['cpn_loom150', 'str_sualkuchi', 'LOOM150', 'flat', 150, 1200, 150, 1, 50, 1],
  });

  await db.batch(stmts);
}
