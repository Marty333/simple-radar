const RETRY_DELAYS = [2000, 6000];

export const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

/** Fetches JSON, by default retrying twice with increasing delays. */
export async function getJson(url, retries = RETRY_DELAYS.length) {
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetch(url,
        { cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(25_000) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return await response.json();
    } catch (error) {
      if (attempt >= retries) throw error;
      await wait(RETRY_DELAYS[attempt]);
    }
  }
}
