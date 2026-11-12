import { api } from './api';

/**
 * Batch Performance (Academics): the parent portal's Student 360 figures
 * added up over the students of one or more batches, from
 * crispr-api `GET /admin/academics/batch-performance` (see
 * CrisprTechApp/crispr-api/docs/BATCH_PERFORMANCE_API.md).
 *
 * Both calls return the `data` payload; envelope errors surface through
 * the shared api client (err.apiError / err.message).
 */

function unwrap(res) {
  const body = res?.data;
  if (body && typeof body === 'object' && body.status && body.status !== 'success') {
    throw new Error(body.error?.message || body.message || 'Request failed');
  }
  return body?.data ?? null;
}

/** Every batch (with member count and course ids) and every course (with the batches enrolled in it). */
export async function getBatchPerformanceOptions() {
  return unwrap(await api.get('/admin/academics/batch-performance/options'));
}

/**
 * The consolidated report. Pass `batchIds` (array) and/or a course
 * (`courseId` or `courseCode`); a course alone means every batch enrolled
 * in it, and the course chosen is the one whose lectures are measured.
 */
export async function getBatchPerformance({ batchIds = [], courseId, courseCode } = {}, { signal } = {}) {
  const params = {};
  if (batchIds.length) params.batchIds = batchIds.join(',');
  if (courseId) params.courseId = courseId;
  else if (courseCode) params.courseCode = courseCode;
  return unwrap(await api.get('/admin/academics/batch-performance', { params, signal }));
}
