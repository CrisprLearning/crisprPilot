import { api, idempotent } from './api';

// Instructor payouts (crispr-api, /api/admin/instructor-payouts): a ledger per
// instructor of hours taught (WORK) and money paid out (PAYMENT). Seeing it
// needs payouts.view; recording hours, and editing or deleting them,
// payouts.manage; recording a payment, and editing or deleting one,
// payouts.pay. Amounts and the hourly rate are whole paise
// (src/lib/money.js shows them and reads what staff type in rupees).
const BASE = '/admin/instructor-payouts';

export const PAYMENT_METHODS = ['Bank Transfer', 'UPI', 'Cash', 'Cheque', 'Net banking', 'Card'];
export const DESCRIPTION_MAX = 200;
export const REFERENCE_MAX = 80;
export const HOURS_MAX = 999.99;
// In paise (₹10,00,000.00 an hour).
export const RATE_MAX = 100000000;

// An instructor row is
//   { id, name, expertSubject, mobile, email, status, totalEarned, totalPaid, balanceDue }.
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

// `options.idempotencyKey` (here and on a payment) is sent as the Idempotency-Key: one per open
// form, so a second click or a retry adds the entry once (see useSubmitOnce).
export async function recordInstructorWork(instructorId, { description, hours, hourlyRate, entryDate }, options = {}) {
  const { data } = await api.post(`${BASE}/${instructorId}/work`, { description, hours, hourlyRate, entryDate }, idempotent(options.idempotencyKey));
  return data.data;
}

// Refused with code payout_exceeds_balance when the amount is above the balance due.
export async function recordInstructorPayment(instructorId, { amount, paymentMethod, paymentReference, description, entryDate }, options = {}) {
  const { data } = await api.post(`${BASE}/${instructorId}/payments`, { amount, paymentMethod, paymentReference, description, entryDate }, idempotent(options.idempotencyKey));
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
