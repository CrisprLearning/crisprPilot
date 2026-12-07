import { api, idempotent } from './api';

// Settlement reconciliation and the GST register (crispr-api,
// /api/admin/reconciliation; docs/RECONCILIATION_API.md). Reading needs
// reconciliation.view, every write reconciliation.manage, and the GST
// register gst.export.
//
// Every amount is an integer of the currency's minor unit, with the row's `currency` beside it (src/lib/money.js). Dates are YYYY-MM-DD.
// `options.idempotencyKey` on a write is sent as the Idempotency-Key: one per
// open form, so a second click or a retry writes nothing twice (useSubmitOnce).
const BASE = '/admin/reconciliation';

export const REASON_MAX = 240;
export const BANK_NOTE_MAX = 160;
export const FILE_ACCEPT = '.csv,.xlsx';
export const FILE_MAX_BYTES = 5 * 1024 * 1024;

export const MATCH_STATUSES = {
  matched: { label: 'Matched', tone: 'refunded', icon: 'ti-check' },
  amount_mismatch: { label: 'Amount mismatch', tone: 'rejected', icon: 'ti-alert' },
  not_in_portal: { label: 'Not in portal', tone: 'rejected', icon: 'ti-help' },
  refund_mismatch: { label: 'Refund mismatch', tone: 'rejected', icon: 'ti-back-left' },
  duplicate: { label: 'Duplicate', tone: 'pending', icon: 'ti-layers' },
  not_applicable: { label: 'Adjustment', tone: 'revoked', icon: 'ti-minus' },
};

export const ISSUE_TYPE_OPTIONS = [
  { value: '', label: 'All Issue Types' },
  { value: 'amount_mismatch', label: 'Amount mismatch' },
  { value: 'not_in_portal', label: 'In settlement, not in portal' },
  { value: 'refund_mismatch', label: 'Refund mismatch' },
  { value: 'duplicate', label: 'Duplicate' },
];

export const STATE_META = {
  open: { label: 'Open', tone: 'pending', icon: 'ti-time' },
  resolved: { label: 'Resolved', tone: 'refunded', icon: 'ti-check' },
  ignored: { label: 'Ignored', tone: 'revoked', icon: 'ti-na' },
  ok: { label: 'OK', tone: 'refunded', icon: 'ti-check' },
};

// What each field of an uploaded report holds, in the order the mapping form lists them.
export const UPLOAD_FIELDS = [
  { key: 'settlementId', label: 'Settlement or payout id', need: 'one' },
  { key: 'utr', label: 'UTR (bank reference)', need: 'one' },
  { key: 'settledOn', label: 'Settlement date' },
  { key: 'type', label: 'Type (payment, refund)' },
  { key: 'entityId', label: 'Payment or refund id', need: 'yes' },
  { key: 'paymentId', label: 'Payment id of a refund' },
  { key: 'amount', label: 'Amount', need: 'yes' },
  { key: 'fee', label: 'Gateway fee' },
  { key: 'tax', label: 'GST on the fee' },
  { key: 'credit', label: 'Credit' },
  { key: 'debit', label: 'Debit' },
  { key: 'net', label: 'Net amount' },
  { key: 'method', label: 'Payment method' },
  { key: 'transactedAt', label: 'Transaction date' },
  { key: 'orderId', label: 'Gateway order id' },
  { key: 'description', label: 'Description' },
];

const clean = (params) => Object.fromEntries(Object.entries(params).filter(([, value]) => value !== '' && value !== null && value !== undefined));

const paged = (data) => ({
  rows: data?.data || [],
  total: data?.meta?.total ?? 0,
  lastPage: data?.meta?.lastPage ?? 1,
  meta: data?.meta || {},
});

// { today, gateways: [{ name, label, canFetch, configured }], settings: { unsettledAfterDays, autoFetch, since },
//   presets: [{ key, label, gateway, amountUnit, feeIncludesTax, note }], maxFetchDays, centers: [{ id, name }] }
export async function getReconciliationOptions(config = {}) {
  const { data } = await api.get(`${BASE}/options`, config);
  const options = data?.data || {};
  return {
    today: options.today || '',
    gateways: options.gateways || [],
    settings: options.settings || { unsettledAfterDays: 3, autoFetch: true, since: '' },
    presets: options.presets || [],
    maxFetchDays: options.maxFetchDays || 31,
    centers: options.centers || [],
  };
}

// Filters: from, to, gateway, bank (credited | pending), issues (open), q.
export async function listSettlements(filters, page, perPage, config = {}) {
  const { data } = await api.get(`${BASE}/settlements`, { ...config, params: clean({ ...filters, page, perPage }) });
  return paged(data);
}

export async function exportSettlements(filters) {
  const { data } = await api.get(`${BASE}/settlements/export`, { params: clean(filters) });
  return { rows: data?.data || [], totals: data?.meta?.totals || {} };
}

// The settlement with its lines and its audit trail.
export async function getSettlement(id, config = {}) {
  const { data } = await api.get(`${BASE}/settlements/${id}`, config);
  return data.data;
}

export async function fetchSettlements(body, options = {}) {
  const { data } = await api.post(`${BASE}/settlements/fetch`, body, idempotent(options.idempotencyKey));
  return data.data;
}

// { fileName, headers, rowCount, sample: [{ column: value }], suggestions: { presetKey: { field: column | null } } }
export async function previewSettlementFile(file) {
  const form = new FormData();
  form.append('file', file);
  const { data } = await api.post(`${BASE}/settlements/upload/preview`, form, { headers: { 'Content-Type': 'multipart/form-data' } });
  return data.data;
}

export async function uploadSettlementFile(file, { gateway, mapping, amountUnit, feeIncludesTax, settledOn }, options = {}) {
  const form = new FormData();
  form.append('file', file);
  form.append('gateway', gateway);
  form.append('mapping', JSON.stringify(mapping));
  form.append('amountUnit', amountUnit);
  form.append('feeIncludesTax', feeIncludesTax ? '1' : '0');
  if (settledOn) form.append('settledOn', settledOn);
  const { data } = await api.post(`${BASE}/settlements/upload`, form, idempotent(options.idempotencyKey, { headers: { 'Content-Type': 'multipart/form-data' } }));
  return data.data;
}

export async function rematchSettlements(body = {}, options = {}) {
  const { data } = await api.post(`${BASE}/settlements/rematch`, clean(body), idempotent(options.idempotencyKey));
  return data.data;
}

// { credited, creditedOn?, note? }
export async function setBankCredit(id, body, options = {}) {
  const { data } = await api.post(`${BASE}/settlements/${id}/bank`, body, idempotent(options.idempotencyKey));
  return data.data;
}

// Filters: type (issues | all | a match status), state, gateway, from, to, q.
export async function listLines(filters, page, perPage, config = {}) {
  const { data } = await api.get(`${BASE}/lines`, { ...config, params: clean({ ...filters, page, perPage }) });
  return paged(data);
}

export async function exportLines(filters) {
  const { data } = await api.get(`${BASE}/lines/export`, { params: clean(filters) });
  return data?.data || [];
}

export async function linkLine(id, body, options = {}) {
  const { data } = await api.post(`${BASE}/lines/${id}/link`, body, idempotent(options.idempotencyKey));
  return data.data;
}

export async function unlinkLine(id, reason, options = {}) {
  const { data } = await api.post(`${BASE}/lines/${id}/unlink`, { reason }, idempotent(options.idempotencyKey));
  return data.data;
}

// state: resolved | ignored
export async function resolveLine(id, state, reason, options = {}) {
  const { data } = await api.post(`${BASE}/lines/${id}/resolve`, { state, reason }, idempotent(options.idempotencyKey));
  return data.data;
}

export async function reopenLine(id, reason, options = {}) {
  const { data } = await api.post(`${BASE}/lines/${id}/reopen`, { reason }, idempotent(options.idempotencyKey));
  return data.data;
}

// Portal records a line can be linked to. type: payment | refund.
export async function searchPortalPayments(type, q, config = {}) {
  const { data } = await api.get(`${BASE}/portal-payments`, { ...config, params: { type, q } });
  return data?.data || [];
}

// Filters: scope (overdue | recent | all), state (open | resolved | ignored | all), source, gateway, q.
export async function listUnsettled(filters, page, perPage, config = {}) {
  const { data } = await api.get(`${BASE}/unsettled`, { ...config, params: clean({ ...filters, page, perPage }) });
  return paged(data);
}

export async function exportUnsettled(filters) {
  const { data } = await api.get(`${BASE}/unsettled/export`, { params: clean(filters) });
  return { rows: data?.data || [], meta: data?.meta || {} };
}

export async function resolveUnsettled(row, state, reason, options = {}) {
  const { data } = await api.post(`${BASE}/unsettled/resolve`, { source: row.source, ref: row.ref, state, reason }, idempotent(options.idempotencyKey));
  return data.data;
}

export async function reopenUnsettled(row, reason, options = {}) {
  const { data } = await api.post(`${BASE}/unsettled/reopen`, { source: row.source, ref: row.ref, reason }, idempotent(options.idempotencyKey));
  return data.data;
}

// Gateway fees and the GST on them, by month and gateway.
export async function getGatewayFees(filters, config = {}) {
  const { data } = await api.get(`${BASE}/fees`, { ...config, params: clean(filters) });
  return { rows: data?.data || [], totals: data?.meta?.totals || {} };
}

export async function saveReconciliationSettings(body, options = {}) {
  const { data } = await api.put(`${BASE}/settings`, body, idempotent(options.idempotencyKey));
  return data.data;
}

// The GST register of a period as data, one list per sheet. { month } or { from, to }, with an optional locationId.
export async function getGstRegister(params, config = {}) {
  const { data } = await api.get(`${BASE}/gst/register`, { ...config, params: clean(params) });
  return data.data;
}
