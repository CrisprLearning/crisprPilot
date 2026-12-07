import { api } from './api';

// Hostel Leave Tracker (crispr-api docs/HOSTEL_LEAVE_TRACKER_API.md): leave
// parents raise for students staying in one of the residences, and who is in each
// night. Not academic leave. Times are 'YYYY-MM-DDTHH:MM' on the institute's clock.
const BASE = '/admin/residence/leaves';

export const NOTE_MAX = 300;
export const RANGE_MAX_DAYS = 31;

// { today, counts: { all, pending, approved, rejected, cancelled }, requests, residences: [{ id, name, curfew }] }
// residenceId, from and to (YYYY-MM-DD) narrow it on the server; status and
// search are left to the page so the counts stay put while switching.
export async function listLeaveRequests({ residenceId, from, to } = {}) {
  const { data } = await api.get(BASE, {
    params: { residenceId: residenceId || undefined, from: from || undefined, to: to || undefined, status: 'all' },
  });
  const body = data?.data || {};
  return {
    today: body.today || '',
    requests: body.requests || [],
    residences: body.residences || [],
  };
}

// decision: 'approved' | 'rejected'. A rejection needs a note, which the parent
// sees. Resolves with the updated request and who WhatsApp reached:
// whatsapp { sent, to, error } (the parent), hostelWhatsapp [{ role: 'warden' | 'owner', sent, to, error }].
export async function decideLeaveRequest(id, decision, note) {
  const { data } = await api.post(`${BASE}/${id}/decide`, { decision, note });
  return { request: data?.data, whatsapp: data?.whatsapp || {}, hostelWhatsapp: data?.hostelWhatsapp || [] };
}

// Night by night, up to RANGE_MAX_DAYS: { from, to, residences, days: [{ date, total, onLeave, present,
// pending, residences: [{ residenceId, name, total, onLeave, pending, present }], leaves: [...] }] }
export async function getLeaveOccupancy({ residenceId, from, to }) {
  const { data } = await api.get(`${BASE}/occupancy`, {
    params: { residenceId: residenceId || undefined, from, to },
  });
  return data?.data || { days: [], residences: [] };
}
