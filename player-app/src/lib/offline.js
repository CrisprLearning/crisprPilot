// Service-worker registration and the page → worker messages.
//
// Standalone build: the worker is /sw.js and controls the whole site.
// Monorepo: the player shares an origin with the admin console, so the worker
// (/player-sw.js) is registered with scope "/player" and never controls an
// admin route.

import { QUERY, STANDALONE } from '../config.js';
import { warn } from './log.js';

const SW_URL = STANDALONE ? '/sw.js' : '/player-sw.js';
const SW_SCOPE = STANDALONE ? '/' : '/player';
const SHELL_URL = STANDALONE ? '/' : '/player';

function enabled() {
  if (!('serviceWorker' in navigator)) return false;
  if (QUERY.sw === '0') return false;
  if (QUERY.sw === '1') return true;
  return Boolean(import.meta.env?.PROD);    // off in dev unless asked for
}

function inScope() {
  return STANDALONE || window.location.pathname === '/player' || window.location.pathname.startsWith('/player/');
}

async function post(message) {
  if (!enabled() || !inScope()) return;
  try {
    const reg = await navigator.serviceWorker.ready;
    reg.active?.postMessage(message);
  } catch { /* no worker */ }
}

// Everything this page loaded from its own origin: the app shell.
function shellUrls() {
  const urls = new Set();
  const own = window.location.origin;
  for (const e of performance.getEntriesByType('resource')) {
    if (e.name.startsWith(own) && ['script', 'link', 'css', 'img', 'other'].includes(e.initiatorType)) urls.add(e.name);
  }
  document.querySelectorAll('script[src], link[rel="stylesheet"][href], link[rel="icon"][href], link[rel="modulepreload"][href]')
    .forEach((el) => {
      const u = el.src || el.href;
      if (u && u.startsWith(own)) urls.add(u);
    });
  return [...urls];
}

export function registerServiceWorker() {
  if (!enabled() || !inScope()) return;
  const start = async () => {
    try {
      await navigator.serviceWorker.register(SW_URL, { scope: SW_SCOPE });
      await post({ type: 'shell', shellUrl: SHELL_URL, urls: shellUrls() });
    } catch (e) {
      warn('service worker not registered:', e?.message);
    }
  };
  if (document.readyState === 'complete') start();
  else window.addEventListener('load', start, { once: true });
}

// Tell the worker which media files the current playlist needs. It downloads
// the missing ones and evicts everything that is no longer listed.
export function syncMedia(urls) {
  post({ type: 'media', urls });
}
