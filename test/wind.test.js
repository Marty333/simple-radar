import test from 'node:test';
import assert from 'node:assert/strict';
import { hereText } from '../js/wind.js';
import { BANDS, HOURS, bandOf, estimate, fieldAt, gridFor, gridPoints, gridStep, packPoints, parsePoint, pointKey, sample, toVector, unpackPoints } from '../js/windfield.js';

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-4, `${a} is not ${b}`);

test('a north wind blows south, a west wind blows east', () => {
  const [[nu, nv], [wu, wv]] = [toVector(10, 0), toVector(10, 270)];
  near(nu, 0); near(nv, -10); near(wu, 10); near(wv, 0);
});
test('the grid covers the view, and zooming in keeps the points it had', () => {
  const view = { west: -80.3, east: -76.1, south: 34.2, north: 40.9 };
  const grid = gridFor(view, 7);
  assert.equal(grid.step, 0.5);
  const points = gridPoints(grid);
  assert.equal(points.length, grid.columns * grid.rows);
  assert.ok(points.length < 200, String(points.length));
  assert.ok(points[0].lat <= view.south && points[0].lon <= view.west && points.at(-1).lat >= view.north && points.at(-1).lon >= view.east);
  const finer = new Set(gridPoints(gridFor(view, 8)).map(p => pointKey(p.lat, p.lon)));
  const inside = points.filter(p => p.lat > view.south && p.lat < view.north && p.lon > view.west && p.lon < view.east);
  assert.ok(inside.every(p => finer.has(pointKey(p.lat, p.lon))));
  assert.deepEqual([5, 6, 7, 10].map(gridStep), [1, 1, 0.5, 0.25]);
});
test('wind is blended between points and between hours, and missing points stay empty', () => {
  const grid = { step: 1, west: 0, south: 0, columns: 2, rows: 2 };
  const point = (first, second) => parsePoint({ hourly: { time: Array(HOURS).fill('2026-01-01T00:00'), wind_direction_10m: Array(HOURS).fill(270), wind_speed_10m: [first, second, ...Array(HOURS - 2).fill(0)] } });
  const points = new Map([[pointKey(0, 0), point(10, 20)], [pointKey(0, 1), point(20, 30)], [pointKey(1, 0), point(10, 20)], [pointKey(1, 1), point(20, 30)]]);
  near(sample(fieldAt(grid, points, 0.5), grid, 0.5, 0.5, [])[0], 20);
  near(sample(fieldAt(grid, points, 0), grid, 1, 1, [])[0], 20);
  points.delete(pointKey(1, 1));
  assert.ok(Number.isNaN(sample(fieldAt(grid, points, 0), grid, 0.5, 0.5, [])[0]));
  assert.ok(Number.isNaN(sample(fieldAt(grid, points, 0), grid, 1.5, 0, [])[0]));
});
test('speeds fall in steps of 10 mph', () => {
  assert.deepEqual([0, 9.9, 10, 39, 40, 90].map(bandOf), [0, 0, 1, 3, 4, 4]);
});

const steady = value => ({ u: new Float32Array(HOURS).fill(value), v: new Float32Array(HOURS).fill(-value) });
test('a point not loaded yet is worked out from its neighbors', () => {
  const points = new Map([[pointKey(0, 0), steady(10)], [pointKey(0, 1), steady(20)], [pointKey(1, 0), steady(10)], [pointKey(1, 1), steady(20)]]);
  near(estimate(points, 0.5, 0.25, 'u', 0), 12.5);
  near(estimate(points, 0, 0.5, 'v', 0), -15); // on the line between two of them
  assert.ok(Number.isNaN(estimate(points, 0.5, 1.5, 'u', 0)));
});
test('points survive storage, but only within their hour', () => {
  const kept = unpackPoints(packPoints(1000, new Map([['a', steady(1)], ['b', steady(12.34)], ['c', steady(NaN)]]), 2), 1000);
  assert.deepEqual([...kept.keys()], ['b', 'c']);
  near(Math.round(kept.get('b').u[5] * 10), 123);
  assert.ok(Number.isNaN(kept.get('c').v[0]));
  assert.equal(unpackPoints(packPoints(1000, kept, 9), 2000).size, 0);
  assert.equal(unpackPoints('{broken', 1000).size, 0);
  assert.equal(unpackPoints(null, 1000).size, 0);
});
test('the bar tells the time only when it is not now', () => {
  assert.equal(hereText('Now', 26.4, 315, 41), 'Wind NW 26 mph, gusts 41');
  assert.equal(hereText('Tomorrow 3 PM', 8, 0, 12), 'Tomorrow 3 PM: N 8 mph, gusts 12');
  assert.equal(hereText('Now', null, null, null), '');
});
