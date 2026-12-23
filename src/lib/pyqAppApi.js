// How the Crispr PYQ app is being used (crispr-api app/Modules/PyqApp,
// /api/admin/pyq-app/*). The figures live on the PYQ app's own server; the
// admin API fetches them from it. Needs leads.view. Read only.
//
// getPyqSummary({ from, to }) — both YYYY-MM-DD, at most 366 days; the last 30
// days when neither is given. Days are Indian calendar days:
//   { from, to, timezone,
//     trackedSince,                  // the first day sign-ins and activity were counted, or null
//     totals: { users, usersWithTests, testsSubmitted, pendingDeletion },   // all time
//     active: { today, last7Days, last30Days },                             // as of today
//     range:    { newUsers, signIns, activeUsers, testsSubmitted, testTakers },
//     previous: { …the same, for the same number of days just before },
//     funnel: [{ stage: 'signed_up' | 'chose_exam' | 'started_test' | 'submitted_test' | 'returned', users }],
//     daily: [{ day, newUsers, signIns, activeUsers, testsSubmitted }],     // every day of the range
//     platforms: [{ platform, users }],
//     exams: [{ slug, name, chosenBy, testsSubmitted, testTakers }],
//     testKinds: [{ kind, tests }] }
//
// listPyqUsers({ from, to, q, exam, tested, sort, page, perPage }) — the
// students who signed up (deleted accounts left out). from/to are the days
// they joined between; tested: 'yes' | 'no'; sort: 'joined' | 'last_active' | 'tests':
//   { rows: [{ id, name, mobile, joinedAt, lastActiveOn, activeDays,
//              testsSubmitted, lastTestAt, platform, appVersion, exams: [name] }],
//     total, lastPage }
//
// The app's maintenance mode is kept on the PYQ app's server too, and switched
// from the Mobile App Settings page (needs appSettings.edit):
//   getPyqMaintenance() / setPyqMaintenance(enabled) → { enabled, updatedAt }
import { api, idempotent, newIdempotencyKey } from './api';

const BASE = '/admin/pyq-app';

export async function getPyqSummary({ from, to } = {}, { signal } = {}) {
  const { data } = await api.get(`${BASE}/summary`, { params: { from: from || undefined, to: to || undefined }, signal });
  return data?.data;
}

export async function listPyqUsers({ from, to, q, exam, tested, sort, page, perPage } = {}, { signal } = {}) {
  const { data } = await api.get(`${BASE}/users`, {
    signal,
    params: {
      from: from || undefined, to: to || undefined, q: q || undefined, exam: exam || undefined,
      tested: tested || undefined, sort: sort || undefined, page, perPage,
    },
  });
  return {
    rows: Array.isArray(data?.data) ? data.data : [],
    total: data?.meta?.total || 0,
    lastPage: Math.max(1, data?.meta?.last_page || 1),
  };
}

const maintenanceState = (data) => ({ enabled: data?.data?.enabled === true, updatedAt: data?.data?.updatedAt || null });

export async function getPyqMaintenance({ signal } = {}) {
  const { data } = await api.get(`${BASE}/maintenance`, { signal });
  return maintenanceState(data);
}

// Each switch has its own key: on, off and on again within seconds must not
// be answered with the first answer.
export async function setPyqMaintenance(enabled) {
  const { data } = await api.put(`${BASE}/maintenance`, { enabled: !!enabled }, idempotent(newIdempotencyKey()));
  return maintenanceState(data);
}
