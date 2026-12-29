import test from 'node:test';
import assert from 'node:assert/strict';
import { COLORS, HOURS, fieldAt, fromVector, gridFor, gridPoints, gridStep, parsePoint, pointKey, sample, toVector } from '../trial/field.js';

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-4, `${a} is not ${b}`);

test('a north wind blows south, a west wind blows east, and back again', () => {
  const [[nu, nv], [wu, wv]] = [toVector(10, 0), toVector(10, 270)];
  near(nu, 0); near(nv, -10); near(wu, 10); near(wv, 0);
  const back = fromVector(...toVector(12, 235));
  near(back.mph, 12); near(back.degrees, 235);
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
  assert.deepEqual([5, 6, 7, 10].map(gridStep), [1, 1, 0.5, 0.0625]);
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
test('every speed has a color', () => {
  assert.ok(COLORS.every(c => c.length === 3 && c.every(v => v >= 0 && v <= 255)));
});
