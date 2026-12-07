import { api, idempotent, newIdempotencyKey } from './api';

// Instructor payouts (crispr-api, /api/admin/instructor-payouts): a ledger per
// instructor of hours taught (WORK) and money paid out (PAYMENT). Seeing it
// needs payouts.view; recording hours, and editing or deleting them,
// payouts.manage. A payment is not recorded directly: a payout is INITIATED by
// anyone who opens the page and paid when a designated approver approves it
// (see the payout workflow at the end of this file). Editing or deleting a
// payment that was recorded by hand before needs payouts.pay. Amounts and the hourly rate are whole minor units
// with the row's `currency` (src/lib/money.js shows them and reads what staff type in major units).
const BASE = '/admin/instructor-payouts';

export const PAYMENT_METHODS = ['Bank Transfer', 'UPI', 'Cash', 'Cheque', 'Net banking', 'Card'];
export const DESCRIPTION_MAX = 200;
export const REFERENCE_MAX = 80;
export const HOURS_MAX = 999.99;
// In minor units (10,00,000.00 of the institute's currency an hour).
export const RATE_MAX = 100000000;

// An instructor row is
//   { id, name, expertSubject, countryCode, mobile, email, status, totalEarned, totalPaid, balanceDue }.
// Resolves with { items, page, size, total, lastPage, summary }, where summary
// ({ instructors, instructorsWithDue, totalEarned, totalPaid, balanceDue })
// covers every instructor, whatever the search.
export async function listInstructorPayouts({ page = 1, size = 20, searchKey = '' } = {}, config) {
  const params = { page, size };
  if (searchKey) params.searchKey = searchKey;
  const { data } = await api.get(BASE, { ...config, params });
  return {
    items: data.data,
    page: data.meta.page,
    size: data.meta.per_page,
    total: data.meta.total,
    lastPage: data.meta.last_page,
    summary: data.meta.summary,
  };
}

// One instructor's ledger, newest first unless order is 'asc'. An entry is
//   { id, instructorId, type: 'WORK' | 'PAYMENT', entryDate: 'YYYY-MM-DD', description,
//     hours, hourlyRate, amount, paymentMethod, paymentReference,
//     status: 'settled' | 'partial' | 'unpaid' | null, settledAmount, balanceAfter,
//     createdAt, lastUpdatedAt }.
// Resolves with { instructor, entries, page, size, total, lastPage }.
export async function getInstructorLedger(instructorId, { page = 1, size = 20, order = 'desc' } = {}, config) {
  const { data } = await api.get(`${BASE}/${instructorId}/ledger`, { ...config, params: { page, size, order } });
  return {
    instructor: data.data.instructor,
    entries: data.data.entries,
    page: data.meta.page,
    size: data.meta.per_page,
    total: data.meta.total,
    lastPage: data.meta.last_page,
  };
}

// The four writes resolve with the instructor's new totals; all but the
// delete also with the entry: { entry, instructor }.

// `options.idempotencyKey` is sent as the Idempotency-Key: one per open
// form, so a second click or a retry adds the entry once (see useSubmitOnce).
export async function recordInstructorWork(instructorId, { description, hours, hourlyRate, entryDate }, options = {}) {
  const { data } = await api.post(`${BASE}/${instructorId}/work`, { description, hours, hourlyRate, entryDate }, idempotent(options.idempotencyKey));
  return data.data;
}

// `fields` are those of recording hours for a WORK entry and of recording a
// payment for a PAYMENT entry.
export async function updatePayoutEntry(entryId, fields) {
  const { data } = await api.put(`${BASE}/entries/${entryId}`, fields);
  return data.data;
}

export async function deletePayoutEntry(entryId) {
  const { data } = await api.delete(`${BASE}/entries/${entryId}`);
  return data.data;
}

// ── Payout workflow: bank account, penny drop, initiate, approve ─────────────
//
//   - An instructor is paid into ONE bank account, kept in Instructor Portfolio. It is never
//     edited: it is deleted and added again. It must be VERIFIED by a penny drop (the gateway
//     sends a token deposit to it) before a payout can be initiated. The account number is never sent back
//     whole: `accountNumberMasked` / `accountLast4`.
//   - Anyone who can open Instructor Payouts initiates a payout (all or part of the balance due).
//   - A DESIGNATED payout approver (a list of its own, apart from the refund approvers) approves
//     or rejects it, never one they initiated. Approving pays it through RazorpayX into the
//     verified account, or records a payment already made by other means.

export const PAYOUT_NOTE_MAX = 240;

export const BANK_STATUS_META = {
  unverified: { label: 'Not verified', tone: 'pending', icon: 'ti-time' },
  verifying: { label: 'Verifying', tone: 'processing', icon: 'ti-reload' },
  verified: { label: 'Verified', tone: 'refunded', icon: 'ti-check' },
  failed: { label: 'Verification failed', tone: 'rejected', icon: 'ti-close' },
};
export function bankStatusMeta(status) {
  return BANK_STATUS_META[status] || { label: 'No bank account', tone: 'revoked', icon: 'ti-info-alt' };
}

export const PAYOUT_STATUS_META = {
  pending: { label: 'Awaiting approval', tone: 'pending', icon: 'ti-time' },
  processing: { label: 'Processing at gateway', tone: 'processing', icon: 'ti-reload' },
  paid: { label: 'Paid', tone: 'refunded', icon: 'ti-check' },
  rejected: { label: 'Rejected', tone: 'rejected', icon: 'ti-close' },
  revoked: { label: 'Revoked', tone: 'revoked', icon: 'ti-back-left' },
};
export const PAYOUT_STATUSES = Object.keys(PAYOUT_STATUS_META);
export function payoutStatusMeta(status) {
  return PAYOUT_STATUS_META[status] || { label: status || '—', tone: 'pending', icon: 'ti-time' };
}

// { bankAccount: { id, accountHolderName, accountNumberMasked, accountLast4, ifsc, bankName, status,
//   registeredName, nameMatchScore, verificationError, verifiedAt, createdAt } | null,
//   gateway: { name, label, configured } }
export async function getInstructorBankAccount(instructorId, config) {
  const { data } = await api.get(`${BASE}/${instructorId}/bank-account`, config);
  return data.data;
}

export async function addInstructorBankAccount(instructorId, { accountHolderName, accountNumber, confirmAccountNumber, ifsc }) {
  const { data } = await api.post(`${BASE}/${instructorId}/bank-account`, { accountHolderName, accountNumber, confirmAccountNumber, ifsc });
  return data.data;
}

// Penny drop. Answers the account `verified`, `failed`, or `verifying` (call again to ask the gateway).
export async function verifyInstructorBankAccount(instructorId) {
  // Each press asks the gateway afresh: its own key, so it is never answered with the last press's answer.
  const { data } = await api.post(`${BASE}/${instructorId}/bank-account/verify`, {}, idempotent(newIdempotencyKey()));
  return data.data;
}

export async function deleteInstructorBankAccount(instructorId) {
  const { data } = await api.delete(`${BASE}/${instructorId}/bank-account`);
  return data.data;
}

// { rows, total, lastPage, counts, viewer: { id, canApprove, canDesignate }, paymentMethods }
export async function listPayoutRequests({ status, q, mine, page = 1, perPage = 20 } = {}, config) {
  const params = { page, perPage };
  if (status) params.status = status;
  if (q) params.q = q;
  if (mine) params.mine = 1;
  const { data } = await api.get(`${BASE}/requests`, { ...(config || {}), params });
  const meta = data?.meta || {};
  return {
    rows: Array.isArray(data?.data) ? data.data : [],
    total: Number(meta.total) || 0,
    lastPage: Number(meta.last_page) || 1,
    counts: meta.counts || {},
    viewer: meta.viewer || { id: '', canApprove: false, canDesignate: false },
    paymentMethods: Array.isArray(meta.paymentMethods) ? meta.paymentMethods : PAYMENT_METHODS,
  };
}

// Refused with bank_account_not_verified, payout_request_open or payout_exceeds_balance.
export async function initiatePayout(instructorId, { amount, note }, options = {}) {
  const { data } = await api.post(`${BASE}/${instructorId}/requests`, { amount, note: note || null }, idempotent(options.idempotencyKey));
  return data.data;
}

// `via` 'gateway' (the default: paid through RazorpayX) or 'record' (already paid: paymentMethod, paymentReference).
export async function approvePayout(id, { via, paymentMethod, paymentReference, note } = {}, options = {}) {
  const body = {};
  if (via) body.via = via;
  if (paymentMethod) body.paymentMethod = paymentMethod;
  if (paymentReference) body.paymentReference = paymentReference;
  if (note) body.note = note;
  const { data } = await api.post(`${BASE}/requests/${id}/approve`, body, idempotent(options.idempotencyKey));
  return data.data;
}

export async function rejectPayout(id, note, options = {}) {
  const { data } = await api.post(`${BASE}/requests/${id}/reject`, { note }, idempotent(options.idempotencyKey));
  return data.data;
}

export async function revokePayout(id) {
  const { data } = await api.post(`${BASE}/requests/${id}/revoke`, {});
  return data.data;
}

export async function checkPayout(id) {
  const { data } = await api.post(`${BASE}/requests/${id}/check`, {}, idempotent(newIdempotencyKey()));
  return data.data;
}

// { approvers, users, canDesignate }, as the refund approvers (src/lib/refundsApi.js).
export async function getPayoutApprovers(config) {
  const { data } = await api.get(`${BASE}/approvers`, config);
  return data.data;
}

export async function setPayoutApprovers(userIds) {
  const { data } = await api.put(`${BASE}/approvers`, { userIds });
  return data.data;
}
