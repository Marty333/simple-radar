// Pulling the forecast page down from its top fetches fresh weather, as in many other apps.
import { wait } from './net.js';

const START_PX = 6;
const PULL_PX = 64; // from here on, letting go refreshes
const GIVE = 0.5; // the page moves half as far as the finger
const LONGEST_MS = 20_000;

/** `refresh()` resolves true, or false if something failed. */
export function setupPull({ page, scroller, header, strip, refresh }) {
  let start = null; // where the finger came down, if a pull may begin there
  let depth = 0;
  let pulling = false;
  let busy = false;

  function open(px, text) {
    strip.classList.toggle('pulling', pulling);
    strip.style.height = `${px}px`;
    if (text !== undefined && strip.textContent !== text) strip.textContent = text;
  }

  async function run() {
    busy = true;
    open(PULL_PX * 0.75, 'Refreshing…');
    const late = wait(LONGEST_MS).then(() => false);
    const [ok] = await Promise.all([Promise.race([refresh(), late]), wait(500)]); // long enough to be seen
    open(PULL_PX * 0.75, ok ? 'Up to date' : 'Couldn’t refresh. Still trying.');
    await wait(ok ? 1000 : 3000);
    open(0, '');
    busy = false;
  }

  page.addEventListener('touchstart', event => {
    const inside = scroller.contains(event.target) || header.contains(event.target);
    start = !busy && inside && event.touches.length === 1 && scroller.scrollTop <= 0
      ? { x: event.touches[0].clientX, y: event.touches[0].clientY } : null;
  }, { passive: true });

  page.addEventListener('touchmove', event => {
    if (!start) return;
    const dy = event.touches[0].clientY - start.y;
    const dx = event.touches[0].clientX - start.x;
    if (!pulling) {
      if (event.touches.length > 1 || dy < 0 || Math.abs(dx) > Math.abs(dy)) start = null; // scrolling or changing place
      else if (dy >= START_PX) pulling = true;
      if (!start) return;
    }
    if (event.cancelable) event.preventDefault(); // else the browser takes over to scroll
    depth = Math.max(0, dy) * GIVE;
    open(Math.min(depth, PULL_PX * 1.4), depth >= PULL_PX ? 'Let go to refresh' : 'Pull down to refresh');
  }, { passive: false });

  const finish = event => {
    if (!pulling) return;
    pulling = false;
    start = null;
    if (event.type === 'touchend' && depth >= PULL_PX) run();
    else open(0, '');
  };
  page.addEventListener('touchend', finish);
  page.addEventListener('touchcancel', finish);
}
