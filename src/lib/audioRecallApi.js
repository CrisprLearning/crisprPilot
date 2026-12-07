// Audio Recall API client: the audio revision of each eBook, a YouTube video
// or MP3 per chapter. Backend: crispr-api docs/AUDIO_RECALL_API.md, "Admin
// routes". Success bodies are { data } (the list adds meta).

import { api } from './api';

const BASE = '/admin/audio-recalls';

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

// Books, each with its recall (or null). `batchId` keeps one course's books.
export async function listAudioRecalls({ page = 1, size = 20, batchId, searchKey, hasRecall } = {}) {
  const { data } = await api.get(BASE, { params: clean({ page, size, batchId, searchKey, hasRecall }) });
  return {
    items: Array.isArray(data?.data) ? data.data : [],
    meta: data?.meta || { page, per_page: size, total: 0, last_page: 1 },
  };
}

export async function getAudioRecall(bookId) {
  const { data } = await api.get(`${BASE}/${bookId}`);
  return data.data;
}

// Creates the book's recall or replaces what it holds.
export async function saveAudioRecall(bookId, payload) {
  const { data } = await api.put(`${BASE}/${bookId}`, payload);
  return data.data;
}

export async function deleteAudioRecall(bookId) {
  await api.delete(`${BASE}/${bookId}`);
}
