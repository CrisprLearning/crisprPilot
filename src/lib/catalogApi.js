import { api, idempotent } from './api';
import { paiseToRupeesInput, rupeesToPaise as moneyRupeesToPaise } from './money';

const BASE = '/admin/catalog';

// Catalog prices are whole minor units of the item's `currency` in the API.
// Shown with formatMoney; typed in major units and converted by the shared
// money module (src/lib/money.js). The names are kept from when only INR was known.
// paiseToRupees: the text of an amount field ("4999.00").
// rupeesToPaise: what was typed, in minor units; null when it is not an amount
// with at most the currency's decimals.
export const paiseToRupees = (minor, { currency } = {}) => paiseToRupeesInput(Number(minor) || 0, { currency });
export const rupeesToPaise = (major, { currency } = {}) => moneyRupeesToPaise(major, { currency });

// GET /admin/catalog/list → { page, size, total, totalPages, data: [...] }
// filterBy: 'type' (course | exam | book | merchandise) or 'status' (active | inactive).
export async function listCatalog({ page = 1, size = 100, searchKey = '', sortBy = 'createdAt', sortOrder = 'DESC', filterBy = '', filterValue = '' } = {}) {
  const { data } = await api.get(`${BASE}/list`, {
    params: {
      page,
      size,
      searchKey: searchKey || undefined,
      sortBy,
      sortOrder,
      filterBy: filterBy || undefined,
      filterValue: filterValue || undefined,
    },
  });
  return data;
}

// Every catalog item, walking the pages (the API caps a page at 100).
export async function listAllCatalog(params = {}) {
  const items = [];
  let page = 1;
  let totalPages = 1;
  do {
    const body = await listCatalog({ ...params, page, size: 100 });
    items.push(...(Array.isArray(body?.data) ? body.data : []));
    totalPages = Number(body?.totalPages) || 1;
    page += 1;
  } while (page <= totalPages);
  return items;
}

// GET /admin/catalog/next-code?type= — the code a new item of the type is
// offered: courses and test series share CR0001, CR0002, …; merchandise runs
// M001, … and books CB001, …. The admin can still type another code.
export async function getNextCatalogCode(type, config) {
  const { data } = await api.get(`${BASE}/next-code`, { ...config, params: { type } });
  return data?.data?.code || '';
}

// The body of add/update. With an image file it is sent as a form, where the
// API reads objects (payment plans, other details) as JSON text; the file
// replaces `displayImage` and is stored in Bunny by the API.
function catalogBody(payload, imageFile) {
  if (!imageFile) return payload;
  const form = new FormData();
  Object.entries(payload).forEach(([key, value]) => {
    if (value === undefined || value === null || key === 'displayImage') return;
    form.append(key, typeof value === 'object' ? JSON.stringify(value) : String(value));
  });
  form.append('displayImage', imageFile);
  return form;
}

// POST /admin/catalog/add — required: code, type ('COURSE' | 'TEST' | 'BOOK' |
// 'MERCHANDISE'), originalPrice, sellingPrice (paise), title, brief. A new item
// is always active. A book or merchandise item is sold in the student app's
// Explore > Books & Materials. `coursePage` (the page URL) is unique to an
// item. What the item maps to: `courseBundleId` (a course), `examSeriesId`
// (a test series), `inventoryItemId` + `inventoryVariantId` (a book or
// merchandise; the variant is needed when the inventory item has variants).
// `options.idempotencyKey` is sent as the Idempotency-Key, so the item is added once however often
// the form is submitted (the API honours a key on this form even though it carries a file).
export async function addCatalogItem(payload, imageFile, options = {}) {
  const { data } = await api.post(`${BASE}/add`, catalogBody(payload, imageFile), idempotent(options.idempotencyKey));
  return data;
}

// POST /admin/catalog/update?id= — only the fields sent are changed.
export async function updateCatalogItem(id, payload, imageFile) {
  const { data } = await api.post(`${BASE}/update`, catalogBody(payload, imageFile), { params: { id } });
  return data;
}
