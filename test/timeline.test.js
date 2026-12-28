import test from 'node:test';
import assert from 'node:assert/strict';
import { nearestReady } from '../js/timeline.js';

test('dragging lands on the nearest picture that has loaded, the later of two', () => {
  const near = (ready, wanted) => nearestReady([10, 20, 30, 40, 50], t => ready.includes(t), wanted);
  assert.equal(near([10, 20, 30, 40, 50], 2), 2);
  assert.equal(near([10, 50], 1), 0);
  assert.equal(near([10, 50], 2), 4);
  assert.equal(near([], 2), -1);
});
