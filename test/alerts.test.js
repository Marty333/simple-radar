import test from 'node:test';
import assert from 'node:assert/strict';
import { createAlerts, current, isWarning, paragraphs, parseAlerts, whenText } from '../js/alerts.js';

const now = Date.parse('2026-01-05T15:00:00-05:00'); // a Monday
const zone = 'America/New_York';
const at = text => Date.parse(`2026-01-${text}-05:00`);
const raw = (extra = {}) => ({ properties: { id: extra.event ?? 'x', event: 'Wind Advisory', status: 'Actual', messageType: 'Alert', severity: 'Moderate', urgency: 'Expected',
  effective: '2026-01-05T10:00:00-05:00', onset: '2026-01-05T12:00:00-05:00', expires: '2026-01-05T16:00:00-05:00', ends: '2026-01-05T19:00:00-05:00', ...extra } });
const parse = (...list) => parseAlerts({ features: list });

test('most severe first, then most urgent', () => {
  const list = current(parse(raw(), raw({ event: 'Flood Watch', severity: 'Severe', urgency: 'Future' }),
    raw({ event: 'Tornado Warning', severity: 'Extreme' }), raw({ event: 'Winter Storm Warning', severity: 'Severe' }),
    raw({ event: 'Air Quality Alert', severity: 'Unknown' })), now);
  assert.deepEqual(list.map(a => a.event), ['Tornado Warning', 'Winter Storm Warning', 'Flood Watch', 'Wind Advisory', 'Air Quality Alert']);
});
test('an alert lasts until the event ends, not until its message expires', () => {
  assert.equal(current(parse(raw()), at('05T18:59:00')).length, 1);
  assert.equal(current(parse(raw()), at('05T19:00:00')).length, 0);
  assert.equal(current(parse(raw({ ends: null })), at('05T15:59:00')).length, 1);
  assert.equal(current(parse(raw({ ends: null })), at('05T16:00:00')).length, 0);
});
test('tests and cancellations are left out', () => {
  assert.equal(parse(raw({ status: 'Test' }), raw({ messageType: 'Cancel' }), raw({ response: 'AllClear' })).length, 0);
});
test('an answer that is not a list of alerts is an error, not "no alerts"', () => {
  assert.throws(() => parseAlerts({ title: 'Service unavailable' }));
});
test('a failed check says so; a recent good one still counts', async t => {
  const alerts = createAlerts({ lat: 40, lon: -100 }, () => {});
  t.mock.timers.enable({ apis: ['Date'], now });
  let answer = () => new Response(JSON.stringify({ features: [raw()] }));
  t.mock.method(globalThis, 'fetch', async () => answer());
  assert.equal(alerts.state(now).unavailable, false); // not tried yet
  assert.equal(await alerts.refresh(), true);
  assert.deepEqual([alerts.state(now).list.length, alerts.state(now).unavailable], [1, false]);
  t.mock.timers.reset();
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now });
  answer = () => { throw new Error('down'); };
  const done = alerts.refresh();
  for (let i = 0; i < 20; i++) { await new Promise(setImmediate); t.mock.timers.tick(1000); }
  assert.equal(await done, false);
  assert.deepEqual([alerts.state(now + 60_000).unavailable, alerts.state(now + 11 * 60_000).unavailable], [false, true]);
  assert.equal(alerts.state(now + 11 * 60_000).list.length, 1); // known alerts stay
});
test('times are said the way people say them', () => {
  const when = (start, end) => whenText({ start, end }, zone, now);
  assert.equal(when(at('05T12:00:00'), at('05T19:00:00')), 'Until 7 PM');
  assert.equal(when(at('05T12:00:00'), at('06T03:30:00')), 'Until 3:30 AM tomorrow');
  assert.equal(when(at('07T16:00:00'), at('08T03:00:00')), 'Starts 4 PM Wednesday');
  assert.equal(when(at('05T12:00:00'), null), '');
});
test('bulletin text becomes readable paragraphs', () => {
  assert.deepEqual(paragraphs('...HEAVY SNOW TONIGHT...\n\n* WHAT...Heavy snow. Up to\n10 inches.\n\n* WHERE...All of the area.\n* WHEN...Until 7 PM.'), [
    { label: '', text: 'HEAVY SNOW TONIGHT' }, { label: 'What', text: 'Heavy snow. Up to 10 inches.' },
    { label: 'Where', text: 'All of the area.' }, { label: 'When', text: 'Until 7 PM.' }]);
  assert.deepEqual(paragraphs(''), []);
});
test('only severe warnings are red', () => {
  assert.equal(isWarning({ event: 'Tornado Warning', severity: 'Extreme' }), true);
  assert.equal(isWarning({ event: 'Flood Watch', severity: 'Severe' }), false);
});
