import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * Dev-only safety net for sandboxed preview iframes:
 * Vite normally injects CSS via JS modules. If the module graph is blocked
 * (opaque/null iframe origin + strict module CORS), the app renders unstyled.
 * This injects a plain <link> to the Tailwind-processed CSS (?direct serves
 * raw CSS in dev) so styles always apply, even before React mounts.
 */
const devCssFallback: Plugin = {
  name: 'dev-css-fallback-link',
  transformIndexHtml(html, ctx) {
    if (!ctx.server) return html;
    return html.replace(
      '</head>',
      '    <link rel="stylesheet" href="/src/index.css?direct" />\n  </head>'
    );
  },
};

export default defineConfig({
  plugins: [react(), devCssFallback],
  server: {
    host: '0.0.0.0',
    port: 5173,
    allowedHosts: true,
    cors: true, // allow module/CORS requests from the preview iframe origin
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8787',
        changeOrigin: true,
      },
    },
  },
});
