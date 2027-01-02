// Looking at a place without saving it: where the phone is, or the middle of the map.
import { makePlace } from './config.js';

const NOTE_MS = 7000;
const $ = id => document.getElementById(id);

const GOOD_METERS = 1000;
const POOR_METERS = 10_000; // worse than this could name the wrong town
const FRESH_MS = 60_000;
const SEARCH_MS = 20_000;
const ASK_MS = 120_000; // while the phone asks for permission

/** What the phone's location is called until its town is known. */
export const PHONE_NAME = 'My location';

/** Whether a position is recent and exact enough to use at once, or only for want of a better one. */
export function judgePosition({ coords, timestamp }, now) {
  if (now - timestamp > FRESH_MS || coords.accuracy > POOR_METERS) return 'no';
  return coords.accuracy <= GOOD_METERS ? 'good' : 'poor';
}

/**
 * The phone's own location. Rejects with code 1 if that isn't allowed. The first answers can be
 * rough guesses from cell towers, or left over from hours ago, so this keeps listening for a good one.
 */
export function findPhone() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error('No location'));
      return;
    }
    let best = null;
    let ended = false;
    const stop = () => {
      ended = true;
      clearTimeout(timer);
      navigator.geolocation.clearWatch(watch);
    };
    const use = ({ coords }) => resolve([coords.latitude, coords.longitude]);
    const giveUp = () => {
      stop();
      if (best) use(best);
      else reject(new Error('No position'));
    };
    let timer = setTimeout(giveUp, ASK_MS);
    const hurry = () => { // the search itself only starts with permission
      if (ended) return;
      clearTimeout(timer);
      timer = setTimeout(giveUp, SEARCH_MS);
    };
    Promise.resolve(navigator.permissions?.query({ name: 'geolocation' })).then(permission => {
      if (permission?.state === 'prompt') permission.addEventListener('change', hurry, { once: true });
      else hurry();
    }, hurry);
    const watch = navigator.geolocation.watchPosition(position => {
      const verdict = judgePosition(position, Date.now());
      if (verdict === 'good') {
        stop();
        use(position);
      } else if (verdict === 'poor' && !(best?.coords.accuracy < position.coords.accuracy)) best = position;
    }, error => {
      if (error.code !== 1) return; // it may still find one
      stop();
      reject(error);
    }, { enableHighAccuracy: true, maximumAge: 0 });
  });
}

/** The place to ask the weather for. Rounded to about half a mile, so that nobody is told exactly where the phone is. */
export const roughPlace = (lat, lon, name) => makePlace(Math.round(lat * 100) / 100, Math.round(lon * 100) / 100, name);

/**
 * `mapCenter()` gives { lat, lng }. `visit(place, spot)` shows the place; spot is the phone's exact location,
 * or null for a place chosen on the map. The town's name comes later, with the weather.
 * Returns { note(text), cancel() }; cancel drops a search still under way.
 */
export function setupVisits({ mapCenter, visit }) {
  let asked = 0;
  let timer = 0;

  function note(text, lasting = false) {
    clearTimeout(timer);
    $('map-note').textContent = text;
    $('map-note').hidden = !text;
    if (text && !lasting) timer = setTimeout(() => note(''), NOTE_MS);
  }

  function show(lat, lon, isPhone) {
    const place = isPhone ? roughPlace(lat, lon, PHONE_NAME) : makePlace(lat, lon, 'This spot');
    note(place ? '' : isPhone ? 'This app only covers the lower 48 states.' : 'Please choose a spot in the lower 48 states.');
    if (place) visit(place, isPhone ? [lat, lon] : null);
  }

  $('locate').addEventListener('click', async () => {
    const mine = ++asked;
    note('Finding your location…', true);
    try {
      const [lat, lon] = await findPhone();
      if (mine === asked) show(lat, lon, true);
    } catch (error) {
      if (mine !== asked) return;
      note(error.code === 1 ? 'Location is turned off for this app. You can allow it in the phone’s settings.' : 'Your location can’t be found right now. Please try again.');
    }
  });

  $('here').addEventListener('click', () => {
    asked++;
    const { lat, lng } = mapCenter();
    show(lat, lng, false);
  });

  return { note, cancel() { asked++; note(''); } };
}
