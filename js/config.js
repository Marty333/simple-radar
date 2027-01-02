const KEY = 'simple-radar-location';
const FAVORITES_KEY = 'simple-radar-favorites';
export const MAX_FAVORITES = 9;

// The radar mosaic covers only the contiguous United States.
const BOUNDS = { south: 24, north: 50, west: -125, east: -66 };

/** Returns { lat, lon, name }, or null if anything is invalid or outside the radar area. */
export function makePlace(lat, lon, name) {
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
  return makePlace(Number(p.get('lat')), Number(p.get('lon')), p.get('name'));
}

export function isSetupLink(hash) {
  const p = new URLSearchParams(hash.replace(/^#/, ''));
  return p.has('lat') || p.has('lon');
}

export const saveHome = place => localStorage.setItem(KEY, JSON.stringify(place));
export const forgetHome = () => localStorage.removeItem(KEY);

/** Applies a setup link if there is one, then returns { place, badLink }. */
export function loadPlace() {
  let badLink = false;
  if (isSetupLink(location.hash)) {
    const place = parseSetup(location.hash);
    if (place) saveHome(place);
    else badLink = true;
    history.replaceState(null, '', location.pathname + location.search);
  }
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    return { place: saved && makePlace(saved.lat, saved.lon, saved.name), badLink };
  } catch {
    return { place: null, badLink };
  }
}

/** Reads saved favorites, dropping anything invalid. */
export function parseFavorites(json) {
  try {
    return JSON.parse(json).map(p => makePlace(p.lat, p.lon, p.name)).filter(Boolean).slice(0, MAX_FAVORITES);
  } catch {
    return [];
  }
}

export const loadFavorites = () => parseFavorites(localStorage.getItem(FAVORITES_KEY));
export const saveFavorites = list => localStorage.setItem(FAVORITES_KEY, JSON.stringify(list));
