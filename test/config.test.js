import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSetup, isSetupLink, parseFavorites, makePlace } from '../js/config.js';

test('reads a valid setup link', () => {
  assert.deepEqual(parseSetup('#lat=39.745678&lon=-97.0892&name=Home%20Town'),
    { lat: 39.7457, lon: -97.0892, name: 'Home Town' });
});

test('rejects missing, malformed and out-of-area values', () => {
  for (const hash of ['', '#lat=39&name=X', '#lat=&lon=-97&name=X', '#lat=abc&lon=-97&name=X',
    '#lat=39&lon=97&name=X', '#lat=61&lon=-150&name=X', '#lat=39&lon=-97', '#lat=39&lon=-97&name=%20']) {
    assert.equal(parseSetup(hash), null, hash);
  }
});

test('recognizes setup links, even broken ones', () => {
  assert.equal(isSetupLink('#lat=abc'), true);
  assert.equal(isSetupLink(''), false);
});

test('favorites survive a round trip, and bad data is dropped', () => {
  const town = makePlace(39.7456, -97.0892, ' Town ');
  assert.deepEqual(parseFavorites(JSON.stringify([town, { lat: 99, lon: 0, name: 'x' }])), [town]);
  for (const bad of [null, '', '{}', 'null', '[null]', 'nonsense']) assert.deepEqual(parseFavorites(bad), []);
  assert.equal(parseFavorites(JSON.stringify(Array(20).fill(town))).length, 9);
});
