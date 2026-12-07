import { api, idempotent } from './api';

// Daily Digest (Tools → Daily Digest): yesterday's collections, admissions,
// absentees, open tickets and classes not conducted, sent every morning to
// the people chosen in its settings. Days are the institute's calendar days,
// 'YYYY-MM-DD'; amounts are integer paise. See crispr-api
// docs/DAILY_DIGEST_API.md.
const BASE = '/admin/daily-digest';

/**
 * The digest of a day (yesterday when `date` is empty) for all centres or one.
 *
 *   → { date, today, yesterday, digest, sent: { generatedAt, digest } | null, centres: [{ id, name }] }
 *
 * `digest` is computed now; `sent` is what was stored when the day's digest
 * went out for this scope, or null when it was never sent.
 */
export async function getDailyDigest({ date, centreId } = {}, config = {}) {
  const params = {};
  if (date) params.date = date;
  if (centreId) params.centreId = centreId;
  const { data } = await api.get(BASE, { ...config, params });
  return data?.data;
}

/** Deliveries, newest first: → { rows, total, page, perPage, lastPage }. */
export async function listDigestDeliveries({ date, status, channel, page = 1, perPage = 20 } = {}, config = {}) {
  const params = { page, perPage };
  if (date) params.date = date;
  if (status) params.status = status;
  if (channel) params.channel = channel;
  const { data } = await api.get(`${BASE}/history`, { ...config, params });
  const meta = data?.meta || {};
  return {
    rows: Array.isArray(data?.data) ? data.data : [],
    total: Number(meta.total) || 0,
    page: Number(meta.page) || page,
    perPage: Number(meta.per_page) || perPage,
    lastPage: Number(meta.last_page) || 1,
  };
}

/** → { settings, recipients, sections, whatsapp, users, centres, timezone } */
export async function getDigestSettings(config = {}) {
  const { data } = await api.get(`${BASE}/settings`, config);
  return data?.data;
}

/** Saves the whole settings group; answers what getDigestSettings does. */
export async function saveDigestSettings(settings, options = {}) {
  const { data } = await api.put(`${BASE}/settings`, settings, idempotent(options.idempotencyKey));
  return data?.data;
}

/** Sends the day's digest to the signed-in admin only: → { channel, address, status, error }. */
export async function sendDigestTest({ channel, date, centreId }, options = {}) {
  const body = { channel };
  if (date) body.date = date;
  if (centreId) body.centreId = centreId;
  const { data } = await api.post(`${BASE}/send-test`, body, idempotent(options.idempotencyKey));
  return data?.data;
}

/**
 * Sends the day's digest to everyone on the list who has not had it yet
 * (everyone again with `resend`): → { date, sent, failed, skipped, notConfigured, results }.
 */
export async function sendDigestNow({ date, resend = false } = {}, options = {}) {
  const body = { resend };
  if (date) body.date = date;
  const { data } = await api.post(`${BASE}/send-now`, body, idempotent(options.idempotencyKey));
  return data?.data;
}
