import { connection } from './online.js';

const RETRY_DELAYS = [2000, 6000];

export const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

/** Fetches JSON, by default retrying twice with increasing delays, unless `isFinal` says that an error won't pass. */
export async function getJson(url, retries = RETRY_DELAYS.length, timeout = 25_000, isFinal = () => false) {
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetch(url, { cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(timeout) })
        .catch(error => { connection.check(); throw error; });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return await response.json();
    } catch (error) {
      if (attempt >= retries || isFinal(error)) throw error;
      await wait(RETRY_DELAYS[attempt]);
    }
  }
}
