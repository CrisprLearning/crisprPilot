// Messenger times, always on the institute's clock (Settings → Localisation →
// timezone, lib/instituteTime.js) whatever the browser's zone. The zone is
// read on every call: it is a setting and can change.

import { instituteTimeZone } from '../../lib/localisation';
import { instituteInputToDate, instituteNowInputValue, timeZoneLabel } from '../../lib/instituteTime';

// The wall-clock input helpers live in lib/instituteTime.js; re-exported for the messenger.
export { instituteInputToDate, instituteNowInputValue };

function partsFormat() {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: instituteTimeZone(),
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  });
}

function parts(date) {
  return Object.fromEntries(partsFormat().formatToParts(date).map((p) => [p.type, p.value]));
}

function toDate(value) {
  if (value === null || value === undefined || value === '') return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** "9 Jun 2026" */
function instituteDayLabel(date) {
  return date.toLocaleDateString('en-GB', { timeZone: instituteTimeZone(), day: 'numeric', month: 'short', year: 'numeric' });
}

/** "09:07" */
function instituteClock(date) {
  const p = parts(date);
  return `${p.hour}:${p.minute}`;
}

/** List timestamp: "Today 09:07", or "9 Jun 2026, 09:07" for any other day. */
export function formatListTime(value) {
  const d = toDate(value);
  if (!d) return '—';
  const today = parts(new Date());
  const then = parts(d);
  const sameDay = today.year === then.year && today.month === then.month && today.day === then.day;
  return sameDay ? `Today ${instituteClock(d)}` : `${instituteDayLabel(d)}, ${instituteClock(d)}`;
}

/** "15 Jan 2027, 10:30 am IST" (the institute zone's short name). */
export function formatInstituteDateTime(value) {
  const d = toDate(value);
  if (!d) return '—';
  const time = d.toLocaleTimeString('en-GB', { timeZone: instituteTimeZone(), hour: 'numeric', minute: '2-digit', hour12: true }).toLowerCase();
  return `${instituteDayLabel(d)}, ${time} ${timeZoneLabel(d)}`;
}
