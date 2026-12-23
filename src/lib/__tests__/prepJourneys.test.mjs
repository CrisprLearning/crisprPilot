// Run with: npm run test:web   (node --test, no extra dependencies)
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  NO_JOURNEY, batchLabelWithJourney, journeyChoices, journeyCodeForType, journeyKey, journeyLabel, journeyOf,
  journeyTypeForCode, journeyTypes, journeyYears, matchesJourney, parseJourneyKey,
} from '../prepJourneys.js';

test('codes and names follow the API enum', () => {
  assert.equal(journeyCodeForType('iat'), 1);
  assert.equal(journeyCodeForType('NEST'), 2);
  assert.equal(journeyCodeForType('JEE'), 0);
  assert.equal(journeyTypeForCode(2), 'NEST');
  assert.equal(journeyTypeForCode(0), '');
  assert.equal(journeyTypeForCode(null), '');
});

test('a row is read from its type or its code', () => {
  assert.deepEqual(journeyOf({ prepJourneyType: 'IAT', prepJourneyYear: 2027 }), { type: 'IAT', year: 2027, key: 'IAT:2027', label: 'IAT 2027' });
  assert.deepEqual(journeyOf({ prepJourneyCode: 2, prepJourneyYear: '2026' }), { type: 'NEST', year: 2026, key: 'NEST:2026', label: 'NEST 2026' });
});

test('a row without a complete journey has no key', () => {
  assert.equal(journeyOf({ prepJourneyCode: null, prepJourneyYear: null }).key, '');
  assert.equal(journeyOf({ prepJourneyCode: 0, prepJourneyYear: 0 }).label, '');
  assert.equal(journeyOf(undefined).key, '');
  // Class notes carry the exam but no year.
  assert.deepEqual(journeyOf({ prepJourneyType: 'IAT' }), { type: 'IAT', year: null, key: '', label: 'IAT' });
});

test('keys round-trip', () => {
  assert.equal(journeyKey('nest', '2027'), 'NEST:2027');
  assert.equal(journeyKey('', 2027), '');
  assert.equal(journeyKey('IAT', 0), '');
  assert.deepEqual(parseJourneyKey('IAT:2027'), { type: 'IAT', code: 1, year: 2027 });
  assert.equal(parseJourneyKey(''), null);
  assert.equal(parseJourneyKey(NO_JOURNEY), null);
  assert.equal(journeyLabel('IAT', 2027), 'IAT 2027');
});

test('the filter keeps all, one journey, or the rows with none', () => {
  assert.equal(matchesJourney('IAT:2027', ''), true);
  assert.equal(matchesJourney('', ''), true);
  assert.equal(matchesJourney('IAT:2027', 'IAT:2027'), true);
  assert.equal(matchesJourney('IAT:2026', 'IAT:2027'), false);
  assert.equal(matchesJourney('', 'IAT:2027'), false);
  assert.equal(matchesJourney('', NO_JOURNEY), true);
  assert.equal(matchesJourney('IAT:2027', NO_JOURNEY), false);
});

const MASTER = [
  { journey: 'IAT', year: '2027', status: 'Active' },
  { journey: 'NEST', year: '2027', status: 'Active' },
  { journey: 'IAT', year: '2026', status: 'Completed' },
];

test('choices are the configured journeys plus those in use, newest first', () => {
  const choices = journeyChoices(MASTER, ['NEST:2025', 'IAT:2027', '']);
  assert.deepEqual(choices.map((c) => c.key), ['IAT:2027', 'NEST:2027', 'IAT:2026', 'NEST:2025']);
  assert.deepEqual(choices.map((c) => c.active), [true, true, false, true]);
  assert.deepEqual(journeyChoices([], []), []);
});

test('form options come from the master list', () => {
  assert.deepEqual(journeyTypes(MASTER), ['IAT', 'NEST']);
  assert.deepEqual(journeyTypes([]), ['IAT', 'NEST']);
  assert.deepEqual(journeyYears(MASTER, ['2029', '']), [2026, 2027, 2029]);
  assert.deepEqual(journeyYears([], [], 2026), [2026, 2027, 2028]);
});

test('a batch label carries its journey', () => {
  assert.equal(batchLabelWithJourney('Alpha', { prepJourneyType: 'IAT', prepJourneyYear: 2027 }), 'Alpha · IAT 2027');
  assert.equal(batchLabelWithJourney('Alpha', {}), 'Alpha');
});
