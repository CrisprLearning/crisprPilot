import { api } from './api';

const RECORDS_BASE = '/admin/attendance-record';

function clean(params) {
  const out = {};
  Object.entries(params || {}).forEach(([key, value]) => {
    if (value === undefined || value === null || value === '') return;
    out[key] = value;
  });
  return out;
}

// GET /admin/attendance-record/list
// Returns { success, data: [...], pagination: { total, size, currentPage, lastPage } }
export async function listAttendanceRecords({
  id,
  userId,
  userType,
  locationId,
  batchIds, // comma-separated string or array of batch ids to filter by
  year,
  month,
  day,
  filterBy,
  sortBy = 'date',
  sortOrder = 'DESC',
  page = 1,
  size = 20,
} = {}) {
  const batchIdsParam = Array.isArray(batchIds) ? batchIds.filter(Boolean).join(',') : batchIds;
  const { data } = await api.get(`${RECORDS_BASE}/list`, {
    params: clean({ id, userId, userType, locationId, batchIds: batchIdsParam, year, month, day, filterBy, sortBy, sortOrder, page, size }),
  });
  return data;
}

// POST /admin/attendance-record/send-parent-notification
// Wrapper endpoint for notifying parents of absentees. It logs to
// attendance_notification_log (preventing duplicate notifications for the same
// student/date) before internally invoking the campaign API.
//   date: 'DD-MM-YYYY'
//   data: [{ batch: <batchId number>, absentees: [<studentId numbers>] }]
// The alert goes to each student's primary contact (the one linked parent who
// is messaged). → { message, data: { absenteesReceived, notified, campaign,
//   notifiedIds, notifiedTo: [{ studentId, parentId, parentName, mobile (masked) }],
//   alreadyNotifiedIds, noParentIds (no parent linked), invalidParentMobileIds
//   (the primary contact has no valid number), notEligibleIds (present, inactive
//   or unknown), holidayIds, and the counts skippedAlreadyNotified,
//   skippedNoParent, skippedNotEligible, skippedHolidays } }
// A student with no parent contact is not logged, so they can be notified
// later the same day once a parent is linked. Daily rows carry `parentContact`
// ({ parentId, name, relation, mobile (masked), canNotify } or null) and, once
// notified, `parentNotifiedTo` ({ parentId, name, mobile (masked) }).
export async function sendParentNotification({ date, data: payloadData } = {}) {
  const { data } = await api.post(`${RECORDS_BASE}/send-parent-notification`, {
    date,
    data: payloadData,
  });
  return data;
}

// GET /admin/attendance-record/daily — Present and Absent rows (one per
// person, batch and day). Absent = a member of an active offline batch with
// no Present row on a day the batch had class (someone in it punched in).
//   dateFrom, dateTo  'YYYY-MM-DD' (≤ 92 days apart)
//   batchIds          array or comma-separated string
//   status            'present' | 'absent' | (all)
//   export            true → every matching row (≤ 5000), no paging
// Returns { success, data: [{ date, userId, userType, userTypeLabel, userName,
//   batchId, batchName, locationId, locationName, biometricKey, checkIn, checkOut,
//   status }], counts: { present, absent, total }, pagination }
export async function listDailyAttendance({
  dateFrom, dateTo, batchIds, locationId, userType, userId, status, search, page = 1, size = 50, exportAll = false,
} = {}) {
  const batchIdsParam = Array.isArray(batchIds) ? batchIds.filter(Boolean).join(',') : batchIds;
  const { data } = await api.get(`${RECORDS_BASE}/daily`, {
    params: clean({
      dateFrom, dateTo, batchIds: batchIdsParam, locationId, userType, userId, status, search,
      page: exportAll ? undefined : page, size: exportAll ? undefined : size, export: exportAll ? 1 : undefined,
    }),
  });
  return data;
}

// GET /admin/attendance-record/monthly-report?batchId=&year=&month=
// Returns { success, data: { batch, year, month, daysInMonth, classDays, workingDays,
//   rows: [{ userId, name, biometricKey, workingDays, present, absent, percentage,
//   daily: { [day]: 'P' | 'A' | null } }] } }
export async function getMonthlyReport({ batchId, year, month }) {
  const { data } = await api.get(`${RECORDS_BASE}/monthly-report`, { params: { batchId, year, month } });
  return data?.data;
}

// GET /admin/attendance-record/notification-log — audit of parent notifications
// (who was told about which absent day, by whom, when). A class teacher sees
// their own batches only.
// Returns { success, data: [{ id, date, studentId, studentName, batchId, batchName,
//   sentAt, sentBy, sentByName, route: 'manual'|'automated', campaignUuid }], pagination }
export async function listNotificationLog({ dateFrom, dateTo, batchIds, search, page = 1, size = 20 } = {}) {
  const batchIdsParam = Array.isArray(batchIds) ? batchIds.filter(Boolean).join(',') : batchIds;
  const { data } = await api.get(`${RECORDS_BASE}/notification-log`, {
    params: clean({ dateFrom, dateTo, batchIds: batchIdsParam, search, page, size }),
  });
  return data;
}
