import { useLayoutEffect, useRef } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';

/**
 * Opens every page at its top: the window scrolls, not the page, so without
 * this a new page would open as far down as the last one was left. Called once,
 * in App.
 *
 * Only a new path counts: a page that keeps its filters, tab or record in the
 * query string stays where it is. Back and Forward are left to the browser,
 * which returns to where the person was.
 */
export default function useScrollToTop() {
  const { pathname } = useLocation();
  const type = useNavigationType();
  const shown = useRef(pathname);

  useLayoutEffect(() => {
    if (shown.current === pathname) return;
    shown.current = pathname;
    if (type !== 'POP') window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  }, [pathname, type]);
}
