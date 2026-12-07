import { api } from './api';

const BASE = '/admin/voucher';

// GET /admin/voucher/list → { data: [...], pagination: { totalRecords, totalPages, ... } }
// Amounts (minOrderValue, maxDiscount, a fixed voucher's value) are in minor units of the institute's currency;
// a percentage voucher's value is the percentage. validityUntil is dd-mm-yyyy.
// isExpired: true once validityUntil has passed (checkout refuses it then).
export async function listVouchers({ page = 1, size = 100 } = {}) {
  const { data } = await api.get(`${BASE}/list`, { params: { page, size } });
  return data;
}

// Every voucher, walking the pages (the API caps a page at 100).
export async function listAllVouchers() {
  const items = [];
  let page = 1;
  let totalPages = 1;
  do {
    const body = await listVouchers({ page, size: 100 });
    items.push(...(Array.isArray(body?.data) ? body.data : []));
    totalPages = Number(body?.pagination?.totalPages) || 1;
    page += 1;
  } while (page <= totalPages);
  return items;
}

// POST /admin/voucher/add — required: code, discountType ('fixed' | 'percentage'),
// value, minOrderValue, maxDiscount (minor units; value is 0–100 for a percentage). Optional: validityUntil (dd-mm-yyyy, today or later),
// userSpecific (1) with limitedOn: [candidateId, ...].
export async function addVoucher(payload) {
  const { data } = await api.post(`${BASE}/add`, payload);
  return data;
}

// POST /admin/voucher/revoke?id=
export async function revokeVoucher(id) {
  const { data } = await api.post(`${BASE}/revoke`, null, { params: { id } });
  return data;
}

// GET /admin/voucher/associated-users?id= → { voucherInfo, data: [...], pagination }
export async function listVoucherUsers(id, { page = 1, size = 10, searchKey = '', sortBy = 'name' } = {}) {
  const { data } = await api.get(`${BASE}/associated-users`, {
    params: { id, page, size, sortBy, searchKey: searchKey || undefined },
  });
  return data;
}
