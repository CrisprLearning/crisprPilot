// Run with: npm run test:web   (node --test, no extra dependencies)
import test from 'node:test';
import assert from 'node:assert/strict';
import { batchPhase, isBatchRunning, normalizeBatch, plural, seatsAvailable, teacherKey, toMillis } from '../batchModel.js';

const DAY = 86400000;

// A list-batches row as crispr-api returns it.
function apiRow(overrides = {}) {
  return {
    id: 12,
    type: 1,
    typeLabel: 'OFFLINE',
    name: 'IAT 2027 - Morning A',
    brief: 'Morning batch',
    strength: 12,
    dateStart: 1800000000,
    dateEnd: 1830000000,
    locationId: 3,
    location: { id: 3, name: 'Main Campus', address: 'MG Road' },
    prepJourneyType: 'IAT',
    prepJourneyYear: 2027,
    status: 'Active',
    isFrozen: false,
    mappedCandidates: 10,
    seatsLeft: 2,
    pendingAccess: 2,
    courses: [
      { id: 4, title: 'IAT 2027 Course', code: 'CR0004', type: 1, typeLabel: 'Course' },
      { id: 7, title: 'IAT 2027 Tests', code: 'CR0007', type: 2, typeLabel: 'Test Series' },
    ],
    classTeachers: [{ type: 'instructor', id: 5, name: 'Anil' }, { type: 'mentor', id: 5, name: 'Meera' }],
    ...overrides,
  };
}

test('normalizeBatch reads a list-batches row', () => {
  const batch = normalizeBatch(apiRow());

  assert.equal(batch.batchName, 'IAT 2027 - Morning A');
  assert.equal(batch.description, 'Morning batch');
  assert.deepEqual([batch.numberOfStudents, batch.mappedCandidates, batch.seatsLeft, batch.pendingAccess], [12, 10, 2, 2]);
  assert.deepEqual([batch.startDate, batch.endDate], [1800000000000, 1830000000000]);
  assert.deepEqual([batch.type, batch.locationId, batch.locationName], ['OFFLINE', 3, 'Main Campus']);
  assert.deepEqual([batch.prepJourneyType, batch.prepJourneyYear], ['IAT', 2027]);
  assert.deepEqual(batch.enrolledCourses.map((course) => course.typeLabel), ['Course', 'Test Series']);
  assert.equal(batch.classTeachers.length, 2);
  assert.equal(batch.isFrozen, false);
});

test('the batch type comes from its label, or from the number when there is none', () => {
  assert.equal(normalizeBatch(apiRow({ type: 2, typeLabel: 'ONLINE', location: null, locationId: 0 })).type, 'ONLINE');
  assert.equal(normalizeBatch(apiRow({ type: 2, typeLabel: undefined })).type, 'ONLINE');
  assert.equal(normalizeBatch(apiRow({ type: 1, typeLabel: undefined })).type, 'OFFLINE');
  assert.equal(normalizeBatch(apiRow({ type: 2, typeLabel: 'ONLINE', location: null, locationId: 0 })).locationName, '');
});

test('a frozen batch is recognised from isFrozen or, on an older API, from status Inactive', () => {
  assert.equal(normalizeBatch(apiRow({ isFrozen: true })).isFrozen, true);
  assert.equal(normalizeBatch(apiRow({ isFrozen: undefined, status: 'Inactive' })).isFrozen, true);
  assert.equal(normalizeBatch(apiRow({ isFrozen: undefined, status: 'Active' })).isFrozen, false);
});

test('seats left falls back to strength minus members, and a batch without a strength has no limit', () => {
  assert.equal(normalizeBatch(apiRow({ seatsLeft: undefined })).seatsLeft, 2);
  assert.equal(normalizeBatch(apiRow({ seatsLeft: undefined, strength: 8 })).seatsLeft, 0);

  const unlimited = normalizeBatch(apiRow({ strength: 0, seatsLeft: null }));
  assert.equal(unlimited.seatsLeft, null);
  assert.equal(seatsAvailable(unlimited), Infinity);
  assert.equal(seatsAvailable(normalizeBatch(apiRow())), 2);
  assert.equal(seatsAvailable(normalizeBatch(apiRow({ mappedCandidates: 12, seatsLeft: 0 }))), 0);
});

test('unset dates, a missing class teacher list and plain course ids are tolerated', () => {
  const batch = normalizeBatch(apiRow({ dateStart: 0, dateEnd: 0, classTeachers: undefined, classTeacher: { type: 'mentor', id: 9, name: 'Rohan' }, courses: [4] }));

  assert.deepEqual([batch.startDate, batch.endDate], [null, null]);
  assert.deepEqual(batch.classTeachers.map(teacherKey), ['mentor:9']);
  assert.deepEqual(batch.enrolledCourses, [{ id: 4, title: '4', code: null, type: 1, typeLabel: 'Course' }]);
  assert.deepEqual(normalizeBatch(apiRow({ classTeachers: undefined })).classTeachers, []);
});

test('toMillis takes epoch seconds, epoch milliseconds and date strings', () => {
  assert.equal(toMillis(1800000000), 1800000000000);
  assert.equal(toMillis(1800000000000), 1800000000000);
  assert.equal(toMillis('2027-01-15'), Date.parse('2027-01-15'));
  for (const unset of [0, '0', '', null, undefined, 'not a date']) assert.equal(toMillis(unset), null);
});

test('a batch is upcoming, running or concluded by its timeline, and frozen wins over all', () => {
  const now = Date.UTC(2027, 0, 15, 12);
  const batch = (start, end, isFrozen = false) => ({ startDate: start, endDate: end, isFrozen });

  assert.equal(batchPhase(batch(now + DAY, now + 30 * DAY), now), 'upcoming');
  assert.equal(batchPhase(batch(now - DAY, now + 30 * DAY), now), 'running');
  assert.equal(batchPhase(batch(now - 30 * DAY, now - 2 * DAY), now), 'concluded');
  // The conclude date is the batch's last day, not the first day after it.
  assert.equal(batchPhase(batch(now - 30 * DAY, now - DAY / 2), now), 'running');
  // Either end may be unset.
  assert.equal(batchPhase(batch(null, null), now), 'running');
  assert.equal(batchPhase(batch(null, now - 2 * DAY), now), 'concluded');
  assert.equal(batchPhase(batch(now + DAY, null), now), 'upcoming');
  assert.equal(batchPhase(batch(now - DAY, now + DAY, true), now), 'frozen');

  assert.equal(isBatchRunning(batch(now - DAY, now + DAY), now), true);
  assert.equal(isBatchRunning(batch(now - DAY, now + DAY, true), now), false);
  assert.equal(isBatchRunning(batch(now + DAY, null), now), false);
});

test('teacherKey tells an instructor from a mentor with the same id', () => {
  assert.notEqual(teacherKey({ type: 'instructor', id: 5 }), teacherKey({ type: 'mentor', id: 5 }));
  assert.equal(teacherKey(null), '');
});

test('plural', () => {
  assert.equal(plural(1, 'student'), '1 student');
  assert.equal(plural(0, 'student'), '0 students');
  assert.equal(plural(2, 'batch', 'batches'), '2 batches');
});
