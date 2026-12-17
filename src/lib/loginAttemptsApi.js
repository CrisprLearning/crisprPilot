// Student and parent accounts and their passcode logins (crispr-api
// app/Modules/LoginAttempt, /api/admin/login-attempts). The list needs
// loginAttempts.view; blocking and unblocking need loginAttempts.edit;
// Interceptor Mode is for super admins only. The list holds every account,
// and every number without one that asked for a passcode; a number's attempt
// is its current send cycle, not a history. A staff block signs the number
// out and refuses passcode and M-PIN logins until it is unblocked.
//
// A row:
//   { type: 'student' | 'parent',
//     id,                                  // the attempts row; null when the account never asked for a passcode
//     countryCode, mobile, registered,
//     account: { id, name, photo, candidateKey, relation, status } | null,
//     students: [{ id, name }]            // a parent's linked students
//     status: 'blocked' | 'pending' | 'expired' | 'signedIn' | 'reset' | 'none',
//     blockedBy: 'staff' | 'attempts' | null, unlocksAt,   // epoch seconds
//     sends, maxSends, wrongGuesses, lastSentAt, lastActivityAt, source,
//     interceptor: {                      // the account's latest Interceptor Mode, or null
//       state: 'armed' | 'used' | 'cancelled' | 'expired', code, reason,
//       enabledAt, enabledBy: { id, name }, expiresAt,
//       usedAt, usedSource, signedInAt, cancelledAt, cancelledBy } | null }
//
// Interceptor Mode: the next passcode the account requests is not sent to it
// and is `interceptor.code` (0000); after that one passcode it is off again,
// whether or not anyone signs in. Unused, it turns itself off at `expiresAt`.

import { api } from './api';

const BASE = '/admin/login-attempts';

// The minutes Interceptor Mode may stay on unused.
export const INTERCEPTOR_DURATIONS = [15, 30, 60, 120];

// status: '' | 'blocked' | 'intercepting'
// → { rows, total, lastPage, counts: { all, blocked, intercepting } }
export async function listLoginAttempts({ type, status, q, page, perPage }, config = {}) {
  const { data } = await api.get(BASE, {
    ...config,
    params: { type: type || undefined, status: status || undefined, q: q || undefined, page, perPage },
  });
  return {
    rows: Array.isArray(data?.data) ? data.data : [],
    total: data?.meta?.total || 0,
    lastPage: Math.max(1, data?.meta?.last_page || 1),
    counts: { all: 0, blocked: 0, intercepting: 0, ...(data?.meta?.counts || {}) },
  };
}

// All answer with the row after the change. A row without an attempts row
// (an account that never asked for a passcode) is blocked by its account.
export const blockLogin = (row) => api.post(`${BASE}/block`, row.id ? { type: row.type, id: row.id } : { type: row.type, accountId: row.account?.id })
  .then(({ data }) => data?.data);
export const unblockLogin = (type, id) => api.post(`${BASE}/unblock`, { type, id }).then(({ data }) => data?.data);

export const enableInterceptor = ({ type, accountId, reason, minutes }) => api.post(`${BASE}/interceptor`, { type, accountId, reason, minutes })
  .then(({ data }) => data?.data);
export const disableInterceptor = (type, accountId) => api.post(`${BASE}/interceptor/disable`, { type, accountId })
  .then(({ data }) => data?.data);
