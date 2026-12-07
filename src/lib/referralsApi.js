import { api, idempotent, newIdempotencyKey } from './api';

// Referrals: who referred which lead, and the reward owed for it (crispr-api
// /api/admin/referrals; see docs/REFERRALS_API.md there).
//
//   - referrals.view reads the referrals, the rewards owed and the referrers.
//   - referrals.manage records who referred a lead, cancels, reopens and
//     removes a referral, and gives out referral codes.
//   - referrals.rewards.pay records that a reward was given. Nothing is sent:
//     cash, a transfer and a voucher are noted, and a fee credit is taken off
//     a fee order of the referrer as a concession.
//
// The status of an open referral is worked out by the API from what the
// referred student paid and kept, against the rule in Settings (group
// `referrals`). Every amount is a whole number of PAISE; times are epoch seconds.
const BASE = '/admin/referrals';

export const NOTE_MAX = 240;

export const REFERRAL_STATUS_META = {
  referred: { label: 'Referred', pill: 'pending', icon: 'ti-share' },
  joined: { label: 'Joined', pill: 'processing', icon: 'ti-user' },
  eligible: { label: 'Reward owed', pill: 'pending', icon: 'ti-gift' },
  paid: { label: 'Reward paid', pill: 'refunded', icon: 'ti-check' },
  cancelled: { label: 'Cancelled', pill: 'revoked', icon: 'ti-close' },
};
export const REFERRAL_STATUSES = Object.keys(REFERRAL_STATUS_META);
export function referralStatusMeta(status) {
  return REFERRAL_STATUS_META[status] || { label: status || '—', pill: 'pending', icon: 'ti-time' };
}

export const REFERRER_TYPES = [
  { value: 'student', label: 'Student' },
  { value: 'alumnus', label: 'Alumnus' },
  { value: 'parent', label: 'Parent' },
  { value: 'staff', label: 'Staff' },
  { value: 'external', label: 'Outside person' },
];
export function referrerTypeLabel(type) {
  return REFERRER_TYPES.find((entry) => entry.value === type)?.label || type || '—';
}

export const REWARD_TYPES = [
  { value: 'cash', label: 'Cash or bank transfer' },
  { value: 'fee_credit', label: 'Fee credit' },
  { value: 'voucher', label: 'Voucher' },
];
export function rewardTypeLabel(type) {
  return REWARD_TYPES.find((entry) => entry.value === type)?.label || type || '—';
}

function listParams({ status, q, referrerType, referrerKey, from, to } = {}) {
  const params = {};
  if (status) params.status = status;
  if (q) params.q = q;
  if (referrerType) params.referrerType = referrerType;
  if (referrerKey) params.referrerKey = referrerKey;
  if (from) params.from = from;
  if (to) params.to = to;
  return params;
}

// { rows, total, lastPage, counts, viewer: { canManage, canPay }, rules, paymentModes: [{ code, label }] }
export async function listReferrals(filters = {}, config) {
  const { page = 1, perPage = 20 } = filters;
  const { data } = await api.get(BASE, { ...(config || {}), params: { ...listParams(filters), page, perPage } });
  const meta = data?.meta || {};
  return {
    rows: Array.isArray(data?.data) ? data.data : [],
    total: Number(meta.total) || 0,
    lastPage: Number(meta.last_page) || 1,
    counts: meta.counts || {},
    viewer: meta.viewer || { canManage: false, canPay: false },
    rules: meta.rules || null,
    paymentModes: Array.isArray(meta.paymentModes) ? meta.paymentModes : [],
  };
}

// { count, amount, referrers: [{ referrer, count, amount, referrals: [referral] }] }
export async function rewardsOwed(config) {
  const { data } = await api.get(`${BASE}/owed`, config);
  return data.data;
}

// [{ rank, referrer, code, referred, joined, eligible, paid, cancelled, owedAmount, paidAmount, lastReferredAt }]
export async function listReferrers(config) {
  const { data } = await api.get(`${BASE}/referrers`, config);
  return Array.isArray(data?.data) ? data.data : [];
}

export async function exportReferrals(filters = {}) {
  const { data } = await api.get(`${BASE}/export`, { params: listParams(filters) });
  return Array.isArray(data?.data) ? data.data : [];
}

// The referral of a lead, or null.
export async function referralOfLead(leadId, config) {
  const { data } = await api.get(`${BASE}/lead/${encodeURIComponent(leadId)}`, config);
  return data?.data?.referral || null;
}

// [{ type, refId, name, mobile, detail }]
export async function searchReferrers(type, q, config) {
  const { data } = await api.get(`${BASE}/search/referrers`, { ...(config || {}), params: { type, q } });
  return Array.isArray(data?.data) ? data.data : [];
}

// [{ id, name, phone, status, referralId }]
export async function searchReferralLeads(q, config) {
  const { data } = await api.get(`${BASE}/search/leads`, { ...(config || {}), params: { q } });
  return Array.isArray(data?.data) ? data.data : [];
}

// Record who referred a lead, or change it: { referrerType, referrerRefId | referrerName + referrerMobile, note } or { code }.
export async function saveLeadReferral(leadId, body, options = {}) {
  const { data } = await api.put(`${BASE}/lead/${encodeURIComponent(leadId)}`, body, idempotent(options.idempotencyKey));
  return data.data;
}

export async function deleteReferral(id) {
  const { data } = await api.delete(`${BASE}/${encodeURIComponent(id)}`);
  return data.data;
}

export async function cancelReferral(id, reason, options = {}) {
  const { data } = await api.post(`${BASE}/${encodeURIComponent(id)}/cancel`, { reason }, idempotent(options.idempotencyKey));
  return data.data;
}

export async function reopenReferral(id) {
  // Each press works the status out afresh: its own key, so it is never answered with the last press's answer.
  const { data } = await api.post(`${BASE}/${encodeURIComponent(id)}/reopen`, {}, idempotent(newIdempotencyKey()));
  return data.data;
}

// Work the statuses out now: { checked, changed }.
export async function refreshReferralStatuses() {
  const { data } = await api.post(`${BASE}/evaluate`, {}, idempotent(newIdempotencyKey()));
  return data.data;
}

// The referral code of a person, made on first asking: { code, referrer }.
export async function referralCodeFor(body) {
  const { data } = await api.post(`${BASE}/codes`, body, idempotent(newIdempotencyKey()));
  return data.data;
}

// The fee orders a reward could be credited to.
export async function referralCreditOrders(id, config) {
  const { data } = await api.get(`${BASE}/${encodeURIComponent(id)}/credit-orders`, config);
  return Array.isArray(data?.data) ? data.data : [];
}

// { type: 'cash' | 'fee_credit' | 'voucher', mode, reference, paidOn, note, orderId }
export async function payReferralReward(id, body, options = {}) {
  const { data } = await api.post(`${BASE}/${encodeURIComponent(id)}/pay`, body, idempotent(options.idempotencyKey));
  return data.data;
}

// The reward rules live in Settings (group `referrals`): changing them needs settings.edit.
export async function saveReferralRules(values, options = {}) {
  const { data } = await api.put('/admin/settings/referrals', values, idempotent(options.idempotencyKey));
  return data.data;
}
