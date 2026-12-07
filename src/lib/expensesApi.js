import { api, idempotent } from './api';

// Expenses, vendor bills, petty cash and the profit view (crispr-api,
// /api/admin/expenses; docs/EXPENSES_API.md). Reading needs expenses.view,
// writing expenses.manage, petty cash entries expenses.pettyCash.manage and
// the profit view expenses.profit.view.
//
// Every amount is an integer of the currency's minor unit, with the row's `currency` (src/lib/money.js). Dates are YYYY-MM-DD.
// `options.idempotencyKey` on a write is sent as the Idempotency-Key: one per
// open form, so a second click or a retry writes nothing twice (useSubmitOnce).
const BASE = '/admin/expenses';

// In minor units, the same limits the API checks.
export const EXPENSE_AMOUNT_MAX = 10000000000;
export const PETTY_CASH_AMOUNT_MAX = 100000000;
export const DESCRIPTION_MAX = 240;
export const REFERENCE_MAX = 80;
export const BILL_NUMBER_MAX = 60;
export const NOTE_MAX = 160;
export const CATEGORY_NAME_MAX = 60;
export const VENDOR_NAME_MAX = 120;
export const VENDOR_NOTE_MAX = 240;
export const BILL_FILE_MAX_BYTES = 10 * 1024 * 1024;
export const BILL_FILE_ACCEPT = '.pdf,.jpg,.jpeg,.png,.webp';
export const PROFIT_MAX_MONTHS = 24;

export const EXPENSE_STATUSES = [
  { value: 'paid', label: 'Paid', tone: 'refunded', icon: 'ti-check' },
  { value: 'partial', label: 'Part paid', tone: 'processing', icon: 'ti-pie-chart' },
  { value: 'unpaid', label: 'Unpaid', tone: 'pending', icon: 'ti-time' },
];

export function expenseStatusMeta(expense) {
  if (expense?.overdue) return { label: expense.status === 'partial' ? 'Part paid, overdue' : 'Overdue', tone: 'rejected', icon: 'ti-alert' };
  return EXPENSE_STATUSES.find((s) => s.value === expense?.status) || EXPENSE_STATUSES[2];
}

const clean = (params) => Object.fromEntries(Object.entries(params).filter(([, value]) => value !== '' && value !== null && value !== undefined));

// { today, categories: [{ id, name, active, isSystem, sortOrder, expenses }], vendors: [{ id, name, active }],
//   centers: [{ id, name, centerName, open }], batches: [{ id, name, locationId, active }], modes: [{ code, label, active }] }
export async function getExpenseOptions(config = {}) {
  const { data } = await api.get(`${BASE}/options`, config);
  const options = data?.data || {};
  return {
    today: options.today || '',
    categories: options.categories || [],
    vendors: options.vendors || [],
    centers: options.centers || [],
    batches: options.batches || [],
    modes: options.modes || [],
  };
}

// filters: { from, to, categoryIds, locationIds, vendorIds, batchIds, status, source, q, sort, direction }
// Resolves with { rows, total, lastPage, totals: { count, amount, gstAmount, amountPaid, balance, overdue } }.
export async function listExpenses(filters = {}, { page = 1, perPage = 20 } = {}, config = {}) {
  const { data } = await api.get(BASE, { ...config, params: clean({ ...filters, page, perPage }) });
  return {
    rows: data?.data || [],
    total: data?.meta?.total || 0,
    lastPage: data?.meta?.last_page || 1,
    totals: data?.meta?.totals || {},
  };
}

// Every expense the filters keep (at most 5000), oldest first: { rows, totals }.
export async function exportExpenses(filters = {}) {
  const { data } = await api.get(`${BASE}/export`, { params: clean(filters) });
  return { rows: data?.data || [], totals: data?.meta?.totals || {} };
}

// One expense with its `payments`.
export async function getExpense(id, config = {}) {
  const { data } = await api.get(`${BASE}/${id}`, config);
  return data.data;
}

// body: { expenseDate, categoryId, locationId, batchId, vendorId, description, amount, gstAmount, billNumber,
//         paid, paymentMode, paidOn, paymentReference, dueOn }
export async function createExpense(body, options = {}) {
  const { data } = await api.post(BASE, body, idempotent(options.idempotencyKey));
  return data.data;
}

export async function updateExpense(id, body, options = {}) {
  const { data } = await api.put(`${BASE}/${id}`, body, idempotent(options.idempotencyKey));
  return data.data;
}

export async function deleteExpense(id) {
  await api.delete(`${BASE}/${id}`);
}

// body: { amount, paidOn, mode, reference, note }. Leave `amount` out to pay the whole balance.
export async function payExpense(id, body, options = {}) {
  const { data } = await api.post(`${BASE}/${id}/payments`, body, idempotent(options.idempotencyKey));
  return data.data;
}

export async function removeExpensePayment(id, paymentId) {
  const { data } = await api.delete(`${BASE}/${id}/payments/${paymentId}`);
  return data.data;
}

export async function uploadExpenseBill(id, file) {
  const form = new FormData();
  form.append('bill', file);
  const { data } = await api.post(`${BASE}/${id}/bill`, form, { headers: { 'Content-Type': 'multipart/form-data' } });
  return data.data;
}

export async function removeExpenseBill(id) {
  const { data } = await api.delete(`${BASE}/${id}/bill`);
  return data.data;
}

// { today, totals: { vendors, billed, paid, outstanding, overdue },
//   rows: [{ id, name, gstin, countryCode, phone, paymentNote, active, bills, billed, paid, outstanding, openBills, overdue, overdueBills, nextDueOn }] }
export async function getVendors(config = {}) {
  const { data } = await api.get(`${BASE}/vendors`, config);
  const result = data?.data || {};
  return { today: result.today || '', totals: result.totals || {}, rows: result.rows || [] };
}

// body: { name, gstin, countryCode, phone, paymentNote, active }
export async function saveVendor(id, body, options = {}) {
  const { data } = id
    ? await api.put(`${BASE}/vendors/${id}`, body, idempotent(options.idempotencyKey))
    : await api.post(`${BASE}/vendors`, body, idempotent(options.idempotencyKey));
  return data.data;
}

export async function deleteVendor(id) {
  await api.delete(`${BASE}/vendors/${id}`);
}

// body: { name, active }
export async function saveCategory(id, body, options = {}) {
  const { data } = id
    ? await api.put(`${BASE}/categories/${id}`, body, idempotent(options.idempotencyKey))
    : await api.post(`${BASE}/categories`, body, idempotent(options.idempotencyKey));
  return data.data;
}

export async function deleteCategory(id) {
  await api.delete(`${BASE}/categories/${id}`);
}

// { today, totals: { balance, toppedUp, spent },
//   floats: [{ locationId, name, centerName, open, balance, toppedUp, spent, entries, lastEntryOn }] }
export async function getPettyCashFloats(config = {}) {
  const { data } = await api.get(`${BASE}/petty-cash`, config);
  const result = data?.data || {};
  return { today: result.today || '', totals: result.totals || {}, floats: result.floats || [] };
}

// { center, period, opening, closing, totals: { in, out, entries },
//   rows: [{ id, type, date, description, reference, amount, in, out, balance, expenseId, category, billUrl, recordedBy, recordedAt }],
//   days: [{ date, opening, in, out, closing, entries }], months: [{ month, opening, in, out, closing, entries }] }
export async function getPettyCashStatement(locationId, { from, to } = {}, config = {}) {
  const { data } = await api.get(`${BASE}/petty-cash/${locationId}/statement`, { ...config, params: clean({ from, to }) });
  return data.data;
}

// body: { type: 'TOPUP' | 'SPEND', locationId, entryDate, amount, reference, description, categoryId, batchId, vendorId, gstAmount, billNumber }
// Resolves with { entry, balance }. A spend the float cannot cover is refused
// with the code petty_cash_insufficient and the `balance` it found.
export async function addPettyCashEntry(body, options = {}) {
  const { data } = await api.post(`${BASE}/petty-cash/entries`, body, idempotent(options.idempotencyKey));
  return data.data;
}

export async function deletePettyCashEntry(id) {
  const { data } = await api.delete(`${BASE}/petty-cash/entries/${id}`);
  return data.data;
}

// from, to: 'YYYY-MM'. basis: 'incurred' (an expense counts in full on its date) or 'paid' (when it was paid).
// Resolves with { period, basis, totals, ordersBySource, byMonth, byCenter, byBatch, byCategory }.
export async function getProfit({ from, to, basis } = {}, config = {}) {
  const { data } = await api.get(`${BASE}/profit`, { ...config, params: clean({ from, to, basis }) });
  return data.data;
}
