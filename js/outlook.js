// Open-Meteo's forecast, used only to carry the graph on where the Weather Service's hours end.
import { getJson } from './net.js';

const HOUR = 3_600_000;
const GRAPH_HOURS = 10 * 24;
const BLEND_HOURS = 12;

/** The words that summary.js looks for, from a WMO weather code. */
function wording(code) {
  if ([56, 57, 66, 67].includes(code)) return 'Freezing Rain';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'Snow';
  if (code >= 95) return 'Thunderstorms';
  return code >= 51 ? 'Rain' : '';
}

export function parseOutlook({ hourly }) {
  return hourly.time.map((time, i) => ({
    start: Date.parse(`${time}Z`),
    end: Date.parse(`${time}Z`) + HOUR,
    temperature: hourly.temperature_2m[i],
    chance: hourly.precipitation_probability[i],
    text: wording(hourly.weather_code[i]),
    outlook: true,
  })).filter(hour => Number.isFinite(hour.temperature));
}

/** Coordinates are rounded to about a mile, since they go to one more service. */
export async function loadOutlook({ lat, lon }) {
  return parseOutlook(await getJson('https://api.open-meteo.com/v1/forecast'
    + `?latitude=${lat.toFixed(2)}&longitude=${lon.toFixed(2)}&hourly=temperature_2m,precipitation_probability,weather_code`
    + '&temperature_unit=fahrenheit&timezone=UTC&forecast_days=12', 1));
}

/**
 * `hours` carried on to 10 days. The two forecasts rarely agree exactly where they meet, so the
 * difference is let out over the next 12 hours instead of showing as a sudden change in the weather.
 */
export function extendHours(hours, outlook) {
  const last = hours.at(-1);
  const meeting = outlook?.find(o => o.start === last?.start);
  if (!meeting) return hours;
  const difference = last.temperature - meeting.temperature;
  const added = outlook.filter(o => o.start > last.start && o.start < hours[0].start + GRAPH_HOURS * HOUR);
  return [...hours, ...added.map((o, i) => ({
    ...o, temperature: Math.round(o.temperature + difference * Math.max(0, 1 - (i + 1) / BLEND_HOURS)),
  }))];
}
