import test from 'node:test';
import assert from 'node:assert/strict';
import { iem, switchFrom } from '../js/iem.js';

test('a failed address gives way to the other, once per failure', () => {
  const first = iem();
  switchFrom(first);
  const second = iem();
  assert.notEqual(second, first);
  switchFrom(first); // a late failure of the old one changes nothing
  assert.equal(iem(), second);
  switchFrom(second);
  assert.equal(iem(), first);
});
