import test from 'node:test';
import assert from 'node:assert/strict';
import { isFaint } from '../js/echoes.js';
import { frameTimes, stamp, ageLabel, nextTime, whenLabel, newestTime } from '../js/radar.js';

const latest = Date.parse('2026-01-01T00:20:00Z');

test('frames cover 55 minutes, oldest first, across midnight', () => {
  const names = frameTimes(latest).map(stamp);
  assert.equal(names.length, 12);
  assert.equal(names[0], '202512312325');
  assert.equal(names[11], '202601010020');
});

test('age label', () => {
  assert.equal(ageLabel(latest, latest + 25 * 60_000), '25 min ago');
  assert.equal(ageLabel(latest, latest - 60_000), '0 min ago');
  assert.equal(ageLabel(latest, latest + 185 * 60_000), '3 hours ago');
});

test('times ahead read as such', () => {
  assert.equal(whenLabel(latest, latest + 60_000), '1 min ago');
  assert.deepEqual([20, 59, 60, 100, 330].map(m => whenLabel(latest + m * 60_000, latest)), ['in 20 min', 'in 59 min', 'in 1 hour', 'in 2 hours', 'in 6 hours']);
});

test('next frame skips gaps and wraps to the oldest', () => {
  assert.equal(nextTime([1, 2, 5], 2), 5);
  assert.equal(nextTime([1, 2, 5], 5), 1);
  assert.equal(nextTime([1, 2, 5], 3), 5);
});

test('hides faint echoes but keeps rain, hail and extreme colors', () => {
  for (const c of [[144, 152, 180], [99, 118, 168], [199, 202, 166]]) assert.equal(isFaint(...c), true, `${c}`);
  for (const c of [[96, 180, 212], [67, 214, 126], [50, 115, 8], [8, 98, 10], [255, 226, 0], [170, 0, 0], [255, 234, 255]]) {
    assert.equal(isFaint(...c), false, `${c}`);
  }
});

test('the newest radar time survives an outdated or missing list', () => {
  const services = { services: [{ id: 'ridge_uscomp_n0r', utc_valid: '2027-01-01T23:00:00Z' }, { id: 'ridge_uscomp_n0q', utc_valid: '2027-01-01T22:50:00Z' }] };
  const single = { meta: { valid: '2027-01-01T21:55:00Z' } };
  const time = Date.parse('2027-01-01T22:50:00Z');
  assert.equal(newestTime(services, single), time);
  assert.equal(newestTime(services, undefined), time);
  assert.equal(newestTime(undefined, single), Date.parse('2027-01-01T21:55:00Z'));
  assert.throws(() => newestTime(undefined, undefined));
});
