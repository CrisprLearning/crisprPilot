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

test('an ISO date-time string is read as the same moment as its epoch', async () => {
  const { instituteWallDate, formatInstitute } = await import('../instituteTime.js');
  setLocalisation({ timezone: 'Asia/Kolkata' });
  const wall = instituteWallDate('2026-06-08T20:00:00Z');
  assert.deepEqual([wall.getDate(), wall.getHours(), wall.getMinutes()], [9, 1, 30]);
  assert.equal(formatInstitute('2026-06-08T20:00:00Z'), formatInstitute(1780948800));
  assert.equal(instituteWallDate('not a date'), null);
  setLocalisation(null);
});
