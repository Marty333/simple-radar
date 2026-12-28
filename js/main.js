import { loadPlace } from './config.js';
import { render, setupDetails } from './details.js';
import { createWeather } from './nws.js';
import { createRadar } from './radar.js';

const RADAR_MS = 5 * 60_000;
const CONDITIONS_MS = 10 * 60_000;
const FORECAST_MS = 30 * 60_000;
const RETRY_MS = 30_000;
const $ = id => document.getElementById(id);

// A setup link opened while the app is already open only changes the hash.
addEventListener('hashchange', () => location.reload());

$('boot').hidden = true;
const { place, badLink } = loadPlace();
if (place) start(place);
else {
  if (badLink) $('setup-message').textContent = 'That setup link did not work. Please ask for a new one.';
  $('setup').hidden = false;
}

/** Runs `load` now and at each interval, sooner after a failure, and only while visible. */
function keepFresh(load, interval) {
  let timer = 0;
  let due = 0;
  let running = false;
  async function run() {
    clearTimeout(timer);
    if (document.hidden || running) return;
    running = true;
    const delay = await load() ? interval : RETRY_MS;
    running = false;
    due = Date.now() + delay;
    timer = setTimeout(run, delay);
  }
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && Date.now() >= due) run();
  });
  run();
}

function start(place) {
  $('app').hidden = false;
  $('details').hidden = false;
  $('bar-name').textContent = $('details-name').textContent = place.name;

  const weather = createWeather(place, render);
  render(weather.data);
  setupDetails();

  const radar = createRadar(place, {
    onFrame: text => { $('age').textContent = text; },
    onStatus: text => {
      if ($('radar-status').textContent !== text) $('radar-status').textContent = text;
      $('radar-status').hidden = !text;
    },
    onPlaying: playing => {
      $('play').textContent = playing ? 'Pause' : 'Play';
      $('play').classList.toggle('paused', !playing);
    },
    onMoved: moved => { $('home').classList.toggle('needed', moved); },
  });

  $('play').addEventListener('click', radar.toggle);
  $('home').addEventListener('click', radar.goHome);
  new ResizeObserver(radar.resized).observe($('map'));

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    radar.resume();
    render(weather.data);
  });

  keepFresh(radar.refresh, RADAR_MS);
  keepFresh(weather.refreshConditions, CONDITIONS_MS);
  keepFresh(weather.refreshForecast, FORECAST_MS);
}
