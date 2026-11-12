import { api } from './api';

// Admission workflow API, written against ADMISSIONS_API_CONTRACT.md. Until
// crispr-api serves these routes the page shows its error state.
const BASE = '/admin/admissions';

function unwrap(data) {
  // Server envelope: { success, data, meta? }
  if (data && typeof data === 'object' && 'data' in data) return data.data;
  return data;
}

export async function listCourses() {
  const { data } = await api.get(`${BASE}/courses`);
  return unwrap(data) || [];
}

export async function listApplications(courseId) {
  const { data } = await api.get(`${BASE}/courses/${courseId}/applications`);
  return unwrap(data) || [];
}

export async function listBatches(courseId) {
  const { data } = await api.get(`${BASE}/courses/${courseId}/batches`);
  return unwrap(data) || [];
}

// Returns { applications, failed: [{ id, message }] }; some emails can fail
// while the rest go out.
export async function sendInvites(ids) {
  const { data } = await api.post(`${BASE}/applications/send-invite`, { ids });
  return unwrap(data);
}

export async function moveToShortlist(id) {
  const { data } = await api.post(`${BASE}/applications/${id}/move-to-shortlist`);
  return unwrap(data);
}

export async function sendSelectionLetter(id) {
  const { data } = await api.post(`${BASE}/applications/${id}/send-selection-letter`);
  return unwrap(data);
}

export async function confirmSelection(id) {
  const { data } = await api.post(`${BASE}/applications/${id}/confirm-selection`);
  return unwrap(data);
}

export async function mapToBatch(id, batchId) {
  const { data } = await api.post(`${BASE}/applications/${id}/map-to-batch`, { batchId });
  return unwrap(data);
}
