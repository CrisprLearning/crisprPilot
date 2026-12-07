import { useEffect, useRef } from 'react';

// Keep a view current on its own: run `refresh` every `intervalMs` while the
// browser tab is visible, and at once when the window regains focus or the
// tab becomes visible again. Paused while the tab is hidden. `refresh` may
// change between renders; the latest one is always called.
export default function useAutoRefresh(refresh, intervalMs, enabled = true) {
  const latest = useRef(refresh);
  latest.current = refresh;

  useEffect(() => {
    if (!enabled) return undefined;
    const run = () => { if (document.visibilityState === 'visible') latest.current(); };
    const timer = window.setInterval(run, intervalMs);
    document.addEventListener('visibilitychange', run);
    window.addEventListener('focus', run);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', run);
      window.removeEventListener('focus', run);
    };
  }, [intervalMs, enabled]);
}
