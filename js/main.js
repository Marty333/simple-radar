import { loadPlace } from './config.js';
import { createRadar } from './radar.js';

const REFRESH_MS = 5 * 60_000;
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

function start(place) {
  $('app').hidden = false;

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
  });

  $('play').addEventListener('click', radar.toggle);
  $('home').addEventListener('click', radar.goHome);
  new ResizeObserver(radar.resized).observe($('map'));

  let timer = 0;
  let due = 0;
  async function refresh() {
    clearTimeout(timer);
    if (document.hidden) return;
    const ok = await radar.refresh();
    if (ok === undefined) return; // another refresh is already running
    const delay = ok ? REFRESH_MS : RETRY_MS;
    due = Date.now() + delay;
    clearTimeout(timer);
    timer = setTimeout(refresh, delay);
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    radar.resume();
    if (Date.now() >= due) refresh();
  });
  refresh();
}
