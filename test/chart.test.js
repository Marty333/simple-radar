import test from 'node:test';
import assert from 'node:assert/strict';
import { tickStep } from '../js/chart.js';

test('time labels spread out as text grows', () => {
  assert.equal(tickStep(30, 65), 3);
  assert.equal(tickStep(16, 65), 6);
  assert.equal(tickStep(16, 130), 12);
  assert.equal(tickStep(5, 130), 24);
});
