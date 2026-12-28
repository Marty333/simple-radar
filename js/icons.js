// Small weather pictures, drawn here so there is nothing to download.
import { precipitationKind } from './summary.js';

const CLOUD = 'M10 24a6 6 0 0 1-.6-12A8 8 0 0 1 24.600 13 5.500 5.500 0 0 1 24 24z';
const RAYS = 'M16 3v3M16 26v3M3 16h3M26 16h3M6.800 6.800l2.100 2.100M23.100 23.100l2.100 2.100M6.800 25.200l2.100-2.100M23.100 8.900l2.100-2.100';
const MOON = 'M25 19.500A10.500 10.500 0 0 1 12.500 7a10.500 10.500 0 1 0 12.500 12.500z';

const sun = ['g', {}, ['circle', { cx: 16, cy: 16, r: 6.5, class: 'i-sun' }], ['path', { d: RAYS, class: 'i-rays' }]];
const moon = ['path', { d: MOON, class: 'i-moon' }];
const cloud = (transform = '') => ['path', { d: CLOUD, class: 'i-cloud', transform }];
const behind = shape => ['g', { transform: 'translate(8 -3) scale(.75)' }, shape];
const drops = ['path', { d: 'M11 23l-2 5M17 23l-2 5M23 23l-2 5', class: 'i-drops' }];
const flakes = ['path', { d: 'M10 24v5M7.800 25.300l4.400 2.400M12.200 25.300l-4.400 2.400M22 24v5M19.800 25.300l4.400 2.400M24.200 25.300l-4.400 2.400', class: 'i-flakes' }];
const bolt = ['path', { d: 'M18 19l-5 6h4l-2 6 6-7h-4l2-5z', class: 'i-bolt' }];
const ice = ['path', { d: 'M9 23l2 6 2-6zM15 23l2 6 2-6zM21 23l2 6 2-6z', class: 'i-ice' }];
const mist = ['path', { d: 'M5 11h18M9 16h18M5 21h18M9 26h14', class: 'i-mist' }];
const raised = cloud('translate(0 -4)');

const PICTURES = {
  sun: [sun], moon: [moon], cloud: [cloud()],
  'partly-sun': [behind(sun), cloud('translate(-1 3) scale(.95)')],
  'partly-moon': [behind(moon), cloud('translate(-1 3) scale(.95)')],
  'showers-sun': [behind(sun), raised, drops],
  'showers-moon': [behind(moon), raised, drops],
  rain: [raised, drops], storm: [raised, bolt], snow: [raised, flakes], ice: [raised, ice], mist: [mist],
};

/** Chooses a picture for an NWS short forecast. */
export function iconName(text, isDay) {
  if (/^no rain/i.test(text)) return 'cloud'; // rain was forecast, but the gauge at the spot is dry
  const sky = isDay ? 'sun' : 'moon';
  switch (precipitationKind([text])) {
    case 'Storms': return 'storm';
    case 'Ice': return 'ice';
    case 'Snow': return 'snow';
    case 'Rain': return /chance|isolated|scattered/i.test(text) ? `showers-${sky}` : 'rain';
  }
  if (/fog|haze|smoke|mist/i.test(text)) return 'mist';
  if (/partly|mostly (sunny|clear)/i.test(text)) return `partly-${sky}`;
  if (/sunny|clear|fair|hot/i.test(text)) return sky;
  return 'cloud';
}

/** Which sky to color the location bar with, for a picture chosen above. */
export function skyName(icon, isDay) {
  if (icon === 'storm') return 'storm';
  if (!isDay) return icon.endsWith('moon') && !icon.startsWith('showers') ? 'clear-night' : 'cloudy-night';
  if (icon === 'sun' || icon === 'snow') return icon;
  if (icon === 'partly-sun') return 'partly';
  return icon === 'cloud' || icon === 'mist' ? 'cloud' : 'rain';
}

function build([tag, attributes, ...children]) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [name, value] of Object.entries(attributes)) if (value !== '') node.setAttribute(name, value);
  node.append(...children.map(build));
  return node;
}

export const weatherIcon = (text, isDay) => drawIcon(iconName(text, isDay));

export function drawIcon(name) {
  // The forecast text is always beside it, so screen readers can skip the picture
  return build(['svg', { viewBox: '0 0 32 32', class: 'icon', 'aria-hidden': 'true' }, ...PICTURES[name]]);
}
