import test from 'node:test';
import assert from 'node:assert/strict';
import { tickStep, peaks, daySpans, rainLabel, smoothPath } from '../js/chart.js';

const HOUR = 3_600_000;
const hoursFrom = (iso, count) => Array.from({ length: count }, (_, i) => ({ start: Date.parse(iso) + i * HOUR }));

test('time labels spread out as text grows', () => {
  assert.equal(tickStep(30, 65), 3);
  assert.equal(tickStep(16, 65), 6);
  assert.equal(tickStep(16, 130), 12);
  assert.equal(tickStep(5, 130), 24);
});
test('peaks are local, and a plateau is labeled once', () => {
  assert.deepEqual(peaks([1, 5, 5, 2, 1, 1, 7, 3], 2), [1, 6]);
  assert.deepEqual(peaks([1, 5, 5, 2, 1, 1, 7, 3], 8), [6]);
  assert.deepEqual(peaks([4, 4, 4], 2), [0]);
});
test('days split at midnight in the location, not in UTC', () => {
  const start = '2026-12-28T21:00:00-05:00';
  assert.deepEqual(daySpans(hoursFrom(start, 30), 'America/New_York', Date.parse(start)),
    [{ name: 'Today', count: 3 }, { name: 'Tomorrow', count: 24 }, { name: 'Wednesday', count: 3 }]);
});
test('past hours before midnight are Yesterday', () => {
  const start = '2026-12-28T22:00:00-05:00';
  assert.deepEqual(daySpans(hoursFrom(start, 30), 'America/New_York', Date.parse('2026-12-29T03:00:00-05:00')),
    [{ name: 'Yesterday', count: 2 }, { name: 'Today', count: 24 }, { name: 'Tomorrow', count: 4 }]);
});
test('days stay lined up when the clocks change', () => {
  const start = '2026-11-01T00:00:00-04:00'; // 25-hour day
  assert.deepEqual(daySpans(hoursFrom(start, 30), 'America/New_York', Date.parse(start)).map(d => d.count), [25, 5]);
});
test('label mentions snow only when it is forecast', () => {
  assert.equal(rainLabel([{ text: 'Rain' }, { text: 'Sunny' }]), 'Chance of rain');
  assert.equal(rainLabel([{ text: 'Thunderstorms' }, { text: 'Light Snow' }]), 'Chance of rain or snow');
});
test('smooth line passes through every point and is flat at turning points', () => {
  assert.equal(smoothPath([[0, 0], [3, 6], [6, 0]]), 'M0,0C1,0 2,6 3,6C4,6 5,0 6,0');
});
