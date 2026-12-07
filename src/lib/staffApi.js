import { api, idempotent, newIdempotencyKey } from './api';

// Staff, their attendance, leave and payroll (crispr-api, docs/STAFF_PAYROLL_API.md):
//
//   /admin/staff              the directory: profile, salary structure, payout account, biometric ID
//   /admin/staff-attendance   the day read from biometric punches, with manual marks
//   /admin/staff-leave        leave types, balances, requests and their approval
//   /admin/payroll            monthly salary runs: prepare, approve, pay
//
// Money is whole minor units everywhere, with the row's `currency` (src/lib/money.js shows it and reads major units).
// A profile's `mobile` has `countryCode` beside it (src/lib/phone.js).
// Days of leave and loss of pay are in halves (0.5, 1, 1.5). A form passes its
// Idempotency-Key as `options.idempotencyKey` (src/lib/useSubmitOnce.js); a
// button that may be pressed again on purpose (Check Status, Verify, the pay
// loop) sends a fresh key each time.

const STAFF = '/admin/staff';
const ATTENDANCE = '/admin/staff-attendance';
const LEAVE = '/admin/staff-leave';
const PAYROLL = '/admin/payroll';

const fresh = () => idempotent(newIdempotencyKey());
const keyed = (options) => idempotent(options?.idempotencyKey);
const clean = (params) => Object.fromEntries(Object.entries(params).filter(([, value]) => value !== '' && value !== null && value !== undefined));
const paged = (data) => ({ rows: data.data, total: data.meta.total, page: data.meta.page, lastPage: data.meta.last_page, meta: data.meta });

// ── Staff ─────────────────────────────────────────────────────────────────────

export const EMPLOYMENT_TYPES = [
  { value: 'full_time', label: 'Full time' },
  { value: 'part_time', label: 'Part time' },
  { value: 'contract', label: 'Contract' },
];
export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const SALARY_COMPONENT_MAX = 12;

export async function listStaff({ search, locationId, department, employmentType, status = 'active', page = 1, perPage = 20 } = {}, config) {
  const { data } = await api.get(STAFF, { ...config, params: clean({ search, locationId, department, employmentType, status, page, perPage }) });
  return { ...paged(data), counts: data.meta.counts, viewer: data.meta.viewer, gateway: data.meta.gateway };
}

export async function getStaffOptions(config) {
  return (await api.get(`${STAFF}/options`, config)).data.data;
}

export async function getStaff(id, config) {
  return (await api.get(`${STAFF}/${id}`, config)).data.data;
}

export async function saveStaff(id, body, options) {
  const { data } = id ? await api.put(`${STAFF}/${id}`, body, keyed(options)) : await api.post(STAFF, body, keyed(options));
  return data.data;
}

export async function setStaffActive(id, active) {
  return (await api.post(`${STAFF}/${id}/status`, { active }, fresh())).data.data;
}

export async function deleteStaff(id) {
  return (await api.delete(`${STAFF}/${id}`, fresh())).data.data;
}

export async function addStaffBiometric(id, body, options) {
  return (await api.post(`${STAFF}/${id}/biometric`, body, keyed(options))).data.data;
}

export async function revokeStaffBiometric(id, mappingId) {
  return (await api.delete(`${STAFF}/${id}/biometric/${mappingId}`, fresh())).data.data;
}

// The payout account: { bankAccount, gateway }. It is never edited, only deleted and added again.
export async function getStaffBank(id, config) {
  return (await api.get(`${STAFF}/${id}/bank-account`, config)).data.data;
}

export async function addStaffBank(id, body, options) {
  return (await api.post(`${STAFF}/${id}/bank-account`, body, keyed(options))).data.data;
}

export async function verifyStaffBank(id) {
  return (await api.post(`${STAFF}/${id}/bank-account/verify`, {}, fresh())).data.data;
}

export async function deleteStaffBank(id) {
  return (await api.delete(`${STAFF}/${id}/bank-account`, fresh())).data.data;
}

export const BANK_STATUS = {
  unverified: { label: 'Not verified', tone: 'pending', icon: 'ti-time' },
  verifying: { label: 'Verifying', tone: 'processing', icon: 'ti-reload' },
  verified: { label: 'Verified', tone: 'refunded', icon: 'ti-check' },
  failed: { label: 'Verification failed', tone: 'rejected', icon: 'ti-close' },
};

// ── Attendance ────────────────────────────────────────────────────────────────

export const ATTENDANCE_STATUS = {
  present: { label: 'Present', short: 'P' },
  half_day: { label: 'Half day', short: 'H' },
  absent: { label: 'Absent', short: 'A' },
  on_leave: { label: 'On leave', short: 'L' },
  holiday: { label: 'Holiday', short: 'HD' },
  week_off: { label: 'Weekly off', short: 'WO' },
  not_employed: { label: 'Not on the rolls', short: '' },
};
// What a day can be set to by hand. Leave is never marked here: it comes from an approved request.
export const MANUAL_STATUSES = ['present', 'half_day', 'absent', 'holiday', 'week_off'];

export async function getAttendanceMonth({ month, locationId, department, search } = {}, config) {
  return (await api.get(`${ATTENDANCE}/month`, { ...config, params: clean({ month, locationId, department, search }) })).data.data;
}

export async function getAttendanceDay({ date, locationId, department, search } = {}, config) {
  return (await api.get(`${ATTENDANCE}/day`, { ...config, params: clean({ date, locationId, department, search }) })).data.data;
}

export async function getStaffAttendance(staffId, month, config) {
  return (await api.get(`${ATTENDANCE}/staff/${staffId}`, { ...config, params: clean({ month }) })).data.data;
}

export async function markAttendance(body, options) {
  return (await api.post(`${ATTENDANCE}/mark`, body, keyed(options))).data.data;
}

export async function clearAttendanceMark(body, options) {
  return (await api.post(`${ATTENDANCE}/clear`, body, keyed(options))).data.data;
}

// The attendance rules live in Settings (group `staff`): changing them needs settings.edit.
export async function saveAttendanceRules(body, options) {
  return (await api.put('/admin/settings/staff', body, keyed(options))).data.data;
}

// ── Leave ─────────────────────────────────────────────────────────────────────

export const LEAVE_STATUSES = ['pending', 'approved', 'rejected', 'cancelled'];
export const LEAVE_STATUS = {
  pending: { label: 'Pending', tone: 'pending', icon: 'ti-time' },
  approved: { label: 'Approved', tone: 'refunded', icon: 'ti-check' },
  rejected: { label: 'Rejected', tone: 'rejected', icon: 'ti-close' },
  cancelled: { label: 'Cancelled', tone: 'revoked', icon: 'ti-back-left' },
};
export const HALF_DAY_OPTIONS = [
  { value: 0, label: 'Full day' },
  { value: 1, label: 'First half' },
  { value: 2, label: 'Second half' },
];

export async function getLeaveTypes(config) {
  return (await api.get(`${LEAVE}/types`, config)).data.data;
}

export async function saveLeaveType(id, body, options) {
  const { data } = id ? await api.put(`${LEAVE}/types/${id}`, body, keyed(options)) : await api.post(`${LEAVE}/types`, body, keyed(options));
  return data.data;
}

export async function listLeaveRequests({ status, staffId, locationId, q, from, to, page = 1, perPage = 20 } = {}, config) {
  const { data } = await api.get(`${LEAVE}/requests`, { ...config, params: clean({ status, staffId, locationId, q, from, to, page, perPage }) });
  return { ...paged(data), counts: data.meta.counts, viewer: data.meta.viewer };
}

// The signed-in user's own profile, balances and requests ({ staff: null } when no profile is linked).
export async function getMyLeave(year, config) {
  return (await api.get(`${LEAVE}/my`, { ...config, params: clean({ year }) })).data.data;
}

export async function previewLeave({ staffId, fromDate, toDate, halfDay }, config) {
  return (await api.get(`${LEAVE}/preview`, { ...config, params: clean({ staffId, fromDate, toDate, halfDay }) })).data.data;
}

// `own` files it for the signed-in user; otherwise HR files it for body.staffId.
export async function requestLeave(body, { own = false, idempotencyKey } = {}) {
  return (await api.post(own ? `${LEAVE}/my/requests` : `${LEAVE}/requests`, body, idempotent(idempotencyKey))).data.data;
}

export async function decideLeave(id, action, note, options) {
  return (await api.post(`${LEAVE}/requests/${id}/${action}`, { note: note || null }, keyed(options))).data.data;
}

export async function getLeaveBalances({ year, locationId, search } = {}, config) {
  const { data } = await api.get(`${LEAVE}/balances`, { ...config, params: clean({ year, locationId, search }) });
  return { rows: data.data, year: data.meta.year, types: data.meta.types };
}

export async function getLeaveLedger(staffId, year, config) {
  return (await api.get(`${LEAVE}/staff/${staffId}/ledger`, { ...config, params: clean({ year }) })).data.data;
}

export async function adjustLeave(staffId, body, options) {
  return (await api.post(`${LEAVE}/staff/${staffId}/adjust`, body, keyed(options))).data.data;
}

// ── Payroll ───────────────────────────────────────────────────────────────────

export const RUN_STATUS = {
  draft: { label: 'Draft', tone: 'revoked', icon: 'ti-pencil' },
  submitted: { label: 'Awaiting approval', tone: 'pending', icon: 'ti-time' },
  approved: { label: 'Approved', tone: 'processing', icon: 'ti-check' },
  paying: { label: 'Paying', tone: 'processing', icon: 'ti-reload' },
  paid: { label: 'Paid', tone: 'refunded', icon: 'ti-check' },
  cancelled: { label: 'Cancelled', tone: 'rejected', icon: 'ti-close' },
};
export const RUN_STATUSES = ['draft', 'submitted', 'approved', 'paying', 'paid', 'cancelled'];
export const PAY_STATUS = {
  unpaid: { label: 'Unpaid', tone: 'pending', icon: 'ti-time' },
  processing: { label: 'Processing', tone: 'processing', icon: 'ti-reload' },
  paid: { label: 'Paid', tone: 'refunded', icon: 'ti-check' },
  failed: { label: 'Failed', tone: 'rejected', icon: 'ti-alert' },
};
export const NOTE_MAX = 240;
export const REFERENCE_MAX = 80;

export async function listPayrollRuns({ month, status, locationId, page = 1, perPage = 20 } = {}, config) {
  const { data } = await api.get(`${PAYROLL}/runs`, { ...config, params: clean({ month, status, locationId, page, perPage }) });
  return { ...paged(data), viewer: data.meta.viewer, paymentMethods: data.meta.paymentMethods };
}

export async function getPayrollRun(id, config) {
  return (await api.get(`${PAYROLL}/runs/${id}`, config)).data.data;
}

export async function createPayrollRun(body, options) {
  return (await api.post(`${PAYROLL}/runs`, body, keyed(options))).data.data;
}

// recalculate | submit: the run again.
export async function payrollRunAction(id, action, body = {}, options) {
  return (await api.post(`${PAYROLL}/runs/${id}/${action}`, body, options ? keyed(options) : fresh())).data.data;
}

export async function cancelPayrollRun(id) {
  return (await api.delete(`${PAYROLL}/runs/${id}`, fresh())).data.data;
}

export async function addPayrollLine(runId, staffId, options) {
  return (await api.post(`${PAYROLL}/runs/${runId}/lines`, { staffId }, keyed(options))).data.data;
}

export async function removePayrollLine(lineId) {
  return (await api.delete(`${PAYROLL}/lines/${lineId}`, fresh())).data.data;
}

export async function setPayrollLop(lineId, lopDays, reason, options) {
  return (await api.put(`${PAYROLL}/lines/${lineId}/lop`, { lopDays, reason: reason || null }, keyed(options))).data.data;
}

export async function addPayrollAdjustment(lineId, body, options) {
  return (await api.post(`${PAYROLL}/lines/${lineId}/adjustments`, body, keyed(options))).data.data;
}

export async function removePayrollAdjustment(adjustmentId) {
  return (await api.delete(`${PAYROLL}/adjustments/${adjustmentId}`, fresh())).data.data;
}

// Pays up to ten unpaid lines that have a verified account: { results, remaining, stopped, run }.
// Called again while `remaining` is above zero, each time with a key of its own.
export async function payPayrollRun(runId, lineIds) {
  return (await api.post(`${PAYROLL}/runs/${runId}/pay`, lineIds ? { lineIds } : {}, fresh())).data.data;
}

// One line through the gateway. The form's key is kept across a lost answer, so a
// retried request is answered from the first one instead of being made again.
export async function payPayrollLine(lineId, options) {
  return (await api.post(`${PAYROLL}/lines/${lineId}/pay`, {}, keyed(options))).data.data;
}

export async function checkPayrollLine(lineId) {
  return (await api.post(`${PAYROLL}/lines/${lineId}/check`, {}, fresh())).data.data;
}

export async function markPayrollLinePaid(lineId, body, options) {
  return (await api.post(`${PAYROLL}/lines/${lineId}/mark-paid`, body, keyed(options))).data.data;
}

// The payslip PDF as a Blob.
export async function getPayslip(lineId) {
  return (await api.get(`${PAYROLL}/lines/${lineId}/payslip`, { responseType: 'blob' })).data;
}

export async function getPayrollApprovers(config) {
  return (await api.get(`${PAYROLL}/approvers`, config)).data.data;
}

export async function setPayrollApprovers(userIds) {
  return (await api.put(`${PAYROLL}/approvers`, { userIds }, fresh())).data.data;
}
