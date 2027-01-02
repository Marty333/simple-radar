// The Places list, and adding a place by its name or by moving the map under a pin.
import { nearestTown } from './nws.js';
import { makePlace, MAX_FAVORITES } from './config.js';
import { setupSearch } from './search.js';

const $ = id => document.getElementById(id);

/** `app` supplies places(), current() (-1 if none of them is showing), select(i), add(place), remove(i), candidate(), makeHome(place), mapCenter(), choosing(on) and recenter(). */
export function setupPlaces(app) {
  let watcher = null;
  let candidate = null;

  function list() {
    $('places-list').replaceChildren(...app.places().map((place, i) => {
      const item = document.createElement('li');
      const go = document.createElement('button');
      go.type = 'button';
      go.className = 'btn go';
      go.textContent = place.name;
      if (i === app.current()) go.setAttribute('aria-current', 'true');
      go.addEventListener('click', () => { $('places').close(); app.select(i); });
      item.append(go);
      if (i === 0) go.classList.add('is-home');
      if (i > 0) { // the first place is home and always stays
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'btn remove';
        remove.textContent = 'Remove';
        remove.ariaLabel = `Remove ${place.name}`;
        remove.addEventListener('click', () => {
          if (remove.classList.contains('sure')) {
            app.remove(i);
            list();
          } else {
            remove.classList.add('sure');
            remove.textContent = 'Sure?';
            remove.ariaLabel = `Really remove ${place.name}?`;
          }
        });
        item.append(remove);
      }
      return item;
    }));
    candidate = app.candidate();
    $('make-home').hidden = !candidate;
    $('make-home').classList.remove('sure');
    $('make-home').textContent = candidate ? `Make ${candidate.name} my Home` : '';
    $('add-place').disabled = app.places().length > MAX_FAVORITES;
  }

  function setAdding(adding) {
    $('app').classList.toggle('adding', adding);
    app.choosing(adding);
    $('adding-hint').textContent = 'Slide the map under the pin.';
    watcher?.destroy();
    watcher = null;
    if (adding && 'CloseWatcher' in window) { // lets Android's Back cancel
      watcher = new CloseWatcher();
      watcher.onclose = cancel;
    }
  }

  function cancel() {
    setAdding(false);
    app.recenter();
  }

  $('places-button').addEventListener('click', () => { list(); $('places').showModal(); });
  $('make-home').addEventListener('click', () => {
    if ($('make-home').classList.contains('sure')) {
      app.makeHome(candidate);
      return;
    }
    $('make-home').classList.add('sure');
    $('make-home').textContent = `Sure? The app will open on ${candidate.name}.`;
  });
  $('places-close').addEventListener('click', () => $('places').close());
  const openSearch = setupSearch({ onPick: app.add, onMap: () => setAdding(true) });
  $('add-place').addEventListener('click', () => { $('places').close(); openSearch(); });
  $('adding-cancel').addEventListener('click', cancel);

  let lookup = 0;
  $('adding-use').addEventListener('click', async () => {
    const { lat, lng } = app.mapCenter();
    if (!makePlace(lat, lng, 'x')) {
      $('adding-hint').textContent = 'Please choose a place in the lower 48 states.';
      return;
    }
    const input = $('place-name');
    const mine = ++lookup;
    input.value = '';
    input.placeholder = 'Finding the nearest town…';
    $('name-problem').hidden = true;
    $('name-dialog').showModal();
    let town = '';
    try { town = await nearestTown(lat, lng); } catch { /* it can be typed instead */ }
    if (mine !== lookup) return;
    input.placeholder = 'Type a name';
    if (!input.value) input.value = town;
  });

  $('name-cancel').addEventListener('click', () => $('name-dialog').close());
  $('name-dialog').addEventListener('close', () => { lookup++; });
  $('name-form').addEventListener('submit', event => {
    event.preventDefault();
    const { lat, lng } = app.mapCenter();
    const place = makePlace(lat, lng, $('place-name').value);
    if (!place) {
      $('name-problem').hidden = false;
      return;
    }
    $('name-dialog').close();
    setAdding(false);
    app.add(place);
  });
}
