import { api, idempotent } from './api';

// Assets register (Tools → Assets). Money is in minor units of each asset's
// `currency`, dates are epoch seconds (days on the institute's calendar). See ASSETS_API_CONTRACT.md.
const BASE = '/admin/asset';

export const ASSET_TYPES = {
  1: 'Devices',
  2: 'Furnitures',
  3: 'Academic Materials',
  4: 'Electricals',
  5: 'Miscellaneous',
};

export const ASSET_TYPE_OPTIONS = Object.entries(ASSET_TYPES).map(([value, label]) => ({ value: Number(value), label }));

export const PAYMENT_MODES = {
  cash: 'Cash',
  upi: 'UPI',
  card: 'Card',
  bank_transfer: 'Bank Transfer',
  cheque: 'Cheque',
  emi: 'EMI',
};

export const PAYMENT_MODE_OPTIONS = Object.entries(PAYMENT_MODES).map(([value, label]) => ({ value, label }));

// The photo is compressed in the browser to at most this many bytes.
export const IMAGE_MAX_BYTES = 100 * 1024;

export const INVOICE_MAX_BYTES = 10 * 1024 * 1024;

// The server returns assetCode; this is the same rule, for ids typed or shown before it arrives.
export function assetCode(id) {
  const n = Number(id);
  return Number.isFinite(n) && n > 0 ? `A${String(n).padStart(3, '0')}` : '';
}

function clean(params) {
  const out = {};
  Object.entries(params || {}).forEach(([k, v]) => {
    if (v === undefined || v === null || v === '') return;
    out[k] = v;
  });
  return out;
}

export async function listAssets({
  page = 1,
  size = 20,
  q,
  ids,
  filterBy = 'all',
  type,
  locationId,
  purchasedFrom,
  purchasedTo,
  valueMin,
  valueMax,
  valueBasis,
  sortBy = 'createdAt',
  sortOrder = 'DESC',
} = {}) {
  const { data } = await api.get(`${BASE}/list`, {
    params: clean({
      page, size, q, ids: Array.isArray(ids) ? ids.join(',') : ids, filterBy, type, locationId,
      purchasedFrom, purchasedTo, valueMin, valueMax, valueBasis, sortBy, sortOrder,
    }),
  });
  return { rows: Array.isArray(data?.data) ? data.data : [], pagination: data?.pagination || {}, summary: data?.summary || null };
}

// Every asset matching the filters, page by page (100 a page, the API's most).
export async function listAllAssets(filters, { limit = 5000 } = {}) {
  const out = [];
  for (let page = 1; out.length < limit; page += 1) {
    // eslint-disable-next-line no-await-in-loop
    const { rows, pagination } = await listAssets({ ...filters, page, size: 100 });
    out.push(...rows);
    if (rows.length < 100 || page >= Number(pagination.lastPage || 1)) break;
  }
  return out;
}

export async function getAsset(id) {
  const { data } = await api.get(`${BASE}/${id}`);
  return data?.data || null;
}

export async function addAsset(payload, { idempotencyKey } = {}) {
  const { data } = await api.post(`${BASE}/add`, payload, idempotent(idempotencyKey));
  return data?.data;
}

export async function updateAsset(payload, { idempotencyKey } = {}) {
  const { data } = await api.post(`${BASE}/update`, payload, idempotent(idempotencyKey));
  return data?.data;
}

export async function setAssetStatus(id, status) {
  const { data } = await api.post(`${BASE}/status`, { id, status });
  return data?.data;
}

export async function uploadInvoice(id, file) {
  const form = new FormData();
  form.append('id', String(id));
  form.append('invoice', file);
  const { data } = await api.post(`${BASE}/upload-invoice`, form, { headers: { 'Content-Type': 'multipart/form-data' } });
  return data?.data;
}

export async function removeInvoice(id) {
  const { data } = await api.post(`${BASE}/remove-invoice`, { id });
  return data?.data;
}

export async function uploadImage(id, blob, fileName = 'asset.jpg') {
  const form = new FormData();
  form.append('id', String(id));
  form.append('image', blob, fileName);
  const { data } = await api.post(`${BASE}/upload-image`, form, { headers: { 'Content-Type': 'multipart/form-data' } });
  return data?.data;
}

export function validateInvoiceFile(file) {
  if (!file) return 'Choose a PDF.';
  const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name || '');
  if (!isPdf) return 'The invoice must be a PDF.';
  if (file.size > INVOICE_MAX_BYTES) return 'The invoice must be 10 MB or smaller.';
  return null;
}
