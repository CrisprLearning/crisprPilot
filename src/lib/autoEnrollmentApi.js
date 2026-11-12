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
// (yyyy-mm-dd or a number of days), course (catalog code), status (1 | 0) }.
export async function saveAutoEnrollmentMappings(items) {
  const { data } = await api.post(`${BASE}/save-auto-enrollment-mapping`, items);
  return data;
}
