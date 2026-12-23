// Keeps profile photos (students, parents, mentors, instructors, staff) in
// this browser for up to 30 days, so a photo is downloaded from the CDN once
// per browser instead of whenever a list or profile showing it is opened.
//
// A photo's address is its version: every upload is stored under a new
// address (crispr-api Support/Storage/BunnyStorage), so a kept copy is never
// out of date; a replaced photo simply has another address.
//
// Copies live in Cache Storage, stamped with the time they were downloaded.
// They describe this browser, not a session, so they survive a sign-out (the
// console signs out after an hour idle; the browser's own HTTP cache keeps the
// same files just the same). A photo is only ever looked up by an address the
// API gave the signed-in user.
//
// Only the CDN's own addresses go through here. Other hosts do not allow
// their images to be read by the page, so those are shown straight from their
// address, as is any photo that could not be downloaded or kept.
//
// The legacy pages use the same store through assets/js/photo-cache.js: keep
// the cache name, the stamp and the limits the same in both.

import { useEffect, useState } from 'react';

export const PHOTO_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
export const MAX_PHOTOS = 2000;             // the oldest go first beyond this
const MAX_BYTES = 5 * 1024 * 1024;          // the API's own limit for a photo
const CACHE_NAME = 'crisprPilotPhotos.v1';
const SAVED_AT = 'x-photo-saved-at';
const PRUNE_DELAY_MS = 10 * 1000;
// Matches the CDN entry of the CSP's connect-src (vite.config.js).
const CDN_ADDRESS = /^https:\/\/[a-z0-9-]+\.b-cdn\.net\//i;

const shownUrls = new Map(); // address → object URL, for this page load
const unavailable = new Set(); // addresses that could not be downloaded, for this page load
const inFlight = new Map();  // address → Promise<{ blob, savedAt } | null>
let pruneScheduled = false;

export function isCdnPhoto(url) {
  return typeof url === 'string' && CDN_ADDRESS.test(url);
}

// Null when the browser has no Cache Storage (blocked, or not https).
async function openStore() {
  try {
    return globalThis.caches ? await globalThis.caches.open(CACHE_NAME) : null;
  } catch {
    return null;
  }
}

function savedAtOf(response) {
  return Number(response.headers.get(SAVED_AT)) || 0;
}

function isFresh(savedAt) {
  const age = Date.now() - savedAt;
  return age >= 0 && age < PHOTO_MAX_AGE_MS;
}

async function readStored(url) {
  try {
    const store = await openStore();
    const response = await store?.match(url);
    if (!response) return null;
    const savedAt = savedAtOf(response);
    if (!isFresh(savedAt)) {
      await store.delete(url);
      return null;
    }
    return { blob: await response.blob(), savedAt };
  } catch {
    return null;
  }
}

function isKeepable(blob) {
  return Boolean(blob) && blob.size > 0 && blob.size <= MAX_BYTES && /^image\//.test(blob.type || '');
}

// Keep `blob` as the photo at `url`: a download, or a picture just uploaded.
export async function storePhoto(url, blob) {
  if (!isCdnPhoto(url) || !isKeepable(blob)) return null;
  unavailable.delete(url);
  const savedAt = Date.now();
  try {
    const store = await openStore();
    await store?.put(url, new Response(blob, {
      headers: { 'content-type': blob.type, [SAVED_AT]: String(savedAt) },
    }));
  } catch {
    // Storage full or blocked: the picture still serves this page load.
  }
  return { blob, savedAt };
}

async function download(url) {
  try {
    const response = await fetch(url, { mode: 'cors', credentials: 'omit' });
    return response.ok ? await storePhoto(url, await response.blob()) : null;
  } catch {
    return null;
  }
}

// The photo's picture and when it was downloaded, from this browser when it
// is there. Null when it is not a CDN photo or could not be downloaded.
export function photoCopy(url) {
  if (!isCdnPhoto(url)) return Promise.resolve(null);
  schedulePrune();
  if (!inFlight.has(url)) {
    inFlight.set(url, readStored(url)
      .then((copy) => copy || download(url))
      .finally(() => inFlight.delete(url)));
  }
  return inFlight.get(url);
}

// What can be shown for `url` right now: a local address for a photo already
// read in this page load, the address itself when there is no copy to be had
// (not a CDN photo, or its download failed), and null while the photo still has to be read.
export function readyPhotoUrl(url) {
  if (!url) return null;
  if (!isCdnPhoto(url) || unavailable.has(url)) return url;
  return shownUrls.get(url) || null;
}

// The address to load the photo at `url` from: a local one, or `url` itself
// when there is no local copy to be had. Never rejects.
export async function cachedPhotoUrl(url) {
  const ready = readyPhotoUrl(url);
  if (ready || !url) return ready;
  const copy = await photoCopy(url);
  if (!copy) {
    unavailable.add(url); // one attempt per page load
    return url;
  }
  // Several callers can be waiting for the same photo: they share one URL.
  if (!shownUrls.has(url)) shownUrls.set(url, URL.createObjectURL(copy.blob));
  return shownUrls.get(url);
}

// `cachedPhotoUrl` for many photos: Map of address → what to load. A photo
// not ready within `waitMs` keeps its own address.
export async function cachedPhotoUrls(urls, waitMs = 3000) {
  const wanted = [...new Set(urls.filter(Boolean))];
  let timer;
  const timeUp = new Promise((resolve) => { timer = setTimeout(resolve, waitMs); });
  await Promise.race([Promise.all(wanted.map(cachedPhotoUrl)), timeUp]);
  clearTimeout(timer);
  return new Map(wanted.map((url) => [url, readyPhotoUrl(url) || url]));
}

// Drop the copy of a photo that was removed.
export async function forgetPhoto(url) {
  if (!url) return;
  shownUrls.delete(url);
  try {
    await (await openStore())?.delete(url);
  } catch {
    // ignore
  }
}

// Delete copies past 30 days, and the oldest beyond MAX_PHOTOS.
export async function prunePhotos() {
  try {
    const store = await openStore();
    if (!store) return;
    const kept = [];
    for (const request of await store.keys()) {
      const response = await store.match(request);
      const savedAt = response ? savedAtOf(response) : 0;
      if (isFresh(savedAt)) kept.push({ request, savedAt });
      else await store.delete(request);
    }
    kept.sort((a, b) => b.savedAt - a.savedAt);
    for (const { request } of kept.slice(MAX_PHOTOS)) await store.delete(request);
  } catch {
    // ignore
  }
}

// Once per page load, after the page has had time to settle.
function schedulePrune() {
  if (pruneScheduled || typeof window === 'undefined') return;
  pruneScheduled = true;
  window.setTimeout(prunePhotos, PRUNE_DELAY_MS);
}

/**
 * What to put in <img src> for the profile photo at `url`: null while the
 * photo is being read (show initials for that moment), then its local copy,
 * or the address itself when there is none. Null when there is no photo.
 */
export function useCachedPhoto(url) {
  const [loaded, setLoaded] = useState({ url: null, src: null });
  const ready = readyPhotoUrl(url) || (url && loaded.url === url ? loaded.src : null);

  useEffect(() => {
    if (!url || ready) return undefined;
    let cancelled = false;
    cachedPhotoUrl(url).then((src) => {
      if (!cancelled) setLoaded({ url, src });
    });
    return () => { cancelled = true; };
  }, [url, ready]);

  return ready;
}
