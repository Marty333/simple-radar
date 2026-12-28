import { clock, precipitationKind } from './summary.js';

const NS = 'http://www.w3.org/2000/svg';

function shape(tag, attributes, text) {
  const node = document.createElementNS(NS, tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  if (text !== undefined) node.textContent = text;
  return node;
}

/** Hours between time labels, so that they fit at any text size. */
export function tickStep(hourWidth, labelWidth) {
  return [3, 6, 12].find(step => step * hourWidth >= labelWidth) ?? 24;
}

/** Temperature line above, chance-of-rain bars below, sharing one time axis. */
export function hourChart(hours, timeZone, now, width, fontSize) {
  const hourWidth = width / hours.length;
  const line = fontSize * 1.3;
  const plot = 80;
  const x = i => (i + 0.5) * hourWidth;
  const clampX = (i, text) => {
    const half = text.length * fontSize * 0.37;
    return Math.min(width - half, Math.max(half, x(i)));
  };

  const temperatureTop = line * 2.5;
  const temperatureBottom = temperatureTop + plot;
  const chanceTitle = temperatureBottom + line * 2.4;
  const chanceTop = chanceTitle + line * 0.7;
  const chanceBottom = chanceTop + plot;
  const height = chanceBottom + line * 1.2;

  const temperatures = hours.map(h => h.temperature);
  const high = Math.max(...temperatures);
  const low = Math.min(...temperatures);
  // At least a 10 degree range, so a steady day doesn't look dramatic
  const pad = Math.max(0, 10 - (high - low)) / 2;
  const temperatureY = t => temperatureBottom - (t - low + pad) / (high - low + 2 * pad) * plot;
  const chances = hours.map(h => h.chance ?? 0);
  const peak = Math.max(...chances);
  const kind = (precipitationKind(hours.map(h => h.text)) ?? 'Rain').toLowerCase();

  const svg = shape('svg', {
    width, height, viewBox: `0 0 ${width} ${height}`, 'font-size': fontSize, role: 'img',
    'aria-label': `Next ${hours.length} hours: high ${high} degrees, low ${low} degrees, `
      + `highest chance of ${kind} ${peak} percent. Details are listed below.`,
  });
  const add = (...args) => svg.append(shape(...args));
  const label = (i, y, text, className = 'value') =>
    add('text', { x: clampX(i, text), y, 'text-anchor': 'middle', class: className }, text);

  // Time axis
  const hourOf = time => Number(new Intl.DateTimeFormat('en-US', { hour: 'numeric', hourCycle: 'h23', timeZone }).format(time));
  const step = tickStep(hourWidth, fontSize * 3.6);
  const labelY = chanceBottom + line;
  add('text', { x: 0, y: labelY, class: 'tick' }, 'Now');
  hours.forEach((hour, i) => {
    if (i === 0 || hourOf(hour.start) % step) return;
    const text = clock(hour.start, timeZone);
    const half = text.length * fontSize * 0.3;
    if (x(i) - half < fontSize * 2.4 || x(i) + half > width) return; // no room beside "Now" or the edge
    label(i, labelY, text, 'tick');
    add('line', { x1: x(i), x2: x(i), y1: temperatureTop, y2: temperatureBottom, class: 'grid' });
    add('line', { x1: x(i), x2: x(i), y1: chanceTop, y2: chanceBottom, class: 'grid' });
  });

  // Temperature
  add('text', { x: 0, y: fontSize, class: 'title' }, 'Temperature');
  add('polyline', { points: temperatures.map((t, i) => `${x(i)},${temperatureY(t)}`).join(' '), class: 'temperature-line' });
  const mark = (i, below) => {
    const y = temperatureY(temperatures[i]);
    add('circle', { cx: x(i), cy: y, r: 5, class: 'temperature-dot' });
    label(i, below ? y + line : y - fontSize * 0.55, `${temperatures[i]}°`);
  };
  mark(temperatures.indexOf(high), false);
  if (low !== high) mark(temperatures.indexOf(low), true);

  // Chance of rain, always on a 0-100 scale
  add('text', { x: 0, y: chanceTitle, class: 'title' }, `Chance of ${kind}`);
  add('line', { x1: 0, x2: width, y1: chanceBottom, y2: chanceBottom, class: 'baseline' });
  chances.forEach((chance, i) => {
    if (!chance) return;
    const barHeight = chance / 100 * plot;
    const r = Math.min(4, barHeight, hourWidth / 2 - 1);
    const left = i * hourWidth + 1;
    const right = left + hourWidth - 2;
    const top = chanceBottom - barHeight;
    add('path', { class: 'chance-bar', d: `M${left},${chanceBottom}V${top + r}Q${left},${top} ${left + r},${top}`
      + `H${right - r}Q${right},${top} ${right},${top + r}V${chanceBottom}Z` });
  });
  const peakAt = chances.indexOf(peak);
  label(peakAt, chanceBottom - peak / 100 * plot - fontSize * 0.35, `${peak}%`);
  return svg;
}
