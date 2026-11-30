// Tools → Email Templates (crispr-api app/Modules/Mail,
// /api/admin/email-templates and /api/admin/email-logs).
//
// Every email the system sends goes out from a saved template. A flow sends
// the template's id (its code) with its placeholder values:
//
//   PAYMENT_SUCCESS_FOR_ONLINE_ORDER  { "date": "27 Nov, 2026", "orderId": "22045305" }
//
// and optionally links to documents to attach. A placeholder the sender
// leaves out takes the default recorded on the template.
//
// Permissions: emailTemplates.view to read, emailTemplates.edit to change,
// emailTemplates.send to send one from the console, emailLog.view for the log.
//
// template: { id, code, name, description, subject, html,
//             placeholders: [{ key, defaultValue, description, sensitive }],
//             active, system, edited, updatedAt }   // the list has no html
// log row:  { id, templateCode, to: { address, name }, subject,
//             attachments: [{ name, url, size, mimeType }], status: 'sent' | 'failed',
//             error, sentBy: { id, type, name }, sentAt }   // sentAt: epoch seconds
//             one row also has html, placeholders and providerMessageId

import { api } from './api';

const BASE = '/admin/email-templates';
const LOGS = '/admin/email-logs';

const data = (request) => request.then(({ data: body }) => body?.data);

export const listEmailTemplates = (config = {}) => data(api.get(BASE, config)).then((rows) => (Array.isArray(rows) ? rows : []));
export const getEmailTemplate = (id, config = {}) => data(api.get(`${BASE}/${id}`, config));
export const createEmailTemplate = (payload) => data(api.post(BASE, payload));
export const updateEmailTemplate = (id, payload) => data(api.put(`${BASE}/${id}`, payload));
export const deleteEmailTemplate = (id) => data(api.delete(`${BASE}/${id}`));
export const resetEmailTemplate = (id) => data(api.post(`${BASE}/${id}/reset`));

// → { sent, error }
export const sendEmailTemplate = (id, { to, name, placeholders, attachments }) => data(api.post(`${BASE}/${id}/send`, { to, name, placeholders, attachments }));

// → { rows, total, lastPage, limit }
export async function listEmailLogs({ q, template, status, page, perPage }, config = {}) {
  const { data: body } = await api.get(LOGS, {
    ...config,
    params: { q: q || undefined, template: template || undefined, status: status || undefined, page, perPage },
  });
  return {
    rows: Array.isArray(body?.data) ? body.data : [],
    total: body?.meta?.total || 0,
    lastPage: Math.max(1, body?.meta?.last_page || 1),
    limit: body?.meta?.limit || 10000,
  };
}

export const getEmailLog = (id, config = {}) => data(api.get(`${LOGS}/${id}`, config));

/* ── Placeholders: the same rules as the API's TemplateRenderer ─────────── */

const KEY = '[A-Za-z_][A-Za-z0-9_]*';
const pattern = () => new RegExp(`\\{\\{\\{\\s*(${KEY})\\s*\\}\\}\\}|\\{\\{\\s*(${KEY})\\s*\\}\\}`, 'g');

export const isPlaceholderKey = (key) => new RegExp(`^${KEY}$`).test(key);
export const isTemplateCode = (code) => /^[A-Z][A-Z0-9_]{2,79}$/.test(code);

// The placeholder keys the texts use, in order of first use.
export function placeholderKeys(...texts) {
  const keys = [];
  texts.forEach((text) => {
    for (const match of String(text || '').matchAll(pattern())) {
      const key = match[1] || match[2];
      if (!keys.includes(key)) keys.push(key);
    }
  });
  return keys;
}

const escapeHtml = (value) => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');

// {{key}} is escaped, {{{key}}} goes in as it is.
export const renderHtml = (template, values) => String(template || '').replace(pattern(), (_, raw, plain) => (raw ? values[raw] ?? '' : escapeHtml(values[plain] ?? '')));
export const renderSubject = (template, values) => String(template || '').replace(pattern(), (_, raw, plain) => values[raw || plain] ?? '').replace(/\s+/g, ' ').trim();

// placeholder => default
export const defaultValues = (placeholders) => Object.fromEntries((placeholders || []).map((placeholder) => [placeholder.key, placeholder.defaultValue ?? '']));
