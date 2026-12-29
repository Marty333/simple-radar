// Turns echo strengths into colors, for the measured and the predicted radar alike.
import { ICE, NONE, PER_DBZ, SNOW } from './grib.js';

export const TILE = 256;

// The service's own colors, red, green and blue for each half dBZ from -32.5 up
const PALETTE = Uint8Array.from(atob('AAAAhXGPhXKPhnONh3WLh3aLiHeJiXmHiXqHinuFi32Ei36EjH+CjYGAjYKAjoN+j4R8j4V8kId7kYh5kYl5kot3k411lpFTmJRXm5dbnZpgoJ1ko6BopaNtqKZxqql2rax6sK9+srKDt7iMuruQvb6Uv8GZwsSdxMeix8qmys2qzNCv0tS0z9K0ycy0xsm0w8e0wMS0vcG0ub60tru0s7m0sLa0rbO0qrC0pKu0oKi0naW0mqK0l6C0lJ20kZq0lJu1kJi0jJWziJKygIywfImveIaudIOscICrbH2qZ3mpY3aoX3OnW3CmV22kT2eiS2ShR2GgQ16fQVueQ2GiRWimSG+qSnauTX2yT4S2UYu7VpnDWZ/HW6bLXq3PYLTUYrvYZcLcZ8ngatDkb9boaNbXWdazUtaiS9aQQ9Z+PNZtNdZbEdUYEdEXEM0XEMgWEMQWD7wVD7cUDrMUDq8TDqsTDaYSDaISDZ4RDJkRDJUQDJEQC4gPC4QOCoAOCnwNCncNCXMMCW8MCWsLCGYLCGIKCV4JMnMIRn0IW4gHb5IHhJ0GmKgGrbIFwb0F1scE6tIE/+IA/9gA/9MA/84A/8kA/8QA/8AA/7sA/7YA/7EA/6wA/6cA/6IA/5kA/5QA/48A/4oA/4UA/4AA/wAA+AAA8QAA6gAA4wAA1QAAzQAAxgAAvwAAuAAAsQAAqgAAowAAmwAAlAAAjQAAfwAAeAAAcQAA//////X//+r//9///9T//8n//77//7P//53//5L//3X//Gv9+WD69lb380v08EDx7Tbv6ivs5yDp4QvjsgD/rAD8pAD3mwD0kwDviADqgwDoeQDicgDdaQDbBezwBevwBerwBd3gBdzgBdvgBc3QBczQBL3ABLzABLvABK6wBK2wBJ6gBJ2gBJygA46QA42QA4yQA36AA32AA29wA25wA21wAl9gAl5gAk9QAk5QAk1QAj9AAj5AAj1AATAwAS8wASAgAR8gAR4gOme1Oma1OmW1OmS1OmO1OmK1'), c => c.charCodeAt(0));
const LEVELS = PALETTE.length / 3;
export const levelOf = dbz => Math.max(0, Math.min(LEVELS - 1, Math.round((dbz + 32.5) * 2)));

const LEVEL_BY_COLOR = new Map(Array.from({ length: LEVELS }, (_, i) => [(PALETTE[i * 3] << 16) | (PALETTE[i * 3 + 1] << 8) | PALETTE[i * 3 + 2], i]));

/**
 * True for the dull colors the service uses below about 11 dBZ. These echoes are mostly not
 * reaching the ground, and they hide the map. The limits spare two lookalikes:
 * pale extreme-storm colors (max above 215) and dark rain greens (min below 50).
 */
export function isFaint(r, g, b) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  return max <= 215 && min >= 50 && max - min < 100;
}

/** Colors for every level, light to heavy, from [dBZ, color] steps. */
function ramp(steps) {
  const parts = hex => [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16));
  const colors = new Uint8Array(LEVELS * 3);
  for (let level = 0; level < LEVELS; level++) {
    const dbz = Math.max(steps[0][0], Math.min(steps.at(-1)[0], level / 2 - 32.5));
    const i = Math.min(steps.length - 2, steps.findLastIndex(([from]) => from <= dbz));
    const share = (dbz - steps[i][0]) / (steps[i + 1][0] - steps[i][0]);
    const [from, to] = [parts(steps[i][1]), parts(steps[i + 1][1])];
    from.forEach((part, k) => { colors[level * 3 + k] = Math.round(part + (to[k] - part) * share); });
  }
  return colors;
}
const SNOW_COLORS = ramp([[10, '#c9b8f7'], [20, '#a585f0'], [30, '#7c4ce0'], [40, '#5620b4'], [55, '#36087a']]);
const ICE_COLORS = ramp([[10, '#fcbcd8'], [20, '#f77fb3'], [30, '#ea3f8d'], [40, '#bd1a66'], [55, '#7a0c40']]);

const SHOWN = Uint8Array.from({ length: LEVELS }, (_, i) => (i >= levelOf(5) && !isFaint(PALETTE[i * 3], PALETTE[i * 3 + 1], PALETTE[i * 3 + 2]) ? 1 : 0));

const ODD = 255; // no level is this high in practice
const CLOSE = 12; // per color
const MOST_ODD = 0.02;

/**
 * The level whose color is nearest, or ODD if none is near. Browsers may alter colors a little when
 * a page reads them, for a screen's sake or to hinder tracking, so they can't be trusted to match exactly.
 */
function nearestLevel(color) {
  let level = LEVEL_BY_COLOR.get(color);
  if (level !== undefined) return level;
  const parts = [color >> 16, (color >> 8) & 255, color & 255];
  let least = Infinity;
  for (let i = 0; i < LEVELS; i++) {
    const apart = parts.map((part, k) => Math.abs(part - PALETTE[i * 3 + k]));
    const sum = apart[0] + apart[1] + apart[2];
    if (sum < least && Math.max(...apart) <= CLOSE) [level, least] = [i, sum];
  }
  level ??= ODD;
  LEVEL_BY_COLOR.set(color, level); // the same few turn up again and again
  return level;
}

/** Levels for a tile's pixels, 0 where nothing is drawn; null if the colors aren't the known ones. */
export function readLevels(pixels) {
  const levels = new Uint8Array(pixels.length / 4);
  let drawn = 0;
  let odd = 0;
  for (let i = 0, p = 0; i < levels.length; i++, p += 4) {
    if (pixels[p + 3] < 128) continue;
    drawn++;
    const level = nearestLevel((pixels[p] << 16) | (pixels[p + 1] << 8) | pixels[p + 2]);
    if (level === ODD) odd++;
    else levels[i] = level;
  }
  return odd > drawn * MOST_ODD ? null : levels;
}

/** Grid columns and rows for latitudes and longitudes (a Lambert map, as HRRR uses). */
export function projection({ lat, lon, middle, cell, parallel }) {
  const radians = Math.PI / 180;
  const n = Math.sin(parallel * radians);
  const size = 6_371_229 * Math.cos(parallel * radians) * Math.tan(Math.PI / 4 + parallel * radians / 2) ** n / n / cell;
  const reach = latitude => size / Math.tan(Math.PI / 4 + latitude * radians / 2) ** n;
  const turn = longitude => n * (longitude - middle) * radians;
  const x0 = reach(lat) * Math.sin(turn(lon));
  const y0 = -reach(lat) * Math.cos(turn(lon));
  return { reach, turn, at: (latitude, longitude) => [reach(latitude) * Math.sin(turn(longitude)) - x0, -reach(latitude) * Math.cos(turn(longitude)) - y0], x0, y0 };
}

/** Latitude and longitude of a point in a tile that is drawn at double size. */
export function tilePlace({ x, y, z }, px, py) {
  const world = 2 ** (z - 1);
  return [Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + py / TILE) / world))) * 180 / Math.PI, (x + px / TILE) / world * 360 - 180];
}

/** Calls back with the grid column and row under every pixel of a tile. */
function eachPixel(coords, grid, callback) {
  const { reach, turn, x0, y0 } = projection(grid);
  const sines = new Float64Array(TILE);
  const cosines = new Float64Array(TILE);
  for (let px = 0; px < TILE; px++) {
    const angle = turn(tilePlace(coords, px + 0.5, 0)[1]);
    sines[px] = Math.sin(angle);
    cosines[px] = Math.cos(angle);
  }
  for (let py = 0, i = 0; py < TILE; py++) {
    const far = reach(tilePlace(coords, 0, py + 0.5)[0]);
    for (let px = 0; px < TILE; px++, i++) callback(i, far * sines[px] - x0, -far * cosines[px] - y0);
  }
}

function typeAt({ grid, types }, x, y) {
  const [column, row] = [Math.round(x), Math.round(y)];
  return column >= 0 && row >= 0 && column < grid.columns && row < grid.rows ? types[row * grid.columns + column] : NONE;
}

function put(pixels, i, level, type) {
  if (!SHOWN[level]) return;
  const colors = type === SNOW ? SNOW_COLORS : type === ICE ? ICE_COLORS : PALETTE;
  pixels[i * 4] = colors[level * 3];
  pixels[i * 4 + 1] = colors[level * 3 + 1];
  pixels[i * 4 + 2] = colors[level * 3 + 2];
  pixels[i * 4 + 3] = 255;
}

/** Draws measured echoes, with the colors of snow and ice where `forecast` (or null) says so. */
export function paintMeasured(pixels, levels, coords, forecast) {
  if (!forecast) {
    levels.forEach((level, i) => put(pixels, i, level, NONE));
    return;
  }
  eachPixel(coords, forecast.grid, (i, x, y) => { if (SHOWN[levels[i]]) put(pixels, i, levels[i], typeAt(forecast, x, y)); });
}

/** Draws predicted echoes, smoothly between the forecast's 3 km cells. */
export function paintPredicted(pixels, coords, forecast) {
  const { grid: { columns, rows }, echoes } = forecast;
  eachPixel(coords, forecast.grid, (i, x, y) => {
    const column = Math.floor(x);
    const row = Math.floor(y);
    if (column < 0 || row < 0 || column >= columns - 1 || row >= rows - 1) return;
    const k = row * columns + column;
    const [dx, dy] = [x - column, y - row];
    const strength = (echoes[k] * (1 - dx) + echoes[k + 1] * dx) * (1 - dy) + (echoes[k + columns] * (1 - dx) + echoes[k + columns + 1] * dx) * dy;
    if (strength) put(pixels, i, levelOf(strength / PER_DBZ), typeAt(forecast, x, y));
  });
}

/** Whether snow or ice is expected in a view: { snow, ice }. */
export function frozenIn(forecast, { south, north, west, east }) {
  const found = { snow: false, ice: false };
  if (!forecast) return found;
  const { at } = projection(forecast.grid);
  for (let i = 0; i <= 24; i++) {
    for (let j = 0; j <= 24; j++) {
      const type = typeAt(forecast, ...at(south + (north - south) * i / 24, west + (east - west) * j / 24));
      if (type === SNOW) found.snow = true;
      if (type === ICE) found.ice = true;
    }
  }
  return found;
}
