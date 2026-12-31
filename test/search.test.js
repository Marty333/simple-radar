import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanQuery, parseTowns } from '../js/search.js';
import { judgePosition, roughPlace } from '../js/visit.js';

test('a state after the town gets the comma the service needs', () => {
  assert.deepEqual(['Springfield IL', 'springfield, il', ' St  Louis mo ', 'Denver', '80202', 'La Mesa', 'Santa Fe', 'De', ''].map(cleanQuery),
    ['Springfield, IL', 'springfield, IL', 'St Louis, MO', 'Denver', '80202', 'La Mesa', 'Santa Fe', '', '']);
});

const town = (name, admin1, admin2, extra) => ({ name, admin1, admin2, latitude: 40, longitude: -90, feature_code: 'PPL', ...extra });
test('only towns within the radar area are offered', () => {
  const found = parseTowns({ results: [town('A', 'Ohio', 'X'), town('A Airport', 'Ohio', 'X', { feature_code: 'AIRP' }), town('B', 'Alaska', 'Y', { latitude: 61, longitude: -150 })] });
  assert.deepEqual(found, [{ place: { lat: 40, lon: -90, name: 'A' }, detail: 'Ohio' }]);
  assert.deepEqual(parseTowns({}), []);
});
test('the county tells apart towns of the same name in one state', () => {
  assert.deepEqual(parseTowns({ results: [town('A', 'Ohio', 'X'), town('A', 'Ohio', 'Y'), town('A', 'Iowa', 'Z')] }).map(t => t.detail), ['X, Ohio', 'Y, Ohio', 'Iowa']);
});
test('the phone\'s location is rounded before it is sent anywhere', () => {
  assert.deepEqual(roughPlace(39.7392358, -104.990251, 'Denver'), { lat: 39.74, lon: -104.99, name: 'Denver' });
});
test('old or vague positions are not trusted', () => {
  const judge = (accuracy, age) => judgePosition({ coords: { accuracy }, timestamp: 1_000_000 - age }, 1_000_000);
  assert.deepEqual([judge(20, 0), judge(3000, 0), judge(40_000, 0), judge(20, 3_600_000)], ['good', 'poor', 'no', 'no']);
});
