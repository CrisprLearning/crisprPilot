import { api } from './api';

const BASE = '/admin/catalog';

// Catalog prices are stored as whole paise; the console shows rupees.
export const paiseToRupees = (paise) => (Number(paise) || 0) / 100;
export const rupeesToPaise = (rupees) => Math.round((Number(rupees) || 0) * 100);

// GET /admin/catalog/list → { page, size, total, totalPages, data: [...] }
// filterBy: 'type' (course | exam) or 'status' (active | inactive).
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

// POST /admin/catalog/add — required: code, type ('COURSE' | 'TEST'),
// originalPrice, sellingPrice (paise), title, brief. A new item is always active.
export async function addCatalogItem(payload) {
  const { data } = await api.post(`${BASE}/add`, payload);
  return data;
}

// POST /admin/catalog/update?id= — only the fields sent are changed.
export async function updateCatalogItem(id, payload) {
  const { data } = await api.post(`${BASE}/update`, payload, { params: { id } });
  return data;
}
