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

/**
 * The student app's Community tab for the same selection, for staff:
 * `GET /admin/academics/batch-performance/community`.
 * → { scope, goals: { learnMinutes, questions }, today, week: [×7], streaks, points, badges,
 *     leaderboards: { community | practice: { week | season: { source: 'ranked' | 'points', generatedAt, entries: [{ id, rank, score }] } } },
 *     consistency: { generatedAt, entries: [{ id, rank, learnProgress, practiceProgress, targetProgress, streak }] },
 *     online: { count, learning, practicing },
 *     students: [{ id, name, photo, batchIds, today: { learn, practice, learnSeconds, questions }, week: [{ date, learn, practice } ×7],
 *       streak, bestStreak, activeDays7, lastActiveOn, points, weekPoints, badges: [{ type, count }], badgeCount, online, activity }] }
 */
export async function getBatchCommunity({ batchIds = [], courseId, courseCode } = {}, { signal } = {}) {
  const params = {};
  if (batchIds.length) params.batchIds = batchIds.join(',');
  if (courseId) params.courseId = courseId;
  else if (courseCode) params.courseCode = courseCode;
  return unwrap(await api.get('/admin/academics/batch-performance/community', { params, signal }));
}
