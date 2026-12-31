// What really happened at the spot itself. The airports that report to the National Weather
// Service can be 30 miles off, too far to say whether it rained here.
import { iem } from './iem.js';
import { getJson } from './net.js';
import { windText } from './summary.js';

// Weather stations shared publicly on ambientweather.net, by the ID in their link.
// Used for any place close enough to one. The service is undocumented, so it may stop.
const STATIONS = ['7c000518b2605ff1575efe5099e47407'];
const NEAR_MILES = 5;
const SERVICE = 'https://lightning.ambientweather.net';
const OLD_AFTER = 60 * 60_000;
const RAINING_FOR = 20 * 60_000; // light rain takes a while to register
const TIMEOUT = 6000; // an airport is waiting to take over

const HOUR = 60 * 60_000;
const INCHES_COUNTED = 0.01;

export function milesBetween(a, b) {
  const rad = degrees => degrees * Math.PI / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2
    + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2;
  return 2 * 3959 * Math.asin(Math.sqrt(h));
}

/** { lat, lon, address, observation }; the observation is null if missing or over an hour old. */
export function parseStation(json, now) {
  const { info, macAddress, lastData: d } = json.data[0];
  const fresh = Number.isFinite(d?.tempf) && now - d.dateutc <= OLD_AFTER;
  return {
    lat: info.coords.coords.lat,
    lon: info.coords.coords.lon,
    address: macAddress,
    observation: fresh ? {
      time: d.dateutc,
      temperature: Math.round(d.tempf),
      text: '',
      wind: windText(d.windspeedmph, d.winddir),
      raining: Number.isFinite(d.lastRain) ? now - d.lastRain <= RAINING_FOR : null,
    } : null,
  };
}

/** Readings as in nws.js. The gauge only counts up, so rain is the rise since the reading before. */
export function parseStationHistory(json) {
  const rows = (json.data ?? json).toSorted((a, b) => a.dateutc - b.dateutc);
  return rows.map((row, i) => {
    const before = rows[i - 1] ?? row;
    const rise = row.totalrainin - before.totalrainin;
    return {
      time: row.dateutc,
      temperature: Number.isFinite(row.tempf) ? Math.round(row.tempf) : null,
      rain: rise > 0 ? rise : 0,
      rainTime: (row.dateutc + before.dateutc) / 2,
      text: '',
    };
  });
}

const known = new Map(); // station ID -> where it is, so far-off places don't ask again

/** { observation, readings, miles } from a shared station near the place, or null. */
export async function localConditions(place, since) {
  for (const id of STATIONS) {
    if (known.has(id) && milesBetween(place, known.get(id)) > NEAR_MILES) continue;
    try {
      const station = parseStation(await getJson(`${SERVICE}/devices?public.slug=${id}`, 0, TIMEOUT), Date.now());
      known.set(id, station);
      const miles = milesBetween(place, station);
      if (miles > NEAR_MILES || !station.observation) continue;
      const history = `${SERVICE}/device-data?macAddress=${encodeURIComponent(station.address)}`
        + `&start=${since}&end=${Date.now()}&limit=300&res=30`;
      // Without its history the graph simply starts at the present
      const readings = await getJson(history, 0, TIMEOUT).then(parseStationHistory).catch(() => []);
      return { observation: station.observation, readings, miles };
    } catch { /* the airports are next */ }
  }
  return null;
}

/**
 * Hours in which rain fell, as a Map of hour start -> inches. Each value is stamped with the
 * end of its hour. Hours after the file was made are forecasts, so they are left out.
 */
export function parseRainEstimate(json) {
  const made = Date.parse(json.generated_at);
  return json.data
    .map(row => [Date.parse(row.valid_utc), row.hourly_precip_in])
    .filter(([end, inches]) => end <= made && Number.isFinite(inches))
    .map(([end, inches]) => [end - HOUR, inches]);
}

/** Rain at the exact spot from `since` on, estimated from radar and rain gauges. */
export async function rainEstimate(place, since) {
  // One file per day, and the days change at midnight Central
  const day = time => new Intl.DateTimeFormat('en-CA',
    { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(time);
  const days = [...new Set([day(since), day(Date.now())])];
  const files = await Promise.all(days.map(d =>
    getJson(`${iem()}/iemre/hourly/${d}/${place.lat}/${place.lon}/json`, 1)));
  const rain = new Map(files.flatMap(parseRainEstimate));
  if (!rain.size) throw new Error('No rain estimate');
  return rain;
}

export const rainCounts = inches => inches >= INCHES_COUNTED;
