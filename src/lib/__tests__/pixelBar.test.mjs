import test from 'node:test';
import assert from 'node:assert/strict';
import { percentText, pixelBar, practiceTime } from '../pixelBar.js';

test('one block per question, lit up to the number answered', () => {
  const cells = pixelBar({ questions: 5, attempted: 2, mix: { easy: 2, medium: 2, hard: 1 } });
  assert.equal(cells.length, 5);
  assert.deepEqual(cells.map((c) => c.lit), [true, true, false, false, false]);
});

test('a long chapter shares blocks, and one answer lights the first', () => {
  const cells = pixelBar({ questions: 200, attempted: 1, mix: { easy: 100, medium: 60, hard: 40 } });
  assert.equal(cells.length, 50);
  assert.equal(cells.filter((c) => c.lit).length, 1);
});

test('chapters of one difficulty, or with no questions, still draw', () => {
  for (const mix of [{ easy: 4 }, { hard: 4 }, undefined]) {
    pixelBar({ questions: 4, attempted: 4, mix }).forEach((c) => assert.match(c.color, /^rgb\(\d+, \d+, \d+\)$/));
  }
  assert.deepEqual(pixelBar({ questions: 0, attempted: 0 }), []);
});

test('accuracy and time read as in the app', () => {
  assert.equal(percentText(17, 19), '89.5%');
  assert.equal(percentText(8, 8), '100%');
  assert.equal(percentText(0, 0), '—');
  assert.equal(practiceTime(45), '45 s');
  assert.equal(practiceTime(725), '12 min');
  assert.equal(practiceTime(3900), '1 h 05 min');
});
