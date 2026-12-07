// Run with: npm run test:web   (node --test, no extra dependencies)
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  attentionLabel, enrollmentReasonLabel, failedEnrollmentItems, hasOpenAttention,
} from '../orderAttention.js';

test('an order needs attention only while it is flagged and not resolved', () => {
  assert.equal(hasOpenAttention(null), false);
  assert.equal(hasOpenAttention({ attention: null }), false);
  assert.equal(hasOpenAttention({ attention: { reason: 'not_enrolled', open: true } }), true);
  assert.equal(hasOpenAttention({ attention: { reason: 'not_enrolled', open: false, resolvedAt: 1 } }), false);
  // Without `open`, the resolved time decides.
  assert.equal(hasOpenAttention({ attention: { reason: 'voucher_conflict', resolvedAt: null } }), true);
  assert.equal(hasOpenAttention({ attention: { reason: 'voucher_conflict', resolvedAt: 1700000000 } }), false);
});

test('reasons are named in words, the API’s own labels first', () => {
  assert.equal(attentionLabel('not_enrolled'), 'Paid, not enrolled');
  assert.equal(attentionLabel('voucher_conflict', { voucher_conflict: 'Voucher clash' }), 'Voucher clash');
  assert.equal(attentionLabel('something_new'), 'something new');
  assert.equal(attentionLabel(null), '');
  assert.equal(enrollmentReasonLabel('no_validity'), 'No validity set on the catalogue item');
  assert.equal(enrollmentReasonLabel('unavailable'), 'Item inactive or missing');
  assert.equal(enrollmentReasonLabel(null), '');
});

test('the items to retry are those not enrolled', () => {
  const order = { enrollment: { status: 'partial', items: [
    { itemId: 'A', enrolled: true, reason: null },
    { itemId: 'B', enrolled: false, reason: 'no_validity' },
  ] } };
  assert.deepEqual(failedEnrollmentItems(order).map((item) => item.itemId), ['B']);
  assert.deepEqual(failedEnrollmentItems({ enrollment: null }), []);
});
