import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
// Single source of truth: derive the SPA route list from the screens registry
// so we never have to remember to add new routes here.
// eslint-disable-next-line import/extensions
import { allScreens } from './src/lib/legacyScreens.js';

const cleanRoutes = new Set([
  '/',
  '/permission',
  ...allScreens.map((s) => s.path),
]);

// URL prefixes that Vite/dev-tooling owns — never rewrite these or HMR breaks.
const RESERVED_PREFIXES = [
  '/@',           // /@vite, /@react-refresh, /@id, /@fs
  '/src/',
  '/node_modules/',
  '/assets/',
  '/fonts/',
  '/__',          // /__open-in-editor, etc.
  '/favicon',
];

function looksLikeStaticAsset(url) {
  // Anything with a dotted file extension (e.g. .js, .css, .png, .html, .map)
  // — pass through untouched.
  const last = url.split('/').pop() || '';
  return last.includes('.');
}

function cleanRouteFallback() {
  const rewrite = (req, _res, next) => {
    const url = req.url ? req.url.split('?')[0] : '/';

    // ── Player runtime route: /player or /player/<screen_code> ──
    // Routed to the standalone player-app bundle, NOT the admin SPA.
    if (url === '/player' || url.startsWith('/player/')) {
      req.url = '/player.html';
      return next();
    }

    // ── Public forms runtime ──
    //   /submission?id=<FORM_ID>&key=<RECIPIENT_KEY>  → live, submittable form
    //   /preview?id=<FORM_ID>                          → read-only disabled preview
    //   /read?id=<FORM_ID>&secret=<SECRET>             → filled, uneditable + print
    // Routed to the standalone forms-app bundle, NOT the admin SPA. This is the
    // public host (forms.crisprlearning.com) end users land on from a sent link.
    if (url === '/submission' || url.startsWith('/submission/')
        || url === '/preview' || url.startsWith('/preview/')
        || url === '/read' || url.startsWith('/read/')) {
      req.url = '/forms.html';
      return next();
    }

    // Known SPA route: rewrite straight to the app entry.
    if (cleanRoutes.has(url)) {
      req.url = '/app.html';
      return next();
    }

    // Anything reserved by Vite/dev-tooling or a static asset: leave alone.
    if (RESERVED_PREFIXES.some((p) => url.startsWith(p)) || looksLikeStaticAsset(url)) {
      return next();
    }

    // Unknown path that looks like an app route (no extension, not reserved):
    // hand it to the SPA so React Router's catch-all can send it to /landing
    // instead of falling through to the legacy index.html.
    req.url = '/app.html';
    next();
  };

  return {
    name: 'clean-route-fallback',
    configureServer(server) {
      server.middlewares.use(rewrite);
    },
    configurePreviewServer(server) {
      server.middlewares.use(rewrite);
    },
  };
}

// Security headers the host cannot set (GitHub Pages serves static files
// only), delivered as <meta> tags. Injected at build time only: the dev server
// needs inline scripts (React Fast Refresh preamble) and a websocket for HMR.
// `frame-ancestors` cannot be set via <meta>; add it at the CDN/proxy if the
// app ever needs clickjacking protection.
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' data: https://fonts.gstatic.com",
  "img-src 'self' data: blob: https:",
  "media-src 'self' blob: https:",
  // video.bunnycdn.com: Bunny Admin uploads go from the browser straight to the video host.
  "connect-src 'self' https://crisprtech.app http://127.0.0.1:3004 https://*.b-cdn.net https://video.bunnycdn.com blob: data:",
  "worker-src 'self' blob:",
  // iframe.mediadelivery.net: the video host's player (components/VideoPreview).
  "frame-src 'self' blob: https://iframe.mediadelivery.net",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

function securityMetaTags() {
  return {
    name: 'security-meta-tags',
    apply: 'build',
    transformIndexHtml(html, ctx) {
      const tags = [
        { tag: 'meta', attrs: { name: 'referrer', content: 'strict-origin-when-cross-origin' }, injectTo: 'head-prepend' },
      ];
      // The admin SPA only: the player and forms apps load from other origins.
      if (ctx.filename.endsWith('app.html')) {
        tags.unshift({ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP }, injectTo: 'head-prepend' });
      }
      return { html, tags };
    },
  };
}

export default defineConfig({
  plugins: [react(), cleanRouteFallback(), securityMetaTags()],
  server: {
    port: 5173,
    open: '/candidate-profile',
  },
  build: {
    outDir: 'dist-react',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        main:   'app.html',
        player: 'player.html',
        forms:  'forms.html',
      },
    },
  },
});
