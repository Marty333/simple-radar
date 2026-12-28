import test from 'node:test';
import assert from 'node:assert/strict';
import { summaryLine, precipitationKind, clock, withoutChance } from '../js/summary.js';

const HOUR = 3_600_000;
const TZ = 'America/New_York';
const noon = Date.parse('2026-07-01T12:00:00-04:00');
const hours = (chances, text = 'Rain') => chances.map((chance, i) => ({
  start: noon + i * HOUR, end: noon + (i + 1) * HOUR, chance, text: Array.isArray(text) ? text[i] : text,
}));
const line = (chances, text, now = noon + 10 * 60_000) => summaryLine(hours(chances, text), TZ, now);
const dry = Array(12).fill(0);

test('dry now, wet later', () => assert.equal(line([0, 10, 40, 50, 80, 0, 0, 0, 0, 0, 0, 0]), 'Rain likely around 3 PM'));
test('wet now, dry later', () => assert.equal(line([90, 80, 70, 60, 50, 49, 0, 0, 0, 0, 0, 0]), 'Rain likely until around 5 PM'));
test('wet throughout', () => assert.equal(line(Array(12).fill(70)), 'Rain likely for the next 12 hours'));
test('chance shown as a percentage at its peak hour', () => {
  assert.equal(line([0, 25, 30, 40, 40, 0, 0, 0, 0, 0, 0, 0]), '40% chance of rain around 3 PM');
  assert.equal(line([30, ...dry.slice(1)]), '30% chance of rain this hour');
});
test('24% is dry, 25% and 49% are chances, 50% is likely', () => {
  assert.equal(line([0, 24, ...dry.slice(2)]), 'No rain or snow expected in the next 12 hours');
  assert.equal(line([0, 25, ...dry.slice(2)]), '25% chance of rain around 1 PM');
  assert.equal(line([0, 49, ...dry.slice(2)]), '49% chance of rain around 1 PM');
  assert.equal(line([0, 50, ...dry.slice(2)]), 'Rain likely around 1 PM');
});
test('unavailable', () => {
  assert.equal(summaryLine(null, TZ, noon), 'Forecast unavailable right now');
  assert.equal(line(Array(12).fill(null)), 'Forecast unavailable right now');
  assert.equal(line([90], 'Rain', noon + 5 * HOUR), 'Forecast unavailable right now');
});
test('hours that have ended are skipped, and only 12 are used', () => {
  assert.equal(line([90, 0, ...dry], 'Rain', noon + HOUR), 'No rain or snow expected in the next 12 hours');
  assert.equal(line([...dry, 90]), 'No rain or snow expected in the next 12 hours');
});
test('most hazardous kind within the described spell', () => {
  assert.equal(line([0, 60, 60, ...dry.slice(3)], ['', 'Rain', 'Freezing Rain', ...Array(9).fill('Snow')]), 'Ice likely around 1 PM');
  assert.equal(precipitationKind(['Snow', 'Chance Showers And Thunderstorms']), 'Storms');
  assert.equal(precipitationKind(['Rain And Snow']), 'Snow');
  assert.equal(precipitationKind(['Areas Of Freezing Fog']), null);
  assert.equal(precipitationKind(['Partly Sunny']), null);
});
test('times use the location, not the device', () => assert.equal(clock(noon, 'America/Los_Angeles'), '9 AM'));
test('likelihood words are dropped beside a percentage', () => {
  assert.equal(withoutChance('Chance Rain Showers then Mostly Sunny'), 'Rain Showers then Mostly Sunny');
  assert.equal(withoutChance('Rain Likely then Slight Chance Rain'), 'Rain');
  assert.equal(withoutChance('Mostly Cloudy then Slight Chance Light Snow'), 'Mostly Cloudy then Light Snow');
  assert.equal(withoutChance('Sunny'), 'Sunny');
});
