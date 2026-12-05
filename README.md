# HaatStack

A multi-tenant storefront website for independent sellers, built with React, TypeScript, Hono, Cloudflare Workers and D1.

Live website: https://haatstack.pages.dev/

## Current source update

This source snapshot includes the deployed homepage product-card sphere, seven staggered sample cards, original dark/mint/cream theme, and the earlier security-release baseline. The sphere supports pause/play, reduced motion, and offscreen/tab-hidden suspension. Sample images and order cards are labelled; they are not real seller records.

## Payments

The production direct-UPI flow lets buyers pay the seller, submit a UTR, and wait for the seller to verify receipt in their bank or UPI transaction history. A UTR alone is not proof of payment. HaatStack does not hold funds in that flow.

Optional Razorpay integration code exists. Its presence is not a claim that provider sandbox, outage recovery, reconciliation or settlement testing is complete. Gateway automation requires separate validation before reliance.

## Architecture

- Frontend: React, Vite, TypeScript, Tailwind CSS, Motion.
- API: Hono and TypeScript on Cloudflare Workers.
- Production database: Cloudflare D1.
- `server/pages-worker.ts`: Pages routing, security headers and metadata behavior.
- `server/worker.ts`: API Worker entry.
- `migrations/`: schema source, not a live database export.
- `tests/`: isolated regression fixtures; never deploy test servers.

The deployed service uses separate Cloudflare Pages and API Worker deployments. Repository updates do not themselves constitute a production deployment; the current workflow is manual dashboard upload.

## Secrets and deployment safety

No production credentials or runtime database files are included. Set credentials privately in the Cloudflare dashboard. `wrangler.toml` is a sanitized template with a placeholder database ID; it is not an export of the live account configuration. No R2 binding is enabled in the template. Do not enable billing or change live bindings merely to match this source.

Build tooling is declared in `package.json`. The production Pages build uses `VITE_API_BASE=https://haatstack.nabanbora973.workers.dev`. A Pages upload also needs the compiled `server/pages-worker.ts` entry as `_worker.js`, plus public assets. This repository source ZIP is not a Pages deployment ZIP.

The Wrangler version in the dependency lock requires a supported modern Node.js version (22.12 or newer); use a maintained LTS compatible with the lockfile.

## Verification for this release

- TypeScript check and production build passed.
- 91 security regression tests passed.
- Actual production frontend bundle browser-tested against an isolated local API fixture: homepage sphere/gallery, sign-in with mocked CAPTCHA, dashboard, direct-UPI checkout totals, UTR submission, read-only demo, and mobile layouts.
- Targeted public live checks confirmed the deployed homepage assets, sphere, seven cards, sample dialog and mobile layout, with no JavaScript page errors.
- These checks are not a guarantee of no defects or a real payment-provider certification.

## Known follow-ups

Independent database export backup, durable rate limiting, narrower legacy order-link access, further webhook hardening and real payment-provider reconciliation testing remain separate work. Existing D1 Time Travel is not the same as an independent backup.

## License

The existing repository LICENSE continues to apply.
