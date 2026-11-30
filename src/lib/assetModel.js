// Pure helpers for the Assets screen: rupees ↔ paise, dates ↔ epoch seconds,
// the depreciation suggestion, and the Add / Edit form's draft, checks and
// payload. No React or network here, so it is unit tested
// (src/lib/__tests__/assetModel.test.mjs).

import { formatMoney, paiseToRupeesInput, rupeesToPaise as moneyRupeesToPaise } from './money.js';

const YEAR_SECONDS = 31557600; // same average year as the API

export const GSTIN_PATTERN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

// Money goes through the one shared module (src/lib/money.js): paise in, text
// with the rupee sign and always two decimals out. These names are kept for
// the Assets screens that already import them.
export function formatINR(paise) {
  return formatMoney(paise);
}

// "1,234.50" or "1234.5" → 123450; empty, not an amount, or more than two decimals → null.
export function rupeesToPaise(value) {
  return moneyRupeesToPaise(value);
}

// 123450 → "1234.50", for pre-filling a rupee field; nothing → "".
export function paiseToRupees(paise) {
  return paiseToRupeesInput(paise);
}

// 'YYYY-MM-DD' ↔ epoch seconds at local midnight (the console runs in IST).
export function isoToEpoch(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
  if (!m) return null;
  return Math.floor(new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime() / 1000);
}

export function epochToIso(seconds) {
  const n = Number(seconds);
  if (!Number.isFinite(n) || n <= 0) return '';
  const d = new Date(n * 1000);
  const pad = (v) => String(v).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function formatDate(seconds) {
  const n = Number(seconds);
  if (!Number.isFinite(n) || n <= 0) return '—';
  return new Date(n * 1000).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function formatDateTime(seconds) {
  const n = Number(seconds);
  if (!Number.isFinite(n) || n <= 0) return '—';
  return new Date(n * 1000).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}

export function todayIso(now = new Date()) {
  return epochToIso(Math.floor(now.getTime() / 1000));
}

/**
 * Current Value = Original − (Original × % × years since put to use), never
 * below zero; the original value when no percentage is given.
 */
export function depreciatedValue({ original, percent, putToUse, now = Date.now() / 1000 }) {
  const o = Number(original) || 0;
  const p = Number(percent) || 0;
  if (o <= 0 || p <= 0 || !putToUse) return o;
  const years = Math.max(0, now - Number(putToUse)) / YEAR_SECONDS;
  return Math.max(0, Math.round(o - (o * p / 100) * years));
}

export const EMPTY_DRAFT = Object.freeze({
  id: null,
  name: '',
  type: '',
  brand: '',
  serialNumber: '',
  locationId: '',
  locationLabel: '',
  purchasedDate: '',
  putToUseDate: '',
  valueExclGst: '',
  gstAmount: '',
  yearlyDepreciationPercentage: '',
  manualCurrent: false,
  currentValue: '',
  vendorName: '',
  vendorGstin: '',
  paymentMode: '',
  status: 1,
});

export function newDraft(now = new Date()) {
  const today = todayIso(now);
  return { ...EMPTY_DRAFT, purchasedDate: today, putToUseDate: today };
}

export function assetToDraft(asset) {
  return {
    ...EMPTY_DRAFT,
    id: asset.id,
    name: asset.name || '',
    type: asset.type != null ? String(asset.type) : '',
    brand: asset.brand || '',
    serialNumber: asset.serialNumber || '',
    locationId: asset.locationId ? String(asset.locationId) : '',
    locationLabel: asset.locationName || (asset.locationId ? `Location #${asset.locationId}` : ''),
    purchasedDate: epochToIso(asset.purchasedDate),
    putToUseDate: epochToIso(asset.putToUseDate),
    // Assets saved before the invoice split have only the total: show it as excl. GST.
    valueExclGst: paiseToRupees(asset.valueExclGst ?? asset.totalInvoiceAmount ?? asset.valueOriginal),
    gstAmount: paiseToRupees(asset.gstAmount ?? (asset.valueExclGst == null ? 0 : '')),
    yearlyDepreciationPercentage: asset.yearlyDepreciationPercentage ? String(asset.yearlyDepreciationPercentage) : '',
    manualCurrent: Boolean(asset.currentValueIsManual),
    currentValue: asset.currentValueIsManual ? paiseToRupees(asset.currentValue) : '',
    vendorName: asset.vendorName || '',
    vendorGstin: asset.vendorGstin || '',
    paymentMode: asset.paymentMode || '',
    status: asset.status === 0 ? 0 : 1,
  };
}

// Total, original and suggested current value of a draft, in paise.
export function draftValues(draft, now = Date.now() / 1000) {
  const excl = rupeesToPaise(draft.valueExclGst);
  const gst = rupeesToPaise(draft.gstAmount);
  const total = (excl ?? 0) + (gst ?? 0);
  const suggested = depreciatedValue({
    original: total,
    percent: draft.yearlyDepreciationPercentage,
    putToUse: isoToEpoch(draft.putToUseDate) ?? isoToEpoch(draft.purchasedDate),
    now,
  });
  const manual = draft.manualCurrent ? rupeesToPaise(draft.currentValue) : null;
  return { excl, gst, total, suggested, current: manual ?? suggested };
}

/** { field: message } for what stops the draft being saved. */
export function validateDraft(draft) {
  const errors = {};
  if (!String(draft.name || '').trim()) errors.name = 'Asset name is required.';
  if (!draft.type) errors.type = 'Choose the type of asset.';
  if (!draft.locationId) errors.locationId = 'Choose where the asset is kept.';
  if (!draft.purchasedDate) errors.purchasedDate = 'Invoice date is required.';
  if (!draft.putToUseDate) errors.putToUseDate = 'Date put to use is required.';
  const purchased = isoToEpoch(draft.purchasedDate);
  const putToUse = isoToEpoch(draft.putToUseDate);
  if (purchased && putToUse && putToUse < purchased) errors.putToUseDate = 'Date put to use cannot be before the invoice date.';

  const excl = rupeesToPaise(draft.valueExclGst);
  if (excl === null) errors.valueExclGst = 'Purchase value excluding GST is required.';
  else if (excl < 0) errors.valueExclGst = 'Cannot be negative.';
  const gst = rupeesToPaise(draft.gstAmount);
  if (gst === null) errors.gstAmount = 'GST amount is required (enter 0 if none).';
  else if (gst < 0) errors.gstAmount = 'Cannot be negative.';

  const pct = String(draft.yearlyDepreciationPercentage ?? '').trim();
  if (pct !== '' && (!/^\d+$/.test(pct) || Number(pct) > 100)) errors.yearlyDepreciationPercentage = 'Enter a whole number from 0 to 100.';
  if (draft.manualCurrent) {
    const cur = rupeesToPaise(draft.currentValue);
    if (cur === null || cur < 0) errors.currentValue = 'Enter the current value, or switch back to the calculated one.';
  }

  if (!String(draft.vendorName || '').trim()) errors.vendorName = 'Vendor name is required.';
  const gstin = String(draft.vendorGstin || '').trim().toUpperCase();
  if (gstin && !GSTIN_PATTERN.test(gstin)) errors.vendorGstin = 'Enter a 15-character GSTIN, e.g. 32ABCDE1234F1Z5.';
  if (!draft.paymentMode) errors.paymentMode = 'Choose the mode of payment.';
  return errors;
}

export function draftToPayload(draft) {
  const pct = String(draft.yearlyDepreciationPercentage ?? '').trim();
  const payload = {
    name: draft.name.trim(),
    type: Number(draft.type),
    brand: draft.brand.trim() || null,
    serialNumber: draft.serialNumber.trim() || null,
    locationId: Number(draft.locationId),
    purchasedDate: isoToEpoch(draft.purchasedDate),
    putToUseDate: isoToEpoch(draft.putToUseDate),
    valueExclGst: rupeesToPaise(draft.valueExclGst),
    gstAmount: rupeesToPaise(draft.gstAmount),
    yearlyDepreciationPercentage: pct === '' ? null : Number(pct),
    currentValueOverride: draft.manualCurrent ? rupeesToPaise(draft.currentValue) : null,
    vendorName: draft.vendorName.trim(),
    vendorGstin: draft.vendorGstin.trim().toUpperCase() || null,
    paymentMode: draft.paymentMode,
    status: Number(draft.status) === 0 ? 0 : 1,
  };
  if (draft.id) payload.id = draft.id;
  return payload;
}
