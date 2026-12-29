import { clock, precipitationKind } from './summary.js';

const NS = 'http://www.w3.org/2000/svg';
const PLOT_HEIGHT = 92;
const LINE_SHARE = 0.85; // the temperature line runs over the rain, but stays off the floor
const FELL_HEIGHT = 11;
const FREEZING = 32;
const NEAR_FREEZING = 8;
const FLAKE = 'M0-6V6M-5.200-3L5.200 3M-5.200 3L5.200-3';
const RAIN_SHARE = 0.9; // a 100% chance of rain would fill this much from the bottom

export function shape(tag, attributes, text) {
  const node = document.createElementNS(NS, tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  if (text !== undefined) node.textContent = text;
  return node;
}

/** Hours between time labels, so that they fit at any text size. */
export function tickStep(hourWidth, labelWidth) {
  return [3, 6, 12].find(step => step * hourWidth >= labelWidth) ?? 24;
}

/** Indexes of values that are the highest within `reach` places either side; the first of equals. */
export function peaks(values, reach) {
  return values.flatMap((value, i) => {
    const before = values.slice(Math.max(0, i - reach), i);
    const after = values.slice(i + 1, i + 1 + reach);
    return before.every(v => v < value) && after.every(v => v <= value) ? [i] : [];
  });
}

/** Splits hours into days in the location's time zone: [{ name, count }]. */
export function daySpans(hours, timeZone, now) {
  const weekday = time => new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone }).format(time);
  const spans = [];
  for (const { start } of hours) {
    const day = weekday(start);
    if (spans.at(-1)?.name === day) spans.at(-1).count++;
    else spans.push({ name: day, count: 1 });
  }
  const today = spans.findIndex(s => s.name === weekday(now));
  ['Yesterday', 'Today', 'Tomorrow'].forEach((name, i) => {
    const span = spans[today - 1 + i];
    if (today >= 0 && span) span.name = name;
  });
  // From a week on, the weekday alone could mean this week or next
  let first = 0;
  spans.forEach((span, i) => {
    if (today >= 0 && i >= today + 7) {
      span.name = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone }).format(hours[first].start);
    }
    first += span.count;
  });
  return spans;
}

const WINTRY = ['Snow', 'Ice'];

/** 'Snow' or 'Ice' if the hour's forecast mentions it, else null. */
export function wintryKind({ text }) {
  const kind = precipitationKind([text]);
  return WINTRY.includes(kind) ? kind : null;
}

/** Runs of neighboring hours that are all wintry or all not: [{ from, to, wintry }], `to` excluded. */
export function wintrySpans(hours) {
  const spans = [];
  hours.forEach((hour, i) => {
    const wintry = wintryKind(hour) !== null;
    if (spans.at(-1)?.wintry === wintry) spans.at(-1).to = i + 1;
    else spans.push({ from: i, to: i + 1, wintry });
  });
  return spans;
}

/** Lowest and highest temperature to draw, taking in the freezing point if it is near. */
export function temperatureRange(temperatures) {
  let low = Math.min(...temperatures);
  let high = Math.max(...temperatures);
  if (low > FREEZING && low - FREEZING <= NEAR_FREEZING) low = FREEZING;
  if (high < FREEZING && FREEZING - high <= NEAR_FREEZING) high = FREEZING;
  // At least a 10 degree range, so a steady week doesn't look dramatic
  const pad = Math.max(0, 10 - (high - low)) / 2;
  return [low - pad, high + pad];
}

/** What the chart shows beyond temperature and rain, for its key. */
export function chartExtras(past, hours) {
  const [low, high] = temperatureRange([...past, ...hours].map(h => h.temperature));
  const kinds = hours.map(wintryKind);
  return {
    freezing: low <= FREEZING && high >= FREEZING,
    wintry: kinds.includes('Ice') ? 'Snow or ice' : kinds.includes('Snow') ? 'Snow' : '',
  };
}

/** A smooth path through evenly spaced points that never overshoots them. */
export function smoothPath(points) {
  const step = points[1][0] - points[0][0];
  const rise = points.slice(1).map((p, i) => p[1] - points[i][1]);
  const slope = points.map((_, i) => {
    const a = rise[i - 1] ?? 0;
    const b = rise[i] ?? 0;
    return a * b > 0 ? 2 * a * b / (a + b) : 0; // flat at every turning point
  });
  return points.slice(1).reduce((path, [x, y], i) => {
    const [x0, y0] = points[i];
    return `${path}C${x0 + step / 3},${y0 + slope[i] / 3} ${x - step / 3},${y - slope[i + 1] / 3} ${x},${y}`;
  }, `M${points[0]}`);
}

/**
 * One chart on one time axis: the temperature line drawn over the filled chance-of-rain area.
 * There are no value scales to read; the turning points are labeled instead.
 * `past` holds measured hours leading up to hours[0]: solid blocks show when rain fell.
 */
export function weekChart(past, hours, timeZone, now, hourWidth, fontSize) {
  const all = [...past, ...hours];
  const width = all.length * hourWidth;
  const presentX = past.length * hourWidth; // start of the current hour
  const nowX = presentX + Math.min(1, Math.max(0, (now - hours[0].start) / 3_600_000)) * hourWidth;
  const line = fontSize * 1.3;
  const x = i => (i + 0.5) * hourWidth;
  const halfWidth = text => text.length * fontSize * 0.37;

  const top = line * 1.2;
  const bottom = top + PLOT_HEIGHT;
  const lineBottom = top + PLOT_HEIGHT * LINE_SHARE;
  const height = bottom + line * 1.3;

  const temperatures = all.map(h => h.temperature);
  const [low, high] = temperatureRange(temperatures);
  const temperatureY = t => lineBottom - (t - low) / (high - low) * (lineBottom - top);
  const extras = chartExtras(past, hours);
  const chances = hours.map(h => h.chance ?? 0);
  const chanceY = chance => bottom - chance / 100 * PLOT_HEIGHT * RAIN_SHARE;
  const spans = daySpans(all, timeZone, now);

  const svg = shape('svg', {
    width, height, viewBox: `0 0 ${width} ${height}`, 'font-size': fontSize, role: 'img',
    'aria-label': `Past ${past.length} hours and next ${Math.round(hours.length / 24)} days: temperatures from ${Math.min(...temperatures)} to ${Math.max(...temperatures)} degrees, `
      + `highest chance of rain${extras.wintry ? ' or snow' : ''} ${Math.max(...chances)} percent. Details are listed below.`,
  });
  const add = (...args) => svg.append(shape(...args));
  // Places a centered label unless it would cover an earlier one
  const placed = [];
  const label = (at, y, text, className = 'value', half = halfWidth(text)) => {
    const center = Math.min(width - half, Math.max(half, at));
    if (placed.some(p => Math.abs(p.center - center) < p.half + half && Math.abs(p.y - y) < fontSize)) return false;
    placed.push({ center, half, y });
    add('text', { x: center, y, 'text-anchor': 'middle', class: className }, text);
    return true;
  };

  // Whether the temperature line runs through text placed there
  const lineCrosses = (at, y, half) => {
    const near = temperatures.slice(Math.max(0, Math.floor((at - half) / hourWidth) - 1), Math.ceil((at + half) / hourWidth) + 1).map(temperatureY);
    return Math.min(...near) < y + 3 && Math.max(...near) > y - fontSize;
  };

  if (past.length) add('rect', { x: 0, y: 0, width: nowX, height: bottom, class: 'past' });

  // Midnight lines, lined up with the day names above the chart
  let start = 0;
  for (const { count } of spans) {
    if (start) add('line', { x1: start * hourWidth, x2: start * hourWidth, y1: 0, y2: bottom, class: 'midnight' });
    start += count;
  }

  // Time axis
  const hourOf = time => Number(new Intl.DateTimeFormat('en-US', { hour: 'numeric', hourCycle: 'h23', timeZone }).format(time));
  const step = tickStep(hourWidth, fontSize * 3.6);
  const labelY = bottom + line;
  label(nowX, labelY, 'Now', 'now-label');
  all.forEach((hour, i) => {
    // 6 AM, noon and 6 PM; midnight has its own line
    if (i && [6, 12, 18].includes(hourOf(hour.start))) {
      add('line', { x1: i * hourWidth, x2: i * hourWidth, y1: top, y2: bottom, class: 'grid' });
    }
    const text = clock(hour.start, timeZone);
    const at = i * hourWidth;
    if (hourOf(hour.start) % step || at < halfWidth(text) || at + halfWidth(text) > width) return;
    label(at, labelY, text, 'tick'); // skipped where "Now" is in the way
  });

  // Snow and ice get their own color, switching sharply at the hour
  const wintrySpan = wintrySpans(hours);
  const colors = shape('linearGradient', { id: 'chance-colors', gradientUnits: 'userSpaceOnUse', x1: presentX, x2: width, y1: 0, y2: 0 });
  for (const { from, to, wintry } of wintrySpan) {
    for (const edge of [from, to]) colors.append(shape('stop', { offset: edge / hours.length, class: wintry ? 'snow-color' : 'rain-color' }));
  }
  svg.append(colors);

  // Chance of rain, always on a 0-100 scale
  const surface = chances.map((chance, i) => `L${x(past.length + i)},${chanceY(chance)}`).join('');
  add('path', { class: 'rain-area', d: `M${presentX},${bottom}L${presentX},${chanceY(chances[0])}${surface}L${width},${chanceY(chances.at(-1))}V${bottom}Z` });
  add('path', { class: 'rain-edge', d: `M${presentX},${chanceY(chances[0])}${surface}L${width},${chanceY(chances.at(-1))}` });
  add('line', { x1: 0, x2: width, y1: bottom, y2: bottom, class: 'baseline' });

  // Snowflakes too, so the difference doesn't rest on color alone
  const flakeGap = fontSize * 1.5;
  for (const { from, to, wintry } of wintrySpan) {
    if (!wintry) continue;
    const spanWidth = (to - from) * hourWidth;
    const count = Math.max(1, Math.floor(spanWidth / flakeGap));
    for (let k = 0; k < count; k++) {
      const at = presentX + from * hourWidth + (k + 0.5) * spanWidth / count;
      add('path', { d: FLAKE, transform: `translate(${at} ${bottom - 10})`, class: 'flake' });
    }
  }

  // Hours in which rain was measured
  past.forEach((hour, i) => {
    if (hour.fell) add('rect', { x: i * hourWidth, y: bottom - FELL_HEIGHT, width: hourWidth + 0.5, height: FELL_HEIGHT, class: WINTRY.includes(hour.fell) ? 'rain-fell snow-fell' : 'rain-fell' });
  });

  add('line', { x1: nowX, x2: nowX, y1: 0, y2: bottom, class: 'now-line' });

  if (extras.freezing) {
    const y = temperatureY(FREEZING);
    add('line', { x1: 0, x2: width, y1: y, y2: y, class: 'freezing' });
  }

  // Temperature
  add('path', { d: smoothPath(temperatures.map((t, i) => [x(i), temperatureY(t)])), class: 'temperature-line' });
  // Paler where the forecast is less certain; the labels go on top at full strength
  const certain = hours.findIndex(h => h.outlook);
  const doubtX = certain < 0 ? width : presentX + certain * hourWidth;
  if (certain >= 0) add('rect', { x: doubtX, y: 0, width: width - doubtX, height: bottom, class: 'veil' });

  const mark = (i, below) => {
    const y = temperatureY(temperatures[i]);
    add('circle', { cx: x(i), cy: y, r: 5, class: 'temperature-dot' });
    label(x(i), below ? y + line : y - fontSize * 0.6, `${temperatures[i]}°`);
  };
  const highs = peaks(temperatures, 8);
  const turns = [...new Set([...highs, ...peaks(temperatures.map(t => -t), 8)])].sort((a, b) => a - b);
  let last = Infinity;
  for (const i of turns) {
    if (Math.abs(temperatures[i] - last) < 3) continue; // not worth a label
    last = temperatures[i];
    mark(i, !highs.includes(i));
  }

  // Rain labels: on top of the area, or inside it if a temperature is in the way
  for (const i of peaks(chances, 8)) {
    if (chances[i] < 10) continue;
    const y = chanceY(chances[i]);
    const text = [`${chances[i]}%`, wintryKind(hours[i])?.toLowerCase()].filter(Boolean).join(' ');
    const at = Math.max(x(past.length + i), nowX + halfWidth(text) + 4); // clear of the Now line
    const spots = [y - fontSize * 0.35, Math.min(bottom - 4, y + line * 1.2), bottom - 4];
    spots.some(spot => label(at, spot, text)); // may lie over the temperature line
  }

  // Words on the graph itself, so the key stays short. Each day offers its first free spot, trying the heights in turn
  const write = (text, heights, from, once) => {
    const half = halfWidth(text) * 0.6; // small, narrow letters
    let start = 0;
    for (const { count } of spans) {
      const first = Math.max(start * hourWidth, from) + half + 6;
      start += count;
      const last = start * hourWidth - half;
      const written = heights.some(y => {
        for (let at = first; at < last; at += hourWidth) {
          if (!lineCrosses(at, y, half) && Math.abs(at - nowX) > half + 4 && label(at, y, text, 'note', half)) return true;
        }
        return false;
      });
      if (written && once) return;
    }
  };
  if (extras.freezing) {
    const y = temperatureY(FREEZING);
    write('Freezing', [y - 4, y + fontSize * 0.8].filter(at => at < bottom - 2), 0, true);
  }
  if (certain >= 0) write('Less certain', [fontSize * 0.9], doubtX, false);

  // Day names are HTML so that they can stick to the left edge while scrolling
  const days = document.createElement('div');
  days.className = 'chart-days';
  days.style.width = `${width}px`;
  for (const { name, count } of spans) {
    const day = document.createElement('div');
    day.style.width = `${count * hourWidth}px`;
    const text = document.createElement('span');
    text.textContent = name;
    // A sliver of a day has no room for its name
    if (count * hourWidth >= name.length * fontSize * 0.65) day.append(text);
    days.append(day);
  }
  return [days, svg];
}
