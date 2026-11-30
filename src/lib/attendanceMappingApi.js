import { api } from './api';

const BASE = '/admin/attendance-mapping';

function clean(params) {
  const out = {};
  Object.entries(params || {}).forEach(([key, value]) => {
    if (value === undefined || value === null || value === '') return;
    out[key] = value;
  });
  return out;
}

// GET /admin/attendance-mapping/list
// Returns { success, data: [...], pagination: { total, size, currentPage, lastPage } }
export async function listMappings({
  id,
  search,
  userId,
  userType,
  filterBy,
  locationId,
  batchId,
  sortBy = 'id',
  sortOrder = 'DESC',
  page = 1,
  size = 20,
} = {}) {
  const { data } = await api.get(`${BASE}/list`, {
    params: clean({ id, search, userId, userType, filterBy, locationId, batchId, sortBy, sortOrder, page, size }),
  });
  return data;
}

// POST /admin/attendance-mapping/add
// accessProvidedAt is optional (server defaults to now); status defaults to 1=ACTIVE.
// batchId (the student's batch) is optional; accessExpiryAt omitted or 0 = never expires.
// 409 error.code: biometric_key_in_use | user_already_mapped | attendance_mapping_exists;
// 422 error.fields.batchId when the student isn't in that batch.
export async function createMapping({
  key,
  userId,
  userType,
  accessExpiryAt,
  locationId,
  batchId,
  status,
} = {}) {
  const { data } = await api.post(`${BASE}/add`, clean({
    key, userId, userType, accessExpiryAt, locationId, batchId, status,
  }));
  return data;
}

// PUT /admin/attendance-mapping/{id} — at least one of accessExpiryAt / status.
export async function updateMapping(id, { accessExpiryAt, status } = {}) {
  const { data } = await api.put(`${BASE}/${id}`, clean({ accessExpiryAt, status }));
  return data;
}

// POST /admin/attendance-mapping/{id}/revoke → status 2 (REVOKED); returns the row.
export async function revokeMapping(id) {
  const { data } = await api.post(`${BASE}/${id}/revoke`);
  return data;
}

// GET /admin/attendance-mapping/unmapped — punches of keys that map to nobody.
// status: open | applied | all. Returns { success, data: [...], open, pagination }.
export async function listUnmappedPunches({ dateFrom, dateTo, locationId, status = 'open', search, page = 1, size = 20 } = {}) {
  const { data } = await api.get(`${BASE}/unmapped`, { params: clean({ dateFrom, dateTo, locationId, status, search, page, size }) });
  return data;
}

// POST /admin/attendance-mapping/unmapped/{id}/apply — count today's punch for the person the key now maps to.
// 409 error.code: key_not_mapped | key_ambiguous | unmapped_punch_not_today | unmapped_punch_already_applied.
export async function applyUnmappedPunch(id) {
  const { data } = await api.post(`${BASE}/unmapped/${id}/apply`);
  return data;
}
