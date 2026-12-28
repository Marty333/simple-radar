import test from 'node:test';
import assert from 'node:assert/strict';
import { tickStep, peaks, daySpans, smoothPath, temperatureRange, wintrySpans, chartExtras } from '../js/chart.js';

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
test('snow and ice are told apart from rain, hour by hour', () => {
  const hours = ['Rain', 'Light Snow', 'Rain And Snow', 'Sunny'].map(text => ({ text, temperature: 40 }));
  assert.deepEqual(wintrySpans(hours), [{ from: 0, to: 1, wintry: false }, { from: 1, to: 3, wintry: true }, { from: 3, to: 4, wintry: false }]);
  assert.equal(chartExtras([], hours).wintry, 'Snow chance');
  assert.equal(chartExtras([], [...hours, { text: 'Freezing Rain', temperature: 31 }]).wintry, 'Snow or ice chance');
  assert.equal(chartExtras([], [{ text: 'Rain', temperature: 40 }]).wintry, '');
});
test('the freezing line appears only when temperatures come near it', () => {
  assert.deepEqual(temperatureRange([38, 60]), [32, 60]);
  assert.deepEqual(temperatureRange([41, 60]), [41, 60]);
  assert.deepEqual(temperatureRange([10, 26]), [10, 32]);
  assert.deepEqual(temperatureRange([50, 52]), [46, 56]);
  assert.equal(chartExtras([{ temperature: 30 }], [{ text: '', temperature: 50 }]).freezing, true);
  assert.equal(chartExtras([], [{ text: '', temperature: 70 }]).freezing, false);
});
test('smooth line passes through every point and is flat at turning points', () => {
  assert.equal(smoothPath([[0, 0], [3, 6], [6, 0]]), 'M0,0C1,0 2,6 3,6C4,6 5,0 6,0');
});

test('days a week or more away get a date', () => {
  const start = '2026-12-28T00:00:00-05:00'; // a Monday
  const names = daySpans(hoursFrom(start, 10 * 24), 'America/New_York', Date.parse(start)).map(d => d.name);
  assert.deepEqual([names.length, names[6], names[7], names[9]], [10, 'Sunday', 'Monday, Jan 4', 'Wednesday, Jan 6']);
});
