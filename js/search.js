// Finding a town by its name or ZIP code.
import { makePlace } from './config.js';
import { getJson } from './net.js';

const SHOWN = 6;
const PAUSE_MS = 500; // after the last letter
const STATES = ' AL AZ AR CA CO CT DE DC FL GA ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY ';
const $ = id => document.getElementById(id);

/** What to ask for, or '' if there is too little: the service wants a comma before a state. */
export function cleanQuery(text) {
  const words = text.trim().replace(/\s+/g, ' ');
  if (words.length < 3) return '';
  const [, town, state] = words.match(/^(.+?),? ([a-z]{2})$/i) ?? [];
  return town && STATES.includes(` ${state.toUpperCase()} `) ? `${town}, ${state.toUpperCase()}` : words;
}

/** Towns only, on the radar's map, as { place, detail }; the county is added where two would read the same. */
export function parseTowns(json) {
  const towns = (json.results ?? []).filter(r => r.feature_code?.startsWith('PPL'))
    .map(r => ({ place: makePlace(r.latitude, r.longitude, r.name), state: r.admin1 ?? '', county: r.admin2 ?? '' }))
    .filter(t => t.place).slice(0, SHOWN);
  const same = (a, b) => a.place.name === b.place.name && a.state === b.state;
  return towns.map(t => ({ place: t.place, detail: [towns.filter(o => same(o, t)).length > 1 ? t.county : '', t.state].filter(Boolean).join(', ') }));
}

async function findTowns(query) {
  return parseTowns(await getJson(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query)}&count=40&language=en&format=json&countryCode=US`, 0, 10_000));
}

/** Returns a function that opens the search. `onPick` gets the chosen place; `onMap`, if given, is called to choose on the map instead. */
export function setupSearch({ onPick, onMap }) {
  const dialog = $('search-dialog');
  const input = $('search-text');
  let timer = 0;
  let asked = 0; // only the newest answer counts
  let query = '';
  const orMap = onMap ? ', or use the map' : '';
  $('search-map').hidden = !onMap;

  function say(text) {
    $('search-status').textContent = text;
    $('search-status').hidden = !text;
  }

  async function search() {
    clearTimeout(timer);
    const next = cleanQuery(input.value);
    if (next === query) return;
    query = next;
    const mine = ++asked;
    if (!query) {
      $('search-results').replaceChildren();
      say('');
      return;
    }
    say('Searching…');
    let towns = [];
    let failed = false;
    try { towns = await findTowns(query); } catch { failed = true; }
    if (mine !== asked) return;
    if (failed) query = ''; // the same words may be tried again
    say(failed ? `Search isn’t working right now. Try again${orMap}.` : towns.length ? '' : `No town found. Check the spelling${orMap}.`);
    $('search-results').replaceChildren(...towns.map(({ place, detail }) => {
      const item = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'btn go';
      const state = document.createElement('small');
      state.textContent = detail;
      button.append(place.name, ' ', state);
      button.addEventListener('click', () => { dialog.close(); onPick(place); });
      item.append(button);
      return item;
    }));
  }

  input.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(search, PAUSE_MS);
  });
  $('search-form').addEventListener('submit', event => {
    event.preventDefault();
    input.blur(); // puts the keyboard away, so the results can be seen
    search();
  });
  $('search-cancel').addEventListener('click', () => dialog.close());
  $('search-map').addEventListener('click', () => { dialog.close(); onMap(); });
  dialog.addEventListener('close', () => { clearTimeout(timer); asked++; });

  return () => {
    input.value = query = '';
    $('search-results').replaceChildren();
    say('');
    dialog.showModal();
  };
}
