// Looking at a place without saving it: where the phone is, or the middle of the map.
import { makePlace } from './config.js';

const NOTE_MS = 7000;
const $ = id => document.getElementById(id);

/** The phone's own location. Rejects with code 1 if that isn't allowed. */
function findPhone() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) reject(new Error('No location'));
    // A rough fix is quick and plenty for the weather
    else navigator.geolocation.getCurrentPosition(p => resolve([p.coords.latitude, p.coords.longitude]), reject, { timeout: 20_000, maximumAge: 60_000 });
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
    const place = isPhone ? roughPlace(lat, lon, 'My location') : makePlace(lat, lon, 'This spot');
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
