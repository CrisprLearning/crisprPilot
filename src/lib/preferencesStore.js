// The signed-in user's own preferences (pinned pages, a collapsed sidebar),
// kept on the server so they follow the user to another browser
// (crispr-api docs/USER_PREFERENCES_API.md).
//
//   const pins = usePreference('pinnedPages');     // in a component
//   setPreference('pinnedPages', [...pins, path]); // anywhere
//   getPreference('sidebarCollapsed')              // synchronously
//
// How it behaves:
//   - The values are held in memory and mirrored to localStorage, so the
//     console paints at once from the copy and keeps working offline.
//   - loadPreferences() runs once per page load, after sign-in. The server's
//     value wins, except for a change made here that has not reached the
//     server yet: that one is sent instead.
//   - setPreference() shows the change immediately and saves it a moment later
//     (changes made in quick succession are sent as one). A save that fails
//     is retried quietly; the change stays marked as unsent in localStorage,
//     so it is sent on the next page load if this one ends first.
//   - What was kept only in this browser before preferences moved to the
//     server (the old `vp_prefs` and `sb_collapsed` entries) is uploaded once,
//     when the server has nothing for that key.
//
// Adding a preference: register it on the server (PreferenceRegistry) and add
// an entry to PREFERENCES below.

import { useSyncExternalStore } from 'react';
import { getPreferences, putPreference } from './preferencesApi';
import { getToken } from './auth';
import { protectedScreens, superAdminScreens } from './legacyScreens';

export const MAX_PINNED_PAGES = 30;

// The same shape the server accepts for a pinned page: a console page path,
// one lower-case hyphenated segment of at most 60 characters.
const ROUTE_PATH = /^\/[a-z0-9]+(?:-[a-z0-9]+)*$/;

// The pages a pin can point at. The server cannot tell a real page from a
// made-up one, so a pin to a page this console does not have (a removed page,
// a test leftover) is dropped here: it is never shown, never counts against
// the limit, and is left out of the next save.
const PINNABLE_PATHS = new Set([...protectedScreens, ...superAdminScreens].map((screen) => screen.path));

export function isPinnablePage(path) {
  return PINNABLE_PATHS.has(path);
}

function cleanPinnedPages(value) {
  if (!Array.isArray(value)) return [];
  const seen = new Set();
  const pages = [];
  value.forEach((path) => {
    if (typeof path !== 'string' || path.length > 60 || !ROUTE_PATH.test(path) || !PINNABLE_PATHS.has(path) || seen.has(path)) return;
    seen.add(path);
    pages.push(path);
  });
  return pages.slice(0, MAX_PINNED_PAGES);
}

// key → { fallback, clean(value), legacy() }.
//   fallback  the value until the user sets one
//   clean     makes any stored or received value safe to use and to send
//   legacy    what this browser kept before preferences moved to the server
//             (undefined when there is nothing)
const PREFERENCES = {
  pinnedPages: {
    fallback: [],
    clean: cleanPinnedPages,
    legacy: () => {
      const old = readJson('vp_prefs');
      return Array.isArray(old?.pinnedPaths) ? old.pinnedPaths : undefined;
    },
  },
  sidebarCollapsed: {
    fallback: false,
    clean: (value) => value === true,
    legacy: () => {
      const old = safeGet('sb_collapsed');
      return old === null ? undefined : old === 'true';
    },
  },
};

const LEGACY_KEYS = ['vp_prefs', 'sb_collapsed'];
const STORAGE_KEY = 'crisprPilotPreferences.v1';
const SAVE_DELAY_MS = 600;
const RETRY_DELAYS_MS = [2000, 5000, 15000, 30000, 60000];

// ── localStorage, never throwing ─────────────────────────────────────────────
function safeGet(key) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function readJson(key) {
  try {
    return JSON.parse(safeGet(key) || 'null');
  } catch {
    return null;
  }
}

// Whose preferences the stored copy is: the admin the token names. A copy
// left by someone else who used this browser is never shown or sent.
function currentOwner() {
  try {
    const payload = JSON.parse(atob(getToken().split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    return String(payload?.key ?? payload?.id ?? '');
  } catch {
    return '';
  }
}

function same(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

// ── State ────────────────────────────────────────────────────────────────────
let owner = '';
let values = {};          // key → value, every registered key present
let unsent = new Set();   // keys changed here and not yet saved on the server
let loaded = false;       // the server has answered during this page load
let loading = null;       // the load under way, shared by every caller
const timers = new Map(); // key → pending save timer
const attempts = new Map(); // key → failed saves in a row
const listeners = new Set();

function defaults() {
  const out = {};
  Object.keys(PREFERENCES).forEach((key) => { out[key] = PREFERENCES[key].fallback; });
  return out;
}

// Start from the stored copy when it is this user's; otherwise from what the
// browser kept before (shown at once, uploaded by loadPreferences()).
function restore() {
  owner = currentOwner();
  values = defaults();
  unsent = new Set();
  loaded = false;

  const stored = readJson(STORAGE_KEY);
  if (stored && owner && stored.owner === owner && stored.values && typeof stored.values === 'object') {
    Object.keys(PREFERENCES).forEach((key) => {
      if (key in stored.values) values[key] = PREFERENCES[key].clean(stored.values[key]);
    });
    (Array.isArray(stored.unsent) ? stored.unsent : []).forEach((key) => { if (PREFERENCES[key]) unsent.add(key); });
    return;
  }
  Object.keys(PREFERENCES).forEach((key) => {
    const old = PREFERENCES[key].legacy();
    if (old !== undefined) values[key] = PREFERENCES[key].clean(old);
  });
}

function persist() {
  if (!owner) return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ owner, values, unsent: [...unsent] }));
  } catch {
    // Storage full or blocked: the in-memory copy still serves this page load.
  }
}

function publish(nextValues) {
  values = nextValues;
  persist();
  listeners.forEach((listener) => listener());
}

restore();

// ── Saving ───────────────────────────────────────────────────────────────────
function scheduleSave(key, delay = SAVE_DELAY_MS) {
  window.clearTimeout(timers.get(key));
  timers.set(key, window.setTimeout(() => save(key), delay));
}

async function save(key) {
  timers.delete(key);
  if (!unsent.has(key) || !getToken() || currentOwner() !== owner) return;
  const sending = values[key];
  try {
    await putPreference(key, sending);
    attempts.delete(key);
    // Changed again while this was in flight: that newer value is still to go.
    if (same(values[key], sending)) {
      unsent.delete(key);
      persist();
    } else if (!timers.has(key)) {
      scheduleSave(key);
    }
  } catch (error) {
    const status = error?.response?.status;
    // The server will never take this value (or the session ended): stop.
    if (status === 401 || status === 404 || status === 422) {
      attempts.delete(key);
      if (status !== 401) {
        unsent.delete(key);
        persist();
      }
      return;
    }
    // Offline, or the server is unwell: try again later, quietly. After the
    // last delay it waits for the next change, the connection coming back, or
    // the next page load (the key stays marked unsent).
    const tried = attempts.get(key) || 0;
    attempts.set(key, tried + 1);
    if (tried < RETRY_DELAYS_MS.length && !timers.has(key)) scheduleSave(key, RETRY_DELAYS_MS[tried]);
  }
}

function flushUnsent() {
  unsent.forEach((key) => {
    attempts.delete(key);
    scheduleSave(key, 0);
  });
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', flushUnsent);
}

// ── Public API ───────────────────────────────────────────────────────────────

// Read the user's preferences from the server. Call once after sign-in;
// later calls during the same page load return the same answer.
export function loadPreferences() {
  if (!getToken()) return Promise.resolve(values);
  // Someone else signed in on this page load's storage: start clean for them.
  if (currentOwner() !== owner) restore();
  if (loaded) return Promise.resolve(values);
  if (loading) return loading;

  const loadingFor = owner;
  loading = getPreferences()
    .then((server) => {
      if (loadingFor !== owner) return values;
      const next = { ...values };
      Object.keys(PREFERENCES).forEach((key) => {
        const { clean, fallback } = PREFERENCES[key];
        if (unsent.has(key)) return; // changed here since: sent below
        if (Object.prototype.hasOwnProperty.call(server, key)) {
          next[key] = clean(server[key]); // the server wins
        } else if (!same(values[key], fallback)) {
          unsent.add(key); // only this browser has it: move it up
        }
      });
      loaded = true;
      publish(same(next, values) ? values : next);
      LEGACY_KEYS.forEach((key) => {
        try { window.localStorage.removeItem(key); } catch { /* ignore */ }
      });
      flushUnsent();
      return values;
    })
    .catch(() => values) // offline: carry on with the stored copy
    .finally(() => { loading = null; });
  return loading;
}

export function getPreference(key) {
  return values[key];
}

// Change one preference: shown at once, saved a moment later.
export function setPreference(key, value) {
  const definition = PREFERENCES[key];
  if (!definition) throw new Error(`Unknown preference: ${key}`);
  if (currentOwner() !== owner) restore();
  const cleaned = definition.clean(typeof value === 'function' ? value(values[key]) : value);
  if (same(cleaned, values[key])) return;
  unsent.add(key);
  attempts.delete(key);
  publish({ ...values, [key]: cleaned });
  scheduleSave(key);
}

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function snapshot() {
  return values;
}

// One preference, for a component: re-renders when it changes.
export function usePreference(key) {
  return useSyncExternalStore(subscribe, snapshot)[key];
}
