import test from 'node:test';
import assert from 'node:assert/strict';
import { iconName, skyName } from '../js/icons.js';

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

test('the sky follows the weather and the time of day', () => {
  const sky = (text, isDay) => skyName(iconName(text, isDay), isDay);
  assert.deepEqual(['Sunny', 'Mostly Sunny', 'Cloudy', 'Patchy Fog', 'Chance Rain Showers', 'Freezing Rain', 'Snow'].map(t => sky(t, true)),
    ['sun', 'partly', 'cloud', 'cloud', 'rain', 'rain', 'snow']);
  assert.deepEqual(['Clear', 'Partly Cloudy', 'Cloudy', 'Chance Rain Showers', 'Snow', 'Thunderstorms'].map(t => sky(t, false)),
    ['clear-night', 'clear-night', 'cloudy-night', 'cloudy-night', 'cloudy-night', 'storm']);
});

test('text on every sky has enough contrast', async () => {
  const { readFileSync } = await import('node:fs');
  const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
  const light = hex => {
    const [r, g, b] = hex.match(/\w\w/g).map(x => parseInt(x, 16) / 255).map(c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a, b) => { const [x, y] = [light(a), light(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const skies = [...css.matchAll(/^(\[data-theme="dark"\] )?\.sky\[data-sky="([\w-]+)"\] \{ --sky: (.*);/gm)];
  assert.equal(skies.length, 16);
  for (const [, dark, name, colors] of skies) {
    const text = dark || /storm|night/.test(name) ? '#ffffff' : '#111111';
    const cloudy = hex => '#' + hex.match(/\w\w/g).map(x => Math.round(parseInt(x, 16) * 0.88 + 0.12 * 255).toString(16).padStart(2, '0')).join('');
    for (const color of colors.match(/#\w{6}/g)) {
      const behind = !text.startsWith('#f') || /sun|clear/.test(name) ? color : cloudy(color); // white text also crosses faint clouds
      assert.ok(contrast(text, behind) >= 4.5, `${dark ?? ''}${name} ${color} ${contrast(text, behind).toFixed(2)}`);
    }
  }
});
