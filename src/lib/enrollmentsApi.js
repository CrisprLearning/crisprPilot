import { api } from './api';

// Every enrollment across all courses (crispr-api, /api/admin/enrollment/registry).
// Seeing the list needs enrollments.view, suspending or restoring access
// enrollments.edit, and the export enrollments.export.
const BASE = '/admin/enrollment/registry';

export const ACCESS_LEVELS = ['Free', 'Premium'];
export const STATES = ['active', 'expired', 'suspended'];

// The list and the export take the same filters:
// { searchKey, catalogIds: [id], accessLevel: 'Free' | 'Premium', state, expiryFrom, expiryTo } (dates YYYY-MM-DD).
function filterParams({ searchKey, catalogIds, accessLevel, state, expiryFrom, expiryTo } = {}) {
  return {
    searchKey: searchKey?.trim() || undefined,
    catalogIds: catalogIds?.length ? catalogIds.join(',') : undefined,
    accessLevel: accessLevel || undefined,
    state: state || undefined,
    expiryFrom: expiryFrom || undefined,
    expiryTo: expiryTo || undefined,
  };
}

// Resolves with { rows, total, totalPages }. A row is
// { id, student: { id, name, email, mobile }, course: { id, code, title, type },
//   accessLevel, state: 'active' | 'expired' | 'suspended', enrolledOn, expiresOn, source, updatedAt }.
export async function listEnrollments(filters, { page = 1, size = 20, sortBy = 'enrolledOn', sortOrder = 'DESC' } = {}, config) {
  const { data } = await api.get(BASE, { ...config, params: { ...filterParams(filters), page, size, sortBy, sortOrder } });
  return { rows: data?.data || [], total: data?.meta?.total || 0, totalPages: data?.meta?.last_page || 1 };
}

// The courses that have enrollments: [{ id, code, title, type }].
export async function listEnrollmentCourses() {
  const { data } = await api.get(`${BASE}/courses`);
  return data?.data || [];
}

// Downloads the filtered list as a CSV file.
export async function exportEnrollments(filters) {
  const response = await api.get(`${BASE}/export`, { params: filterParams(filters), responseType: 'blob' });
  const named = /filename="?([^";]+)"?/.exec(response.headers?.['content-disposition'] || '');
  const url = URL.createObjectURL(response.data);
  const link = document.createElement('a');
  link.href = url;
  link.download = named ? named[1] : 'enrollments.csv';
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

// Both resolve with the updated row.
export async function suspendEnrollment(id) {
  const { data } = await api.post(`${BASE}/${id}/suspend`);
  return data.data;
}

export async function restoreEnrollment(id) {
  const { data } = await api.post(`${BASE}/${id}/restore`);
  return data.data;
}
