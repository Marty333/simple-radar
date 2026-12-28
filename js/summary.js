// Plain-language rain summary. Pure functions only.
// Hours look like { start, end, chance, text }: times in ms, chance in percent or null.

const WET = 50;
const POSSIBLE = 25;
const HOURS = 12;

// Most hazardous first
const KINDS = [
  ['Ice', /freezing (rain|drizzle|spray)|sleet|wintry mix|ice pellets|\bice\b/i],
  ['Storms', /thunder|t-?storm/i],
  ['Snow', /snow|flurr|blizzard/i],
  ['Rain', /rain|shower|drizzle/i],
];

/** The most hazardous kind of precipitation the texts mention, or null. */
export function precipitationKind(texts) {
  return KINDS.find(([, pattern]) => texts.some(t => pattern.test(t)))?.[0] ?? null;
}

/**
 * The forecast without its words for likelihood, for use beside the percentage:
 * "Chance Rain Showers then Mostly Sunny" becomes "Rain Showers then Mostly Sunny".
 */
export function withoutChance(text) {
  const parts = text.replace(/\b(slight chance|chance|likely)\b/gi, '').split(/\bthen\b/i).map(p => p.replace(/\s+/g, ' ').trim());
  return parts.filter((part, i) => part && part !== parts[i - 1]).join(' then ') || text;
}

/** "3 PM", or "3:20 PM" with minutes. */
export function clock(time, timeZone, minutes = false) {
  return new Intl.DateTimeFormat('en-US', { hour: 'numeric', ...(minutes && { minute: '2-digit' }), timeZone })
    .format(time).replace(/\s/g, ' ');
}

const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

export function windText(mph, degrees) {
  if (!Number.isFinite(mph)) return '';
  mph = Math.round(mph);
  if (mph === 0) return 'Calm wind';
  const from = Number.isFinite(degrees) ? `${COMPASS[Math.round(degrees / 45) % 8]} ` : '';
  return `Wind ${from}${mph} mph`;
}

export function upcoming(hours, now) {
  return hours.filter(h => h.end > now);
}

export function summaryLine(hours, timeZone, now) {
  const next = upcoming(hours ?? [], now).slice(0, HOURS);
  if (!next.some(h => h.chance !== null)) return 'Forecast unavailable right now';

  const kind = list => precipitationKind(list.map(h => h.text)) ?? 'Rain';
  const wet = h => h.chance >= WET;
  const span = `the next ${next.length} hours`;

  const firstWet = next.findIndex(wet);
  if (firstWet === -1) {
    const peak = next.reduce((best, h) => (h.chance > best.chance ? h : best));
    if (peak.chance < POSSIBLE) return `No rain or snow expected in ${span}`;
    const when = peak.start <= now ? 'this hour' : `around ${clock(peak.start, timeZone)}`;
    return `${peak.chance}% chance of ${kind([peak]).toLowerCase()} ${when}`;
  }

  const length = next.slice(firstWet).findIndex(h => !wet(h));
  const spell = next.slice(firstWet, length === -1 ? undefined : firstWet + length);
  if (firstWet > 0) return `${kind(spell)} likely around ${clock(spell[0].start, timeZone)}`;
  if (length === -1) return `${kind(spell)} likely for ${span}`;
  return `${kind(spell)} likely until around ${clock(next[length].start, timeZone)}`;
}
