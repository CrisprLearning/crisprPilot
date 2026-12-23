import { useSyncExternalStore } from 'react';

// `onLine` is only trustworthy when false: true means there is a network, not
// that the server can be reached.
export function isOffline() {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

function subscribe(listener) {
  window.addEventListener('online', listener);
  window.addEventListener('offline', listener);
  return () => {
    window.removeEventListener('online', listener);
    window.removeEventListener('offline', listener);
  };
}

/** False while the browser has no connection. */
export function useOnline() {
  return useSyncExternalStore(subscribe, () => !isOffline(), () => true);
}
