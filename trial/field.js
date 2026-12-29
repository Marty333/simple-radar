// The sums behind the wind map: where to ask for the wind, and the wind between those points.
export const HOURS = 48;
export const MAX_MPH = 60;

/** The legend's steps: from this many mph, this color. */
export const BANDS = [[0, '#3f7fd0'], [10, '#2f9a55'], [20, '#d99a1c'], [30, '#d8502a'], [40, '#8a2a9c']];
export const bandOf = mph => Math.min(BANDS.length - 1, Math.floor(mph / 10));

// Each color at the middle of its step, blending in between
const SCALE = [[0, BANDS[0][1]], ...BANDS.map(([from, color]) => [from + 5, color]), [MAX_MPH, BANDS.at(-1)[1]]];

/** Color for each whole mph up to MAX_MPH, as [r, g, b]. */
export const COLORS = Array.from({ length: MAX_MPH + 1 }, (_, mph) => {
  const i = Math.min(SCALE.length - 2, SCALE.findLastIndex(([from]) => from <= mph));
  const [[a, from], [b, to]] = [SCALE[i], SCALE[i + 1]];
  const parts = hex => [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16));
  const share = (mph - a) / (b - a);
  return parts(from).map((part, k) => Math.round(part + (parts(to)[k] - part) * share));
});

const COARSEST = 1;
const FINEST = 0.25;

/**
 * Degrees between grid points: about 45 pixels apart, until zooming in stops asking for more.
 * Each step holds the last one's points.
 */
export const gridStep = zoom => Math.min(COARSEST, Math.max(FINEST, 2 ** (6 - Math.round(zoom))));

/** The grid that covers a view, as { step, west, south, columns, rows }. */
export function gridFor({ west, south, east, north }, zoom) {
  const step = gridStep(zoom);
  const w = Math.floor(west / step) * step;
  const s = Math.floor(south / step) * step;
  return { step, west: w, south: s, columns: Math.ceil((east - w) / step) + 1, rows: Math.ceil((north - s) / step) + 1 };
}

export const pointKey = (lat, lon) => `${lat},${lon}`;

export function gridPoints({ step, west, south, columns, rows }) {
  return Array.from({ length: rows * columns }, (_, i) => ({ lat: south + Math.floor(i / columns) * step, lon: west + (i % columns) * step }));
}

/** Wind as movement east (u) and north (v). Weather reports say where it comes from, hence the minus signs. */
export function toVector(mph, degrees) {
  const angle = degrees * Math.PI / 180;
  return [-mph * Math.sin(angle), -mph * Math.cos(angle)];
}

export function fromVector(u, v) {
  return { mph: Math.hypot(u, v), degrees: (Math.atan2(-u, -v) * 180 / Math.PI + 360) % 360 };
}

/** One place's forecast as { start, u, v }, with an entry per hour. */
export function parsePoint({ hourly }) {
  const u = new Float32Array(HOURS).fill(NaN);
  const v = new Float32Array(HOURS).fill(NaN);
  hourly.time.slice(0, HOURS).forEach((_, i) => {
    const speed = hourly.wind_speed_10m[i];
    const from = hourly.wind_direction_10m[i];
    if (speed !== null && from !== null) [u[i], v[i]] = toVector(speed, from);
  });
  return { start: Date.parse(`${hourly.time[0]}Z`), u, v };
}

/** A point worked out from known ones farther apart, or null. Keeps the picture whole while the real one loads. */
export function estimate(points, lat, lon, part, i) {
  for (let step = FINEST * 2; step <= COARSEST; step *= 2) {
    const south = Math.floor(lat / step) * step;
    const west = Math.floor(lon / step) * step;
    const [dy, dx] = [(lat - south) / step, (lon - west) / step];
    let sum = 0;
    for (const [y, x, weight] of [[0, 0, (1 - dy) * (1 - dx)], [0, 1, (1 - dy) * dx], [1, 0, dy * (1 - dx)], [1, 1, dy * dx]]) {
      if (weight) sum += weight * (points.get(pointKey(south + y * step, west + x * step))?.[part][i] ?? NaN);
    }
    if (!Number.isNaN(sum)) return sum;
  }
  return NaN;
}

/** The whole grid at `hour`, which may lie between two hours. Unknown points are estimated, or NaN. */
export function fieldAt(grid, points, hour) {
  const i = Math.min(HOURS - 2, Math.floor(hour));
  const share = hour - i;
  const size = grid.columns * grid.rows;
  const field = { u: new Float32Array(size), v: new Float32Array(size) };
  gridPoints(grid).forEach(({ lat, lon }, k) => {
    const point = points.get(pointKey(lat, lon));
    for (const part of ['u', 'v']) {
      const at = hourly => (point ? point[part][hourly] : estimate(points, lat, lon, part, hourly));
      const from = at(i);
      field[part][k] = share ? from + (at(i + 1) - from) * share : from;
    }
  });
  return field;
}

/** Writes the wind at column x, row y (fractions allowed) into `out` as [u, v]; NaN outside. */
export function sample({ u, v }, { columns, rows }, x, y, out) {
  if (!(x >= 0 && y >= 0 && x <= columns - 1 && y <= rows - 1)) { out[0] = out[1] = NaN; return out; }
  const i = Math.min(columns - 2, Math.floor(x));
  const j = Math.min(rows - 2, Math.floor(y));
  const dx = x - i;
  const dy = y - j;
  const k = j * columns + i;
  const a = (1 - dx) * (1 - dy);
  const b = dx * (1 - dy);
  const c = (1 - dx) * dy;
  const d = dx * dy;
  out[0] = u[k] * a + u[k + 1] * b + u[k + columns] * c + u[k + columns + 1] * d;
  out[1] = v[k] * a + v[k + 1] * b + v[k + columns] * c + v[k + columns + 1] * d;
  return out;
}

/** The newest `most` points as text for storage, to a tenth of a mph. */
export function packPoints(start, points, most) {
  const tenths = list => Array.from(list, value => (Number.isNaN(value) ? null : Math.round(value * 10)));
  return JSON.stringify({ start, points: [...points].slice(-most).map(([key, { u, v }]) => [key, tenths(u), tenths(v)]) });
}

/** The points in stored text, or none if they are from another hour or damaged. */
export function unpackPoints(text, start) {
  try {
    const stored = JSON.parse(text);
    if (stored.start !== start) return new Map();
    const speeds = list => Float32Array.from(list, value => (value === null ? NaN : value / 10));
    return new Map(stored.points.map(([key, u, v]) => [key, { u: speeds(u), v: speeds(v) }]));
  } catch {
    return new Map();
  }
}
