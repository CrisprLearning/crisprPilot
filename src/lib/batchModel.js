// What a batch looks like on the Batch Management screen (/batch): how a
// list-batches row from crispr-api is read, and the few rules the screen
// applies itself (where a batch is in its timeline, how many seats are left).
// No imports, so it runs in plain Node: see __tests__/batchModel.test.mjs.

export const CATALOG_TYPE_LABELS = { 1: 'Course', 2: 'Test Series' };

export const PREP_JOURNEY_TYPES = ['IAT', 'NEST'];

export function teacherKey(teacher) {
  return teacher ? `${teacher.type}:${teacher.id}` : '';
}

// A date from the API (epoch seconds, 0 for unset) or a YYYY-MM-DD string,
// as epoch milliseconds, or null.
export function toMillis(value) {
  if (value === null || value === undefined || value === '' || value === 0 || value === '0') return null;
  const number = Number(value);
  if (!Number.isNaN(number)) return number < 10000000000 ? number * 1000 : number;
  const parsed = new Date(value).getTime();
  return Number.isNaN(parsed) ? null : parsed;
}

function normalizeCourse(course) {
  if (course && typeof course === 'object') {
    const type = Number(course.type) || 1;
    return {
      id: course.id,
      title: course.title || course.name || 'Untitled',
      code: course.code || null,
      type,
      typeLabel: course.typeLabel || CATALOG_TYPE_LABELS[type] || 'Course',
    };
  }
  return { id: course, title: String(course), code: null, type: 1, typeLabel: 'Course' };
}

function normalizeType(row) {
  const raw = row.typeLabel || row.type;
  if (typeof raw === 'string' && raw) return raw.toUpperCase() === 'ONLINE' ? 'ONLINE' : 'OFFLINE';
  return Number(raw) === 2 ? 'ONLINE' : 'OFFLINE';
}

// A list-batches row as the screen reads it.
export function normalizeBatch(row) {
  const strength = Number(row.strength ?? row.numberOfStudents) || 0;
  const mappedCandidates = Number(row.mappedCandidates) || 0;
  const isFrozen = row.isFrozen != null ? Boolean(row.isFrozen) : String(row.status || '').toLowerCase() === 'inactive';
  const isArchived = row.isArchived != null ? Boolean(row.isArchived) : String(row.status || '').toLowerCase() === 'archived';
  const classTeachers = Array.isArray(row.classTeachers) ? row.classTeachers : (row.classTeacher ? [row.classTeacher] : []);
  const location = row.location && typeof row.location === 'object' ? row.location : null;
  // A batch from before strengths were required has none, and no seat limit.
  const seatsLeft = strength > 0 ? Math.max(0, strength - mappedCandidates) : null;

  return {
    id: row.id,
    batchName: row.name || row.batchName || '',
    description: row.brief ?? row.description ?? '',
    numberOfStudents: strength,
    mappedCandidates,
    seatsLeft: row.seatsLeft === undefined ? seatsLeft : row.seatsLeft,
    pendingAccess: Number(row.pendingAccess) || 0,
    // Of those without access: waiting to be given a course (never had it, or
    // it ran out) and the ones who had a course taken away on purpose.
    waitingAccess: row.waitingAccess === undefined ? Number(row.pendingAccess) || 0 : Number(row.waitingAccess) || 0,
    revokedAccess: Number(row.revokedAccess) || 0,
    startDate: toMillis(row.dateStart ?? row.startDate),
    endDate: toMillis(row.dateEnd ?? row.endDate),
    // When course access given through the batch ends (epoch ms): the end of
    // the conclude day on the institute's calendar. Null for a batch without a conclude date.
    accessExpiry: toMillis(row.accessExpiry),
    enrolledCourses: (row.courses || row.enrolledCourses || []).map(normalizeCourse),
    isFrozen,
    isArchived,
    // Frozen and archived batches refuse every change.
    isLocked: isFrozen || isArchived,
    prepJourneyType: row.prepJourneyType || '',
    prepJourneyYear: row.prepJourneyYear || '',
    type: normalizeType(row),
    locationId: row.locationId || location?.id || null,
    locationName: row.locationName || location?.name || '',
    classTeachers,
    // Weekly timetable and attendance cutoff: { set, days[7], attendanceCutoff, appliesFrom }.
    timings: normalizeTimings(row.timings),
  };
}

// Where a batch is in its life: 'archived', 'frozen', or by its timeline
// 'upcoming', 'running' or 'concluded'. Either end of the timeline may be unset.
export function batchPhase(batch, now = Date.now()) {
  if (batch.isArchived) return 'archived';
  if (batch.isFrozen) return 'frozen';
  if (batch.startDate && now < batch.startDate) return 'upcoming';
  // The conclude date is the batch's last day.
  if (batch.endDate && now >= batch.endDate + 86400000) return 'concluded';
  return 'running';
}

export const BATCH_PHASE_LABELS = { archived: 'Archived', frozen: 'Frozen', upcoming: 'Upcoming', running: 'Active', concluded: 'Concluded' };

export function isBatchRunning(batch, now = Date.now()) {
  return batchPhase(batch, now) === 'running';
}

// Why a batch cannot be changed right now, or '' when it can.
export function lockedReason(batch) {
  if (batch?.isArchived) return 'Batch is archived. Unarchive it to make changes.';
  if (batch?.isFrozen) return 'Batch is frozen. Unfreeze it to make changes.';
  return '';
}

// How many more students fit; Infinity when the batch has no limit.
export function seatsAvailable(batch) {
  return batch.seatsLeft === null || batch.seatsLeft === undefined ? Infinity : batch.seatsLeft;
}

export function plural(count, one, many = `${one}s`) {
  return `${count} ${count === 1 ? one : many}`;
}

/* ── Batch timings: the weekly timetable and the attendance notifying time ── */

export const TIMING_DAYS = [
  ['mon', 'Monday'], ['tue', 'Tuesday'], ['wed', 'Wednesday'], ['thu', 'Thursday'], ['fri', 'Friday'], ['sat', 'Saturday'], ['sun', 'Sunday'],
];

// The API's `timings` with all seven days, Monday first.
export function normalizeTimings(raw) {
  const byDay = new Map((raw?.days || []).map((day) => [day.day, day]));
  const days = TIMING_DAYS.map(([day, name]) => {
    const saved = byDay.get(day);
    const classDay = Boolean(saved?.classDay);
    return { day, name, classDay, start: classDay ? saved.start || '' : '', end: classDay ? saved.end || '' : '' };
  });
  const attendanceCutoff = raw?.attendanceCutoff || '';
  return {
    set: raw?.set != null ? Boolean(raw.set) : days.some((day) => day.classDay) && Boolean(attendanceCutoff),
    days,
    attendanceCutoff,
    appliesFrom: raw?.appliesFrom || '',
  };
}

// "09:00" as "9:00 am"; '' for no time.
export function formatClock(clock) {
  const match = /^(\d{1,2}):(\d{2})/.exec(String(clock || ''));
  if (!match) return '';
  const hour = Number(match[1]);
  return `${hour % 12 === 0 ? 12 : hour % 12}:${match[2]} ${hour < 12 ? 'am' : 'pm'}`;
}

// What the timings form edits: every day with its tick and times, and the cutoff.
export function timingsDraft(timings) {
  const normal = normalizeTimings(timings);
  return { days: normal.days.map(({ day, classDay, start, end }) => ({ day, classDay, start, end })), attendanceCutoff: normal.attendanceCutoff };
}

export function timingsDraftIsEmpty(draft) {
  return !draft || (!draft.days.some((day) => day.classDay) && !draft.attendanceCutoff);
}

// The form's mistakes: { days: { mon: '…' }, attendanceCutoff: '…', general: '…' }; {} when it can be saved.
// An empty form (no class day, no cutoff) is fine: it saves "no timings".
export function validateTimings(draft) {
  const errors = {};
  if (timingsDraftIsEmpty(draft)) return errors;
  const classDays = draft.days.filter((day) => day.classDay);
  if (classDays.length === 0) errors.general = 'Tick at least one class day, or clear the attendance notifying time to leave the batch without timings.';
  const days = {};
  classDays.forEach((day) => {
    const name = TIMING_DAYS.find(([key]) => key === day.day)[1];
    if (!day.start || !day.end) days[day.day] = `Enter the start and end time for ${name}.`;
    else if (day.end <= day.start) days[day.day] = `${name}: the end time must be after the start time.`;
  });
  if (Object.keys(days).length > 0) errors.days = days;
  if (!draft.attendanceCutoff) {
    errors.attendanceCutoff = 'Enter the attendance notifying time.';
  } else {
    const early = classDays.find((day) => day.end && draft.attendanceCutoff >= day.end);
    if (early) {
      errors.attendanceCutoff = `Must be before the class ends on ${TIMING_DAYS.find(([key]) => key === early.day)[1]} (${formatClock(early.end)}).`;
    }
  }
  return errors;
}

// What the API takes: null for "no timings", else { days, attendanceCutoff }.
export function timingsPayload(draft) {
  if (timingsDraftIsEmpty(draft)) return null;
  return {
    days: draft.days.map((day) => (day.classDay ? { day: day.day, classDay: true, start: day.start, end: day.end } : { day: day.day, classDay: false })),
    attendanceCutoff: draft.attendanceCutoff,
  };
}

// One line for lists: "Mon–Sat 7:30 am – 1:15 pm · punch in by 9:00 am"; '' when not set.
export function timingsSummary(timings) {
  if (!timings?.set) return '';
  const classDays = timings.days.filter((day) => day.classDay);
  const same = classDays.every((day) => day.start === classDays[0].start && day.end === classDays[0].end);
  const short = (day) => day.name.slice(0, 3);
  // Consecutive class days read as a range.
  const indexes = classDays.map((day) => TIMING_DAYS.findIndex(([key]) => key === day.day));
  const consecutive = indexes.every((index, i) => i === 0 || index === indexes[i - 1] + 1);
  const names = classDays.length > 2 && consecutive ? `${short(classDays[0])}–${short(classDays[classDays.length - 1])}` : classDays.map(short).join(', ');
  const hours = same ? ` ${formatClock(classDays[0].start)} – ${formatClock(classDays[0].end)}` : '';
  return `${names}${hours} · punch in by ${formatClock(timings.attendanceCutoff)}`;
}
