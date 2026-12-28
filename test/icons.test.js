import test from 'node:test';
import assert from 'node:assert/strict';
import { iconName } from '../js/icons.js';

test('icons match the forecast text', () => {
  const cases = [
    ['Sunny', true, 'sun'], ['Clear', false, 'moon'], ['Mostly Sunny', true, 'partly-sun'], ['Mostly Clear', false, 'partly-moon'],
    ['Partly Cloudy', false, 'partly-moon'], ['Mostly Cloudy', true, 'cloud'], ['Cloudy', true, 'cloud'], ['Rain Showers', true, 'rain'],
    ['Rain Showers Likely', true, 'rain'], ['Slight Chance Rain Showers then Mostly Sunny', true, 'showers-sun'],
    ['Chance Showers And Thunderstorms', true, 'storm'], ['Light Snow', false, 'snow'], ['Freezing Rain', true, 'ice'],
    ['Patchy Fog', true, 'mist'], ['Something New', true, 'cloud'],
  ];
  for (const [text, day, name] of cases) assert.equal(iconName(text, day), name, text);
});

test('a dry gauge under a rainy forecast is not drawn as rain', () => {
  assert.equal(iconName('No rain right now', true), 'cloud');
});
