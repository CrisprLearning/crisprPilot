import { api } from './api';

// Hostel leave requests parents raise from the Hero's Portal. These live on the
// legacy PHP API (restricted/hostel-leave/*, also used by leave-requests.html);
// crispr-api has no admin route for them yet, so `api` is pointed at absolute
// URLs here. It still adds X-Access-Token and handles a 401.
const isLocal = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
const LEGACY_BASE = isLocal ? 'http://localhost:3000' : 'https://crisprtech.app/crispr-apis';
const BASE = `${LEGACY_BASE}/restricted/hostel-leave`;

export const NOTE_MAX = 300;

// Legacy scripts answer HTTP 200 with { status: 'success' | 'error' | 'failed' }
// and put the reason in `message` or `error`.
function unwrap(response) {
  const body = response?.data;
  if (body?.status === 'success') return body;
  throw new Error(body?.message || body?.error || 'Unexpected response from server');
}

// { today: 'YYYY-MM-DD', requests: [...] }, pending first (earliest out date
// first), then the rest newest first.
export async function listLeaveRequests() {
  const { data } = unwrap(await api.get(`${BASE}/list-hostel-leave-requests.php`));
  return { today: data?.today || '', requests: data?.requests || [] };
}

// decision: 'approved' | 'rejected'. A rejection needs a note, which the parent
// sees. Resolves with the updated request and who WhatsApp reached:
// whatsapp { sent, error }, hostelWhatsapp [{ role, sent, error, to }].
export async function decideLeaveRequest(id, decision, note) {
  const body = unwrap(await api.post(`${BASE}/decide-hostel-leave-request.php`, { id, decision, note }));
  return { request: body.data, whatsapp: body.whatsapp || {}, hostelWhatsapp: body.hostelWhatsapp || [] };
}
