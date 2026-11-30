// Pure helpers that turn the API payload into what the player plays.

export const KNOWN_TYPES = new Set([
  'BRANDING', 'SIMPLE_TEXT', 'POSTER', 'VIDEO', 'LIVE_CLASSES', 'CLASS_SCHEDULE',
  'ATTENDANCE', 'TESTIMONIALS', 'TOPPERS', 'COUNTDOWN', 'AI_HIGHLIGHTS',
]);
const NEEDS_MEDIA = new Set(['POSTER', 'VIDEO']);

export function isPlayable(item) {
  if (!item || !KNOWN_TYPES.has(item.content_type)) return false;   // unknown type → skip
  if (item.data && item.data.error) return false;                   // live block unavailable → skip
  if (NEEDS_MEDIA.has(item.content_type) && !item.media_url) return false;
  return true;
}

// loops → one flat sequence, in order: every slide of loop 1, then loop 2, …
export function flattenLoops(loops) {
  const seq = [];
  for (const loop of Array.isArray(loops) ? loops : []) {
    for (const item of Array.isArray(loop?.items) ? loop.items : []) {
      if (!isPlayable(item)) continue;
      seq.push({
        key: `${loop.id}:${item.id}`,
        item,
        loopId: loop.id,
        overrideByAlerts: loop.override_by_alerts === true,
      });
    }
  }
  return seq;
}

// The alert in force right now (payload order is most severe first).
export function activeAlert(alerts, nowMs) {
  for (const a of Array.isArray(alerts) ? alerts : []) {
    const start = a.start_time ? Date.parse(a.start_time) : -Infinity;
    const end = a.end_time ? Date.parse(a.end_time) : Infinity;
    if ((Number.isNaN(start) || start <= nowMs) && (Number.isNaN(end) || end >= nowMs)) return a;
  }
  return null;
}

// Every media URL an item needs, so it can be preloaded and cached offline.
export function itemMedia(item) {
  const out = [];
  const add = (url, kind) => { if (typeof url === 'string' && /^https?:\/\//i.test(url)) out.push({ url, kind }); };
  if (!item) return out;
  add(item.media_url, item.content_type === 'VIDEO' ? 'video' : 'image');
  const d = item.data || {};
  add(d.branding?.logo_url, 'image');
  for (const e of Array.isArray(d.entries) ? d.entries : []) add(e?.photo_url, 'image');
  return out;
}

export function payloadMediaUrls(payload) {
  const urls = new Set();
  for (const loop of payload?.loops || []) {
    for (const item of loop?.items || []) {
      if (!isPlayable(item)) continue;
      for (const m of itemMedia(item)) urls.add(m.url);
    }
  }
  return [...urls];
}
