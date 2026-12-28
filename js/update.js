// Picks up new versions of the app by itself, since an installed app has no reload button.
const RUNNING = new URL(import.meta.url).searchParams.get('v'); // put there by tools/stamp.mjs
const TRIED_KEY = 'simple-radar-update-tried';
const TIMEOUT = 15_000;

export const versionIn = html => html.match(/js\/main\.js\?v=(\w+)/)?.[1] ?? null;

/** Fetches the page itself past every cache, which also freshens the copy a reload will use. */
async function fetchVersion() {
  const response = await fetch(location.pathname + location.search, { cache: 'reload', signal: AbortSignal.timeout(TIMEOUT) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return versionIn(await response.text());
}

/** Checks at startup and on every return to the app; `isBusy` puts an update off until next time. */
export function setupUpdates(isBusy) {
  async function check() {
    if (document.hidden || !RUNNING) return;
    try {
      const version = await fetchVersion();
      // Once per version, so that a confused server can't cause endless reloading
      if (!version || version === RUNNING || version === sessionStorage.getItem(TRIED_KEY) || document.hidden || isBusy()) return;
      sessionStorage.setItem(TRIED_KEY, version);
      location.reload();
    } catch { /* offline; the running version carries on */ }
  }
  check();
  document.addEventListener('visibilitychange', check);

  // By hand, for testing. It reloads only once the server answers, so being offline does no harm.
  const button = document.getElementById('refresh');
  const label = `Refresh the app (version ${RUNNING?.slice(0, 4) ?? 'local'})`;
  button.textContent = label;
  button.addEventListener('click', async () => {
    button.textContent = 'Refreshing…';
    try {
      await fetchVersion();
      location.reload();
    } catch {
      button.textContent = 'No answer. Try again later.';
      setTimeout(() => { button.textContent = label; }, 4000);
    }
  });
}
