// Clock helpers. The TV's own clock and time zone are not trusted: "now" is the
// device clock corrected by the offset learnt from the server's `server_time`,
// and everything shown on screen is formatted in the screen's time zone.

let clockOffsetMs = 0;

export function setClockOffset(ms) {
  if (Number.isFinite(ms)) clockOffsetMs = ms;
}
export function getClockOffset() { return clockOffsetMs; }
export function offsetFromServerTime(serverTimeIso) {
  const t = Date.parse(serverTimeIso);
  return Number.isFinite(t) ? t - Date.now() : null;
}
export function serverNow() { return Date.now() + clockOffsetMs; }

const formatters = new Map();
function formatter(timeZone, options) {
  const key = `${timeZone}|${JSON.stringify(options)}`;
  let f = formatters.get(key);
  if (!f) {
    try {
      f = new Intl.DateTimeFormat('en-IN', { ...options, timeZone: timeZone || undefined });
    } catch {
      f = new Intl.DateTimeFormat('en-IN', options);   // unknown zone → device zone
    }
    formatters.set(key, f);
  }
  return f;
}

export function formatTime(ms, timeZone) {
  return formatter(timeZone, { hour: 'numeric', minute: '2-digit', hour12: true }).format(ms).toUpperCase();
}
export function formatDate(ms, timeZone) {
  return formatter(timeZone, { weekday: 'long', day: 'numeric', month: 'long' }).format(ms);
}
export function formatShortDate(ms, timeZone) {
  return formatter(timeZone, { weekday: 'short', day: 'numeric', month: 'short' }).format(ms);
}

// Minutes the zone is ahead of UTC at the given instant.
function zoneOffsetMinutes(ms, timeZone) {
  const parts = formatter(timeZone, {
    year: 'numeric', month: 'numeric', day: 'numeric',
    hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23',
  }).formatToParts(ms);
  const p = {};
  for (const { type, value } of parts) p[type] = Number(value);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute, p.second);
  return Math.round((asUtc - Math.floor(ms / 1000) * 1000) / 60000);
}

// Parse an ISO date or datetime. A value without an explicit offset
// ("2027-05-01" or "2027-05-01T09:00") is wall-clock time in `timeZone`.
export function parseInZone(value, timeZone) {
  if (!value) return NaN;
  const s = String(value).trim();
  if (/(Z|[+-]\d{2}:?\d{2})$/i.test(s) && s.includes('T')) return Date.parse(s);
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (!m) return Date.parse(s);
  const guess = Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
  let offset = 0;
  try { offset = zoneOffsetMinutes(guess, timeZone); } catch { /* unknown zone */ }
  return guess - offset * 60000;
}

// A date-only string ("2026-11-28") → "Sat, 28 Nov" without any zone shift.
export function formatIsoDay(isoDate) {
  const m = String(isoDate || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return '';
  return formatter('UTC', { weekday: 'short', day: 'numeric', month: 'short' })
    .format(Date.UTC(+m[1], +m[2] - 1, +m[3], 12));
}
