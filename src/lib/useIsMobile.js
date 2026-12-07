import { useSyncExternalStore } from 'react';

// Phone layout breakpoint. Keep in step with `src/styles/responsive.css`,
// where every rule sits inside the same media query.
export const MOBILE_QUERY = '(max-width: 768px)';

function subscribe(onChange) {
  const mq = window.matchMedia(MOBILE_QUERY);
  mq.addEventListener('change', onChange);
  return () => mq.removeEventListener('change', onChange);
}

/** True while the viewport is phone sized. Always false on desktop widths. */
export function useIsMobile() {
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(MOBILE_QUERY).matches,
    () => false
  );
}
