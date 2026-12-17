import { api } from './api';

// Institutional holidays (Tools → Institutional Holidays): the days a centre
// (a location) is closed. Dates are plain calendar dates, 'YYYY-MM-DD'. A
// holiday is recorded for chosen centres or for all of them; a centre's
// holiday on a day is its own entry when it has one, else the all-centres
// entry. See crispr-api docs/HOLIDAYS_API.md.
const BASE = '/admin/holiday';

const ids = (list) => (Array.isArray(list) ? list.map(Number).filter((id) => id > 0) : []);

// ── The reusable reader (scheduler, attendance, …) ─────────────────────────

const CACHE_MS = 60 * 1000;
const cache = new Map(); // "from|to|ids" → { at, promise }

/** Forget what fetchHolidays has cached (called after every write here). */
export function clearHolidayCache() {
  cache.clear();
}

/**
 * The holidays between two days, inclusive (at most 400 days apart).
 *
 *   fetchHolidays({ from: '2026-12-01', to: '2026-12-31', locationIds: [14] })
 *     → [{ date: '2026-12-25', name: 'Christmas', allCenters: false, locationIds: [14] }, …]
 *
 * `locationIds` (optional) narrows it to those centres' own holidays plus the
 * all-centres ones. Sorted by date; one entry per day and name. Needs any of
 * holidays.view, batches.view, batches.own.view, schedules.write,
 * liveClass.view or attendance.view. The same range is answered from memory
 * for a minute; pass `force: true` to ask the server again. Rejects when the
 * request fails, so callers decide whether a missing calendar matters.
 */
export function fetchHolidays({ from, to, locationIds, force = false } = {}) {
  const wanted = [...new Set(ids(locationIds))].sort((a, b) => a - b);
  const key = `${from}|${to}|${wanted.join(',')}`;
  const hit = cache.get(key);
  if (!force && hit && Date.now() - hit.at < CACHE_MS) return hit.promise;

  const promise = api
    .get(`${BASE}/calendar`, { params: { from, to, ...(wanted.length ? { locationIds: wanted.join(',') } : {}) } })
    .then(({ data }) => (Array.isArray(data?.data) ? data.data : []).map((h) => ({
      date: String(h.date),
      name: String(h.name || 'Holiday'),
      allCenters: !!h.allCenters,
      locationIds: ids(h.locationIds),
    })))
    .catch((err) => {
      if (cache.get(key)?.promise === promise) cache.delete(key);
      throw err;
    });
  cache.set(key, { at: Date.now(), promise });
  return promise;
}

/**
 * The holiday of `date` ('YYYY-MM-DD') at a centre, or null.
 *
 *   holidayFor(list, '2026-12-25', 14)   → the centre's own entry, else the all-centres one
 *   holidayFor(list, '2026-12-25')       → the all-centres entry only (no centre known)
 *   holidayFor(list, '2026-12-25', [14, 15]) → an entry only when the day is a holiday at every one of them
 *
 * `list` is what fetchHolidays resolved to.
 */
export function holidayFor(list, date, locationId) {
  const ofDay = (list || []).filter((h) => h.date === date);
  if (!ofDay.length) return null;
  const everywhere = ofDay.find((h) => h.allCenters) || null;
  const centres = ids(Array.isArray(locationId) ? locationId : [locationId]);
  if (!centres.length) return everywhere;
  let first = null;
  for (const centre of centres) {
    const own = ofDay.find((h) => !h.allCenters && h.locationIds.includes(centre)) || everywhere;
    if (!own) return null;
    first = first || own;
  }
  return first;
}

/** Every holiday entry of `date`, whichever centre it is for (all-centres first). */
export function holidaysOn(list, date) {
  return (list || []).filter((h) => h.date === date).sort((a, b) => Number(b.allCenters) - Number(a.allCenters));
}

// ── The Institutional Holidays page ────────────────────────────────────────

// GET /list → [{ date, weekday, holidays: [{ name, allCenters, locationIds,
//   locations: [{ id, name }], updatedAt, updatedBy, updatedByName, createdAt, createdBy, createdByName, createdByNames, changedByName }] }]
// The two names are the admin's, or "System" / "System (<seeder>)" for a holiday no admin wrote.
export async function listHolidayDays({ from, to, locationIds } = {}) {
  const wanted = ids(locationIds);
  const { data } = await api.get(`${BASE}/list`, { params: { from, to, ...(wanted.length ? { locationIds: wanted.join(',') } : {}) } });
  return Array.isArray(data?.data) ? data.data : [];
}

// GET /centers → [{ id, name, centerName, open }]
export async function listHolidayCenters() {
  const { data } = await api.get(`${BASE}/centers`);
  return Array.isArray(data?.data) ? data.data : [];
}

// Who a write is for: every centre when no ids are given.
function target(locationIds) {
  const wanted = ids(locationIds);
  return wanted.length ? { locationIds: wanted } : { allCenters: true };
}

// POST /mark → { message, data: { added, updated, unchanged } }
export async function markHolidays({ dates, name, locationIds }) {
  const { data } = await api.post(`${BASE}/mark`, { dates, name, ...target(locationIds) });
  clearHolidayCache();
  return data;
}

// POST /mark-sundays (month 'YYYY-MM') → { message, data: { month, dates, added, alreadyThere } }
export async function markSundays({ month, name, locationIds }) {
  const { data } = await api.post(`${BASE}/mark-sundays`, { month, ...(name ? { name } : {}), ...target(locationIds) });
  clearHolidayCache();
  return data;
}

// POST /remove → { message, data: { removed, notHoliday, split } }
export async function removeHolidays({ dates, locationIds }) {
  const { data } = await api.post(`${BASE}/remove`, { dates, ...target(locationIds) });
  clearHolidayCache();
  return data;
}
