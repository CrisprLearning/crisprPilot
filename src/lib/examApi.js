import { api, apiError } from './api';
import { normalizeAttempt } from './quizApi';

// ─────────────────────────────────────────────────────────────────────────────
// Exam API client — the exam builder (crispr-api app/Modules/Exam,
// `/api/admin/exam`). Reading exams and test series needs exams.view or
// exams.edit, changing them (and listing attempts) exams.edit, deleting one
// exams.delete. There is no endpoint to re-evaluate or reset an attempt.
//
// Success bodies are HTTP 200 `{ status: "success", ... }`; errors are
// `{ success: false, error: { code, message } }`: 422 for a refused body
// (several problems are joined with "; " in the message), 404 for an unknown
// exam or series, 409 when the row is still in use.
// ─────────────────────────────────────────────────────────────────────────────

const BASE = '/admin/exam';

// Marks the exam engine awards (ExamReportService): fixed for every exam.
export const EXAM_MARKS_CORRECT = 4;
export const EXAM_MARKS_WRONG = -1;

export function examError(err) {
  const { status, code, message } = apiError(err, 'Request failed');
  return { status, code, message };
}

// POST /create-exam[?skip-verification=1]
// body: { title, brief, terms, image, duration, totalQuestions,
//         numberOfSections, challengeQuestionAllowed, switchSectionsAllowed,
//         markingSchemeOverall,
//         sectionsData: [{ order, name, duration, totalQuestions (≥ 2),
//                          questions: [{ o, qi }] }] }
// `qi` is a question-bank question id. Unverified questions are refused
// unless skipVerification is set.
export async function createExam(body, { skipVerification = false } = {}) {
  const { data } = await api.post(`${BASE}/create-exam`, body, {
    params: skipVerification ? { 'skip-verification': 1 } : undefined,
  });
  return data;
}

// ── Exams ────────────────────────────────────────────────────────────────────

export const EXAM_STATUS_ACTIVE = 1;
export const EXAM_STATUS_INACTIVE = 0;
export const EXAM_TITLE_MAX = 100;
export const EXAM_PAGE_MAX = 100;

// GET /exams?page=&size=&searchKey=&status=active|inactive&sortBy=&sortOrder=
// sortBy: id | title | duration | totalQuestions | status | createdAt | lastUpdatedAt.
// → { rows: [{ id, displayKey, title, brief, duration, totalQuestions,
//              numberOfSections, maxMarks, status (1 active | 0 inactive),
//              sections: [{ order, name, duration, totalQuestions }],
//              attempts, completedAttempts, seriesCount, createdAt, lastUpdatedAt }],
//     total, totalPages, counts: { all, active, inactive } }
// `counts` are of the exams matching the search, whatever their status.
// Timestamps are epoch seconds.
export async function listExams({ page = 1, size = 10, searchKey, status, sortBy, sortOrder } = {}, config) {
  const params = { page, size };
  if (searchKey) params.searchKey = searchKey;
  if (status) params.status = status;
  if (sortBy) params.sortBy = sortBy;
  if (sortOrder) params.sortOrder = sortOrder;
  const { data } = await api.get(`${BASE}/exams`, { ...config, params });
  return {
    rows: data?.data || [],
    total: Number(data?.meta?.total) || 0,
    totalPages: Number(data?.meta?.totalPages) || 0,
    counts: data?.meta?.counts || { all: 0, active: 0, inactive: 0 },
  };
}

// Every exam matching the filters, across pages (for pickers).
export async function listAllExams({ status, sortBy = 'title', sortOrder = 'asc' } = {}) {
  const all = [];
  let page = 1;
  for (;;) {
    // eslint-disable-next-line no-await-in-loop
    const { rows, total } = await listExams({ page, size: EXAM_PAGE_MAX, status, sortBy, sortOrder });
    all.push(...rows);
    if (rows.length < EXAM_PAGE_MAX || all.length >= total) break;
    page += 1;
  }
  return all;
}

// GET /exams/{id} → the list fields plus { image, terms,
//   challengeQuestionAllowed, switchSectionsAllowed, markingSchemeOverall,
//   marksCorrect, marksWrong, sectionsData (as stored, with each section's
//   questions [{ o, qi, … }]), series: [{ id, displayKey }] }.
export async function getExam(examId, config) {
  const { data } = await api.get(`${BASE}/exams/${examId}`, config);
  return data.data;
}

// PUT /exams/{id}[?skip-verification=1] — the body is create-exam's and
// replaces the exam; `image` is kept when it is not sent. 409
// exam_has_attempts when the sections differ and the exam has been attempted.
export async function updateExam(examId, body, { skipVerification = false } = {}) {
  const { data } = await api.put(`${BASE}/exams/${examId}`, body, {
    params: skipVerification ? { 'skip-verification': 1 } : undefined,
  });
  return data;
}

// PATCH /exams/{id}/status — candidates only see active exams.
export async function setExamStatus(examId, status) {
  const { data } = await api.patch(`${BASE}/exams/${examId}/status`, { status });
  return data;
}

// POST /exams/{id}/duplicate → { id, displayKey, title } of the copy, which
// is inactive and in no series.
export async function duplicateExam(examId) {
  const { data } = await api.post(`${BASE}/exams/${examId}/duplicate`);
  return data.data;
}

// DELETE /exams/{id} — 409 exam_in_series / exam_has_attempts while in use.
export async function deleteExam(examId) {
  const { data } = await api.delete(`${BASE}/exams/${examId}`);
  return data;
}

// ── Test series ──────────────────────────────────────────────────────────────

// A series entry's accessType.
export const SERIES_ACCESS_COMPLIMENTARY = 1;
export const SERIES_ACCESS_FULL = 2;

// GET /series?page=&size=&searchKey=&status=active|inactive
// → { rows: [{ id, displayKey, active (1 | 0), examCount, complimentaryCount,
//              exams: [{ testId, accessType, multipleAttemptsAllowed,
//                        reAttemptPeriod, solutionAccessType, …as stored,
//                        title, duration, totalQuestions, numberOfSections,
//                        examStatus }],   // title … examStatus are null for a deleted exam
//              products: [{ id, code, title, status }],   // catalog products selling it
//              attempts, createdAt, lastUpdatedAt }],
//     total, totalPages }
// A series has no name of its own; students see the product's title.
export async function listExamSeries({ page = 1, size = 10, searchKey, status } = {}, config) {
  const params = { page, size };
  if (searchKey) params.searchKey = searchKey;
  if (status) params.status = status;
  const { data } = await api.get(`${BASE}/series`, { ...config, params });
  return {
    rows: data?.data || [],
    total: Number(data?.meta?.total) || 0,
    totalPages: Number(data?.meta?.totalPages) || 0,
  };
}

// GET /series/{id} → one row of listExamSeries.
export async function getExamSeries(seriesId, config) {
  const { data } = await api.get(`${BASE}/series/${seriesId}`, config);
  return data.data;
}

// PUT /series/{id} — { examsIncluded?, active? }. examsIncluded replaces the
// series' exams (same entries as createExamSeries); an exam already in the
// series may stay after it was made inactive, an added one must be active.
export async function updateExamSeries(seriesId, changes) {
  const { data } = await api.put(`${BASE}/series/${seriesId}`, changes);
  return data;
}

// DELETE /series/{id} — 409 series_on_sale while a catalog product sells it.
export async function deleteExamSeries(seriesId) {
  const { data } = await api.delete(`${BASE}/series/${seriesId}`);
  return data;
}

// POST /create-exam-series
// body: { examsIncluded: [{ testId, accessType (1 complimentary | 2 full
//         access), multipleAttemptsAllowed (0 | 1), reAttemptPeriod (0 or > 1),
//         solutionAccessType (0–3), scheduledExam?, scheduleStart?,
//         scheduleEnd? }] }
// → the new series' display key.
export async function createExamSeries(examsIncluded) {
  const { data } = await api.post(`${BASE}/create-exam-series`, { examsIncluded });
  return data?.data;
}

// ── Attempts ─────────────────────────────────────────────────────────────────

// GET /list-exam-attempts?id=&page=&size=&searchKey=&filterBy=&sortBy=&sortOrder=
// At most 100 per page. Rows have the same columns as quiz attempts.
export async function listExamAttempts(examId, { page = 1, size = 100, sortBy = 'time', sortOrder = 'desc' } = {}) {
  const { data } = await api.get(`${BASE}/list-exam-attempts`, {
    params: { id: examId, page, size, sortBy, sortOrder },
  });
  return {
    rows: (data?.data || []).map(normalizeAttempt),
    total: Number(data?.meta?.total) || 0,
  };
}

// Every attempt on an exam, across pages.
export async function listAllExamAttempts(examId) {
  const size = 100;
  const all = [];
  let page = 1;
  for (;;) {
    // eslint-disable-next-line no-await-in-loop
    const { rows, total } = await listExamAttempts(examId, { page, size });
    all.push(...rows);
    if (rows.length < size || all.length >= total) break;
    page += 1;
  }
  return all;
}
