/**
 * HaatStack — Cloudflare Workers Entry
 * ------------------------------------
 * /api/*        → Hono API (D1 adapter, same code as Node dev server)
 * /sitemap.xml  → auto-generated (saare live stores)
 * /robots.txt   → crawler rules
 * /s/:slug      → Vite SPA + DYNAMIC OG META TAGS (WhatsApp/Instagram share preview!)
 * /*            → Static Vite build (dist/) via Workers Assets with SPA fallback
 *
 * ZERO SETUP: schema + reference-store seed pehli API request pe AUTO run hote hai.
 * Deploy: npm run build && npx wrangler deploy
 */

import migrationSql from '../migrations/0001_init.sql';
import { createD1Adapter, type MinimalD1Database } from './db-adapter.ts';
import { ensureReferenceSeed } from './seed.ts';
import { createApiApp, ensureSchemaColumns } from './app.ts';

interface Env {
  DB: MinimalD1Database;
  ASSETS: { fetch(request: Request): Promise<Response> };
  JWT_SECRET?: string;
  ADMIN_TOKEN?: string;
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET?: string;
  R2?: {
    put(
      key: string,
      value: ArrayBuffer | ReadableStream | string | Blob,
      options?: { httpMetadata?: { contentType?: string } }
    ): Promise<unknown>;
  };
  R2_PUBLIC_BASE?: string;
}

/** Migration SQL ko statements me todo (comments hatao). */
function sqlToStatements(raw: string): string[] {
  return raw
    .split(';')
    .map((s) =>
      s
        .split('\n')
        .filter((line) => !line.trim().startsWith('--'))
        .join('\n')
        .trim()
    )
    .filter((s) => s.length > 0);
}

function escHtml(s: unknown): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

let initPromise: Promise<void> | null = null;

async function initD1(db: MinimalD1Database): Promise<void> {
  const adapter = createD1Adapter(db);
  // 1. Schema (idempotent — IF NOT EXISTS) — D1 batch = atomic
  await adapter.batch(sqlToStatements(migrationSql).map((sql) => ({ sql })));
  // 2. Naye columns guard (existing prod tables pe ALTER safe)
  await ensureSchemaColumns(adapter);
  // 3. Reference stores seed (idempotent — count guard)
  await ensureReferenceSeed(adapter);
}

async function ensureInit(db: MinimalD1Database): Promise<void> {
  if (!initPromise) {
    initPromise = initD1(db).catch((err) => {
      console.error('[HaatStack] D1 initialization failed.');
      initPromise = null;
      throw err;
    });
  }
  await initPromise;
}

/** Share-preview tags inject karo (SPA index.html ke head me). */
function injectOg(html: string, tags: { title: string; description: string; image: string; url: string }): string {
  const og = `
    <meta property="og:title" content="${escHtml(tags.title)}" />
    <meta property="og:description" content="${escHtml(tags.description)}" />
    <meta property="og:image" content="${escHtml(tags.image)}" />
    <meta property="og:url" content="${escHtml(tags.url)}" />
    <meta property="og:type" content="website" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${escHtml(tags.title)}" />
    <meta name="twitter:description" content="${escHtml(tags.description)}" />
    <meta name="twitter:image" content="${escHtml(tags.image)}" />
  </head>`;
  // Last </head> replace (SPA html me ek hi hota hai)
  const idx = html.lastIndexOf('</head>');
  if (idx === -1) return html;
  return html.slice(0, idx) + og + html.slice(idx + '</head>'.length);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname.startsWith('/api/')) {
      if (url.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(url.hostname)) {
        url.protocol = 'https:'; return Response.redirect(url.toString(), 308);
      }
      try { await ensureInit(env.DB); } catch {
        return new Response(JSON.stringify({ error: 'Service temporarily unavailable.' }), { status: 503,
          headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
            'Strict-Transport-Security': 'max-age=31536000; includeSubDomains', 'X-Frame-Options': 'DENY' } });
      }
      const api = createApiApp(createD1Adapter(env.DB));
      return api.fetch(request, {
        JWT_SECRET: env.JWT_SECRET,
        TURNSTILE_SITE_KEY: env.TURNSTILE_SITE_KEY,
        TURNSTILE_SECRET: env.TURNSTILE_SECRET,
        R2: env.R2,
        R2_PUBLIC_BASE: env.R2_PUBLIC_BASE,
        ADMIN_TOKEN: env.ADMIN_TOKEN,
      });
    }

    // SEO: robots.txt
    if (url.pathname === '/robots.txt') {
      return new Response(`User-agent: *\nAllow: /\nSitemap: ${url.origin}/sitemap.xml\n`, {
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      });
    }

    // SEO: dynamic sitemap with saare live store links
    if (url.pathname === '/sitemap.xml') {
      await ensureInit(env.DB);
      const db = createD1Adapter(env.DB);
      const stores = await db.all<{ slug: string; created_at: string }>(
        `SELECT slug, created_at FROM stores WHERE is_active = 1 ORDER BY created_at DESC`
      );
      const now = new Date().toISOString().slice(0, 10);
      const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>${url.origin}/</loc><lastmod>${now}</lastmod><priority>1.0</priority></url>
  ${stores
    .map(
      (s) =>
        `<url><loc>${url.origin}/s/${escHtml(s.slug)}</loc><lastmod>${String(s.created_at || now).slice(0, 10)}</lastmod><priority>0.9</priority></url>`
    )
    .join('\n  ')}
</urlset>`;
      return new Response(xml, { headers: { 'Content-Type': 'application/xml; charset=utf-8' } });
    }

    // Static assets + SPA fallback (sirf jab assets binding configured ho —
    // wrangler deploy users ke liye. Dashboard API-only worker pe graceful fallback.)
    if (!env.ASSETS?.fetch) {
      return new Response(
        `<!doctype html><html><head><title>HaatStack API</title></head><body style="font-family:system-ui;background:#FAF8F5;color:#141413;display:grid;place-items:center;min-height:100vh;margin:0">
         <div style="text-align:center"><h1 style="font-size:28px">HaatStack Engine</h1>
         <p style="color:#57534e">API is live at <code>/api/*</code> — frontend is served from its own domain.</p>
         <p><a href="/api/health" style="color:#1D5B43;font-weight:600">Check /api/health</a></p></div></body></html>`,
        { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
      );
    }

    const assetRes = await env.ASSETS.fetch(request);
    const isHtml = (assetRes.headers.get('content-type') || '').includes('text/html');
    if (!isHtml) return assetRes;

    // SPA HTML pe DYNAMIC share-preview (OG) tags inject karo
    try {
      await ensureInit(env.DB);
      const db = createD1Adapter(env.DB);
      let tags: { title: string; description: string; image: string; url: string } | null = null;

      const storeMatch = url.pathname.match(/^\/s\/([a-z0-9-]+)/i);
      if (storeMatch) {
        const slug = storeMatch[1];
        const store = (await db.get(
          'SELECT name, tagline, description FROM stores WHERE slug = ? AND is_active = 1',
          [slug]
        )) as { name: string; tagline: string; description: string } | null;

        if (store) {
          const img = (await db.get(
            `SELECT image_url FROM products WHERE store_id = (SELECT id FROM stores WHERE slug = ?)
             AND image_url != '' AND image_url NOT LIKE 'data:%' ORDER BY is_active DESC LIMIT 1`,
            [slug]
          )) as { image_url: string } | null;

          tags = {
            title: `${store.name} — Buy Direct, Zero Platform Fee`,
            description: store.tagline || store.description || 'Order directly from this seller with instant UPI checkout & verified dispatch.',
            image: img?.image_url?.startsWith('http') ? img.image_url : `${url.origin}${img?.image_url || '/og-default.jpg'}`,
            url: url.toString(),
          };
        }
      } else if (url.pathname.startsWith('/order/')) {
        const orderNumber = decodeURIComponent(url.pathname.split('/')[2] || '').toUpperCase();
        tags = {
          title: `Track Order ${orderNumber} — HaatStack`,
          description: 'Live order status, GST invoice and dispatch updates. UPI-verified direct commerce.',
          image: `${url.origin}/og-default.jpg`,
          url: url.toString(),
        };
      }

      if (tags) {
        const html = await assetRes.text();
        const headers = new Headers(assetRes.headers);
        headers.delete('content-length');
        return new Response(injectOg(html, tags), {
          status: assetRes.status,
          headers,
        });
      }
    } catch (err) {
      console.error('[HaatStack] OG injection failed.');
    }

    return assetRes;
  },
};
