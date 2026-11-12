import { api } from './api';

// The hostel fee ledger (crispr-api, /api/admin/hostel-fee). Seeing it needs
// hostelFee.view, recording a payment hostelFee.payments.record, and issuing
// the monthly invoices hostelFee.invoices.issue.
const BASE = '/admin/hostel-fee';

export const PAYMENT_MODES = ['Cash', 'UPI', 'Bank Transfer', 'Net banking', 'Card', 'Cheque'];
export const RECEIPT_MAX = 40;
export const NOTE_MAX = 160;

// How far from the current month invoices can be issued (the API allows more
// months back; the picker offers these).
export const ISSUE_MONTHS_BACK = 2;
export const ISSUE_MONTHS_AHEAD = 3;
export const DUE_WITHIN_DAYS = 90;

// { today, months: ['YYYY-MM'], residences: [{ id, name }],
//   hostels: [{ id, name, mappedStudents }],
//   students: [{ candidateId, name, residenceId, residenceName, roomType, doj, deposit: [invoice], months: { 'YYYY-MM': [invoice] } }] }
// An invoice is { id, type, month, amount, amountPaid, dueOn, paidOn, status, mode, receiptNo, note, updatedBy, updatedAt }.
export async function getHostelFeeLedger() {
  const { data } = await api.get(`${BASE}/ledger`);
  const ledger = data?.data || {};
  return {
    today: ledger.today || '',
    months: ledger.months || [],
    residences: ledger.residences || [],
    hostels: ledger.hostels || [],
    students: ledger.students || [],
  };
}

// Resolves with the updated invoice.
export async function recordHostelFeePayment({ id, amount, paidOn, mode, receiptNo, note }) {
  const { data } = await api.post(`${BASE}/payments`, { id, amount, paidOn, mode, receiptNo, note });
  return data.data;
}

// The students mapped to a hostel and what each would be invoiced for the month:
// { residenceId, residenceName, month, cautionDeposit,
//   students: [{ candidateId, name, house, type, rent, invoice: null | { id, amount, status } }] }
// `rent` is the monthly fee of the student's house (0 when it has none) and
// `invoice` the rent invoice they already have for the month.
export async function previewHostelFeeIssue({ residenceId, month }, config) {
  const { data } = await api.get(`${BASE}/issue-preview`, { ...config, params: { residenceId, month } });
  return { ...data.data, students: data.data?.students || [] };
}

// students: [{ candidateId, additional }]. Resolves with
// { residenceId, residenceName, month, dueOn, created, additional, skipped, total }.
export async function issueHostelFeeInvoices({ residenceId, month, dueOn, students }) {
  const { data } = await api.post(`${BASE}/issue`, { residenceId, month, dueOn, students });
  return data.data;
}
