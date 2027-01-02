// The first opening without a saved home: the phone's location becomes home, or a town chosen by name.
import { saveHome } from './config.js';
import { setupSearch } from './search.js';
import { findPhone, PHONE_NAME, roughPlace } from './visit.js';

const $ = id => document.getElementById(id);

export function welcome(badLink) {
  let asked = 0; // only the newest try counts

  function open(place) {
    saveHome(place);
    location.reload();
  }

  function say(text, canLocate) {
    $('setup-message').textContent = text;
    $('setup-locate').hidden = !canLocate;
  }

  async function locate() {
    const mine = ++asked;
    say('Finding your location… If your phone asks, please allow it.', false);
    try {
      const [lat, lon] = await findPhone();
      if (mine !== asked) return;
      const place = roughPlace(lat, lon, PHONE_NAME); // the weather service names the town later
      if (place) open(place);
      else say('This app only covers the lower 48 states. You can choose a town there.', true);
    } catch (error) {
      if (mine !== asked) return;
      say(error.code === 1
        ? 'Location is turned off for this app. Choose your town instead, or allow location in the phone’s settings.'
        : 'Your location can’t be found right now. Try again, or choose your town.', true);
    }
  }

  const openSearch = setupSearch({ onPick: open });
  $('search-title').textContent = 'Choose your town';
  $('setup-locate').addEventListener('click', locate);
  $('setup-search').addEventListener('click', () => {
    asked++; // don't switch pages while someone is typing
    say('Use your location, or choose your town.', true);
    openSearch();
  });
  $('setup').hidden = false;
  if (badLink) say('That link did not work. Use your location, or choose your town.', true);
  else locate();
}
