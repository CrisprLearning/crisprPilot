// Student and parent passcode logins (crispr-api app/Modules/LoginAttempt,
// /api/admin/login-attempts). The list needs loginAttempts.view; blocking and
// unblocking need loginAttempts.edit. Each number has one row: its current
// send cycle, not a history. A staff block signs the number out and refuses
// passcode and M-PIN logins until it is unblocked.
//
// A row:
//   { type: 'student' | 'parent', id, countryCode, mobile, registered,
//     account: { id, name, photo, candidateKey, relation, status } | null,
//     students: [{ id, name }]            // a parent's linked students
//     status: 'blocked' | 'pending' | 'expired' | 'signedIn' | 'reset',
//     blockedBy: 'staff' | 'attempts' | null, unlocksAt,   // epoch seconds
//     sends, maxSends, wrongGuesses, lastSentAt, lastActivityAt, source }

import { api } from './api';

const BASE = '/admin/login-attempts';

// → { rows, total, lastPage, counts: { all, blocked } }
export async function listLoginAttempts({ type, status, q, page, perPage }, config = {}) {
  const { data } = await api.get(BASE, {
    ...config,
    params: { type: type || undefined, status: status || undefined, q: q || undefined, page, perPage },
  });
  return {
    rows: Array.isArray(data?.data) ? data.data : [],
    total: data?.meta?.total || 0,
    lastPage: Math.max(1, data?.meta?.last_page || 1),
    counts: data?.meta?.counts || { all: 0, blocked: 0 },
  };
}

// Both answer with the row after the change.
export const blockLogin = (type, id) => api.post(`${BASE}/block`, { type, id }).then(({ data }) => data?.data);
export const unblockLogin = (type, id) => api.post(`${BASE}/unblock`, { type, id }).then(({ data }) => data?.data);
