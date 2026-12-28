import test from 'node:test';
import assert from 'node:assert/strict';
import { pastHours, parseReadings, sourceText, parseObservation, parseHours, parseDays, currentConditions } from '../js/nws.js';
import { windText } from '../js/summary.js';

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
  assert.equal(windText(6.2, null), 'Wind 6 mph');
  assert.equal(windText(6.2, 350), 'Wind N 6 mph');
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

const HOUR = 3_600_000;
const reading = (hoursAgo, temperature, extra = {}) => ({ time: now - hoursAgo * HOUR, temperature, rain: 0, rainTime: now - (hoursAgo + 0.5) * HOUR, text: '', ...extra });

test('past hours use the reading nearest the middle of each hour', () => {
  const past = pastHours([reading(1.9, 40), reading(1.5, 41), reading(0.5, 44)], now);
  assert.deepEqual(past.map(h => [h.temperature, h.fell]), [[41, null], [44, null]]);
  assert.equal(past[1].start, now - HOUR);
});
test('short gaps are bridged, long ones end the history', () => {
  assert.deepEqual(pastHours([reading(4.5, 40), reading(1.5, 46), reading(0.5, 47)], now).map(h => h.temperature), [40, 42, 44, 46, 47]);
  assert.deepEqual(pastHours([reading(5.5, 40), reading(1.5, 46), reading(0.5, 47)], now).map(h => h.temperature), [46, 47]);
  assert.deepEqual(pastHours([reading(1.5, 46)], now).map(h => h.temperature), [46, 46]);
  assert.deepEqual(pastHours([], now), []);
});
test('rain that fell comes from the weather text or the gauge', () => {
  const past = pastHours([reading(2.5, 40, { text: 'Light Snow' }), reading(1.5, 40), reading(0.5, 40, { rain: 0.3 })], now);
  assert.deepEqual(past.map(h => h.fell), ['Snow', null, 'Rain']);
});
test('never more than 12 past hours, and null temperatures are skipped', () => {
  assert.equal(pastHours(Array.from({ length: 20 }, (_, i) => reading(i + 0.5, 40)), now).length, 12);
  const [r] = parseReadings({ features: [observation(null, 5)] });
  assert.deepEqual([r.temperature, r.rain], [null, 0]);
});
test('an estimate for the spot overrules what the airport says about rain', () => {
  const readings = [reading(2.5, 30), reading(1.5, 40, { text: 'Rain', rain: 5 }), reading(0.5, 40)];
  const estimate = new Map([[now - 3 * HOUR, 0.02], [now - 2 * HOUR, 0], [now - HOUR, 0.01]]);
  assert.deepEqual(pastHours(readings, now, estimate).map(h => h.fell), ['Snow', null, 'Rain']);
  assert.deepEqual(pastHours(readings, now, new Map()).map(h => h.fell), [null, null, null]);
});
test('a gauge at the spot corrects the forecast wording', () => {
  const said = (shortForecast, raining) => currentConditions(
    { time: now, temperature: 46, text: '', wind: '', raining },
    parseHours({ properties: { periods: [{ ...period('x', true, 39, 0), shortForecast }] } }), now).text;
  assert.equal(said('Rain Likely', false), 'No rain right now');
  assert.equal(said('Cloudy', true), 'Rain');
  assert.equal(said('Light Rain', true), 'Light Rain');
  assert.equal(said('Light Snow', false), 'Light Snow'); // a frozen gauge can't tell
  assert.equal(said('Rain Likely', null), 'Rain Likely');
});
test('says where the reading comes from', () => {
  assert.equal(sourceText({ miles: 0.4 }), 'Measured 1 mile away');
  assert.equal(sourceText({ station: 'Springfield', miles: 25.9 }), 'Measured at Springfield, 26 miles away');
});
