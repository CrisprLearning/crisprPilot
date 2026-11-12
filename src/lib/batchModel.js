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
    startDate: toMillis(row.dateStart ?? row.startDate),
    endDate: toMillis(row.dateEnd ?? row.endDate),
    enrolledCourses: (row.courses || row.enrolledCourses || []).map(normalizeCourse),
    isFrozen,
    prepJourneyType: row.prepJourneyType || '',
    prepJourneyYear: row.prepJourneyYear || '',
    type: normalizeType(row),
    locationId: row.locationId || location?.id || null,
    locationName: row.locationName || location?.name || '',
    classTeachers,
  };
}

// Where a batch is in its life: 'frozen', or by its timeline 'upcoming',
// 'running' or 'concluded'. Either end of the timeline may be unset.
export function batchPhase(batch, now = Date.now()) {
  if (batch.isFrozen) return 'frozen';
  if (batch.startDate && now < batch.startDate) return 'upcoming';
  // The conclude date is the batch's last day.
  if (batch.endDate && now >= batch.endDate + 86400000) return 'concluded';
  return 'running';
}

export const BATCH_PHASE_LABELS = { frozen: 'Frozen', upcoming: 'Upcoming', running: 'Active', concluded: 'Concluded' };

export function isBatchRunning(batch, now = Date.now()) {
  return batchPhase(batch, now) === 'running';
}

// How many more students fit; Infinity when the batch has no limit.
export function seatsAvailable(batch) {
  return batch.seatsLeft === null || batch.seatsLeft === undefined ? Infinity : batch.seatsLeft;
}

export function plural(count, one, many = `${one}s`) {
  return `${count} ${count === 1 ? one : many}`;
}
