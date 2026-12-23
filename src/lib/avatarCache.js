// Keeps the signed-in user's own profile photo ready for the first paint of
// the shell (sidebar, Home, My Profile), so it does not flash their initials
// on every page load.
//
// Everyone's photos are kept by src/lib/photoCache.js; reading that store
// takes a moment, so this one small photo is also kept as a data URL in
// localStorage, which can be read at once. It lasts as long as the copy it was
// made from (30 days), and is replaced when the photo's address changes.
//
// A photo too large to keep here (the console uploads a 256 px JPEG of a few
// KB) or storage that is blocked just means it comes from the shared store.

import { useEffect, useState } from 'react';
import { PHOTO_MAX_AGE_MS, forgetPhoto, photoCopy, storePhoto, useCachedPhoto } from './photoCache.js';

const STORAGE_KEY = 'crisprPilotAvatar.v1';
const MAX_BYTES = 120 * 1024; // of the image itself; larger photos are not kept

let memory = read();         // { url, dataUrl, savedAt } | null
const listeners = new Set();

// A copy without a time was made before copies expired: it counts as old.
function isFresh(savedAt) {
  return Date.now() - (Number(savedAt) || 0) < PHOTO_MAX_AGE_MS;
}

function read() {
  try {
    const stored = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || 'null');
    return stored && typeof stored.url === 'string' && typeof stored.dataUrl === 'string' && stored.dataUrl.startsWith('data:image/')
      && isFresh(stored.savedAt)
      ? stored
      : null;
  } catch {
    return null;
  }
}

function keep(url, dataUrl, savedAt) {
  memory = { url, dataUrl, savedAt };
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
  await storePhoto(url, blob);
  const dataUrl = await toDataUrl(blob);
  if (dataUrl) keep(url, dataUrl, Date.now());
}

// Forget the stored photo (it was removed, or someone else signed in).
export function forgetAvatar() {
  if (memory) forgetPhoto(memory.url);
  memory = null;
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
  listeners.forEach((listener) => listener());
}

/**
 * What to put in <img src> for the signed-in user's photo at `url`: the copy
 * kept here when there is one, else what the shared store has for it (nothing
 * while it is being read, when the caller shows initials). Null when there is
 * no photo.
 */
export function useCachedAvatar(url) {
  const [, rerender] = useState(0);
  const own = cachedAvatar(url);
  const shared = useCachedPhoto(own ? null : url);

  useEffect(() => {
    const listener = () => rerender((n) => n + 1);
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, []);

  useEffect(() => {
    if (!url || cachedAvatar(url)) return undefined;
    let cancelled = false;
    photoCopy(url).then(async (copy) => {
      const dataUrl = await toDataUrl(copy?.blob);
      if (dataUrl && !cancelled) keep(url, dataUrl, copy.savedAt);
    });
    return () => { cancelled = true; };
  }, [url]);

  return own || shared;
}
