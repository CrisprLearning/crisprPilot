// The console's settings (brand name, invoice details, payment modes,
// couriers, catalog charge types), read from GET /admin/settings/public.
//
// This is the only place that calls that endpoint. Everything else uses:
//
//   const settings = useSettings();          // in a component; null until first loaded
//   const settings = await getSettings();    // anywhere else
//   brandName()                              // the brand, synchronously
//
// The answer is fetched once per page load, kept in memory, and written to
// localStorage with its version so the next load paints at once from the
// copy and revalidates in the background (the server answers 304 when the
// version still matches). The Settings page calls refreshSettings() after a
// save, and every useSettings() consumer re-renders.
//
// Shape (see crispr-api docs/SETTINGS_API.md):
//   { version,
//     brand:    { brandName },
//     invoice:  { companyName, addressLines[], gstin, email, phone, invoicePrefix, receiptPrefix, footnote },
//     payments: { hostelFeeModes[{code,label,active}], orderModes[{code,label,active}], defaultGateway },
//     delivery: { couriers[{code,name,active,trackingRequired}] },
//     catalog:  { chargeTypes[{code,label,type,mode,defaultValue,active}] },
//     localisation: { currency, locale, timezone, countryCode } }
//
// `localisation` is read through lib/localisation.js (instituteCurrency(),
// instituteTimeZone(), ...), which this store keeps in step.
//
// Lists carry inactive entries too (to label old records): offer only the
// active ones, e.g. activeOnly(settings.delivery.couriers).

import { useEffect, useSyncExternalStore } from 'react';
import { api } from './api';
import { getToken } from './auth';
import { setLocalisation } from './localisation.js';

const STORAGE_KEY = 'crisprPilotSettings.v1';

// What the product is called until the settings have been read once on this
// browser. Matches the static <title> of app.html.
export const DEFAULT_BRAND_NAME = 'Crispr';

function readStored() {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || 'null');
    return parsed && typeof parsed === 'object' && parsed.version && parsed.brand ? parsed : null;
  } catch {
    return null;
  }
}

let current = readStored(); // the settings as last known (possibly from an earlier session)
setLocalisation(current?.localisation);
let fresh = false;          // confirmed with the server during this page load
let inFlight = null;        // the request under way, shared by every caller
const listeners = new Set();

function publish(next) {
  current = next;
  setLocalisation(next?.localisation);
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Storage full or blocked: the in-memory copy still serves this page load.
  }
  listeners.forEach((listener) => listener());
}

function fetchSettings() {
  if (inFlight) return inFlight;

  const known = current?.version;
  inFlight = api
    .get('/admin/settings/public', {
      headers: known ? { 'If-None-Match': `"${known}"` } : undefined,
      validateStatus: (status) => status === 200 || status === 304,
    })
    .then((response) => {
      fresh = true;
      // 304: the copy we hold is still the current one.
      if (response.status === 200 && response.data?.data) publish(response.data.data);
      return current;
    })
    .finally(() => {
      inFlight = null;
    });

  return inFlight;
}

// The settings, from the server once per page load. Rejects only when the
// request fails and nothing was ever stored on this browser.
export function getSettings() {
  if (fresh && current) return Promise.resolve(current);
  return fetchSettings().catch((error) => {
    if (current) return current;
    throw error;
  });
}

// Read again now (after the Settings page saved).
export function refreshSettings() {
  fresh = false;
  return fetchSettings();
}

// The settings as last known, without waiting: null before the first load.
export function getCachedSettings() {
  return current;
}

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// The settings for a component: the stored copy straight away (null on a
// browser that never loaded them), then the server's once it answers.
export function useSettings() {
  const settings = useSyncExternalStore(subscribe, getCachedSettings);

  useEffect(() => {
    // Signed out (the login page): nothing to ask, the stored copy is used.
    if (!fresh && getToken()) fetchSettings().catch(() => {});
  }, []);

  return settings;
}

// The brand name, e.g. for a title built outside React.
export function brandName(settings = current) {
  return settings?.brand?.brandName || DEFAULT_BRAND_NAME;
}

// The entries of a settings list that are offered for new records.
export function activeOnly(list) {
  return Array.isArray(list) ? list.filter((entry) => entry.active) : [];
}
