import { api } from './api';

// ─────────────────────────────────────────────────────────────────────────────
// Recap Tests API client.
//
// Talks to the `RecapTest` backend module (crispr-api app/Modules/RecapTest,
// docs/RECAP_TESTS_API.md): short single-answer quizzes shown to a student
// when a chapter video ends. Base path `<origin>/api/admin/recap-tests`.
// Reads need courseAuthoring.view, writes courseAuthoring.edit.
//
// A test: { id, code (6 characters, assigned by the server), title, brief,
//   timed, durationSeconds, scoringScheme, marks: { right, wrong, unattempted },
//   latexEnabled, totalQuestions, maximumMarks, createdOn, lastUpdatedOn,
//   questions?: [{ id, type: 'text'|'image', text, imageUrl,
//                  options: [{ key: 'A'..'D', text }], answer: 'A'..'D' }] }
// createdOn / lastUpdatedOn are epoch seconds.
// ─────────────────────────────────────────────────────────────────────────────

const BASE = '/admin/recap-tests';

// right / wrong / unattempted marks of the two schemes the API knows.
export const SCORING_SCHEMES = [
  { id: 'plus4_minus1', label: '+4 / −1 / 0', marks: { right: 4, wrong: -1, unattempted: 0 } },
  { id: 'plus1_zero', label: '+1 / 0 / 0', marks: { right: 1, wrong: 0, unattempted: 0 } },
];

export const OPTION_KEYS = ['A', 'B', 'C', 'D'];

// What the API allows; list-recap-tests returns the live values in `limits`.
export const DEFAULT_LIMITS = { maxQuestions: 20, minOptions: 2, maxOptions: 4, durationStep: 5, maxDuration: 3600 };

export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;

// GET /list?page=&size=&searchKey= → { rows, total, totalPages, limits }
// Rows carry no questions.
export async function listRecapTests({ page = 1, size = 20, searchKey = '' } = {}) {
  const params = { page, size };
  if (searchKey) params.searchKey = searchKey;
  const { data } = await api.get(`${BASE}/list`, { params });
  return {
    rows: Array.isArray(data?.data) ? data.data : [],
    total: Number(data?.total) || 0,
    totalPages: Number(data?.totalPages) || 1,
    limits: { ...DEFAULT_LIMITS, ...(data?.limits || {}) },
  };
}

// GET /{id} → the test with its questions and right answers.
export async function getRecapTest(id) {
  const { data } = await api.get(`${BASE}/${encodeURIComponent(id)}`);
  return data?.data;
}

// POST /save — without `id` creates the test (the server assigns its code),
// with `id` replaces its settings and questions. → the saved test.
// body: { id?, title, brief, timed, durationSeconds, scoringScheme,
//         latexEnabled, questions: [{ type, text, imageUrl, options: [{ text }], answer }] }
export async function saveRecapTest(body) {
  const { data } = await api.post(`${BASE}/save`, body);
  return data?.data;
}

// DELETE /{id}
export async function deleteRecapTest(id) {
  await api.delete(`${BASE}/${encodeURIComponent(id)}`);
}

// POST /upload-image (multipart `file`: JPEG, PNG, WebP or GIF up to 2 MB)
// → the imageUrl an image question must carry.
export async function uploadRecapTestImage(file) {
  const form = new FormData();
  form.append('file', file);
  const { data } = await api.post(`${BASE}/upload-image`, form);
  return data?.data?.imageUrl;
}

// 65 → "1 min 5 sec"
export function formatTimer(seconds) {
  const total = Math.max(0, Number(seconds) || 0);
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  const parts = [];
  if (minutes) parts.push(`${minutes} min`);
  if (rest || !minutes) parts.push(`${rest} sec`);
  return parts.join(' ');
}
