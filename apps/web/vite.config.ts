import { createReadStream, readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { APP_NAME } from '../../packages/shared/src/index.ts';
import { appVersionDefine } from './version.config.ts';

const sharedSrc = fileURLToPath(new URL('../../packages/shared/src/index.ts', import.meta.url));

const tokens = JSON.parse(
  readFileSync(fileURLToPath(new URL('../../design-system/tokens.json', import.meta.url)), 'utf8'),
) as { color: { tokens: Array<{ name: string; value: { light: string } }> } };

const securityHeaders = JSON.parse(
  readFileSync(
    fileURLToPath(new URL('../../deploy/security-headers.json', import.meta.url)),
    'utf8',
  ),
) as Record<string, string>;

const cacheControl = JSON.parse(
  readFileSync(fileURLToPath(new URL('../../deploy/cache-control.json', import.meta.url)), 'utf8'),
) as { hashedAssets: string; appShell: string; api: string };

/**
 * `vite preview` answers with the Cache-Control of deploy/Caddyfile: hashed files under `/assets/` immutable, `/v1`
 * no-store, everything else (index.html, sw.js, the manifest, icons) revalidated. The PWA end-to-end tests thus run
 * the service worker against the production cache rules.
 */
function productionCacheHeaders(): Plugin {
  return {
    name: 'm100-production-cache-headers',
    configurePreviewServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = req.url ?? '/';
        res.setHeader(
          'Cache-Control',
          path.startsWith('/v1/')
            ? cacheControl.api
            : path.startsWith('/assets/')
              ? cacheControl.hashedAssets
              : cacheControl.appShell,
        );
        next();
      });
    },
  };
}

/** The standard fonts of pdf.js, for SHAS PDFs that do not embed theirs (ADR-028, doc 03 §4.12). */
const pdfjsFonts = join(
  dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json')),
  'standard_fonts',
);
const PDFJS_FONTS_URL = '/pdfjs/standard_fonts/';

/**
 * Serves pdf.js's standard fonts at `/pdfjs/standard_fonts/` in development and writes them into the build, where the
 * service worker precaches them, so the SHAS viewer draws such PDFs offline too.
 */
function pdfjsAssets(): Plugin {
  const files = readdirSync(pdfjsFonts);
  return {
    name: 'm100-pdfjs-assets',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const name = (req.url ?? '').split('?')[0]!;
        if (!name.startsWith(PDFJS_FONTS_URL)) return next();
        const file = name.slice(PDFJS_FONTS_URL.length);
        if (!files.includes(file)) return next();
        res.setHeader('Content-Type', 'application/octet-stream');
        createReadStream(join(pdfjsFonts, file)).pipe(res);
      });
    },
    generateBundle() {
      for (const file of files) {
        this.emitFile({
          type: 'asset',
          fileName: `${PDFJS_FONTS_URL.slice(1)}${file}`,
          source: readFileSync(join(pdfjsFonts, file)),
        });
      }
    },
  };
}

/** A light-theme colour token, for the manifest, which cannot read CSS variables. */
function lightColor(name: string): string {
  const token = tokens.color.tokens.find((t) => t.name === name);
  if (!token) throw new Error(`design-system/tokens.json has no colour token "${name}"`);
  return token.value.light;
}

// The API under `/v1` on the same origin, as Caddy serves it in production (doc 03 §7.1). `pnpm e2e` points this at
// the API it starts on its own test database.
const apiProxy = {
  '/v1': { target: process.env.M100_API_URL ?? 'http://127.0.0.1:3000', changeOrigin: false },
};

export default defineConfig({
  define: appVersionDefine,
  // The pdf.js worker of the SHAS viewer runs as a module worker (ADR-028).
  worker: { format: 'es' },
  resolve: {
    alias: { '@m100/shared': sharedSrc },
  },
  server: {
    host: 'localhost',
    port: 5173,
    strictPort: true,
    proxy: apiProxy,
  },
  preview: {
    proxy: apiProxy,
    // The headers Caddy sends in production (deploy/Caddyfile), so the PWA end-to-end tests run under the same CSP.
    headers: securityHeaders,
  },
  plugins: [
    react(),
    productionCacheHeaders(),
    pdfjsAssets(),
    VitePWA({
      // The new service worker waits; the app activates it only when no inspection is active (doc 03 §4.8).
      registerType: 'prompt',
      injectRegister: false,
      includeAssets: ['icons/*.png'],
      manifest: {
        id: '/',
        name: APP_NAME,
        short_name: 'PSI Inspection',
        lang: 'id',
        // Splash and status bar of the installed app match the white header strip (`bg`).
        background_color: lightColor('bg'),
        theme_color: lightColor('bg'),
        display: 'standalone',
        orientation: 'landscape',
        start_url: '/',
        scope: '/',
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          {
            src: '/icons/icon-maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        // App shell, self-hosted fonts, the Trefoil SVG and the shoe photo are precached for offline use (doc 03 §4.1);
        // so are pdf.js, its worker and its standard fonts (`.pfb`, `.ttf`) for the SHAS viewer (ADR-028).
        globPatterns: ['**/*.{js,css,html,png,svg,avif,woff2,pfb,ttf}'],
        navigateFallback: '/index.html',
        // API calls are never cached by the service worker (doc 03 §4.1). The admin app at /admin/ has no service
        // worker (doc 05 §20); without this a reload there would show the tablet app (ADR-021).
        navigateFallbackDenylist: [/^\/v1\//, /^\/admin(\/|$)/],
      },
    }),
  ],
});
