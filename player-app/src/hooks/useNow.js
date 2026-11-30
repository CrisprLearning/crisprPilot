import { useEffect, useState } from 'react';
import { serverNow } from '../lib/time.js';

// Server-corrected "now", re-rendered every `intervalMs`.
export function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(serverNow);
  useEffect(() => {
    const t = setInterval(() => setNow(serverNow()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}
