import { useEffect } from 'react';
import { handleUnauthorized } from './api';
import { isAuthenticated } from './auth';

// Signs the console out after a stretch with no keyboard, pointer or touch
// activity, so an unattended, unlocked machine does not stay signed in.
//
// The last-activity time is kept in localStorage, so every tab of the console
// shares it: working in one tab keeps the others alive, and a tab reopened the
// next morning signs out at once instead of resuming yesterday's session.
//
// VITE_IDLE_LOGOUT_MINUTES sets the limit (default 60; 0 turns it off).
const configured = Number(import.meta.env?.VITE_IDLE_LOGOUT_MINUTES);
export const IDLE_LIMIT_MINUTES = Number.isFinite(configured) && import.meta.env?.VITE_IDLE_LOGOUT_MINUTES !== undefined
  ? configured
  : 60;

const ACTIVITY_KEY = 'cp_last_activity';
const NOTICE_KEY = 'cp_signed_out_reason';
const EVENTS = ['pointerdown', 'keydown', 'wheel', 'touchstart'];

function readLastActivity() {
  try {
    return Number(window.localStorage.getItem(ACTIVITY_KEY)) || 0;
  } catch {
    return 0;
  }
}

export function useIdleLogout() {
  useEffect(() => {
    if (!(IDLE_LIMIT_MINUTES > 0)) return undefined;
    const limit = IDLE_LIMIT_MINUTES * 60 * 1000;
    let lastWrite = 0;

    const mark = () => {
      const now = Date.now();
      if (now - lastWrite < 5000) return; // at most one write every 5 s
      lastWrite = now;
      try { window.localStorage.setItem(ACTIVITY_KEY, String(now)); } catch { /* ignore */ }
    };

    // Returns true when the session was ended.
    const check = () => {
      if (!isAuthenticated()) return false;
      const seen = readLastActivity();
      if (seen && Date.now() - seen >= limit) {
        try { window.sessionStorage.setItem(NOTICE_KEY, 'idle'); } catch { /* ignore */ }
        handleUnauthorized();
        return true;
      }
      return false;
    };

    // A fresh sign-in has no timestamp yet: start the clock now.
    if (!check() && !readLastActivity()) mark();

    const onActivity = () => { if (!check()) mark(); };
    const onVisible = () => { if (document.visibilityState === 'visible') check(); };
    EVENTS.forEach((name) => window.addEventListener(name, onActivity, { passive: true }));
    document.addEventListener('visibilitychange', onVisible);
    const timer = window.setInterval(check, 30 * 1000);
    return () => {
      EVENTS.forEach((name) => window.removeEventListener(name, onActivity));
      document.removeEventListener('visibilitychange', onVisible);
      window.clearInterval(timer);
    };
  }, []);
}

// One-shot: the reason the last session ended, for the sign-in page to show.
export function consumeSignedOutNotice() {
  try {
    const reason = window.sessionStorage.getItem(NOTICE_KEY);
    if (reason) window.sessionStorage.removeItem(NOTICE_KEY);
    return reason === 'idle'
      ? 'You were signed out after a period of inactivity. Sign in to continue.'
      : '';
  } catch {
    return '';
  }
}
