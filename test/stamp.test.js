import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stamped } from '../tools/stamp.mjs';

test('index.html carries the current version (if not, run: node tools/stamp.mjs)', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.ok(html === stamped());
  assert.match(html, /"js\/main\.js\?v=\w{10}"/);
  assert.match(html, /"\.\/js\/radar\.js":"\.\/js\/radar\.js\?v=\w{10}"/);
});
