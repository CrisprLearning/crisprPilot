import { api, apiError, apiFieldErrors } from './api';
import { listLocations } from './locationsApi';
import { batchesApi } from './batchesApi';
import { formatMoney, rupeesToPaise as moneyRupeesToPaise } from './money';
import { instituteDay } from './instituteTime';

// ─────────────────────────────────────────────────────────────────────────────
// Library API client.
//
// Libraries (one per location or several, each with its lending rules and the
// batches allowed to use it) → titles in a library's catalog → copies (one
// physical book each, with its own code) → loans (a copy issued to a student
// of that library until it is returned to the same library).
//
// Full backend contract: LIBRARY_API_CONTRACT.md. Base path resolves to
// `<origin>/api/admin/library`. Dates are ISO-8601 UTC strings, money is in
// paise. Every function calls the live endpoint and rejects on failure;
// callers run the error through `libraryError()`.
// ─────────────────────────────────────────────────────────────────────────────

const BASE = '/admin/library';

export const COPY_STATUS = {
  available: { label: 'Available', tone: 'success' },
  issued: { label: 'Issued', tone: 'info' },
  damaged: { label: 'Damaged', tone: 'warning' },
  missed: { label: 'Missed', tone: 'danger' },
  retired: { label: 'Retired', tone: 'muted' },
};

export const DEFAULT_RULES = { maxBooks: 3, maxDays: 14, extensionAllowed: true, extensionDays: 7, maxExtensions: 1, blockWhenOverdue: false };

export function libraryError(err) {
  const { status, code, message, fields, extra } = apiError(err, 'Request failed');
  return { status, code, message, fields: fields ? apiFieldErrors(err) : null, extra: extra || {} };
}

function clean(params) {
  const out = {};
  Object.entries(params || {}).forEach(([k, v]) => {
    if (v === undefined || v === null || v === '') return;
    out[k] = v;
  });
  return out;
}

// ── Dashboard ────────────────────────────────────────────────────────────────

// Totals for one library (or all), plus the same counts per library.
export async function getLibraryStats(libraryId) {
  return (await api.get(`${BASE}/stats`, { params: clean({ libraryId }) })).data.data;
}

// ── Libraries & their settings ───────────────────────────────────────────────

export async function listLibraries() {
  return (await api.get(`${BASE}/libraries`)).data.data;
}

export async function createLibrary(body) {
  return (await api.post(`${BASE}/libraries`, body)).data.data;
}

export async function updateLibrary(id, body) {
  return (await api.patch(`${BASE}/libraries/${id}`, body)).data.data;
}

// ── Categories ───────────────────────────────────────────────────────────────

export async function listCategories() {
  return (await api.get(`${BASE}/categories`)).data.data;
}

export async function createCategory(name) {
  return (await api.post(`${BASE}/categories`, { name })).data.data;
}

export async function updateCategory(id, body) {
  return (await api.patch(`${BASE}/categories/${id}`, body)).data.data;
}

// ── Catalog (titles & copies) ────────────────────────────────────────────────

export async function listBooks(params = {}) {
  return (await api.get(`${BASE}/books`, { params: clean(params) })).data; // { data, meta }
}

// Title + its copies (with current holder) + every loan across those copies.
export async function getBook(id) {
  return (await api.get(`${BASE}/books/${id}`)).data.data;
}

export async function createBook(body) {
  return (await api.post(`${BASE}/books`, body)).data.data;
}

export async function updateBook(id, body) {
  return (await api.patch(`${BASE}/books/${id}`, body)).data.data;
}

export async function deleteBook(id) {
  await api.delete(`${BASE}/books/${id}`);
}

export async function addCopies(bookId, count) {
  return (await api.post(`${BASE}/books/${bookId}/copies`, { count })).data.data;
}

// What the desk typed or scanned: `{ copy, books }`. `copy` is the copy with
// exactly that code (with its title and current loan); `books` are titles
// matching by name, ISBN or Library Code, in `libraryId` when given.
export async function lookupBooks(q, libraryId) {
  return (await api.get(`${BASE}/lookup`, { params: clean({ q, libraryId }) })).data.data;
}

// Mark a copy damaged / missed (against the student holding it, if any, with
// `amount` paise charged to their caution deposit), or put a copy that is not
// issued back to available / retired. Returns `{ copy, loan, charge }`.
export async function markCopy(copyId, { status, amount, note }) {
  return (await api.post(`${BASE}/copies/${copyId}/mark`, clean({ status, amount, note }))).data.data;
}

// ── Students ─────────────────────────────────────────────────────────────────

// Typeahead over students. With `libraryId`, `eligible` says whether the
// student may borrow from that library and `reason` why not.
export async function lookupStudents(q, { libraryId, size = 10 } = {}) {
  return (await api.get(`${BASE}/students`, { params: clean({ q, libraryId, size }) })).data.data;
}

// Student header + libraries + stats + every loan (open first) + charges.
export async function getStudentHistory(studentId) {
  return (await api.get(`${BASE}/students/${studentId}`)).data.data;
}

// ── Loans ────────────────────────────────────────────────────────────────────

export async function listLoans(params = {}) {
  return (await api.get(`${BASE}/loans`, { params: clean(params) })).data; // { data, meta }
}

// Name the copy (`copyId` / `copyCode`) or the title (`bookId`: its first
// available copy is picked). Without `dueAt` the library's maximum applies.
export async function issueLoan({ copyId, copyCode, bookId, studentId, libraryId, dueAt, note }) {
  return (await api.post(`${BASE}/loans`, clean({ copyId, copyCode, bookId, studentId, libraryId, dueAt, note }))).data.data;
}

// `libraryId` is the library taking the book back: it must be the one the
// book was issued from (409 wrong_library otherwise).
export async function returnLoan(loanId, { libraryId, note } = {}) {
  return (await api.post(`${BASE}/loans/${loanId}/return`, clean({ libraryId, note }))).data.data;
}

// Approve an extension: the due date moves on by the library's extension days.
export async function extendLoan(loanId, note) {
  return (await api.post(`${BASE}/loans/${loanId}/extend`, clean({ note }))).data.data;
}

// ── Helpers shared by the page ───────────────────────────────────────────────

export function addDays(date, days) {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
}

// A moment as YYYY-MM-DD on the institute's calendar (a date input's value); a calendar day is kept as it is.
export function toInputDate(value) {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return instituteDay(d.getTime());
}

// Minor units ↔ the figure shown and typed, in the row's currency (else the institute's).
// Both go through the shared money module (src/lib/money.js).
export function formatRupees(paise, currency) {
  return formatMoney(paise, { currency });
}

// What was typed, in paise; 0 when it is empty or not an amount (at most two decimals).
export function rupeesToPaise(value) {
  return moneyRupeesToPaise(value) ?? 0;
}

// Physical locations (branches) a library can be at.
export async function listLibraryLocations() {
  const resp = await listLocations({ page: 1, size: 100, filterBy: 'all' });
  const rows = Array.isArray(resp?.data) ? resp.data : [];
  return rows.map((l) => ({ id: Number(l.id), name: l.name || l.locationName || `Location ${l.id}` }));
}

// Batches a library can be assigned to (archived ones are left out by the API).
export async function listLibraryBatches() {
  const rows = await batchesApi.listAllBatches();
  return rows.map((b) => ({ id: Number(b.id), name: b.name || b.batchName || `Batch ${b.id}` }));
}
