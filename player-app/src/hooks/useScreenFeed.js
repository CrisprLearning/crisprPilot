import { useEffect, useRef, useState } from 'react';
import { fetchScreen } from '../lib/api.js';
import { readPayload, writePayload, readRestartToken, writeRestartToken } from '../lib/storage.js';
import { offsetFromServerTime, setClockOffset } from '../lib/time.js';
import { payloadMediaUrls } from '../lib/playlist.js';
import { syncMedia } from '../lib/offline.js';
import { DEFAULT_REFRESH_SECONDS } from '../config.js';
import { log, warn } from '../lib/log.js';

// Polls the player API every `refresh_seconds`, keeps the last good payload in
// localStorage and falls back to it when a request fails.
//
// → { payload, offline }   payload is null only before the very first answer
//                          on a device that has nothing cached.
// onAuthLost(error) fires when the token stops being valid (401 / 403).
export function useScreenFeed({ screenCode, token, onAuthLost }) {
  const [state, setState] = useState(() => {
    const cached = readPayload(screenCode);
    if (cached) setClockOffset(cached.clockOffsetMs || 0);
    // Start from the cached payload at once: a TV that boots offline plays immediately.
    return { payload: cached?.payload || null, offline: false };
  });
  const onAuthLostRef = useRef(onAuthLost);
  onAuthLostRef.current = onAuthLost;

  useEffect(() => {
    let stopped = false;
    let timer = null;
    let version = null;                       // config_version of the payload in memory
    let refresh = DEFAULT_REFRESH_SECONDS;

    const cached = readPayload(screenCode);
    if (cached?.payload) syncMedia(payloadMediaUrls(cached.payload));

    function accept(payload) {
      const offset = offsetFromServerTime(payload.server_time);
      if (offset != null) setClockOffset(offset);
      writePayload(screenCode, payload, offset ?? 0);
      version = payload.config_version || null;
      refresh = Number(payload.refresh_seconds) || DEFAULT_REFRESH_SECONDS;

      // Restart requested from the admin console: reload once per new token.
      const restart = payload.restart_token == null ? null : String(payload.restart_token);
      if (restart != null) {
        const known = readRestartToken(screenCode);
        if (known !== restart) {
          writeRestartToken(screenCode, restart);
          if (known != null) {
            log('restart requested, reloading');
            stopped = true;
            window.location.reload();
            return;
          }
        }
      }
      syncMedia(payloadMediaUrls(payload));
      setState({ payload, offline: false });
    }

    async function poll() {
      if (stopped) return;
      try {
        const res = await fetchScreen(screenCode, token, version);
        if (stopped) return;
        if (res.unchanged) setState((s) => (s.offline ? { ...s, offline: false } : s));
        else accept(res.payload);
      } catch (e) {
        if (stopped) return;
        if (e.isAuth) {
          stopped = true;
          onAuthLostRef.current?.(e);
          return;
        }
        warn('poll failed:', e.code, e.message);
        setState((s) => (s.offline ? s : { ...s, offline: true }));
      }
      if (!stopped) timer = setTimeout(poll, Math.min(300, Math.max(5, refresh)) * 1000);
    }

    poll();
    // Coming back online: do not wait for the next tick.
    const onOnline = () => { clearTimeout(timer); poll(); };
    window.addEventListener('online', onOnline);
    return () => {
      stopped = true;
      clearTimeout(timer);
      window.removeEventListener('online', onOnline);
    };
  }, [screenCode, token]);

  return state;
}
