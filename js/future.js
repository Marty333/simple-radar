// The predicted radar: NOAA's HRRR model, for the next hours. Also what falls where, for coloring the real radar.
// Everything covers the whole country, so asking for it tells NOAA nothing about the place.
import { wait } from './net.js';

const HOUR = 3_600_000;
const HOURS_AHEAD = 6;
const SOONEST = 15 * 60_000; // before that, the radar itself is a better guide
const RUNS_TO_TRY = 3;
const NEW_AFTER = HOUR; // a newer run is out by then
const RETRY_MS = 15_000;

/** The whole hours to offer, as times. */
export function futureTimes(now) {
  const first = Math.ceil((now + SOONEST) / HOUR) * HOUR;
  return Array.from({ length: HOURS_AHEAD }, (_, i) => first + i * HOUR);
}

/** Runs that may hold a forecast for `time`, newest first; one is complete about an hour after it begins. */
export function runsFor(time, now) {
  const newest = Math.floor(now / HOUR) * HOUR - HOUR;
  return Array.from({ length: RUNS_TO_TRY }, (_, i) => newest - i * HOUR).filter(run => run < time).map(run => ({ run, hour: (time - run) / HOUR }));
}

export function createFuture(onChange) {
  let worker = null;
  let lastId = 0;
  const waiting = new Map(); // id -> [resolve, reject]
  const kept = new Map(); // time -> { forecast, fetched }
  const failed = new Set();
  const loading = new Map(); // time -> promise
  let types = null; // { forecast, time }
  let wanted = null; // the time being looked at
  let retry = 0;

  function ask(job) {
    if (!worker) {
      // Workers don't use the page's import map, so the version is passed along here
      worker = new Worker(new URL(`./grib.js${new URL(import.meta.url).search}`, import.meta.url), { type: 'module' });
      worker.addEventListener('message', ({ data: { id, result, error } }) => {
        const [resolve, reject] = waiting.get(id);
        waiting.delete(id);
        if (error) reject(new Error(error));
        else resolve(result);
      });
      worker.addEventListener('error', () => {
        for (const [, reject] of waiting.values()) reject(new Error('Worker failed'));
        waiting.clear();
        worker = null;
      });
    }
    return new Promise((resolve, reject) => {
      waiting.set(++lastId, [resolve, reject]);
      worker.postMessage({ id: lastId, ...job });
    });
  }

  /** From the newest run that has it. */
  async function fetchFor(time, echoes) {
    let problem;
    for (const { run, hour } of runsFor(time, Date.now())) {
      try {
        return await ask({ run, hour, echoes });
      } catch (error) {
        problem = error;
        if (!/^HTTP 40[34]$/.test(error.message)) break; // only "not there yet" is worth an older run
      }
    }
    throw problem;
  }

  const isFresh = time => kept.has(time) && Date.now() - kept.get(time).fetched < NEW_AFTER;

  function load(time) {
    if (isFresh(time)) return Promise.resolve();
    if (!loading.has(time)) {
      loading.set(time, fetchFor(time, true).then(forecast => {
        kept.set(time, { forecast, fetched: Date.now() });
        failed.delete(time);
      }, () => { failed.add(time); }).finally(() => {
        loading.delete(time);
        onChange();
      }));
    }
    return loading.get(time);
  }

  return {
    /** Loads the hour being looked at first, then the others; tries again while it is missing. */
    async want(time) {
      wanted = time;
      if (time === null) return;
      await load(time);
      if (wanted !== time) return;
      if (!kept.has(time)) {
        await wait(RETRY_MS);
        if (wanted === time && !document.hidden) this.want(time);
        return;
      }
      for (const other of futureTimes(Date.now())) {
        if (wanted === null) return;
        await load(other);
      }
    },
    get: time => kept.get(time)?.forecast ?? null,
    problem: time => failed.has(time) && !kept.has(time),
    /** What is falling where at present, renewed each hour. A failure only means no snow colors. */
    async refreshTypes() {
      clearTimeout(retry);
      const now = Date.now();
      for (const time of kept.keys()) if (time < now) kept.delete(time);
      const time = Math.round(now / HOUR) * HOUR;
      if (types?.time === time) return;
      try {
        types = { time, forecast: await fetchFor(time, false) };
        onChange();
      } catch {
        if (types && now - types.time > 2 * HOUR) types = null;
        retry = setTimeout(() => { if (!document.hidden) this.refreshTypes(); }, RETRY_MS); // the radar's next round is minutes away
      }
    },
    types: () => types?.forecast ?? null,
  };
}
