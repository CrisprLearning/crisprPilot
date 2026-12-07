import { api, idempotent } from './api';
import { formatInstitute } from './instituteTime';

// At-Risk Radar (People → At-Risk Radar). See crispr-api docs/AT_RISK_API.md.
//
// One row per student, read from the nightly snapshot: six signals (each ok,
// watch, risk or na), an overall level, and the flag somebody acts on. Money
// is integer paise, and comes only for viewers who can already see fees.
// Dates are plain calendar dates on the institute's calendar ('YYYY-MM-DD'); instants are epoch seconds.
const BASE = '/admin/at-risk';

export const SIGNALS = [
  { value: 'attendance', label: 'Attendance', short: 'Attendance', icon: 'ti ti-calendar' },
  { value: 'tests', label: 'Test scores', short: 'Tests', icon: 'ti ti-bar-chart' },
  { value: 'practice', label: 'Daily practice', short: 'Practice', icon: 'ti ti-pencil-alt' },
  { value: 'leaves', label: 'Leaves', short: 'Leaves', icon: 'ti ti-home' },
  { value: 'fees', label: 'Fee dues', short: 'Fees', icon: 'ti ti-money' },
  { value: 'activity', label: 'App activity', short: 'App', icon: 'ti ti-mobile' },
];

export const SIGNAL_LEVEL_LABELS = { ok: 'OK', watch: 'Watch', risk: 'At risk', na: 'Not applicable' };
export const LEVEL_LABELS = { high: 'High', medium: 'Medium', low: 'Low' };
export const STATUS_LABELS = { new: 'New', acting: 'Acting', monitoring: 'Monitoring', resolved: 'Resolved', dismissed: 'Dismissed' };
export const TREND_META = {
  new: { label: 'New this week', icon: 'ti ti-star' },
  worsening: { label: 'Worsening', icon: 'ti ti-arrow-up' },
  improving: { label: 'Improving', icon: 'ti ti-arrow-down' },
  recovered: { label: 'Recovered', icon: 'ti ti-check' },
  steady: { label: 'Steady', icon: 'ti ti-minus' },
};
export const OWNER_SOURCE_LABELS = { class_teacher: 'Class teacher', mentor: 'Mentor', manual: 'Assigned by hand' };

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** '2026-12-05' → '5 Dec 2026'. */
export function formatDay(date) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(date || ''));
  if (!match) return '';
  return `${Number(match[3])} ${MONTHS[Number(match[2]) - 1]} ${match[1]}`;
}

/** Epoch seconds → '5 Dec 2026, 9:30 pm' on the institute's clock. */
export function formatStamp(epochSeconds) {
  const seconds = Number(epochSeconds);
  if (!seconds) return '';
  return formatInstitute(seconds, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true });
}

/** The few characters a signal's chip shows: the number that matters most. */
export function signalFigure(key, signal) {
  if (!signal || signal.level === 'na') return '';
  const has = (value) => value !== null && value !== undefined;
  if (key === 'attendance') return has(signal.percent) ? `${signal.percent}%` : '';
  if (key === 'tests') return has(signal.recent) ? `${signal.recent}%` : '';
  if (key === 'practice') return has(signal.practised) ? `${signal.practised}/${signal.days}` : '';
  if (key === 'leaves') return has(signal.leaveDays) ? `${signal.leaveDays}d` : '';
  if (key === 'fees') return signal.daysOverdue > 0 ? `${signal.daysOverdue}d` : 'OK';
  if (key === 'activity') return has(signal.daysInactive) ? `${signal.daysInactive}d` : '';
  return '';
}

function clean(params) {
  const out = {};
  Object.entries(params || {}).forEach(([key, value]) => {
    if (value !== '' && value !== null && value !== undefined && value !== false && value !== 0) out[key] = value;
  });
  return out;
}

// ── Reads ──────────────────────────────────────────────────────────────────

/** The pickers, the thresholds in use, when the radar last ran and what the caller may do. */
export async function getRadarOptions(config = {}) {
  const { data } = await api.get(`${BASE}/options`, config);
  return data.data;
}

/**
 * A page of students.
 *   view: 'mine' (flags assigned to the caller) | 'all'
 *   level: 'radar' (medium, high, an open flag, or recovered) | 'high' | 'medium' | 'low' | 'all'
 *   status: 'open' | 'new' | 'acting' | 'monitoring' | 'resolved' | 'dismissed' | 'none'
 *   ownerId: a staff id or 'unassigned'
 * Answers { rows, meta } where meta has total, summary, seesFeeAmounts and lastRun.
 */
export async function listRadar(filters = {}, config = {}) {
  const { data } = await api.get(BASE, { ...config, params: clean(filters) });
  return { rows: Array.isArray(data?.data) ? data.data : [], meta: data?.meta || {} };
}

/** Every student matching the filters, in one answer (up to 5000), for the Excel export. */
export async function exportRadar(filters = {}, config = {}) {
  const { data } = await api.get(BASE, { ...config, params: { ...clean(filters), export: 1 } });
  return { rows: Array.isArray(data?.data) ? data.data : [], meta: data?.meta || {} };
}

/** One student: signals, reasons, the rule, history, and the flag with its action log. */
export async function getRadarStudent(candidateId, config = {}) {
  const { data } = await api.get(`${BASE}/students/${candidateId}`, config);
  return data.data;
}

// ── Writes: each answers the student as getRadarStudent does ───────────────

async function flagPost(flagId, path, body, idempotencyKey) {
  const { data } = await api.post(`${BASE}/flags/${flagId}/${path}`, body, idempotent(idempotencyKey));
  return data.data;
}

/** ownerId: a staff id, or null to leave the flag unassigned. Needs atRisk.manage. */
export const assignFlag = (flagId, ownerId, { idempotencyKey } = {}) => flagPost(flagId, 'assign', { ownerId: ownerId || null }, idempotencyKey);

/** body: { action, note?, reviewDate? } */
export const logFlagAction = (flagId, body, { idempotencyKey } = {}) => flagPost(flagId, 'actions', body, idempotencyKey);

/** status: 'new' | 'acting' | 'monitoring' */
export const setFlagStatus = (flagId, status, { idempotencyKey } = {}) => flagPost(flagId, 'status', { status }, idempotencyKey);

/** reviewDate: 'YYYY-MM-DD', or null to clear it. */
export const setFlagReviewDate = (flagId, reviewDate, { idempotencyKey } = {}) => flagPost(flagId, 'review-date', { reviewDate: reviewDate || null }, idempotencyKey);

export const resolveFlag = (flagId, note, { idempotencyKey } = {}) => flagPost(flagId, 'resolve', { note: note || null }, idempotencyKey);

/** The reason is required. */
export const dismissFlag = (flagId, reason, { idempotencyKey } = {}) => flagPost(flagId, 'dismiss', { note: reason }, idempotencyKey);

export const reopenFlag = (flagId, note, { idempotencyKey } = {}) => flagPost(flagId, 'reopen', { note: note || null }, idempotencyKey);

/** Work the radar out now, for one batch or (batchId empty) for everyone the caller may refresh. */
export async function refreshRadar(batchId, { idempotencyKey } = {}) {
  const { data } = await api.post(`${BASE}/refresh`, batchId ? { batchId: Number(batchId) } : {}, idempotent(idempotencyKey));
  return data.data;
}
