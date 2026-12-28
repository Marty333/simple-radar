import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mapStyle, scaleSize } from '../js/basemap.js';

const liberty = JSON.parse(readFileSync(new URL('../vendor/openfreemap/liberty.json', import.meta.url)));
const layer = (style, id) => style.layers.find(l => l.id === id);

test('text sizes scale, zoom levels do not', () => {
  assert.equal(scaleSize(10, 2), 20);
  assert.deepEqual(scaleSize(['interpolate', ['linear'], ['zoom'], 7, 10, 11, 12], 2), ['interpolate', ['linear'], ['zoom'], 7, 20, 11, 24]);
});
test('day keeps the colors; night changes them; the original is untouched', () => {
  const before = JSON.stringify(liberty);
  const [day, night] = [mapStyle(liberty, false), mapStyle(liberty, true)];
  assert.equal(JSON.stringify(liberty), before);
  assert.deepEqual(layer(day, 'water').paint, layer(liberty, 'water').paint);
  for (const id of ['background', 'water', 'road_motorway', 'road_minor', 'label_city'])
    assert.notDeepEqual(layer(night, id).paint, layer(day, id).paint, id);
  assert.equal(layer(night, 'park_outline'), undefined);
  assert.ok(night.layers.every(l => l.source === undefined || night.sources[l.source]));
});
