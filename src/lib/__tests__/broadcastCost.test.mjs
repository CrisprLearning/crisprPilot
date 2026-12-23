import test from 'node:test';
import assert from 'node:assert/strict';
import { broadcastCostPaise, formatBroadcastCost } from '../broadcastCost.js';

test('adds up the chosen channels for every student', () => {
  assert.equal(broadcastCostPaise(1000, ['Email'], false), 1500);
  assert.equal(broadcastCostPaise(1000, ['Email', 'SMS', 'WhatsApp', 'App Push'], false), 109500);
  assert.equal(formatBroadcastCost(1000, ['Email', 'SMS'], false), '₹195.00');
});

test('push is free, and no channel or no student costs nothing', () => {
  assert.equal(broadcastCostPaise(500, ['App Push'], false), 0);
  assert.equal(broadcastCostPaise(500, [], false), 0);
  assert.equal(broadcastCostPaise(0, ['SMS'], false), 0);
});

test('notifying parents adds a WhatsApp message for the parent of each student', () => {
  assert.equal(broadcastCostPaise(10, ['Email'], true), 915);
  assert.equal(broadcastCostPaise(10, ['WhatsApp'], true), 1800);
});
