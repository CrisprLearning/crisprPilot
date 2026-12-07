import { api, idempotent } from './api';

// Syllabus Coverage (Academics → Syllabus Coverage): planned versus taught
// per batch, with a projected finish against the exam date. Time is whole
// minutes and days are 'YYYY-MM-DD'. Every write answers with the batch's
// tracker as it now stands. See crispr-api docs/SYLLABUS_COVERAGE_API.md.
const BASE = '/admin/syllabus-coverage';

const clean = (params) => Object.fromEntries(Object.entries(params || {}).filter(([, v]) => v !== '' && v !== null && v !== undefined));

/** Every active batch the admin may see: { rows, filters: { locations, courses, instructors }, today }. */
export async function getCoverageOverview({ locationId, courseId, instructorId, search } = {}) {
  const { data } = await api.get(`${BASE}/overview`, { params: clean({ locationId, courseId, instructorId, search }) });
  return {
    rows: Array.isArray(data?.data) ? data.data : [],
    filters: { locations: data?.filters?.locations || [], courses: data?.filters?.courses || [], instructors: data?.filters?.instructors || [] },
    today: data?.today || '',
  };
}

/** One batch's tracker: batch, plan, examDate, overall, subjects (with their units), mostBehind, window, canManage. */
export async function getCoverageTracker(batchId) {
  const { data } = await api.get(`${BASE}/batches/${batchId}`);
  return data.data;
}

/** What was taught, newest first: classes held and entries marked by hand. */
export async function getCoverageLog(batchId, itemId) {
  const { data } = await api.get(`${BASE}/batches/${batchId}/log`, { params: clean({ itemId }) });
  return Array.isArray(data?.data) ? data.data : [];
}

/** What a plan can be built from: { syllabuses, suggestedSyllabusId, batches, instructors }. */
export async function getCoverageSources(batchId) {
  const { data } = await api.get(`${BASE}/batches/${batchId}/sources`);
  return data.data;
}

/** A syllabus as { id, name, subjects: [{ subject, chapters: [{ id, title, segment }] }] }. */
export async function getCoverageSyllabus(syllabusId) {
  const { data } = await api.get(`${BASE}/syllabuses/${syllabusId}`);
  return data.data;
}

const tracker = ({ data }) => ({ tracker: data.data, result: data.result || null });

export const setCoverageExamDate = (batchId, examDate, { idempotencyKey } = {}) => api
  .put(`${BASE}/batches/${batchId}/exam-date`, { examDate: examDate || null }, idempotent(idempotencyKey)).then(tracker);

export const buildCoveragePlan = (batchId, { syllabusId, defaultMinutes, subjects, replace }, { idempotencyKey } = {}) => api
  .post(`${BASE}/batches/${batchId}/plan/from-syllabus`, { syllabusId, defaultMinutes, subjects: subjects?.length ? subjects : null, replace: !!replace }, idempotent(idempotencyKey)).then(tracker);

export const copyCoveragePlan = (batchId, { fromBatchId, replace }, { idempotencyKey } = {}) => api
  .post(`${BASE}/batches/${batchId}/plan/copy`, { fromBatchId, replace: !!replace }, idempotent(idempotencyKey)).then(tracker);

export const clearCoveragePlan = (batchId, { idempotencyKey } = {}) => api
  .delete(`${BASE}/batches/${batchId}/plan`, idempotent(idempotencyKey)).then(tracker);

export const addCoverageUnit = (batchId, unit, { idempotencyKey } = {}) => api
  .post(`${BASE}/batches/${batchId}/items`, unit, idempotent(idempotencyKey)).then(tracker);

export const updateCoverageUnit = (batchId, itemId, changes, { idempotencyKey } = {}) => api
  .put(`${BASE}/batches/${batchId}/items/${itemId}`, changes, idempotent(idempotencyKey)).then(tracker);

export const bulkUpdateCoverageUnits = (batchId, { items, order }, { idempotencyKey } = {}) => api
  .post(`${BASE}/batches/${batchId}/items/bulk`, { items: items || [], ...(order ? { order } : {}) }, idempotent(idempotencyKey)).then(tracker);

export const deleteCoverageUnit = (batchId, itemId, { idempotencyKey } = {}) => api
  .delete(`${BASE}/batches/${batchId}/items/${itemId}`, idempotent(idempotencyKey)).then(tracker);

export const markCoverage = (batchId, entry, { idempotencyKey } = {}) => api
  .post(`${BASE}/batches/${batchId}/entries`, entry, idempotent(idempotencyKey)).then(tracker);

export const removeCoverageEntry = (batchId, entryId, { idempotencyKey } = {}) => api
  .delete(`${BASE}/batches/${batchId}/entries/${entryId}`, idempotent(idempotencyKey)).then(tracker);
