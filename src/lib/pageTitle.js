// The browser tab title: "<Brand Name> Pilot - <page name>", e.g.
// "Crispr Pilot - Orders". The brand comes from the settings store, the page
// name from the screen definition. Layout calls usePageTitle() for every
// screen it wraps and LoginPage for the sign-in page: no page sets
// document.title itself.
//
// A page that knows a better name than its screen title (a batch's name on
// the batch page) calls usePageName(name); it applies while that page is
// mounted.

import { useEffect, useSyncExternalStore } from 'react';
import { brandName, useSettings } from './settingsStore';

export function formatPageTitle(brand, pageName) {
  return pageName ? `${brand} Pilot - ${pageName}` : `${brand} Pilot`;
}

let override = null;
const listeners = new Set();

function setOverride(name) {
  override = name || null;
  listeners.forEach((listener) => listener());
}

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// Sets the tab title for the screen being shown.
export function usePageTitle(pageName) {
  const settings = useSettings();
  const brand = brandName(settings);
  const named = useSyncExternalStore(subscribe, () => override);

  useEffect(() => {
    document.title = formatPageTitle(brand, named || pageName);
  }, [brand, named, pageName]);
}

// Names the current page more precisely than its screen title does.
export function usePageName(name) {
  useEffect(() => {
    if (!name) return undefined;
    setOverride(name);
    return () => setOverride(null);
  }, [name]);
}
