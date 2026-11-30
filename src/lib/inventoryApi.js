import { api } from './api';

// Inventory: the books and merchandise that are stocked and shipped
// (crispr-api /api/admin/inventory, docs/INVENTORY_API.md). The catalog is the
// wrapper that is sold; inventory is what is packed and counted.
//
// An item is { id, type: 'book' | 'merchandise', name, description,
//   isbn (a book's ISBN as typed, optional; null for merchandise),
//   variantLabel (what its variants differ by, e.g. "Size"; null when none),
//   status: 'active' | 'inactive', stock (the units it holds in all),
//   variants: [{ id, name, stock }], catalog: [{ id, code, title, active, variantId }],
//   createdAt, updatedAt }.
// An item without variants is counted on the item; one with variants per
// variant. Reading needs catalog.view, catalog.edit or orders.deliver;
// changing anything needs catalog.edit.

const BASE = '/admin/inventory';

export const INVENTORY_TYPES = [
  { value: 'book', label: 'Book', icon: 'ti-book' },
  { value: 'merchandise', label: 'Merchandise', icon: 'ti-package' },
];
export const inventoryTypeLabel = (type) => INVENTORY_TYPES.find((entry) => entry.value === type)?.label || type || '—';

export const NAME_MAX = 120;
export const DESCRIPTION_MAX = 500;
export const ISBN_MAX = 20;

// An ISBN-10 or ISBN-13 as typed: digits with optional hyphens or spaces, X allowed as the last digit of an ISBN-10.
export function isValidIsbn(value) {
  const text = String(value || '').trim();
  if (!/^[0-9]+(?:[- ][0-9]+)*(?:[- ]?[Xx])?$/.test(text)) return false;
  const digits = text.replace(/[- ]/g, '');
  return digits.length === 13 ? /^\d{13}$/.test(digits) : digits.length === 10;
}
export const VARIANT_LABEL_MAX = 40;
export const VARIANT_NAME_MAX = 60;
export const VARIANTS_MAX = 40;
export const STOCK_MAX = 1000000;
export const NOTE_MAX = 160;

// Why a count changed, as the movement log says it.
export const MOVEMENT_REASONS = {
  opening: { label: 'Opening count', icon: 'ti-flag' },
  adjustment: { label: 'Adjusted by hand', icon: 'ti-pencil' },
  dispatch: { label: 'Dispatched', icon: 'ti-truck' },
  return: { label: 'Returned to inventory', icon: 'ti-back-left' },
};

function clean(params) {
  const out = {};
  Object.entries(params || {}).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') out[key] = value;
  });
  return out;
}

function page(data) {
  const meta = data?.meta || {};
  return {
    rows: Array.isArray(data?.data) ? data.data : [],
    total: Number(meta.total) || 0,
    page: Number(meta.page) || 1,
    lastPage: Number(meta.last_page) || 1,
  };
}

// filters: { q, type, status, page, perPage }. Newest first.
export async function listInventory(filters, config) {
  const { data } = await api.get(`${BASE}/items`, { ...config, params: clean(filters) });
  return page(data);
}

// Every item, walking the pages (the API caps a page at 100). For pickers.
export async function listAllInventory(filters = {}) {
  const items = [];
  let current = 1;
  let lastPage = 1;
  do {
    const result = await listInventory({ ...filters, page: current, perPage: 100 });
    items.push(...result.rows);
    lastPage = result.lastPage;
    current += 1;
  } while (current <= lastPage);
  return items;
}

// { items, books, merchandise, units, outOfStock } over the active items.
export async function getInventorySummary(config) {
  const { data } = await api.get(`${BASE}/summary`, config);
  return data.data;
}

// { type, name, description?, isbn? (a book), stock? } or { type, name, variantLabel?, variants: [{ name, stock? }] }
export async function createInventoryItem(item) {
  const { data } = await api.post(`${BASE}/items`, item);
  return data.data;
}

// { name?, description?, isbn?, variantLabel?, status? }: only what is sent changes; isbn '' clears it.
export async function updateInventoryItem(id, changes) {
  const { data } = await api.patch(`${BASE}/items/${encodeURIComponent(id)}`, changes);
  return data.data;
}

// The first variant of an item that was counted on its own takes over that count.
export async function addInventoryVariant(id, { name, stock }) {
  const { data } = await api.post(`${BASE}/items/${encodeURIComponent(id)}/variants`, { name, stock: stock || 0 });
  return data.data;
}

export async function renameInventoryVariant(id, variantId, name) {
  const { data } = await api.patch(`${BASE}/items/${encodeURIComponent(id)}/variants/${encodeURIComponent(variantId)}`, { name });
  return data.data;
}

// 409 in_use while the variant holds stock or a catalog item sells it.
export async function removeInventoryVariant(id, variantId) {
  const { data } = await api.delete(`${BASE}/items/${encodeURIComponent(id)}/variants/${encodeURIComponent(variantId)}`);
  return data.data;
}

// `quantity` is added to the count (negative takes away). `variantId` is
// needed when the item has variants. 409 insufficient_stock below zero.
export async function adjustInventoryStock(id, { quantity, variantId, note }) {
  const body = { quantity };
  if (variantId) body.variantId = variantId;
  if (note) body.note = note;
  const { data } = await api.post(`${BASE}/items/${encodeURIComponent(id)}/stock`, body);
  return data.data;
}

// Newest first: [{ id, variantId, variantName, quantity, balance, reason, orderId, note, at, by }]
export async function listInventoryMovements(id, { page: current = 1, perPage = 20 } = {}, config) {
  const { data } = await api.get(`${BASE}/items/${encodeURIComponent(id)}/movements`, { ...config, params: { page: current, perPage } });
  return page(data);
}
