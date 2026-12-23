// eBooks API client: the books students read in the app, and who holds them.
// Backend: crispr-api docs/EBOOKS_API.md, "Admin routes". Success bodies are
// { data } (lists add meta); errors are the standard { error: { code, message } }.

import { api } from './api';
import { batchLabelWithJourney } from './prepJourneys';
import { formatInstitute, instituteInputToDate } from './instituteTime';

const BASE = '/admin/ebooks';

export const MAX_TITLE_LENGTH = 200;
export const MAX_AUTHOR_LENGTH = 120;
export const MAX_URL_LENGTH = 512;
export const MAX_PASSWORD_LENGTH = 128;
export const MAX_PAGE_COUNT = 5000;
export const MAX_CHAPTERS = 300;
export const MAX_PDF_BYTES = 100 * 1024 * 1024;
export const MAX_COVER_BYTES = 5 * 1024 * 1024;
export const COVER_ACCEPT = 'image/jpeg,image/png,image/webp';

export const STATUS_OFF = 0;
export const STATUS_ON = 1;

// The expiry the API stores for access that has no end date.
export const NO_EXPIRY = 1924991999;

function clean(params) {
  const out = {};
  Object.entries(params || {}).forEach(([k, v]) => {
    if (v === undefined || v === null || v === '') return;
    out[k] = v;
  });
  return out;
}

// `meta.canUploadFile` (books list only) is false when the server has no
// private storage for book PDFs, so an upload would be refused.
function paged(data, page, size) {
  return {
    items: Array.isArray(data?.data) ? data.data : [],
    meta: data?.meta || { page, per_page: size, total: 0, last_page: 1 },
  };
}

// ── Books ────────────────────────────────────────────────────────────

export async function listEbooks({ page = 1, size = 20, status, searchKey } = {}) {
  const { data } = await api.get(BASE, { params: clean({ page, size, status, searchKey }) });
  return paged(data, page, size);
}

export async function createEbook(payload) {
  const { data } = await api.post(BASE, payload);
  return data.data;
}

export async function updateEbook(id, payload) {
  const { data } = await api.put(`${BASE}/${id}`, payload);
  return data.data;
}

export async function setEbookStatus(id, status) {
  const { data } = await api.post(`${BASE}/${id}/status`, { status });
  return data.data;
}

// Deletes the book and removes its PDF and cover from storage.
export async function deleteEbook(id) {
  await api.delete(`${BASE}/${id}`);
}

// Stores the PDF in the private book storage (never at a public address) and
// returns its URL, to save as `contentURL`. Refused with a plain message when
// that storage is not set up on the server.
export async function uploadEbookFile(file, { onProgress } = {}) {
  const fd = new FormData();
  fd.append('file', file);
  const { data } = await api.post(`${BASE}/upload-file`, fd, {
    onUploadProgress: (e) => {
      if (onProgress && e.total) onProgress(Math.round((e.loaded / e.total) * 100));
    },
  });
  return data.data.url;
}

// Stores the cover and returns its URL, to save as `coverURL`.
export async function uploadEbookCover(file) {
  const fd = new FormData();
  fd.append('image', file);
  const { data } = await api.post(`${BASE}/upload-cover`, fd);
  return data.data.url;
}

// ── Access ───────────────────────────────────────────────────────────

export async function listEbookBatches(id) {
  const { data } = await api.get(`${BASE}/${id}/batches`);
  return Array.isArray(data?.data) ? data.data : [];
}

export async function listEbookStudents(id, { page = 1, size = 25, batchId, status, searchKey } = {}) {
  const { data } = await api.get(`${BASE}/${id}/students`, {
    params: clean({ page, size, batchId, status, searchKey }),
  });
  return paged(data, page, size);
}

// `expiry` is epoch seconds; left out, the access has no end. Returns how many
// students were given the book.
export async function grantEbookToBatch(id, batchId, expiry) {
  const { data } = await api.post(`${BASE}/${id}/grant-batch`, clean({ batchId, expiry }));
  return Number(data?.data?.students) || 0;
}

// Returns how many students lost access.
export async function revokeEbookFromBatch(id, batchId) {
  const { data } = await api.post(`${BASE}/${id}/revoke-batch`, { batchId });
  return Number(data?.data?.students) || 0;
}

export async function revokeEbookStudent(id, candidateId) {
  await api.post(`${BASE}/${id}/revoke-student`, { candidateId });
}

export async function restoreEbookStudent(id, candidateId) {
  await api.post(`${BASE}/${id}/restore-student`, { candidateId });
}

// Every batch a book can be given to, across list-batches pages: the same
// enrollment endpoint the Class Notes and class-teacher pickers use.
export async function listAllBatches() {
  const rows = [];
  let page = 1;
  let totalPages = 1;
  do {
    // eslint-disable-next-line no-await-in-loop
    const { data } = await api.get('/admin/enrollment/list-batches', {
      params: { page, size: 200, sortBy: 'name', sortOrder: 'ASC' },
    });
    rows.push(...(data?.data || []));
    totalPages = data?.meta?.totalPages || 1;
    page += 1;
  } while (page <= totalPages);
  // `label` is the name with the batch's prep journey, for pickers.
  return rows.map((b) => {
    const name = b.name || `Batch ${b.id}`;
    return { id: Number(b.id), name, label: batchLabelWithJourney(name, b) };
  });
}

// ── Files ────────────────────────────────────────────────────────────

// Each returns an error string if the file can't be used, else null.
export function validateEbookPdf(file) {
  const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name || '');
  if (!isPdf) return 'A book must be a PDF file.';
  if (file.size > MAX_PDF_BYTES) return 'The PDF is larger than 100 MB.';
  return null;
}

export function validateEbookCover(file) {
  if (!COVER_ACCEPT.split(',').includes(file.type)) return 'Use a JPEG, PNG or WebP image.';
  if (file.size > MAX_COVER_BYTES) return 'The cover is larger than 5 MB.';
  return null;
}

// ── Formatting ───────────────────────────────────────────────────────

export function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(n >= 10 * 1024 * 1024 ? 0 : 1)} MB`;
  if (n >= 1024) return `${Math.round(n / 1024)} KB`;
  return `${n} B`;
}

export function hasNoExpiry(expiry) {
  return !Number(expiry) || Number(expiry) >= NO_EXPIRY;
}

export function isExpired(expiry, now = Date.now()) {
  return !hasNoExpiry(expiry) && Number(expiry) * 1000 < now;
}

export function formatDate(epochSeconds) {
  if (!Number(epochSeconds)) return '—';
  return formatInstitute(epochSeconds, { day: '2-digit', month: 'short', year: 'numeric' });
}

export function formatExpiry(expiry) {
  return hasNoExpiry(expiry) ? 'No end date' : formatDate(expiry);
}

// A date input's value (YYYY-MM-DD) to the last second of that day on the institute's clock.
export function dateInputToExpiry(value) {
  if (!value) return undefined;
  const lastMinute = instituteInputToDate(`${value}T23:59`);
  return lastMinute ? Math.floor(lastMinute.getTime() / 1000) + 59 : undefined;
}

// Reading time as hours and minutes: "2h 5m", "45m", "Under 1m".
export function formatReadingTime(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  if (total === 0) return '—';
  if (total < 60) return 'Under 1m';
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  if (hours === 0) return `${minutes}m`;
  return minutes === 0 ? `${hours}h` : `${hours}h ${minutes}m`;
}

// ── Chapters ─────────────────────────────────────────────────────────

// Ordered by start page, then end page; rows without a start page go last.
export function sortChaptersByPage(chapters) {
  const num = (v) => (v === '' || v === null || v === undefined || Number.isNaN(Number(v)) ? Infinity : Number(v));
  return chapters
    .map((chapter, index) => ({ chapter, index }))
    .sort((a, b) => num(a.chapter.startPage) - num(b.chapter.startPage)
      || num(a.chapter.endPage) - num(b.chapter.endPage)
      || a.index - b.index)
    .map(({ chapter }) => chapter);
}

// Why a chapter row can't be saved, else null. `pageCount` may be blank.
export function chapterProblem(chapter, pageCount) {
  const start = Number(chapter.startPage);
  const end = Number(chapter.endPage);
  if (!String(chapter.title).trim()) return 'Enter a title.';
  if (!Number.isInteger(start) || start < 1) return 'The start page must be 1 or more.';
  if (!Number.isInteger(end) || end < start) return 'The end page cannot be before the start page.';
  if (Number(pageCount) > 0 && end > Number(pageCount)) {
    const pages = Number(pageCount);
    return `The book has only ${pages} ${pages === 1 ? 'page' : 'pages'}.`;
  }
  return null;
}

// Chapters whose page ranges overlap: a page can be in one chapter only.
// Returns { [chapter.key]: message } for the later chapter of each clash (by
// start page), measured against whichever earlier chapter reaches furthest.
// Rows that are not valid on their own are skipped; chapterProblem names those.
// The server applies the same rule.
export function chapterOverlaps(chapters) {
  const rows = chapters
    .filter((c) => chapterProblem(c, 0) === null)
    .map((c, index) => ({ key: c.key, index, title: String(c.title).trim(), start: Number(c.startPage), end: Number(c.endPage) }))
    .sort((a, b) => a.start - b.start || a.end - b.end || a.index - b.index);
  const found = {};
  let previous = null;
  rows.forEach((row) => {
    if (previous && row.start <= previous.end) {
      found[row.key] = previous.start === previous.end
        ? `Overlaps “${previous.title}” (page ${previous.start}). A page can be in one chapter only.`
        : `Overlaps “${previous.title}” (pages ${previous.start} to ${previous.end}). A page can be in one chapter only.`;
    }
    if (!previous || row.end > previous.end) previous = row;
  });
  return found;
}
