// Daily Practice API client: the practice sets students get in the app, their
// chapters and questions, and the batches that have them.
// Backend: crispr-api docs/DPP_API.md, "Admin routes". Success bodies are
// { data }; errors are the standard { error: { code, message, fields? } }.

import { api } from './api';

const BASE = '/admin/dpp';

export const STATUS_OFF = 0;
export const STATUS_ON = 1;

function clean(params) {
  const out = {};
  Object.entries(params || {}).forEach(([k, v]) => {
    if (v === undefined || v === null || v === '') return;
    out[k] = v;
  });
  return out;
}

// ── Sets ─────────────────────────────────────────────────────────────

export async function listSets({ status, searchKey } = {}) {
  const { data } = await api.get(BASE, { params: clean({ status, searchKey }) });
  return Array.isArray(data?.data) ? data.data : [];
}

// The set with its chapters, hidden ones included.
export async function getSet(id) {
  const { data } = await api.get(`${BASE}/${id}`);
  return data.data;
}

export async function createSet(payload) {
  const { data } = await api.post(BASE, payload);
  return data.data;
}

export async function updateSet(id, payload) {
  const { data } = await api.put(`${BASE}/${id}`, payload);
  return data.data;
}

export async function setSetStatus(id, status) {
  const { data } = await api.post(`${BASE}/${id}/status`, { status });
  return data.data;
}

export async function deleteSet(id) {
  await api.delete(`${BASE}/${id}`);
}

// ── Access ───────────────────────────────────────────────────────────

export async function listSetBatches(id) {
  const { data } = await api.get(`${BASE}/${id}/batches`);
  return Array.isArray(data?.data) ? data.data : [];
}

// `expiry` is epoch seconds; left out, the access has no end. Returns how many
// students are in the batch.
export async function grantSetToBatch(id, batchId, expiry) {
  const { data } = await api.post(`${BASE}/${id}/grant-batch`, clean({ batchId, expiry }));
  return Number(data?.data?.students) || 0;
}

export async function revokeSetFromBatch(id, batchId) {
  await api.post(`${BASE}/${id}/revoke-batch`, { batchId });
}

// ── Chapters ─────────────────────────────────────────────────────────

export async function createChapter(setId, payload) {
  const { data } = await api.post(`${BASE}/${setId}/chapters`, payload);
  return data.data;
}

export async function updateChapter(id, payload) {
  const { data } = await api.put(`${BASE}/chapters/${id}`, payload);
  return data.data;
}

export async function setChapterStatus(id, status) {
  const { data } = await api.post(`${BASE}/chapters/${id}/status`, { status });
  return data.data;
}

export async function deleteChapter(id) {
  await api.delete(`${BASE}/chapters/${id}`);
}

// Every chapter of the set, in the new order. Returns the chapters.
export async function reorderChapters(setId, chapterIds) {
  const { data } = await api.post(`${BASE}/${setId}/chapters/reorder`, { chapterIds });
  return Array.isArray(data?.data) ? data.data : [];
}

// ── Questions ────────────────────────────────────────────────────────

// { chapter, questions }: the questions easy first, as students get them.
export async function listQuestions(chapterId) {
  const { data } = await api.get(`${BASE}/chapters/${chapterId}/questions`);
  return { chapter: data?.data?.chapter || null, questions: data?.data?.questions || [] };
}

export async function createQuestion(chapterId, payload) {
  const { data } = await api.post(`${BASE}/chapters/${chapterId}/questions`, payload);
  return data.data;
}

export async function updateQuestion(id, payload) {
  const { data } = await api.put(`${BASE}/questions/${id}`, payload);
  return data.data;
}

export async function deleteQuestion(id) {
  await api.delete(`${BASE}/questions/${id}`);
}

// All or none. Returns how many were added.
export async function importQuestions(chapterId, questions) {
  const { data } = await api.post(`${BASE}/chapters/${chapterId}/questions/import`, { questions });
  return Number(data?.data?.added) || 0;
}

// Every question of the chapter, in the new order.
export async function reorderQuestions(chapterId, questionIds) {
  await api.post(`${BASE}/chapters/${chapterId}/questions/reorder`, { questionIds });
}

// Stores a question or option picture and returns its URL.
export async function uploadImage(file) {
  const fd = new FormData();
  fd.append('image', file);
  const { data } = await api.post(`${BASE}/upload-image`, fd);
  return data.data.url;
}

// ── One student's practice ───────────────────────────────────────────

// GET /admin/dpp/students/{id}/progress?page=&size= (students.view) → the
// chapters the student has answered in, last practised first:
// { items: [{ chapterId, title, subject, set: { id, title }, questions,
//     mix: { easy, medium, hard }, attempted, correct, incorrect, skipped,
//     remaining, seconds, sessions, lastPractisedAt (epoch seconds) }],
//   total, totalPages, summary: { chapters, attempted, correct, seconds } }
// `skipped` are questions left unanswered before the last one answered;
// `remaining` those after it. `summary` covers every chapter, not the page.
export async function getStudentDppProgress(candidateId, { page = 1, size = 10 } = {}, config = {}) {
  const { data } = await api.get(`${BASE}/students/${candidateId}/progress`, { ...config, params: { page, size } });
  return {
    items: Array.isArray(data?.data) ? data.data : [],
    total: Number(data?.meta?.total) || 0,
    totalPages: Math.max(1, Number(data?.meta?.last_page) || 1),
    summary: data?.meta?.summary || { chapters: 0, attempted: 0, correct: 0, seconds: 0 },
  };
}
