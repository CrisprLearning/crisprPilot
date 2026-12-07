import { api, idempotent } from './api';
import { listLeads } from './leadsApi';
import { listOrders } from './ordersApi';
import { listTickets } from './supportApi';
import { formatPhone } from './phone';
import { formatInstitute } from './instituteTime';

// Tasks, the daily checklist and "My Day" (Tools → Tasks, and Home).
// See crispr-api docs/TASKS_API.md.
//
// A task belongs to one staff member (the assignee) and may be about one
// thing: a student, a lead, an order or a support ticket. Dates are plain
// calendar dates ('YYYY-MM-DD', the institute's calendar) and times are 'HH:MM'.
const BASE = '/admin/tasks';

export const TASK_STATUSES = [
  { value: 'open', label: 'Open', icon: 'ti ti-target', tone: 'open' },
  { value: 'in_progress', label: 'In Progress', icon: 'ti ti-reload', tone: 'progress' },
  { value: 'done', label: 'Done', icon: 'ti ti-check', tone: 'done' },
  { value: 'cancelled', label: 'Cancelled', icon: 'ti ti-close', tone: 'cancelled' },
];

export const TASK_PRIORITIES = [
  { value: 'low', label: 'Low' },
  { value: 'normal', label: 'Normal' },
  { value: 'high', label: 'High' },
  { value: 'urgent', label: 'Urgent' },
];

export const TASK_ENTITY_TYPES = [
  { value: 'student', label: 'Student', icon: 'ti ti-user' },
  { value: 'lead', label: 'Lead', icon: 'ti ti-headphone-alt' },
  { value: 'order', label: 'Order', icon: 'ti ti-shopping-cart' },
  { value: 'ticket', label: 'Support Ticket', icon: 'ti ti-comments' },
];

export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export const statusMeta = (value) => TASK_STATUSES.find((s) => s.value === value) || TASK_STATUSES[0];
export const priorityLabel = (value) => TASK_PRIORITIES.find((p) => p.value === value)?.label || 'Normal';
export const entityMeta = (type) => TASK_ENTITY_TYPES.find((t) => t.value === type) || null;
export const isPending = (status) => status === 'open' || status === 'in_progress';

function clean(params) {
  const out = {};
  Object.entries(params || {}).forEach(([key, value]) => {
    if (value !== '' && value !== null && value !== undefined && value !== false) out[key] = value;
  });
  return out;
}

// ── Reads ──────────────────────────────────────────────────────────────────

/**
 * A page of tasks.
 *   scope: 'mine' | 'assigned' | 'all' (all needs tasks.manage)
 *   status: a list such as ['open', 'in_progress']
 *   due: 'overdue' | 'today' | 'week' | 'none'
 *   board: true leaves out tasks closed more than `meta.boardClosedDays` days ago
 * Answers { rows, meta } where meta has total, counts per status, today and viewer.
 */
export async function listTasks({ scope = 'mine', status = [], assigneeId = '', due = '', priority = '', entityType = '', q = '', board = false, page = 1, perPage = 25 } = {}, config = {}) {
  const { data } = await api.get(BASE, {
    ...config,
    params: clean({ scope, status: status.join(','), assigneeId, due, priority, entityType, q, board: board ? 1 : '', page, perPage }),
  });
  return { rows: Array.isArray(data?.data) ? data.data : [], meta: data?.meta || {} };
}

/** One task with its `events` (comments and the activity log, oldest first). */
export async function getTask(id, config = {}) {
  const { data } = await api.get(`${BASE}/${id}`, config);
  return data.data;
}

/** The staff a task can be given to: [{ id, name, role, me }]. */
export async function listAssignees(config = {}) {
  const { data } = await api.get(`${BASE}/assignees`, config);
  return Array.isArray(data?.data) ? data.data : [];
}

/** The signed-in person's day: { date, viewer, counts, items, failed }. */
export async function getMyDay(config = {}) {
  const { data } = await api.get(`${BASE}/my-day`, config);
  return data.data;
}

// ── Writes ─────────────────────────────────────────────────────────────────

/** body: { title, notes?, assigneeId?, dueDate?, dueTime?, priority?, entity?: { type, id, source? } } */
export async function createTask(body, { idempotencyKey } = {}) {
  const { data } = await api.post(BASE, body, idempotent(idempotencyKey));
  return data.data;
}

/** Only the fields sent change. `entity: null` removes the link. */
export async function updateTask(id, body, { idempotencyKey } = {}) {
  const { data } = await api.patch(`${BASE}/${id}`, body, idempotent(idempotencyKey));
  return data.data;
}

export async function changeTaskStatus(id, status, { idempotencyKey } = {}) {
  const { data } = await api.patch(`${BASE}/${id}/status`, { status }, idempotent(idempotencyKey));
  return data.data;
}

/** Answers the task, or { id, reassigned: true } when the caller can no longer see it. */
export async function reassignTask(id, assigneeId, { idempotencyKey } = {}) {
  const { data } = await api.patch(`${BASE}/${id}/assignee`, { assigneeId }, idempotent(idempotencyKey));
  return data.data;
}

export async function addTaskComment(id, text, { idempotencyKey } = {}) {
  const { data } = await api.post(`${BASE}/${id}/comments`, { text }, idempotent(idempotencyKey));
  return data.data;
}

export async function deleteTask(id, { idempotencyKey } = {}) {
  const { data } = await api.delete(`${BASE}/${id}`, idempotent(idempotencyKey));
  return data.data;
}

// ── Daily checklist ────────────────────────────────────────────────────────

/** Ticks (or unticks) one of today's checklist items. */
export async function tickChecklistItem(id, done, { idempotencyKey } = {}) {
  const { data } = await api.post(`${BASE}/checklist/items/${id}/tick`, { done }, idempotent(idempotencyKey));
  return data.data;
}

/** { templates, targets: { roles: [{ name, label }], users: [{ id, name, role }] } }. Needs tasks.manage. */
export async function listChecklistTemplates(config = {}) {
  const { data } = await api.get(`${BASE}/checklist/templates`, config);
  return { templates: Array.isArray(data?.data) ? data.data : [], targets: data?.meta?.targets || { roles: [], users: [] } };
}

/** body: { title, notes?, targetType: 'user' | 'role', targetId, weekdays?: [0..6] (none means every day), active?, sortOrder? } */
export async function createChecklistTemplate(body, { idempotencyKey } = {}) {
  const { data } = await api.post(`${BASE}/checklist/templates`, body, idempotent(idempotencyKey));
  return data.data;
}

export async function updateChecklistTemplate(id, body, { idempotencyKey } = {}) {
  const { data } = await api.patch(`${BASE}/checklist/templates/${id}`, body, idempotent(idempotencyKey));
  return data.data;
}

export async function deleteChecklistTemplate(id, { idempotencyKey } = {}) {
  const { data } = await api.delete(`${BASE}/checklist/templates/${id}`, idempotent(idempotencyKey));
  return data.data;
}

// ── The entity picker ──────────────────────────────────────────────────────

const PICK_SIZE = 6;

// "+91 9876543210": the row's preferred number with its own country code.
const mobileOf = (row) => formatPhone(row, ['communicationMobile', 'registeredMobile', 'mobile', 'phone'].find((key) => row[key]) || 'mobile');

/**
 * Finds the thing a task is about: [{ type, id, source, label, hint }].
 * Each type is searched through the screen that owns it, so a person only
 * finds what they may already see there. Students use the same source as
 * Spotlight search (src/lib/spotlightSearch.js).
 */
export async function searchTaskEntities(type, query, { signal } = {}) {
  const q = String(query || '').trim();
  if (!q) return [];

  if (type === 'student') {
    const { data } = await api.get('/admin/people/candidate/list', { params: { page: 1, size: PICK_SIZE, sortBy: 'name', searchKey: q }, signal });
    return (data?.status === 'success' && Array.isArray(data.data) ? data.data : []).map((c) => ({
      type, id: Number(c.id), source: null, label: c.name || 'Student', hint: [c.candidateKey, mobileOf(c)].filter(Boolean).join(' · '),
    }));
  }
  if (type === 'lead') {
    const { items } = await listLeads({ page: 1, size: PICK_SIZE, q });
    return items.map((l) => ({ type, id: Number(l.id), source: null, label: l.name || 'Lead', hint: [formatPhone(l, 'phone'), l.status].filter(Boolean).join(' · ') }));
  }
  if (type === 'order') {
    const result = await listOrders({ q, page: 1, perPage: PICK_SIZE }, { signal });
    const rows = Array.isArray(result?.rows) ? result.rows : Array.isArray(result?.items) ? result.items : Array.isArray(result?.data) ? result.data : [];
    return rows.slice(0, PICK_SIZE).map((o) => ({
      type, id: Number(o.id), source: o.source || 'online',
      label: `Order ${o.orderNumber || o.id}${o.customer?.name ? ` · ${o.customer.name}` : ''}`,
      hint: [o.itemTitle, o.orderDate].filter(Boolean).join(' · '),
    }));
  }
  if (type === 'ticket') {
    const { items } = await listTickets({ page: 1, size: PICK_SIZE, search: q }, { signal });
    return items.map((t) => ({
      type, id: Number(t.id), source: null,
      label: `${t.ticketCode || `Ticket ${t.id}`}${t.title ? ` · ${t.title}` : ''}`,
      hint: [t.customerName, t.status].filter(Boolean).join(' · '),
    }));
  }
  return [];
}

// ── Small display helpers ──────────────────────────────────────────────────

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** '2026-12-05' → '5 Dec' (the year is added when it is not `today`'s). */
export function formatDay(date, today = '') {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(date || ''));
  if (!m) return '';
  const text = `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]}`;
  return today && today.slice(0, 4) !== m[1] ? `${text} ${m[1]}` : text;
}

/** '14:30' → '2:30 PM'. */
export function formatClock(time) {
  const m = /^(\d{2}):(\d{2})/.exec(String(time || ''));
  if (!m) return '';
  const h = Number(m[1]);
  return `${h % 12 === 0 ? 12 : h % 12}:${m[2]} ${h < 12 ? 'AM' : 'PM'}`;
}

/** "Today, 2:30 PM", "Tomorrow", "5 Dec". */
export function formatDue(task, today = '') {
  if (!task?.dueDate) return '';
  let day = formatDay(task.dueDate, today);
  if (today) {
    if (task.dueDate === today) day = 'Today';
    else if (task.dueDate === shiftDay(today, 1)) day = 'Tomorrow';
    else if (task.dueDate === shiftDay(today, -1)) day = 'Yesterday';
  }
  const clock = formatClock(task.dueTime);
  return clock ? `${day}, ${clock}` : day;
}

export function shiftDay(date, days) {
  const [y, m, d] = String(date).split('-').map(Number);
  const next = new Date(Date.UTC(y, m - 1, d + days));
  return next.toISOString().slice(0, 10);
}

/** Epoch seconds → "5 Dec, 2:30 pm" on the institute's clock. */
export function formatStamp(epochSeconds) {
  if (!epochSeconds) return '';
  return formatInstitute(epochSeconds, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true });
}
