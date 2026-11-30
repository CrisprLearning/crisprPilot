import { api } from './api';

const BASE = '/admin/residence';

export async function createResidence(payload) {
  const { data } = await api.post(`${BASE}/add`, payload);
  return data;
}

// One page of residences: { data: [residence], pagination: { total, size, currentPage, lastPage } }.
// A residence carries how full it is: occupied, available (places left),
// occupancyRate (0-100) and freeHouses (houses with a place left).
export async function listResidences({ activeOnly = 1, q = '', perPage = 20, page = 1 } = {}) {
  const { data } = await api.get(`${BASE}/list`, {
    params: {
      filterBy: activeOnly ? 'active' : 'all',
      searchKey: q || undefined,
      size: perPage,
      page,
    },
  });
  return data;
}

// What a house can be given: the standard amenities, then the custom ones in use.
export async function listAmenities() {
  const { data } = await api.get(`${BASE}/amenities`);
  return Array.isArray(data?.data) ? data.data : [];
}

// The gateways a residence can take online payments through, with the details of the hostel's own
// account each one needs: [{ name: 'razorpay' | 'zoho_payments', label, fields: [{ key, label,
// secret, required, hint }], webhookEvents }]. They are saved with the residence as
// `gatewayCredentials: { [key]: value }`; a saved secret is never sent back.
export async function listPaymentGateways() {
  const { data } = await api.get(`${BASE}/payment-gateways`);
  return Array.isArray(data?.data) ? data.data : [];
}

// Check the hostel's saved gateway details with a harmless read at the gateway:
// { ok, message, detail? }.
export async function testPaymentGateway(residenceId) {
  const { data } = await api.post(`${BASE}/${residenceId}/payment-gateway/test`);
  return data?.data || { ok: false, message: 'The gateway could not be checked.' };
}

// Which of these students have a place in a residence now:
// [{ candidateId, residenceId, residenceName, house }]; the rest are left out.
export async function listPlacements(candidateIds) {
  if (!candidateIds?.length) return [];
  const { data } = await api.get(`${BASE}/placements`, { params: { candidateIds: candidateIds.join(',') } });
  return Array.isArray(data?.data) ? data.data : [];
}

export async function getResidence(id) {
  const { data } = await api.get(`${BASE}/${id}`);
  return data;
}

export async function updateResidence(id, payload) {
  const { data } = await api.put(`${BASE}/${id}`, payload);
  return data;
}

export async function disableResidence(id) {
  const { data } = await api.patch(`${BASE}/${id}/disable`);
  return data;
}

export async function enableResidence(id) {
  const { data } = await api.patch(`${BASE}/${id}/enable`);
  return data;
}

export async function listHouses(id) {
  const { data } = await api.get(`${BASE}/${id}/houses`);
  return data;
}

// allottedOn ('YYYY-MM-DD', today when left out) is the day the student moves
// in; raiseDeposit also raises the residence's caution deposit as a hostel
// fee invoice. The answer's data.deposit says what happened to it:
// { requested, raised, invoiceId, amount, reason, message }.
export async function mapCandidate({ candidateId, residenceId, house, allottedOn, raiseDeposit }) {
  const { data } = await api.post(`${BASE}/map-candidate`, {
    candidateId, residenceId, house, allottedOn: allottedOn || undefined, raiseDeposit: raiseDeposit ? true : undefined,
  });
  return data;
}

// Ends the student's place on relievedOn and records what was refunded.
export async function relieveCandidate({ candidateId, relievedOn, refundAmount, notes }) {
  const { data } = await api.post(`${BASE}/relieve-candidate`, { candidateId, relievedOn, refundAmount, notes: notes || undefined });
  return data;
}

export async function unmapCandidate(candidateId) {
  const { data } = await api.post(`${BASE}/unmap-candidate`, { candidateId });
  return data;
}

// stay: 'current' for the students staying now, 'past' for the ones relieved.
export async function listResidenceStudents(id, { q = '', perPage = 20, page = 1, stay = 'current' } = {}) {
  const { data } = await api.get(`${BASE}/${id}/students`, {
    params: { searchKey: q || undefined, size: perPage, page, stay },
  });
  return data;
}
