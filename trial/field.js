// The sums behind the wind map: where to ask for the wind, and the wind between those points.
export const HOURS = 48;
export const MAX_MPH = 60;

/** Speeds in mph and their colors. The dark set is for lines drawn straight on the light map. */
export const SCALE = [
  [0, '#7f9fc9'], [8, '#3f83cf'], [15, '#1b958c'], [22, '#4f9a3d'], [30, '#d99a1c'], [40, '#dc5a28'], [50, '#bd2747'], [60, '#7a2a8c'],
];

/** Color for each whole mph up to MAX_MPH, as [r, g, b]. */
export const COLORS = Array.from({ length: MAX_MPH + 1 }, (_, mph) => {
  const i = Math.min(SCALE.length - 2, SCALE.findLastIndex(([from]) => from <= mph));
  const [[a, from], [b, to]] = [SCALE[i], SCALE[i + 1]];
  const parts = hex => [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16));
  const share = (mph - a) / (b - a);
  return parts(from).map((part, k) => Math.round(part + (parts(to)[k] - part) * share));
});

/** Degrees between grid points: about 45 pixels apart at any zoom, and each step holds the last one's points. */
export const gridStep = zoom => 2 ** Math.min(0, 6 - Math.round(zoom));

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

/** The whole grid at `hour`, which may lie between two hours. Points not loaded yet are NaN. */
export function fieldAt(grid, points, hour) {
  const i = Math.min(HOURS - 2, Math.floor(hour));
  const share = hour - i;
  const size = grid.columns * grid.rows;
  const field = { u: new Float32Array(size), v: new Float32Array(size) };
  gridPoints(grid).forEach(({ lat, lon }, k) => {
    const point = points.get(pointKey(lat, lon));
    for (const part of ['u', 'v']) field[part][k] = point ? point[part][i] + (point[part][i + 1] - point[part][i]) * share : NaN;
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
