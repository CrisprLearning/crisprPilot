import { api, idempotent } from './api';

// The hostel fee ledger (crispr-api, /api/admin/hostel-fee). Seeing it needs
// hostelFee.view, recording a payment hostelFee.payments.record, and issuing
// the monthly invoices hostelFee.invoices.issue. A class teacher holds
// hostelFee.own.view instead: the month of their own class (getClassHostelFees)
// and the statement of one of its students, nothing else.
//
// A payment a parent made online from the parents portal is an ordinary
// payment whose mode is the gateway's name (Razorpay, Zoho Payments) and
// whose receiptNo is the gateway's payment id.
const BASE = '/admin/hostel-fee';

// How a hostel fee can be paid is NOT listed here: the modes on offer are the ones switched on in
// Settings → Payments (src/lib/paymentModes.js: useHostelFeeModes). The API checks the same list
// and sends its codes as `ledger.modes`.
// In minor units (10,00,000.00 of the institute's currency), like every amount of this API.
export const CUSTOM_INVOICE_MAX = 100000000;
export const RECEIPT_MAX = 40;
export const NOTE_MAX = 160;

// How far from the current month invoices can be issued (the API allows more
// months back; the picker offers these).
export const ISSUE_MONTHS_BACK = 2;
export const ISSUE_MONTHS_AHEAD = 3;
export const DUE_WITHIN_DAYS = 90;

// { today, modes: ['Cash', 'UPI'], months: ['YYYY-MM'], residences: [{ id, name }],
//   hostels: [{ id, name, mappedStudents }],
//   students: [{ candidateId, name, residenceId, residenceName, house, roomType, doj, deposit: [invoice], months: { 'YYYY-MM': [invoice] } }] }
// An invoice is { id, type, month, amount, amountPaid, breakdown: [{ label, amount }], dueOn, paidOn, status, mode, receiptNo, note, updatedBy, updatedAt }.
// A month's cell is the rent invoice (type RENT) plus any custom ones (OTHER).
export async function getHostelFeeLedger() {
  const { data } = await api.get(`${BASE}/ledger`);
  const ledger = data?.data || {};
  return {
    today: ledger.today || '',
    modes: ledger.modes || [],
    months: ledger.months || [],
    residences: ledger.residences || [],
    hostels: ledger.hostels || [],
    students: ledger.students || [],
  };
}

// Resolves with the updated invoice.
// `options.idempotencyKey` (here and on the three writes below) is sent as the Idempotency-Key:
// one per open form, so a second click or a retry writes nothing twice (see useSubmitOnce).
export async function recordHostelFeePayment({ id, amount, paidOn, mode, receiptNo, note }, options = {}) {
  const { data } = await api.post(`${BASE}/payments`, { id, amount, paidOn, mode, receiptNo, note }, idempotent(options.idempotencyKey));
  return data.data;
}

// Marks several invoices of one student paid in full together (a month's
// cell). Resolves with { paid, amount, invoices: [the updated invoices] }.
export async function recordHostelFeePayments({ ids, paidOn, mode, receiptNo, note }, options = {}) {
  const { data } = await api.post(`${BASE}/payments/bulk`, { ids, paidOn, mode, receiptNo, note }, idempotent(options.idempotencyKey));
  return data.data;
}

// The students mapped to a hostel and what each would be invoiced for the month:
// { residenceId, residenceName, month, cautionDeposit, monthlyCharges: [{ label, amount }],
//   students: [{ candidateId, name, house, type, rent, charges, amount, invoice: null | { id, amount, status } }] }
// `rent` is the monthly fee of the student's house (0 when it has none),
// `charges` the hostel's set charges (a mess fee, say), `amount` the two, and
// `invoice` the rent invoice they already have for the month.
export async function previewHostelFeeIssue({ residenceId, month }, config) {
  const { data } = await api.get(`${BASE}/issue-preview`, { ...config, params: { residenceId, month } });
  return { ...data.data, students: data.data?.students || [] };
}

// students: [{ candidateId, additional }]. Resolves with
// { residenceId, residenceName, month, dueOn, created, additional, skipped, total }.
export async function issueHostelFeeInvoices({ residenceId, month, dueOn, students }, options = {}) {
  const { data } = await api.post(`${BASE}/issue`, { residenceId, month, dueOn, students }, idempotent(options.idempotencyKey));
  return data.data;
}

// One invoice for one student of a hostel: type 'OTHER' for an extra service
// (description required) or 'DEPOSIT' for the caution deposit. Resolves with
// the invoice.
export async function createCustomHostelInvoice({ residenceId, candidateId, type, month, dueOn, amount, description }, options = {}) {
  const { data } = await api.post(`${BASE}/custom-invoice`, { residenceId, candidateId, type, month, dueOn, amount, description }, idempotent(options.idempotencyKey));
  return data.data;
}

// Everything one student was invoiced and has paid, newest first:
// { today, candidateId, name, hostel: null | { residenceId, residenceName, house, allottedOn, cautionDeposit },
//   totals: { invoiced, paid, balance, overdue, depositInvoiced, depositPaid },
//   invoices: [invoice + { title, balance, residenceName }],
//   payments: [{ id, invoiceId, title, amount, paidOn, mode, receiptNo, note }] }
export async function getHostelFeeStatement(candidateId, config) {
  const { data } = await api.get(`${BASE}/students/${candidateId}`, config);
  return data.data;
}

// A hostel's month, per student:
// { today, residence: { id, name }, month, totals: { students, invoiced, due, paid, balance, onTime, late, partPaid, unpaid },
//   rows: [{ candidateId, name, house, invoices, due, paid, balance, status, dueOn, lastPaidOn, modes, timing, paidOnTime }] }
// status is paid | pending | overdue | not_invoiced. timing says how they paid:
// on_time | late | part_paid | unpaid | not_invoiced; paidOnTime is true / false
// once paid in full, null until then.
export async function getHostelMonthlyReport({ residenceId, month }, config) {
  const { data } = await api.get(`${BASE}/reports/monthly`, { ...config, params: { residenceId, month } });
  return data.data;
}

// A class's month, for its class teacher (hostelFee.own.view) or anyone with
// hostelFee.view: { today, month, batches: [{ id, name }], batch: null | { id, name },
// totals (as the monthly report's), rows: [monthly report row + { residenceId, residenceName }] }.
// `batches` are the batches the reader may choose; with no batchId the first is reported.
export async function getClassHostelFees({ batchId, month }, config) {
  const { data } = await api.get(`${BASE}/reports/class`, { ...config, params: { batchId: batchId || undefined, month } });
  return data.data;
}

// The payments received between two days (the same day for one day's
// collection), for all hostels or one:
// { period: { from, to }, residence, totals: { records, amount },
//   byDay: [{ date, payments, amount }], byMode, byResidence, byType,
//   rows: [{ id, invoiceId, candidateId, name, residence, type, month, title, amount, paidOn, mode, receiptNo, note, recordedBy }] }
export async function getHostelPaymentsReport({ from, to, residenceId }, config) {
  const { data } = await api.get(`${BASE}/reports/payments`, { ...config, params: { from, to, residenceId: residenceId || undefined } });
  return data.data;
}
