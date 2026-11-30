import { useEffect, useRef } from 'react';
import { heartbeat } from '../lib/api.js';
import { HEARTBEAT_MS, PLAYER_VERSION } from '../config.js';

// One heartbeat when the player starts (so right after pairing), then one
// every 60 seconds. Never per slide: the status is read from a ref.
export function useHeartbeat({ screenCode, token, status, currentItemId, onAuthLost }) {
  const latest = useRef({});
  latest.current = { status, currentItemId, onAuthLost };

  useEffect(() => {
    let stopped = false;
    const send = () => {
      const { status: s, currentItemId: id } = latest.current;
      heartbeat(screenCode, token, {
        playback_status: s,
        current_item_id: id || null,
        player_version: PLAYER_VERSION,
      }).catch((e) => {
        if (!stopped && e.isAuth) latest.current.onAuthLost?.(e);
      });
    };
    // Let the first poll settle so the first beat reports what is really on screen.
    const first = setTimeout(send, 1500);
    const timer = setInterval(send, HEARTBEAT_MS);
    return () => { stopped = true; clearTimeout(first); clearInterval(timer); };
  }, [screenCode, token]);
}
