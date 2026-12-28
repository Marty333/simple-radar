import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { feetText, levelAt, nearestStation, parseTides, tideText, turnsFrom } from '../js/tides.js';

const stations = JSON.parse(readFileSync(new URL('../vendor/noaa/tide-stations.json', import.meta.url), 'utf8'));
const turns = parseTides({ predictions: [
  { t: '2026-01-05 05:11', v: '2.205', type: 'H' }, { t: '2026-01-05 11:21', v: '-0.259', type: 'L' },
  { t: '2026-01-05 17:32', v: '2.359', type: 'H' }, { t: '2026-01-06 00:06', v: '-0.239', type: 'L' },
  { t: '2026-01-10 00:06', v: '1', type: 'H' }] });

test('finds the nearest station by the sea, and none inland', () => {
  const battery = nearestStation(stations, { lat: 40.7, lon: -74.015 });
  assert.match(battery.name, /battery/i);
  assert.ok(battery.miles < 1);
  assert.equal(nearestStation(stations, { lat: 39.74, lon: -104.99 }), null);
});
test('starts at the last turn, reads as UTC, and stops after 3 days', () => {
  const now = Date.parse('2026-01-05T15:00:00Z');
  const shown = turnsFrom(turns, now);
  assert.deepEqual(shown.map(t => t.feet), [-0.259, 2.359, -0.239]);
  assert.equal(tideText(shown, 'America/New_York'), 'Tide coming in. High at 12:32 PM.');
  assert.equal(tideText(turnsFrom(turns, now + 4 * 3_600_000), 'America/New_York'), 'Tide going out. Low at 7:06 PM.');
});
test('nothing is shown once the predictions run out', () => {
  assert.deepEqual(turnsFrom(turns, Date.parse('2026-02-01T00:00:00Z')), []);
  assert.deepEqual(turnsFrom(turns, Date.parse('2026-01-01T00:00:00Z')), []);
});
test('the water is halfway between turns at half time', () => {
  const [a, b] = [{ time: 0, feet: 0 }, { time: 100, feet: 2 }];
  assert.deepEqual([0, 50, 100].map(t => Math.round(levelAt(a, b, t) * 1000) / 1000), [0, 1, 2]);
});
test('heights read naturally', () => {
  assert.deepEqual([1.14, -0.04, -0.26, 0].map(feetText), ['1.1', '0.0', '−0.3', '0.0']);
});
