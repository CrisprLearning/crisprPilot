import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { flattenLoops, itemMedia } from '../lib/playlist.js';
import { TRANSITION_MS } from '../config.js';

const FAILED_RETRY_MS = 5 * 60_000;

// Plays the loops one after another, every slide of each, then starts again.
//
// The position is remembered as the KEY of the slide (loop id + item id), not
// an index. When a poll brings a different playlist the current slide keeps
// playing if it is still there; if it is gone, playback restarts at the first
// slide. (An index would go stale and point past the end of a shorter list.)
export function usePlaylist(loops, { alertActive }) {
  const [failed, setFailed] = useState(() => new Map());      // key → time it failed
  const all = useMemo(() => flattenLoops(loops), [loops]);
  const seq = useMemo(() => all.filter((s) => !failed.has(s.key)), [all, failed]);

  const [cursor, setCursor] = useState({ key: null, run: 0, tick: 0 });
  const [leaving, setLeaving] = useState(null);                // slide fading out

  const found = seq.findIndex((s) => s.key === cursor.key);
  const index = found >= 0 ? found : 0;
  const current = seq[index] || null;
  const next = seq.length > 1 ? seq[(index + 1) % seq.length] : null;


  // An alert takes over only while a loop that allows it is playing, or when
  // nothing is playing. A loop that does not allow it plays on; the question
  // is asked again as soon as the playlist reaches the next loop.
  const takeover = Boolean(alertActive) && (!current || current.overrideByAlerts);
  const paused = takeover;

  const live = useRef({});
  live.current = { seq, index, current, cursor };

  const advance = useCallback(() => {
    const { seq: s, index: i, current: cur, cursor: c } = live.current;
    if (!s.length) return;
    if (s.length === 1) {
      // A single slide simply stays up; only the timer is re-armed.
      setCursor({ key: s[0].key, run: c.run, tick: c.tick + 1 });
      return;
    }
    const target = s[(i + 1) % s.length];
    if (cur) setLeaving({ ...cur, run: c.run });
    setCursor({ key: target.key, run: c.run + 1, tick: c.tick + 1 });
  }, []);

  // A slide whose media would not load: drop it for a while and move on.
  const skip = useCallback((key) => {
    const { seq: s, index: i, cursor: c } = live.current;
    const at = s.findIndex((x) => x.key === key);
    if (at < 0) return;
    if (at === i) {
      const rest = s.filter((x) => x.key !== key);
      const target = rest.length ? rest[i % rest.length] : null;
      setCursor({ key: target ? target.key : null, run: c.run + 1, tick: c.tick + 1 });
    }
    setFailed((m) => new Map(m).set(key, Date.now()));
  }, []);

  // Slide timer. Restarts only when the slide itself changes, never because a
  // poll delivered fresh data for the same slide.
  const currentKey = current?.key || null;
  const duration = Math.max(3, Number(current?.item.duration_seconds) || 10);
  useEffect(() => {
    if (!currentKey || paused) return undefined;
    const t = setTimeout(advance, duration * 1000);
    return () => clearTimeout(t);
  }, [currentKey, cursor.tick, duration, paused, advance]);

  // Remove the outgoing slide once the transition has finished.
  useEffect(() => { if (paused) setLeaving(null); }, [paused]);
  useEffect(() => {
    if (!leaving) return undefined;
    const t = setTimeout(() => setLeaving(null), TRANSITION_MS + 100);
    return () => clearTimeout(t);
  }, [leaving]);

  // Give failed slides another chance later (the file may have been fixed).
  useEffect(() => {
    if (!failed.size) return undefined;
    const t = setInterval(() => {
      setFailed((m) => {
        const keep = new Map([...m].filter(([, at]) => Date.now() - at < FAILED_RETRY_MS));
        return keep.size === m.size ? m : keep;
      });
    }, 30_000);
    return () => clearInterval(t);
  }, [failed.size]);

  // Preload the media of the slide that comes next.
  const nextKey = next?.key || null;
  useEffect(() => {
    if (!next) return undefined;
    const holders = itemMedia(next.item).map(({ url, kind }) => {
      if (kind === 'video') {
        const v = document.createElement('video');
        v.muted = true;
        v.preload = 'auto';
        v.src = url;
        return v;
      }
      const img = new Image();
      img.src = url;
      return img;
    });
    return () => { holders.forEach((h) => { if (h.tagName === 'VIDEO') { h.removeAttribute('src'); h.load(); } }); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nextKey]);

  return {
    current,
    leaving: paused ? null : leaving,
    takeover,
    run: cursor.run,
    count: seq.length,
    total: all.length,
    skip,
  };
}
