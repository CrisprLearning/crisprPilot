import { useEffect } from 'react';
import { CURSOR_IDLE_MS, QUERY } from '../config.js';
import { unlockAudio } from '../lib/siren.js';

// TV housekeeping: hide the mouse cursor when idle, keep the display awake,
// and go fullscreen on the first real interaction.
export function useKiosk() {
  useEffect(() => {
    const root = document.documentElement;

    // ── Cursor ──
    let cursorTimer = null;
    const hideCursor = () => root.classList.add('cursor-hidden');
    const onMove = () => {
      root.classList.remove('cursor-hidden');
      clearTimeout(cursorTimer);
      cursorTimer = setTimeout(hideCursor, CURSOR_IDLE_MS);
    };
    cursorTimer = setTimeout(hideCursor, CURSOR_IDLE_MS);
    window.addEventListener('mousemove', onMove);

    // ── Wake lock (released by the browser whenever the tab is hidden) ──
    let lock = null;
    let gone = false;
    const acquire = async () => {
      if (gone || !('wakeLock' in navigator) || document.visibilityState !== 'visible') return;
      try {
        lock = await navigator.wakeLock.request('screen');
        if (gone) lock.release().catch(() => {});
      } catch { /* not allowed right now */ }
    };
    const onVisible = () => { if (document.visibilityState === 'visible') acquire(); };
    acquire();
    document.addEventListener('visibilitychange', onVisible);

    // ── Fullscreen + audio unlock on first interaction ──
    let askedFullscreen = QUERY.fullscreen === '0';
    const onInteract = (e) => {
      unlockAudio();
      if (!lock) acquire();
      if (askedFullscreen || !e.isTrusted) return;
      if (e.type === 'keydown' && e.key !== 'Enter') return;
      askedFullscreen = true;
      if (document.fullscreenElement || !root.requestFullscreen) return;
      try { root.requestFullscreen({ navigationUI: 'hide' }).catch(() => {}); } catch { /* ignore */ }
    };
    window.addEventListener('pointerdown', onInteract);
    window.addEventListener('keydown', onInteract);

    return () => {
      gone = true;
      clearTimeout(cursorTimer);
      window.removeEventListener('mousemove', onMove);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('pointerdown', onInteract);
      window.removeEventListener('keydown', onInteract);
      lock?.release?.().catch(() => {});
      root.classList.remove('cursor-hidden');
    };
  }, []);
}
