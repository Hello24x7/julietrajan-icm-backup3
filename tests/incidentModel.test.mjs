import assert from 'node:assert/strict';
import test from 'node:test';

import { isActive, isOverdue, overdueThresholdHours } from '../client/src/models/incident.js';

const now = Date.parse('2026-12-08T12:00:00Z');

test('active incidents are overdue after 24 hours without an update', () => {
  const threshold = now - overdueThresholdHours * 60 * 60 * 1000;

  assert.equal(isOverdue({ status: 'New', updatedAt: new Date(threshold - 1).toISOString() }, now), true);
  assert.equal(isOverdue({ status: 'InProgress', updatedAt: new Date(threshold).toISOString() }, now), false);
  assert.equal(isOverdue({ status: 'OnHold', updatedAt: new Date(now).toISOString() }, now), false);
});

test('resolved and closed incidents are never overdue', () => {
  const oldUpdatedAt = new Date(now - 7 * 24 * 60 * 60 * 1000).toISOString();

  assert.equal(isActive({ status: 'Resolved' }), false);
  assert.equal(isActive({ status: 'Closed' }), false);
  assert.equal(isOverdue({ status: 'Resolved', updatedAt: oldUpdatedAt }, now), false);
  assert.equal(isOverdue({ status: 'Closed', updatedAt: oldUpdatedAt }, now), false);
});

test('invalid timestamps are not overdue', () => {
  assert.equal(isOverdue({ status: 'New', updatedAt: 'invalid' }, now), false);
});
