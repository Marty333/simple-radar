// Reads NOAA's HRRR forecast files (GRIB2). It runs as a background worker, so it must not import
// anything: future.js starts it, and the tests import it.
const ARCHIVE = 'https://noaa-hrrr-bdp-pds.s3.amazonaws.com';
const TIMEOUT = 30_000;
const SMOOTH = 3; // cells of 3 km each way, so about 10 miles
const COARSE = 4; // cells of 3 km
const SPREAD = 6; // coarse cells, about 45 miles

export const [NONE, RAIN, SNOW, ICE] = [0, 1, 2, 3];
/** Echo strengths are stored as whole numbers from 0 to 255: dBZ times this. */
export const PER_DBZ = 3;

/** Numbers of any length up to 32 bits, one after another. */
function bitReader(bytes, at) {
  let position = at * 8;
  return {
    read(count) {
      let value = 0;
      while (count) {
        const free = 8 - (position & 7);
        const take = Math.min(free, count);
        value = value * 2 ** take + ((bytes[position >> 3] >> (free - take)) & ((1 << take) - 1));
        position += take;
        count -= take;
      }
      return value;
    },
    align() { position = (position + 7) & ~7; },
  };
}

// GRIB keeps the sign in the first bit
const signed = (value, bits) => (value >= 2 ** (bits - 1) ? 2 ** (bits - 1) - value : value);

/** Undoes "complex packing with spatial differencing", the only kind these files use. */
function unpack(bytes, view, p, data) {
  const order = view.getUint8(p + 47);
  const extra = view.getUint8(p + 48) * 8;
  const groups = view.getUint32(p + 31);
  const bits = bitReader(bytes, data);
  const first = Array.from({ length: order }, () => bits.read(extra));
  const least = signed(bits.read(extra), extra);
  const list = (size, from, step = 1) => {
    const values = Int32Array.from({ length: groups }, () => from + step * bits.read(size));
    bits.align();
    return values;
  };
  const references = list(view.getUint8(p + 19), 0);
  const widths = list(view.getUint8(p + 36), view.getUint8(p + 35));
  const lengths = list(view.getUint8(p + 46), view.getUint32(p + 37), view.getUint8(p + 41));
  lengths[groups - 1] = view.getUint32(p + 42);

  const values = new Int32Array(view.getUint32(p + 5));
  let k = 0;
  for (let g = 0; g < groups; g++) {
    for (let i = 0; i < lengths[g]; i++) values[k++] = references[g] + (widths[g] ? bits.read(widths[g]) : 0);
  }
  first.forEach((value, i) => { values[i] = value; });
  if (order === 1) for (let i = 1; i < k; i++) values[i] += least + values[i - 1];
  else for (let i = 2; i < k; i++) values[i] += least + 2 * values[i - 1] - values[i - 2];
  return values;
}

/** One message as { grid, values, scale }; a real value is scale(values[i]). */
export function decode(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0) !== 0x47524942) throw new Error('Not GRIB');
  let grid;
  let packing;
  for (let at = 16; at < bytes.length - 4; at += view.getUint32(at)) {
    const section = view.getUint8(at + 4);
    if (section === 3) {
      if (view.getUint16(at + 12) !== 30 || view.getUint8(at + 64) !== 64) throw new Error('Unknown grid');
      const degrees = offset => signed(view.getUint32(at + offset), 32) / 1e6;
      grid = { columns: view.getUint32(at + 30), rows: view.getUint32(at + 34), lat: degrees(38), lon: degrees(42) - 360, middle: degrees(51) - 360, cell: view.getUint32(at + 55) / 1000, parallel: degrees(65) };
    } else if (section === 5) {
      if (view.getUint16(at + 9) !== 3) throw new Error('Unknown packing');
      packing = at;
    } else if (section === 6 && view.getUint8(at + 5) !== 255) throw new Error('Unexpected gaps');
    else if (section === 7) {
      const base = view.getFloat32(packing + 11);
      const factor = 2 ** signed(view.getUint16(packing + 15), 16);
      const tens = 10 ** -signed(view.getUint16(packing + 17), 16);
      return { grid, values: unpack(bytes, view, packing, at + 5), scale: value => (base + value * factor) * tens };
    }
  }
  throw new Error('No data');
}

/** What falls where: rain, snow or ice (sleet and freezing rain). Ice wins, then snow. */
export function mergeTypes({ rain, snow, sleet, freezing }) {
  const types = new Uint8Array(rain.length);
  for (let i = 0; i < types.length; i++) {
    types[i] = sleet[i] || freezing[i] ? ICE : snow[i] ? SNOW : rain[i] ? RAIN : NONE;
  }
  return types;
}

/**
 * Gives each cell with precipitation the commonest type around it. Near freezing the model's types
 * change from cell to cell, which it can't really know, and which hides the snow line.
 */
export function smoothTypes(types, columns, rows, reach = SMOOTH) {
  const out = new Uint8Array(types.length);
  const below = [RAIN, SNOW, ICE].map(() => new Uint8Array(columns)); // per column, within reach of the row
  const count = (row, step) => {
    if (row < 0 || row >= rows) return;
    for (let x = 0, i = row * columns; x < columns; x++, i++) if (types[i]) below[types[i] - 1][x] += step;
  };
  for (let row = 0; row < reach; row++) count(row, 1);
  for (let y = 0; y < rows; y++) {
    count(y + reach, 1);
    count(y - reach - 1, -1);
    const sums = [0, 0, 0];
    for (let x = -reach; x < columns; x++) {
      for (let k = 0; k < 3; k++) {
        if (x + reach < columns) sums[k] += below[k][x + reach];
        if (x - reach - 1 >= 0) sums[k] -= below[k][x - reach - 1];
      }
      if (x < 0 || !types[y * columns + x]) continue;
      const [rain, snow, ice] = sums;
      out[y * columns + x] = snow >= rain && snow >= ice ? SNOW : ice > rain ? ICE : RAIN;
    }
  }
  return out;
}

/** Gives cells without precipitation the type nearest to them, since real rain never falls exactly where predicted. */
export function spreadTypes(types, columns, rows, coarse = COARSE, reach = SPREAD) {
  const wide = Math.ceil(columns / coarse);
  const high = Math.ceil(rows / coarse);
  const counts = new Uint8Array(wide * high * 4);
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < columns; x++) counts[(Math.floor(y / coarse) * wide + Math.floor(x / coarse)) * 4 + types[y * columns + x]]++;
  }
  const most = (rain, snow, ice) => (!(rain + snow + ice) ? NONE : ice >= rain && ice >= snow ? ICE : snow >= rain ? SNOW : RAIN);
  let cells = Uint8Array.from({ length: wide * high }, (_, i) => most(counts[i * 4 + RAIN], counts[i * 4 + SNOW], counts[i * 4 + ICE]));
  for (let pass = 0; pass < reach; pass++) {
    const next = cells.slice();
    for (let y = 0; y < high; y++) {
      for (let x = 0; x < wide; x++) {
        if (cells[y * wide + x]) continue;
        const near = [0, 0, 0, 0];
        for (let b = Math.max(0, y - 1); b <= Math.min(high - 1, y + 1); b++) {
          for (let a = Math.max(0, x - 1); a <= Math.min(wide - 1, x + 1); a++) near[cells[b * wide + a]]++;
        }
        next[y * wide + x] = most(near[RAIN], near[SNOW], near[ICE]);
      }
    }
    cells = next;
  }
  const out = types.slice();
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < columns; x++) out[y * columns + x] ||= cells[Math.floor(y / coarse) * wide + Math.floor(x / coarse)];
  }
  return out;
}

/** Where a field lies in a file, from its index: { from, to }. */
export function findField(index, name, hour) {
  const lines = index.trim().split('\n');
  const i = lines.findIndex(line => line.includes(`:${name}:${hour} hour fcst:`));
  if (i < 0 || !lines[i + 1]) throw new Error(`No ${name}`);
  const start = line => Number(line.split(':')[1]);
  return { from: start(lines[i]), to: start(lines[i + 1]) - 1 };
}

async function get(url, headers) {
  const response = await fetch(url, { headers, credentials: 'omit', signal: AbortSignal.timeout(TIMEOUT) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response;
}

/** The forecast that the run begun at `run` made for `hour` hours later, over the whole country. */
async function load({ run, hour, echoes }) {
  const [day, , time] = new Date(run).toISOString().replaceAll('-', '').split(/(T)/);
  const url = `${ARCHIVE}/hrrr.${day}/conus/hrrr.t${time.slice(0, 2)}z.wrfsfcf${String(hour).padStart(2, '0')}.grib2`;
  const index = await (await get(`${url}.idx`)).text();
  const part = async ({ from, to }) => new Uint8Array(await (await get(url, { Range: `bytes=${from}-${to}` })).arrayBuffer());

  // The four kinds lie side by side in the file, so one request brings them all
  const kinds = { snow: 'CSNOW:surface', sleet: 'CICEP:surface', freezing: 'CFRZR:surface', rain: 'CRAIN:surface' };
  const places = Object.fromEntries(Object.entries(kinds).map(([kind, name]) => [kind, findField(index, name, hour)]));
  const from = Math.min(...Object.values(places).map(p => p.from));
  const to = Math.max(...Object.values(places).map(p => p.to));
  const [kindBytes, echoBytes] = await Promise.all([
    part({ from, to }), echoes ? part(findField(index, 'REFD:1000 m above ground', hour)) : null]);

  let grid;
  const flags = {};
  for (const [kind, place] of Object.entries(places)) {
    const message = decode(kindBytes.subarray(place.from - from, place.to - from + 1));
    grid = message.grid;
    flags[kind] = message.values.map(value => (message.scale(value) >= 0.5 ? 1 : 0));
  }
  const types = spreadTypes(smoothTypes(mergeTypes(flags), grid.columns, grid.rows), grid.columns, grid.rows);
  if (!echoBytes) return { grid, types, echoes: null };
  const { values, scale } = decode(echoBytes);
  return { grid, types, echoes: Uint8Array.from(values, value => Math.max(0, Math.min(255, Math.round(scale(value) * PER_DBZ)))) };
}

if (typeof WorkerGlobalScope !== 'undefined' && globalThis instanceof WorkerGlobalScope) {
  addEventListener('message', async ({ data: { id, ...job } }) => {
    try {
      const result = await load(job);
      postMessage({ id, result }, [result.types.buffer, ...result.echoes ? [result.echoes.buffer] : []]);
    } catch (error) {
      postMessage({ id, error: error.message });
    }
  });
}
