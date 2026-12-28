import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { versionIn } from '../js/update.js';

const root = new URL('../', import.meta.url);
test('finds the version in the real page', () => {
  assert.match(versionIn(readFileSync(new URL('index.html', root), 'utf8')), /^\w{10}$/);
  assert.equal(versionIn('<html>Not found</html>'), null);
});
test('the manifest is valid and its icons exist', () => {
  const manifest = JSON.parse(readFileSync(new URL('manifest.webmanifest', root), 'utf8'));
  assert.equal(manifest.display, 'standalone');
  for (const { src } of manifest.icons) assert.ok(existsSync(new URL(src, root)), src);
});
