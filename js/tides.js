// High and low tides from NOAA, for places near a tide station.
import { daySpans, shape } from './chart.js';
import { milesBetween } from './local.js';
import { getJson } from './net.js';
import { clock } from './summary.js';

const HOUR = 3_600_000;
const NEAR_MILES = 10;
const DAYS_SHOWN = 3;
const HOURS_IN_VIEW = 30;
const PLOT_HEIGHT = 54;
const $ = id => document.getElementById(id);

/** The nearest station as { id, name, miles }, or null if none is near. `list` holds [id, name, lat, lon]. */
export function nearestStation(list, place) {
  let best = null;
  for (const [id, name, lat, lon] of list) {
    if (Math.abs(lat - place.lat) > 0.3) continue; // too far already; saves the sums
    const miles = milesBetween(place, { lat, lon });
    if (miles <= NEAR_MILES && miles < (best?.miles ?? Infinity)) best = { id, name, miles };
  }
  return best;
}

export function parseTides(json) {
  return json.predictions.map(p => ({ time: Date.parse(`${p.t.replace(' ', 'T')}Z`), feet: Number(p.v), high: p.type.startsWith('H') }));
}

/** The tide station for a place, or null far from the sea. */
export async function findStation(place) {
  const response = await fetch('vendor/noaa/tide-stations.json');
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return nearestStation(await response.json(), place);
}

export async function loadTurns(station, now) {
  const day = new Date(now - 24 * HOUR).toISOString().slice(0, 10).replaceAll('-', '');
  return parseTides(await getJson('https://api.tidesandcurrents.noaa.gov/api/prod/datagetter'
    + `?station=${station.id}&product=predictions&interval=hilo&datum=MLLW&units=english&time_zone=gmt&format=json&begin_date=${day}&range=144`, 0, 10_000));
}

/** The turns to draw: the last one before now, and those of the next days. Empty unless now is among them. */
export function turnsFrom(turns, now) {
  const next = turns.findIndex(t => t.time > now);
  return next < 1 ? [] : turns.slice(next - 1).filter(t => t.time <= now + DAYS_SHOWN * 24 * HOUR);
}

/** Water level between two turns; tides rise and fall in close to a cosine. */
export function levelAt(a, b, time) {
  return a.feet + (b.feet - a.feet) * (1 - Math.cos(Math.PI * (time - a.time) / (b.time - a.time))) / 2;
}

export function tideText([, next], timeZone) {
  return `Tide ${next.high ? 'coming in. High' : 'going out. Low'} at ${clock(next.time, timeZone, true)}.`;
}

/** One decimal, with a real minus sign and no "-0.0". */
export const feetText = feet => (Math.round(feet * 10) / 10 || 0).toFixed(1).replace('-', '−');

function tideGraph(turns, timeZone, now, hourWidth, fontSize) {
  const start = Math.floor(turns[0].time / HOUR) * HOUR;
  const count = Math.ceil((turns.at(-1).time - start) / HOUR) + 3; // room for the last label
  const width = count * hourWidth;
  const x = time => (time - start) / HOUR * hourWidth;
  const line = fontSize * 1.25;
  const top = line * 2.2;
  const bottom = top + PLOT_HEIGHT;
  const height = bottom + line * 2.4;
  const feet = turns.map(t => t.feet);
  const low = Math.min(...feet);
  const range = Math.max(0.5, Math.max(...feet) - low);
  const y = level => bottom - (level - low) / range * PLOT_HEIGHT;

  const svg = shape('svg', { width, height, viewBox: `0 0 ${width} ${height}`, 'font-size': fontSize, role: 'img',
    'aria-label': turns.slice(1, 5).map(t => `${t.high ? 'High' : 'Low'} tide ${clock(t.time, timeZone, true)}, ${feetText(t.feet)} feet`).join('; ') });
  const add = (...args) => svg.append(shape(...args));

  const curve = turns.slice(1).reduce((path, turn, i) => {
    const from = turns[i];
    const reach = (x(turn.time) - x(from.time)) * 0.3642; // makes a cubic follow a cosine
    return `${path}C${x(from.time) + reach},${y(from.feet)} ${x(turn.time) - reach},${y(turn.feet)} ${x(turn.time)},${y(turn.feet)}`;
  }, `M${x(turns[0].time)},${y(turns[0].feet)}`);
  const floor = bottom + 6;
  add('path', { d: `${curve}V${floor}H${x(turns[0].time)}Z`, class: 'water' });

  const spans = daySpans(Array.from({ length: count }, (_, i) => ({ start: start + i * HOUR })), timeZone, now);
  let hour = 0;
  for (const span of spans) {
    if (hour) add('line', { x1: hour * hourWidth, x2: hour * hourWidth, y1: 0, y2: floor, class: 'midnight' });
    hour += span.count;
  }

  add('path', { d: curve, class: 'surface' });
  add('line', { x1: x(now), x2: x(now), y1: 0, y2: floor, class: 'now-line' });
  add('circle', { cx: x(now), cy: y(levelAt(turns[0], turns[1], now)), r: 7, class: 'now-dot' });

  const ends = { true: -Infinity, false: -Infinity }; // of the last label above and below
  for (const turn of turns.slice(1)) {
    const at = x(turn.time);
    const half = fontSize * 2.9;
    if (at - half < ends[turn.high]) continue;
    ends[turn.high] = at + half;
    add('circle', { cx: at, cy: y(turn.feet), r: 5, class: 'turn' });
    // Highs are labeled above the curve, lows below it, always in the same rows
    const row = turn.high ? line * 0.85 : bottom + line * 1.35;
    add('text', { x: at, y: row, class: 'time' }, clock(turn.time, timeZone, true));
    add('text', { x: at, y: row + line * 0.95 }, `${turn.high ? 'High' : 'Low'} ${feetText(turn.feet)} ft`);
  }

  const days = document.createElement('div');
  days.className = 'chart-days';
  days.style.width = `${width}px`;
  for (const { name, count: hours } of spans) {
    const day = document.createElement('div');
    day.style.width = `${hours * hourWidth}px`;
    const text = document.createElement('span');
    text.textContent = name;
    if (hours * hourWidth >= name.length * fontSize * 0.65) day.append(text);
    days.append(day);
  }
  return [days, svg];
}

let draw = () => {};

/** `tides` is null where there are none, and its turns are null while they can't be loaded. */
export function renderTides(tides, timeZone, now) {
  const turns = tides?.turns ? turnsFrom(tides.turns, now) : [];
  const drawable = turns.length > 1;
  const section = $('tides');
  const scroller = $('details-scroll');
  // If the reader is at the 7 days, keep those in place when this section comes or goes
  const top = scroller.scrollTop;
  const before = scroller.scrollHeight;
  const above = section.hidden ? $('hours') : section; // what the 7 days follow now
  const daysAt = above.getBoundingClientRect().bottom - scroller.getBoundingClientRect().top;
  const reading = daysAt < scroller.clientHeight * 0.4;
  const change = section.hidden !== !tides;
  section.hidden = !tides;
  $('tide-scroll').hidden = $('tide-source').hidden = !drawable;
  draw = () => {};
  if (tides && !drawable) $('tide-now').textContent = 'Tides unavailable right now';
  if (drawable) {
    $('tide-now').textContent = tideText(turns, timeZone);
    const miles = Math.round(tides.miles);
    $('tide-source').textContent = `Predicted for ${tides.name}, ${miles < 1 ? 'less than a mile' : miles === 1 ? '1 mile' : `${miles} miles`} away. Wind and storms can change the real water level.`;
    draw = () => {
      const box = $('tide-scroll');
      if (!box.clientWidth) return;
      const position = box.scrollLeft;
      const fontSize = parseFloat(getComputedStyle(box).fontSize);
      box.replaceChildren(...tideGraph(turns, timeZone, now, Math.max(box.clientWidth / HOURS_IN_VIEW, fontSize * 0.55), fontSize));
      box.scrollLeft = position;
    };
    draw();
  }
  if (change && reading) scroller.scrollTop = top + scroller.scrollHeight - before;
}
renderTides.redraw = () => draw();
