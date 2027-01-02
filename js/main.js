import { createAlerts, current as mostSevereFirst, expandTop, renderAlerts } from './alerts.js';
import { forgetHome, loadPlace, loadFavorites, saveFavorites, saveHome } from './config.js';
import { oldDataText, onTap, render, setupDetails } from './details.js';
import { createWeather } from './nws.js';
import { connection, watchConnection } from './online.js';
import { setupPlaces } from './places.js';
import { createRadar } from './radar.js';
import { setupTimeline } from './timeline.js';
import { setupUpdates } from './update.js';
import { PHONE_NAME, setupVisits } from './visit.js';
import { welcome } from './welcome.js';
import { createWind } from './wind.js';

const RADAR_MS = 5 * 60_000;
const CONDITIONS_MS = 10 * 60_000;
const ALERTS_MS = 2 * 60_000;
const SETTLE_MS = 4000; // time to refresh after a return before calling anything old
const FORECAST_MS = 30 * 60_000;
const TIDES_MS = 12 * 60 * 60_000;
const RETRY_MS = 30_000;
const BACK_TO_RADAR_MS = 10 * 60_000; // away for longer than this, the app opens on the radar again
const $ = id => document.getElementById(id);

// A setup link opened while the app is already open only changes the hash.
addEventListener('hashchange', () => location.reload());

setupUpdates(() => Boolean(document.querySelector('dialog[open], .adding, .visiting')));
$('boot').hidden = true;
const { place, badLink } = loadPlace();
if (place) start(place);
else welcome(badLink);

/**
 * Runs `load` at each interval, sooner after a failure, and only while the app is visible
 * and `isActive()`. Returns a function that loads now if a load is due; its `now()` loads
 * in any case, and resolves true if that worked.
 */
function keepFresh(load, interval, isActive = () => true) {
  let timer = 0;
  let due = 0;
  let running = null;
  let again = false; // the internet came back during a load that may still fail
  async function once() {
    const ok = await load();
    const delay = ok ? interval : again ? 0 : RETRY_MS;
    running = null;
    again = false;
    due = Date.now() + delay;
    timer = setTimeout(run, delay);
    return ok;
  }
  function run() {
    clearTimeout(timer);
    if (!document.hidden && !running && isActive()) running = once();
    return running;
  }
  const check = () => { if (Date.now() >= due) run(); };
  check.now = run;
  document.addEventListener('visibilitychange', check);
  addEventListener('reconnected', () => {
    again = Boolean(running);
    run();
  });
  check();
  return check;
}

function start(home) {
  $('app').hidden = false;
  $('details').hidden = false;

  const places = [home, ...loadFavorites()];
  let current = 0; // always opens at home
  let visited = null; // a place that isn't saved, shown instead
  const viewing = () => visited ?? places[current];
  const arrows = document.querySelectorAll('.arrow'); // on the location bar and on the forecast
  const forecasts = new Map(); // place -> { weather, alerts, checks }, so going back is instant
  let settled = false;

  function forecastFor(place) {
    if (!forecasts.has(place)) {
      const isActive = () => viewing() === place;
      const weather = createWeather(place, data => {
        if (place === visited) settleVisit(place, data);
        else if (place === home && home.name === PHONE_NAME) settleHome(data);
        if (isActive()) {
          render(data);
          wind.relabel();
        }
        showNotices();
      });
      const alerts = createAlerts(place, showNotices);
      const entry = { weather, alerts, checks: [] };
      forecasts.set(place, entry);
      entry.checks.push(
        keepFresh(alerts.refresh, ALERTS_MS, () => isActive() || place === home), // home's always count
        keepFresh(weather.refreshConditions, CONDITIONS_MS, isActive),
        keepFresh(weather.refreshForecast, FORECAST_MS, isActive),
        keepFresh(weather.refreshTides, TIDES_MS, isActive),
      );
    }
    return forecasts.get(place);
  }

  /** Alerts for the place being viewed, and always for home; then anything that isn't working. */
  function showNotices() {
    const now = Date.now();
    const viewed = viewing();
    const watched = [...new Set([home, viewed])].filter(p => forecasts.has(p));
    const states = watched.map(p => ({ place: p, ...forecasts.get(p).alerts.state(now) }));
    const byId = new Map(); // one alert can cover both places
    for (const { place, list } of states) {
      for (const alert of list) {
        if (!byId.has(alert.id)) byId.set(alert.id, { alert, place: viewed === home ? '' : place.name, timeZone: forecasts.get(place).weather.data.timeZone });
      }
    }
    const order = mostSevereFirst([...byId.values()].map(i => i.alert), now);
    renderAlerts(order.map(alert => byId.get(alert.id)), now);

    const { data } = forecasts.get(viewed).weather;
    const text = [
      connection.isOnline() ? '' : 'No internet connection',
      connection.isOnline() && states.some(s => s.unavailable) ? 'Alerts unavailable' : '',
      settled || data.failed.forecast ? oldDataText(data, now) : '',
    ].filter(Boolean).join('. ');
    if ($('notice').textContent !== text) $('notice').textContent = text;
    $('notice').hidden = !text;
  }

  let settling = 0;
  function settle() {
    clearTimeout(settling);
    settled = false;
    settling = setTimeout(() => { settled = true; showNotices(); }, SETTLE_MS);
  }

  /** The saved place one step away. A visited place counts as the one after the last. */
  const neighbor = by => (visited ? (by > 0 ? 0 : places.length - 1) : (current + by + places.length) % places.length);

  function showPlace() {
    const place = viewing();
    wind.setPlace(place);
    $('bar-name').textContent = $('details-name').textContent = place.name;
    for (const arrow of arrows) {
      const forward = arrow.classList.contains('next');
      arrow.hidden = places.length < 2;
      arrow.ariaLabel = `${forward ? 'Next' : 'Previous'} place, ${places[neighbor(forward ? 1 : -1)].name}`;
    }
    // One dot per place; the first is home, and a visited one comes last
    for (const row of document.querySelectorAll('.place-dots')) {
      row.replaceChildren(...places.length < 2 ? [] : [...places, ...visited ? [visited] : []].map(dotted => {
        const dot = document.createElement('i');
        if (dotted === place) dot.className = 'here';
        return dot;
      }));
    }
    $('chart-scroll').scrollLeft = $('hours').scrollLeft = $('tide-scroll').scrollLeft = 0;
    const { weather, checks } = forecastFor(place);
    render(weather.data);
    showNotices();
    checks.forEach(check => check());
  }

  function setVisited(place) {
    if (visited) forecasts.delete(visited);
    visited = place;
    $('app').classList.toggle('visiting', Boolean(place));
    $('home').textContent = place ? 'Home' : '';
    $('home').ariaLabel = $('home').title = place ? 'Home' : 'Recenter';
    $('home').classList.toggle('round', !place);
  }

  /** Once the weather service knows the spot: its town's name, or that it has no forecast there. */
  function settleVisit(place, { town, nowhere }) {
    if (nowhere) {
      select(current);
      visits.note('There is no forecast for that spot.');
    } else if (town && place.name !== town) {
      place.name = $('bar-name').textContent = $('details-name').textContent = town;
      radar.rename(town);
    }
  }

  /** The same for a home that came from the phone's location. */
  function settleHome({ town, nowhere }) {
    if (nowhere) {
      forgetHome(); // the next opening asks again
      visits.note('There is no forecast for your location. You can add a town with the Places button.');
    } else if (town) {
      home.name = town;
      saveHome(home);
      if (viewing() === home) {
        $('bar-name').textContent = $('details-name').textContent = town;
        radar.rename(town);
      }
    }
  }

  function select(i) {
    visits.cancel();
    setVisited(null);
    current = i;
    radar.setPlace(places[current]);
    showPlace();
  }

  function step(by) {
    if (visited || places.length > 1) select(neighbor(by));
  }

  const zoneOf = () => forecasts.get(viewing())?.weather.data.timeZone;
  function showStatus(text) {
    $('radar-status').classList.toggle('predicted', text === 'Predicted');
    if ($('radar-status').textContent !== text) $('radar-status').textContent = text;
    $('radar-status').hidden = !text;
  }
  function showPlaying(playing) {
    $('play').ariaLabel = $('play').title = playing ? 'Pause' : 'Play';
    $('play').classList.toggle('paused', !playing);
  }
  const drawTimeline = setupTimeline(time => radar.stopAt(time));
  const radar = createRadar(home, {
    onFrame: frame => drawTimeline(frame, zoneOf()),
    onStatus: showStatus,
    onPlaying: showPlaying,
    onKinds: ({ snow, ice }) => {
      $('legend').classList.toggle('frozen', snow || ice);
      $('key-snow').hidden = !snow;
      $('key-ice').hidden = !ice;
    },
    onMoved: moved => { $('home').classList.toggle('needed', moved); },
    onFar: far => { $('here').hidden = $('crosshair').hidden = !far; },
  });

  // Rain or wind: one map, and the same controls for both
  const wind = createWind(radar.map, { onStatus: showStatus, onPlaying: showPlaying, timeZone: zoneOf });
  let checkRadar = () => {};
  function showWind(on) {
    if (on === wind.isOn()) return;
    $('app').classList.toggle('windy', on);
    $('wind').ariaLabel = $('wind').title = on ? 'Show rain' : 'Show wind';
    showStatus('');
    if (on) {
      radar.sleep(true);
      wind.show(true);
    } else {
      wind.show(false);
      radar.sleep(false);
      checkRadar();
    }
  }
  $('wind').addEventListener('click', () => showWind(!wind.isOn()));

  $('play').addEventListener('click', () => (wind.isOn() ? wind : radar).toggle());
  $('now').addEventListener('click', () => (wind.isOn() ? wind.goToNow() : radar.stopAt()));
  $('home').addEventListener('click', () => {
    visits.cancel();
    if (visited) select(0);
    radar.goHome();
  });
  $('here').hidden = true;
  const visits = setupVisits({
    mapCenter: radar.center,
    visit(place, spot) {
      setVisited(place);
      radar.setPlace(place, { spot, stay: !spot });
      showPlace();
    },
  });
  new ResizeObserver(radar.resized).observe($('map'));

  for (const arrow of arrows) onTap(arrow, () => step(arrow.classList.contains('next') ? 1 : -1));
  const details = setupDetails(step, async () => {
    // Not the tides, which stay right for days
    const results = await Promise.all(forecastFor(viewing()).checks.slice(0, 3).map(check => check.now()));
    return results.every(ok => ok !== false);
  });
  onTap($('alert-banner'), () => { details.show(); expandTop(); });
  setupPlaces({
    places: () => places,
    current: () => (visited ? -1 : current),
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
      if (visited) current = Math.max(0, places.indexOf(viewed));
      else if (places.includes(viewed)) {
        current = places.indexOf(viewed);
        showPlace();
      } else select(0);
    },
    mapCenter: radar.center,
    choosing(on) {
      visits.cancel();
      if (on) showWind(false);
      radar.choosing(on);
    },
    recenter: radar.goHome,
  });
  showPlace();

  let left = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { left = Date.now(); return; }
    if (Date.now() - left > BACK_TO_RADAR_MS) {
      showWind(false);
      if (visited) select(0);
    }
    radar.resume();
    render(forecastFor(viewing()).weather.data);
    settle();
    showNotices();
  });
  watchConnection(online => {
    showNotices();
    if (online) dispatchEvent(new Event('reconnected'));
  });
  setInterval(() => { if (!document.hidden) showNotices(); }, 60_000); // alerts end, data grows old
  settle();

  checkRadar = keepFresh(radar.refresh, RADAR_MS, () => !wind.isOn());
}
