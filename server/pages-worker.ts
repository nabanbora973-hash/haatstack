/**
 * HaatStack — Cloudflare Pages Advanced Mode entry (compiled to dist/_worker.js)
 * ------------------------------------------------------------------------------
 * Frontend static hosting + DYNAMIC OG meta tags for WhatsApp/Instagram/Google
 * share previews. Store data API worker se fetch hota hai — Pages project me
 * KOI BINDING CONFIGURE KARNE KI ZAROORAT NAHI (zero extra setup).
 */

const API_BASE = 'https://haatstack.nabanbora973.workers.dev';

function escHtml(s: unknown): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function injectMeta(html: string, block: string): string {
  const idx = html.lastIndexOf('</head>');
  if (idx === -1) return html;
  return html.slice(0, idx) + block + html.slice(idx + '</head>'.length);
}

/** Technical SEO: OG + JSON-LD (Product/Store/Breadcrumb) + canonical + description. */
function injectSeo(html: string, tags: {
  title: string;
  description: string;
  image: string;
  url: string;
  noindex?: boolean;
  jsonLd?: object[];
}): string {
  const parts = [
    `<meta property="og:title" content="${escHtml(tags.title)}" />`,
    `<meta property="og:description" content="${escHtml(tags.description)}" />`,
    `<meta property="og:image" content="${escHtml(tags.image)}" />`,
    `<meta property="og:url" content="${escHtml(tags.url)}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="HaatStack" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${escHtml(tags.title)}" />`,
    `<meta name="twitter:description" content="${escHtml(tags.description)}" />`,
    `<meta name="twitter:image" content="${escHtml(tags.image)}" />`,
    `<meta name="description" content="${escHtml(tags.description)}" />`,
    `<link rel="canonical" href="${escHtml(tags.url)}" />`,
  ];
  if (tags.noindex) parts.push(`<meta name="robots" content="noindex, nofollow" />`);
  for (const obj of tags.jsonLd || []) {
    parts.push(`<script type="application/ld+json">${JSON.stringify(obj).replace(/</g, '\\u003c')}</script>`);
  }
  return injectMeta(html, `\n    ${parts.join('\n    ')}\n  </head>`);
}

/** SSL/TLS + PCI security headers — har HTML response pe. */
function securityHeaders(h: Headers, isHtml: boolean): Headers {
  h.set('X-Content-Type-Options', 'nosniff');
  h.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  h.set('Content-Security-Policy', "object-src 'none'; base-uri 'self'; frame-ancestors 'self'; upgrade-insecure-requests");
  h.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  h.set('Permissions-Policy', 'camera=(), microphone=(), payment=(self)');
  if (isHtml) {
    h.set('X-Frame-Options', 'SAMEORIGIN');
    h.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    // PCI SAQ-A: cards Razorpay ke PCI-DSS iframe me — CSP pehle REPORT-ONLY (zero break risk)
    h.set(
      'Content-Security-Policy-Report-Only',
      "default-src 'self'; script-src 'self' https://checkout.razorpay.com https://challenges.cloudflare.com 'unsafe-inline'; img-src 'self' data: blob: https:; connect-src 'self' https://haatstack.nabanbora973.workers.dev https://api.razorpay.com https://cloudflare.com https://*.r2.dev; frame-src https://api.razorpay.com https://challenges.cloudflare.com https://checkout.razorpay.com; style-src 'self' 'unsafe-inline'; font-src 'self' data:; object-src 'none'; base-uri 'self'"
    );
  }
  return h;
}

interface PageEnv {
  ASSETS: { fetch(request: Request): Promise<Response> };
}

export default {
  async fetch(request: Request, env: PageEnv): Promise<Response> {
    const url = new URL(request.url);
    if (url.protocol === 'http:' && !['localhost', '127.0.0.1'].includes(url.hostname)) {
      url.protocol = 'https:';
      return Response.redirect(url.toString(), 308);
    }

    // ---------- SEO CRAWLER ROUTES ----------
    // robots.txt: Google/Bing ko batao kya crawl karna hai, private pages mat jao
    if (url.pathname === '/robots.txt') {
      return new Response(
        `User-agent: *\nAllow: /\nDisallow: /dashboard\nDisallow: /auth\nDisallow: /order/\nDisallow: /api/\n\nSitemap: ${url.origin}/sitemap.xml\n`,
        { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=86400' } }
      );
    }
    // sitemap.xml: homepage + saare live store pages — Google Search Console me submit hota hai
    if (url.pathname === '/sitemap.xml') {
      try {
        const res = await fetch(`${API_BASE}/api/stores`, { headers: { 'User-Agent': 'HaatStack-Sitemap/1.0' } });
        const data = (await res.json()) as { stores?: { slug: string; updated_at?: string }[] };
        const today = new Date().toISOString().slice(0, 10);
        const rows = (data.stores || [])
          .map(
            (s) =>
              `  <url><loc>${url.origin}/s/${s.slug}</loc><lastmod>${(s.updated_at || today).slice(0, 10)}</lastmod><changefreq>daily</changefreq><priority>0.9</priority></url>`
          )
          .join('\n');
        const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url><loc>${url.origin}/</loc><lastmod>${today}</lastmod><changefreq>daily</changefreq><priority>1.0</priority></url>\n${rows}\n</urlset>`;
        return new Response(xml, {
          headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=3600, s-maxage=3600' },
        });
      } catch {
        return new Response(
          `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url><loc>${url.origin}/</loc></url>\n</urlset>`,
          { headers: { 'content-type': 'application/xml; charset=utf-8' } }
        );
      }
    }

    let assetRes = await env.ASSETS.fetch(request);

    // SPA fallback: direct deep-links (/dashboard, /s/:slug) — asset 404 hone pe
    // root index.html serve karo (sirf HTML-typed GET requests ke liye).
    if (assetRes.status === 404 && request.method === 'GET') {
      assetRes = await env.ASSETS.fetch(new Request(`${url.origin}/`, request as RequestInit));
    }

    const ct = assetRes.headers.get('content-type') || '';
    if (!ct.includes('text/html')) {
      // CDN cache policy: hashed assets immutable, media 1-day, baaki default.
      const p = url.pathname;
      let cache: string | null = null;
      if (p.startsWith('/assets/')) {
        cache = 'public, max-age=31536000, immutable';
      } else if (
        p.startsWith('/images/') ||
        p === '/og-default.jpg' ||
        p.startsWith('/icons/') ||
        p === '/favicon.svg' ||
        p === '/favicon.ico' ||
        p === '/manifest.webmanifest' ||
        p === '/manifest.json'
      ) {
        cache = 'public, max-age=86400, stale-while-revalidate=604800';
      }
      if (cache) {
        const h = new Headers(assetRes.headers);
        h.set('cache-control', cache);
        return new Response(assetRes.body, { status: assetRes.status, headers: h });
      }
      return assetRes;
    }

    let seoTags: {
      title: string;
      description: string;
      image: string;
      url: string;
      noindex?: boolean;
      jsonLd?: object[];
    } | null = null;

    const storeMatch = url.pathname.match(/^\/s\/([a-z0-9-]+)/i);
    if (storeMatch) {
      try {
        const apiRes = await fetch(`${API_BASE}/api/stores/${storeMatch[1]}`);
        if (apiRes.ok) {
          const data = (await apiRes.json()) as {
            store?: { name: string; tagline: string; description: string; city?: string; state?: string };
            products?: { title?: string; description?: string; image_url?: string; min_price?: number; total_stock?: number; variants?: { price_inr?: number; stock?: number }[] }[];
          };
          if (data.store) {
            const st = data.store;
            const img = (data.products || []).find(
              (p) => p.image_url && !p.image_url.startsWith('data:')
            )?.image_url;
            const jsonLd: object[] = [
              {
                '@context': 'https://schema.org',
                '@type': 'Store',
                name: st.name,
                description: st.tagline || st.description || '',
                url: url.toString(),
                image: img ? (img.startsWith('http') ? img : `${url.origin}${img}`) : `${url.origin}/og-default.jpg`,
                address: { '@type': 'PostalAddress', addressLocality: st.city, addressRegion: st.state, addressCountry: 'IN' },
              },
              {
                '@context': 'https://schema.org',
                '@type': 'BreadcrumbList',
                itemListElement: [
                  { '@type': 'ListItem', position: 1, name: 'HaatStack', item: url.origin },
                  { '@type': 'ListItem', position: 2, name: st.name, item: url.toString() },
                ],
              },
              ...(data.products || []).slice(0, 12).map((p) => {
                const price =
                  p.min_price ?? Math.min(...(p.variants || [{ price_inr: 0 }]).map((v) => v.price_inr ?? 0), 0);
                const stock = p.total_stock ?? (p.variants || []).reduce((s, v) => s + (v.stock ?? 0), 0);
                return {
                  '@context': 'https://schema.org',
                  '@type': 'Product',
                  name: String(p.title || 'Product'),
                  description: String(p.description || '').slice(0, 300),
                  image: p.image_url && p.image_url.startsWith('http') ? p.image_url : undefined,
                  offers: {
                    '@type': 'Offer',
                    priceCurrency: 'INR',
                    price: String(price),
                    availability: stock > 0 ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
                    url: url.toString(),
                  },
                };
              }),
            ];
            seoTags = {
              title: `${st.name} — Buy Direct, Zero Platform Fee`,
              description:
                st.tagline ||
                st.description ||
                'Order directly from this seller with instant UPI checkout & verified dispatch.',
              image: img
                ? img.startsWith('http')
                  ? img
                  : `${url.origin}${img}`
                : `${url.origin}/og-default.jpg`,
              url: url.toString(),
              jsonLd,
            };
          }
        }
      } catch (err) {
        console.error('[HaatStack Pages] store preview fetch failed.');
      }
    } else if (url.pathname.startsWith('/order/') || url.pathname.startsWith('/dashboard') || url.pathname.startsWith('/auth')) {
      const orderNumber = url.pathname.startsWith('/order/')
        ? decodeURIComponent(url.pathname.split('/')[2] || '').toUpperCase()
        : '';
      seoTags = {
        title: orderNumber ? `Track Order ${orderNumber} — HaatStack` : 'Seller Console — HaatStack',
        description: orderNumber
          ? 'Live order status, GST invoice and dispatch updates. UPI-verified direct commerce.'
          : 'HaatStack seller console — manage catalog, orders and payments.',
        image: `${url.origin}/og-default.jpg`,
        url: url.toString(),
        noindex: true,
      };
    }

    if (seoTags) {
      const html = await assetRes.text();
      const headers = securityHeaders(new Headers(assetRes.headers), true);
      headers.delete('content-length');
      return new Response(injectSeo(html, seoTags), { status: assetRes.status, headers });
    }

    const htmlHeaders = securityHeaders(new Headers(assetRes.headers), true);
    htmlHeaders.delete('content-length');
    const plainHtml = await assetRes.text();
    return new Response(plainHtml, { status: assetRes.status, headers: htmlHeaders });
  },
};
