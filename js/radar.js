import { addBaseMap } from './basemap.js';
import { getJson } from './net.js';

const IEM = 'https://mesonet.agron.iastate.edu';
const MINUTE = 60_000;
const FRAME_COUNT = 12;
const FRAME_STEP = 5 * MINUTE;
const FRAME_MS = 400;
const HOLD_MS = 1500;
const STALE_AFTER = 30 * MINUTE;
const RETRY_DELAYS = [2000, 6000];
const HOME_ZOOM = 8;
const MAX_ZOOM = 10;
const STREET_ZOOM = 14; // while choosing a spot
const MOVED_PX = 30; // how far off center counts as moved
const LOADING_NOTICE_MS = 600; // don't flash a message for quick loads

// 256 px tiles drawn at 512 px: larger town names, and radar at its true ~1 km detail.
const BIG_TILES = { tileSize: 512, zoomOffset: -1 };

/** Frame times in ms, oldest first, ending at `latest`. */
export function frameTimes(latest) {
  return Array.from({ length: FRAME_COUNT },
    (_, i) => latest - (FRAME_COUNT - 1 - i) * FRAME_STEP);
}

/** UTC time as YYYYMMDDHHMM, the form IEM uses in layer names. */
export function stamp(time) {
  return new Date(time).toISOString().replace(/\D/g, '').slice(0, 12);
}

export function ageLabel(time, now) {
  const minutes = Math.max(0, Math.round((now - time) / MINUTE));
  if (minutes < 120) return `${minutes} min ago`;
  return `${Math.floor(minutes / 60)} hours ago`;
}

/** The ready frame that follows `current`, wrapping to the oldest. */
export function nextTime(readyTimes, current) {
  return readyTimes.find(t => t > current) ?? readyTimes[0];
}

/**
 * True for the dull colors IEM uses below about 11 dBZ. These echoes are mostly not
 * reaching the ground, and they hide the map. The limits spare two lookalikes:
 * pale extreme-storm colors (max above 215) and dark rain greens (min below 50).
 */
export function isFaint(r, g, b) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  return max <= 215 && min >= 50 && max - min < 100;
}

function createRadarLayer(url, options) {
  const layer = L.tileLayer(url, options);
  layer.createTile = function (coords, done) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.onload = () => {
      if (!canvas.isConnected) return; // panned away meanwhile
      const context = canvas.getContext('2d', { willReadFrequently: true });
      context.drawImage(image, 0, 0);
      const pixels = context.getImageData(0, 0, 256, 256);
      const d = pixels.data;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] && isFaint(d[i], d[i + 1], d[i + 2])) d[i + 3] = 0;
      }
      context.putImageData(pixels, 0, 0);
      done(null, canvas);
    };
    image.onerror = () => { if (canvas.isConnected) done(new Error('Radar tile failed'), canvas); };
    image.src = this.getTileUrl(coords);
    return canvas;
  };
  return layer;
}

async function fetchLatestTime() {
  const json = await getJson(`${IEM}/data/gis/images/4326/USCOMP/n0q_0.json`);
  const time = Date.parse(json.meta.valid);
  if (!Number.isFinite(time)) throw new Error('No radar time');
  return time;
}

export function createRadar(place, { onFrame, onStatus, onPlaying, onMoved }) {
  let home = [place.lat, place.lon]; // the place being viewed
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const map = L.map('map', {
    zoomControl: false,
    fadeAnimation: false,
    minZoom: 5,
    maxZoom: MAX_ZOOM,
    maxBounds: [[15, -140], [58, -50]],
  }).setView(home, HOME_ZOOM);
  map.attributionControl.setPrefix(false);
  map.createPane('radar').style.zIndex = 250; // above the base map; hidden by CSS while adding a place

  addBaseMap(map, BIG_TILES);

  const label = document.createElement('span');
  label.textContent = place.name;
  const outline = L.circleMarker(home, { radius: 7.5, color: '#1a73e8', weight: 2, fill: false, interactive: false }).addTo(map);
  const marker = L.circleMarker(home, { radius: 5, color: '#111', weight: 2.5, fillColor: '#fff', fillOpacity: 1, interactive: false })
    .bindTooltip(label, { permanent: true, direction: 'bottom', offset: [0, 7], className: 'place' })
    .addTo(map);

  const frames = new Map(); // time -> { layer, ready, loaded, failed }; loaded stays true once it has ever been ready
  let shown = null;
  let playing = !reducedMotion;
  let timer = 0;
  let failed = false;
  let firstLoad = true;
  let loadingSince = 0;
  let slots = []; // the times on the timeline
  let asleep = false; // while the wind is shown instead

  const readyTimes = () => [...frames].filter(([, f]) => f.ready).map(([t]) => t).sort((a, b) => a - b);

  /** Tells the timeline which picture is showing. */
  function report() {
    if (asleep) return;
    onFrame({ time: shown, times: slots, ready: new Set(readyTimes()), playing });
  }

  function show(time) {
    if (time !== shown) {
      frames.get(shown)?.layer.setOpacity(0);
      frames.get(time).layer.setOpacity(0.65);
      shown = time;
    }
    report();
  }

  /** True while the loop is incomplete: at startup, or after moving the map. */
  function isLoading() {
    if (firstLoad) return true;
    const usable = [...frames.values()].filter(f => !f.failed);
    const ready = usable.filter(f => f.ready).length;
    if (ready >= Math.min(FRAME_COUNT, usable.length)) {
      loadingSince = 0;
      return false;
    }
    loadingSince ||= Date.now();
    return Date.now() - loadingSince > LOADING_NOTICE_MS;
  }

  function updateStatus() {
    if (asleep) return;
    const loading = isLoading();
    const newest = Math.max(...[...frames].filter(([, f]) => f.loaded).map(([t]) => t));
    if (newest === -Infinity) onStatus(failed ? 'Radar unavailable. Still trying.' : 'Loading radar…');
    else if (Date.now() - newest > STALE_AFTER) onStatus('Radar is not updating. This is an old picture.');
    else onStatus(loading ? 'Loading radar…' : '');
  }

  function tick() {
    clearTimeout(timer);
    if (document.hidden || asleep) return;
    updateStatus();
    const ready = readyTimes();
    if (playing && ready.length) show(nextTime(ready, shown ?? Infinity));
    else if (shown !== null) report();
    timer = setTimeout(tick, shown !== null && shown === ready.at(-1) ? HOLD_MS : FRAME_MS);
  }

  /** Adds a frame. Resolves true once all its tiles have loaded, false if they can't be. */
  function addFrame(time) {
    return new Promise(resolve => {
      const layer = createRadarLayer(`${IEM}/c/tile.py/1.0.0/ridge::USCOMP-N0Q-${stamp(time)}/{z}/{x}/{y}.png`, {
        ...BIG_TILES,
        pane: 'radar',
        opacity: 0,
        maxNativeZoom: 9,
        attribution: 'Radar: IEM, NWS',
      });
      const frame = { layer, ready: false, loaded: false, failed: false };
      let errors = 0;
      let retries = 0;
      layer.on('loading', () => { frame.ready = frame.failed = false; errors = 0; });
      layer.on('tileerror', () => { errors++; });
      layer.on('load', () => {
        if (!errors) {
          frame.ready = frame.loaded = true;
          retries = 0;
          resolve(true);
        } else if (retries < RETRY_DELAYS.length) {
          setTimeout(() => { if (frames.get(time) === frame) layer.redraw(); }, RETRY_DELAYS[retries++]);
        } else {
          frame.failed = true;
          resolve(false);
        }
      });
      frames.set(time, frame);
      if (!asleep) layer.addTo(map); // else once it wakes
    });
  }

  function removeFrame(time) {
    frames.get(time).layer.remove();
    frames.delete(time);
  }

  async function refresh() {
    updateStatus();
    try {
      const times = frameTimes(await fetchLatestTime());
      const newest = times.at(-1);
      const first = shown === null;
      const following = !playing && shown === Math.max(...frames.keys()); // paused on the newest: stay on the newest
      if (first) slots = times;
      for (const [time, frame] of frames) if (frame.failed && time !== shown) removeFrame(time); // try again
      const addMissing = async time => {
        if (!frames.has(time) && !await addFrame(time) && time !== shown) removeFrame(time);
      };
      await addMissing(newest);
      if (first && frames.get(newest)?.ready) show(newest);
      updateStatus();
      await Promise.all(times.map(addMissing));

      // Drop expired frames, but only once there is something newer to show.
      const ready = readyTimes().filter(t => times.includes(t));
      if (ready.length) {
        slots = times;
        if (!times.includes(shown) || (following && !playing)) show(ready.at(-1));
        for (const time of [...frames.keys()]) if (!times.includes(time)) removeFrame(time);
      }
      failed = !ready.length;
      firstLoad = false;
    } catch {
      failed = true;
    } finally {
      updateStatus();
    }
    return !failed;
  }

  function setPlaying(value) {
    playing = value;
    if (!asleep) onPlaying(playing);
    tick();
  }

  map.on('moveend', () => {
    const offset = map.latLngToContainerPoint(home).distanceTo(map.getSize().divideBy(2));
    onMoved(map.getZoom() !== HOME_ZOOM || offset > MOVED_PX);
  });

  onPlaying(playing);
  tick();

  return {
    map,
    refresh,
    /** Asleep, it neither animates nor loads anything. Its pictures come back from the browser's cache. */
    sleep(value) {
      if (value === asleep) return;
      asleep = value;
      for (const frame of frames.values()) {
        if (asleep) {
          frame.ready = false;
          frame.layer.remove();
        } else frame.layer.addTo(map);
      }
      if (!asleep) onPlaying(playing);
      tick();
    },
    resume: tick,
    toggle: () => setPlaying(!playing),
    /** Stops on one picture, by default the newest. */
    stopAt(time = readyTimes().at(-1)) {
      if (frames.get(time)?.ready) show(time);
      setPlaying(false);
    },
    center: () => map.getCenter(),
    /** Lets the map zoom in to street level while a spot is being chosen. */
    choosing(on) {
      if (!on && map.getZoom() > MAX_ZOOM) map.setZoom(MAX_ZOOM, { animate: false });
      map.setMaxZoom(on ? STREET_ZOOM : MAX_ZOOM);
    },
    setPlace(next) {
      home = [next.lat, next.lon];
      label.textContent = next.name;
      outline.setLatLng(home);
      marker.setLatLng(home).getTooltip().update();
      map.stop();
      map.setView(home, HOME_ZOOM, { animate: false });
    },
    goHome() {
      map.stop();
      map.setView(home, HOME_ZOOM, { animate: false });
      if (!reducedMotion) setPlaying(true);
    },
    resized: () => map.invalidateSize(),
  };
}
