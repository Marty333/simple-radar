import test from 'node:test';
import assert from 'node:assert/strict';
import { milesBetween, parseStation, parseStationHistory, parseRainEstimate } from '../js/local.js';

const MINUTE = 60_000;
const now = Date.parse('2026-01-05T15:00:00Z');
const station = lastData => ({ data: [{ macAddress: 'AA', info: { coords: { coords: { lat: 40, lon: -100 } } },
  lastData: { dateutc: now - 5 * MINUTE, tempf: 46.4, windspeedmph: 21.7, winddir: 18, lastRain: now - 5 * 60 * MINUTE, ...lastData } }] });

test('distance', () => {
  assert.equal(Math.round(milesBetween({ lat: 40, lon: -100 }, { lat: 41, lon: -100 })), 69);
});
test('a shared station gives temperature, wind and whether it is raining', () => {
  const { observation } = parseStation(station(), now);
  assert.deepEqual([observation.temperature, observation.wind, observation.raining], [46, 'Wind N 22 mph', false]);
  assert.equal(parseStation(station({ lastRain: now - 10 * MINUTE }), now).observation.raining, true);
  assert.equal(parseStation(station({ lastRain: undefined }), now).observation.raining, null);
});
test('a silent or broken station is not used', () => {
  assert.equal(parseStation(station({ dateutc: now - 61 * MINUTE }), now).observation, null);
  assert.equal(parseStation(station({ tempf: null }), now).observation, null);
  assert.equal(parseStation(station({ tempf: 0 }), now).observation.temperature, 0);
});
test('rain is the rise of the gauge, placed between two readings', () => {
  const row = (minutesAgo, totalrainin) => ({ dateutc: now - minutesAgo * MINUTE, tempf: 40, totalrainin });
  const readings = parseStationHistory([row(0, 1.5), row(30, 1.5), row(60, 1.2), row(90, 1.2)]); // newest first
  assert.deepEqual(readings.map(r => r.rain > 0), [false, false, true, false]);
  assert.equal(readings[2].rainTime, now - 45 * MINUTE);
  assert.ok(parseStationHistory([row(0, 0), row(30, 9)]).every(r => r.rain === 0)); // gauge reset
});
test('the rain estimate is stamped at the end of each hour, and forecasts are left out', () => {
  const rows = parseRainEstimate({ generated_at: '2026-01-05T15:14:00Z', data: [
    { valid_utc: '2026-01-05T14:00Z', hourly_precip_in: 0.2 }, { valid_utc: '2026-01-05T15:00Z', hourly_precip_in: null },
    { valid_utc: '2026-01-05T16:00Z', hourly_precip_in: 0.3 }] });
  assert.deepEqual(rows, [[Date.parse('2026-01-05T13:00Z'), 0.2]]);
});
