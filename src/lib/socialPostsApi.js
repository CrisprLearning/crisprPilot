import { api } from './api';
import { formatInstitute } from './instituteTime';
import { JOURNEY_CODES } from './prepJourneys';

const BASE = '/admin/social-posts';

export const POST_TYPE_GENERIC = 0;
export const POST_TYPE_JOURNEY = 1;

// The exams a post can be aimed at, as { code, label }. The years come from
// the configured prep journeys (lib/usePrepJourneys.js).
export const PREP_JOURNEYS = Object.entries(JOURNEY_CODES).map(([label, code]) => ({ code, label }));

export const MAX_TITLE_LENGTH = 150;
export const MAX_CONTENT_LENGTH = 5000;
export const MAX_TARGET_URL_LENGTH = 2048;
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const IMAGE_ACCEPT = 'image/jpeg,image/png,image/webp,image/gif';

function clean(params) {
  const out = {};
  Object.entries(params || {}).forEach(([k, v]) => {
    if (v === undefined || v === null || v === '') return;
    out[k] = v;
  });
  return out;
}

export async function listSocialPosts({ page = 1, size = 10, type, prepJourneyCode, prepJourneyYear, searchKey } = {}) {
  const { data } = await api.get(BASE, {
    params: clean({ page, size, type, prepJourneyCode, prepJourneyYear, searchKey }),
  });
  return {
    items: Array.isArray(data?.data) ? data.data : [],
    meta: data?.meta || { page, per_page: size, total: 0, last_page: 1 },
  };
}

export async function uploadSocialPostImage(file) {
  const fd = new FormData();
  fd.append('image', file);
  const { data } = await api.post(`${BASE}/upload-image`, fd);
  return data.data.url;
}

export async function createSocialPost(payload) {
  const { data } = await api.post(BASE, payload);
  return data.data;
}

export async function updateSocialPost(id, payload) {
  const { data } = await api.put(`${BASE}/${id}`, payload);
  return data.data;
}

export async function deleteSocialPost(id) {
  await api.delete(`${BASE}/${id}`);
}

export const CHANNEL_MODE_MANUAL = 'manual';
export const CHANNEL_MODE_PLACEHOLDER = 'placeholder';

export const SHARE_POSTING = ['pending', 'processing'];

export async function listSocialPostChannels() {
  const { data } = await api.get(`${BASE}/channels`);
  return Array.isArray(data?.data) ? data.data : [];
}

export async function retrySocialPostShare(id) {
  const { data } = await api.post(`${BASE}/shares/${id}/retry`);
  return data.data;
}

export async function markSocialPostSharePosted(id) {
  const { data } = await api.post(`${BASE}/shares/${id}/mark-posted`);
  return data.data;
}

// Returns an error string if the file can't be posted, else null.
export function validateImageFile(file) {
  if (!IMAGE_ACCEPT.split(',').includes(file.type)) return 'Use a JPEG, PNG, WebP or GIF image.';
  if (file.size > MAX_IMAGE_BYTES) return 'The image is larger than 10 MB.';
  return null;
}

// Who a post is shown to, e.g. "Everyone" or "IAT 2027".
export function audienceLabel(post) {
  if (Number(post.type) !== POST_TYPE_JOURNEY) return 'Everyone';
  const journey = post.prepJourneyType || PREP_JOURNEYS.find((j) => j.code === Number(post.prepJourneyCode))?.label || '';
  return `${journey} ${post.prepJourneyYear || ''}`.trim();
}

// Epoch seconds to a compact Instagram-style age: 5m, 3h, 2d, then a date.
export function formatPostAge(epochSeconds, now = Date.now()) {
  const seconds = Math.max(0, Math.floor(now / 1000) - Number(epochSeconds || 0));
  if (seconds < 60) return 'Just now';
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h`;
  if (seconds < 7 * 86400) return `${Math.floor(seconds / 86400)}d`;
  return formatInstitute(Number(epochSeconds), { day: 'numeric', month: 'short', year: 'numeric' });
}
