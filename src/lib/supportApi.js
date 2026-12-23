import { api, apiError, apiErrorMessage } from './api';

const BASE = '/admin/support';

function clean(params) {
  const out = {};
  Object.entries(params || {}).forEach(([k, v]) => {
    if (v === undefined || v === null || v === '') return;
    out[k] = v;
  });
  return out;
}

function unwrap(data) {
  if (data && typeof data === 'object' && 'data' in data) return data.data;
  return data;
}

export async function listThreads({
  page = 1,
  size = 10,
  search = '',
  assignee = '',
  pendingOnly = false,
  status = '',
  type = '',
  sort = '-lastUpdate',
} = {}) {
  const { data } = await api.get(`${BASE}/threads`, {
    params: clean({ page, size, search, assignee, pendingOnly: pendingOnly ? true : '', status, type, sort }),
  });
  return {
    items: Array.isArray(data?.data) ? data.data : [],
    meta: data?.meta || { page, size, total: 0, totalPages: 1, unreadCount: 0 },
  };
}

export async function listAssociates() {
  const { data } = await api.get(`${BASE}/associates`);
  const arr = unwrap(data);
  return Array.isArray(arr) ? arr : [];
}

export async function listThreadTickets(threadId, { page = 1, size = 20, status = '' } = {}) {
  const { data } = await api.get(`${BASE}/threads/${threadId}/tickets`, {
    params: clean({ page, size, status }),
  });
  return {
    items: Array.isArray(data?.data) ? data.data : [],
    meta: data?.meta || { page, size, total: 0, totalPages: 1 },
  };
}

// Tickets across every thread and channel (WhatsApp and the student app).
// `status` is a ticket status, or 'OPEN' for DRAFT + IN_PROGRESS; `source` is
// 'APP' or 'WHATSAPP'; `assigneeId` an associate's id or 'unassigned'. Each
// row carries `customerName`, `mobile`, `lastMessageAt` and, for an app
// ticket, `lastSender` ('student' = waiting for support). `sort` is a column
// name (lastMessageAt, ticketCode, customerName, mobile, source, title,
// assignee, tag, status, createdAt, updatedAt), '-' in front for descending;
// the server's default is '-lastMessageAt'.
export async function listTickets({ page = 1, size = 200, status = '', source = '', tag = '', assigneeId = '', search = '', sort = '' } = {}, config = {}) {
  const { data } = await api.get(`${BASE}/tickets`, { ...config, params: clean({ page, size, status, source, tag, assigneeId, search, sort }) });
  return {
    items: Array.isArray(data?.data) ? data.data : [],
    meta: data?.meta || { page, size, total: 0, totalPages: 1 },
  };
}

// One student's tickets, newest first, with the rows of listTickets(): those
// raised in the app and those on their WhatsApp conversation. Anonymous
// tickets are never among them.
export async function listStudentTickets(studentId, { page = 1, size = 20 } = {}) {
  const { data } = await api.get(`${BASE}/students/${studentId}/tickets`, { params: { page, size } });
  return {
    items: Array.isArray(data?.data) ? data.data : [],
    meta: data?.meta || { page, size, total: 0, totalPages: 1 },
  };
}

// The list row (with customerName and lastSender) of one ticket code, or null.
export async function findTicketByCode(code) {
  const { items } = await listTickets({ search: code, size: 20 });
  return items.find((ticket) => ticket.ticketCode === code) || null;
}

// The thread of a ticket raised in the student app, oldest message first.
export async function listTicketMessages(ticketId) {
  const { data } = await api.get(`${BASE}/tickets/${ticketId}/messages`);
  const arr = unwrap(data);
  return Array.isArray(arr) ? arr : [];
}

// Support's reply on an app ticket. The student reads it in the app.
export async function sendTicketMessage(ticketId, { text }) {
  const { data } = await api.post(`${BASE}/tickets/${ticketId}/messages`, { text });
  return unwrap(data);
}

// The support report for a window of days (YYYY-MM-DD, both included):
// { period, summary, rows, truncated }.
export async function getSupportReport({ from, to, tag = '', status = '', assigneeId = '', source = '' }, config = {}) {
  const { data } = await api.get(`${BASE}/reports`, { ...config, params: clean({ from, to, tag, status, assigneeId, source }) });
  return unwrap(data);
}

export async function getTicket(id) {
  const { data } = await api.get(`${BASE}/tickets/${id}`);
  return unwrap(data);
}

export async function createTicket(threadId, payload) {
  const { data } = await api.post(`${BASE}/threads/${threadId}/tickets`, payload);
  return unwrap(data);
}

export async function updateTicket(id, patch) {
  const { data } = await api.patch(`${BASE}/tickets/${id}`, patch);
  return unwrap(data);
}

export async function blockThread(threadId) {
  const { data } = await api.post(`${BASE}/threads/${threadId}/block-thread`);
  return unwrap(data);
}

export async function unblockThread(threadId) {
  const { data } = await api.post(`${BASE}/threads/${threadId}/unblock-thread`);
  return unwrap(data);
}

// Newest first. Besides the messages, a page carries the internal notes
// written from the reply box (intent 'INTERNAL_NOTE', id 'note-{id}').
// A support reply on WhatsApp has `delivery`: 'sent' | 'failed' | 'sending'.
export async function listThreadMessages(threadId, { page = 1, size = 50 } = {}, config = {}) {
  const { data } = await api.get(`${BASE}/threads/${threadId}/messages`, {
    ...config,
    params: clean({ page, size }),
  });
  return {
    items: Array.isArray(data?.data) ? data.data : [],
    meta: data?.meta || { page, size, total: 0, totalPages: 1 },
  };
}

export async function listTicketNotes(ticketId, { page = 1, size = 50, sort = 'createdAt' } = {}) {
  const { data } = await api.get(`${BASE}/tickets/${ticketId}/notes`, {
    params: clean({ page, size, sort }),
  });
  return {
    items: Array.isArray(data?.data) ? data.data : [],
    meta: data?.meta || { page, size, total: 0, totalPages: 1 },
  };
}

// `inThread`: written from the conversation's reply box, so it is also listed
// in the thread (to the team only).
export async function createTicketNote(ticketId, { text, inThread = false }) {
  const { data } = await api.post(`${BASE}/tickets/${ticketId}/notes`, inThread ? { text, inThread: true } : { text });
  return unwrap(data);
}

export async function sendMessage(threadId, { text, kind = 'reply', asResolution = false }) {
  const { data } = await api.post(`${BASE}/threads/${threadId}/messages`, {
    text,
    kind,
    asResolution,
  });
  // Plain reply → data = ChatMessage
  // asResolution=true → data = { message: ChatMessage, ticket: SupportTicket }
  return unwrap(data);
}

// Send a reply that WhatsApp did not take once more. The same message comes
// back with its new `delivery` ('sent' or 'failed'); 409 already_delivered
// when it had gone through.
export async function retryMessage(threadId, messageId) {
  const { data } = await api.post(`${BASE}/threads/${threadId}/messages/${messageId}/retry`);
  return unwrap(data);
}

export function extractApiError(error, fallback = 'Request failed.') {
  return apiErrorMessage(error, fallback);
}

// The API's lower_snake_case error code (e.g. 'ticket_already_open'), or null.
export function getApiErrorCode(error) {
  return error?.response?.data?.error?.code ? apiError(error).code : null;
}
