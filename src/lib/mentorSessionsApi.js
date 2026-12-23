import { api, apiError, apiFieldErrors } from './api';
import { journeyOf } from './prepJourneys';

// ─────────────────────────────────────────────────────────────────────────────
// Mentor Sessions (Audio Rooms) API client.
//
// Talks to the `audio_streams` backend module that schedules and tracks Audio
// Rooms used by mentors to interact with their student mentees. Rooms are
// provisioned on getstream.io as `audio_room` calls (host + co-hosts speak,
// listeners may "request to join" the stage when the host enables it).
//
// Base path resolves to `<origin>/api/admin/audio-streams` — the shared
// `api` axios instance already prefixes `/api` and injects X-Access-Token.
//
// Routes (crispr-api app/Modules/AudioStream/Routes/admin.php):
//   GET    /                    search (title), status, host_id, page, per_page (≤200), sort
//   GET    /{id}                POST /            PATCH /{id}        DELETE /{id} (cancel, 204)
//   POST   /{id}/go-live        POST /{id}/end    POST /{id}/token?role=host|listener
//   GET    /{id}/participants
//
// Envelopes: single `{ status: "success", data }`, list `{ status, data, meta:
// { page, per_page, total, totalPages } }`, error `{ success: false, error:
// { code, message, fields? } }`. axios rejects on non-2xx, so callers run the
// error through `mentorSessionError()`.
//
// Full backend contract: docs/audio-streams-contract.md
// ─────────────────────────────────────────────────────────────────────────────

const BASE = '/admin/audio-streams';

// `code` is the API's lower_snake_case code; `fields` maps each invalid field
// to its first message (the API sends a list per field).
export function mentorSessionError(err) {
  const { status, code, message, fields } = apiError(err, 'Request failed');
  return {
    status,
    code,
    message,
    fields: fields ? apiFieldErrors(err) : null,
  };
}

// `true` when the error came from the getstream provisioning layer
// (stream_provision_failed, stream_golive_failed, stream_token_failed) — the
// FE should surface a retry affordance rather than a generic failure.
export function isStreamError(code) {
  return typeof code === 'string' && code.startsWith('stream_');
}

function clean(params) {
  const out = {};
  Object.entries(params || {}).forEach(([k, v]) => {
    if (v === undefined || v === null || v === '') return;
    out[k] = v;
  });
  return out;
}

// ── Sessions ─────────────────────────────────────────────────────────────────

export async function listMentorSessions({
  search,
  status,
  host_id,
  page = 1,
  per_page = 25,
  sort = '-scheduled_at',
} = {}) {
  const { data } = await api.get(BASE, {
    params: clean({ search, status, host_id, page, per_page, sort }),
  });
  return data; // { data: [...], meta: { page, per_page, total, totalPages } }
}

export async function getMentorSession(id) {
  const { data } = await api.get(`${BASE}/${id}`);
  return data.data;
}

export async function createMentorSession(body) {
  const { data } = await api.post(BASE, body);
  return data.data;
}

export async function updateMentorSession(id, body) {
  const { data } = await api.patch(`${BASE}/${id}`, body);
  return data.data;
}

export async function cancelMentorSession(id) {
  await api.delete(`${BASE}/${id}`); // 204
}

// ── Lifecycle ────────────────────────────────────────────────────────────────

// Open the room early (instant rooms call this on create). Backend goes live on
// getstream and flips status → 'live'.
export async function goLiveMentorSession(id) {
  const { data } = await api.post(`${BASE}/${id}/go-live`);
  return data.data;
}

export async function endMentorSession(id) {
  const { data } = await api.post(`${BASE}/${id}/end`);
  return data.data;
}

// ── Stream / tracking ────────────────────────────────────────────────────────

// Mint a short-lived getstream user token so an admin can preview / host the
// room from the browser. Returns { api_key, token, call_type, call_id, user_id }.
export async function getStreamToken(id, role = 'host') {
  const { data } = await api.post(`${BASE}/${id}/token`, null, { params: { role } });
  return data.data;
}

// Live + historical participation for the tracking drawer.
export async function getSessionParticipants(id) {
  const { data } = await api.get(`${BASE}/${id}/participants`);
  return data.data; // { invited, joined, peak_listeners, speakers, requests, listeners_sample }
}

// ── Reference data for the schedule form ─────────────────────────────────────

// Active mentors: a host or co-host must be an active mentor_profile row.
export async function listSessionMentors() {
  const { data } = await api.get('/admin/people/mentor/list', {
    params: { page: 1, size: 500, sortBy: 'name', order: 'ASC' },
  });
  return (data?.data || [])
    .filter((m) => Number(m.status) === 1)
    .map((m) => ({ id: String(m.id), name: m.name || `Mentor ${m.id}`, detail: m.specialisation || '' }));
}

// Batches a room can be opened to.
export async function listSessionBatches() {
  const { data } = await api.get('/admin/enrollment/list-batches', {
    params: { page: 1, size: 200, sortBy: 'name', sortOrder: 'ASC' },
  });
  // `detail` is the batch's prep journey ("IAT 2027"), shown beside the name.
  return (data?.data || []).map((b) => ({ id: String(b.id), name: b.name || `Batch ${b.id}`, detail: journeyOf(b).label }));
}
