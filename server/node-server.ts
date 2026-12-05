import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import fs from 'node:fs';
import path from 'node:path';
import { Hono } from 'hono';
import { createNodeAdapter } from './db-adapter.ts';
import { ensureReferenceSeed } from './seed.ts';
import { createApiApp, ensureSchemaColumns } from './app.ts';
import { getDb } from './db.ts';

const PORT = Number(process.env.PORT || 8787);

async function bootstrap() {
  const dbAdapter = createNodeAdapter(getDb());
  await ensureSchemaColumns(dbAdapter);
  await ensureReferenceSeed(dbAdapter);

  const server = new Hono();
  server.use('*', async (c, next) => {
    c.env = { JWT_SECRET: process.env.JWT_SECRET, ADMIN_TOKEN: process.env.ADMIN_TOKEN,
      TURNSTILE_SITE_KEY: process.env.TURNSTILE_SITE_KEY, TURNSTILE_SECRET: process.env.TURNSTILE_SECRET };
    await next();
  });
  server.route('/', createApiApp(dbAdapter));

  // In production mode, serve the built Vite SPA as well
  const distDir = path.resolve(process.cwd(), 'dist');
  if (fs.existsSync(distDir)) {
    server.use('/*', serveStatic({ root: './dist' }));
    server.get('*', (c) => {
      const indexHtml = fs.readFileSync(path.join(distDir, 'index.html'), 'utf-8');
      return c.html(indexHtml);
    });
  }

  serve(
    {
      fetch: server.fetch,
      hostname: process.env.HOST || '0.0.0.0',
      port: PORT,
    },
    (info) => {
      console.log(`[HaatStack API] Listening on http://${process.env.HOST || '0.0.0.0'}:${info.port}`);
    }
  );
}

bootstrap().catch((err) => {
  console.error('Failed to start HaatStack API:', err);
  process.exit(1);
});
