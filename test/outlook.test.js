import test from 'node:test';
import assert from 'node:assert/strict';
import { extendHours, parseOutlook } from '../js/outlook.js';
import { wintryKind } from '../js/chart.js';

const HOUR = 3_600_000;
const T0 = Date.parse('2026-01-01T00:00:00Z');
const hours = (count, temperature) => Array.from({ length: count }, (_, i) => ({ start: T0 + i * HOUR, end: T0 + (i + 1) * HOUR, temperature, chance: 0, text: 'Sunny' }));
const outlook = parseOutlook({ hourly: {
  time: Array.from({ length: 288 }, (_, i) => new Date(T0 + i * HOUR).toISOString().slice(0, 16)),
  temperature_2m: Array(288).fill(40), precipitation_probability: Array(288).fill(30),
  weather_code: Array.from({ length: 288 }, (_, i) => [0, 61, 73, 66, 95][i % 5]),
} });

test('the graph reaches 10 days without a gap or an overlap', () => {
  const all = extendHours(hours(156, 50), outlook);
  assert.equal(all.length, 240);
  assert.ok(all.every((h, i) => h.start === T0 + i * HOUR));
  assert.deepEqual([all[155].outlook, all[156].outlook], [undefined, true]);
});
test('the temperature eases from one forecast to the other', () => {
  const line = extendHours(hours(156, 50), outlook).slice(154, 172).map(h => h.temperature);
  assert.ok(line.slice(1).every((t, i) => line[i] - t >= 0 && line[i] - t <= 1), String(line));
  assert.equal(line.at(-1), 40);
});
test('without an outlook, or one that does not meet the hours, nothing changes', () => {
  const only = hours(20, 50);
  for (const o of [null, [], outlook.slice(30)]) assert.equal(extendHours(only, o), only);
  assert.deepEqual(extendHours([], outlook), []);
});
test('weather codes become words the graph knows', () => {
  assert.deepEqual(outlook.slice(0, 5).map(h => [h.text, wintryKind(h)]),
    [['', null], ['Rain', null], ['Snow', 'Snow'], ['Freezing Rain', 'Ice'], ['Thunderstorms', null]]);
});
