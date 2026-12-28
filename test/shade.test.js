import test from 'node:test';
import assert from 'node:assert/strict';
import { shadeAt } from '../js/shade.js';

const sizes = { bar: { top: 56, bottom: 200 }, height: 900, header: 150, footer: 90 };
test('the shade starts exactly over the bar and ends as the whole page', () => {
  assert.deepEqual(shadeAt(0, sizes), { top: 56, edge: 200, footer: 206, opacity: 0 });
  assert.deepEqual(shadeAt(1, sizes), { top: 0, edge: 900, footer: 810, opacity: 1 });
});
test('the footer rides on the edge without covering the heading', () => {
  for (let pull = 0; pull <= 1; pull += 0.05) {
    const at = shadeAt(pull, sizes);
    assert.ok(at.footer >= at.top + sizes.header);
    if (at.edge > 400) assert.ok(Math.abs(at.footer + sizes.footer - at.edge) < 0.001);
  }
});
