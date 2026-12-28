import { getJson } from './net.js';
import { upcoming } from './summary.js';

const OLD_AFTER = 2 * 60 * 60_000;
const STATIONS_TO_TRY = 3;
const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

export const toFahrenheit = celsius => Math.round(celsius * 9 / 5 + 32);

export function windText(kmh, degrees) {
  if (!Number.isFinite(kmh)) return '';
  const mph = Math.round(kmh * 0.621371);
  if (mph === 0) return 'Calm wind';
  const from = Number.isFinite(degrees) ? `${COMPASS[Math.round(degrees / 45) % 8]} ` : '';
  return `Wind ${from}${mph} mph`;
}

/** Current conditions, or null when the temperature is missing or over 2 hours old. */
export function parseObservation(json, now) {
  const p = json.properties;
  const time = Date.parse(p.timestamp);
  if (!Number.isFinite(p.temperature?.value) || !(now - time <= OLD_AFTER)) return null;
  return {
    time,
    temperature: toFahrenheit(p.temperature.value),
    text: p.textDescription || '',
    wind: windText(p.windSpeed?.value, p.windDirection?.value),
  };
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

/** The observation, or the current hour's forecast labeled as such, or null. */
export function currentConditions(observation, hours, now) {
  const hour = upcoming(hours ?? [], now)[0];
  if (observation && now - observation.time <= OLD_AFTER) {
    return { ...observation, text: observation.text || hour?.text || '', isForecast: false };
  }
  return hour ? { temperature: hour.temperature, text: hour.text, wind: hour.wind, isForecast: true } : null;
}

export async function nearestTown(lat, lon) {
  const json = await getJson(`https://api.weather.gov/points/${Number(lat.toFixed(4))},${Number(lon.toFixed(4))}`, 1);
  return json.properties.relativeLocation.properties.city;
}

export function createWeather(place, onChange) {
  const data = { observation: null, hours: null, days: null, timeZone: undefined, tried: { conditions: false, forecast: false } };
  let pointRequest = null;
  let stations = null;

  function point() {
    pointRequest ??= getJson(`https://api.weather.gov/points/${place.lat},${place.lon}`)
      .then(json => {
        data.timeZone = json.properties.timeZone;
        return json.properties;
      })
      .catch(error => { pointRequest = null; throw error; });
    return pointRequest;
  }

  async function loadConditions() {
    if (!stations) {
      const json = await getJson((await point()).observationStations);
      stations = json.features.slice(0, STATIONS_TO_TRY).map(f => f.properties.stationIdentifier);
    }
    let answered = false;
    for (const id of stations) {
      try {
        const json = await getJson(`https://api.weather.gov/stations/${encodeURIComponent(id)}/observations/latest`, 0);
        answered = true;
        const observation = parseObservation(json, Date.now());
        if (observation) {
          data.observation = observation;
          return;
        }
      } catch { /* the next station is a quicker answer than a retry */ }
    }
    if (!answered) throw new Error('No station answered');
  }

  async function loadForecast() {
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
    onChange(data);
    return ok;
  };

  return {
    data,
    refreshConditions: attempt('conditions', loadConditions),
    refreshForecast: attempt('forecast', loadForecast),
  };
}
