import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSetup, isSetupLink } from '../js/config.js';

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
