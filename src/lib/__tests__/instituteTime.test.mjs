// Run with: npm run test:web   (node --test, no extra dependencies)
import test from 'node:test';
import assert from 'node:assert/strict';
import { csvDateTime, instituteDay, instituteInputToDate, toInstituteInput } from '../instituteTime.js';
import { setLocalisation } from '../localisation.js';

test('moments are read on the institute\'s clock, whatever the browser\'s', () => {
  setLocalisation({ timezone: 'Asia/Kolkata' });
  // 2026-06-08 20:00 UTC is 9 June 01:30 in India.
  assert.equal(instituteDay(1780948800), '2026-06-09');
  assert.equal(csvDateTime(1780948800), '2026-06-09 01:30');
  assert.equal(toInstituteInput(1780948800), '2026-06-09T01:30');
  assert.equal(instituteInputToDate('2026-06-09T01:30').getTime(), 1780948800 * 1000);
  setLocalisation({ timezone: 'Asia/Dubai' });
  assert.equal(instituteDay(1780948800), '2026-06-09');
  assert.equal(csvDateTime(1780948800), '2026-06-09 00:00');
  assert.equal(instituteInputToDate('2026-06-09T00:00').getTime(), 1780948800 * 1000);
  setLocalisation(null);
});
