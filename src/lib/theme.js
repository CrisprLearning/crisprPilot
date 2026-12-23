// The console's colour theme: 'light', 'dark' or 'system' (follow the
// device). Kept per browser in localStorage, not with the server-side
// preferences: a laptop and a wall display rarely want the same one.
//
// The choice is applied as <html data-theme="light|dark">; the colours live in
// styles/tokens.css. public/theme-init.js applies it before the first paint.
import { useSyncExternalStore } from 'react';

const KEY = 'crispr.theme';
export const THEME_CHOICES = ['light', 'dark', 'system'];

const listeners = new Set();
const systemDark = () => window.matchMedia?.('(prefers-color-scheme: dark)');

export function getThemeChoice() {
  try {
    const stored = window.localStorage.getItem(KEY);
    return THEME_CHOICES.includes(stored) ? stored : 'light';
  } catch {
    return 'light';
  }
}

/** The theme actually on screen: 'light' or 'dark'. */
export function resolveTheme(choice = getThemeChoice()) {
  if (choice === 'system') return systemDark()?.matches ? 'dark' : 'light';
  return choice;
}

function apply() {
  const theme = resolveTheme();
  document.documentElement.setAttribute('data-theme', theme);
  document.documentElement.style.colorScheme = theme;
  listeners.forEach((listener) => listener());
}

export function setThemeChoice(choice) {
  if (!THEME_CHOICES.includes(choice)) return;
  try { window.localStorage.setItem(KEY, choice); } catch { /* storage blocked: applies until reload */ }
  apply();
}

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Follow the device setting and changes made in another tab. Call once. */
export function installTheme() {
  apply();
  systemDark()?.addEventListener?.('change', apply);
  window.addEventListener('storage', (event) => { if (event.key === KEY) apply(); });
}

export const useThemeChoice = () => useSyncExternalStore(subscribe, getThemeChoice);
export const useResolvedTheme = () => useSyncExternalStore(subscribe, resolveTheme);

// Colours that arrive as data (a role's badge colour, a status record's
// { color, bg }) are fixed hex values picked for the light theme. These wrap
// one so it still reads in the dark theme, and leave it exactly as it is in
// the light one (--lift-keep / --paper-keep in styles/tokens.css).
/** A fixed colour used as text, an icon or an outline. */
export const themedInk = (color) => (color ? `color-mix(in oklab, ${color} var(--lift-keep), #fff)` : color);
/** A fixed pale colour used as a background or a border. */
export const themedPaper = (color) => (color ? `color-mix(in oklab, ${color} var(--paper-keep), var(--panel))` : color);
