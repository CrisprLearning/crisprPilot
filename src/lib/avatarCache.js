// Keeps the signed-in user's profile photo in this browser, so the shell
// (sidebar, Home, My Profile) does not ask the CDN for it on every page load.
//
// The photo's address is its version: every upload is stored under a new
// address (crispr-api docs/USER_PREFERENCES_API.md), so the copy is good for
// as long as the address is the same and is replaced when it changes.
//
// One photo is kept, as a data URL in localStorage, and only when it is small
// (the console uploads a 256 px JPEG of a few KB). Anything that goes wrong
// (storage blocked or full, the CDN refusing a cross-origin read, a photo too
// large to keep) simply means the picture is shown straight from its address,
// where the browser's own cache still applies.

import { useEffect, useState } from 'react';

const STORAGE_KEY = 'crisprPilotAvatar.v1';
const MAX_BYTES = 120 * 1024; // of the image itself; larger photos are not kept

let memory = read();         // { url, dataUrl } | null
const inFlight = new Map();  // url → Promise<string|null>
const listeners = new Set();

function read() {
  try {
    const stored = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || 'null');
    return stored && typeof stored.url === 'string' && typeof stored.dataUrl === 'string' && stored.dataUrl.startsWith('data:image/')
      ? stored
      : null;
  } catch {
    return null;
  }
}

function keep(url, dataUrl) {
  memory = { url, dataUrl };
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(memory));
  } catch {
    // Not stored: the in-memory copy still serves this page load.
  }
  listeners.forEach((listener) => listener());
}

function toDataUrl(blob) {
  return new Promise((resolve) => {
    if (!blob || blob.size === 0 || blob.size > MAX_BYTES || !/^image\/(jpeg|png|webp)$/.test(blob.type || '')) {
      resolve(null);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(blob);
  });
}

// The stored copy of `url`, or null when there is none.
export function cachedAvatar(url) {
  return url && memory?.url === url ? memory.dataUrl : null;
}

// Store the picture just uploaded under its new address, so not even the
// first paint after an upload reaches the CDN.
export async function primeAvatar(url, blob) {
  if (!url) return;
  const dataUrl = await toDataUrl(blob);
  if (dataUrl) keep(url, dataUrl);
}

// Forget the stored photo (it was removed, or someone else signed in).
export function forgetAvatar() {
  memory = null;
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
  listeners.forEach((listener) => listener());
}

// Download `url` once and store it. Resolves with the data URL, or null when
// it could not be kept (the caller then shows the address itself).
function fetchAvatar(url) {
  if (inFlight.has(url)) return inFlight.get(url);
  const request = fetch(url, { mode: 'cors', credentials: 'omit' })
    .then((response) => (response.ok ? response.blob() : null))
    .then(toDataUrl)
    .then((dataUrl) => {
      if (dataUrl) keep(url, dataUrl);
      return dataUrl;
    })
    .catch(() => null)
    .finally(() => inFlight.delete(url));
  inFlight.set(url, request);
  return request;
}

/**
 * What to put in <img src> for the signed-in user's photo at `url`:
 *   - the stored copy when there is one (no request at all);
 *   - otherwise nothing while it is fetched once (the caller shows initials
 *     for that moment), then the stored copy;
 *   - the address itself when the photo could not be kept.
 * Returns null when there is no photo.
 */
export function useCachedAvatar(url) {
  const [, rerender] = useState(0);
  const [direct, setDirect] = useState(null); // the address that has to be shown as is

  useEffect(() => {
    const listener = () => rerender((n) => n + 1);
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, []);

  useEffect(() => {
    if (!url || cachedAvatar(url)) return undefined;
    let cancelled = false;
    fetchAvatar(url).then((dataUrl) => {
      if (!cancelled && !dataUrl) setDirect(url);
    });
    return () => { cancelled = true; };
  }, [url]);

  if (!url) return null;
  return cachedAvatar(url) || (direct === url ? url : null);
}
