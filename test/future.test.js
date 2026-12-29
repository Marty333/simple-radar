import test from 'node:test';
import assert from 'node:assert/strict';
import { frozenIn, levelOf, paintMeasured, paintPredicted, projection, readLevels, TILE, tilePlace } from '../js/echoes.js';
import { futureTimes, runsFor } from '../js/future.js';
import { findField, ICE, mergeTypes, NONE, RAIN, smoothTypes, SNOW, spreadTypes } from '../js/grib.js';

const at = text => Date.parse(`2026-12-29T${text}:00Z`);
const grid = { columns: 1799, rows: 1059, lat: 21.138123, lon: -122.719528, middle: -97.5, cell: 3000, parallel: 38.5 }; // HRRR's

test('six whole hours ahead, none of them almost here', () => {
  assert.deepEqual(futureTimes(at('02:33')).map(t => new Date(t).getUTCHours()), [3, 4, 5, 6, 7, 8]);
  assert.equal(futureTimes(at('02:50'))[0], at('04:00'));
});
test('asks the newest finished run first, then older ones', () => {
  assert.deepEqual(runsFor(at('05:00'), at('02:33')).map(r => [new Date(r.run).getUTCHours(), r.hour]), [[1, 4], [0, 5], [23, 6]]);
});
test('finds the present-moment field, not the hourly maximum', () => {
  const index = '1:0:d=1:REFC:entire atmosphere:2 hour fcst:\n5:900:d=1:REFD:1000 m above ground:1-2 hour max fcst:\n6:1000:d=1:REFD:1000 m above ground:2 hour fcst:\n7:2500:d=1:REFD:4000 m above ground:2 hour fcst:\n';
  assert.deepEqual(findField(index, 'REFD:1000 m above ground', 2), { from: 1000, to: 2499 });
  assert.throws(() => findField(index, 'CSNOW:surface', 2));
});
test('the grid lands on its published corners', () => {
  const { at: cell } = projection(grid);
  const near = ([x, y], [a, b]) => assert.ok(Math.abs(x - a) < 0.02 && Math.abs(y - b) < 0.02, `${x},${y}`);
  near(cell(21.138123, -122.719528), [0, 0]);
  near(cell(47.842195, -60.917193), [1798, 1058]);
});
test('a tile knows its place', () => {
  const [lat, lon] = tilePlace({ x: 1, y: 1, z: 2 }, 0, 0); // a world of 2 by 2 tiles
  assert.ok(Math.abs(lat) < 1e-9 && Math.abs(lon) < 1e-9);
});
test('ice wins over snow, and snow over rain', () => {
  assert.deepEqual([...mergeTypes({ rain: [1, 1, 1, 0], snow: [0, 1, 1, 0], sleet: [0, 0, 1, 0], freezing: [0, 0, 0, 0] })], [RAIN, SNOW, ICE, NONE]);
});
test('smoothing takes the commonest type nearby, counted the slow way too', () => {
  const [columns, rows, reach] = [23, 17, 3];
  let seed = 7;
  const types = Uint8Array.from({ length: columns * rows }, () => (seed = (seed * 1103515245 + 12345) % 2147483648) >> 16 & 3);
  const slow = types.map((type, i) => {
    if (!type) return NONE;
    const n = [0, 0, 0, 0];
    types.forEach((other, j) => {
      if (Math.abs(j % columns - i % columns) <= reach && Math.abs(Math.floor(j / columns) - Math.floor(i / columns)) <= reach) n[other]++;
    });
    return n[SNOW] >= n[RAIN] && n[SNOW] >= n[ICE] ? SNOW : n[ICE] > n[RAIN] ? ICE : RAIN;
  });
  assert.deepEqual(smoothTypes(types, columns, rows, reach), slow);
});
test('dry cells take the nearest type, but not from far away', () => {
  const types = new Uint8Array(40 * 4);
  types[0] = SNOW;
  types[39] = RAIN;
  const out = spreadTypes(types, 40, 4, 1, 5);
  assert.deepEqual([out[0], out[5], out[6], out[20], out[34], out[39]], [SNOW, SNOW, NONE, NONE, RAIN, RAIN]);
});

const coords = { x: 9, y: 12, z: 6 }; // in the eastern US
const forecast = type => ({ grid, types: new Uint8Array(grid.columns * grid.rows).fill(type), echoes: new Uint8Array(grid.columns * grid.rows).fill(90) }); // 30 dBZ
test('measured rain keeps the service\'s colors, and snow and ice get their own', () => {
  const levels = new Uint8Array(TILE * TILE).fill(levelOf(30));
  const color = what => { const p = new Uint8ClampedArray(TILE * TILE * 4); paintMeasured(p, levels, coords, what); return [...p.slice(0, 4)].join(); };
  assert.equal(color(null), '11,132,14,255');
  assert.equal(color(forecast(RAIN)), '11,132,14,255');
  assert.equal(color(forecast(SNOW)), '124,76,224,255');
  assert.equal(color(forecast(ICE)), '234,63,141,255');
});
test('predicted rain has the same colors as measured rain', () => {
  const p = new Uint8ClampedArray(TILE * TILE * 4);
  paintPredicted(p, coords, forecast(RAIN));
  assert.equal([...p.slice(0, 4)].join(), '11,132,14,255');
});
test('reads strengths from colors, and gives up on unknown ones', () => {
  assert.deepEqual([...readLevels(new Uint8ClampedArray([11, 132, 14, 255, 0, 0, 0, 0]))], [levelOf(30), 0]);
  assert.equal(readLevels(new Uint8ClampedArray([1, 200, 150, 255])), null);
});
test('slightly altered colors still count, and a stray one does not spoil a picture', () => {
  assert.ok(Math.abs(readLevels(new Uint8ClampedArray([12, 131, 15, 255]))[0] - levelOf(30)) <= 1);
  const pixels = new Uint8ClampedArray(400).map((_, i) => [11, 132, 14, 255][i % 4]);
  pixels.set([1, 200, 150, 255]);
  const levels = readLevels(pixels);
  assert.deepEqual([levels[0], levels[1]], [0, levelOf(30)]);
});
test('the legend hears of snow and ice only where they are', () => {
  const view = { south: 38, north: 41, west: -100, east: -96 };
  assert.deepEqual(frozenIn(forecast(SNOW), view), { snow: true, ice: false });
  assert.deepEqual(frozenIn(forecast(RAIN), view), { snow: false, ice: false });
  assert.deepEqual(frozenIn(null, view), { snow: false, ice: false });
});
