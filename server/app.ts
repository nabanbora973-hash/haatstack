import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { bodyLimit } from 'hono/body-limit';
import { HTTPException } from 'hono/http-exception';
import { PRODUCTION_ORIGINS, isLocalUrl, validateInput, publicError, redactReferenceData, isPublicWebhookUrl } from './security.ts';
import {
  assertChanged,
  assertCleanup,
  DbAdapter,
  type BatchStatement,
} from './db-adapter.ts';
import {
  generateOrderNumber,
  hashPassword,
  hmacSha256Hex,
  verifyHmacSha256Hex,
  secureEqual,
  JwtPayload,
  randomId,
  signJwt,
  verifyJwt,
  verifyPassword,
} from './crypto.ts';

function jwtSecret(c: any): string {
  const secret = c.env?.JWT_SECRET;
  if (!secret || secret.length < 32) throw new HTTPException(503, { message: 'Authentication is temporarily unavailable.' });
  return secret;
}
const LOCK_DURATION_MS = 10 * 60 * 1000; // 10 minutes atomic checkout reservation

type ApiEnv = {
  Bindings: {
    JWT_SECRET?: string;
    ADMIN_TOKEN?: string;
    R2?: R2PutLike;
    R2_PUBLIC_BASE?: string;
    TURNSTILE_SITE_KEY?: string;
    TURNSTILE_SECRET?: string;
  };
  Variables: {
    seller: JwtPayload;
  };
};

/** Minimal R2 surface we need (avoid pulling full workers-types). */
type R2PutLike = {
  put(
    key: string,
    value: ArrayBuffer | ReadableStream | string | Blob,
    options?: { httpMetadata?: { contentType?: string } }
  ): Promise<unknown>;
};

function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

async function cleanExpiredLocks(db: DbAdapter) {
  await db.run(`UPDATE inventory_locks SET status = 'expired' WHERE status = 'active' AND expires_at <= ?`, [
    Date.now(),
  ]);
}

function sanitizePublicStore(row: Record<string, unknown>) {
  const {
    razorpay_key_secret,
    turnstile_secret_key,
    notification_webhook_url,
    shiprocket_email,
    shiprocket_key,
    ...safe
  } = row;
  return {
    ...safe,
    verified: Boolean(row.verified),
    cod_enabled: Boolean(row.cod_enabled),
    is_reference: Boolean(row.is_reference),
    is_active: Boolean(row.is_active),
    razorpay_enabled: Boolean(row.razorpay_key_id),
  };
}

async function requireSeller(c: any, next: () => Promise<void>) {
  const secret = jwtSecret(c);
  const authHeader = c.req.header('Authorization') || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    return c.json({ error: 'Authentication required. Please sign in.' }, 401);
  }
  const payload = await verifyJwt(token, secret);
  if (!payload || !payload.scope) {
    return c.json({ error: 'Session expired or invalid. Please sign in again.' }, 401);
  }
  if (payload.scope === 'reference' && !['GET', 'HEAD'].includes(c.req.method)) {
    return c.json({ error: 'Demo session is read-only. No real payments.' }, 403);
  }
  if (payload.scope === 'reference' && c.req.param('storeId') && c.req.param('storeId') !== payload.storeId) {
    return c.json({ error: 'Access denied.' }, 403);
  }
  c.set('seller', payload);
  await next();
}

async function getOwnedStore(db: DbAdapter, storeId: string, sellerId: string) {
  return (await db.get('SELECT * FROM stores WHERE id = ? AND seller_id = ?', [storeId, sellerId])) as
    | Record<string, any>
    | undefined;
}

// ---------------------------------------------------------------------------
// SCHEMA COLUMN GUARD — prod DB me naye columns idempotently add karo
// (existing tables pe CREATE TABLE IF NOT EXISTS lagoo nahi hota)
// ---------------------------------------------------------------------------
const REQUIRED_STORE_COLUMNS: [string, string][] = [
  ['verified', 'INTEGER DEFAULT 0'],
  ['notification_webhook_url', 'TEXT'],
  ['turnstile_site_key', 'TEXT'],
  ['turnstile_secret_key', 'TEXT'],
  ['handling_days', 'INTEGER DEFAULT 1'],
  ['shiprocket_email', 'TEXT'],
  ['shiprocket_key', 'TEXT'],
];
const REQUIRED_VARIANT_COLUMNS: [string, string][] = [
  ['low_stock_threshold', 'INTEGER DEFAULT 2'],
];
let _schemaMemoized: Promise<void> | null = null;

export async function ensureSchemaColumns(db: DbAdapter): Promise<void> {
  if (_schemaMemoized) return _schemaMemoized;
  _schemaMemoized = _ensureSchemaColumnsInner(db).catch(err => { _schemaMemoized = null; throw err; });
  return _schemaMemoized;
}

async function _ensureSchemaColumnsInner(db: DbAdapter): Promise<void> {
  for (const [col, def] of REQUIRED_STORE_COLUMNS) {
    try {
      await db.get(`SELECT ${col} FROM stores LIMIT 1`);
    } catch {
      await db.run(`ALTER TABLE stores ADD COLUMN ${col} ${def}`);
    }
  }
  for (const [col, def] of REQUIRED_VARIANT_COLUMNS) {
    try {
      await db.get(`SELECT ${col} FROM product_variants LIMIT 1`);
    } catch {
      await db.run(`ALTER TABLE product_variants ADD COLUMN ${col} ${def}`);
    }
  }
  // Runtime table-ensure (idempotent) — prod D1 me naye tables auto-ban jate hain,
  // no manual migration needed. First request per isolate me ek baar chalta hai.
  await db.run(`CREATE TABLE IF NOT EXISTS notifications (id TEXT PRIMARY KEY, store_id TEXT NOT NULL, seller_id TEXT NOT NULL, type TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL, order_number TEXT, read_at INTEGER, created_at INTEGER NOT NULL)`);
  await db.run(`CREATE INDEX IF NOT EXISTS idx_notif_store ON notifications(store_id, created_at DESC)`);
  await db.run(`CREATE TABLE IF NOT EXISTS webhook_log (id TEXT PRIMARY KEY, store_id TEXT NOT NULL, event TEXT NOT NULL, url TEXT NOT NULL, status TEXT NOT NULL, detail TEXT, created_at INTEGER NOT NULL)`);
  await db.run(`CREATE INDEX IF NOT EXISTS idx_webhooklog_store ON webhook_log(store_id, created_at DESC)`);
  await db.run(`CREATE TABLE IF NOT EXISTS inventory_log (id TEXT PRIMARY KEY, store_id TEXT NOT NULL, variant_id TEXT NOT NULL, delta INTEGER NOT NULL, reason TEXT NOT NULL, ref_order TEXT, created_at INTEGER NOT NULL)`);
  await db.run(`CREATE INDEX IF NOT EXISTS idx_invlog_variant ON inventory_log(store_id, variant_id, created_at DESC)`);
  await db.run(`CREATE TABLE IF NOT EXISTS invite_codes (code TEXT PRIMARY KEY, label TEXT, max_uses INTEGER NOT NULL DEFAULT 1, used_count INTEGER NOT NULL DEFAULT 0, expires_at INTEGER, revoked INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL)`);
  await db.run(`CREATE INDEX IF NOT EXISTS idx_invite_created ON invite_codes(created_at DESC)`);
  await db.run(`CREATE TABLE IF NOT EXISTS admin_audit_log (id TEXT PRIMARY KEY, actor TEXT NOT NULL, method TEXT NOT NULL, path TEXT NOT NULL, status INTEGER NOT NULL, outcome TEXT NOT NULL, created_at INTEGER NOT NULL)`);
  await db.run(`CREATE INDEX IF NOT EXISTS idx_admin_audit_created ON admin_audit_log(created_at DESC)`);
}

// ---------------------------------------------------------------------------
// RATE LIMITER — in-isolate sliding window (₹0, no external service)
// Sensitive endpoints pe burst protection; isolate restart pe reset (fine).
// ---------------------------------------------------------------------------
type LimiterRule = { max: number; windowMs: number };
const LIMITS: Record<string, LimiterRule> = {
  'order-tracking': { max: 30, windowMs: 10 * 60 * 1000 },
  'payment-verify': { max: 12, windowMs: 10 * 60 * 1000 },
  'admin': { max: 60, windowMs: 10 * 60 * 1000 },
  'locks': { max: 60, windowMs: 10 * 60 * 1000 },
  'auth/register': { max: 5, windowMs: 60 * 60 * 1000 },
  'auth/login': { max: 10, windowMs: 15 * 60 * 1000 },
  'auth/reference-access': { max: 30, windowMs: 15 * 60 * 1000 },
  'checkout/place-order': { max: 30, windowMs: 10 * 60 * 1000 },
  'submit-utr': { max: 12, windowMs: 10 * 60 * 1000 },
  'product-image': { max: 24, windowMs: 60 * 60 * 1000 },
};
const rateBuckets = new Map<string, number[]>();

function rateLimitCheck(key: string, rule: LimiterRule): { ok: boolean; retryAfterSec: number } {
  const now = Date.now();
  const arr = (rateBuckets.get(key) || []).filter((t) => now - t < rule.windowMs);
  if (arr.length >= rule.max) {
    const retryAfterSec = Math.ceil((rule.windowMs - (now - arr[0])) / 1000);
    rateBuckets.set(key, arr);
    return { ok: false, retryAfterSec };
  }
  arr.push(now);
  rateBuckets.set(key, arr);
  if (rateBuckets.size > 5000) {
    // crude memory guard: sabse purane 2500 entries chhod do
    let dropped = 0;
    for (const k of rateBuckets.keys()) {
      if (dropped++ >= 2500) break;
      rateBuckets.delete(k);
    }
  }
  return { ok: true, retryAfterSec: 0 };
}

// ---------------------------------------------------------------------------
// STORE EVENT PIPELINE — order events → D1 notification + seller console bell
// + optional outbound webhook (seller apna Make/n8n/WhatsApp-API URL deta hai)
// Checkout kabhi block nahi hota — webhook fire-and-forget hai.
// ---------------------------------------------------------------------------
/** Hono c.executionCtx dev/Node me throw karta hai — safe wrapper. */
function safeCtx(c: any): { waitUntil?: (p: Promise<unknown>) => void } | null {
  try {
    const ec = c.executionCtx;
    if (ec && typeof ec.waitUntil === 'function') {
      return { waitUntil: (p: Promise<unknown>) => ec.waitUntil(p) };
    }
    return null;
  } catch {
    return null; // Node dev / no ExecutionContext: fire-and-forget
  }
}

async function emitStoreEvent(
  db: DbAdapter,
  ctx: { waitUntil?: (p: Promise<unknown>) => void } | null,
  store: Record<string, any>,
  event: string,
  title: string,
  body: string,
  orderNumber?: string
): Promise<void> {
  try {
    const id = `ntf_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    await db.run(
      `INSERT INTO notifications (id, store_id, seller_id, type, title, body, order_number, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, store.id, store.seller_id, event, title, body, orderNumber || '', Date.now()]
    );

    const url = String(store.notification_webhook_url || '').trim();
    if (!url || !isPublicWebhookUrl(url)) return;

    const payload = {
      event,
      store: { id: store.id, name: store.name, slug: store.slug },
      orderNumber: orderNumber || null,
      title,
      body,
      timestamp: new Date().toISOString(),
    };
    const post = fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-HaatStack-Event': event },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(6000),
      redirect: 'error',
    })
      .then(async (res) => {
        await db.run(
          `INSERT INTO webhook_log (id, store_id, event, url, status, detail, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [
            `whl_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`,
            store.id,
            event,
            url,
            res.ok ? 'sent' : 'failed',
            `HTTP ${res.status}`,
            Date.now(),
          ]
        );
      })
      .catch(async (err) => {
        try {
          await db.run(
            `INSERT INTO webhook_log (id, store_id, event, url, status, detail, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [
              `whl_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`,
              store.id,
              event,
              url,
              'failed',
              String(err?.message || err).slice(0, 200),
              Date.now(),
            ]
          );
        } catch {}
      });

    if (ctx?.waitUntil) ctx.waitUntil(post);
    else post.catch(() => {}); // detached — checkout latency zero
  } catch {
    // notification pipeline must NEVER break checkout
  }
}

// ---------------------------------------------------------------------------
// INVENTORY LOG + LOW-STOCK ALERTS (order/cancel/adjust sab log hota hai)
// ---------------------------------------------------------------------------
async function invLog(
  db: DbAdapter,
  storeId: string,
  variantId: string,
  delta: number,
  reason: string,
  refOrder?: string
): Promise<void> {
  try {
    await db.run(
      `INSERT INTO inventory_log (id, store_id, variant_id, delta, reason, ref_order, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        `inv_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`,
        storeId,
        variantId,
        delta,
        reason,
        refOrder || '',
        Date.now(),
      ]
    );
  } catch {}
}

async function checkLowStock(
  db: DbAdapter,
  ctx: { waitUntil?: (p: Promise<unknown>) => void } | null,
  store: Record<string, any>,
  variantIds: string[]
): Promise<void> {
  if (!variantIds.length) return;
  try {
    const placeholders = variantIds.map(() => '?').join(',');
    const rows = (await db.all(
      `SELECT id, label, stock, low_stock_threshold FROM product_variants WHERE id IN (${placeholders})`,
      variantIds
    )) as Record<string, any>[];
    for (const v of rows) {
      const threshold = Math.max(0, Number(v.low_stock_threshold ?? 2));
      if (Number(v.stock) <= threshold) {
        await emitStoreEvent(
          db,
          ctx,
          store,
          'low_stock',
          `Low stock alert · ${v.label}`,
          `Variant "${v.label}" pe sirf ${v.stock} unit bache (threshold ${threshold}). Restock karo ya storefront pe out-of-stock dikhega.`,
          ''
        );
      }
    }
  } catch {}
}

// ---------------------------------------------------------------------------
// SEARCH — server-side sorted catalog + courier tracker map
// ---------------------------------------------------------------------------
function sortProducts(products: Record<string, any>[], sort: string): Record<string, any>[] {
  const arr = [...products];
  if (sort === 'price_asc') arr.sort((a, b) => (a.min_price ?? 0) - (b.min_price ?? 0));
  else if (sort === 'price_desc') arr.sort((a, b) => (b.min_price ?? 0) - (a.min_price ?? 0));
  else if (sort === 'newest')
    arr.sort((a, b) => String(b.created_at ?? '').localeCompare(String(a.created_at ?? '')));
  return arr;
}

const COURIER_TRACKERS: Record<string, (t: string) => string> = {
  delhivery: (t) => `https://track.delhivery.com/awb/${t}`,
  bluedart: (t) => `https://www.bluedart.com/trackDubaiAWB.do?awb=${t}`,
  dtdc: (t) => `https://www.dtdc.in/track.asp?strAWBNo=${t}`,
  ecom: (t) => `https://www.ecomexpress.in/track/?awb=${t}`,
  xpressbees: (t) => `https://www.xpressbees.com/shipment/tracking?awb=${t}`,
  ekart: (t) => `https://ekartlogistics.com/shipmenttrack/${t}`,
  indiapost: (t) => `https://www.indiapost.gov.in/_layouts/15/dop.portal.tracking/track.aspx#${t}`,
  shiprocket: (t) => `https://shiprocket.co/tracking/${t}`,
};

function trackingUrlFor(courier: string, tracking: string): string | null {
  const t = String(tracking || '').trim();
  if (!t) return null;
  const key = String(courier || '').toLowerCase();
  for (const [k, fn] of Object.entries(COURIER_TRACKERS)) {
    if (key.includes(k)) return fn(t);
  }
  return null;
}

// ---------------------------------------------------------------------------
// TURNSTILE VERIFY — optional (bring-your-own-keys, Razorpay pattern)
// Platform-level secret env me; seller-level secret stores table me.
// ---------------------------------------------------------------------------
async function turnstileOk(secret: string | undefined, token: unknown, ip: string): Promise<boolean> {
  if (!secret) return true; // configured nahi — skip (additive/optional)
  const t = String(token || '').trim();
  if (!t) return false;
  try {
    const res = await fetch('https://cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ secret, response: t, remoteip: ip }).toString(),
      signal: AbortSignal.timeout(6000),
    });
    const data = (await res.json()) as { success?: boolean; hostname?: string };
    return res.ok && data.success === true && !!data.hostname && PRODUCTION_ORIGINS.some(origin => new URL(origin).hostname === data.hostname);
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// THE API FACTORY — same code runs on Node (better-sqlite3) & Cloudflare D1
// ---------------------------------------------------------------------------
export function createApiApp(db: DbAdapter): Hono<ApiEnv> {
  const apiApp = new Hono<ApiEnv>();

  apiApp.onError((err, c) => {
    // No stack traces, SQL, gateway credentials or provider responses in HTTP output.
    if (err instanceof HTTPException) return c.json({ error: err.status < 500 ? err.message : 'Service temporarily unavailable.' }, err.status);
    console.error('[HaatStack] request failed', { path: c.req.path, type: err.name });
    return c.json({ error: 'Something went wrong. Please try again.' }, 500);
  });

  // --- security headers (PCI SAQ-A posture: card data kabhi HaatStack servers pe nahi aata) ---
  apiApp.use('*', async (c: any, next: () => Promise<void>) => {
    await next();
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('X-Frame-Options', 'DENY');
    c.header('Referrer-Policy', 'no-referrer');
    c.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    c.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    c.header('Cache-Control', 'no-store');
    c.header('X-Robots-Tag', 'noindex, nofollow');
    c.header('Content-Security-Policy', c.req.path.endsWith('/admin/panel')
      ? "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"
      : "default-src 'none'; frame-ancestors 'none'; base-uri 'none'");
  });

  apiApp.use('*', async (c, next) => {
    const u = new URL(c.req.url);
    if (u.protocol !== 'https:' && !isLocalUrl(c.req.url)) {
      u.protocol = 'https:';
      return c.redirect(u.toString(), 308);
    }
    const origin = c.req.header('Origin');
    if (origin && !PRODUCTION_ORIGINS.includes(origin) &&
        !(isLocalUrl(c.req.url) && /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin)) &&
        !['GET', 'HEAD', 'OPTIONS'].includes(c.req.method)) {
      return c.json({ error: 'Origin not allowed.' }, 403);
    }
    await next();
  });
  apiApp.use('*', cors({
    origin: (origin, c) => PRODUCTION_ORIGINS.includes(origin) ||
      (isLocalUrl(c.req.url) && /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin)) ? origin : null,
    allowMethods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization'], maxAge: 600,
  }));
  apiApp.use('*', bodyLimit({ maxSize: 6 * 1024 * 1024, onError: c => c.json({ error: 'Request too large.' }, 413) }));
  apiApp.use('*', async (c, next) => {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(c.req.method) && !c.req.path.endsWith('/image') && !c.req.path.startsWith('/api/webhooks/')) {
      const raw = await c.req.text();
      if (raw.length > 1024 * 1024) return c.json({ error: 'Request too large.' }, 413);
      if (raw) {
        let b: unknown;
        try { b = await c.req.json(); } catch { return c.json({ error: 'Invalid JSON request.' }, 400); }
        if (!b || Array.isArray(b) || typeof b !== 'object') return c.json({ error: 'JSON object required.' }, 400);
        validateInput(b);
      }
    }
    await next();
    const seller = c.get('seller');
    if (seller?.scope === 'reference' && c.res.headers.get('Content-Type')?.includes('application/json')) {
      const data = await c.res.json();
      c.res = new Response(JSON.stringify(redactReferenceData(data)), { status: c.res.status, headers: c.res.headers });
    }
  });

  // --- rate limiter middleware (sensitive endpoints) ---
  const clientIp = (c: any) =>
    c.req.header('CF-Connecting-IP') || c.req.header('X-Forwarded-For') || 'local';
  const limitBy = (bucket: string) => {
    const rule = LIMITS[bucket];
    if (!rule) return;
    apiApp.use(`*`, async (c: any, next: () => Promise<void>) => {
      const p = new URL(c.req.url).pathname;
      const matches: Record<string, RegExp> = {
        'order-tracking': /^\/api\/orders\/[^/]+$/,
        'payment-verify': /^\/api\/(orders\/[^/]+\/razorpay-verify|checkout\/razorpay-order)$/,
        'admin': /^\/api\/admin(?:\/|$)/,
        'locks': /^\/api\/locks\/(reserve|release)$/,
        'auth/register': /^\/api\/auth\/register$/,
        'auth/login': /^\/api\/auth\/login$/,
        'auth/reference-access': /^\/api\/auth\/reference-access$/,
        'checkout/place-order': /^\/api\/checkout\/place-order$/,
        'submit-utr': /^\/api\/orders\/[^/]+\/submit-utr$/,
        'product-image': /^\/api\/seller\/stores\/[^/]+\/products\/[^/]+\/image$/,
      };
      if (!matches[bucket]?.test(p)) return next();
      const r = rateLimitCheck(`${bucket}:${clientIp(c)}`, rule);
      if (!r.ok) {
        c.header('Retry-After', String(r.retryAfterSec));
        return c.json(
          { error: `Too many requests. ${Math.ceil(r.retryAfterSec / 60)} min me dobara try karo.` },
          429
        );
      }
      await next();
    });
  };
  Object.keys(LIMITS).forEach(limitBy);

  apiApp.use('*', async (c, next) => {
    if (/^\/api\/(auth\/(register|login)|checkout\/place-order|orders\/[^/]+\/submit-utr)$/.test(c.req.path) &&
        Boolean(c.env?.TURNSTILE_SECRET) !== Boolean(c.env?.TURNSTILE_SITE_KEY)) {
      return c.json({ error: 'Human verification configuration is incomplete.' }, 503);
    }
    await next();
  });

  apiApp.use('/api/auth/*', async (c, next) => {
    jwtSecret(c); // Fail before registration/invite mutations, not at token issuance.
    await next();
  });

  // --- public platform config (Turnstile site key optional) ---
  apiApp.get('/api/config', (c) =>
    c.json({ turnstileSiteKey: c.env?.TURNSTILE_SECRET && c.env?.TURNSTILE_SITE_KEY ? c.env.TURNSTILE_SITE_KEY : null })
  );



  // ---------------------------------------------------------------------------
  // 1. HEALTH & PLATFORM DIRECTORY
  // ---------------------------------------------------------------------------
  apiApp.get('/api/health', async (c) => {
    await cleanExpiredLocks(db);
    const storeCount = (await db.get<{ cnt: number }>('SELECT COUNT(*) as cnt FROM stores WHERE is_active = 1')) as {
      cnt: number;
    };
    return c.json({
      status: 'ok',
      service: 'HaatStack Engine v1.0',
      runtime: 'Hono + SQLite (Cloudflare D1 Ready)',
      activeStores: storeCount?.cnt ?? 0,
      timestamp: new Date().toISOString(),
    });
  });

  apiApp.get('/api/stores', async (c) => {
    await cleanExpiredLocks(db);

    const stores = (await db.all(
      `SELECT s.*,
        (SELECT COUNT(*) FROM products p WHERE p.store_id = s.id AND p.is_active = 1) as product_count,
        (SELECT MIN(v.price_inr) FROM product_variants v JOIN products p ON p.id = v.product_id WHERE v.store_id = s.id AND p.is_active = 1) as min_price_inr
       FROM stores s
       WHERE s.is_active = 1
       ORDER BY s.is_reference ASC, s.created_at DESC`
    )) as Record<string, unknown>[];

    return c.json({
      stores: stores.map(sanitizePublicStore),
    });
  });

  apiApp.get('/api/stores/check-slug', async (c) => {
    const raw = c.req.query('slug') || '';
    const slug = slugify(raw);
    if (!slug || slug.length < 3) {
      return c.json({ slug, available: false, reason: 'Slug must be at least 3 characters' });
    }
    const reserved = ['admin', 'api', 'dashboard', 'login', 'register', 'order', 'explore'];
    if (reserved.includes(slug)) {
      return c.json({ slug, available: false, reason: 'This URL is reserved' });
    }
    const found = await db.get('SELECT id FROM stores WHERE slug = ?', [slug]);
    return c.json({ slug, available: !found });
  });

  apiApp.get('/api/stores/:slug', async (c) => {
    const slug = c.req.param('slug');
    const sessionToken = c.req.query('session') || '';
    await cleanExpiredLocks(db);
    const now = Date.now();

    const storeRow = (await db.get('SELECT * FROM stores WHERE slug = ? AND is_active = 1', [slug])) as
      | Record<string, unknown>
      | undefined;

    if (!storeRow) {
      return c.json({ error: 'Store not found or currently offline.' }, 404);
    }

    const products = (await db.all('SELECT * FROM products WHERE store_id = ? AND is_active = 1 ORDER BY created_at DESC', [
      storeRow.id,
    ])) as Record<string, any>[];

    const variants = (await db.all('SELECT * FROM product_variants WHERE store_id = ? ORDER BY sort_order ASC, price_inr ASC', [
      storeRow.id,
    ])) as Record<string, any>[];

    const activeLocks = (await db.all(
      `SELECT variant_id, session_token, quantity, expires_at
       FROM inventory_locks
       WHERE store_id = ? AND status = 'active' AND expires_at > ?`,
      [storeRow.id, now]
    )) as {
      variant_id: string;
      session_token: string;
      quantity: number;
      expires_at: number;
    }[];

    const productsWithVariants = products.map((p) => {
      const pVariants = variants
        .filter((v) => v.product_id === p.id)
        .map((v) => {
          const locksForVariant = activeLocks.filter((l) => l.variant_id === v.id);
          const lockedByOthers = locksForVariant
            .filter((l) => l.session_token !== sessionToken)
            .reduce((sum, l) => sum + l.quantity, 0);
          const lockedByMe = locksForVariant
            .filter((l) => l.session_token === sessionToken)
            .reduce((sum, l) => sum + l.quantity, 0);
          const earliestUnlock = locksForVariant
            .filter((l) => l.session_token !== sessionToken)
            .reduce((min, l) => (min === 0 || l.expires_at < min ? l.expires_at : min), 0);

          return {
            ...v,
            available_stock: Math.max(0, v.stock - lockedByOthers),
            locked_by_others: lockedByOthers,
            locked_by_me: lockedByMe,
            next_unlock_at: earliestUnlock || null,
          };
        });

      return {
        ...p,
        is_active: Boolean(p.is_active),
        variants: pVariants,
      };
    });

    const coupons = await db.all(
      `SELECT code, discount_type, discount_value, min_order_inr, max_discount_inr
       FROM coupons
       WHERE store_id = ? AND is_active = 1 AND used_count < usage_limit`,
      [storeRow.id]
    );

    return c.json({
      store: sanitizePublicStore(storeRow),
      products: productsWithVariants,
      coupons,
    });
  });

  // SEARCH — server-side filter + sort (fast catalog; URL-shareable)
  apiApp.get('/api/stores/:slug/search', async (c) => {
    const slug = c.req.param('slug');
    const q = (c.req.query('q') || '').trim().toLowerCase();
    const cat = (c.req.query('cat') || '').trim();
    const sort = c.req.query('sort') || 'newest';

    const storeRow = (await db.get('SELECT id FROM stores WHERE slug = ? AND is_active = 1', [slug])) as
      | { id: string }
      | undefined;
    if (!storeRow) return c.json({ error: 'Store not found.' }, 404);

    const products = (await db.all(
      'SELECT * FROM products WHERE store_id = ? AND is_active = 1',
      [storeRow.id]
    )) as Record<string, any>[];
    const variants = (await db.all(
      'SELECT * FROM product_variants WHERE store_id = ? ORDER BY sort_order ASC, price_inr ASC',
      [storeRow.id]
    )) as Record<string, any>[];

    let out: Record<string, any>[] = products.map((p) => {
      const pVariants = variants.filter((v) => v.product_id === p.id);
      const prices = pVariants.map((v) => v.price_inr);
      return {
        ...p,
        is_active: Boolean(p.is_active),
        min_price: prices.length ? Math.min(...prices) : 0,
        total_stock: pVariants.reduce((s, v) => s + Math.max(0, v.stock || 0), 0),
        variants: pVariants,
      };
    });

    if (cat && cat !== 'All') out = out.filter((p) => (p.category || '').toLowerCase() === cat.toLowerCase());
    if (q) {
      out = out.filter((p) =>
        [p.title, p.description, p.category, p.badge]
          .map((x) => String(x || '').toLowerCase())
          .some((hay) => hay.includes(q))
      );
    }
    out = sortProducts(out, sort);

    return c.json({ products: out, count: out.length, query: q, sort });
  });

  // ---------------------------------------------------------------------------
  // 2. ATOMIC INVENTORY LOCKS & CONCURRENCY ENGINE
  // ---------------------------------------------------------------------------
  apiApp.post('/api/locks/reserve', async (c) => {
    const body = await c.req.json();
    const { storeId, sessionToken, items } = body as {
      storeId: string;
      sessionToken: string;
      items: { variantId: string; quantity: number }[];
    };

    if (!storeId || !sessionToken || !Array.isArray(items) || items.length === 0) {
      return c.json({ error: 'Invalid reservation request.' }, 400);
    }

    const now = Date.now();
    const expiresAt = now + LOCK_DURATION_MS;

    try {
      await cleanExpiredLocks(db);

      // Pre-validation (reads) — friendly 409 messages ke liye
      const planned: { variantId: string; quantity: number; expiresAt: number }[] = [];
      for (const item of items) {
        const qty = Math.max(1, Math.floor(Number(item.quantity) || 1));
        const variant = (await db.get(
          `SELECT v.id, v.label, v.stock, p.title
           FROM product_variants v
           JOIN products p ON p.id = v.product_id
           WHERE v.id = ? AND v.store_id = ?`,
          [item.variantId, storeId]
        )) as { id: string; label: string; stock: number; title: string } | null;

        if (!variant) {
          return c.json({ error: 'Selected product variant no longer exists.' }, 400);
        }

        const otherLocks = (await db.get(
          `SELECT COALESCE(SUM(quantity), 0) as locked_qty, MIN(expires_at) as min_exp
           FROM inventory_locks
           WHERE variant_id = ? AND status = 'active' AND expires_at > ? AND session_token != ?`,
          [variant.id, now, sessionToken]
        )) as { locked_qty: number; min_exp: number | null };

        const available = variant.stock - (otherLocks?.locked_qty || 0);
        if (available < qty) {
          const waitSec = otherLocks?.min_exp ? Math.max(1, Math.ceil((otherLocks.min_exp - now) / 1000)) : 0;
          const lockMsg =
            otherLocks && otherLocks.locked_qty > 0
              ? ` (${otherLocks.locked_qty} unit currently reserved in another buyer's active checkout — unlocks in ~${waitSec}s)`
              : '';
          return c.json(
            {
              error: `Insufficient stock for "${variant.title} (${variant.label})". Available right now: ${Math.max(0, available)}${lockMsg}.`,
            },
            409
          );
        }

        planned.push({ variantId: variant.id, quantity: qty, expiresAt });
      }

      // ATOMIC BATCH: release prior session holds + guarded inserts.
      // Guard: INSERT sirf tab hota hai jab availability abhi bhi >= qty hai.
      // Guard fail → assert CHECK violation → poora batch rollback.
      const stmts: BatchStatement[] = [
        {
          sql: `UPDATE inventory_locks SET status = 'released'
                WHERE store_id = ? AND session_token = ? AND status = 'active'`,
          params: [storeId, sessionToken],
        },
      ];
      for (const p of planned) {
        stmts.push({
          sql: `INSERT INTO inventory_locks (id, store_id, variant_id, session_token, quantity, expires_at, status, created_at)
                SELECT ?, ?, v.id, ?, ?, ?, 'active', ?
                FROM product_variants v
                WHERE v.id = ? AND v.store_id = ?
                  AND (v.stock - COALESCE((SELECT SUM(l.quantity) FROM inventory_locks l
                       WHERE l.variant_id = v.id AND l.status = 'active' AND l.expires_at > ? AND l.session_token != ?), 0)) >= ?`,
          params: [
            randomId('lck'),
            storeId,
            sessionToken,
            p.quantity,
            expiresAt,
            new Date(now).toISOString(),
            p.variantId,
            storeId,
            now,
            sessionToken,
            p.quantity,
          ],
        });
        stmts.push(assertChanged());
      }
      stmts.push(assertCleanup());

      await db.batch(stmts);

      return c.json({
        ok: true,
        lockExpiresAt: expiresAt,
        ttlSeconds: Math.floor(LOCK_DURATION_MS / 1000),
        reservations: planned,
      });
    } catch (err: any) {
      const raced = err?.message?.includes('haatstack_asserts') || err?.message?.includes('CHECK');
      return c.json(
        {
          error: raced
            ? 'Someone just grabbed the last units while you were checking out. Please refresh and try again.'
            : publicError(err, 'Could not reserve inventory.'),
        },
        err.status || 409
      );
    }
  });

  apiApp.post('/api/locks/release', async (c) => {
    const { storeId, sessionToken } = await c.req.json();
    if (!storeId || !sessionToken) return c.json({ ok: true });
    await db.run(
      `UPDATE inventory_locks SET status = 'released'
       WHERE store_id = ? AND session_token = ? AND status = 'active'`,
      [storeId, sessionToken]
    );
    return c.json({ ok: true });
  });

  apiApp.get('/api/locks/inspect/:slug', async (c) => {
    const slug = c.req.param('slug');
    await cleanExpiredLocks(db);
    const now = Date.now();

    const store = (await db.get('SELECT id, name, slug FROM stores WHERE slug = ?', [slug])) as
      | { id: string; name: string; slug: string }
      | undefined;
    if (!store) return c.json({ error: 'Store not found' }, 404);

    const variants = (await db.all(
      `SELECT v.id, v.label, v.sku, v.stock, v.price_inr, p.title as product_title
       FROM product_variants v
       JOIN products p ON p.id = v.product_id
       WHERE v.store_id = ? AND p.is_active = 1
       ORDER BY v.stock ASC`,
      [store.id]
    )) as any[];

    const locks = (await db.all(
      `SELECT id, variant_id, session_token, quantity, expires_at, created_at
       FROM inventory_locks
       WHERE store_id = ? AND status = 'active' AND expires_at > ?
       ORDER BY expires_at ASC`,
      [store.id, now]
    )) as any[];

    return c.json({
      store,
      serverTime: now,
      variants: variants.map((v) => {
        const vLocks = locks.filter((l) => l.variant_id === v.id);
        const lockedQty = vLocks.reduce((s, l) => s + l.quantity, 0);
        return {
          ...v,
          locked_qty: lockedQty,
          available_stock: Math.max(0, v.stock - lockedQty),
          active_holds: vLocks.map((l) => ({
            id: l.id,
            buyerSessionMask: l.session_token.slice(0, 10) + '…',
            isSimulatedBuyer: l.session_token.startsWith('sim_buyer_'),
            sessionToken: l.session_token.startsWith('sim_buyer_') ? l.session_token : undefined,
            quantity: l.quantity,
            remainingSeconds: Math.max(0, Math.ceil((l.expires_at - now) / 1000)),
          })),
        };
      }),
    });
  });

  // ---------------------------------------------------------------------------
  // 3. QUOTE CALCULATOR & ORDER PLACEMENT
  // ---------------------------------------------------------------------------
  async function computeOrderPricing(
    store: Record<string, any>,
    items: { variantId: string; quantity: number }[],
    pincode: string,
    couponCode: string,
    paymentMethod: string
  ) {
    let subtotalInr = 0;
    let taxIncludedInr = 0;

    const resolvedItems = [];
    for (const item of items) {
      const qty = Math.max(1, Math.floor(Number(item.quantity) || 1));
      const row = (await db.get(
        `SELECT v.*, p.title as product_title, p.gst_percent, p.id as product_id
         FROM product_variants v
         JOIN products p ON p.id = v.product_id
         WHERE v.id = ? AND v.store_id = ? AND p.is_active = 1`,
        [item.variantId, store.id]
      )) as Record<string, any> | null;

      if (!row) {
        throw new Error('One or more items in your cart are unavailable.');
      }
      const lineTotal = row.price_inr * qty;
      subtotalInr += lineTotal;
      const lineTax = lineTotal - lineTotal / (1 + (row.gst_percent || 0) / 100);
      taxIncludedInr += lineTax;

      resolvedItems.push({
        productId: row.product_id,
        variantId: row.id,
        productTitle: row.product_title,
        variantLabel: row.label,
        sku: row.sku || '',
        gstPercent: row.gst_percent || 0,
        unitPriceInr: row.price_inr,
        quantity: qty,
        lineTotalInr: lineTotal,
      });
    }

    // Coupon calculation
    let discountInr = 0;
    let appliedCoupon = '';
    let couponError = '';

    if (couponCode && couponCode.trim()) {
      const normalized = couponCode.trim().toUpperCase();
      const cpn = (await db.get('SELECT * FROM coupons WHERE store_id = ? AND code = ? AND is_active = 1', [
        store.id,
        normalized,
      ])) as Record<string, any> | null;

      if (!cpn) {
        couponError = `Coupon "${normalized}" is invalid or inactive.`;
      } else if (cpn.used_count >= cpn.usage_limit) {
        couponError = `Coupon "${normalized}" has reached its usage limit.`;
      } else if (subtotalInr < cpn.min_order_inr) {
        couponError = `Add ₹${cpn.min_order_inr - subtotalInr} more to use "${normalized}" (min ₹${cpn.min_order_inr}).`;
      } else {
        if (cpn.discount_type === 'percent') {
          discountInr = Math.round((subtotalInr * cpn.discount_value) / 100);
          if (cpn.max_discount_inr > 0) {
            discountInr = Math.min(discountInr, cpn.max_discount_inr);
          }
        } else {
          discountInr = cpn.discount_value;
        }
        discountInr = Math.min(discountInr, subtotalInr);
        appliedCoupon = normalized;
      }
    }

    const discountedSubtotal = Math.max(0, subtotalInr - discountInr);

    // Pincode zone calculation
    const cleanPin2 = (pincode || '').replace(/\D/g, '');
    const prefix = String(store.pincode_prefix || '78');
    const isLocal = cleanPin2.length === 6 ? cleanPin2.startsWith(prefix) : true;
    const shippingZone = isLocal ? 'local' : 'national';

    let shippingInr = isLocal ? Number(store.local_shipping_fee) : Number(store.national_shipping_fee);
    if (store.free_shipping_min > 0 && discountedSubtotal >= Number(store.free_shipping_min)) {
      shippingInr = 0;
    }

    const totalInr = discountedSubtotal + shippingInr;
    // Direct UPI & COD have ₹0 gateway fee; Razorpay standard ~2% + 18% GST = 2.36%
    const gatewayFeeEstInr = paymentMethod === 'razorpay' ? Math.round(totalInr * 0.0236) : 0;
    const netSellerInr = Math.max(0, totalInr - shippingInr - gatewayFeeEstInr);

    return {
      resolvedItems,
      subtotalInr,
      discountInr,
      appliedCoupon,
      couponError,
      shippingZone,
      shippingInr,
      taxIncludedInr: Math.round(taxIncludedInr),
      totalInr,
      gatewayFeeEstInr,
      netSellerInr,
      estimatedDays: isLocal ? '2–3 days (Regional)' : '4–6 days (National)',
      estimatedDelivery: (() => {
        const handling = Math.max(0, Math.min(7, Number(store.handling_days ?? 1)));
        const min = handling + (isLocal ? 2 : 4);
        const max = handling + (isLocal ? 4 : 8);
        const day = (n: number) =>
          new Date(Date.now() + n * 86400000).toLocaleDateString('en-IN', {
            weekday: 'short',
            day: 'numeric',
            month: 'short',
          });
        return {
          minDays: min,
          maxDays: max,
          minDate: new Date(Date.now() + min * 86400000).toISOString().slice(0, 10),
          maxDate: new Date(Date.now() + max * 86400000).toISOString().slice(0, 10),
          label: `${day(min)} – ${day(max)}`,
          handlingDays: handling,
        };
      })(),
    };
  }

  apiApp.post('/api/checkout/quote', async (c) => {
    try {
      const { storeId, items, pincode, couponCode, paymentMethod } = await c.req.json();
      const store = (await db.get('SELECT * FROM stores WHERE id = ? AND is_active = 1', [storeId])) as
        | Record<string, any>
        | undefined;
      if (!store) return c.json({ error: 'Store not found.' }, 404);

      const quote = await computeOrderPricing(store, items || [], pincode || '', couponCode || '', paymentMethod || 'upi_direct');
      return c.json(quote);
    } catch (err: any) {
      return c.json({ error: publicError(err, 'Could not compute quote.') }, 400);
    }
  });

  apiApp.post('/api/checkout/place-order', async (c) => {
    try {
      const body = await c.req.json();
      const {
        storeId,
        sessionToken,
        customer,
        items,
        couponCode,
        paymentMethod,
        upiUtr,
        razorpayPaymentId,
        razorpayOrderId,
        razorpaySignature,
        buyerNote,
        turnstileToken,
      } = body;

      if (!storeId || !Array.isArray(items) || items.length === 0) {
        return c.json({ error: 'Cart is empty.' }, 400);
      }
      if (!customer?.name?.trim() || !customer?.phone?.trim() || !customer?.address?.trim() || !customer?.pincode?.trim()) {
        return c.json({ error: 'Please complete delivery name, phone, address, and 6-digit pincode.' }, 400);
      }
      const cleanPin = String(customer.pincode).replace(/\D/g, '');
      if (cleanPin.length !== 6) {
        return c.json({ error: 'Please enter a valid 6-digit Indian pincode.' }, 400);
      }

      const store = (await db.get('SELECT * FROM stores WHERE id = ? AND is_active = 1', [storeId])) as
        | Record<string, any>
        | undefined;
      if (!store) return c.json({ error: 'Store not found.' }, 404);

      // Seller-level Turnstile (optional — store ne apni keys di ho to)
      if (store.turnstile_secret_key || c.env?.TURNSTILE_SECRET) {
        const tsOk = await turnstileOk(store.turnstile_secret_key || c.env?.TURNSTILE_SECRET, turnstileToken, clientIp(c));
        if (!tsOk) {
          return c.json({ error: 'Please complete the human verification (captcha) and try again.' }, 400);
        }
      }

      if (paymentMethod === 'cod' && !store.cod_enabled) {
        return c.json({ error: 'Cash on Delivery is disabled for this store.' }, 400);
      }

      const cleanUtr = String(upiUtr || '').trim();
      if (paymentMethod === 'upi_direct' && cleanUtr && !/^[A-Za-z0-9]{10,22}$/.test(cleanUtr)) {
        return c.json({ error: 'UPI Reference / UTR number must be 12 digits (alphanumeric 10–22 chars).' }, 400);
      }

      // Payment proof is accepted only AFTER a server-created gateway order is bound
      // to this HaatStack order (razorpay-verify/webhook below). Never trust client IDs.
      const razorpayVerified = false;
      if (!['upi_direct', 'cod', 'razorpay'].includes(paymentMethod)) {
        return c.json({ error: 'Invalid payment method.' }, 400);
      }

      const now = Date.now();
      const nowIso = new Date(now).toISOString();

      await cleanExpiredLocks(db);

      const quote = await computeOrderPricing(store, items, cleanPin, couponCode || '', paymentMethod || 'upi_direct');

      // Pre-validation — friendly stock error ke liye
      for (const line of quote.resolvedItems) {
        const variant = (await db.get('SELECT stock FROM product_variants WHERE id = ? AND store_id = ?', [
          line.variantId,
          store.id,
        ])) as { stock: number } | null;

        const otherLocks = (await db.get(
          `SELECT COALESCE(SUM(quantity), 0) as locked_qty
           FROM inventory_locks
           WHERE variant_id = ? AND status = 'active' AND expires_at > ? AND session_token != ?`,
          [line.variantId, now, sessionToken || '']
        )) as { locked_qty: number };

        const available = (variant?.stock || 0) - (otherLocks?.locked_qty || 0);
        if (available < line.quantity) {
          return c.json(
            {
              error: `Stock just ran out or is reserved for "${line.productTitle} (${line.variantLabel})". Available: ${Math.max(0, available)}.`,
            },
            409
          );
        }
      }

      let paymentStatus = 'pending';
      if (paymentMethod === 'cod') {
        paymentStatus = 'cod_pending';
      } else if (paymentMethod === 'upi_direct') {
        paymentStatus = cleanUtr ? 'utr_submitted' : 'pending';
      } else if (paymentMethod === 'razorpay') {
        paymentStatus = razorpayVerified ? 'verified' : 'pending';
      }

      const orderId = randomId('ord');
      const orderNumber = generateOrderNumber();

      // ATOMIC BATCH: stock decrement (guarded) + lock convert + coupon increment (guarded) + order insert
      const stmts: BatchStatement[] = [];
      for (const line of quote.resolvedItems) {
        stmts.push({
          sql: `UPDATE product_variants SET stock = stock - ?
                WHERE id = ? AND store_id = ? AND stock >= ?`,
          params: [line.quantity, line.variantId, store.id, line.quantity],
        });
        stmts.push(assertChanged());
      }

      if (sessionToken) {
        stmts.push({
          sql: `UPDATE inventory_locks SET status = 'converted'
                WHERE store_id = ? AND session_token = ? AND status = 'active'`,
          params: [store.id, sessionToken],
        });
      }

      if (quote.appliedCoupon) {
        stmts.push({
          sql: `UPDATE coupons SET used_count = used_count + 1
                WHERE store_id = ? AND code = ? AND used_count < usage_limit`,
          params: [store.id, quote.appliedCoupon],
        });
        stmts.push(assertChanged());
      }

      stmts.push({
        sql: `INSERT INTO orders (
          id, order_number, store_id, customer_name, customer_phone, customer_email,
          shipping_address, shipping_city, shipping_state, shipping_pincode, shipping_zone,
          subtotal_inr, discount_inr, coupon_code, shipping_inr, tax_included_inr, total_inr,
          gateway_fee_est_inr, net_seller_inr, payment_method, payment_status,
          upi_utr, razorpay_payment_id, fulfillment_status, buyer_note, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'placed', ?, ?, ?)`,
        params: [
          orderId,
          orderNumber,
          store.id,
          customer.name.trim(),
          customer.phone.trim(),
          (customer.email || '').trim(),
          customer.address.trim(),
          (customer.city || '').trim(),
          (customer.state || store.state || 'Assam').trim(),
          cleanPin,
          quote.shippingZone,
          quote.subtotalInr,
          quote.discountInr,
          quote.appliedCoupon,
          quote.shippingInr,
          quote.taxIncludedInr,
          quote.totalInr,
          quote.gatewayFeeEstInr,
          quote.netSellerInr,
          paymentMethod || 'upi_direct',
          paymentStatus,
          cleanUtr,
          '', // payment id is recorded only by a verified, order-bound callback
          (buyerNote || '').trim(),
          nowIso,
          nowIso,
        ],
      });

      for (const line of quote.resolvedItems) {
        stmts.push({
          sql: `INSERT INTO order_items (
            id, order_id, product_id, variant_id, product_title, variant_label,
            sku, gst_percent, unit_price_inr, quantity, line_total_inr
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          params: [
            randomId('oi'),
            orderId,
            line.productId,
            line.variantId,
            line.productTitle,
            line.variantLabel,
            line.sku,
            line.gstPercent,
            line.unitPriceInr,
            line.quantity,
            line.lineTotalInr,
          ],
        });
      }

      stmts.push(assertCleanup());
      await db.batch(stmts);

      // Inventory ledger + low-stock alerts (post-batch, non-blocking)
      for (const line of quote.resolvedItems) {
        await invLog(db, storeId, line.variantId, -line.quantity, 'order_placed', orderNumber);
      }
      const storeRow = (await db.get('SELECT * FROM stores WHERE id = ?', [storeId])) as Record<string, any>;
      if (storeRow) {
        await checkLowStock(db, safeCtx(c), storeRow, quote.resolvedItems.map((i: any) => i.variantId));
        const itemCount = quote.resolvedItems.reduce((s: number, i: any) => s + i.quantity, 0);
        await emitStoreEvent(
          db,
          safeCtx(c),
          storeRow,
          'order_placed',
          `New order ${orderNumber} · ₹${quote.totalInr}`,
          `${customer?.name || 'Buyer'} placed an order (${itemCount} item${itemCount > 1 ? 's' : ''}). Payment: ${paymentMethod === 'upi_direct' ? 'Direct UPI — verify UTR' : paymentMethod === 'razorpay' ? 'Razorpay' : 'COD'}.`,
          orderNumber
        );
      }

      return c.json({ ok: true, orderId, orderNumber });
    } catch (err: any) {
      const raced = err?.message?.includes('haatstack_asserts') || err?.message?.includes('CHECK');
      return c.json(
        {
          error: raced
            ? 'Stock was grabbed by another buyer at the last moment. Please refresh your cart and try again.'
            : publicError(err, 'Could not place order.'),
        },
        err.status || 409
      );
    }
  });

  // ---------------------------------------------------------------------------
  // 4. PUBLIC ORDER TRACKING & UTR SUBMISSION
  // ---------------------------------------------------------------------------
  apiApp.get('/api/orders/:orderNumber', async (c) => {
    const orderNumber = c.req.param('orderNumber').trim().toUpperCase();

    const order = (await db.get('SELECT * FROM orders WHERE UPPER(order_number) = ?', [orderNumber])) as
      | Record<string, any>
      | undefined;
    if (!order) {
      return c.json({ error: 'Order not found. Check your order number (e.g. HS-261128-XXXX).' }, 404);
    }

    const store = (await db.get('SELECT * FROM stores WHERE id = ?', [order.store_id])) as Record<string, any>;
    const items = await db.all('SELECT * FROM order_items WHERE order_id = ?', [order.id]);

    // Logistics: auto courier tracking link + dispatch estimate
    const trackingUrl = trackingUrlFor(order.courier_name, order.tracking_number);
    const handling = Math.max(0, Math.min(7, Number(store?.handling_days ?? 1)));
    const dispatchBy = new Date(
      new Date(order.created_at || Date.now()).getTime() + handling * 86400000
    ).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

    // Privacy: order-number lookup is public and semi-guessable — mask buyer PII here.
    // Full phone/address stay available to the seller via their authenticated dashboard.
    const rawPhone = String(order.customer_phone || '').replace(/\D/g, '');
    const maskedOrder = {
      ...order,
      customer_phone: rawPhone ? `•••••${rawPhone.slice(-4)}` : order.customer_phone,
      shipping_address: `${String(order.shipping_address || '').slice(0, 6)}••••• (full address shared with the seller)`,
    };

    return c.json({
      order: maskedOrder,
      items,
      store: sanitizePublicStore(store),
      logistics: {
        trackingUrl: trackingUrl || order.tracking_url || null,
        dispatchBy,
        handlingDays: handling,
        courierDetected: Boolean(trackingUrl),
      },
    });
  });

  apiApp.post('/api/orders/:orderNumber/submit-utr', async (c) => {
    const captchaBody = await c.req.json();
    const captchaStore = await db.get<{ turnstile_secret_key?: string }>(
      'SELECT s.turnstile_secret_key FROM stores s JOIN orders o ON o.store_id = s.id WHERE UPPER(o.order_number) = ?',
      [c.req.param('orderNumber').trim().toUpperCase()]);
    if (!(await turnstileOk(captchaStore?.turnstile_secret_key || c.env?.TURNSTILE_SECRET, captchaBody.turnstileToken, clientIp(c)))) {
      return c.json({ error: 'Please complete the human verification and try again.' }, 400);
    }

    const orderNumber = c.req.param('orderNumber').trim().toUpperCase();
    const { upiUtr } = await c.req.json();
    const cleanUtr = String(upiUtr || '').trim();
    if (!/^[A-Za-z0-9]{10,22}$/.test(cleanUtr)) {
      return c.json({ error: 'Please enter a valid 12-digit UPI UTR / Reference ID.' }, 400);
    }

    const order = (await db.get('SELECT id, payment_method, payment_status, store_id, order_number, total_inr FROM orders WHERE UPPER(order_number) = ?', [orderNumber])) as
      | { id: string; payment_method: string; payment_status: string; store_id: string; order_number: string; total_inr: number }
      | undefined;
    if (!order) return c.json({ error: 'Order not found.' }, 404);

    if (order.payment_method !== 'upi_direct') return c.json({ error: 'UTR submission is only available for direct UPI orders.' }, 400);
    if (['verified', 'refunded'].includes(order.payment_status)) {
      return c.json({ error: 'Payment is already verified or refunded.' }, 400);
    }

    const utrChanged = await db.run(
      `UPDATE orders SET upi_utr = ?, payment_status = 'utr_submitted', updated_at = ?
       WHERE id = ? AND payment_status NOT IN ('verified', 'refunded')`,
      [cleanUtr, new Date().toISOString(), order.id]
    );

    if (!utrChanged.changes) return c.json({ error: 'Payment status changed. Refresh the order.' }, 409);
    const utrStore = (await db.get('SELECT * FROM stores WHERE id = ?', [order.store_id])) as Record<string, any>;
    if (utrStore) {
      await emitStoreEvent(
        db,
        safeCtx(c),
        utrStore,
        'utr_submitted',
        `UTR submitted · ${order.order_number}`,
        `Buyer submitted UPI UTR ${cleanUtr} for ${order.order_number} (₹${order.total_inr}). Verify it in console → Payments.`,
        order.order_number
      );
    }

    return c.json({ ok: true, upiUtr: cleanUtr });
  });

  // ---------------------------------------------------------------------------
  // 4.5 RAZORPAY AUTOMATION (optional per-seller gateway; direct UPI untouched)
  // ---------------------------------------------------------------------------
  // Step A (server pe Razorpay order banao) — buyer ne humara order pehle
  // place kar liya hota hai (stock locked), ab gateway-side order banate hai.
  apiApp.post('/api/checkout/razorpay-order', async (c) => {
    try {
      const { orderNumber } = await c.req.json();
      const on = String(orderNumber || '').trim().toUpperCase();

      const order = (await db.get('SELECT * FROM orders WHERE UPPER(order_number) = ?', [on])) as
        | Record<string, any>
        | undefined;
      if (!order) return c.json({ error: 'Order not found.' }, 404);
      if (order.payment_method !== 'razorpay') {
        return c.json({ error: 'This order is not a Razorpay order.' }, 400);
      }
      if (order.payment_status === 'verified') {
        return c.json({ error: 'Order is already paid & verified.' }, 400);
      }

      const store = (await db.get('SELECT * FROM stores WHERE id = ?', [order.store_id])) as Record<string, any>;
      if (!store?.razorpay_key_id || !store?.razorpay_key_secret) {
        return c.json({ error: 'This store has not completed Razorpay setup. Please pay via UPI or COD.' }, 400);
      }

      // Razorpay Orders API (server-to-server, Basic auth)
      const auth = btoa(`${store.razorpay_key_id}:${store.razorpay_key_secret}`);
      const rzpRes = await fetch('https://api.razorpay.com/v1/orders', {
        method: 'POST',
        headers: {
          Authorization: `Basic ${auth}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          amount: Math.round(Number(order.total_inr) * 100), // paise
          currency: 'INR',
          receipt: order.order_number,
          notes: { order_number: order.order_number, store: store.slug },
        }),
      });
      const rzpData = (await rzpRes.json()) as { id?: string; error?: { description?: string } };
      if (!rzpRes.ok || !rzpData.id) {
        return c.json(
          { error: 'Payment provider could not create the order. Please retry or contact the seller.' },
          502
        );
      }

      await db.run(
        `INSERT INTO payment_refs (order_number, razorpay_order_id, created_at) VALUES (?, ?, ?)
         ON CONFLICT(order_number) DO UPDATE SET razorpay_order_id = excluded.razorpay_order_id`,
        [order.order_number, rzpData.id, new Date().toISOString()]
      );

      return c.json({
        ok: true,
        razorpayOrderId: rzpData.id,
        keyId: store.razorpay_key_id,
        amountPaise: Math.round(Number(order.total_inr) * 100),
      });
    } catch (err: any) {
      return c.json({ error: publicError(err, 'Could not create gateway order.') }, 500);
    }
  });

  // Step B (client redirect ke baad signature verify — Razorpay standard flow)
  apiApp.post('/api/orders/:orderNumber/razorpay-verify', async (c) => {
    const orderNumber = c.req.param('orderNumber').trim().toUpperCase();
    const body = await c.req.json();
    const { razorpayOrderId, razorpayPaymentId, razorpaySignature } = body as {
      razorpayOrderId: string;
      razorpayPaymentId: string;
      razorpaySignature: string;
    };

    const order = (await db.get('SELECT * FROM orders WHERE UPPER(order_number) = ?', [orderNumber])) as
      | Record<string, any>
      | undefined;
    if (!order) return c.json({ error: 'Order not found.' }, 404);

    const store = (await db.get('SELECT * FROM stores WHERE id = ?', [order.store_id])) as Record<string, any>;
    if (!store?.razorpay_key_secret) return c.json({ error: 'Store Razorpay secret missing.' }, 400);

    const ref = await db.get<{ razorpay_order_id: string }>('SELECT razorpay_order_id FROM payment_refs WHERE order_number = ?', [order.order_number]);
    if (order.payment_method !== 'razorpay' || !ref || ref.razorpay_order_id !== razorpayOrderId || !razorpayPaymentId) {
      return c.json({ error: 'Payment does not match this order.' }, 400);
    }
    if (!(await verifyHmacSha256Hex(`${razorpayOrderId}|${razorpayPaymentId}`, store.razorpay_key_secret, razorpaySignature))) {
      return c.json({ error: 'Razorpay payment signature verification failed.' }, 400);
    }

    if (order.payment_status === 'refunded') return c.json({ error: 'Refunded payments cannot be reverified.' }, 409);
    const verifiedChange = await db.run(
      `UPDATE orders SET payment_status = 'verified', razorpay_payment_id = ?, updated_at = ?
       WHERE id = ? AND payment_status NOT IN ('verified', 'refunded')`,
      [razorpayPaymentId, new Date().toISOString(), order.id]
    );
    if (!verifiedChange.changes) return c.json({ ok: true, duplicate: true });

    await emitStoreEvent(
      db,
      safeCtx(c),
      store,
      'payment_verified',
      `Payment verified · ${order.order_number}`,
      `Razorpay payment for ${order.order_number} (₹${order.total_inr}) auto-verified via signature. Ready to pack & ship.`,
      order.order_number
    );

    return c.json({ ok: true, verified: true });
  });

  // Step C (webhook safety-net —agar buyer ka browser band ho gaya to bhi
  // Razorpay ka server humein directly batata hai. HMAC verified, DB-matched.)
  apiApp.post('/api/webhooks/razorpay', async (c) => {
    const gotSig = c.req.header('X-Razorpay-Signature') || '';
    if (!/^[a-f0-9]{64}$/i.test(gotSig)) return c.json({ error: 'Invalid webhook signature.' }, 401);
    const rawBody = await c.req.text();
    let event = '';
    let notesOrderNumber = '';
    let rzpOrderId = '';
    let paymentId = '';

    try {
      const parsed = JSON.parse(rawBody) as {
        event?: string;
        payload?: Record<string, { entity?: { id?: string; order_id?: string; notes?: Record<string, string> } }>;
      };
      event = parsed.event || '';

      const paymentEntity = parsed.payload?.payment?.entity;
      const orderEntity = parsed.payload?.order?.entity;
      notesOrderNumber =
        paymentEntity?.notes?.order_number || orderEntity?.notes?.order_number || '';
      rzpOrderId = paymentEntity?.order_id || orderEntity?.id || '';
      paymentId = paymentEntity?.id || '';
    } catch {
      return c.json({ error: 'Invalid webhook payload.' }, 400);
    }

    // Kaunsi store? notes.order_number → humara order → store → uska webhook secret
    let webhookSecret = '';
    if (notesOrderNumber) {
      const order = (await db.get('SELECT store_id FROM orders WHERE UPPER(order_number) = ?', [
        notesOrderNumber.toUpperCase(),
      ])) as { store_id: string } | undefined;
      if (order) {
        const wh = (await db.get('SELECT webhook_secret FROM razorpay_webhooks WHERE store_id = ?', [
          order.store_id,
        ])) as { webhook_secret: string } | undefined;
        webhookSecret = wh?.webhook_secret || '';
      }
    }

    if (!webhookSecret) {
      return c.json({ error: 'Webhook could not be authenticated.' }, 401);
    }

    if (!(await verifyHmacSha256Hex(rawBody, webhookSecret, gotSig))) {
      return c.json({ error: 'Webhook signature verification failed.' }, 401);
    }

    // Signature valid — sirf money-in events pe order verified karo
    if (['payment.captured', 'order.paid'].includes(event) && notesOrderNumber) {
      const order = (await db.get('SELECT id, payment_method, payment_status, store_id, order_number, total_inr FROM orders WHERE UPPER(order_number) = ?', [
        notesOrderNumber.toUpperCase(),
      ])) as { id: string; payment_method: string; payment_status: string; store_id: string; order_number: string; total_inr: number } | undefined;
      const parsed = JSON.parse(rawBody);
      const entity = parsed.payload?.payment?.entity || parsed.payload?.order?.entity;
      const ref = order ? await db.get<{ razorpay_order_id: string }>('SELECT razorpay_order_id FROM payment_refs WHERE order_number = ?', [order.order_number]) : null;
      const fullOrder = order ? await db.get<{ payment_method: string }>('SELECT payment_method FROM orders WHERE id = ?', [order.id]) : null;
      const paidAmount = parsed.payload?.payment?.entity ? entity?.amount : entity?.amount_paid;
      if (!order || fullOrder?.payment_method !== 'razorpay' || !ref || ref.razorpay_order_id !== rzpOrderId ||
          entity?.currency !== 'INR' || paidAmount !== Math.round(Number(order.total_inr) * 100) ||
          (event === 'payment.captured' && entity?.status !== 'captured') ||
          (event === 'order.paid' && entity?.status !== 'paid')) {
        return c.json({ error: 'Webhook payment does not match this order.' }, 400);
      }
      if (!['verified', 'refunded'].includes(order.payment_status)) {
        const changed = await db.run(
          `UPDATE orders SET payment_status = 'verified', razorpay_payment_id = COALESCE(NULLIF(?, ''), razorpay_payment_id), updated_at = ?
           WHERE id = ? AND payment_status NOT IN ('verified', 'refunded')`,
          [paymentId, new Date().toISOString(), order.id]
        );
        if (!changed.changes) return c.json({ ok: true, duplicate: true });
        const whStore = (await db.get('SELECT * FROM stores WHERE id = ?', [order.store_id])) as Record<string, any>;
        if (whStore) {
          await emitStoreEvent(
            db,
            safeCtx(c),
            whStore,
            'payment_verified',
            `Payment verified · ${order.order_number}`,
            `Razorpay webhook auto-verified ${order.order_number} (₹${order.total_inr}). Ready to pack & ship.`,
            order.order_number
          );
        }
        return c.json({ ok: true, verified: true, order: notesOrderNumber });
      }
    }

    return c.json({ ok: true, ignored: event || 'no-action event' });
  });

  // ---------------------------------------------------------------------------
  // 5. SELLER AUTHENTICATION & ONBOARDING
  // ---------------------------------------------------------------------------
  apiApp.post('/api/auth/register', async (c) => {
    try {
      // Platform-level Turnstile (optional — sirf jab secret configured ho)
      const preBody = await c.req.json().catch(() => ({}) as any);
      if (!(await turnstileOk(c.env?.TURNSTILE_SECRET, preBody?.turnstileToken, clientIp(c)))) {
        return c.json({ error: 'Human verification failed. Please retry the captcha.' }, 400);
      }
      const body = preBody;
      const {
        sellerName,
        email,
        password,
        phone,
        storeName,
        storeSlug,
        category,
        city,
        state,
        pincodePrefix,
        upiId,
        whatsapp,
      } = body;

      if (!sellerName?.trim() || !email?.trim() || !password || password.length < 6) {
        return c.json({ error: 'Name, email, and a password (min 6 characters) are required.' }, 400);
      }
      if (!storeName?.trim()) {
        return c.json({ error: 'Please enter your store name.' }, 400);
      }

      const normalizedEmail = email.trim().toLowerCase();
      const finalSlug = slugify(storeSlug || storeName);
      if (finalSlug.length < 3) {
        return c.json({ error: 'Store URL slug must be at least 3 characters.' }, 400);
      }

      const existingEmail = await db.get('SELECT id FROM sellers WHERE email = ?', [normalizedEmail]);
      if (existingEmail) {
        return c.json({ error: 'An account with this email already exists. Please sign in.' }, 409);
      }
      const existingSlug = await db.get('SELECT id FROM stores WHERE slug = ?', [finalSlug]);
      if (existingSlug) {
        return c.json({ error: `Store link "/s/${finalSlug}" is already taken. Try another slug.` }, 409);
      }

      // INVITE-ONLY GATE — bina valid invite code koi store nahi ban sakta (zero risk)
      const inviteCode = String(body.inviteCode || '').trim().toUpperCase();
      if (!inviteCode) {
        return c.json({ error: 'Invite code required. HaatStack invite-only hai — platform admin se apna code lo.' }, 403);
      }
      try {
        const consumed = await db.run(
          `UPDATE invite_codes SET used_count = used_count + 1 WHERE code = ? AND revoked = 0 AND (expires_at IS NULL OR expires_at > ?) AND used_count < max_uses`,
          [inviteCode, Date.now()]
        );
        if (!consumed.changes) {
          return c.json({ error: 'Invite code invalid, expired, ya already used. Admin se fresh code lo.' }, 403);
        }
      } catch {
        return c.json({ error: 'Invite system active hai par koi code mint nahi hua. Platform admin se contact karo.' }, 403);
      }

      const pwHash = await hashPassword(password);
      const sellerId = randomId('sel');
      const storeId = randomId('str');
      const now = new Date().toISOString();
      const cleanPhone = String(phone || whatsapp || '').replace(/\D/g, '');
      const cleanWa = String(whatsapp || phone || '').replace(/\D/g, '');

      await db.batch([
        {
          sql: `INSERT INTO sellers (id, name, email, password_hash, phone, created_at)
                VALUES (?, ?, ?, ?, ?, ?)`,
          params: [sellerId, sellerName.trim(), normalizedEmail, pwHash, cleanPhone, now],
        },
        {
          sql: `INSERT INTO stores (
            id, seller_id, slug, name, tagline, description, category, city, state,
            pincode_prefix, whatsapp, upi_id, upi_payee_name, cod_enabled,
            local_shipping_fee, national_shipping_fee, free_shipping_min,
            accent_color, is_reference, is_active, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 50, 99, 999, '#1D5B43', 0, 1, ?)`,
          params: [
            storeId,
            sellerId,
            finalSlug,
            storeName.trim(),
            `Official direct storefront of ${storeName.trim()}`,
            `Order directly from ${storeName.trim()}. Instant UPI checkout & verified dispatch.`,
            (category || 'General').trim(),
            (city || 'Guwahati').trim(),
            (state || 'Assam').trim(),
            String(pincodePrefix || '78').slice(0, 2),
            cleanWa.startsWith('91') ? cleanWa : cleanWa.length === 10 ? `91${cleanWa}` : cleanWa,
            (upiId || '').trim(),
            storeName.trim(),
            now,
          ],
        },
        assertCleanup(),
      ]);

      const token = await signJwt({ sellerId, email: normalizedEmail, scope: 'seller' }, jwtSecret(c));
      const stores = await db.all('SELECT * FROM stores WHERE seller_id = ?', [sellerId]);

      return c.json({
        token,
        seller: { id: sellerId, name: sellerName.trim(), email: normalizedEmail, phone: cleanPhone },
        stores,
      });
    } catch (err: any) {
      const conflict = err?.message?.includes('UNIQUE');
      return c.json(
        { error: conflict ? 'This email or store URL is already taken. Try another one.' : publicError(err, 'Registration failed.') },
        400
      );
    }
  });

  apiApp.post('/api/auth/login', async (c) => {
    const { email, password, turnstileToken } = await c.req.json();
    if (!(await turnstileOk(c.env?.TURNSTILE_SECRET, turnstileToken, clientIp(c)))) {
      return c.json({ error: 'Human verification failed. Please retry the captcha.' }, 400);
    }
    const normalizedEmail = String(email || '').trim().toLowerCase();

    const seller = (await db.get('SELECT * FROM sellers WHERE email = ?', [normalizedEmail])) as
      | Record<string, any>
      | undefined;
    if (!seller) {
      return c.json({ error: 'Invalid email or password.' }, 401);
    }

    const valid = await verifyPassword(String(password || ''), seller.password_hash);
    if (!valid) {
      return c.json({ error: 'Invalid email or password.' }, 401);
    }

    const demoStore = await db.get<{ id: string }>('SELECT id FROM stores WHERE seller_id = ? AND is_reference = 1 LIMIT 1', [seller.id]);
    const token = await signJwt({ sellerId: seller.id, email: seller.email,
      scope: demoStore ? 'reference' : 'seller', ...(demoStore ? { storeId: demoStore.id } : {}) }, jwtSecret(c));
    const stores = demoStore
      ? await db.all('SELECT * FROM stores WHERE seller_id = ? AND id = ?', [seller.id, demoStore.id])
      : await db.all('SELECT * FROM stores WHERE seller_id = ? ORDER BY created_at DESC', [seller.id]);

    return c.json({
      token,
      seller: { id: seller.id, name: seller.name, email: seller.email, phone: seller.phone },
      stores: demoStore ? redactReferenceData(stores) : stores,
    });
  });

  apiApp.post('/api/auth/reference-access', async (c) => {
    const { slug } = await c.req.json();
    const store = (await db.get('SELECT * FROM stores WHERE slug = ? AND is_reference = 1', [slug || 'brahmaputra-leaf'])) as
      | Record<string, any>
      | undefined;
    if (!store) {
      return c.json({ error: 'Reference store not available.' }, 404);
    }
    const seller = (await db.get('SELECT * FROM sellers WHERE id = ?', [store.seller_id])) as Record<string, any>;
    const token = await signJwt({ sellerId: seller.id, email: seller.email, scope: 'reference', storeId: String(store.id) }, jwtSecret(c));
    const stores = [redactReferenceData(store)];

    return c.json({
      token,
      seller: { id: seller.id, name: seller.name, email: seller.email, phone: seller.phone },
      stores,
    });
  });

  apiApp.get('/api/auth/me', requireSeller, async (c) => {
    const jwt = c.get('seller');
    const seller = await db.get('SELECT id, name, email, phone, created_at FROM sellers WHERE id = ?', [jwt.sellerId]);
    if (!seller) return c.json({ error: 'Seller not found.' }, 404);
    const stores = jwt.scope === 'reference'
      ? await db.all('SELECT * FROM stores WHERE seller_id = ? AND id = ?', [jwt.sellerId, jwt.storeId])
      : await db.all('SELECT * FROM stores WHERE seller_id = ? ORDER BY created_at DESC', [jwt.sellerId]);
    return c.json({ seller, stores });
  });

  // ---------------------------------------------------------------------------
  // 6. PROTECTED SELLER STORE, CATALOG, COUPON & ORDER MANAGEMENT
  // ---------------------------------------------------------------------------
  apiApp.post('/api/seller/stores', requireSeller, async (c) => {
    const jwt = c.get('seller');
    const body = await c.req.json();
    const name = String(body.name || '').trim();
    const slug = slugify(body.slug || name);
    if (!name || slug.length < 3) {
      return c.json({ error: 'Store name and valid URL slug (min 3 chars) required.' }, 400);
    }

    const exists = await db.get('SELECT id FROM stores WHERE slug = ?', [slug]);
    if (exists) return c.json({ error: `Store slug "/s/${slug}" is already taken.` }, 409);

    const storeId = randomId('str');
    const now = new Date().toISOString();
    await db.run(
      `INSERT INTO stores (
        id, seller_id, slug, name, tagline, description, category, city, state,
        pincode_prefix, whatsapp, upi_id, upi_payee_name, cod_enabled,
        local_shipping_fee, national_shipping_fee, free_shipping_min,
        accent_color, is_reference, is_active, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 50, 99, 999, '#1D5B43', 0, 1, ?)`,
      [
        storeId,
        jwt.sellerId,
        slug,
        name,
        body.tagline || `Direct storefront of ${name}`,
        body.description || '',
        body.category || 'General',
        body.city || 'Guwahati',
        body.state || 'Assam',
        String(body.pincodePrefix || '78').slice(0, 2),
        String(body.whatsapp || '').replace(/\D/g, ''),
        String(body.upiId || '').trim(),
        name,
        now,
      ]
    );

    const store = await db.get('SELECT * FROM stores WHERE id = ?', [storeId]);
    return c.json({ store });
  });

  apiApp.get('/api/seller/stores/:storeId/dashboard', requireSeller, async (c) => {
    const jwt = c.get('seller');
    const storeId = c.req.param('storeId');
    await cleanExpiredLocks(db);
    const now = Date.now();

    const store = await getOwnedStore(db, storeId, jwt.sellerId);
    if (!store) return c.json({ error: 'Store not found or access denied.' }, 403);

    const wh = (await db.get('SELECT webhook_secret FROM razorpay_webhooks WHERE store_id = ?', [storeId])) as
      | { webhook_secret: string }
      | undefined;

    const products = (await db.all('SELECT * FROM products WHERE store_id = ? ORDER BY created_at DESC', [storeId])) as Record<
      string,
      any
    >[];
    const variants = (await db.all('SELECT * FROM product_variants WHERE store_id = ? ORDER BY sort_order ASC', [
      storeId,
    ])) as Record<string, any>[];
    const activeLocks = (await db.all(
      `SELECT variant_id, COALESCE(SUM(quantity), 0) as locked_qty
       FROM inventory_locks
       WHERE store_id = ? AND status = 'active' AND expires_at > ?
       GROUP BY variant_id`,
      [storeId, now]
    )) as { variant_id: string; locked_qty: number }[];

    const lockMap = new Map(activeLocks.map((l) => [l.variant_id, l.locked_qty]));

    const fullProducts = products.map((p) => ({
      ...p,
      is_active: Boolean(p.is_active),
      variants: variants
        .filter((v) => v.product_id === p.id)
        .map((v) => ({
          ...v,
          locked_qty: lockMap.get(v.id) || 0,
        })),
    }));

    const orders = (await db.all('SELECT * FROM orders WHERE store_id = ? ORDER BY created_at DESC LIMIT 200', [
      storeId,
    ])) as Record<string, any>[];

    const orderItems = (await db.all(
      `SELECT oi.* FROM order_items oi
       JOIN orders o ON o.id = oi.order_id
       WHERE o.store_id = ?`,
      [storeId]
    )) as Record<string, any>[];

    const fullOrders = orders.map((o) => ({
      ...o,
      items: orderItems.filter((i) => i.order_id === o.id),
    }));

    const coupons = await db.all('SELECT * FROM coupons WHERE store_id = ? ORDER BY code ASC', [storeId]);

    // Compute transparent real metrics (excluding cancelled orders)
    const validOrders = orders.filter((o) => o.fulfillment_status !== 'cancelled');
    const grossSalesInr = validOrders.reduce((s, o) => s + Number(o.total_inr), 0);
    const netProductTakeHomeInr = validOrders.reduce((s, o) => s + Number(o.net_seller_inr), 0);
    const pendingUtrCount = validOrders.filter(
      (o) => o.payment_status === 'utr_submitted' || (o.payment_method === 'upi_direct' && o.payment_status === 'pending')
    ).length;
    const toShipCount = validOrders.filter((o) => ['placed', 'confirmed', 'packed'].includes(o.fulfillment_status)).length;
    const lowStockCount = variants.filter((v) => v.stock <= 3).length;

    return c.json({
      store: {
        ...store,
        cod_enabled: Boolean(store.cod_enabled),
        is_reference: Boolean(store.is_reference),
        is_active: Boolean(store.is_active),
        razorpay_webhook_secret: wh?.webhook_secret || '',
      },
      metrics: {
        totalOrders: validOrders.length,
        grossSalesInr,
        netProductTakeHomeInr,
        pendingUtrCount,
        toShipCount,
        lowStockCount,
      },
      products: fullProducts,
      orders: fullOrders,
      coupons,
    });
  });

  apiApp.put('/api/seller/stores/:storeId', requireSeller, async (c) => {
    const jwt = c.get('seller');
    const storeId = c.req.param('storeId');
    const store = await getOwnedStore(db, storeId, jwt.sellerId);
    if (!store) return c.json({ error: 'Access denied.' }, 403);

    const b = await c.req.json();
    // Demo-store guard: sample stores are public sandboxes — their payout UPI must never be redirected.
    const DEMO_LOCKED_SLUGS = ['brahmaputra-leaf', 'sualkuchi-loom'];
    if (DEMO_LOCKED_SLUGS.includes(String(store.slug))) {
      const upiChanged = b.upi_id != null && String(b.upi_id).trim() !== String(store.upi_id || '').trim();
      const payeeChanged = b.upi_payee_name != null && String(b.upi_payee_name).trim() !== String(store.upi_payee_name || '').trim();
      if (upiChanged || payeeChanged) {
        return c.json({ error: 'Demo store UPI is locked for safety. This is sample data — no real payments.' }, 403);
      }
    }
    const tsSite = String(b.turnstile_site_key ?? store.turnstile_site_key ?? '').trim();
    const tsSecret = String(b.turnstile_secret_key ?? store.turnstile_secret_key ?? '').trim();
    if (Boolean(tsSite) !== Boolean(tsSecret)) return c.json({ error: 'Save both Turnstile keys together, or clear both.' }, 400);
    const rawWa = String(b.whatsapp ?? store.whatsapp).replace(/\D/g, '');
    const formattedWa = rawWa.length === 10 ? `91${rawWa}` : rawWa;

    await db.run(
      `UPDATE stores SET
        name = ?,
        tagline = ?,
        description = ?,
        category = ?,
        city = ?,
        state = ?,
        pincode_prefix = ?,
        whatsapp = ?,
        upi_id = ?,
        upi_payee_name = ?,
        razorpay_key_id = ?,
        razorpay_key_secret = ?,
        cod_enabled = ?,
        local_shipping_fee = ?,
        national_shipping_fee = ?,
        free_shipping_min = ?,
        gstin = ?,
        accent_color = ?,
        is_active = ?
       WHERE id = ?`,
      [
        String(b.name ?? store.name).trim(),
        String(b.tagline ?? store.tagline).trim(),
        String(b.description ?? store.description).trim(),
        String(b.category ?? store.category).trim(),
        String(b.city ?? store.city).trim(),
        String(b.state ?? store.state).trim(),
        String(b.pincode_prefix ?? store.pincode_prefix).slice(0, 2),
        formattedWa,
        String(b.upi_id ?? store.upi_id).trim(),
        String(b.upi_payee_name ?? store.upi_payee_name).trim(),
        String(b.razorpay_key_id ?? store.razorpay_key_id).trim(),
        String(b.razorpay_key_secret ?? store.razorpay_key_secret).trim(),
        b.cod_enabled === undefined ? store.cod_enabled : b.cod_enabled ? 1 : 0,
        Math.max(0, Number(b.local_shipping_fee ?? store.local_shipping_fee)),
        Math.max(0, Number(b.national_shipping_fee ?? store.national_shipping_fee)),
        Math.max(0, Number(b.free_shipping_min ?? store.free_shipping_min)),
        String(b.gstin ?? store.gstin).trim().toUpperCase(),
        String(b.accent_color ?? store.accent_color).trim(),
        b.is_active === undefined ? store.is_active : b.is_active ? 1 : 0,
        storeId,
      ]
    );

    // Automation: notification webhook URL + Turnstile keys (optional, additive)
    if (
      'notification_webhook_url' in b ||
      'turnstile_site_key' in b ||
      'turnstile_secret_key' in b ||
      'shiprocket_email' in b ||
      'shiprocket_key' in b ||
      'handling_days' in b
    ) {
      const newWa = String(b.notification_webhook_url ?? store.notification_webhook_url ?? '').trim();
      const newTs = String(b.turnstile_site_key ?? store.turnstile_site_key ?? '').trim();
      const newTsk = String(b.turnstile_secret_key ?? store.turnstile_secret_key ?? '').trim();
      const newSrE = String(b.shiprocket_email ?? store.shiprocket_email ?? '').trim();
      const newSrK = String(b.shiprocket_key ?? store.shiprocket_key ?? '').trim();
      const newHd = Math.max(0, Math.min(7, Number(b.handling_days ?? store.handling_days ?? 1)));
      await db.run(
        `UPDATE stores SET notification_webhook_url = ?, turnstile_site_key = ?, turnstile_secret_key = ?, shiprocket_email = ?, shiprocket_key = ?, handling_days = ? WHERE id = ?`,
        [newWa.slice(0, 500), newTs.slice(0, 120), newTsk.slice(0, 200), newSrE.slice(0, 200), newSrK.slice(0, 200), newHd, storeId]
      );
    }

    // Razorpay webhook secret (alag table me — existing stores untouched)
    const whSecretIn = 'razorpay_webhook_secret' in b ? String(b.razorpay_webhook_secret ?? '').trim() : null;
    if (whSecretIn !== null) {
      await db.run(
        `INSERT INTO razorpay_webhooks (store_id, webhook_secret, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(store_id) DO UPDATE SET webhook_secret = excluded.webhook_secret, updated_at = excluded.updated_at`,
        [storeId, whSecretIn, new Date().toISOString()]
      );
    }

    const updated = await db.get('SELECT * FROM stores WHERE id = ?', [storeId]);
    const wh = (await db.get('SELECT webhook_secret FROM razorpay_webhooks WHERE store_id = ?', [storeId])) as
      | { webhook_secret: string }
      | undefined;
    return c.json({ ok: true, store: { ...(updated as Record<string, any>), razorpay_webhook_secret: wh?.webhook_secret || '' } });
  });

  apiApp.post('/api/seller/stores/:storeId/products', requireSeller, async (c) => {
    const jwt = c.get('seller');
    const storeId = c.req.param('storeId');
    const store = await getOwnedStore(db, storeId, jwt.sellerId);
    if (!store) return c.json({ error: 'Access denied.' }, 403);

    const b = await c.req.json();
    if (!b.title?.trim()) return c.json({ error: 'Product title is required.' }, 400);
    const rawVariants =
      Array.isArray(b.variants) && b.variants.length > 0
        ? b.variants
        : [{ label: 'Standard', price_inr: 499, mrp_inr: 599, stock: 10, sku: '' }];

    const productId = randomId('prd');
    const now = new Date().toISOString();

    const stmts: BatchStatement[] = [
      {
        sql: `INSERT INTO products (id, store_id, title, description, category, image_url, badge, gst_percent, is_active, created_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        params: [
          productId,
          storeId,
          b.title.trim(),
          String(b.description || '').trim(),
          String(b.category || 'Featured').trim(),
          String(b.image_url || '').trim(),
          String(b.badge || '').trim(),
          Number(b.gst_percent ?? 5),
          b.is_active === false ? 0 : 1,
          now,
        ],
      },
    ];

    rawVariants.forEach((v: any, idx: number) => {
      const price = Math.max(1, Math.round(Number(v.price_inr) || 100));
      const mrp = Math.max(price, Math.round(Number(v.mrp_inr) || price));
      stmts.push({
        sql: `INSERT INTO product_variants (id, product_id, store_id, label, sku, price_inr, mrp_inr, stock, sort_order)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        params: [
          randomId('var'),
          productId,
          storeId,
          String(v.label || 'Standard').trim(),
          String(v.sku || '').trim(),
          price,
          mrp,
          Math.max(0, Math.floor(Number(v.stock) ?? 10)),
          idx,
        ],
      });
    });

    stmts.push(assertCleanup());
    await db.batch(stmts);
    return c.json({ ok: true, productId });
  });

  apiApp.put('/api/seller/stores/:storeId/products/:productId', requireSeller, async (c) => {
    const jwt = c.get('seller');
    const storeId = c.req.param('storeId');
    const productId = c.req.param('productId');
    const store = await getOwnedStore(db, storeId, jwt.sellerId);
    if (!store) return c.json({ error: 'Access denied.' }, 403);

    const b = await c.req.json();
    const existing = await db.get('SELECT id FROM products WHERE id = ? AND store_id = ?', [productId, storeId]);
    if (!existing) return c.json({ error: 'Product not found.' }, 404);

    const stmts: BatchStatement[] = [
      {
        sql: `UPDATE products SET
              title = ?, description = ?, category = ?, image_url = ?, badge = ?, gst_percent = ?, is_active = ?
             WHERE id = ? AND store_id = ?`,
        params: [
          String(b.title || 'Untitled').trim(),
          String(b.description || '').trim(),
          String(b.category || 'Featured').trim(),
          String(b.image_url || '').trim(),
          String(b.badge || '').trim(),
          Number(b.gst_percent ?? 5),
          b.is_active === false ? 0 : 1,
          productId,
          storeId,
        ],
      },
    ];

    if (Array.isArray(b.variants) && b.variants.length > 0) {
      const keepIds: string[] = [];
      b.variants.forEach((v: any, idx: number) => {
        const price = Math.max(1, Math.round(Number(v.price_inr) || 100));
        const mrp = Math.max(price, Math.round(Number(v.mrp_inr) || price));
        const stock = Math.max(0, Math.floor(Number(v.stock) ?? 0));

        if (v.id) {
          keepIds.push(v.id);
          stmts.push({
            sql: `UPDATE product_variants SET label = ?, sku = ?, price_inr = ?, mrp_inr = ?, stock = ?, sort_order = ?
                  WHERE id = ? AND product_id = ? AND store_id = ?`,
            params: [
              String(v.label || 'Standard').trim(),
              String(v.sku || '').trim(),
              price,
              mrp,
              stock,
              idx,
              v.id,
              productId,
              storeId,
            ],
          });
        } else {
          const newId = randomId('var');
          keepIds.push(newId);
          stmts.push({
            sql: `INSERT INTO product_variants (id, product_id, store_id, label, sku, price_inr, mrp_inr, stock, sort_order)
                  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            params: [newId, productId, storeId, String(v.label || 'Standard').trim(), String(v.sku || '').trim(), price, mrp, stock, idx],
          });
        }
      });

      const currentVars = (await db.all('SELECT id FROM product_variants WHERE product_id = ? AND store_id = ?', [
        productId,
        storeId,
      ])) as { id: string }[];
      for (const cv of currentVars) {
        if (!keepIds.includes(cv.id)) {
          stmts.push({ sql: 'DELETE FROM product_variants WHERE id = ?', params: [cv.id] });
        }
      }
    }

    stmts.push(assertCleanup());
    await db.batch(stmts);
    return c.json({ ok: true });
  });

  apiApp.post('/api/seller/stores/:storeId/products/:productId/image', requireSeller, async (c) => {
    const jwt = c.get('seller');
    const storeId = c.req.param('storeId');
    const productId = c.req.param('productId');
    const store = await getOwnedStore(db, storeId, jwt.sellerId);
    if (!store) return c.json({ error: 'Access denied.' }, 403);

    const existing = await db.get('SELECT id FROM products WHERE id = ? AND store_id = ?', [productId, storeId]);
    if (!existing) return c.json({ error: 'Product not found.' }, 404);

    const r2: R2PutLike | undefined = c.env?.R2;
    const base = String(c.env?.R2_PUBLIC_BASE || '').trim().replace(/\/+$/, '');
    if (!r2 || !base) {
      return c.json(
        { error: 'R2 storage is not configured for this deployment. Aap "Or paste image URL" field me link paste kar sakte hain.' },
        400
      );
    }

    let form: FormData;
    try {
      form = await c.req.formData();
    } catch {
      return c.json({ error: 'Invalid upload — multipart form-data expected.' }, 400);
    }
    const file = form.get('file');
    if (!(file instanceof File)) {
      return c.json({ error: 'No file uploaded (field name must be "file").' }, 400);
    }

    const ALLOWED: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
    const ext = ALLOWED[file.type];
    if (!ext) return c.json({ error: 'Sirf JPG, PNG ya WEBP images allowed hain.' }, 400);
    if (file.size > 5 * 1024 * 1024) return c.json({ error: 'Image 5 MB se chhoti honi chahiye.' }, 400);

    if (!base.startsWith('https://')) return c.json({ error: 'Storage must use HTTPS.' }, 503);
    const bytes = new Uint8Array(await file.arrayBuffer());
    const valid = ext === 'jpg' ? bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
      : ext === 'png' ? [137,80,78,71,13,10,26,10].every((v, i) => bytes[i] === v)
      : new TextDecoder().decode(bytes.slice(0,4)) === 'RIFF' && new TextDecoder().decode(bytes.slice(8,12)) === 'WEBP';
    if (!valid) return c.json({ error: 'Image contents do not match the file type.' }, 400);
    const key = `p/${storeId}/${productId}/${randomId('img')}.${ext}`;
    await r2.put(key, bytes.buffer, { httpMetadata: { contentType: file.type } });

    const imageUrl = `${base}/${key}`;
    await db.run('UPDATE products SET image_url = ? WHERE id = ? AND store_id = ?', [imageUrl, productId, storeId]);
    return c.json({ ok: true, imageUrl });
  });

  apiApp.delete('/api/seller/stores/:storeId/products/:productId', requireSeller, async (c) => {
    const jwt = c.get('seller');
    const storeId = c.req.param('storeId');
    const productId = c.req.param('productId');
    if (!(await getOwnedStore(db, storeId, jwt.sellerId))) return c.json({ error: 'Access denied.' }, 403);

    // Variants explicitly delete (FK CASCADE ka backup), then product
    await db.batch([
      { sql: 'DELETE FROM product_variants WHERE product_id = ? AND store_id = ?', params: [productId, storeId] },
      { sql: 'DELETE FROM products WHERE id = ? AND store_id = ?', params: [productId, storeId] },
      assertCleanup(),
    ]);
    return c.json({ ok: true });
  });

  apiApp.patch('/api/seller/stores/:storeId/variants/:variantId/stock', requireSeller, async (c) => {
    const jwt = c.get('seller');
    const storeId = c.req.param('storeId');
    const variantId = c.req.param('variantId');
    if (!(await getOwnedStore(db, storeId, jwt.sellerId))) return c.json({ error: 'Access denied.' }, 403);

    const { stock } = await c.req.json();
    const nextStock = Math.max(0, Math.floor(Number(stock) || 0));
    const prev = (await db.get('SELECT stock FROM product_variants WHERE id = ? AND store_id = ?', [
      variantId,
      storeId,
    ])) as { stock: number } | undefined;
    await db.run('UPDATE product_variants SET stock = ? WHERE id = ? AND store_id = ?', [nextStock, variantId, storeId]);

    if (prev) {
      await invLog(db, storeId, variantId, nextStock - prev.stock, 'seller_adjust');
      const storeRowAdj = (await db.get('SELECT * FROM stores WHERE id = ?', [storeId])) as Record<string, any>;
      if (storeRowAdj) await checkLowStock(db, safeCtx(c), storeRowAdj, [variantId]);
    }
    return c.json({ ok: true, stock: nextStock });
  });

  apiApp.post('/api/seller/stores/:storeId/coupons', requireSeller, async (c) => {
    const jwt = c.get('seller');
    const storeId = c.req.param('storeId');
    if (!(await getOwnedStore(db, storeId, jwt.sellerId))) return c.json({ error: 'Access denied.' }, 403);

    const b = await c.req.json();
    const code = String(b.code || '')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '');
    if (code.length < 3) return c.json({ error: 'Coupon code must be at least 3 alphanumeric characters.' }, 400);

    try {
      await db.run(
        `INSERT INTO coupons (id, store_id, code, discount_type, discount_value, min_order_inr, max_discount_inr, used_count, usage_limit, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, 1)`,
        [
          randomId('cpn'),
          storeId,
          code,
          b.discount_type === 'flat' ? 'flat' : 'percent',
          Math.max(1, Math.round(Number(b.discount_value) || 10)),
          Math.max(0, Math.round(Number(b.min_order_inr) || 0)),
          Math.max(0, Math.round(Number(b.max_discount_inr) || 0)),
          Math.max(1, Math.round(Number(b.usage_limit) || 100)),
        ]
      );
      return c.json({ ok: true });
    } catch {
      return c.json({ error: `Coupon "${code}" already exists for this store.` }, 409);
    }
  });

  apiApp.delete('/api/seller/stores/:storeId/coupons/:couponId', requireSeller, async (c) => {
    const jwt = c.get('seller');
    const storeId = c.req.param('storeId');
    const couponId = c.req.param('couponId');
    if (!(await getOwnedStore(db, storeId, jwt.sellerId))) return c.json({ error: 'Access denied.' }, 403);

    await db.run('DELETE FROM coupons WHERE id = ? AND store_id = ?', [couponId, storeId]);
    return c.json({ ok: true });
  });

  apiApp.patch('/api/seller/stores/:storeId/orders/:orderId', requireSeller, async (c) => {
    const jwt = c.get('seller');
    const storeId = c.req.param('storeId');
    const orderId = c.req.param('orderId');
    if (!(await getOwnedStore(db, storeId, jwt.sellerId))) return c.json({ error: 'Access denied.' }, 403);

    const order = (await db.get('SELECT * FROM orders WHERE id = ? AND store_id = ?', [orderId, storeId])) as
      | Record<string, any>
      | undefined;
    if (!order) return c.json({ error: 'Order not found.' }, 404);

    const storeRow2 = (await db.get('SELECT * FROM stores WHERE id = ?', [storeId])) as Record<string, any>;

    const b = await c.req.json();
    if (b.fulfillment_status !== undefined && !['placed', 'confirmed', 'packed', 'shipped', 'delivered', 'cancelled'].includes(b.fulfillment_status)) return c.json({ error: 'Invalid fulfillment status.' }, 400);
    if (b.payment_status !== undefined && !['pending', 'cod_pending', 'utr_submitted', 'verified', 'failed', 'refunded'].includes(b.payment_status)) return c.json({ error: 'Invalid payment status.' }, 400);
    const nextFulfillment = b.fulfillment_status ?? order.fulfillment_status;
    const nextPayment = b.payment_status ?? order.payment_status;
    if (order.fulfillment_status === 'cancelled' && nextFulfillment !== 'cancelled') return c.json({ error: 'Cancelled orders cannot be reopened. Create a new order instead.' }, 409);
    const nowIso = new Date().toISOString();

    const stmts: BatchStatement[] = [];

    // If transitioning into cancelled from a non-cancelled state, atomically restore variant stock!
    if (nextFulfillment === 'cancelled' && order.fulfillment_status !== 'cancelled') {
      const items = (await db.all('SELECT variant_id, quantity FROM order_items WHERE order_id = ?', [
        orderId,
      ])) as { variant_id: string; quantity: number }[];
      for (const item of items) {
        stmts.push({
          sql: 'UPDATE product_variants SET stock = stock + ? WHERE id = ?',
          params: [item.quantity, item.variant_id],
        });
        await invLog(db, storeId, item.variant_id, item.quantity, 'cancel_restore', order.order_number);
      }
    }

    stmts.push({
      sql: `UPDATE orders SET
            payment_status = ?,
            fulfillment_status = ?,
            courier_name = ?,
            tracking_number = ?,
            tracking_url = ?,
            updated_at = ?
           WHERE id = ? AND store_id = ? AND fulfillment_status = ? AND payment_status = ?`,
      params: [
        nextPayment,
        nextFulfillment,
        String(b.courier_name ?? order.courier_name).trim(),
        String(b.tracking_number ?? order.tracking_number).trim(),
        String(b.tracking_url ?? order.tracking_url).trim(),
        nowIso,
        orderId,
        storeId,
        order.fulfillment_status,
        order.payment_status,
      ],
    });
    stmts.push(assertChanged());
    stmts.push(assertCleanup());

    await db.batch(stmts);

    // Automation: status-transition notifications to seller (bell + webhook)
    if (storeRow2 && (nextFulfillment !== order.fulfillment_status || nextPayment !== order.payment_status)) {
      const ev =
        nextPayment === 'verified' && order.payment_status !== 'verified'
          ? ['payment_verified', `Payment verified · ${order.order_number}`, `Seller marked ${order.order_number} as paid. Ready to pack & ship.`]
          : nextFulfillment === 'shipped'
          ? ['order_shipped', `Shipped · ${order.order_number}`, `${order.customer_name}'s order ${order.order_number} shipped${String(b.courier_name || '').trim() ? ` via ${b.courier_name}` : ''}. Buyer ko WhatsApp tracking bhejo.`]
          : ['order_updated', `Order updated · ${order.order_number}`, `${order.order_number}: ${order.fulfillment_status} → ${nextFulfillment}`];
      await emitStoreEvent(db, safeCtx(c), storeRow2, ev[0], ev[1], ev[2], order.order_number);
    }

    return c.json({ ok: true });
  });

  // ---------------------------------------------------------------------------
  // AUTOMATION: notification center (seller console bell) + webhook test
  // ---------------------------------------------------------------------------
  apiApp.get('/api/seller/stores/:storeId/notifications', requireSeller, async (c) => {
    const jwt = c.get('seller');
    const storeId = c.req.param('storeId');
    if (!(await getOwnedStore(db, storeId, jwt.sellerId))) return c.json({ error: 'Access denied.' }, 403);

    const items = (await db.all(
      'SELECT * FROM notifications WHERE store_id = ? ORDER BY created_at DESC LIMIT 40',
      [storeId]
    )) as Record<string, any>[];
    const unreadRow = (await db.get(
      'SELECT COUNT(*) AS n FROM notifications WHERE store_id = ? AND read_at IS NULL',
      [storeId]
    )) as { n: number };
    return c.json({ notifications: items, unread: unreadRow?.n || 0 });
  });

  apiApp.post('/api/seller/stores/:storeId/notifications/read', requireSeller, async (c) => {
    const jwt = c.get('seller');
    const storeId = c.req.param('storeId');
    if (!(await getOwnedStore(db, storeId, jwt.sellerId))) return c.json({ error: 'Access denied.' }, 403);
    const b = await c.req.json().catch(() => ({}) as any);
    if (b?.ids && Array.isArray(b.ids) && b.ids.length > 0) {
      const placeholders = b.ids.map(() => '?').join(',');
      await db.run(
        `UPDATE notifications SET read_at = ? WHERE store_id = ? AND id IN (${placeholders}) AND read_at IS NULL`,
        [Date.now(), storeId, ...b.ids.map(String)]
      );
    } else {
      await db.run('UPDATE notifications SET read_at = ? WHERE store_id = ? AND read_at IS NULL', [
        Date.now(),
        storeId,
      ]);
    }
    return c.json({ ok: true });
  });

  apiApp.post('/api/seller/stores/:storeId/notifications/test', requireSeller, async (c) => {
    const jwt = c.get('seller');
    const storeId = c.req.param('storeId');
    const store = await getOwnedStore(db, storeId, jwt.sellerId);
    if (!store) return c.json({ error: 'Access denied.' }, 403);
    await emitStoreEvent(
      db,
      safeCtx(c),
      store,
      'test_event',
      'Test notification 🎉',
      'Ye ek test event hai — agar tumhara webhook URL configured hai, isko receive hona chahiye tha.',
      ''
    );
    return c.json({ ok: true, webhookConfigured: Boolean(String(store.notification_webhook_url || '').trim()) });
  });

  // SHIPROCKET PUSH — real logistics integration (optional seller creds)
  apiApp.post('/api/seller/stores/:storeId/orders/:orderId/shiprocket-push', requireSeller, async (c) => {
    const jwt = c.get('seller');
    const storeId = c.req.param('storeId');
    const orderId = c.req.param('orderId');
    const store = await getOwnedStore(db, storeId, jwt.sellerId);
    if (!store) return c.json({ error: 'Access denied.' }, 403);
    if (!store.shiprocket_email || !store.shiprocket_key) {
      return c.json({ error: 'Shiprocket not configured. Settings me API email/key daalo pehle.' }, 400);
    }

    const order = (await db.get('SELECT * FROM orders WHERE id = ? AND store_id = ?', [orderId, storeId])) as
      | Record<string, any>
      | undefined;
    if (!order) return c.json({ error: 'Order not found.' }, 404);

    const items = (await db.all('SELECT * FROM order_items WHERE order_id = ?', [orderId])) as Record<string, any>[];
    try {
      const authRes = await fetch('https://api.shiprocket.in/v1/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: store.shiprocket_email, password: store.shiprocket_key }),
        signal: AbortSignal.timeout(10000),
      });
      const authData = (await authRes.json()) as { token?: string; message?: string };
      if (!authRes.ok || !authData.token) {
        return c.json({ error: 'Shipping provider authentication failed. Check your settings.' }, 502);
      }

      const createRes = await fetch('https://api.shiprocket.in/v1/orders/create/adhoc', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authData.token}` },
        body: JSON.stringify({
          order_id: order.order_number,
          order_date: String(order.created_at || new Date().toISOString()).slice(0, 10),
          billing_customer_name: order.customer_name,
          billing_address: order.shipping_address,
          billing_city: order.shipping_city,
          billing_state: order.shipping_state,
          billing_pincode: order.shipping_pincode,
          billing_phone: order.customer_phone,
          billing_email: `order+${order.order_number.toLowerCase()}@haatstack.in`,
          shipping_is_billing: true,
          order_items: items.map((it) => ({
            name: `${it.product_title} (${it.variant_label})`,
            sku: it.sku || it.variant_id,
            units: it.quantity,
            selling_price: it.unit_price_inr,
          })),
          payment_method: order.payment_method === 'cod' ? 'COD' : 'Prepaid',
          sub_total: Math.round(Number(order.total_inr) || 0),
          length: 20,
          breadth: 15,
          height: 8,
          weight: 0.5,
        }),
        signal: AbortSignal.timeout(15000),
      });
      const crData = (await createRes.json()) as {
        order_id?: number;
        shipment_id?: number;
        awb_code?: string;
        message?: string;
      };
      if (!createRes.ok) {
        return c.json({ error: 'Shipping provider could not create the shipment.' }, 502);
      }

      await db.run(
        `INSERT INTO webhook_log (id, store_id, event, url, status, detail, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          `whl_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`,
          storeId,
          'shiprocket_push',
          'api.shiprocket.in/v1/orders/create/adhoc',
          'sent',
          `SR order ${crData.order_id || ''}${crData.awb_code ? ` AWB ${crData.awb_code}` : ''}`,
          Date.now(),
        ]
      );
      return c.json({ ok: true, shiprocket: crData });
    } catch (err: any) {
      return c.json({ error: publicError(err, 'Shiprocket request failed.') }, 502);
    }
  });

  // ===========================================================================
  // ADMIN CONSOLE — invite codes + verified badge (platform owner only)
  // Auth: ADMIN_TOKEN env secret (Cloudflare dashboard me set hota hai)
  // Browser panel: GET /api/admin/panel[do not put tokens in URLs] XXX — poora UI, no terminal needed
  // ===========================================================================
  const adminGuard = (c: any) => {
    const expected = c.env?.ADMIN_TOKEN;
    if (!expected) {
      return c.json(
        { error: 'ADMIN_TOKEN set nahi hai. Cloudflare dashboard → Workers → haatstack → Settings → Variables → ADMIN_TOKEN (secret) add karo.' },
        503
      );
    }
    const given =
      (c.req.header('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
    if (!given || !secureEqual(given, expected)) return c.json({ error: 'Invalid admin token.' }, 403);
    return null;
  };

  apiApp.use('/api/admin/*', async (c, next) => {
    if (c.req.path === '/api/admin/panel') return next(); // Public login shell only.
    const denied = adminGuard(c);
    if (denied) {
      await db.run('INSERT INTO admin_audit_log (id, actor, method, path, status, outcome, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [randomId('audit'), 'unauthenticated', c.req.method, c.req.path.slice(0, 240), denied.status, 'denied', Date.now()]);
      return denied;
    }
    const auditId = randomId('audit');
    // Persist intent BEFORE action; if logging fails, action does not run.
    await db.run('INSERT INTO admin_audit_log (id, actor, method, path, status, outcome, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [auditId, 'shared-admin-token', c.req.method, c.req.path, 0, 'started', Date.now()]);
    try {
      await next();
    } finally {
      await db.run('UPDATE admin_audit_log SET status = ?, outcome = ? WHERE id = ?',
        [c.res.status, c.res.status < 400 ? 'completed' : 'failed', auditId]);
    }
  });
  apiApp.get('/api/admin/audit-log', async (c) => {
    const denied = adminGuard(c); if (denied) return denied;
    const logs = await db.all('SELECT id, actor, method, path, status, outcome, created_at FROM admin_audit_log ORDER BY created_at DESC LIMIT 200');
    return c.json({ logs });
  });

  const genInviteCode = (): string => {
    const chars = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // confusables (I,L,O,0,1) hata diye
    const bytes = new Uint8Array(8);
    crypto.getRandomValues(bytes);
    const s = Array.from(bytes, (b) => chars[b % chars.length]).join('');
    return `HAAT-${s.slice(0, 4)}-${s.slice(4)}`;
  };

  apiApp.post('/api/admin/invites', async (c) => {
    const g = adminGuard(c);
    if (g) return g;
    const body = await c.req.json().catch(() => ({}) as any);
    const code = genInviteCode();
    const maxUses = Math.max(1, Math.min(100, Number(body?.maxUses) || 1));
    const days = Math.max(0, Math.min(365, Number(body?.expiresInDays) || 0));
    const expiresAt = days > 0 ? Date.now() + days * 86400000 : null;
    const label = String(body?.label || '').slice(0, 80) || null;
    await db.run(
      'INSERT INTO invite_codes (code, label, max_uses, used_count, expires_at, revoked, created_at) VALUES (?, ?, ?, 0, ?, 0, ?)',
      [code, label, maxUses, expiresAt, Date.now()]
    );
    return c.json({ ok: true, code, label, maxUses, expiresAt });
  });

  apiApp.get('/api/admin/invites', async (c) => {
    const g = adminGuard(c);
    if (g) return g;
    const rows = await db.all(
      'SELECT code, label, max_uses, used_count, expires_at, revoked, created_at FROM invite_codes ORDER BY created_at DESC LIMIT 200'
    );
    const now = Date.now();
    return c.json({
      invites: rows.map((r: any) => ({
        ...r,
        status: r.revoked ? 'revoked' : (r.expires_at && r.expires_at < now) ? 'expired' : r.used_count >= r.max_uses ? 'exhausted' : 'active',
      })),
    });
  });

  apiApp.post('/api/admin/invites/revoke', async (c) => {
    const g = adminGuard(c);
    if (g) return g;
    const body = await c.req.json().catch(() => ({}) as any);
    const code = String(body?.code || '').trim().toUpperCase();
    if (!code) return c.json({ error: 'Code required.' }, 400);
    await db.run('UPDATE invite_codes SET revoked = 1 WHERE code = ?', [code]);
    return c.json({ ok: true });
  });

  apiApp.get('/api/admin/stores', async (c) => {
    const g = adminGuard(c);
    if (g) return g;
    const rows = await db.all('SELECT id, name, slug, verified, is_active, created_at FROM stores ORDER BY created_at DESC LIMIT 200');
    return c.json({ stores: rows.map((r: any) => ({ ...r, verified: Boolean(r.verified) })) });
  });

  apiApp.post('/api/admin/stores/:storeId/active', async (c) => {
    const g = adminGuard(c);
    if (g) return g;
    const body = await c.req.json().catch(() => ({}) as any);
    const active = body?.active ? 1 : 0;
    await db.run('UPDATE stores SET is_active = ? WHERE id = ?', [active, c.req.param('storeId')]);
    return c.json({ ok: true, active: Boolean(active) });
  });

  apiApp.post('/api/admin/stores/:storeId/verify', async (c) => {
    const g = adminGuard(c);
    if (g) return g;
    const body = await c.req.json().catch(() => ({}) as any);
    const verified = body?.verified ? 1 : 0;
    await db.run('UPDATE stores SET verified = ? WHERE id = ?', [verified, c.req.param('storeId')]);
    return c.json({ ok: true, verified: Boolean(verified) });
  });

  // Public login shell only; every data endpoint independently authorizes the admin token.
  apiApp.get('/api/admin/panel', async (c) => {
    const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><meta name="robots" content="noindex"/><title>HaatStack Admin Console</title><style>
*{box-sizing:border-box;margin:0;padding:0}body{font-family:ui-sans-serif,system-ui,-apple-system,sans-serif;background:#0c0f0d;color:#e7e5e4;padding:28px 20px;min-height:100vh}
.wrap{max-width:880px;margin:0 auto}h1{font-size:22px;font-weight:800;letter-spacing:-.5px}h1 span{color:#4ade80}
.sub{font-size:12px;color:#a8a29e;margin-top:4px}
.card{background:#151a16;border:1px solid #2a332c;border-radius:16px;padding:20px;margin-top:18px}
.card h2{font-size:14px;font-weight:700;color:#d6d3d1;margin-bottom:12px}
.row{display:flex;gap:10px;flex-wrap:wrap}input{background:#0c0f0d;border:1px solid #3a443b;color:#e7e5e4;border-radius:10px;padding:9px 12px;font-size:13px}
input:focus{outline:none;border-color:#4ade80}label{font-size:11px;color:#a8a29e;display:block;margin-bottom:4px}
button{background:#16a34a;border:none;color:#052e16;font-weight:700;font-size:13px;border-radius:10px;padding:10px 16px;cursor:pointer;transition:.15s}
button:hover{background:#22c55e}button.ghost{background:transparent;border:1px solid #3a443b;color:#e7e5e4}button.ghost:hover{border-color:#f87171;color:#f87171}
button.danger{background:transparent;border:1px solid #7f1d1d;color:#fca5a5}
table{width:100%;border-collapse:collapse;font-size:12px;margin-top:10px}th{text-align:left;color:#78716c;font-weight:600;padding:8px 6px;border-bottom:1px solid #2a332c}
td{padding:8px 6px;border-bottom:1px solid #1f2620}code{font-family:ui-monospace,monospace;color:#4ade80;font-weight:700}
.badge{display:inline-block;padding:2px 8px;border-radius:999px;font-size:10px;font-weight:700}
.b-active{background:#14532d;color:#86efac}.b-dead{background:#3f3f46;color:#d4d4d8}
.b-v{background:#14532d;color:#86efac}.b-uv{background:#3f3f46;color:#d4d4d8}
#msg{margin-top:14px;padding:10px 14px;border-radius:10px;font-size:12px;display:none}
.ok{background:#14532d;color:#bbf7d0}.err{background:#450a0a;color:#fca5a5}
.big{background:#0c0f0d;border:1px dashed #4ade80;border-radius:12px;padding:14px;text-align:center;margin-top:12px;display:none}
.big code{font-size:20px;letter-spacing:1px}
.muted{color:#78716c;font-size:11px;margin-top:10px;line-height:1.6}
</style></head><body><div class="wrap">
<div id="authErr" style="display:none;background:#450a0a;border:1px solid #7f1d1d;color:#fca5a5;padding:12px 16px;border-radius:12px;margin-bottom:16px;font-size:13px;line-height:1.6">
<b>Administrator sign-in required.</b><br/>
Enter your token in the password field below. Never put a token in a URL or share it.
</div>
<h1>🌿 HaatStack <span>Admin Console</span></h1>
<div class="card"><label>Administrator token (this tab only)</label><div class="row">
<input id="adminToken" type="password" autocomplete="off" placeholder="Paste ADMIN_TOKEN here" style="min-width:250px"/>
<button onclick="unlock()">Sign in</button><button class="ghost" onclick="logout()">Sign out</button></div></div>
<p class="sub">Invite-only platform control — is page ko apne paas rakho, kisi ko URL mat do.</p>

<div class="card"><h2>① Naya Invite Code Mint Karo</h2>
<div class="row">
<div><label>Kis ke liye (note)</label><input id="ilabel" placeholder="nagaon-baker-1"/></div>
<div><label>Max uses</label><input id="iuses" type="number" value="1" min="1" max="100" style="width:90px"/></div>
<div><label>Expiry days (0 = kabhi expire na ho)</label><input id="idays" type="number" value="30" min="0" max="365" style="width:90px"/></div>
<div style="align-self:flex-end"><button onclick="mint()">⚡ Mint Code</button></div>
</div>
<div class="big" id="bigCode"><div style="font-size:11px;color:#a8a29e;margin-bottom:6px">NAYA CODE — COPY KARO (sirf ab dikhega tabhi tak jab tak refresh na ho)</div><code id="codeTxt"></code><br/><button class="ghost" id="copyBtn" style="margin-top:10px" data-act="copy">📋 Copy</button></div>
</div>

<div class="card"><h2>② Saare Invite Codes</h2><button class="ghost" onclick="loadInvites()">↻ Refresh</button><div id="invTbl"></div></div>

<div class="card"><h2>③ Stores — Verified Badge Control</h2><button class="ghost" onclick="loadStores()">↻ Refresh</button><div id="stTbl"></div>
<p class="muted">✓ Verified badge seller ke storefront pe public dikhta hai — sirf tum jo trust karo wahi verify karo.</p></div>

<div id="msg"></div>
<p class="muted">HaatStack Admin · invite-only registration · ADMIN_TOKEN protected</p>
</div>
<script>
let T = '';
try {
  T = sessionStorage.getItem('hs_admin_token') || localStorage.getItem('hs_admin_token') || '';
  localStorage.removeItem('hs_admin_token');
  if (T) sessionStorage.setItem('hs_admin_token', T);
  if (location.search) history.replaceState(null, '', location.pathname);
} catch (e) {}
function unlock() {
  T = document.getElementById('adminToken').value.trim();
  if (!T) return;
  sessionStorage.setItem('hs_admin_token', T);
  document.getElementById('adminToken').value = '';
  document.getElementById('authErr').style.display = 'none';
  loadInvites(); loadStores();
}
function logout() {
  T = ''; sessionStorage.removeItem('hs_admin_token');
  document.getElementById('invTbl').textContent = '';
  document.getElementById('stTbl').textContent = '';
  document.getElementById('bigCode').style.display = 'none';
  authFail();
}
function authFail() { const b = document.getElementById('authErr'); if (b) b.style.display = 'block'; }
const esc = (x) => String(x == null ? '' : x).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function msg(t, ok) { const m = document.getElementById('msg'); m.textContent = t; m.className = ok ? 'ok' : 'err'; m.style.display = 'block'; setTimeout(() => (m.style.display = 'none'), 4000); }
async function api(path, body) {
  const r = await fetch(path, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + T }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { if (r.status === 403) authFail(); throw new Error(j.error || ('HTTP ' + r.status)); }
  return j;
}
function wire() {
  document.querySelectorAll('[data-act]').forEach((b) => {
    b.onclick = async () => {
      const act = b.getAttribute('data-act'), id = b.getAttribute('data-id'), code = b.getAttribute('data-code'), val = b.getAttribute('data-val') === 'true';
      try {
        if (act === 'revoke') { await api('/api/admin/invites/revoke', { code }); msg('Revoked: ' + code, true); loadInvites(); }
        else if (act === 'verify') { await api('/api/admin/stores/' + id + '/verify', { verified: val }); msg(val ? 'Store verified' : 'Verification removed', true); loadStores(); }
        else if (act === 'active') { await api('/api/admin/stores/' + id + '/active', { active: val }); msg(val ? 'Store public (LIVE)' : 'Store HIDDEN — homepage/sitemap se gayab', true); loadStores(); }
        else if (act === 'copy') { navigator.clipboard.writeText(code || lastCode || '').then(() => msg('Copied!', true)); }
      } catch (e) { msg('Action failed: ' + e.message, false); }
    };
  });
}
let lastCode = '';
async function mint() {
  try {
    const j = await api('/api/admin/invites', { label: document.getElementById('ilabel').value, maxUses: Number(document.getElementById('iuses').value) || 1, expiresInDays: Number(document.getElementById('idays').value) || 0 });
    lastCode = j.code; document.getElementById('codeTxt').textContent = j.code; document.getElementById('bigCode').style.display = 'block';
    document.getElementById('copyBtn').setAttribute('data-code', j.code);
    msg('Code mint ho gaya! Neeche copy karo', true); loadInvites();
  } catch (e) { msg('Mint failed: ' + e.message, false); }
}
window.mint = mint;
async function loadInvites() {
  try {
    const j = await api('/api/admin/invites');
    const rows = j.invites.map((i) => '<tr><td><code>' + esc(i.code) + '</code></td><td>' + esc(i.label || '-') + '</td><td>' + i.used_count + '/' + i.max_uses + '</td><td>' + (i.expires_at ? new Date(i.expires_at).toLocaleDateString() : 'never') + '</td><td><span class="badge ' + (i.status === 'active' ? 'b-active">ACTIVE' : 'b-dead">' + esc(String(i.status).toUpperCase())) + '</span></td><td>' + (i.status === 'active' ? '<button class="danger" data-act="revoke" data-code="' + esc(i.code) + '">Revoke</button>' : '') + '</td></tr>').join('');
    document.getElementById('invTbl').innerHTML = '<table><tr><th>Code</th><th>Note</th><th>Uses</th><th>Expiry</th><th>Status</th><th></th></tr>' + rows + '</table>';
    wire();
  } catch (e) { msg('Invites load failed: ' + e.message, false); }
}
async function loadStores() {
  try {
    const j = await api('/api/admin/stores');
    const rows = j.stores.map((st) => '<tr><td><b>' + esc(st.name) + '</b></td><td><a style="color:#4ade80" href="/s/' + esc(st.slug) + '" target="_blank" rel="noreferrer">/s/' + esc(st.slug) + '</a></td><td><span class="badge ' + (st.verified ? 'b-v">VERIFIED' : 'b-uv">-') + '</span></td><td><span class="badge ' + (st.is_active ? 'b-active">LIVE' : 'b-dead">HIDDEN') + '</span></td><td><button data-act="verify" data-id="' + esc(st.id) + '" data-val="' + (st.verified ? 'false' : 'true') + '">' + (st.verified ? 'Unverify' : 'Verify') + '</button> <button class="danger" data-act="active" data-id="' + esc(st.id) + '" data-val="' + (st.is_active ? 'false' : 'true') + '">' + (st.is_active ? 'Hide' : 'Un-hide') + '</button></td></tr>').join('');
    document.getElementById('stTbl').innerHTML = '<table><tr><th>Store</th><th>Link</th><th>Verified</th><th>Visibility</th><th>Actions</th></tr>' + rows + '</table>';
    wire();
  } catch (e) { msg('Stores load failed: ' + e.message, false); }
}
document.getElementById('copyBtn').setAttribute('data-act', 'copy');
wire();
if (T) { loadInvites(); loadStores(); } else { authFail(); }
</script></body></html>`;
    return new Response(html, {
      headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' },
    });
  });

  return apiApp;
}
