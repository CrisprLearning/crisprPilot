import { api } from './api';

const BASE = '/admin/config';

// GET /admin/config/get-auto-enrollment-mapping → { data: [{ id, course (catalog
// code), type, validityType: 'FIXED_DATE' | 'COUNTER', validityDuration, status }] }
// Only active mappings are returned.
export async function getAutoEnrollmentMappings() {
  const { data } = await api.get(`${BASE}/get-auto-enrollment-mapping`);
  return Array.isArray(data?.data) ? data.data : [];
}

// POST /admin/config/save-auto-enrollment-mapping — body is a list of
// { id (-1 for a new mapping), type: 'fixed-date' | 'duration', value
// (dd-mm-yyyy, or "N D" for days / "N M" for months), course (catalog code of
// a course or test series), status (1 | 0) }. The server stores dates as
// dd-mm-yyyy and durations as "N D" whatever form it gets, refuses books and
// merchandise, and refuses (409) a second active mapping for a course.
export async function saveAutoEnrollmentMappings(items) {
  const { data } = await api.post(`${BASE}/save-auto-enrollment-mapping`, items);
  return data;
}
