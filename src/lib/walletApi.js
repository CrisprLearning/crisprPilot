import { api, idempotent } from './api';

// Crispr Wallet (crispr-api /api/admin/wallet, docs/WALLET_API.md there).
// A student's wallet is paid into at the counter and spent with an RFID card
// at the vending stations of a location. Every amount is paise; one wallet
// point is one rupee.
//
// Permissions: wallet.view (wallets, history), wallet.cards.manage (issue,
// reset PIN, block), wallet.recharge, wallet.reverse; vending stations are
// read with locations.view and changed with locations.edit.
const BASE = '/admin/wallet';

export const STATION_TYPES = [
  { value: 'CAFE', label: 'Cafe', icon: 'ti-cup' },
  { value: 'STATIONERY', label: 'Stationery', icon: 'ti-book' },
  { value: 'OTHERS', label: 'Others', icon: 'ti-shopping-cart' },
];

export const TRANSACTION_TYPES = [
  { value: 'RECHARGE', label: 'Recharge' },
  { value: 'PURCHASE', label: 'Purchase' },
  { value: 'REVERSAL', label: 'Reversal' },
  { value: 'ADJUSTMENT', label: 'Adjustment' },
];

// The most a station may give on credit in one sale (₹1,000), as the API allows.
export const CREDIT_CAP_MAX = 100000;
export const NAME_MAX = 80;
export const NOTE_MAX = 160;
export const RECEIPT_MAX = 40;

export function stationTypeLabel(type) {
  return STATION_TYPES.find((t) => t.value === type)?.label || type;
}

// A reader's UID as the API stores it: upper-case letters and digits.
export function normaliseUid(raw) {
  return String(raw || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
}

// ── Vending stations ──────────────────────────────────────────────────────

// [{ id, locationId, locationName, name, type, creditAllowed, creditCap, active, locationOpen }]
export async function listStations(locationId) {
  const { data } = await api.get(`${BASE}/stations`, { params: locationId ? { locationId } : {} });
  return data?.data || [];
}

export async function saveStation(station, options = {}) {
  const body = {
    locationId: station.locationId,
    name: station.name,
    type: station.type,
    creditAllowed: !!station.creditAllowed,
    creditCap: station.creditAllowed ? station.creditCap : 0,
  };
  const { data } = station.id
    ? await api.put(`${BASE}/stations/${station.id}`, body, idempotent(options.idempotencyKey))
    : await api.post(`${BASE}/stations`, body, idempotent(options.idempotencyKey));
  return data.data;
}

export async function setStationActive(id, active) {
  const { data } = await api.patch(`${BASE}/stations/${id}/${active ? 'enable' : 'disable'}`);
  return data.data;
}

// ── Station menus ─────────────────────────────────────────────────────────

export const MENU_NAME_MAX = 40;
export const MENU_ITEMS_MAX = 60;
// Smallest item price (₹1) as the API allows; the largest is wallet.maxSale.
export const MENU_PRICE_MIN = 100;

// [{ id, stationId, name, price, active, sortOrder }], in display order, switched-off ones included.
export async function listMenu(stationId) {
  const { data } = await api.get(`${BASE}/stations/${stationId}/menu`);
  return data?.data || [];
}

export async function saveMenuItem(stationId, item, options = {}) {
  const body = { name: item.name, price: item.price };
  const { data } = item.id
    ? await api.put(`${BASE}/menu/${item.id}`, body, idempotent(options.idempotencyKey))
    : await api.post(`${BASE}/stations/${stationId}/menu`, body, idempotent(options.idempotencyKey));
  return data.data;
}

export async function setMenuItemActive(id, active) {
  const { data } = await api.patch(`${BASE}/menu/${id}/${active ? 'enable' : 'disable'}`);
  return data.data;
}

export async function deleteMenuItem(id) {
  await api.delete(`${BASE}/menu/${id}`);
}

export async function reorderMenu(stationId, ids) {
  const { data } = await api.put(`${BASE}/stations/${stationId}/menu/order`, { ids });
  return data?.data || [];
}

// ── Vending Station Ledger ────────────────────────────────────────────────

// { range, totals, outstandingCredit, byDay, byStation, byItem, creditSales }
export async function getLedger({ from, to, locationId, stationId }) {
  const params = { from, to: to || from };
  if (locationId) params.locationId = locationId;
  if (stationId) params.stationId = stationId;
  const { data } = await api.get(`${BASE}/ledger`, { params });
  return data.data;
}

// ── Wallets ───────────────────────────────────────────────────────────────

// { rows: [{ id, candidateId, studentName, mobile, balance, card, lastUsedAt }],
//   total, totals: { wallets, balance, outstandingCredit, todaySales }, modes: ['Cash', 'UPI'] }
export async function listWallets({ searchKey = '', filter = 'all', page = 1, size = 20 } = {}) {
  const params = { page, size, filter };
  if (searchKey) params.searchKey = searchKey;
  const { data } = await api.get(`${BASE}/wallets`, { params });
  const meta = data?.meta || {};
  return {
    rows: data?.data || [],
    total: meta.total || 0,
    totals: meta.totals || { wallets: 0, balance: 0, outstandingCredit: 0, todaySales: 0 },
    modes: meta.modes || [],
  };
}

// { student: { id, name, mobile }, wallet: { id, balance, … } | null, cards: [card], transactions: [tx] }
export async function getStudentWallet(candidateId) {
  const { data } = await api.get(`${BASE}/students/${candidateId}`);
  return data.data;
}

// { rows: [tx], total, sums: { recharges, purchases, credit } }
export async function listTransactions(filters = {}, { page = 1, size = 50 } = {}) {
  const params = { page, size };
  Object.entries(filters).forEach(([key, value]) => { if (value !== '' && value != null) params[key] = value; });
  const { data } = await api.get(`${BASE}/transactions`, { params });
  const meta = data?.meta || {};
  return { rows: data?.data || [], total: meta.total || 0, sums: meta.sums || { recharges: 0, purchases: 0, credit: 0 } };
}

// Resolves with { card, wallet, pinDelivery: 'sms' | 'not_configured' | 'failed' | 'skipped', devPin? }.
export async function issueCard({ candidateId, uid }, options = {}) {
  const { data } = await api.post(`${BASE}/cards`, { candidateId, uid }, idempotent(options.idempotencyKey));
  return data.data;
}

// Resolves with { card, pinDelivery, devPin? }.
export async function resetCardPin(cardId, options = {}) {
  const { data } = await api.post(`${BASE}/cards/${cardId}/reset-pin`, {}, idempotent(options.idempotencyKey));
  return data.data;
}

// action: 'block' | 'unblock' | 'return'. Resolves with { card }.
export async function cardAction(cardId, action) {
  const { data } = await api.post(`${BASE}/cards/${cardId}/${action}`, {});
  return data.data;
}

// Resolves with { transaction, wallet }.
export async function rechargeWallet({ candidateId, amount, mode, receiptNo, note }, options = {}) {
  const { data } = await api.post(`${BASE}/recharge`, { candidateId, amount, mode, receiptNo, note }, idempotent(options.idempotencyKey));
  return data.data;
}

// Resolves with { transaction (the REVERSAL), wallet }.
export async function reverseTransaction(id, reason, options = {}) {
  const { data } = await api.post(`${BASE}/transactions/${id}/reverse`, { reason }, idempotent(options.idempotencyKey));
  return data.data;
}

// What staff are told about a PIN that was just set.
export function pinDeliveryText(result) {
  switch (result?.pinDelivery) {
    case 'sms': return 'The PIN was sent by SMS to the student’s registered mobile.';
    case 'not_configured': return 'The PIN SMS is not set up yet (Wallet settings → PIN SMS template), so no PIN was sent. Use Reset PIN once it is.';
    case 'failed': return 'The PIN SMS could not be sent. Try Reset PIN in a few minutes.';
    case 'skipped': return 'This is a test server, so no SMS was sent.';
    default: return '';
  }
}
