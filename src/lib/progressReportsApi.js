import { api, idempotent, newIdempotencyKey } from './api';

// Progress Reports (Academics → Progress Reports): one PDF report per student
// of a batch for a period, generated on the server, checked here and then
// published to the students and their parents. Days are 'YYYY-MM-DD'; moments
// are epoch seconds. See crispr-api docs/PROGRESS_REPORTS_API.md.
const BASE = '/admin/progress-reports';

const list = (data) => (Array.isArray(data?.data) ? data.data : []);

/** The batches the admin may make reports for: { id, name, type, status, locationName, startDate, students, latestRun }. */
export async function listReportBatches() {
  const { data } = await api.get(`${BASE}/batches`);
  return list(data);
}

/** The sets of reports made for a batch, newest first, and whether the admin may make more. */
export async function listReportRuns(batchId) {
  const { data } = await api.get(`${BASE}/batches/${batchId}/runs`);
  return { runs: list(data), canManage: Boolean(data?.meta?.canManage) };
}

/**
 * The tests the batch took in the period: { key, title, date, takers, max, subjects, average, top, suggested }.
 * With a student, each also says whether they took it (`took`).
 */
export async function listReportTests(batchId, from, to, studentId) {
  const { data } = await api.get(`${BASE}/batches/${batchId}/tests`, { params: { from, to, ...(studentId ? { studentId } : {}) } });
  return list(data);
}

// ── One student (Student 360) ────────────────────────────────────────────────

/** The batches the student is or was in: { id, name, current, joinedOn, leftOn, canManage, … }, current first. */
export async function listStudentReportBatches(candidateId) {
  const { data } = await api.get(`${BASE}/students/${candidateId}/batches`);
  return list(data);
}

/** Every report made for the student, newest first: { id (item), runId, batchId, batchName, title, status, url, published, single, canManage, … }. */
export async function listStudentReports(candidateId) {
  const { data } = await api.get(`${BASE}/students/${candidateId}/reports`);
  return list(data);
}

/** Make one student's report for a batch they are or were in. */
export async function createStudentReport(candidateId, { batchId, title, periodFrom, periodTo, tests }, { idempotencyKey } = {}) {
  const { data } = await api.post(`${BASE}/students/${candidateId}/reports`, { batchId, title, periodFrom, periodTo, tests: tests || null }, idempotent(idempotencyKey));
  return data.data;
}

/** One set of reports with every student's report. */
export async function getReportRun(runId) {
  const { data } = await api.get(`${BASE}/runs/${runId}`);
  return data.data;
}

export async function createReportRun(batchId, { title, periodFrom, periodTo, tests, studentIds }, { idempotencyKey } = {}) {
  const { data } = await api.post(`${BASE}/batches/${batchId}/runs`, { title, periodFrom, periodTo, tests: tests || null, studentIds: studentIds || null }, idempotent(idempotencyKey));
  return data.data;
}

/**
 * Generate the next few waiting reports now: { processed, remaining }. It is
 * called again and again, so each call carries a key of its own.
 */
export async function processReportRun(runId) {
  const { data } = await api.post(`${BASE}/runs/${runId}/process`, {}, idempotent(newIdempotencyKey()));
  return data.data;
}

const itemsBody = (itemIds) => ({ itemIds: itemIds?.length ? itemIds : null });

export const regenerateReports = (runId, itemIds, { idempotencyKey } = {}) => api
  .post(`${BASE}/runs/${runId}/regenerate`, itemsBody(itemIds), idempotent(idempotencyKey)).then(({ data }) => data.data);

export const publishReports = (runId, itemIds, { idempotencyKey } = {}) => api
  .post(`${BASE}/runs/${runId}/publish`, itemsBody(itemIds), idempotent(idempotencyKey)).then(({ data }) => data.data);

export const unpublishReports = (runId, itemIds, { idempotencyKey } = {}) => api
  .post(`${BASE}/runs/${runId}/unpublish`, itemsBody(itemIds), idempotent(idempotencyKey)).then(({ data }) => data.data);

export const deleteReportRun = (runId, { idempotencyKey } = {}) => api
  .delete(`${BASE}/runs/${runId}`, idempotent(idempotencyKey));

/** How a set of reports stands, as a pill. */
export const RUN_STATE = {
  generating: { label: 'Generating', tone: 'processing', icon: 'ti-reload' },
  ready: { label: 'Ready to publish', tone: 'pending', icon: 'ti-time' },
  failed: { label: 'Failed', tone: 'rejected', icon: 'ti-close' },
  partly_published: { label: 'Partly published', tone: 'processing', icon: 'ti-eye' },
  published: { label: 'Published', tone: 'refunded', icon: 'ti-check' },
};

/** How one student's report stands. */
export const ITEM_STATUS = {
  waiting: { label: 'Waiting', tone: 'revoked', icon: 'ti-time' },
  generating: { label: 'Generating', tone: 'processing', icon: 'ti-reload' },
  generated: { label: 'Generated', tone: 'pending', icon: 'ti-file' },
  failed: { label: 'Failed', tone: 'rejected', icon: 'ti-close' },
  published: { label: 'Published', tone: 'refunded', icon: 'ti-check' },
};

export const TREND_TONE = { Improving: 'good', Stable: 'info', Fluctuating: 'warn', 'Needs Attention': 'bad' };

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "July – November 2026", as the report itself names its period. */
export function periodName(from, to) {
  if (!from || !to) return '';
  const [fy, fm] = from.split('-').map(Number);
  const [ty, tm] = to.split('-').map(Number);
  if (fy === ty && fm === tm) return `${MONTHS[fm - 1]} ${fy}`;
  return fy === ty ? `${MONTHS[fm - 1]} – ${MONTHS[tm - 1]} ${ty}` : `${MONTHS[fm - 1]} ${fy} – ${MONTHS[tm - 1]} ${ty}`;
}

/** The first of the month, `back` months before the month of `day` (YYYY-MM-DD). */
export function monthStart(day, back) {
  const [y, m] = day.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 - back, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-01`;
}

/** The day before a YYYY-MM-DD. */
export function dayBefore(day) {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);
}

/** Marks without a trailing .0. */
export function fmtMarks(value) {
  if (value === null || value === undefined) return '-';
  const n = Number(value);
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}
