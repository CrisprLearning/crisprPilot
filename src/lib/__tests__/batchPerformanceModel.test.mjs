import test from 'node:test';
import assert from 'node:assert/strict';
import {
  badgeHolders, boardEntries, byRank, chapterList, chapterName, chapterSubject, consistentStudents, flagsFor, needsAttention,
  performanceView, questionSplit, testGap, testTurnout,
} from '../batchPerformanceModel.js';

const student = (over = {}) => ({
  id: 1, name: 'A', status: 'active', performance: 60, performanceDelta: null, testsCounted: 3, rank: 1,
  attendance: { tracked: true, percent: 90 }, lectures: 40, activity: { activeDays: 3 }, feesOverdue: 0, onLeave: false, ...over,
});

test('flags tell an unscored student from one without tests', () => {
  assert.deepEqual(flagsFor(student()), []);
  assert.deepEqual(flagsFor(student({ performance: null })), [['ghost', 'Not scored yet']]);
  assert.deepEqual(flagsFor(student({ performance: null, testsCounted: 0 })), [['ghost', 'No tests']]);
  assert.equal(needsAttention(student({ attendance: { tracked: true, percent: 74 } })), true);
  assert.equal(needsAttention(student({ attendance: { tracked: false, percent: null } })), false);
});

test('the view bands, ranks and counts the students', () => {
  const report = {
    scope: { batches: [{ id: 1, strength: 10 }] },
    students: [student({ id: 1, performance: 100, performanceDelta: 4 }), student({ id: 2, name: 'B', performance: 45, performanceDelta: -12 }), student({ id: 3, name: 'C', performance: null, attendance: { tracked: true, percent: 60 }, lectures: null })],
    tests: [{ strength: 4, attempted: 2 }, { strength: 0, attempted: 0 }],
  };
  const v = performanceView(report);
  assert.equal(v.best, 100);
  assert.equal(v.lowest, 45);
  assert.equal(v.turnout, 50);
  assert.equal(v.bands[9].count, 1);
  assert.equal(v.bands[4].count, 1);
  assert.deepEqual(v.improved.map((s) => s.id), [1]);
  assert.deepEqual(v.slipping.map((s) => s.id), [2]);
  assert.deepEqual(v.lowAttendance.map((s) => s.id), [3]);
  assert.equal(v.attendanceBands.reduce((n, b) => n + b.value, 0), 3);
  assert.deepEqual(byRank([student({ id: 9, rank: null }), student({ id: 8, rank: 2 })]).map((s) => s.id), [8, 9]);
});

test('test gap and turnout are unknown rather than zero', () => {
  assert.equal(testGap({ average: 60, everyoneAverage: 50, max: 100 }), 10);
  assert.equal(testGap({ average: 60, everyoneAverage: null, max: 100 }), null);
  assert.equal(testTurnout({ attempted: 1, strength: 0 }), null);
});

test('questions without a recorded breakdown are kept apart', () => {
  assert.deepEqual(questionSplit({ asked: 10, breakdownAsked: 6, correct: 5, wrong: 1, skipped: 2 }), { split: 6, unsplit: 4, unknown: 2 });
  assert.deepEqual(questionSplit(null), { split: 0, unsplit: 0, unknown: 0 });
});

test('chapters', () => {
  const list = Array.from({ length: 8 }, (_, i) => ({ n: i }));
  assert.deepEqual(chapterList(list, 'weak').map((c) => c.n), [0, 1, 2, 3, 4, 5]);
  assert.deepEqual(chapterList(list, 'strong').map((c) => c.n), [7, 6, 5, 4, 3, 2]);
  assert.equal(chapterName({ name: 'Chapter 3: Motion' }), 'Motion');
  assert.equal(chapterSubject({ subject: 'Plus Two - Mathemtatics' }), '+2 Maths');
});

test('community lists keep to the students in view', () => {
  const s = { id: 1, name: 'A', streak: 2, activeDays7: 2, week: [{ learn: 50, practice: 0 }, { learn: 0, practice: 0 }], badges: [{ type: 'topper', count: 2 }] };
  const byId = new Map([[1, s]]);
  assert.equal(boardEntries({ entries: [{ id: 1 }, { id: 2 }] }, byId).length, 1);
  assert.equal(boardEntries(undefined, byId).length, 0);
  const own = consistentStudents({ entries: [{ id: 2 }] }, [s], byId);
  assert.equal(own.fromApp, false);
  assert.deepEqual([own.rows[0].learn, own.rows[0].practice], [50, 0]);
  assert.equal(badgeHolders([s], 'TOPPER')[0].count, 2);
});
