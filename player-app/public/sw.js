/* Signage player service worker.
 *
 * - App shell: the page tells the worker which files it loaded ("shell"
 *   message); they are cached so a TV that reboots without internet still
 *   starts. Navigations are network-first with the cached shell as fallback.
 * - Media: the page lists the media of the current playlist ("media" message).
 *   Missing files are downloaded, files no longer listed are evicted, and
 *   requests for them are answered cache-first. Range requests (video) are
 *   answered by slicing the cached response. This needs the media host to
 *   send CORS headers; without them the copy is opaque and only used offline.
 * - API calls are never touched: the page keeps the last payload itself.
 *
 * Scope is decided at registration: the whole site in the standalone build,
 * "/player" in the monorepo (so it never controls the admin console).
 */

const SHELL_CACHE = 'kiosk-shell-v1';
const MEDIA_CACHE = 'kiosk-media-v1';
const SHELL_KEY = '__kiosk_shell__';

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names
      .filter((n) => n.startsWith('kiosk-') && n !== SHELL_CACHE && n !== MEDIA_CACHE)
      .map((n) => caches.delete(n)));
    await self.clients.claim();
  })());
});

const shellKey = () => new Request(new URL(SHELL_KEY, self.registration.scope).href);

async function cacheShell(shellUrl, urls) {
  const cache = await caches.open(SHELL_CACHE);
  const keep = new Set([shellKey().url]);
  try {
    const res = await fetch(new URL(shellUrl, self.location.origin).href, { cache: 'reload' });
    if (res.ok) await cache.put(shellKey(), res);
  } catch (e) { /* offline: keep the shell we have */ }
  await Promise.all((urls || []).map(async (url) => {
    keep.add(url);
    try {
      if (await cache.match(url)) return;
      const res = await fetch(url, { cache: 'reload' });
      if (res.ok) await cache.put(url, res);
    } catch (e) { /* ignore */ }
  }));
  // Drop files from older builds.
  for (const req of await cache.keys()) {
    if (!keep.has(req.url)) await cache.delete(req);
  }
}

async function fetchMedia(url) {
  // CORS first: only a readable response can be sliced for Range requests.
  try {
    const res = await fetch(url, { mode: 'cors', credentials: 'omit' });
    if (res.ok && res.status === 200) return res;
  } catch (e) { /* host without CORS headers */ }
  const res = await fetch(url, { mode: 'no-cors', credentials: 'omit' });
  if (res.type === 'opaque' || res.ok) return res;
  throw new Error('media fetch failed');
}

let mediaJob = Promise.resolve();
function syncMedia(urls) {
  // One sync at a time, so two polls never download the same video twice.
  mediaJob = mediaJob.then(async () => {
    const wanted = new Set(urls || []);
    const cache = await caches.open(MEDIA_CACHE);
    for (const req of await cache.keys()) {
      if (!wanted.has(req.url)) await cache.delete(req);
    }
    for (const url of wanted) {
      try {
        if (await cache.match(url)) continue;
        await cache.put(url, await fetchMedia(url));
      } catch (e) { /* stays uncached; retried on the next sync */ }
    }
  }).catch(() => {});
  return mediaJob;
}

self.addEventListener('message', (event) => {
  const msg = event.data || {};
  if (msg.type === 'shell') event.waitUntil(cacheShell(msg.shellUrl, msg.urls));
  if (msg.type === 'media') event.waitUntil(syncMedia(msg.urls));
});

async function rangeResponse(request, cached) {
  const header = request.headers.get('range') || '';
  const m = /bytes=(\d*)-(\d*)/.exec(header);
  if (!m) return cached;
  const blob = await cached.blob();
  const size = blob.size;
  let start = m[1] === '' ? NaN : Number(m[1]);
  let end = m[2] === '' ? NaN : Number(m[2]);
  if (Number.isNaN(start)) { start = Math.max(0, size - end); end = size - 1; }   // "bytes=-500"
  if (Number.isNaN(end) || end >= size) end = size - 1;
  if (start >= size || start > end) {
    return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
  }
  const headers = new Headers();
  headers.set('Content-Type', cached.headers.get('Content-Type') || blob.type || 'application/octet-stream');
  headers.set('Content-Range', `bytes ${start}-${end}/${size}`);
  headers.set('Content-Length', String(end - start + 1));
  headers.set('Accept-Ranges', 'bytes');
  return new Response(blob.slice(start, end + 1), { status: 206, statusText: 'Partial Content', headers });
}

async function mediaFirst(request) {
  const cache = await caches.open(MEDIA_CACHE);
  const cached = await cache.match(request.url);
  if (!cached) return null;
  if (cached.type === 'opaque') {
    // An opaque copy (media host without CORS headers) cannot be checked or
    // sliced - it may even be an error page. Use the network while there is
    // one and keep the copy for when there is not.
    try { return await fetch(request); } catch (e) { return cached; }
  }
  return request.headers.has('range') ? rangeResponse(request, cached) : cached;
}

async function navigation(request) {
  try {
    return await fetch(request);
  } catch (e) {
    const cache = await caches.open(SHELL_CACHE);
    const shell = await cache.match(shellKey());
    if (shell) return shell;
    throw e;
  }
}

async function shellAsset(request) {
  const cache = await caches.open(SHELL_CACHE);
  const cached = await cache.match(request.url);
  // Fingerprinted build files never change: answer from the cache.
  if (cached && /\/assets\/.+-[\w-]{8,}\.\w+$/.test(new URL(request.url).pathname)) return cached;
  try {
    const res = await fetch(request);
    if (cached && res.ok) cache.put(request.url, res.clone()).catch(() => {});
    return res;
  } catch (e) {
    if (cached) return cached;
    throw e;
  }
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  if (request.mode === 'navigate') {
    if (url.origin === self.location.origin) event.respondWith(navigation(request));
    return;
  }
  if (url.pathname.includes('/api/')) return;       // API: never cached here

  event.respondWith((async () => {
    const media = await mediaFirst(request);
    if (media) return media;
    if (url.origin === self.location.origin) return shellAsset(request);
    return fetch(request);
  })());
});
