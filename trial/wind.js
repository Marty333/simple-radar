// Trial of a wind map: flowing lines over the app's own map. Not part of the app yet.
import { addBaseMap } from '../js/basemap.js';
import { loadPlace } from '../js/config.js';
import { getJson } from '../js/net.js';
import { clock, windText } from '../js/summary.js';
import { BANDS, COLORS, HOURS, MAX_MPH, bandOf, fieldAt, gridFor, gridPoints, packPoints, parsePoint, pointKey, sample, unpackPoints } from './field.js';

const API = 'https://api.open-meteo.com/v1/forecast';
const HOUR = 3_600_000;
const PER_REQUEST = 100; // places
const CELL = 6; // pixels per dot of the color layer, which is then smoothed
const PIXELS_PER_MPH = 3.2; // each second
const TAIL = 12; // points remembered per line
const TAIL_MS = 70; // between them
const LINE_AREA = { more: 330, fewer: 750 }; // square pixels of map per line
const PLAY_HOURS_PER_SECOND = 1.5;
const FRAME_GAP = 14; // ms: phones that draw 165 times a second needn't
const STORE = 'simple-radar-wind-trial';
const STORE_MOST = 800; // points, about 400 KB
const $ = id => document.getElementById(id);
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

const place = loadPlace().place;
const start = place ?? { lat: 39.5, lon: -96 };
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

const map = L.map('map', { zoomControl: false, fadeAnimation: false, minZoom: 5, maxZoom: 10, maxBounds: [[15, -140], [58, -50]] })
  .setView([start.lat, start.lon], place ? 7 : 5);
map.attributionControl.setPrefix(false).addAttribution('Wind: <a href="https://open-meteo.com/">Open-Meteo.com</a>');
addBaseMap(map, { tileSize: 512, zoomOffset: -1 });
if (place) {
  const name = document.createElement('span');
  name.textContent = place.name;
  L.circleMarker(start, { radius: 7.5, color: '#1a73e8', weight: 2, fill: false, interactive: false }).addTo(map);
  L.circleMarker(start, { radius: 5, color: '#111', weight: 2.5, fillColor: '#fff', fillOpacity: 1, interactive: false })
    .bindTooltip(name, { permanent: true, direction: 'bottom', offset: [0, 7], className: 'place' }).addTo(map);
}

const pane = map.createPane('wind');
pane.style.zIndex = 250;
pane.style.pointerEvents = 'none';
const layers = ['colors', 'lines'].map(name => {
  const canvas = document.createElement('canvas');
  canvas.className = `wind-${name} leaflet-zoom-hide`;
  pane.append(canvas);
  return canvas;
});
const [colorLayer, lineLayer] = layers;
const colorContext = colorLayer.getContext('2d');
const lineContext = lineLayer.getContext('2d');

let look = 'lines';
let amount = 'fewer';
let firstHour = 0; // when hour 0 begins
let hour = 0; // showing now
let wanted = 0; // where the slider is
let playing = false;
let local = null; // the forecast for the place itself

const thisHour = () => Math.floor(Date.now() / HOUR) * HOUR;
let points = unpackPoints(localStorage.getItem(STORE), thisHour());
if (points.size) firstHour = thisHour();
let asked = 0;
let grid = null;
let field = null;
let view = null; // how the canvas lies over the grid

/* ---------- Loading ---------- */

const status = text => { $('radar-status').hidden = !text; $('radar-status').textContent = text; };
const url = (places, fields) => `${API}?latitude=${places.map(p => p.lat).join(',')}&longitude=${places.map(p => p.lon).join(',')}`
  + `&hourly=${fields}&wind_speed_unit=mph&timezone=UTC&forecast_hours=${HOURS}&cell_selection=nearest`;

function startAt(time) {
  if (time === firstHour) return;
  points = new Map(); // a new hour has begun, so the old points no longer line up
  firstHour = time;
}

async function loadPart(part) {
  const json = await getJson(url(part, 'wind_speed_10m,wind_direction_10m'), 0);
  const parsed = [json].flat().map(parsePoint);
  startAt(parsed[0].start);
  parsed.forEach((point, i) => points.set(pointKey(part[i].lat, part[i].lon), point));
}

// A minute's grace, since the service may turn the hour a little later
const isOld = () => firstHour > 0 && Date.now() - firstHour > HOUR + 60_000;

function save() {
  try { localStorage.setItem(STORE, packPoints(firstHour, points, STORE_MOST)); } catch { /* full: it is only a convenience */ }
}

let loading = false;
let moved = false;
async function load() {
  if (loading) { moved = true; return; }
  loading = true;
  do {
    moved = false;
    const old = isOld();
    const missing = gridPoints(grid).filter(p => old || !points.has(pointKey(p.lat, p.lon)));
    if (!missing.length) continue;
    const notice = setTimeout(status, 500, 'Loading wind…');
    try {
      const parts = Array.from({ length: Math.ceil(missing.length / PER_REQUEST) }, (_, i) => missing.slice(i * PER_REQUEST, (i + 1) * PER_REQUEST));
      asked += missing.length;
      await Promise.all(parts.map(loadPart));
      clearTimeout(notice);
      status('');
      refresh();
      save();
    } catch (error) {
      clearTimeout(notice);
      const busy = error.message === 'HTTP 429';
      status(busy ? 'The wind service asks for a pause. Trying again in a minute.' : 'Wind unavailable. Still trying.');
      await wait(busy ? 60_000 : 10_000);
      moved = true;
    }
  } while (moved);
  loading = false;
}

async function loadLocal() {
  if (!place) return;
  // Rounded to about a mile, as in the app
  const near = { lat: place.lat.toFixed(2), lon: place.lon.toFixed(2) };
  try {
    local = (await getJson(url([near], 'wind_speed_10m,wind_direction_10m,wind_gusts_10m'))).hourly;
    showHour();
  } catch {
    $('here-gusts').textContent = 'Unavailable right now';
    setTimeout(loadLocal, 60_000);
  }
}

/* ---------- Drawing ---------- */

const out = [0, 0];
let rowOf = new Float32Array(0); // grid row for each pixel row; the map stretches toward the pole

/** Lines the canvases up with the map again. */
function align() {
  const size = map.getSize();
  const corner = map.containerPointToLayerPoint([0, 0]);
  for (const canvas of layers) L.DomUtil.setPosition(canvas, corner);
  const west = map.containerPointToLatLng([0, 0]).lng;
  const east = map.containerPointToLatLng([size.x, 0]).lng;
  view = { width: size.x, height: size.y, x0: (west - grid.west) / grid.step, dx: (east - west) / size.x / grid.step };
  rowOf = Float32Array.from({ length: size.y + 1 }, (_, y) => (map.containerPointToLatLng([0, y]).lat - grid.south) / grid.step);
}
const windAt = (x, y) => sample(field, grid, view.x0 + x * view.dx, rowOf[Math.max(0, Math.min(view.height, Math.round(y)))], out);

function drawColors() {
  if (look !== 'colors' || !field) return;
  const width = Math.ceil(view.width / CELL);
  const height = Math.ceil(view.height / CELL);
  if (colorLayer.width !== width || colorLayer.height !== height) Object.assign(colorLayer, { width, height });
  colorLayer.style.width = `${width * CELL}px`;
  colorLayer.style.height = `${height * CELL}px`;
  const image = colorContext.createImageData(width, height);
  for (let y = 0, at = 0; y < height; y++) {
    for (let x = 0; x < width; x++, at += 4) {
      windAt((x + 0.5) * CELL, (y + 0.5) * CELL);
      const mph = Math.hypot(out[0], out[1]);
      if (!(mph >= 0)) continue;
      const color = COLORS[Math.min(MAX_MPH, Math.round(mph))];
      image.data[at] = color[0];
      image.data[at + 1] = color[1];
      image.data[at + 2] = color[2];
      image.data[at + 3] = 255;
    }
  }
  colorContext.putImageData(image, 0, 0);
}

let lines = [];
const shades = BANDS.map(() => []);

function restartLine(line, anyAge) {
  line.x = Math.random() * view.width;
  line.y = Math.random() * view.height;
  line.life = 2500 + Math.random() * 3000;
  line.age = anyAge ? Math.random() * line.life : 0;
  line.count = 0;
  line.sinceMark = TAIL_MS;
}

function restartLines() {
  const ratio = Math.min(devicePixelRatio, 2);
  Object.assign(lineLayer, { width: view.width * ratio, height: view.height * ratio });
  lineLayer.style.width = `${view.width}px`;
  lineLayer.style.height = `${view.height}px`;
  lineContext.scale(ratio, ratio);
  lineContext.lineCap = lineContext.lineJoin = 'round';
  lines = Array.from({ length: Math.round(view.width * view.height / LINE_AREA[amount]) }, () => {
    const line = { xs: new Float32Array(TAIL), ys: new Float32Array(TAIL) };
    restartLine(line, true);
    return line;
  });
}

/** Moves every line on by `ms`, then sorts them by strength of wind. */
function moveLines(ms) {
  for (const list of shades) list.length = 0;
  for (const line of lines) {
    windAt(line.x, line.y);
    const mph = Math.hypot(out[0], out[1]);
    line.age += ms;
    const gone = line.x < -20 || line.y < -20 || line.x > view.width + 20 || line.y > view.height + 20;
    if (!(mph >= 0) || gone || line.age > line.life) { restartLine(line); continue; }
    line.sinceMark += ms;
    if (line.sinceMark >= TAIL_MS) {
      line.sinceMark = 0;
      if (line.count === TAIL) { line.xs.copyWithin(0, 1); line.ys.copyWithin(0, 1); line.count--; }
      line.xs[line.count] = line.x;
      line.ys[line.count++] = line.y;
    }
    line.x += out[0] * PIXELS_PER_MPH * ms / 1000;
    line.y -= out[1] * PIXELS_PER_MPH * ms / 1000;
    if (line.count > 1) shades[look === 'colors' ? 0 : bandOf(mph)].push(line);
  }
}

/** The bands' colors, darkened by day and lightened by night to stand out from the map. */
const lineColors = () => BANDS.map(([, color]) => (document.documentElement.dataset.theme === 'dark'
  ? `color-mix(in srgb, ${color}, #fff 40%)` : `color-mix(in srgb, ${color}, #000 15%)`));

/** The legend: a stripe for each band, with the speed at which it begins. */
function drawLegend() {
  const colors = look === 'colors' ? BANDS.map(([, color]) => color) : lineColors();
  $('legend').replaceChildren(...BANDS.map(([from], i) => {
    const item = document.createElement('span');
    item.style.setProperty('--color', colors[i]);
    item.textContent = i === BANDS.length - 1 ? `${from}+ mph` : from;
    return item;
  }));
}

function drawLines() {
  const colors = lineColors();
  lineContext.clearRect(0, 0, view.width, view.height);
  shades.forEach((list, shade) => {
    if (!list.length) return;
    lineContext.strokeStyle = look === 'colors' ? '#fff' : colors[shade];
    // Three strengths along the tail, so that a line fades out behind its head
    for (let third = 0; third < 3; third++) {
      lineContext.globalAlpha = [0.25, 0.55, 0.95][third];
      lineContext.lineWidth = [1.2, 1.7, 2.2][third];
      lineContext.beginPath();
      for (const line of list) {
        const from = Math.floor(line.count * third / 3);
        const to = Math.floor(line.count * (third + 1) / 3);
        lineContext.moveTo(line.xs[from], line.ys[from]);
        for (let i = from + 1; i < to; i++) lineContext.lineTo(line.xs[i], line.ys[i]);
        if (third === 2) lineContext.lineTo(line.x, line.y);
        else if (to < line.count) lineContext.lineTo(line.xs[to], line.ys[to]);
      }
      lineContext.stroke();
    }
  });
  lineContext.globalAlpha = 1;
}

/** Without animation: the same lines, standing still. */
function drawStill() {
  if (!field) return;
  for (let i = 0; i < TAIL * 2; i++) moveLines(TAIL_MS / 2);
  drawLines();
}

/** After new data or another hour. */
function refresh() {
  field = fieldAt(grid, points, hour);
  drawColors();
  if (calm) drawStill();
}

/** After the map has moved. */
function settle() {
  const bounds = map.getBounds();
  grid = gridFor({ west: bounds.getWest(), east: bounds.getEast(), south: bounds.getSouth(), north: bounds.getNorth() }, map.getZoom());
  align();
  restartLines();
  refresh();
  load();
}
map.on('move', () => {
  if (!grid || map._animatingZoom) return; // leaflet-zoom-hide covers zooming
  // The colors follow at once; the lines ride along with the map until it stops
  const at = L.DomUtil.getPosition(lineLayer);
  align();
  L.DomUtil.setPosition(lineLayer, at);
  drawColors();
});
map.on('zoomstart', () => pane.classList.add('zooming'));
map.on('moveend', () => { pane.classList.remove('zooming'); settle(); });
map.on('resize', settle);
new MutationObserver(() => { drawLegend(); if (calm) drawStill(); }).observe(document.documentElement, { attributeFilter: ['data-theme'] });

/* ---------- Time ---------- */

const dayName = time => {
  const day = t => new Intl.DateTimeFormat('en-US', { weekday: 'long' }).format(t);
  if (day(time) === day(Date.now())) return 'Today';
  return day(time) === day(Date.now() + 24 * HOUR) ? 'Tomorrow' : day(time);
};

function showHour() {
  const at = Math.round(wanted); // not `hour`, which is still catching up while the slider is dragged
  const time = (firstHour || Math.floor(Date.now() / HOUR) * HOUR) + at * HOUR;
  $('frame-time').textContent = at ? `${dayName(time)} ${clock(time)}` : 'Now';
  $('line').style.setProperty('--at', wanted / (HOURS - 1));
  $('slider').value = at;
  $('slider').ariaValueText = $('frame-time').textContent;
  $('now').ariaPressed = String(!playing && at === 0);
  if (!local) return;
  const [speed, from, gusts] = ['wind_speed_10m', 'wind_direction_10m', 'wind_gusts_10m'].map(name => local[name][at]);
  $('here-wind').textContent = windText(speed, from);
  $('here-gusts').textContent = Number.isFinite(gusts) ? `Gusts to ${Math.round(gusts)} mph` : '';
  $('here-arrow').style.transform = `rotate(${from + 180}deg)`; // points where it blows to
  $('here-arrow').toggleAttribute('hidden', !Number.isFinite(from)); // SVG has no .hidden
}

/** A tick at each midnight. */
function drawDays() {
  const ticks = [];
  for (let i = 1; i < HOURS; i++) {
    if (new Date(firstHour + i * HOUR).getHours()) continue;
    const tick = document.createElement('i');
    tick.style.left = `${i / (HOURS - 1) * 100}%`;
    ticks.push(tick);
  }
  $('marks').replaceChildren(...ticks);
}

function setPlaying(on) {
  playing = on;
  $('play').classList.toggle('paused', !on);
  $('play').ariaLabel = on ? 'Pause' : 'Play';
  $('line').classList.toggle('jump', on);
  showHour();
}
$('play').addEventListener('click', () => setPlaying(!playing));
$('slider').addEventListener('input', () => { wanted = Number($('slider').value); setPlaying(false); });
$('now').addEventListener('click', () => { wanted = 0; setPlaying(false); });

/** Moves the hour on: by itself while playing, else smoothly to where the slider is. */
function moveTime(ms) {
  if (playing) {
    wanted += PLAY_HOURS_PER_SECOND * ms / 1000;
    if (wanted > HOURS - 1) wanted = 0;
    hour = wanted;
  } else if (hour !== wanted) {
    hour += (wanted - hour) * Math.min(1, ms / 120);
    if (Math.abs(wanted - hour) < 0.02) hour = wanted;
  } else return;
  refresh();
  showHour();
}

/* ---------- Trial controls ---------- */

$('look').addEventListener('click', () => {
  look = look === 'colors' ? 'lines' : 'colors';
  $('look').textContent = look === 'colors' ? 'Look A' : 'Look B';
  colorLayer.hidden = look !== 'colors';
  drawLegend();
  drawColors();
  if (calm) drawStill();
});
$('amount').addEventListener('click', () => {
  amount = amount === 'more' ? 'fewer' : 'more';
  $('amount').textContent = amount === 'more' ? 'More lines' : 'Fewer lines';
  restartLines();
  if (calm) drawStill();
});
$('home').addEventListener('click', () => map.setView([start.lat, start.lon], place ? 7 : 5));
map.on('moveend', () => {
  const off = map.latLngToContainerPoint([start.lat, start.lon]).distanceTo(map.getSize().divideBy(2));
  $('home').classList.toggle('needed', off > 30);
});

/* ---------- Go ---------- */

$('here-name').textContent = place?.name ?? 'Wind';
$('here-gusts').textContent = place ? 'Loading…' : 'Open Simple Radar once to set your place';
$('timeline').classList.add('ready');
setPlaying(false);
colorLayer.hidden = look !== 'colors';
drawLegend();
settle();
loadLocal();
setInterval(() => {
  if (document.hidden || !isOld() || loading) return;
  load();
  loadLocal();
}, 60_000);

let last = 0;
let frames = 0;
let busy = 0;
let since = performance.now();
let days = 0;
function step(now) {
  requestAnimationFrame(step);
  const ms = now - last;
  if (ms < FRAME_GAP) return;
  last = now;
  const from = performance.now();
  if (days !== firstHour) { days = firstHour; drawDays(); showHour(); }
  moveTime(Math.min(ms, 50));
  if (field && !calm) { moveLines(Math.min(ms, 50)); drawLines(); }
  busy += performance.now() - from;
  frames++;
  if (now - since > 1000) {
    $('speed').textContent = `${Math.round(frames * 1000 / (now - since))} pictures a second, ${(busy / frames).toFixed(1)} ms each. ${asked} points loaded, ${points.size} kept.`;
    frames = busy = 0;
    since = now;
  }
}
requestAnimationFrame(step); // stands still by itself while the page is hidden
