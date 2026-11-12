import { api, apiError, apiFieldErrors } from './api';
import { listLocations } from './locationsApi';

// ─────────────────────────────────────────────────────────────────────────────
// Library API client.
//
// Catalog (titles) → copies (one physical book each, with its own unique code
// and shelf location) → loans (a copy issued to an enrolled student with a due
// date). Full backend contract: LIBRARY_API_CONTRACT.md. The CrisprPilotApp
// mobile app reads the same endpoints (docs/LIBRARY_API_CONTRACT.md there).
//
// Base path resolves to `<origin>/api/admin/library` — the shared `api` axios
// instance already prefixes `/api` and injects X-Access-Token.
//
// Every function calls the live endpoint and rejects on failure; callers run
// the error through `libraryError()` and show their error state. There is no
// sample-data fallback.
// ─────────────────────────────────────────────────────────────────────────────

const BASE = '/admin/library';

export const COPY_STATUS = {
  available: { label: 'Available', tone: 'success' },
  issued: { label: 'Issued', tone: 'info' },
  damaged: { label: 'Damaged', tone: 'warning' },
  lost: { label: 'Lost', tone: 'danger' },
  retired: { label: 'Retired', tone: 'muted' },
};

export const COPY_CONDITIONS = ['good', 'fair', 'damaged'];

export const DEFAULT_LOAN_DAYS = 14;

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

export async function getLibraryStats() {
  return (await api.get(`${BASE}/stats`)).data.data;
}

// ── Catalog (titles) ─────────────────────────────────────────────────────────

export async function listBooks(params = {}) {
  return (await api.get(`${BASE}/books`, { params: clean(params) })).data; // { data, meta }
}

// Title + its copies (with current holder) + every loan across those copies.
export async function getBook(id) {
  return (await api.get(`${BASE}/books/${id}`)).data.data;
}

// `body.copies` + `body.location` create that many copies up front, coded
// `<codePrefix>-01`, `-02`, …
export async function createBook(body) {
  return (await api.post(`${BASE}/books`, body)).data.data;
}

export async function updateBook(id, body) {
  return (await api.patch(`${BASE}/books/${id}`, body)).data.data;
}

export async function deleteBook(id) {
  await api.delete(`${BASE}/books/${id}`);
}

// ── Copies ───────────────────────────────────────────────────────────────────

export async function addCopies(bookId, body) {
  return (await api.post(`${BASE}/books/${bookId}/copies`, body)).data.data;
}

export async function updateCopy(copyId, body) {
  return (await api.patch(`${BASE}/copies/${copyId}`, body)).data.data;
}

// Resolve a scanned / typed copy code to the copy, its title and its current
// loan (if any). 404 when no copy carries that code.
export async function lookupCopy(code) {
  return (await api.get(`${BASE}/copies/lookup`, { params: { code } })).data.data;
}

// ── Students ─────────────────────────────────────────────────────────────────

// Typeahead over students. Each row carries `eligible` (enrolled in an active
// batch) plus `batchName`, so the picker can show why someone can't borrow.
export async function lookupStudents(q, { size = 10 } = {}) {
  return (await api.get(`${BASE}/students`, { params: clean({ q, size }) })).data.data;
}

// Student header + stats + every loan (open first, newest first).
export async function getStudentHistory(studentId) {
  return (await api.get(`${BASE}/students/${studentId}`)).data.data;
}

// ── Loans ────────────────────────────────────────────────────────────────────

export async function listLoans(params = {}) {
  return (await api.get(`${BASE}/loans`, { params: clean(params) })).data; // { data, meta }
}

export async function issueLoan({ copyId, copyCode, studentId, dueAt, note }) {
  const body = clean({ copyId, copyCode, studentId, dueAt, note });
  return (await api.post(`${BASE}/loans`, body)).data.data;
}

export async function returnLoan(loanId, { condition, note } = {}) {
  const body = clean({ condition, note });
  return (await api.post(`${BASE}/loans/${loanId}/return`, body)).data.data;
}

export async function extendLoan(loanId, dueAt) {
  return (await api.post(`${BASE}/loans/${loanId}/extend`, { dueAt })).data.data;
}

export async function deleteLoan(loanId) {
  await api.delete(`${BASE}/loans/${loanId}`);
}

// ── Helpers shared by the page ───────────────────────────────────────────────

export function defaultDueDate(days = DEFAULT_LOAN_DAYS) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d;
}

// `YYYY-MM-DD` (local) → ISO string at 23:59 local that day.
export function dueDateToIso(dateStr) {
  if (!dateStr) return null;
  const [y, m, d] = String(dateStr).split('-').map(Number);
  if (!y || !m || !d) return null;
  return new Date(y, m - 1, d, 23, 59, 0, 0).toISOString();
}

export function toInputDate(value) {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// Physical library locations (branches) for the copy location picker, from
// the shared locations API.
export async function listLibraryLocations() {
  const resp = await listLocations({ page: 1, size: 100, filterBy: 'all' });
  const rows = Array.isArray(resp?.data) ? resp.data : [];
  return rows.map((l) => ({ id: String(l.id), name: l.name || l.locationName || `Location ${l.id}` }));
}
