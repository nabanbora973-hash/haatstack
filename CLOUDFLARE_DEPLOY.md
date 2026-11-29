# HaatStack → Cloudflare Live Deployment (₹0/month)

Poora stack ek hi Cloudflare deploy me chalta hai: **Workers (API) + D1 (SQLite database) + Assets (Vite SPA)** — sab edge pe, no sleep, no server.

## Code ab already D1-ready hai ✅

- `server/db-adapter.ts` — async adapter layer: `NodeAdapter` (better-sqlite3, local dev) + `D1Adapter` (Workers prod). Same API code dono pe chalta hai.
- `server/worker.ts` — Cloudflare Workers entry (`/api/*` → Hono, baaki → static assets + SPA fallback).
- `server/app.ts` — `createApiApp(db)` factory; saare atomic operations `db.batch()` (D1 transaction) + guard-assert rollback ke saath.
- `server/seed.ts` — reference stores seed (D1 pe first request pe auto-run, idempotent).
- `migrations/0001_init.sql` — D1-compatible schema.

## LIVE DEPLOY STEPS (5 minute)

### 1. Cloudflare login
```bash
npx wrangler login
```
Browser khulega — Cloudflare account authorize karo.

### 2. D1 database banao
```bash
npx wrangler d1 create haatstack-db
```
Output me `database_id` milega (uuid). **`wrangler.toml` me `database_id = "REPLACE_ME_AFTER_d1_create"` ko is uuid se replace karo.**

### 3. Schema push karo (remote D1 me)
```bash
npx wrangler d1 execute haatstack-db --remote --file=./migrations/0001_init.sql
```

### 4. JWT secret set karo
```bash
npx wrangler secret put JWT_SECRET
```
Koi strong random string daalo (e.g. `openssl rand -hex 32`).

### 5. Build + Deploy!
```bash
npm run deploy        # = npm run build && wrangler deploy
```
Done! `https://haatstack.<your-subdomain>.workers.dev` live hai — API + storefront + seller PWA sab ek URL pe.

### 6. Reference stores seed (first request pe auto)
Deployment ke baad pehli `/api/*` request pe 2 reference stores auto-seed ho jate hain (idempotent — data already ho to skip).

## Custom Domain (optional)
Cloudflare Dashboard → Workers & Pages → `haatstack` → Custom Domains → add karo (domain Cloudflare pe hosted hona chahiye).

## Local Development

| Command | Kya chalta hai |
|---|---|
| `npm run dev` | Node dev: Vite (5173) + better-sqlite3 API (8787) |
| `npm run dev:worker` | **Real Workers runtime locally** (wrangler dev, port 8788) — D1 + assets simulation |
| `npm run deploy` | Production build + Cloudflare deploy |

## Free Tier Limits (D1)
- 5M row reads/day, 100K row writes/day, 5GB storage, 10 databases
- **Kabhi pause/sleep nahi hota** — fixed ₹0
- Bade hone pe Workers Paid $5/month (25B reads, 50M writes included)
