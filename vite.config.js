import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { PurgeCSS } from 'purgecss';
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
  "connect-src 'self' https://stage.crisprtech.app https://crisprtech.app http://127.0.0.1:3004 https://*.b-cdn.net https://video.bunnycdn.com blob: data:",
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

// The admin console still links the old Bootstrap 3 theme (style-blessed1-3,
// ~780 kB raw) for the handful of its classes the React pages use. At build
// time, drop every rule whose selectors name a class, id or tag that never
// appears in the console's source. Icon fonts (fa-*, ti-*) are not touched:
// icon names can come from data. The dev server keeps the full files.
const LEGACY_THEME_CSS = /\/assets\/css\/style-blessed\d\.css$/;

// Tags can arrive in HTML the console does not write itself (email previews,
// ID card templates, LaTeX), so element rules always stay.
const HTML_TAGS = 'html body div span p a b i u s em strong small sub sup code pre kbd samp blockquote q cite abbr address hr br img figure figcaption picture video audio canvas svg iframe h1 h2 h3 h4 h5 h6 ul ol li dl dt dd table caption thead tbody tfoot tr th td col colgroup form fieldset legend label input textarea select option optgroup button output progress meter details summary dialog main header footer nav section article aside mark time del ins'.split(' ');

const LEGACY_PURGE_OPTIONS = {
  content: ['app.html', 'src/**/*.{js,jsx}'],
  safelist: {
    standard: [
      ...HTML_TAGS,
      // State classes toggled at runtime.
      'active', 'open', 'in', 'show', 'fade', 'disabled', 'collapse', 'collapsing', 'hidden', 'sr-only',
    ],
    // Built from variables (`badge-${type}`), or common in authored HTML.
    greedy: [/^badge-/, /^bg-/, /^text-/, /^table/, /^img-/, /^pull-/],
  },
};

// A PurgeCSS instance configured with LEGACY_PURGE_OPTIONS (purging nothing
// sets them up without reading any file).
async function configuredPurger() {
  const purger = new PurgeCSS();
  await purger.purge({ ...LEGACY_PURGE_OPTIONS, content: [], css: [] });
  return purger;
}

function purgeLegacyThemeCss() {
  // Reading the source for class names is the slow part: do it once a build
  // and reuse it for each of the three files.
  let usedNames = null;
  return {
    name: 'purge-legacy-theme-css',
    apply: 'build',
    enforce: 'pre',
    buildStart() {
      usedNames = null;
    },
    async transform(code, id) {
      if (!LEGACY_THEME_CSS.test(id.split('?')[0])) return null;
      usedNames ??= configuredPurger().then((p) => (
        p.extractSelectorsFromFiles(LEGACY_PURGE_OPTIONS.content, p.options.extractors)
      ));
      const purger = await configuredPurger();
      const [result] = await purger.getPurgedCSS([{ raw: code }], await usedNames);
      return { code: result.css, map: null };
    },
  };
}

// `.env` sets NODE_ENV=development for the Node proxy, and Vite honours a
// NODE_ENV it finds in .env files: every `vite build` silently became a
// development build (React's dev runtime, local source paths embedded, the
// dev-only token page shipped). An empty VITE_USER_NODE_ENV makes Vite ignore
// that entry, so a build is a production build however it is started, and the
// plugin below refuses to write anything else.
function productionBuildsOnly() {
  return {
    name: 'production-builds-only',
    apply: 'build',
    configResolved(config) {
      if (!config.isProduction) {
        throw new Error('Refusing to build: NODE_ENV is not "production". Unset NODE_ENV (or remove it from .env) and run the build again.');
      }
    },
  };
}

export default defineConfig(({ command }) => {
  if (command === 'build') process.env.VITE_USER_NODE_ENV = '';
  return {
  plugins: [react(), purgeLegacyThemeCss(), cleanRouteFallback(), securityMetaTags(), productionBuildsOnly()],
  // player-app/ and forms-app/ have their own node_modules (a different React
  // version). Without this the dev server can pair their react-dom with the
  // root react: two Reacts on one page, "Invalid hook call", blank screen.
  resolve: {
    dedupe: ['react', 'react-dom'],
  },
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
      output: {
        // Libraries change far less often than app code. In their own files
        // they keep their hashed names across deploys, so a returning browser
        // re-downloads only the app code that changed. React is separate from
        // the router/HTTP pair because the player and forms apps use React
        // alone.
        manualChunks(id) {
          if (!id.includes('/node_modules/')) return undefined;
          if (/\/node_modules\/(react|react-dom|scheduler)\//.test(id)) return 'react';
          if (/\/node_modules\/(react-router|react-router-dom|axios|cookie|set-cookie-parser)\//.test(id)) return 'vendor';
          if (id.includes('/node_modules/lucide-react/')) return 'icons';
          return undefined;
        },
      },
    },
  },
};
});
