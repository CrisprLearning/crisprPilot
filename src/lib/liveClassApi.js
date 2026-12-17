import { api, apiError, apiFieldErrors } from './api';
import { csvDateTime, instituteInputToDate, instituteWallDate } from './instituteTime';

// Live Class Scheduler API client.
// Base path resolves to `<origin>/api/admin/live-classes` (the shared
// `api` axios instance already prefixes `/api` and injects X-Access-Token).
// Contract: LIVE_CLASS_SCHEDULER_API_CONTRACT.md / "Live Class Scheduler — FE Integration".

const BASE = '/admin/live-classes';

// Envelopes: single `{ data }`, list `{ data, meta }`, error `{ success:false, error }`.
// axios rejects on non-2xx, so callers catch and run errors through liveClassError().
// `code` is the API's lower_snake_case code; `fields` maps each field to its
// first message (or null when the error is not a validation_error).
export function liveClassError(err) {
  const e = apiError(err, 'Request failed');
  const fields = apiFieldErrors(err);
  return {
    status: e.status,
    code: e.code,
    message: e.message,
    fields: Object.keys(fields).length ? fields : null,
    // Anything else the API sent beside the error, e.g. `class_id` when a
    // class was saved but its stream could not be set up.
    extra: e.extra || {},
  };
}

// Plain names for the fields of a live class or activity, for a message that
// reaches the page as a bare rule ("must be …") instead of a full sentence.
const FIELD_LABELS = {
  title: 'Title',
  host_id: 'Host',
  host_name: 'Host',
  host_type: 'Host',
  host_ref_id: 'Host',
  participants_label: 'Participants',
  audience_type: 'Participants',
  audience_ref: 'Participants',
  batches: 'Batches',
  session_type: 'Session type',
  mode: 'Streaming mode',
  meet_url: 'Google Meet link',
  scheduled_at: 'Start time',
  duration_minutes: 'Duration',
  duration_label: 'Duration',
  status: 'Status',
  position: 'Position',
  payload: 'Content',
};

function fieldLabelFor(field) {
  if (FIELD_LABELS[field]) return FIELD_LABELS[field];
  const question = /^payload\.questions\.(\d+)/.exec(field);
  if (question) return `Question ${Number(question[1]) + 1}`;
  if (field.startsWith('payload.options')) return 'Options';
  return 'This field';
}

// The first field a validation error is about, with a message that names it:
// { field, message }, or null when the error is not about a field. The API
// sends full sentences ("Start time must be in the future."); a bare rule is
// given its field's plain name here.
export function liveClassFieldError(e) {
  if (!e || !e.fields) return null;
  const [field, raw] = Object.entries(e.fields)[0] || [];
  if (!field) return null;
  const text = String(raw || '').trim();
  if (!text) return { field, message: e.message };
  if (/^[A-Z]/.test(text)) return { field, message: text };
  return { field, message: `${fieldLabelFor(field)} ${text}${/[.!?]$/.test(text) ? '' : '.'}` };
}

// The text to show for a failed call: the field's sentence for a validation
// error, the API's message otherwise.
export function liveClassErrorText(e) {
  return liveClassFieldError(e)?.message || e?.message || 'Request failed';
}

// "YYYY-MM-DDTHH:mm" on the institute's clock (Settings → Localisation →
// timezone, whatever the browser's zone), for <input type="datetime-local">
// values and their `min`. Empty for no or an invalid date.
export function toLocalInputValue(value) {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return csvDateTime(d.getTime()).replace(' ', 'T');
}

// A datetime-local value read as the institute's wall-clock time → Date (null when unreadable).
export function fromLocalInputValue(inputValue) {
  return instituteInputToDate(inputValue);
}

// A moment as a browser-local Date whose fields (getHours(), getDate() …) read
// the institute's wall clock, for formatting by hand. null when unreadable.
export { instituteWallDate };

// What is wrong with a start time typed into a datetime-local input, or null.
// A live class can only be set to start at a time that is still ahead.
export function startTimeProblem(inputValue) {
  if (!inputValue) return null;
  const when = instituteInputToDate(inputValue);
  if (!when) return 'Start time must be a valid date and time.';
  if (when.getTime() <= Date.now()) return 'Start time must be in the future.';
  return null;
}

// `true` when an error came from the YouTube provisioning/lifecycle layer —
// the FE should refresh and surface the "Provision stream" affordance.
export function isYoutubeError(code) {
  return typeof code === 'string' && code.startsWith('youtube_');
}

// `true` when setting up the stream (YouTube broadcast or Google Meet link)
// failed. On create the class is kept with status "created", so the list
// should be refreshed and the set-up retried from the class's menu.
export function isStreamSetupError(code) {
  return typeof code === 'string' && (code.startsWith('youtube_') || code.startsWith('meet_'));
}

function clean(params) {
  const out = {};
  Object.entries(params || {}).forEach(([k, v]) => {
    if (v === undefined || v === null || v === '') return;
    out[k] = v;
  });
  return out;
}

// ── Classes ─────────────────────────────────────────────────────────────────

export async function listLiveClasses({
  search,
  status,
  mode,
  page = 1,
  per_page = 25,
  sort = '-scheduled_at',
} = {}) {
  const { data } = await api.get(BASE, {
    params: clean({ search, status, mode, page, per_page, sort }),
  });
  return data; // { data: [...], meta }
}

export async function getLiveClass(id) {
  const { data } = await api.get(`${BASE}/${id}`);
  return data.data;
}

export async function createLiveClass(body) {
  const { data } = await api.post(BASE, body);
  return data.data;
}

// → the class, plus `youtube_sync_error`: why a YouTube class's broadcast did
// not take the new title or start time (the change itself is saved), or null.
// A live class keeps its start time, host, audience and mode: changing one is
// 409 class_is_live.
export async function updateLiveClass(id, body) {
  const { data } = await api.patch(`${BASE}/${id}`, body);
  return data.data;
}

export async function cancelLiveClass(id) {
  await api.delete(`${BASE}/${id}`); // 204
}

export async function launchLiveClass(id) {
  const { data } = await api.post(`${BASE}/${id}/launch`);
  return data.data;
}

export async function endLiveClass(id) {
  const { data } = await api.post(`${BASE}/${id}/end`);
  return data.data;
}

// ── YouTube (mode=youtube only) ──────────────────────────────────────────────

export async function provisionYoutube(id, { force = false } = {}) {
  const { data } = await api.post(`${BASE}/${id}/youtube/provision`, null, {
    params: { force },
  });
  return data.data;
}

export async function rotateYoutubeKey(id) {
  const { data } = await api.post(`${BASE}/${id}/youtube/rotate-key`);
  return data.data;
}

export async function getYoutubeCredentials(id) {
  const { data } = await api.get(`${BASE}/${id}/youtube/credentials`);
  return data.data; // { rtmp_url, rtmp_backup_url, stream_key, embed_url, watch_url }
}

export async function syncYoutube(id) {
  const { data } = await api.post(`${BASE}/${id}/youtube/sync`);
  return data.data;
}

// ── Google Meet (mode=meet only) and audience size ───────────────────────────

// Store `meetUrl` as the class's Google Meet link, or — without one — have a
// meeting created (409 meet_not_connected when Google Meet is not connected).
export async function provisionMeet(id, { meetUrl, force = false } = {}) {
  const { data } = await api.post(`${BASE}/${id}/meet/provision`, meetUrl ? { meet_url: meetUrl } : {}, {
    params: clean({ force: force || undefined }),
  });
  return data.data;
}

// { count, meet_limit } — how many students an audience reaches.
export async function getAudienceSize({ audienceType, batches = [] } = {}) {
  const { data } = await api.get(`${BASE}/audience-size`, {
    params: { audience_type: audienceType, batches },
  });
  return data.data;
}

// ── Ask to join: the waiting room, from the admin side ───────────────────────

// { online, waiting: [{ id, name, batch_name, requested_at }] }
export async function getJoinRequests(id) {
  const { data } = await api.get(`${BASE}/${id}/join-requests`);
  return data.data;
}

export async function decideJoinRequest(id, participantId, admit) {
  await api.post(`${BASE}/${id}/join-requests/${participantId}/${admit ? 'admit' : 'deny'}`);
}

export async function admitAllJoinRequests(id) {
  const { data } = await api.post(`${BASE}/${id}/join-requests/admit-all`);
  return data.data; // { admitted }
}

// ── Activities (Activity Planner) ────────────────────────────────────────────

export async function listActivities(classId) {
  const { data } = await api.get(`${BASE}/${classId}/activities`);
  return data.data; // [...] ordered by position
}

export async function createActivity(classId, body) {
  const { data } = await api.post(`${BASE}/${classId}/activities`, body);
  return data.data;
}

export async function getActivity(classId, activityId) {
  const { data } = await api.get(`${BASE}/${classId}/activities/${activityId}`);
  return data.data;
}

export async function updateActivity(classId, activityId, body) {
  const { data } = await api.patch(`${BASE}/${classId}/activities/${activityId}`, body);
  return data.data;
}

export async function deleteActivity(classId, activityId) {
  await api.delete(`${BASE}/${classId}/activities/${activityId}`); // 204
}

// ── Host access & attendance (LIVE_CLASS_ROOM_API_CONTRACT.md §3, §4) ─────────

// { room_id, host_url, start_secret, rotated_at }
export async function getHostAccess(id) {
  const { data } = await api.get(`${BASE}/${id}/host-access`);
  return data.data;
}

// New link token and start secret; the old ones stop working.
export async function rotateHostAccess(id) {
  const { data } = await api.post(`${BASE}/${id}/host-access/rotate`);
  return data.data;
}

// { summary: {...}, rows: [{ student_id, name, batch_name, first_joined_at,
//   last_left_at, duration_seconds, join_count }] }
export async function getAttendance(id) {
  const { data } = await api.get(`${BASE}/${id}/attendance`);
  return data.data;
}
