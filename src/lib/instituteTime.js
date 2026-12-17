// Dates and times in the console: the institute's clock.
//
// The API sends moments as epoch seconds (or milliseconds), which are the same
// everywhere; which calendar day and wall-clock time a moment shows as is the
// institute's timezone, a setting (Settings → Localisation, crispr-api
// docs/API_RESPONSES.md "Dates and the timezone"). The browser's own zone is
// never used, and no zone is named here: lib/localisation.js gives it.
//
//   formatInstitute(epochSeconds, options)  "8 Dec 2026, 4:30 pm" with Intl options of your own
//   instituteDateFormat(options)            an Intl.DateTimeFormat on the institute's clock
//   instituteToday()                        "2026-12-08"  today on the institute's calendar
//   instituteDay(epochSeconds)              "2026-12-08"  the institute's calendar day of a moment
//   csvDateTime(epochSeconds)               "2026-12-08 16:30"  for an exported cell
//   timeZoneLabel()                         "IST"         the zone's short name, for a column header
//
// Each reads the zone when it is called (it is a setting and can change),
// so do not keep an Intl.DateTimeFormat in a module-level constant.

import { instituteLocale, instituteTimeZone } from './localisation.js';

function toDate(epoch) {
  // An ISO date-time string from the API (e.g. live classes) is a moment too.
  if (typeof epoch === 'string' && epoch.trim() && !/^\d+(\.\d+)?$/.test(epoch.trim())) {
    const ms = Date.parse(epoch);
    return Number.isFinite(ms) ? new Date(ms) : null;
  }
  const n = Number(epoch);
  if (!Number.isFinite(n) || n <= 0) return null;
  return new Date(n > 20000000000 ? n : n * 1000); // milliseconds or seconds
}

/** An Intl.DateTimeFormat on the institute's clock; `locale` defaults to the institute's. */
export function instituteDateFormat(options = {}, locale = instituteLocale()) {
  return new Intl.DateTimeFormat(locale, { ...options, timeZone: instituteTimeZone() });
}

/**
 * A moment (epoch seconds or milliseconds) as the institute's clock shows it,
 * with Intl options; '' when there is none. The default reads
 * "8 Dec 2026, 4:30 pm".
 */
export function formatInstitute(epoch, options = { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }, locale) {
  const date = toDate(epoch);
  return date ? instituteDateFormat(options, locale).format(date) : '';
}

function ymd(date) {
  // en-CA writes dates as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', { timeZone: instituteTimeZone(), year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

/** Today on the institute's calendar, YYYY-MM-DD (for a date input's value or max, a `from` / `to` filter). */
export function instituteToday(now = new Date()) {
  return ymd(now);
}

/** The institute's calendar day of a moment (epoch seconds or milliseconds), YYYY-MM-DD; '' for none. */
export function instituteDay(epoch) {
  const date = toDate(epoch);
  return date ? ymd(date) : '';
}

/** A moment as "YYYY-MM-DD HH:mm" on the institute's clock, for an exported cell; '' for none. */
export function csvDateTime(epoch) {
  const date = toDate(epoch);
  if (!date) return '';
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: instituteTimeZone(), year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(date).map((part) => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
}

/** The institute zone's short name ("IST", "GST", "GMT+4"), for a header such as "Submitted At (IST)". */
export function timeZoneLabel(now = new Date()) {
  const part = new Intl.DateTimeFormat(instituteLocale(), { timeZone: instituteTimeZone(), timeZoneName: 'short' })
    .formatToParts(now).find((p) => p.type === 'timeZoneName');
  return part?.value || instituteTimeZone();
}

// ---- The institute's wall clock: datetime-local inputs and clock-face Dates ----

function wallParts(date) {
  return Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: instituteTimeZone(), year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(date).map((part) => [part.type, part.value]));
}

// How far the institute's clock is ahead of UTC at a moment, in milliseconds.
function zoneOffsetMs(ms) {
  const p = wallParts(new Date(ms));
  const asUtc = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute), Number(p.second));
  return asUtc - Math.floor(ms / 1000) * 1000;
}

/** A moment (Date, epoch seconds or milliseconds) as a datetime-local value on the institute's clock, "YYYY-MM-DDTHH:mm"; '' for none. */
export function toInstituteInput(value) {
  const date = value instanceof Date ? value : toDate(value);
  if (!date || Number.isNaN(date.getTime())) return '';
  const p = wallParts(date);
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

/** The institute's current time as a datetime-local value ("YYYY-MM-DDTHH:mm"), `offsetMs` from now. */
export function instituteNowInputValue(offsetMs = 0) {
  return toInstituteInput(new Date(Date.now() + offsetMs));
}

/** A datetime-local value ("YYYY-MM-DDTHH:mm") read as the institute's wall-clock time → Date; null when unreadable. */
export function instituteInputToDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value || '');
  if (!match) return null;
  const [, y, mo, d, h, mi] = match.map(Number);
  const wall = Date.UTC(y, mo - 1, d, h, mi);
  // The offset at the guess, then again at the result (they differ only across a clock change).
  const first = wall - zoneOffsetMs(wall);
  const date = new Date(wall - zoneOffsetMs(first));
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * A Date whose LOCAL fields (getHours(), getDate() ...) read the institute's
 * wall clock at the moment given (now when none), for code that does
 * calendar arithmetic with local Date methods (greetings, calendars). Do not
 * send it to the API: it is not the same moment.
 */
export function instituteWallDate(value = new Date()) {
  const date = value instanceof Date ? value : toDate(value);
  if (!date || Number.isNaN(date.getTime())) return null;
  const p = wallParts(date);
  return new Date(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute), Number(p.second));
}
