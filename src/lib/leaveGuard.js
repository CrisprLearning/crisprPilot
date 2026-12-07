// Asking before a half-finished form is left behind.
//
// The app runs on a plain BrowserRouter, which cannot hold a navigation, so
// a page with unsaved work registers a guard here and three things consult it:
//
//   - the browser's Back and Forward buttons (handled below);
//   - navigation started by the shell itself (Spotlight search, the logo, the
//     profile menu), through useGuardedNavigate();
//   - the page's own links and buttons, which it handles itself.
//
// One guard at a time: the page on screen.

import { useCallback, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';

let active = null; // the guard of the page on screen, see useLeaveGuard

// Whether the current page may be left. Asks when a guard is registered; a
// yes lets every later navigation through without asking again.
export async function canLeave() {
  const guard = active;
  if (!guard || guard.released) return true;
  const ok = await guard.confirm();
  if (ok) guard.release();
  return ok;
}

// useNavigate() that asks first when the page on screen has unsaved work.
export function useGuardedNavigate() {
  const navigate = useNavigate();
  return useCallback(async (to, options) => {
    if (await canLeave()) navigate(to, options);
  }, [navigate]);
}

// The router keeps each history entry's position in history.state.idx.
const position = () => (typeof window.history.state?.idx === 'number' ? window.history.state.idx : null);

// Back or Forward has already moved the address when popstate fires. It is
// caught before the router hears of it, the address is put back, and the move
// is replayed only once leaving is confirmed.
//
// The listener is added when this module loads, which is before the router
// mounts and adds its own: listeners on window run in the order they were
// added, and the router must not see a move that may be turned down.
let restoring = false;
if (typeof window !== 'undefined') {
  window.addEventListener('popstate', (event) => {
    if (restoring) {
      restoring = false;
      event.stopImmediatePropagation();
      return;
    }
    const guard = active;
    if (!guard || guard.released) return;
    const now = position();
    const delta = guard.here !== null && now !== null ? now - guard.here : -1;
    if (delta === 0) return;
    event.stopImmediatePropagation();
    restoring = true;
    window.history.go(-delta);
    if (guard.asking) return;
    guard.asking = true;
    Promise.resolve(guard.confirm()).then((ok) => {
      guard.asking = false;
      if (!ok || active !== guard) return;
      guard.release();
      window.history.go(delta);
    });
  }, true);
}

// Registers the page's guard while `dirty` is true.
//   confirm  () => Promise<boolean>: the page's own "discard changes?" dialog
//   onLeave  called once leaving was confirmed, so the page can drop its own
//            checks (its link and unload handlers)
export function useLeaveGuard(dirty, confirm, onLeave) {
  useEffect(() => {
    if (!dirty) return undefined;
    const guard = {
      confirm,
      here: position(),
      released: false,
      asking: false,
      release() { guard.released = true; onLeave?.(); },
    };
    active = guard;
    return () => { if (active === guard) active = null; };
  }, [dirty, confirm, onLeave]);
}
