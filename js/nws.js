import { loadOutlook } from './outlook.js';
import { findStation, loadTurns } from './tides.js';
import { localConditions, milesBetween, rainCounts, rainEstimate } from './local.js';
import { getJson } from './net.js';
import { upcoming, precipitationKind, windText } from './summary.js';

const OLD_AFTER = 2 * 60 * 60_000;
const OUTLOOK_MS = 3 * 3_600_000; // new only every few hours
const HOUR = 60 * 60_000;
const PAST_HOURS = 12;
const RAIN_MS = 30 * 60_000;
const STATIONS_TO_TRY = 3;
const SNOW_BELOW = 35; // °F

export const toFahrenheit = celsius => Math.round(celsius * 9 / 5 + 32);

const mph = kmh => (Number.isFinite(kmh) ? kmh * 0.621371 : null);

/** Current conditions, or null when the temperature is missing or over 2 hours old. */
export function parseObservation(json, now) {
  const p = json.properties;
  const time = Date.parse(p.timestamp);
  if (!Number.isFinite(p.temperature?.value) || !(now - time <= OLD_AFTER)) return null;
  return {
    time,
    temperature: toFahrenheit(p.temperature.value),
    text: p.textDescription || '',
    wind: windText(mph(p.windSpeed?.value), p.windDirection?.value),
  };
}

/** Station readings as [{ time, temperature, rain, rainTime, text }]: rain in any unit, and the middle of the period it fell in. */
export function parseReadings(json) {
  return json.features.map(({ properties: p }) => ({
    time: Date.parse(p.timestamp),
    temperature: Number.isFinite(p.temperature?.value) ? toFahrenheit(p.temperature.value) : null,
    rain: p.precipitationLastHour?.value ?? 0,
    rainTime: Date.parse(p.timestamp) - HOUR / 2,
    text: p.textDescription || '',
  }));
}

/**
 * Up to 12 whole hours leading to `end`, oldest first: [{ start, temperature, fell }].
 * `fell` is the kind of precipitation seen, or null. Gaps of one or two hours are bridged;
 * anything before a longer gap is left out rather than guessed.
 * `estimate`, a Map of hour start -> inches, replaces the station's own word on rain.
 */
export function pastHours(readings, end, estimate = null) {
  const slots = [];
  let gap = 0;
  for (let back = 1; back <= PAST_HOURS; back++) {
    const start = end - back * HOUR;
    const within = time => time >= start && time < start + HOUR;
    const middle = r => Math.abs(r.time - start - HOUR / 2);
    const nearest = readings.filter(r => r.temperature !== null && within(r.time)).sort((a, b) => middle(a) - middle(b))[0];
    const said = precipitationKind(readings.filter(r => within(r.time)).map(r => r.text));
    const measured = nearest?.temperature < SNOW_BELOW ? 'Snow' : 'Rain';
    const fell = estimate ? (rainCounts(estimate.get(start)) ? measured : null)
      : said ?? (readings.some(r => r.rain > 0 && within(r.rainTime)) ? measured : null);
    if (!nearest && ++gap > 2) break;
    if (nearest) gap = 0;
    slots.unshift({ start, temperature: nearest?.temperature ?? null, fell });
  }
  while (slots.length && slots[0].temperature === null) slots.shift();
  while (slots.length && slots.at(-1).temperature === null) {
    // Nothing yet for the hour just ended: carry the last reading forward
    const known = slots.findLast(s => s.temperature !== null);
    for (const s of slots.slice(slots.indexOf(known) + 1)) s.temperature = known.temperature;
  }
  slots.forEach((slot, i) => {
    if (slot.temperature !== null) return;
    const next = slots.findIndex((s, k) => k > i && s.temperature !== null);
    const before = slots[i - 1].temperature;
    slot.temperature = Math.round(before + (slots[next].temperature - before) / (next - i + 1));
  });
  return slots;
}

export function parseHours(json) {
  return json.properties.periods.map(p => ({
    start: Date.parse(p.startTime),
    end: Date.parse(p.endTime),
    isDay: p.isDaytime,
    temperature: p.temperature,
    chance: p.probabilityOfPrecipitation?.value ?? null,
    text: p.shortForecast,
    wind: p.windSpeed ? `Wind ${p.windDirection} ${p.windSpeed}`.replace(/\s+/g, ' ') : '',
  }));
}

/** Joins the separate day and night periods into one entry per day. */
export function parseDays(json) {
  const days = [];
  for (const p of json.properties.periods) {
    const chance = p.probabilityOfPrecipitation?.value ?? null;
    const last = days.at(-1);
    if (p.isDaytime) {
      days.push({ name: p.name, high: p.temperature, low: null, chance, text: p.shortForecast, night: null, end: Date.parse(p.endTime) });
    } else if (last && last.low === null) {
      last.low = p.temperature;
      last.night = { chance, text: p.shortForecast };
      last.end = Date.parse(p.endTime);
    } else {
      days.push({ name: p.name, high: null, low: p.temperature, chance, text: p.shortForecast, night: null, end: Date.parse(p.endTime) });
    }
  }
  return days;
}

/** The forecast's word for the sky, unless a rain gauge at the spot knows better. */
function skyText(forecast, raining) {
  const kind = precipitationKind([forecast]);
  if (raining && !kind) return 'Rain';
  if (raining === false && kind === 'Rain') return 'No rain right now';
  return forecast;
}

/** "Measured 2 miles away", or "Measured 26 miles away, at West Point". */
export function sourceText({ station, miles }) {
  const distance = Math.max(1, Math.round(miles));
  return `Measured ${distance} mile${distance === 1 ? '' : 's'} away${station ? `, at ${station}` : ''}`;
}

/** The observation, or the current hour's forecast labeled as such, or null. */
export function currentConditions(observation, hours, now) {
  const hour = upcoming(hours ?? [], now)[0];
  if (observation && now - observation.time <= OLD_AFTER) {
    return { ...observation, text: observation.text || skyText(hour?.text ?? '', observation.raining), isDay: hour?.isDay ?? null, isForecast: false };
  }
  return hour ? { temperature: hour.temperature, text: hour.text, wind: hour.wind, isDay: hour.isDay, isForecast: true } : null;
}

export async function nearestTown(lat, lon) {
  const json = await getJson(`https://api.weather.gov/points/${Number(lat.toFixed(4))},${Number(lon.toFixed(4))}`, 1);
  return json.properties.relativeLocation.properties.city;
}

export function createWeather(place, onChange) {
  const data = { observation: null, readings: [], rain: null, hours: null, outlook: null, tides: null, days: null, timeZone: undefined, town: '', nowhere: false, tried: { conditions: false, forecast: false },
    failed: { conditions: false, forecast: false }, updated: { conditions: null, forecast: null } };
  let pointRequest = null;
  let stations = null;
  let history = { station: null, time: 0 };
  let rainDue = 0;
  let outlookDue = 0;

  function point() {
    const outside = error => error.message === 'HTTP 404'; // Canada, Mexico or far out at sea
    pointRequest ??= getJson(`https://api.weather.gov/points/${place.lat},${place.lon}`, 2, 25_000, outside)
      .then(json => {
        data.timeZone = json.properties.timeZone;
        data.town = json.properties.relativeLocation?.properties.city ?? '';
        onChange(data);
        return json.properties;
      })
      .catch(error => {
        pointRequest = null;
        data.nowhere = outside(error);
        throw error;
      });
    return pointRequest;
  }

  async function loadConditions() {
    const local = await localConditions(place, Date.now() - (PAST_HOURS + 1) * HOUR);
    if (local) {
      data.observation = { ...local.observation, source: sourceText(local) };
      data.readings = local.readings;
      data.rain = null; // its own gauge knows
      history = { station: null, time: 0 };
      rainDue = 0;
      return;
    }
    if (!stations) {
      const json = await getJson((await point()).observationStations);
      stations = json.features.slice(0, STATIONS_TO_TRY).map(({ properties, geometry }) => ({
        id: properties.stationIdentifier,
        source: sourceText({
          station: properties.name.split(',')[0],
          miles: milesBetween(place, { lat: geometry.coordinates[1], lon: geometry.coordinates[0] }),
        }),
      }));
    }
    let answered = false;
    for (const { id, source } of stations) {
      try {
        const json = await getJson(`https://api.weather.gov/stations/${encodeURIComponent(id)}/observations/latest`, 0);
        answered = true;
        const observation = parseObservation(json, Date.now());
        if (observation) {
          data.observation = { ...observation, source };
          loadRain();
          await loadHistory(id, json);
          return;
        }
      } catch { /* the next station is a quicker answer than a retry */ }
    }
    if (!answered) throw new Error('No station answered');
  }

  /** Rain at the place itself, not at the airport. Slow at times, so nothing waits for it. */
  async function loadRain() {
    if (Date.now() < rainDue) return;
    rainDue = Date.now() + RAIN_MS;
    data.rain ??= new Map(); // claim no rain until it is known
    let rain = null;
    try { rain = await rainEstimate(place, Date.now() - (PAST_HOURS + 1) * HOUR); } catch { /* the airport's word is all there is */ }
    if (!rainDue) return; // the local station came back meanwhile
    if (!rain) rainDue = 1; // try again next time
    data.rain = rain;
    onChange(data);
  }

  /** The past hours' readings: all of them once an hour, and just the latest in between. */
  async function loadHistory(id, latest) {
    if (history.station === id && Date.now() - history.time < HOUR) {
      data.readings.push(...parseReadings({ features: [latest] }));
      return;
    }
    onChange(data); // don't keep the current conditions waiting
    try {
      const start = new Date(Date.now() - (PAST_HOURS + 1) * HOUR).toISOString().slice(0, 19) + 'Z';
      data.readings = parseReadings(await getJson(
        `https://api.weather.gov/stations/${encodeURIComponent(id)}/observations?start=${start}`, 1));
      history = { station: id, time: Date.now() };
    } catch { /* the graph simply starts at the present */ }
  }

  /** Only adds days to the graph, so it may fail quietly. */
  async function refreshOutlook() {
    if (Date.now() < outlookDue) return;
    outlookDue = Date.now() + OUTLOOK_MS;
    try {
      data.outlook = await loadOutlook(place);
      onChange(data);
    } catch { outlookDue = 0; }
  }

  /** Resolves true or false. Earlier predictions stay in place after a failure, as they are right for days. */
  async function refreshTides() {
    try {
      const station = data.tides ?? await findStation(place);
      if (!station) return true;
      try {
        data.tides = { ...station, turns: await loadTurns(station, Date.now()) };
        return true;
      } catch {
        data.tides = { turns: null, ...station };
        return false;
      } finally {
        onChange(data);
      }
    } catch { return false; }
  }

  async function loadForecast() {
    refreshOutlook();
    const { forecast, forecastHourly } = await point();
    const results = await Promise.allSettled([
      getJson(forecastHourly).then(json => { data.hours = parseHours(json); onChange(data); }),
      getJson(forecast).then(json => { data.days = parseDays(json); onChange(data); }),
    ]);
    if (results.some(r => r.status === 'rejected')) throw new Error('Forecast incomplete');
  }

  // Each resolves true or false; the last good data stays in place after a failure.
  const attempt = (name, load) => async () => {
    let ok = true;
    try { await load(); } catch { ok = false; }
    data.tried[name] = true;
    data.failed[name] = !ok;
    if (ok) data.updated[name] = Date.now();
    onChange(data);
    return ok;
  };

  return {
    data,
    refreshConditions: attempt('conditions', loadConditions),
    refreshForecast: attempt('forecast', loadForecast),
    refreshTides,
  };
}
