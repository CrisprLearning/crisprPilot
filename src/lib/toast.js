import { useSyncExternalStore } from 'react';
import { isConnectionMessage } from './apiError.js';

/**
 * The console's one toast queue. <ToastHost /> (mounted once at the app root,
 * next to <DialogHost />) draws it; anything can add to it:
 *
 *   const showToast = useToast();
 *   showToast('success', 'Saved', 'The batch was updated.');
 *   showToast('error', 'Could not save', err.message, 8000); // custom duration (ms)
 *   showToast({ type: 'info', title: '…', message: '…' });   // object form
 *
 * Toasts outlive the page that raised them, so a "Saved" raised just before a
 * navigation is still seen on the next page.
 */

export const DEFAULT_TOAST_MS = 4500;

let toasts = [];
let nextId = 0;
const listeners = new Set();

function emit() {
  listeners.forEach((listener) => listener());
}

export function dismissToast(id) {
  const next = toasts.filter((toast) => toast.id !== id);
  if (next.length === toasts.length) return;
  toasts = next;
  emit();
}

export function showToast(typeOrToast, title, message, duration) {
  const toast = typeof typeOrToast === 'object' && typeOrToast !== null
    ? typeOrToast
    : { type: typeOrToast, title, message, duration };
  nextId += 1;
  const id = nextId;
  const next = {
    id,
    type: toast.type || 'info',
    title: toast.title || '',
    message: toast.message || '',
  };
  // A page with several requests fails them all at once when the connection
  // drops: keep one toast (the newest) instead of a stack over the page header.
  const kept = next.type === 'error' && isConnectionMessage(next.message)
    ? toasts.filter((other) => !isConnectionMessage(other.message))
    : toasts;
  toasts = [...kept, next];
  emit();
  const ms = Number(toast.duration) > 0 ? Number(toast.duration) : DEFAULT_TOAST_MS;
  window.setTimeout(() => dismissToast(id), ms);
  return id;
}

/** The (stable) showToast function, for use inside components. */
export function useToast() {
  return showToast;
}

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function snapshot() {
  return toasts;
}

/** The current toasts, re-rendering when they change. Used by <ToastHost />. */
export function useToastQueue() {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}
