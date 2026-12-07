import { api, idempotent } from './api';

// Scholarships: fee concessions given with an approval (crispr-api
// /api/admin/scholarships; see docs/SCHOLARSHIPS_API.md there).
//
//   - scholarships.view reads every request and the totals.
//   - scholarships.request asks for a concession on a student's fee order and
//     can revoke a request of their own while it is open.
//   - scholarships.approve manages the schemes. Deciding a request also needs
//     the user to be DESIGNATED (Roles & Permissions → Designated Users), and
//     is never done by whoever raised it. A concession at or above the
//     threshold in Settings needs a second, different approver.
//   - An approved concession is taken off the unpaid installments of the
//     order, the last one first. Reverting puts it back.
//
// Every amount is a whole number of PAISE (src/lib/money.js); a percentage is
// in hundredths of a percent (2500 = 25%); times are epoch seconds.
const BASE = '/admin/scholarships';

export const REASON_MAX = 500;

export const SCHOLARSHIP_STATUS_META = {
  pending: { label: 'Awaiting approval', pill: 'pending', icon: 'ti-time' },
  approved: { label: 'Awaiting second approver', pill: 'processing', icon: 'ti-user' },
  applied: { label: 'Applied', pill: 'refunded', icon: 'ti-check' },
  rejected: { label: 'Rejected', pill: 'rejected', icon: 'ti-close' },
  revoked: { label: 'Revoked', pill: 'revoked', icon: 'ti-back-left' },
  reverted: { label: 'Reverted', pill: 'revoked', icon: 'ti-reload' },
};
export const SCHOLARSHIP_STATUSES = Object.keys(SCHOLARSHIP_STATUS_META);
export function scholarshipStatusMeta(status) {
  return SCHOLARSHIP_STATUS_META[status] || { label: status || '—', pill: 'pending', icon: 'ti-time' };
}

/** 2500 → "25%", 1250 → "12.5%". */
export function formatPercent(hundredths) {
  const value = Number(hundredths) || 0;
  return `${(value / 100).toFixed(2).replace(/\.?0+$/, '')}%`;
}

/** "12.5" → 1250; null when it is not a percentage of at most two decimals between 0 and 100. */
export function percentInputToStored(text) {
  const trimmed = String(text ?? '').trim();
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(trimmed)) return null;
  const [whole, fraction = ''] = trimmed.split('.');
  const stored = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  return stored > 10000 ? null : stored;
}

export function storedPercentToInput(hundredths) {
  const value = Number(hundredths) || 0;
  return value ? (value / 100).toFixed(2).replace(/\.?0+$/, '') : '';
}

function listParams({ status, q, mine, schemeIds, batchIds, catalogIds, from, to, candidateId, orderNumber } = {}) {
  const params = {};
  if (status) params.status = status;
  if (q) params.q = q;
  if (mine) params.mine = 1;
  if (schemeIds?.length) params.schemeIds = schemeIds.join(',');
  if (batchIds?.length) params.batchIds = batchIds.join(',');
  if (catalogIds?.length) params.catalogIds = catalogIds.join(',');
  if (from) params.from = from;
  if (to) params.to = to;
  if (candidateId) params.candidateId = candidateId;
  if (orderNumber) params.orderNumber = orderNumber;
  return params;
}

// { rows, total, lastPage, counts, viewer: { id, canRequest, canApprove, isDesignated, canManageSchemes, canDesignate, secondApprovalThreshold }, filters: { batches, courses } }
export async function listScholarships(filters = {}, config) {
  const { page = 1, perPage = 20 } = filters;
  const { data } = await api.get(BASE, { ...(config || {}), params: { ...listParams(filters), page, perPage } });
  const meta = data?.meta || {};
  return {
    rows: Array.isArray(data?.data) ? data.data : [],
    total: Number(meta.total) || 0,
    lastPage: Number(meta.last_page) || 1,
    counts: meta.counts || {},
    viewer: meta.viewer || { id: '', canRequest: false, canApprove: false, isDesignated: false, canManageSchemes: false, canDesignate: false, secondApprovalThreshold: 0 },
    filters: meta.filters || { batches: [], courses: [] },
  };
}

// The concessions given under the same filters: { count, amount, byScheme, byBatch, byMonth }.
export async function scholarshipSummary(filters = {}, config) {
  const { data } = await api.get(`${BASE}/summary`, { ...(config || {}), params: listParams({ ...filters, status: '' }) });
  return data.data;
}

export async function exportScholarships(filters = {}) {
  const { data } = await api.get(`${BASE}/export`, { params: listParams(filters) });
  return Array.isArray(data?.data) ? data.data : [];
}

// One request, with how it was taken off the order (`allocations`).
export async function getScholarship(id, config) {
  const { data } = await api.get(`${BASE}/${encodeURIComponent(id)}`, config);
  return data.data;
}

export async function searchScholarshipStudents(q, config) {
  const { data } = await api.get(`${BASE}/students`, { ...(config || {}), params: { q } });
  return Array.isArray(data?.data) ? data.data : [];
}

// The student's fee orders: { id, orderNumber, itemTitle, subtotal, discount, total, paid, outstanding, openRequest }.
export async function scholarshipOrders(candidateId, config) {
  const { data } = await api.get(`${BASE}/orders`, { ...(config || {}), params: { candidateId } });
  return Array.isArray(data?.data) ? data.data : [];
}

// { amount, percent, base, cap, outstanding, max, exceedsCap, exceedsOutstanding, needsSecondApproval }
export async function quoteScholarship({ orderId, schemeId, valueType, value }, config) {
  const params = { orderId, valueType, value };
  if (schemeId) params.schemeId = schemeId;
  const { data } = await api.get(`${BASE}/quote`, { ...(config || {}), params });
  return data.data;
}

// Ask for a concession. `value` is minor units, or hundredths of a percent. `document` is an optional File.
export async function raiseScholarship({ orderId, schemeId, valueType, value, reason, document }, options = {}) {
  const form = new FormData();
  form.append('orderId', String(orderId));
  if (schemeId) form.append('schemeId', String(schemeId));
  form.append('valueType', valueType);
  form.append('value', String(value));
  form.append('reason', reason);
  if (document) form.append('document', document);
  const { data } = await api.post(BASE, form, idempotent(options.idempotencyKey));
  return data.data;
}

export async function revokeScholarship(id) {
  const { data } = await api.post(`${BASE}/${encodeURIComponent(id)}/revoke`, {});
  return data.data;
}

// Approve what was asked, or a lower `amount` (minor units).
export async function approveScholarship(id, { amount, note } = {}, options = {}) {
  const body = {};
  if (amount != null) body.amount = amount;
  if (note) body.note = note;
  const { data } = await api.post(`${BASE}/${encodeURIComponent(id)}/approve`, body, idempotent(options.idempotencyKey));
  return data.data;
}

export async function rejectScholarship(id, note, options = {}) {
  const { data } = await api.post(`${BASE}/${encodeURIComponent(id)}/reject`, { note }, idempotent(options.idempotencyKey));
  return data.data;
}

// Put an applied concession back on the order. `dueOn` is used only when a new installment has to be made.
export async function revertScholarship(id, { note, dueOn } = {}, options = {}) {
  const body = { note };
  if (dueOn) body.dueOn = dueOn;
  const { data } = await api.post(`${BASE}/${encodeURIComponent(id)}/revert`, body, idempotent(options.idempotencyKey));
  return data.data;
}

// [{ id, name, description, valueType, defaultValue, capPercent, capAmount, active, givenCount, givenAmount }]
export async function listSchemes(config) {
  const { data } = await api.get(`${BASE}/schemes`, config);
  return Array.isArray(data?.data) ? data.data : [];
}

export async function saveScheme(id, body, options = {}) {
  const { data } = id
    ? await api.put(`${BASE}/schemes/${encodeURIComponent(id)}`, body, idempotent(options.idempotencyKey))
    : await api.post(`${BASE}/schemes`, body, idempotent(options.idempotencyKey));
  return data.data;
}

export async function deleteScheme(id) {
  const { data } = await api.delete(`${BASE}/schemes/${encodeURIComponent(id)}`);
  return data.data;
}

// { approvers: [user], users: [user], canDesignate }
export async function getScholarshipApprovers(config) {
  const { data } = await api.get(`${BASE}/approvers`, config);
  return data.data;
}

export async function setScholarshipApprovers(userIds) {
  const { data } = await api.put(`${BASE}/approvers`, { userIds });
  return data.data;
}

// The threshold lives in Settings (group `scholarships`): changing it needs settings.edit.
export async function saveScholarshipSettings(values, options = {}) {
  const { data } = await api.put('/admin/settings/scholarships', values, idempotent(options.idempotencyKey));
  return data.data;
}
