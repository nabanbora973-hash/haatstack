# HaatStack 🧵

**Direct-to-buyer commerce engine for independent sellers.** Multi-tenant storefronts, zero platform commission, payments that go straight to the seller's own UPI account.

Live: [haatstack.pages.dev](https://haatstack.pages.dev) · API: [haatstack.nabanbora973.workers.dev](https://haatstack.nabanbora973.workers.dev)

> Built in Assam, India — for weavers, tea growers, bakeries and Instagram shops. Shopify-level features at ₹0/month infrastructure cost.

---

## ✨ Features

| | |
|---|---|
| 🏪 **Multi-tenant storefronts** | Every seller gets `/s/<slug>` — catalog, variants, pricing, stock |
| 💸 **Direct UPI payments** | Dynamic NPCI QR with exact order value → money lands in the *seller's* account. Platform holds ₹0 |
| 🔐 **Seller-confirmed UTR verification** | Buyer submits the 12-digit UTR reference; seller matches it in their UPI app and confirms. No wallet, no escrow |
| 🧮 **Atomic inventory locks** | SQLite `IMMEDIATE` transactions place a 10-minute reservation during checkout — prevents double-selling the last unit |
| 🚚 **Logistics layer** | Seller-configurable pincode zones (local vs national rates), free-shipping thresholds, courier tracking links, dispatch-date estimates |
| 📦 **Shiprocket-ready** | Order → courier assignment → tracking URL, all on the order record |
| 🧾 **Invoicing** | Auto-generated print-ready invoices — Tax Invoice (GST-registered sellers) / Retail Bill of Supply (non-GST) |
| 🔔 **Notifications** | In-app bell + optional webhook automation (Make.com / n8n / WhatsApp Cloud API proxy) |
| 🛡️ **Invite-only marketplace** | Registration needs an admin-minted invite code; admin grants Verified badges and can hide/show any store |
| ⚙️ **Admin console** | Invite mint/revoke, store verification, visibility control — one token, clean UI |
| 🔎 **SEO built-in** | robots.txt, dynamic sitemap.xml (new stores auto-appear), JSON-LD injection, OG tags |
| 📱 **PWA** | Installable on Android/iOS from the browser — "Add to Home Screen" |

## 🏗️ Stack

- **Frontend:** React 18 + Vite + Tailwind CSS, framer-motion, react-router
- **Backend:** Hono on Cloudflare Workers (single worker = API + assets)
- **Database:** Cloudflare D1 (SQLite) — schema auto-ensured at runtime
- **Storage:** Cloudflare R2 (product images)
- **Deploy:** Cloudflare Pages (frontend zip) + Workers (API) — ₹0/month on free tiers (usage limits apply)

## 🚀 Quickstart

```bash
npm install
npm run dev            # vite dev server
# or full-stack locally:
npx wrangler dev       # worker + D1 + assets (see wrangler.toml steps)
```

Build for production:

```bash
VITE_API_BASE=https://<your-worker>.workers.dev npx vite build --outDir dist-pages
npx esbuild server/pages-worker.ts --bundle --format=esm --platform=neutral --outfile=dist-pages/_worker.js
cp public/_redirects dist-pages/
# zip dist-pages → Cloudflare Pages "Create deployment"
```

API worker:

```bash
npx esbuild server/worker.ts --bundle --platform=browser --format=esm --loader:.sql=text --outfile=worker.js
# paste into Cloudflare dashboard → Workers → haatstack → Edit code
```

### First-time Cloudflare setup (wrangler.toml steps)
1. `npx wrangler d1 create haatstack-db` → paste `database_id` into `wrangler.toml`
2. Apply schema: `npx wrangler d1 execute haatstack-db --remote --file=./migrations/0001_init.sql`
   *(runtime also auto-creates all tables on first request — seed data optional via `data/haatstack.sqlite`)*
3. Set secrets in the dashboard (never in the repo): `JWT_SECRET`, `ADMIN_TOKEN`
4. Optional R2 bucket `haatstack-images` for image uploads

## 🔑 Environment

| Var | Where | Purpose |
|---|---|---|
| `JWT_SECRET` | Cloudflare secret | Seller session tokens |
| `ADMIN_TOKEN` | Cloudflare secret | Admin console + admin API (Bearer) |
| `R2_PUBLIC_BASE` | wrangler vars | R2 image CDN base |
| `VITE_API_BASE` | build-time | API origin for the frontend |

## 🧭 Key endpoints

```
POST /api/auth/register        # requires inviteCode
POST /api/auth/login
GET  /api/stores               # active stores
GET  /api/stores/:slug         # storefront (verified badge, stock locks)
POST /api/checkout/place-order # atomic stock reservation → order
GET  /api/orders/:orderNumber  # public tracking (buyer PII masked)
POST /api/orders/:orderNumber/submit-utr

POST /api/admin/invites        # mint HAAT-XXXX-XXXX (Bearer ADMIN_TOKEN)
GET  /api/admin/stores         # all stores
POST /api/admin/stores/:id/verify
POST /api/admin/stores/:id/active
GET  /api/admin/panel          # HTML console
```

## 📁 Structure

```
server/         Hono API (app.ts) + workers entry + pages worker (cache/SEO/robots/sitemap)
src/            React app (pages, components, lib/api)
public/         static assets, _redirects, OG images
migrations/     D1 schema
data/           optional seed SQLite
```

## 📄 License

MIT — see [LICENSE](LICENSE)
