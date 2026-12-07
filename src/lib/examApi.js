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

// Each exam has its own marking scheme (marksCorrect, marksWrong; an
// unanswered question is 0). Every question type is all or nothing: an answer
// that matches the key exactly earns marksCorrect, any other answer
// marksWrong. Exams made before the scheme could be chosen are +4 / −1. Once a
// student has attempted the exam its scheme cannot change (409).
export const EXAM_MARKS_CORRECT_DEFAULT = 4;
export const EXAM_MARKS_WRONG_DEFAULT = -1;
export const EXAM_MARKS_CORRECT_MAX = 20;
export const EXAM_MARKS_WRONG_MAX = 10;   // the most a wrong answer can lose
export const EXAM_MARKING_PRESETS = [
  { correct: 4, wrong: -1 },
  { correct: 4, wrong: 0 },
  { correct: 1, wrong: 0 },
  { correct: 3, wrong: -1 },
];

// "+4 / −1", "+1 / 0".
export function markingLabel(correct, wrong) {
  const c = Number(correct);
  const w = Number(wrong);
  return `+${c} / ${w < 0 ? `−${Math.abs(w)}` : '0'}`;
}

// The scheme of an exam read from the API: +4 / −1 when it has none.
export function examMarking(exam) {
  const correct = Number(exam?.marksCorrect);
  const wrong = Number(exam?.marksWrong);
  return {
    correct: Number.isFinite(correct) && correct > 0 ? correct : EXAM_MARKS_CORRECT_DEFAULT,
    wrong: Number.isFinite(wrong) && exam?.marksWrong !== null && exam?.marksWrong !== undefined ? wrong : EXAM_MARKS_WRONG_DEFAULT,
  };
}

// What is wrong with a scheme typed by staff, as one sentence; '' when fine.
// The same rules the API applies.
export function markingProblem(correct, wrong) {
  const c = Number(correct);
  const w = Number(wrong);
  if (String(correct).trim() === '' || !Number.isInteger(c) || c < 1 || c > EXAM_MARKS_CORRECT_MAX) {
    return `Marks for a correct answer must be a whole number from 1 to ${EXAM_MARKS_CORRECT_MAX}.`;
  }
  if (String(wrong).trim() === '' || !Number.isInteger(w) || w > 0 || w < -EXAM_MARKS_WRONG_MAX) {
    return `Marks deducted for a wrong answer must be a whole number from 0 to ${EXAM_MARKS_WRONG_MAX}.`;
  }
  if (-w > c) return 'A wrong answer cannot lose more marks than a correct answer earns.';
  return '';
}

export function examError(err) {
  const { status, code, message } = apiError(err, 'Request failed');
  return { status, code, message };
}

// POST /create-exam[?skip-verification=1]
// body: { title, brief, terms, image, duration, totalQuestions,
//         numberOfSections, challengeQuestionAllowed, switchSectionsAllowed,
//         markingSchemeOverall, status (1 publish | 2 draft; 1 when left out),
//         marksCorrect (1–20), marksWrong (0 to −10, never more than
//         marksCorrect lost; +4 / −1 when left out),
//         sectionsData: [{ order, name, duration, totalQuestions (≥ 2),
//                          questions: [{ o, qi }] }] }
// `qi` is a question-bank question id. Unverified questions are refused
// unless skipVerification is set. 422 too when a section name is used twice
// (compared trimmed, whatever the case), a question is not in the question
// bank, or a question is used more than once in the exam: one sentence each,
// naming the section and the question, joined with "; ".
export async function createExam(body, { skipVerification = false } = {}) {
  const { data } = await api.post(`${BASE}/create-exam`, body, {
    params: skipVerification ? { 'skip-verification': 1 } : undefined,
  });
  return data;
}

// ── Exams ────────────────────────────────────────────────────────────────────

// A draft is hidden from students and cannot be started, like an inactive
// exam; it is the state of an exam still being prepared. A published exam can
// go back to draft only while no student has started it.
export const EXAM_STATUS_ACTIVE = 1;
export const EXAM_STATUS_INACTIVE = 0;
export const EXAM_STATUS_DRAFT = 2;
export const EXAM_TITLE_MAX = 100;
export const EXAM_PAGE_MAX = 100;

// GET /exams?page=&size=&searchKey=&status=active|inactive|draft&sortBy=&sortOrder=
// sortBy: id | title | duration | totalQuestions | status | createdAt | lastUpdatedAt.
// → { rows: [{ id, displayKey, title, brief, duration, totalQuestions,
//              numberOfSections, maxMarks, marksCorrect, marksWrong,
//              status (1 active | 0 inactive | 2 draft),
//              sections: [{ order, name, duration, totalQuestions }],
//              attempts, completedAttempts, seriesCount, createdAt, lastUpdatedAt }],
//     total, totalPages, counts: { all, active, inactive, draft } }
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
    counts: { all: 0, active: 0, inactive: 0, draft: 0, ...(data?.meta?.counts || {}) },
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
//   sectionsData (as stored, with each section's
//   questions [{ o, qi, … }]), series: [{ id, displayKey }] }.
export async function getExam(examId, config) {
  const { data } = await api.get(`${BASE}/exams/${examId}`, config);
  return data.data;
}

// PUT /exams/{id}[?skip-verification=1] — the body is create-exam's and
// replaces the exam; `image` is kept when it is not sent, the marking scheme
// and the status when they are not sent. 409 exam_has_attempts when the
// sections or the marking scheme differ and the exam has been attempted, or
// when status 2 (draft) is sent for an exam a student has started.
export async function updateExam(examId, body, { skipVerification = false } = {}) {
  const { data } = await api.put(`${BASE}/exams/${examId}`, body, {
    params: skipVerification ? { 'skip-verification': 1 } : undefined,
  });
  return data;
}

// PATCH /exams/{id}/status — { status: 1 | 0 | 2 }; candidates only see active
// exams. 409 exam_has_attempts for a move to draft once a student started it.
export async function setExamStatus(examId, status) {
  const { data } = await api.patch(`${BASE}/exams/${examId}/status`, { status });
  return data;
}

// POST /exams/{id}/duplicate → { id, displayKey, title } of the copy, which
// is a draft in no series, with the same marking scheme.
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
// → { rows: [{ id, displayKey, name, description (null when not set),
//              active (1 | 0), examCount, complimentaryCount,
//              exams: [{ testId, accessType, multipleAttemptsAllowed,
//                        reAttemptPeriod, solutionAccessType, …as stored,
//                        title, duration, totalQuestions, numberOfSections,
//                        examStatus }],   // title … examStatus are null for a deleted exam
//              products: [{ id, code, title, status }],   // catalog products selling it
//              attempts, createdAt, lastUpdatedAt }],
//     total, totalPages }
// Students see a series under its catalog product's title; its own name is
// for staff, and names a series that no product sells. searchKey also looks
// at the name.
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

// PUT /series/{id} — { name?, description?, examsIncluded?, active? }. name is
// at most 100 characters; '' clears name or description. examsIncluded replaces the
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
// body: { name?, description?, examsIncluded: [{ testId, accessType (1 complimentary | 2 full
//         access), multipleAttemptsAllowed (0 | 1), reAttemptPeriod (0 or > 1),
//         solutionAccessType (0–3), scheduledExam?, scheduleStart?,
//         scheduleEnd? }] }
// reAttemptPeriod is the wait before another attempt, in seconds.
// solutionAccessType: 0 solutions never shown, 1 for a limited time after the
// attempt (solutionAccessStart to solutionAccessEnd, seconds after it ends),
// 2 between two dates (the same two fields, epoch seconds), 3 any time after.
// → the new series' display key.
export async function createExamSeries(examsIncluded, details = {}) {
  const { data } = await api.post(`${BASE}/create-exam-series`, { ...details, examsIncluded });
  return data?.data;
}

export const SERIES_NAME_MAX = 100;

// What staff call a series: its own name, else "Series #id".
export function seriesName(series) {
  const name = String(series?.name || '').trim();
  return name || `Series #${series?.id}`;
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
