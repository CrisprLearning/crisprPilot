import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatDate, formatHours, hoursInputError, hoursInputToMinutes, hoursNumber, minutesToHoursInput, overviewSheet, trackerSheet, verdictRank, verdictTone,
} from '../syllabusCoverageModel.js';

test('minutes are shown as hours with one decimal at most', () => {
  assert.equal(hoursNumber(480), 8);
  assert.equal(hoursNumber(450), 7.5);
  assert.equal(hoursNumber(50), 0.8);
  assert.equal(formatHours(0), '0 h');
  assert.equal(formatHours(789), '13.2 h');
});

test('an hours field converts to whole minutes and back', () => {
  assert.equal(hoursInputToMinutes('1.5'), 90);
  assert.equal(hoursInputToMinutes('0.75'), 45);
  assert.equal(hoursInputToMinutes(' 8 '), 480);
  assert.equal(hoursInputToMinutes('1.555'), null);
  assert.equal(hoursInputToMinutes('-1'), null);
  assert.equal(hoursInputToMinutes('two'), null);
  assert.equal(minutesToHoursInput(90), '1.5');
  assert.equal(minutesToHoursInput(50), '0.83');
  assert.equal(minutesToHoursInput(null), '');
});

test('an hours field says what is wrong with it', () => {
  assert.equal(hoursInputError('', { required: true, label: 'Planned hours' }), 'Planned hours is required.');
  assert.equal(hoursInputError(''), '');
  assert.equal(hoursInputError('abc'), 'Hours must be a number such as 2 or 1.5.');
  assert.equal(hoursInputError('1001', { max: 1000 }), 'Hours can be at most 1000.');
  assert.equal(hoursInputError('1000', { max: 1000 }), '');
});

test('dates read as day month year', () => {
  assert.equal(formatDate('2026-12-05'), '5 Dec 2026');
  assert.equal(formatDate(null), '—');
});

test('verdicts are coloured and ranked from the latest to the safest', () => {
  assert.equal(verdictTone({ code: 'late' }), 'bad');
  assert.equal(verdictTone({ code: 'on_track' }), 'good');
  assert.equal(verdictTone({ code: 'no_pace' }), 'warn');
  assert.equal(verdictTone({ code: 'no_plan' }), 'muted');
  const order = [{ code: 'no_plan' }, { code: 'on_track', days: 40 }, { code: 'on_track', days: 2 }, { code: 'no_pace' }, { code: 'late', days: 3 }, { code: 'late', days: 60 }];
  const ranks = order.map(verdictRank);
  assert.deepEqual([...ranks].sort((a, b) => a - b), ranks);
});

test('the Excel sheets write hours, not minutes', () => {
  const row = {
    name: 'Batch A', locationName: 'Calicut', courses: [{ title: 'IAT' }], instructors: [{ name: 'Anil' }], hasPlan: true, percent: 47.9, plannedMinutes: 8640, coveredMinutes: 4140,
    taughtMinutes: 4200, units: 18, unitsDone: 8, unitsBehind: 1, weeklyMinutes: 571, requiredWeeklyMinutes: 458, projectedFinish: '2027-02-15', examDate: '2027-03-15',
    verdict: { code: 'late', days: 12, label: '12 days late' }, mostBehind: { subject: 'Chemistry', verdict: { label: '12 days late' } },
  };
  const sheet = overviewSheet([row, { name: 'Batch B', hasPlan: false, verdict: { code: 'no_plan', label: 'No plan yet' } }]);
  assert.equal(sheet.rows.length, 3);
  assert.deepEqual(sheet.rows[1].slice(0, 8), ['Batch A', 'Calicut', 'IAT', 'Anil', 47.9, 144, 69, 70]);
  assert.equal(sheet.rows[1][16], -12);
  assert.equal(sheet.rows[2][4], '');

  const tracker = {
    batch: { name: 'Batch A' }, examDate: '2027-03-15',
    overall: { percent: 50, plannedMinutes: 120, coveredMinutes: 60, weeklyMinutes: 60, requiredWeeklyMinutes: null, projectedFinish: null, verdict: { label: 'On track' } },
    subjects: [{ subject: 'Biology', items: [{ title: 'Cells', plannedMinutes: 120, taughtMinutes: 60, scheduledMinutes: 0, percent: 50, status: 'in_progress', targetDate: null, startedOn: '2026-12-01', completedOn: null }] }],
  };
  const unitRows = trackerSheet(tracker).rows;
  assert.deepEqual(unitRows[unitRows.length - 1], ['Biology', 'Cells', 2, 1, 0, 50, 'In progress', '', '2026-12-01', '']);
});
