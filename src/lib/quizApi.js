import { api, apiError } from './api';

// ─────────────────────────────────────────────────────────────────────────────
// Quiz API client.
//
// Talks to the `quiz` backend module (crispr-api app/Modules/Quiz): quizzes
// built from practice-question bundles, the attempts made on them, and the
// practice question bank itself. Base path resolves to `<origin>/api/admin/quiz`
// — the shared `api` axios instance already prefixes `/api` and injects
// X-Access-Token.
//
// Success bodies are HTTP 200 `{ status: "success", ... }`. Errors follow the
// house contract (crispr-api docs/API_ERRORS.md):
// HTTP <status> `{ success: false, error: { code, message, fields? } }`.
// axios rejects on non-2xx, so callers run the error through `quizError()`.
// ─────────────────────────────────────────────────────────────────────────────

const BASE = '/admin/quiz';

// The API caps list pages at 100 rows.
const MAX_PAGE_SIZE = 100;

export function quizError(err) {
  const { status, code, message, fields } = apiError(err, 'Request failed');
  return { status, code, message, fields };
}

function clean(params) {
  return Object.fromEntries(Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== ''));
}

function parseJson(value, fallback) {
  if (value == null || value === '') return fallback;
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

function toMillis(epochSeconds) {
  const n = Number(epochSeconds);
  return n > 0 ? n * 1000 : null;
}

// ── Quizzes ──────────────────────────────────────────────────────────────────

// A quiz_config row as the console uses it. Marks: the quiz is scored from the
// per-question `ms` in questionsData (a question without one is worth 1), so
// the maximum is their sum; the server's own total (totalQuestions ×
// markingScheme) is used when questionsData can't be read.
export function normalizeQuiz(row) {
  if (!row) return null;
  const questions = parseJson(row.questionsData, null);
  const fromQuestions = Array.isArray(questions) && questions.length > 0
    ? questions.reduce((sum, q) => sum + (q?.ms != null ? Number(q.ms) || 0 : 1), 0)
    : null;
  const batchIds = parseJson(row.quizLimitedToBatches, []);
  return {
    id: row.id,
    displayKey: row.displayKey ?? '',
    uniqueID: row.uniqueID ?? '',
    title: row.title ?? '',
    description: row.brief ?? '',
    totalQuestions: row.totalQuestions != null ? Number(row.totalQuestions) : null,
    duration: row.duration != null ? Number(row.duration) : null,
    markingScheme: row.markingScheme != null ? Number(row.markingScheme) : null,
    maximumMarks: fromQuestions ?? (row.calculatedTotalMarks != null ? Number(row.calculatedTotalMarks) : null),
    multipleAttemptsAllowed: Number(row.multipleAttemptsAllowed) === 1,
    startAt: toMillis(row.scheduledStart),
    endAt: toMillis(row.scheduledEnd),
    createdAt: toMillis(row.createdAt),
    active: Number(row.status) === 1,
    batchIds: Array.isArray(batchIds) ? batchIds.map(String) : [],
    attemptsCount: row.attemptsCount != null ? Number(row.attemptsCount) : null,
  };
}

// POST /api/admin/quiz/create-quiz[?skip-verification=1]
// body: {
//   title, brief, terms, duration, totalQuestions, markingScheme (marks per
//   question, a whole number), challengeQuestionAllowed, multipleAttemptsAllowed,
//   quizLimitedToBatches: [batchId], scheduledStart, scheduledEnd (epoch
//   seconds), questionsData: [{ o, qi, ms }]
// }
// `uniqueID` is optional; the server generates one. → { displayKey, uniqueID }
export async function createQuiz(body, { skipVerification = false } = {}) {
  const { data } = await api.post(`${BASE}/create-quiz`, body, {
    params: skipVerification ? { 'skip-verification': 1 } : undefined,
  });
  return { displayKey: data?.displayKey, uniqueID: data?.uniqueID };
}

// GET /api/admin/quiz/list-all-quizzes
// sortBy: title | questions | duration | schedule | createdAt
// → { rows, total, totalPages }
export async function listQuizzes({ page = 1, size = 10, searchKey, sortBy, sortOrder } = {}) {
  const { data } = await api.get(`${BASE}/list-all-quizzes`, {
    params: clean({ page, size, searchKey, sortBy, sortOrder }),
  });
  return {
    rows: (data?.data || []).map(normalizeQuiz),
    total: Number(data?.meta?.total) || 0,
    totalPages: Number(data?.meta?.totalPages) || 1,
  };
}

// There is no read-one endpoint; a quiz is found by paging the list.
export async function findQuiz(id) {
  let page = 1;
  for (;;) {
    // eslint-disable-next-line no-await-in-loop
    const { rows, totalPages } = await listQuizzes({ page, size: MAX_PAGE_SIZE });
    const hit = rows.find((q) => String(q.id) === String(id));
    if (hit) return hit;
    if (rows.length === 0 || page >= totalPages) return null;
    page += 1;
  }
}

// ── Attempts ─────────────────────────────────────────────────────────────────

// An attempt row of list-quiz-attempts (the exam module's rows have the same
// columns). finalScore is stored as marks × 100, strikeRate as percent × 100;
// status 2 = ended. email is null for a caller without students.view.
export function normalizeAttempt(row) {
  const ended = Number(row.status) === 2;
  return {
    id: row.attemptId,
    studentId: row.candidateId,
    studentName: row.name ?? '',
    studentEmail: row.email ?? '',
    rollNumber: row.rollNumber ?? '',
    status: ended ? 'completed' : 'in-progress',
    score: ended && row.finalScore != null ? Number(row.finalScore) / 100 : null,
    strikeRate: ended && row.strikeRate != null ? Number(row.strikeRate) / 100 : null,
    startedAt: toMillis(row.startTime),
    completedAt: ended ? toMillis(row.actualEndTime) : null,
  };
}

// GET /api/admin/quiz/list-quiz-attempts?id=
// filterBy: completed | pending; sortBy: name | score | time | status
export async function listQuizAttempts(quizId, { page = 1, size = 10, searchKey, filterBy, sortBy, sortOrder } = {}) {
  const { data } = await api.get(`${BASE}/list-quiz-attempts`, {
    params: clean({ id: quizId, page, size, searchKey, filterBy, sortBy, sortOrder }),
  });
  return {
    rows: (data?.data || []).map(normalizeAttempt),
    total: Number(data?.meta?.total) || 0,
  };
}

// Every attempt on a quiz, across pages.
export async function listAllQuizAttempts(quizId) {
  const all = [];
  let page = 1;
  for (;;) {
    // eslint-disable-next-line no-await-in-loop
    const { rows, total } = await listQuizAttempts(quizId, { page, size: MAX_PAGE_SIZE, sortBy: 'time', sortOrder: 'desc' });
    all.push(...rows);
    if (rows.length < MAX_PAGE_SIZE || all.length >= total) break;
    page += 1;
  }
  return all;
}

// GET /api/admin/quiz/fetch-students-attempted-quiz?id=
// One row per candidate with their best result; this client only reads the
// summary over all attempts: { total, completed, pending, averageScore }.
export async function getQuizAttemptStats(quizId) {
  const { data } = await api.get(`${BASE}/fetch-students-attempted-quiz`, {
    params: { id: quizId, page: 1, size: 1 },
  });
  const stats = data?.meta?.stats || {};
  return {
    total: Number(stats.total) || 0,
    completed: Number(stats.completed) || 0,
    pending: Number(stats.pending) || 0,
  };
}

// POST /api/admin/quiz/force-evalue-quiz-for-given-attempts?id=
// body: { attemptIds: [] } — only ended attempts of that quiz are re-scored.
// → { processed, failed, totalRequested }
export async function forceEvaluateQuizAttempts(quizId, attemptIds) {
  const { data } = await api.post(`${BASE}/force-evalue-quiz-for-given-attempts`, { attemptIds }, {
    params: { id: quizId },
  });
  return data?.meta || { processed: 0, failed: 0, totalRequested: attemptIds.length };
}

// ── Practice question bundles ────────────────────────────────────────────────

function normalizeBundle(row) {
  return {
    id: row.id,
    title: row.title ?? '',
    createdAt: toMillis(row.createdAt),
  };
}

// GET /api/admin/quiz/list-question-bundles — active bundles, newest first.
export async function listQuestionBundles({ page = 1, size = 10, searchKey } = {}) {
  const { data } = await api.get(`${BASE}/list-question-bundles`, {
    params: clean({ page, size, searchKey }),
  });
  return {
    rows: (data?.data || []).map(normalizeBundle),
    total: Number(data?.meta?.total) || 0,
    totalPages: Number(data?.meta?.totalPages) || 1,
  };
}

// Every active bundle, across pages.
export async function listAllQuestionBundles() {
  const all = [];
  let page = 1;
  for (;;) {
    // eslint-disable-next-line no-await-in-loop
    const { rows, totalPages } = await listQuestionBundles({ page, size: MAX_PAGE_SIZE });
    all.push(...rows);
    if (rows.length === 0 || page >= totalPages) break;
    page += 1;
  }
  return all;
}

// POST /api/admin/quiz/initialise-question-bundle-upload — body { title } → bundleId
export async function createQuestionBundle(title) {
  const { data } = await api.post(`${BASE}/initialise-question-bundle-upload`, { title });
  return data?.bundleId;
}

// POST /api/admin/quiz/remove-question-bundle?id= — retires the bundle, its
// questions and their stored images.
export async function removeQuestionBundle(bundleId) {
  const { data } = await api.post(`${BASE}/remove-question-bundle`, null, { params: { id: bundleId } });
  return data;
}

// GET /api/admin/quiz/list-quiz-questions?bundle=
// rows: { id, displayKey, hasImage, imageUrl, subject, chapter, level, rating,
//         avgTime, verified, challenged, hasSolution, solutionUrl, answer } —
// subject / chapter / level are names; imageUrl / solutionUrl are the stored
// files' addresses and answer the stored answer (null where there is none).
export async function listBundleQuestions(bundleId) {
  const { data } = await api.get(`${BASE}/list-quiz-questions`, { params: { bundle: bundleId } });
  return (data?.data || []).map((q) => ({ ...q, bundleId }));
}

// POST /api/admin/quiz/add-single-quiz-question
// body: { questionSetReferenceNumber (bundle id), imageData (base64 data URI),
//         questionType, answerType, answerValue, questionMode, ocrText, level,
//         averageTimeToSolveProblem, verified, classificationLevel1,
//         classificationLevel2 } → { id, questionURL }
export async function addPracticeQuestion(body) {
  const { data } = await api.post(`${BASE}/add-single-quiz-question`, body);
  // The server stores the row even when it could not store the image (not a
  // JPEG/PNG/WebP/GIF, or the file storage refused it) and reports no error;
  // the missing URL is the only sign.
  if (body.imageData && !data?.questionURL) {
    const err = new Error('The question image could not be stored. Use a JPEG, PNG, WebP or GIF image.');
    err.apiError = { status: 0, code: 'image_not_stored', message: err.message, fields: null, extra: {} };
    throw err;
  }
  return { id: data?.id, questionURL: data?.questionURL ?? null };
}

// POST /api/admin/quiz/update-single-quiz-question?id=
// Only these fields are written: averageTimeToSolveProblem, verified,
// classificationLevel1 (subject code), classificationLevel2 (chapter number),
// level (1–3), answerValue.
export async function updatePracticeQuestion(questionId, changes) {
  const { data } = await api.post(`${BASE}/update-single-quiz-question`, changes, { params: { id: questionId } });
  return data;
}

// ── Codes behind the names list-quiz-questions returns ───────────────────────
// (crispr-api App\Support\Questions\QuestionLabels and App\Support\Syllabus\Chapters.)

export const SUBJECT_CODES = { Biology: 1, Chemistry: 2, Mathematics: 3, Physics: 4 };
export const LEVEL_CODES = { Easy: 1, Medium: 2, Hard: 3 };

// Chapters are numbered 1–127 in this order of code prefix; within a prefix
// the chapter's own number follows on (1P01 → 1, 1C01 → 16, …).
const CHAPTER_OFFSETS = { '1P': 0, '1C': 15, '1M': 29, '1B': 45, '2P': 67, '2C': 82, '2M': 98, '2B': 111 };

export function chapterNumberForCode(code) {
  const match = /^([12][PCMB])(\d{2})$/.exec(String(code || ''));
  if (!match) return 0;
  return CHAPTER_OFFSETS[match[1]] + Number(match[2]);
}

// ── Student batches (enrollment module) ──────────────────────────────────────

// Every student batch, across list-batches pages: { id, name, courses: [{ id, title }] }.
export async function listAllStudentBatches() {
  const rows = [];
  let page = 1;
  let totalPages = 1;
  do {
    // eslint-disable-next-line no-await-in-loop
    const { data } = await api.get('/admin/enrollment/list-batches', {
      params: { page, size: 200, sortBy: 'name', sortOrder: 'ASC' },
    });
    rows.push(...(data?.data || []));
    totalPages = Number(data?.meta?.totalPages) || 1;
    page += 1;
  } while (page <= totalPages);
  return rows.map((b) => ({
    id: String(b.id),
    name: b.name || `Batch ${b.id}`,
    courses: (b.courses || []).map((c) => ({ id: String(c.id), title: c.title || `Course ${c.id}` })),
  }));
}

// The ids of the candidates mapped to any of the given batches.
export async function listCandidateIdsInBatches(batchIds) {
  const ids = new Set();
  if (!batchIds.length) return ids;
  const size = 500;
  let page = 1;
  for (;;) {
    // eslint-disable-next-line no-await-in-loop
    const { data } = await api.get('/admin/enrollment/list-candidates-in-batches', {
      params: { batchIds: batchIds.join(','), page, size },
    });
    const rows = data?.data || [];
    rows.forEach((r) => ids.add(String(r.id)));
    if (rows.length < size) break;
    page += 1;
  }
  return ids;
}
