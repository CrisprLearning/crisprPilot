import { api, apiError } from './api';
import { normalizeAttempt } from './quizApi';

// ─────────────────────────────────────────────────────────────────────────────
// Exam API client — the exam builder (crispr-api app/Modules/Exam,
// `/api/admin/exam`, permission exams.edit).
//
// The module's admin routes are create-exam, create-exam-series and
// list-exam-attempts only: there is no endpoint to list, read, edit or delete
// an exam or a test series, and none to re-evaluate or reset an attempt.
//
// Success bodies are HTTP 200 `{ status: "success", ... }`; errors are
// `{ success: false, error: { code, message } }` with HTTP 422 (several
// problems are joined with "; " in the message).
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
