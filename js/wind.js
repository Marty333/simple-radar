// The Wind view: flowing lines over the same map, now and for the next two days.
// It loads and draws only while it is on.
import { getJson, wait } from './net.js';
import { clock, windText } from './summary.js';
import { BANDS, HOURS, bandOf, fieldAt, gridFor, gridPoints, packPoints, parsePoint, pointKey, sample, unpackPoints } from './windfield.js';

const API = 'https://api.open-meteo.com/v1/forecast';
const HOUR = 3_600_000;
const PER_REQUEST = 100; // places
const PIXELS_PER_MPH = 3.2; // each second
const TAIL = 12; // points remembered per line
const TAIL_MS = 70; // between them
const LINE_AREA = 750; // square pixels of map per line
const PLAY_HOURS_PER_SECOND = 1.5;
const FRAME_GAP = 14; // ms: phones that draw 165 times a second needn't
const STORE = 'simple-radar-wind';
const STORE_MOST = 800; // points, about 400 KB
const $ = id => document.getElementById(id);
const thisHour = () => Math.floor(Date.now() / HOUR) * HOUR;

/** "Wind NW 26 mph, gusts 41" now, "Tomorrow 3 PM: NW 26 mph, gusts 41" later. */
export function hereText(when, mph, from, gusts) {
  const wind = windText(mph ?? NaN, from);
  if (!wind) return '';
  const text = when === 'Now' ? wind : `${when}: ${wind.replace(/^Wind /, '')}`;
  return text + (Number.isFinite(gusts) ? `, gusts ${Math.round(gusts)}` : '');
}

/** `onStatus` gets a message or ""; `timeZone()` is that of the place being viewed. */
export function createWind(map, { onStatus, onPlaying, timeZone }) {
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const pane = map.createPane('wind');
  pane.style.zIndex = 250; // like the radar
  pane.style.pointerEvents = 'none';
  const canvas = document.createElement('canvas');
  canvas.className = 'leaflet-zoom-hide';
  pane.append(canvas);
  const context = canvas.getContext('2d');

  let on = false;
  let place = null;
  let local = null; // the forecast for the place itself: { place, start, hourly }
  let points = unpackPoints(localStorage.getItem(STORE), thisHour());
  let firstHour = points.size ? thisHour() : 0; // when hour 0 begins
  let hour = 0; // showing now
  let wanted = 0; // where the slider is
  let playing = false;
  let grid = null;
  let field = null;
  let view = null; // how the canvas lies over the grid
  let rowOf = null; // grid row for each pixel row; the map stretches toward the pole

  /* Loading */

  const url = (places, fields) => `${API}?latitude=${places.map(p => p.lat).join(',')}&longitude=${places.map(p => p.lon).join(',')}`
    + `&hourly=${fields}&wind_speed_unit=mph&timezone=UTC&forecast_hours=${HOURS}&cell_selection=nearest`;

  // A minute's grace, since the service may turn the hour a little later
  const isOld = start => start > 0 && Date.now() - start > HOUR + 60_000;

  async function loadPart(part) {
    const json = await getJson(url(part, 'wind_speed_10m,wind_direction_10m'), 0);
    const parsed = [json].flat().map(parsePoint);
    if (parsed[0].start !== firstHour) {
      points = new Map(); // a new hour has begun, so the old points no longer line up
      firstHour = parsed[0].start;
    }
    parsed.forEach((point, i) => points.set(pointKey(part[i].lat, part[i].lon), point));
  }

  let loading = false;
  let again = false;
  let tryNow = () => {}; // cuts short the pause after a failure
  /** Loads the points that the view still lacks, until it lacks none. */
  async function load() {
    if (loading) { again = true; return; }
    loading = true;
    do {
      again = false;
      const old = isOld(firstHour);
      const missing = gridPoints(grid).filter(p => old || !points.has(pointKey(p.lat, p.lon)));
      if (!missing.length) { onStatus(''); continue; }
      const notice = setTimeout(() => { if (on) onStatus('Loading wind…'); }, 500);
      try {
        const parts = Array.from({ length: Math.ceil(missing.length / PER_REQUEST) }, (_, i) => missing.slice(i * PER_REQUEST, (i + 1) * PER_REQUEST));
        await Promise.all(parts.map(loadPart));
        clearTimeout(notice);
        try { localStorage.setItem(STORE, packPoints(firstHour, points, STORE_MOST)); } catch { /* full: it is only a convenience */ }
        if (!on) break;
        onStatus('');
        refresh();
        drawDays();
        showHour();
      } catch (error) {
        clearTimeout(notice);
        if (!on) break;
        const busy = error.message === 'HTTP 429';
        onStatus(busy ? 'The wind service asks for a pause. Trying again in a minute.' : 'Wind unavailable. Still trying.');
        await Promise.race([wait(busy ? 60_000 : 10_000), new Promise(resolve => { tryNow = resolve; })]);
        again = true;
      }
    } while (again && on);
    loading = false;
  }

  /** The numbers for the bar, with coordinates rounded to about a mile. */
  async function loadLocal() {
    const asked = place;
    if (local?.place === asked && !isOld(local.start)) return;
    try {
      const { hourly } = await getJson(url([{ lat: asked.lat.toFixed(2), lon: asked.lon.toFixed(2) }], 'wind_speed_10m,wind_direction_10m,wind_gusts_10m'));
      if (asked !== place) return;
      local = { place, start: Date.parse(`${hourly.time[0]}Z`), hourly };
    } catch { /* tried again within a minute */ }
    if (on && asked === place) showHour(true);
  }

  /* Drawing */

  const out = [0, 0];
  const windAt = (x, y) => sample(field, grid, view.x0 + x * view.dx, rowOf[Math.max(0, Math.min(view.height, Math.round(y)))], out);

  let lines = [];
  const bands = BANDS.map(() => []);

  function restartLine(line, anyAge) {
    line.x = Math.random() * view.width;
    line.y = Math.random() * view.height;
    line.life = 2500 + Math.random() * 3000;
    line.age = anyAge ? Math.random() * line.life : 0;
    line.count = 0;
    line.sinceMark = TAIL_MS;
  }

  /** Lines the canvas up with the map and scatters new lines over it. */
  function restartLines() {
    const { x: width, y: height } = map.getSize();
    L.DomUtil.setPosition(canvas, map.containerPointToLayerPoint([0, 0]));
    const west = map.containerPointToLatLng([0, 0]).lng;
    const east = map.containerPointToLatLng([width, 0]).lng;
    view = { width, height, x0: (west - grid.west) / grid.step, dx: (east - west) / width / grid.step };
    rowOf = Float32Array.from({ length: height + 1 }, (_, y) => (map.containerPointToLatLng([0, y]).lat - grid.south) / grid.step);

    const ratio = Math.min(devicePixelRatio, 2);
    Object.assign(canvas, { width: width * ratio, height: height * ratio });
    Object.assign(canvas.style, { width: `${width}px`, height: `${height}px` });
    context.scale(ratio, ratio);
    context.lineCap = context.lineJoin = 'round';
    lines = Array.from({ length: Math.round(width * height / LINE_AREA) }, () => {
      const line = { xs: new Float32Array(TAIL), ys: new Float32Array(TAIL) };
      restartLine(line, true);
      return line;
    });
  }

  /** Moves every line on by `ms`, and sorts them by strength of wind. */
  function moveLines(ms) {
    for (const list of bands) list.length = 0;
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
      if (line.count > 1) bands[bandOf(mph)].push(line);
    }
  }

  let colors = [];
  /** The bands' colors, darkened by day and lightened by night to stand out from the map. */
  function setColors() {
    const mix = document.documentElement.dataset.theme === 'dark' ? '#fff 40%' : '#000 15%';
    colors = BANDS.map(([, color]) => `color-mix(in srgb, ${color}, ${mix})`);
    $('wind-legend').replaceChildren(...BANDS.map(([from], i) => {
      const item = document.createElement('span');
      item.style.setProperty('--color', colors[i]);
      item.textContent = i === BANDS.length - 1 ? `${from}+ mph` : from;
      return item;
    }));
  }

  function drawLines() {
    context.clearRect(0, 0, view.width, view.height);
    bands.forEach((list, band) => {
      if (!list.length) return;
      context.strokeStyle = colors[band];
      // Three strengths along the tail, so that a line fades out behind its head
      for (let third = 0; third < 3; third++) {
        context.globalAlpha = [0.25, 0.55, 0.95][third];
        context.lineWidth = [1.2, 1.7, 2.2][third];
        context.beginPath();
        for (const line of list) {
          const from = Math.floor(line.count * third / 3);
          const to = Math.floor(line.count * (third + 1) / 3);
          context.moveTo(line.xs[from], line.ys[from]);
          for (let i = from + 1; i < to; i++) context.lineTo(line.xs[i], line.ys[i]);
          if (third === 2) context.lineTo(line.x, line.y);
          else if (to < line.count) context.lineTo(line.xs[to], line.ys[to]);
        }
        context.stroke();
      }
    });
    context.globalAlpha = 1;
  }

  /** After new data or another hour. */
  function refresh() {
    field = fieldAt(grid, points, hour);
    if (!calm) return;
    // Without animation: the same lines, standing still
    for (let i = 0; i < TAIL * 2; i++) moveLines(TAIL_MS / 2);
    drawLines();
  }

  /** After the map has moved. */
  function settle() {
    pane.classList.remove('zooming');
    if (!on) return;
    const bounds = map.getBounds();
    grid = gridFor({ west: bounds.getWest(), east: bounds.getEast(), south: bounds.getSouth(), north: bounds.getNorth() }, map.getZoom());
    restartLines();
    refresh();
    load();
  }

  /* Time */

  const startsAt = () => firstHour || thisHour();

  function whenText(i) {
    if (!i) return 'Now';
    const day = time => new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone: timeZone() }).format(time);
    const time = startsAt() + i * HOUR;
    const name = day(time) === day(Date.now()) ? 'Today' : day(time) === day(Date.now() + 24 * HOUR) ? 'Tomorrow' : day(time);
    return `${name} ${clock(time, timeZone())}`;
  }

  let shownHour = -1;
  function showHour(anyway = false) {
    const at = Math.round(wanted); // not `hour`, which is still catching up while the slider is dragged
    $('wind-line').style.setProperty('--at', wanted / (HOURS - 1));
    if (at === shownHour && !anyway) return;
    shownHour = at;
    const when = whenText(at);
    $('frame-time').textContent = when;
    $('age').textContent = '';
    $('wind-slider').value = at;
    $('wind-slider').ariaValueText = when;
    $('now').ariaPressed = String(!playing && at === 0);
    const known = local?.place === place;
    // Its hours can begin one later than the map's, just after the hour turns
    const i = known ? at + (startsAt() - local.start) / HOUR : 0;
    $('bar-wind').textContent = known
      ? hereText(when, local.hourly.wind_speed_10m[i], local.hourly.wind_direction_10m[i], local.hourly.wind_gusts_10m[i]) || 'Wind unavailable'
      : 'Loading wind…';
  }

  /** A tick at each midnight. */
  function drawDays() {
    const hourOf = new Intl.DateTimeFormat('en-US', { hour: 'numeric', hourCycle: 'h23', timeZone: timeZone() });
    $('wind-marks').replaceChildren(...Array.from({ length: HOURS - 1 }, (_, i) => i + 1)
      .filter(i => Number(hourOf.format(startsAt() + i * HOUR)) === 0)
      .map(i => {
        const tick = document.createElement('i');
        tick.style.left = `${i / (HOURS - 1) * 100}%`;
        return tick;
      }));
  }

  function setPlaying(value) {
    playing = value;
    onPlaying(playing);
    $('wind-line').classList.toggle('jump', playing);
    showHour(true);
  }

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

  let last = 0;
  function step(now) {
    if (!on) return;
    requestAnimationFrame(step); // stands still by itself while the page is hidden
    const ms = Math.min(50, now - last);
    if (ms < FRAME_GAP) return;
    last = now;
    moveTime(ms);
    if (calm) return;
    moveLines(ms);
    drawLines();
  }

  /** Fetches the next hour's forecast once it has begun. */
  function keepUp() {
    if (!on || document.hidden) return;
    if (isOld(firstHour)) load();
    loadLocal();
  }

  $('wind-slider').addEventListener('input', () => { wanted = Number($('wind-slider').value); setPlaying(false); });
  map.on('zoomstart', () => pane.classList.add('zooming'));
  map.on('moveend resize', settle);
  new MutationObserver(() => { setColors(); if (on && calm) drawLines(); }).observe(document.documentElement, { attributeFilter: ['data-theme'] });
  document.addEventListener('visibilitychange', keepUp);
  addEventListener('reconnected', () => { tryNow(); keepUp(); });
  setInterval(keepUp, 60_000);
  setColors();

  return {
    isOn: () => on,
    /** Always starts at the present hour. */
    show(value) {
      if (value === on) return;
      on = value;
      pane.hidden = !on;
      map.attributionControl[on ? 'addAttribution' : 'removeAttribution']('Wind: <a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo.com</a>');
      if (!on) return;
      hour = wanted = 0;
      drawDays();
      setPlaying(false);
      settle();
      loadLocal();
      tryNow();
      requestAnimationFrame(step);
    },
    setPlace(next) {
      place = next;
      if (!on) return;
      showHour(true);
      drawDays();
      loadLocal();
    },
    /** The place's time zone may only become known later. */
    relabel() { if (on) { showHour(true); drawDays(); } },
    toggle: () => setPlaying(!playing),
    goToNow() { wanted = 0; setPlaying(false); },
  };
}
