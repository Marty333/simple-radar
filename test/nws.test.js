import test from 'node:test';
import assert from 'node:assert/strict';
import { windText, parseObservation, parseHours, parseDays, currentConditions } from '../js/nws.js';

const now = Date.parse('2026-01-05T15:00:00Z');
const observation = (temperature, minutesOld, extra = {}) => ({ properties: {
  timestamp: new Date(now - minutesOld * 60_000).toISOString(), temperature: { value: temperature },
  textDescription: 'Cloudy', windSpeed: { value: 12.96 }, windDirection: { value: 320 }, ...extra } });

test('converts observations to F and mph', () => {
  const o = parseObservation(observation(5, 20), now);
  assert.equal(o.temperature, 41);
  assert.equal(o.wind, 'Wind NW 8 mph');
});
test('0 C is a real reading; null or old readings are rejected', () => {
  assert.equal(parseObservation(observation(0, 20), now).temperature, 32);
  assert.equal(parseObservation(observation(null, 20), now), null);
  assert.equal(parseObservation(observation(5, 121), now), null);
});
test('wind edge cases', () => {
  assert.equal(windText(null, null), '');
  assert.equal(windText(0, 0), 'Calm wind');
  assert.equal(windText(10, null), 'Wind 6 mph');
  assert.equal(windText(10, 350), 'Wind N 6 mph');
});

const period = (name, isDaytime, temperature, chance, start) => ({ name, isDaytime, temperature,
  probabilityOfPrecipitation: { value: chance }, shortForecast: `${name} text`, windSpeed: '5 mph', windDirection: 'N',
  startTime: start ?? '2026-01-05T09:00:00-05:00', endTime: '2026-01-05T11:00:00-05:00' });

test('joins day and night, and keeps a leading night on its own', () => {
  const days = parseDays({ properties: { periods: [
    period('Tonight', false, 30, null), period('Tuesday', true, 45, 20), period('Tuesday Night', false, 33, 60), period('Wednesday', true, 50, 0)] } });
  assert.deepEqual(days.map(d => [d.name, d.high, d.low, d.chance, d.night?.chance]),
    [['Tonight', null, 30, null, undefined], ['Tuesday', 45, 33, 20, 60], ['Wednesday', 50, null, 0, undefined]]);
});
test('falls back to the hourly forecast, labeled', () => {
  const hours = parseHours({ properties: { periods: [period('x', true, 39, 0)] } });
  assert.equal(currentConditions(null, hours, now).isForecast, true);
  const seen = parseObservation(observation(5, 20, { textDescription: '' }), now);
  assert.equal(currentConditions(seen, hours, now).text, 'x text');
  assert.equal(currentConditions(seen, hours, now).isForecast, false);
  assert.equal(currentConditions(null, null, now), null);
});
