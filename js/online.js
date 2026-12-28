// Whether the internet can really be reached. Phones can go on claiming to be online when
// nothing gets through, so after a failed request this asks the app's own site for a tiny file.
const RECHECK_MS = 5000;
const TIMEOUT = 8000;

async function reachable() {
  if (!navigator.onLine) return false; // a phone that says it's offline can be believed
  try {
    await fetch('manifest.webmanifest', { method: 'HEAD', cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT) });
    return true; // any answer will do
  } catch {
    return false;
  }
}

export function createConnection(probe, recheck = RECHECK_MS) {
  let online = true;
  let checking = false;
  let timer = 0;
  let listener = null; // nothing is checked until someone is listening

  async function check() {
    if (checking || !listener) return;
    clearTimeout(timer);
    checking = true;
    const now = await probe();
    checking = false;
    if (!now) timer = setTimeout(() => { if (!globalThis.document?.hidden) check(); }, recheck);
    if (now === online) return;
    online = now;
    listener(online);
  }

  return {
    isOnline: () => online,
    /** Call when a request got no answer, or when the connection may have changed. */
    check,
    listen(onChange) { listener = onChange; },
  };
}

export const connection = createConnection(reachable);

/** Calls `onChange(online)` whenever the internet is lost or comes back. */
export function watchConnection(onChange) {
  connection.listen(onChange);
  addEventListener('online', connection.check);
  addEventListener('offline', connection.check);
  navigator.connection?.addEventListener?.('change', connection.check);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) connection.check(); });
  connection.check();
}
