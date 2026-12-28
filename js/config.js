const KEY = 'simple-radar-location';

// The radar mosaic covers only the contiguous United States.
const BOUNDS = { south: 24, north: 50, west: -125, east: -66 };

function validate(lat, lon, name) {
  if (![lat, lon].every(Number.isFinite)) return null;
  if (lat < BOUNDS.south || lat > BOUNDS.north) return null;
  if (lon < BOUNDS.west || lon > BOUNDS.east) return null;
  name = typeof name === 'string' ? name.trim().slice(0, 40) : '';
  if (!name) return null;
  return { lat: Number(lat.toFixed(4)), lon: Number(lon.toFixed(4)), name };
}

/** Parses "#lat=..&lon=..&name=..". Returns null if anything is missing or invalid. */
export function parseSetup(hash) {
  const p = new URLSearchParams(hash.replace(/^#/, ''));
  if (!p.get('lat') || !p.get('lon')) return null;
  return validate(Number(p.get('lat')), Number(p.get('lon')), p.get('name'));
}

export function isSetupLink(hash) {
  const p = new URLSearchParams(hash.replace(/^#/, ''));
  return p.has('lat') || p.has('lon');
}

/** Applies a setup link if there is one, then returns { place, badLink }. */
export function loadPlace() {
  let badLink = false;
  if (isSetupLink(location.hash)) {
    const place = parseSetup(location.hash);
    if (place) localStorage.setItem(KEY, JSON.stringify(place));
    else badLink = true;
    history.replaceState(null, '', location.pathname + location.search);
  }
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    return { place: saved && validate(saved.lat, saved.lon, saved.name), badLink };
  } catch {
    return { place: null, badLink };
  }
}
