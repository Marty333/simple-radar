// The first opening without a saved home: the town at the phone's location becomes home if that's right, or one chosen by name.
import { saveHome } from './config.js';
import { nearestTown } from './nws.js';
import { setupSearch } from './search.js';
import { findPhone, roughPlace } from './visit.js';

const $ = id => document.getElementById(id);

export function welcome(badLink) {
  let asked = 0; // only the newest try counts
  let found = null; // waiting for a yes

  function open(place) {
    saveHome(place);
    location.reload();
  }

  /** `button` is 'yes', 'locate' or nothing; choosing a town is always possible. */
  function say(text, button) {
    $('setup-message').textContent = text;
    $('setup-yes').hidden = button !== 'yes';
    $('setup-locate').hidden = button !== 'locate';
  }

  async function locate() {
    const mine = ++asked;
    say('Finding your location… If your phone asks, please allow it.');
    try {
      const [lat, lon] = await findPhone();
      if (mine !== asked) return;
      const spot = roughPlace(lat, lon, 'My location');
      if (!spot) {
        say('This app only covers the lower 48 states. You can choose a town there.', 'locate');
        return;
      }
      say('Finding the nearest town…');
      const town = await nearestTown(spot.lat, spot.lon).catch(() => '');
      if (mine !== asked) return;
      // Computers have no GPS and can be an hour's drive off, so ask
      found = town && { ...spot, name: town };
      if (found) say(`Are you near ${town}?`, 'yes');
      else say('The nearest town can’t be found right now. Try again, or choose your town.', 'locate');
    } catch (error) {
      if (mine !== asked) return;
      say(error.code === 1
        ? 'Location is turned off for this app. Choose your town instead, or allow location in the phone’s settings.'
        : 'Your location can’t be found right now. Try again, or choose your town.', 'locate');
    }
  }

  const openSearch = setupSearch({ onPick: open });
  $('search-title').textContent = 'Choose your town';
  $('setup-yes').addEventListener('click', () => open(found));
  $('setup-locate').addEventListener('click', locate);
  $('setup-search').addEventListener('click', () => {
    asked++; // don't switch pages while someone is typing
    say('Use your location, or choose your town.', 'locate');
    openSearch();
  });
  $('setup').hidden = false;
  if (badLink) say('That link did not work. Use your location, or choose your town.', 'locate');
  else locate();
}
