import { loadPlace, loadFavorites, saveFavorites } from './config.js';
import { onTap, render, setupDetails } from './details.js';
import { createWeather } from './nws.js';
import { setupPlaces } from './places.js';
import { createRadar } from './radar.js';
import { setupUpdates } from './update.js';

const RADAR_MS = 5 * 60_000;
const CONDITIONS_MS = 10 * 60_000;
const FORECAST_MS = 30 * 60_000;
const RETRY_MS = 30_000;
const $ = id => document.getElementById(id);

// A setup link opened while the app is already open only changes the hash.
addEventListener('hashchange', () => location.reload());

setupUpdates(() => Boolean(document.querySelector('dialog[open], .adding')));
$('boot').hidden = true;
const { place, badLink } = loadPlace();
if (place) start(place);
else {
  if (badLink) $('setup-message').textContent = 'That setup link did not work. Please ask for a new one.';
  $('setup').hidden = false;
}

/**
 * Runs `load` at each interval, sooner after a failure, and only while the app is visible
 * and `isActive()`. Returns a function that loads now if a load is due.
 */
function keepFresh(load, interval, isActive = () => true) {
  let timer = 0;
  let due = 0;
  let running = false;
  async function run() {
    clearTimeout(timer);
    if (document.hidden || running || !isActive()) return;
    running = true;
    const delay = await load() ? interval : RETRY_MS;
    running = false;
    due = Date.now() + delay;
    timer = setTimeout(run, delay);
  }
  const check = () => { if (Date.now() >= due) run(); };
  document.addEventListener('visibilitychange', check);
  check();
  return check;
}

function start(home) {
  $('app').hidden = false;
  $('details').hidden = false;

  const places = [home, ...loadFavorites()];
  let current = 0; // always opens at home
  const arrows = document.querySelectorAll('.arrow'); // on the location bar and on the forecast
  const forecasts = new Map(); // place -> { weather, checks }, so going back is instant

  function forecastFor(place) {
    if (!forecasts.has(place)) {
      const isActive = () => places[current] === place;
      const weather = createWeather(place, data => { if (isActive()) render(data); });
      const entry = { weather, checks: [] };
      forecasts.set(place, entry);
      entry.checks.push(
        keepFresh(weather.refreshConditions, CONDITIONS_MS, isActive),
        keepFresh(weather.refreshForecast, FORECAST_MS, isActive),
      );
    }
    return forecasts.get(place);
  }

  function showPlace() {
    const place = places[current];
    $('bar-name').textContent = $('details-name').textContent = place.name;
    for (const arrow of arrows) {
      const forward = arrow.classList.contains('next');
      arrow.hidden = places.length < 2;
      arrow.ariaLabel = forward ? `Next place, ${places[(current + 1) % places.length].name}`
        : `Previous place, ${places.at(current - 1).name}`;
    }
    $('chart-scroll').scrollLeft = $('hours').scrollLeft = 0;
    const { weather, checks } = forecastFor(place);
    render(weather.data);
    checks.forEach(check => check());
  }

  function select(i) {
    current = i;
    radar.setPlace(places[current]);
    showPlace();
  }

  function step(by) {
    if (places.length > 1) select((current + by + places.length) % places.length);
  }

  const radar = createRadar(home, {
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

  for (const arrow of arrows) onTap(arrow, () => step(arrow.classList.contains('next') ? 1 : -1));
  setupDetails(step);
  setupPlaces({
    places: () => places,
    current: () => current,
    select,
    add(place) {
      places.push(place);
      saveFavorites(places.slice(1));
      select(places.length - 1);
    },
    remove(i) {
      const viewed = places[current];
      forecasts.delete(places[i]);
      places.splice(i, 1);
      saveFavorites(places.slice(1));
      if (places.includes(viewed)) {
        current = places.indexOf(viewed);
        showPlace();
      } else select(0);
    },
    mapCenter: radar.center,
    choosing: radar.choosing,
    recenter: radar.goHome,
  });
  showPlace();

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    radar.resume();
    render(forecastFor(places[current]).weather.data);
  });

  keepFresh(radar.refresh, RADAR_MS);
}
