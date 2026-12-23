import { api, apiError, idempotent, newIdempotencyKey } from './api';
import { batchLabelWithJourney, journeyOf } from './prepJourneys';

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
  const { status, code, message, fields, extra } = apiError(err, 'Request failed');
  // `extra` is what the body carries beside `error` (create-quiz lists the
  // question ids it stopped on as `unverified` and `withoutAnswer`).
  return { status, code, message, fields, extra: extra || {} };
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

// Epoch seconds → milliseconds. Anything that is not a real date (0, or a
// legacy placeholder such as 1 or 2, i.e. before the year 2000) counts as not set.
const EARLIEST_REAL_EPOCH = 946684800; // 1 Jan 2000
export function realEpoch(epochSeconds) {
  const n = Number(epochSeconds);
  return n >= EARLIEST_REAL_EPOCH ? n : 0;
}

function toMillis(epochSeconds) {
  const n = realEpoch(epochSeconds);
  return n ? n * 1000 : null;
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
    // PUBLISHED (students see it) or DRAFT (hidden from students, cannot be started).
    status: row.statusName || (Number(row.status) === 1 ? 'PUBLISHED' : 'DRAFT'),
    // A quiz can be edited until a student attempts it or one of its sittings
    // starts; editBlockedReason says which, in a sentence for staff.
    editable: row.editable !== false,
    editBlockedReason: row.editBlockedReason || '',
    // The batches the quiz is on, across its instances; startAt / endAt span
    // their windows (null where a batch has no limit on that side).
    batchIds: Array.isArray(batchIds) ? batchIds.map(String) : [],
    instancesCount: Number(row.instancesCount) || 0,
    batchesCount: Number(row.batchesCount) || 0,
    // An older quiz every student can open, until it is added to a batch.
    openToAll: Number(row.type) !== 2,
    // Being taken right now: a batch's window is open, or someone is mid-attempt.
    liveNow: Boolean(row.liveNow),
    writingCount: Number(row.writingCount) || 0,
    attemptsCount: row.attemptsCount != null ? Number(row.attemptsCount) : null,
  };
}

// ── Exam Start Keys ──────────────────────────────────────────────────────────
// Each batch of a quiz instance can have a 6 digit code its students type to
// start the quiz. Batches may share a code; a batch without one starts freely.

export function isStartKey(value) {
  return /^\d{6}$/.test(String(value ?? ''));
}

export function randomStartKey() {
  const n = window.crypto.getRandomValues(new Uint32Array(1))[0] % 1000000;
  return String(n).padStart(6, '0');
}

// POST /api/admin/quiz/create-quiz[?skip-verification=1]
// body: {
//   title, brief, terms, duration, totalQuestions, markingScheme (marks per
//   question, a whole number), challengeQuestionAllowed, multipleAttemptsAllowed,
//   questionsData: [{ o, qi, ms }]
// }
// `uniqueID` is optional; the server generates one. → { id, displayKey, uniqueID }
// A quiz is made without a schedule or batches: it reaches students once it
// is added to batches (addQuizToBatches below).
// Refusals: 422 validation_error with `fields` (title, duration 1–1440 whole
// minutes, markingScheme / ms 1–100 whole marks, at least one question that
// exists in the practice bank, totalQuestions matching);
// 422 unverified_questions / questions_without_answer (with
// `unverified` and `withoutAnswer` id lists) until sent with skipVerification.
export async function createQuiz(body, { skipVerification = false } = {}) {
  const { data } = await api.post(`${BASE}/create-quiz`, body, {
    params: skipVerification ? { 'skip-verification': 1 } : undefined,
  });
  return { id: data?.id, displayKey: data?.displayKey, uniqueID: data?.uniqueID };
}

// GET /api/admin/quiz/get-quiz?id=
// One quiz as the wizard reopens it for editing:
// → { quiz: { id, displayKey, uniqueID, title, brief, terms, duration,
//     markingScheme, challengeQuestionAllowed, multipleAttemptsAllowed,
//     totalQuestions, status }, questions: [{ qi, o, ms, bundleId, inBank }]
//     (in quiz order; inBank false for a question whose bundle was removed),
//     editable, editBlockedReason }
export async function getQuizForEdit(quizId) {
  const { data } = await api.get(`${BASE}/get-quiz`, { params: { id: quizId } });
  return {
    quiz: data?.quiz || null,
    questions: Array.isArray(data?.questions) ? data.questions : [],
    editable: data?.editable !== false,
    editBlockedReason: data?.editBlockedReason || '',
  };
}

// POST /api/admin/quiz/update-quiz?id=[&skip-verification=1]
// The create-quiz body, saved over the quiz in place (same refusals). 409
// quiz_locked, with the reason as the message, once a student has attempted
// it or one of its sittings has started. Sittings still to come keep the
// quiz and get the new content. → { id, displayKey, uniqueID, eventsRenamed }
export async function updateQuiz(quizId, body, { skipVerification = false } = {}) {
  const { data } = await api.post(`${BASE}/update-quiz`, body, {
    params: { id: quizId, ...(skipVerification ? { 'skip-verification': 1 } : {}) },
  });
  return { id: data?.id, displayKey: data?.displayKey, uniqueID: data?.uniqueID };
}

// POST /api/admin/quiz/set-quiz-status?id= — body { status: 'DRAFT' | 'PUBLISHED' }
// → { quizStatus, changed, message }. Moving to Draft is refused with 409
// quiz_in_progress while it is going on, and 409 quiz_has_upcoming_sittings
// (extra.sittings) while sittings are still to come.
export async function setQuizStatus(quizId, status) {
  const { data } = await api.post(`${BASE}/set-quiz-status`, { status }, { params: { id: quizId } });
  return { status: data?.quizStatus, changed: Boolean(data?.changed), message: data?.message || '' };
}

// GET /api/admin/quiz/list-all-quizzes
// sortBy: title | questions | duration | schedule | createdAt
// status: published | draft (both when left out)
// → { rows, total, totalPages }
export async function listQuizzes({ page = 1, size = 10, searchKey, sortBy, sortOrder, status } = {}) {
  const { data } = await api.get(`${BASE}/list-all-quizzes`, {
    params: clean({ page, size, searchKey, sortBy, sortOrder, status }),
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

// ── Quiz instances ───────────────────────────────────────────────────────────
// An instance is one sitting of a quiz for a set of batches. Each batch of an
// instance has its own time window and exam start key, and the attempts
// started through it are filed under the instance (its own rank list and
// class average). crispr-api docs/QUIZ_INSTANCES_API.md.

function normalizeFigures(row) {
  return {
    attempts: Number(row?.attempts) || 0,
    students: Number(row?.students) || 0,
    completed: Number(row?.completed) || 0,
    inProgress: Number(row?.inProgress) || 0,
    averageScore: row?.averageScore != null ? Number(row.averageScore) : null,
  };
}

function normalizeInstances(data) {
  return {
    quiz: {
      id: data?.quiz?.id,
      title: data?.quiz?.title ?? '',
      duration: Number(data?.quiz?.duration) || 0,
      openToAll: Boolean(data?.quiz?.openToAll),
    },
    instances: (data?.instances || []).map((instance) => ({
      id: instance.id,
      label: instance.label ?? '',
      // Results: students see their response sheets once they are published;
      // solutions stay open 24 hours from then, or without limit once every
      // sitting of the quiz is over (solutionsUntil null while open).
      results: {
        publishedAt: toMillis(instance.results?.publishedAt),
        canPublish: Boolean(instance.results?.canPublish),
        closesAt: toMillis(instance.results?.closesAt),
        solutionsOpen: Boolean(instance.results?.solutionsOpen),
        solutionsUntil: toMillis(instance.results?.solutionsUntil),
        summary: instance.results?.summary || null,
      },
      ...normalizeFigures(instance),
      batches: (instance.batches || []).map((batch) => ({
        // null for a batch that was taken off the instance but still has attempts.
        id: batch.id ?? null,
        batchId: batch.batchId != null ? String(batch.batchId) : null,
        batchName: batch.batchName ?? '',
        startAt: toMillis(batch.scheduledStart),
        endAt: toMillis(batch.scheduledEnd),
        startKey: batch.startKey || '',
        removed: Boolean(batch.removed),
        // The Online Quiz event on the batch's timetable this row follows, if any.
        schedule: batch.schedule
          ? { id: batch.schedule.id, name: batch.schedule.name ?? '', date: batch.schedule.date, published: Boolean(batch.schedule.published) }
          : null,
        ...normalizeFigures(batch),
      })),
    })),
    // Attempts made outside any instance (a course quiz, or before instances).
    unassigned: normalizeFigures(data?.unassigned),
  };
}

// GET /api/admin/quiz/list-quiz-instances?id=
export async function listQuizInstances(quizId) {
  const { data } = await api.get(`${BASE}/list-quiz-instances`, { params: { id: quizId } });
  return normalizeInstances(data);
}

// POST /api/admin/quiz/add-quiz-to-batches?id=
// body: { instanceId? (a new instance when left out), label?, batches:
// [{ batchId, startKey? }] } and either
//   timetable: { date: 'YYYY-MM-DD', startMin, endMin, confirmOtherBatches? }
//     — also puts an Online Quiz event on the batches' schedule that day
//     (a draft schedule is made for batches without one), or
//   scheduledStart / scheduledEnd (epoch seconds, 0 = open throughout).
// → { instanceId, schedules: [{ id, name, date, published, created }], ...instances }
// Refusals: 409 batch_window_overlap (the batch already has the quiz then),
// 409 event_overlap (the schedule has another event then), 409
// schedule_covers_other_batches (extra.schedules names them; send again with
// confirmOtherBatches), 422 past_date / validation_error / invalid_start_key.
export async function addQuizToBatches(quizId, body) {
  const { data } = await api.post(`${BASE}/add-quiz-to-batches`, body, { params: { id: quizId } });
  return { instanceId: data?.instanceId, schedules: data?.schedules || [], ...normalizeInstances(data) };
}

// POST /api/admin/quiz/update-quiz-instance-batch?id=<row id>
// body: { startKey?, scheduledStart?, scheduledEnd? } → the quiz's instances.
// 409 window_follows_schedule when the row follows a timetable event.
export async function updateQuizInstanceBatch(rowId, body) {
  const { data } = await api.post(`${BASE}/update-quiz-instance-batch`, body, { params: { id: rowId } });
  return normalizeInstances(data);
}

// POST /api/admin/quiz/remove-quiz-instance-batch?id=<row id> → the quiz's instances.
export async function removeQuizInstanceBatch(rowId) {
  const { data } = await api.post(`${BASE}/remove-quiz-instance-batch`, null, { params: { id: rowId } });
  return normalizeInstances(data);
}

// POST /api/admin/quiz/rename-quiz-instance?id= — body { label }
export async function renameQuizInstance(instanceId, label) {
  const { data } = await api.post(`${BASE}/rename-quiz-instance`, { label }, { params: { id: instanceId } });
  return normalizeInstances(data);
}

// POST /api/admin/quiz/remove-quiz-instance?id= — 409 instance_has_attempts once attempted.
export async function removeQuizInstance(instanceId) {
  const { data } = await api.post(`${BASE}/remove-quiz-instance`, null, { params: { id: instanceId } });
  return normalizeInstances(data);
}

// POST /api/admin/quiz/publish-quiz-instance-results?id=
// Scores every response sheet of the instance, stores the class figures and
// lets its students see their results. → { evaluated, inProgress, summary,
// ...instances }. 409 instance_still_open until every batch's window has
// closed; 409 no_attempts when nobody completed it. Publishing again
// re-scores (after an answer key was corrected).
export async function publishQuizInstanceResults(instanceId) {
  const { data } = await api.post(`${BASE}/publish-quiz-instance-results`, null, { params: { id: instanceId } });
  return { evaluated: Number(data?.evaluated) || 0, inProgress: Number(data?.inProgress) || 0, summary: data?.summary || null, ...normalizeInstances(data) };
}

// GET /api/admin/quiz/live-quiz-monitor?id=
// The quiz as it is being taken right now: a seat per student, with progress,
// live score, time left and when their answers last reached the server.
// Worked out on every read; the monitoring screen polls it every 10 seconds.
// → { serverTime, syncWarningSeconds, focusAlertSeconds, quiz, sittings,
//     counts: { writing, completed, timeUp, notSyncing, notInFocus }, seats }
// Times are epoch seconds, as sent: the screen ticks them against serverTime.
function normalizeMonitor(data) {
  return {
    serverTime: Number(data?.serverTime) || Math.floor(Date.now() / 1000),
    syncWarningSeconds: Number(data?.syncWarningSeconds) || 15,
    focusAlertSeconds: Number(data?.focusAlertSeconds) || 60,
    quiz: data?.quiz || {},
    sittings: data?.sittings || [],
    counts: data?.counts || {},
    seats: data?.seats || [],
  };
}

export async function getLiveQuizMonitor(quizId) {
  const { data } = await api.get(`${BASE}/live-quiz-monitor`, { params: { id: quizId } });
  return normalizeMonitor(data);
}

// What the invigilator can do to one student's attempt from the monitor.
// Each answers the monitor afresh. A fresh Idempotency-Key goes with every
// call: pausing, resuming and pausing again within seconds are three acts.
//   POST /pause-quiz-attempt?id=   the student's clock stands still (409 attempt_paused / attempt_ended)
//   POST /resume-quiz-attempt?id=  it runs again, the paused time given back (409 attempt_not_paused)
//   POST /end-quiz-attempt?id=     the attempt is handed in as it stands (409 attempt_ended)
async function proctor(action, attemptId) {
  const { data } = await api.post(`${BASE}/${action}-quiz-attempt`, null, idempotent(newIdempotencyKey(), { params: { id: attemptId } }));
  return normalizeMonitor(data);
}
export const pauseQuizAttempt = (attemptId) => proctor('pause', attemptId);
export const resumeQuizAttempt = (attemptId) => proctor('resume', attemptId);
export const endQuizAttempt = (attemptId) => proctor('end', attemptId);

// GET /api/admin/quiz/quiz-attempt-sheet?id=<attemptId>
// The response sheet as it stands: { generatedAt, quiz, student, attempt (the
// stored attempt untouched, submissionData keyed by question id), responses:
// [{ number, questionId, questionDisplayKey, answer, mode, secondsSpent }] in
// the order the student saw the questions }.
export async function getQuizAttemptSheet(attemptId) {
  const { data } = await api.get(`${BASE}/quiz-attempt-sheet`, { params: { id: attemptId } });
  const { status, ...sheet } = data || {};
  return sheet;
}

// ── Attempts ─────────────────────────────────────────────────────────────────

// An attempt row of list-quiz-attempts (the exam module's rows have the same
// columns). finalScore is stored as marks × 100, strikeRate as percent × 100;
// status 2 = ended. email is null for a caller without students.view.
export function normalizeAttempt(row) {
  const ended = Number(row.status) === 2;
  const journey = journeyOf(row);
  return {
    id: row.attemptId,
    studentId: row.candidateId,
    // The instance and batch the attempt was started through; null outside one.
    instanceId: row.instanceId ?? null,
    batchId: row.batchId != null ? String(row.batchId) : null,
    // The prep journey the attempt was made under ('' on older attempts).
    journeyKey: journey.key,
    journeyLabel: journey.label,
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
// filterBy: completed | pending; sortBy: name | score | time | status;
// instance: an instance id, or 'none' for attempts outside any instance;
// batches: batch ids within it.
export async function listQuizAttempts(quizId, { page = 1, size = 10, searchKey, filterBy, sortBy, sortOrder, instance, batches } = {}) {
  const { data } = await api.get(`${BASE}/list-quiz-attempts`, {
    params: clean({ id: quizId, page, size, searchKey, filterBy, sortBy, sortOrder, instance, batches: batches?.length ? batches.join(',') : undefined }),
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
//         avgTime, verified, challenged, hasSolution, solutionUrl, answer, text } —
// subject / chapter / level are names; imageUrl / solutionUrl are the stored
// files' addresses, answer the stored answer and text the question as text
// (each null where there is none).
export async function listBundleQuestions(bundleId) {
  const { data } = await api.get(`${BASE}/list-quiz-questions`, { params: { bundle: bundleId } });
  return (data?.data || []).map((q) => ({ ...q, bundleId }));
}

// POST /api/admin/quiz/add-single-quiz-question
// body: { questionSetReferenceNumber (bundle id), imageData (base64 data URI),
//         questionType, answerType, answerValue, questionMode, ocrText, level,
//         averageTimeToSolveProblem, verified, classificationLevel1,
//         classificationLevel2 } → { id, questionURL }
//
// The server saves nothing when it refuses: 422 validation_error (with
// `fields`), 404 bundle_not_found, 502 image_not_stored, 500 question_not_saved.
// `options.idempotencyKey` is sent as the Idempotency-Key. Give each question
// of a batch its own: without one, a question identical to the one just sent
// (two identical pages) is taken for a double submit and not added.
export async function addPracticeQuestion(body, options = {}) {
  const { data } = await api.post(`${BASE}/add-single-quiz-question`, body, idempotent(options.idempotencyKey));
  // An image was sent, so the answer must name where it was stored.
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

// Every student batch, across list-batches pages: { id, name, label, journeyLabel, courses: [{ id, title }] }.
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
  return rows.map((b) => {
    const name = b.name || `Batch ${b.id}`;
    return {
      id: String(b.id),
      name,
      // What a picker shows: the name with the batch's prep journey.
      label: batchLabelWithJourney(name, b),
      journeyLabel: journeyOf(b).label,
      courses: (b.courses || []).map((c) => ({ id: String(c.id), title: c.title || `Course ${c.id}` })),
    };
  });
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
