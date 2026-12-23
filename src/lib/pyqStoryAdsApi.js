// The PYQ app's story ads (crispr-api app/Modules/PyqApp,
// /api/admin/pyq-app/story-ads): full-screen, story-style popups the app shows
// when it is opened, each ending in a button to a page such as a course's
// registration. They are kept on the admin API; the PYQ app's server reads
// them from there and counts who saw and tapped them. Reads need leads.view,
// writes leads.edit.
//
// A story ad:
//   { id, title,                       // title is this console's own name for it
//     slides: [{ image, headline, body }],   // 1 to 5; image is a URL from uploadStoryAdImage
//     ctaLabel, ctaUrl,                // the button, and the https page it opens
//     slideSeconds,                    // 3 to 15
//     audience: 'all' | 'guests' | 'signed_in',
//     exams: [slug],                   // empty = every exam
//     frequency: 'once' | 'daily' | 'every_open',
//     startsAt, endsAt,                // epoch seconds, or null
//     active,                          // published, or a paused draft
//     status: 'paused' | 'scheduled' | 'live' | 'ended',
//     stats: { views, clicks, leads } | null }   // null: the PYQ server could not be asked
import { api } from './api';

const BASE = '/admin/pyq-app/story-ads';

export const MAX_SLIDES = 5;
export const MAX_TITLE_LENGTH = 120;
export const MAX_HEADLINE_LENGTH = 80;
export const MAX_BODY_LENGTH = 200;
export const MAX_CTA_LABEL_LENGTH = 30;
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const IMAGE_ACCEPT = 'image/jpeg,image/png,image/webp';

export const AUDIENCES = [
  { value: 'all', label: 'Everyone' },
  { value: 'guests', label: 'Not signed in' },
  { value: 'signed_in', label: 'Signed in' },
];

export const FREQUENCIES = [
  { value: 'once', label: 'Once', hint: 'Each phone shows it one time only.' },
  { value: 'daily', label: 'Once a day', hint: 'Each phone shows it the first time the app is opened in a day.' },
  { value: 'every_open', label: 'Every time', hint: 'Shown each time the app is opened.' },
];

export function validateStoryAdImage(file) {
  if (!IMAGE_ACCEPT.split(',').includes(file.type)) return 'Use a JPEG, PNG or WebP image.';
  if (file.size > MAX_IMAGE_BYTES) return 'The image is larger than 5 MB.';
  return null;
}

export async function listStoryAds({ signal } = {}) {
  const { data } = await api.get(BASE, { signal });
  return Array.isArray(data?.data) ? data.data : [];
}

export async function uploadStoryAdImage(file) {
  const form = new FormData();
  form.append('image', file);
  const { data } = await api.post(`${BASE}/upload-image`, form);
  return data.data.url;
}

export async function createStoryAd(payload) {
  const { data } = await api.post(BASE, payload);
  return data.data;
}

export async function updateStoryAd(id, payload) {
  const { data } = await api.put(`${BASE}/${id}`, payload);
  return data.data;
}

export async function setStoryAdActive(id, active) {
  const { data } = await api.put(`${BASE}/${id}/active`, { active });
  return data.data;
}

export async function deleteStoryAd(id) {
  await api.delete(`${BASE}/${id}`);
}

// The signed-in students who tapped the ad's button, latest first:
//   { rows: [{ id, name, mobile, clicks, firstClickedAt, lastClickedAt }], total, lastPage }
export async function listStoryAdLeads(id, { page = 1, perPage = 25 } = {}, { signal } = {}) {
  const { data } = await api.get(`${BASE}/${id}/leads`, { params: { page, perPage }, signal });
  return {
    rows: Array.isArray(data?.data) ? data.data : [],
    total: data?.meta?.total || 0,
    lastPage: Math.max(1, data?.meta?.last_page || 1),
  };
}
