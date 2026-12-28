// The map under the radar: OpenFreeMap's Liberty style, drawn by MapLibre, with larger names
// and our own night colors. The plain USGS map steps in whenever that can't be shown.
const VENDOR = 'vendor/maplibre/';
const PATIENCE_MS = 8000;
const NAME_SCALE = 1.55;

const NIGHT = {
  land: '#3b4763', built: '#4a5675', green: '#3a4f60', water: '#1d2842',
  road: '#76849f', mainRoad: '#9aa8cc', roadEdge: '#2b3550', border: '#a9b8dc',
  name: '#fff', waterName: '#a9c1ee', nameEdge: '#1b2438',
};

/** Scales a text size, whether it's a number or ['interpolate', ..., zoom, size, zoom, size]. */
export function scaleSize(size, by) {
  if (typeof size === 'number') return size * by;
  return size.map((part, i) => (i >= 4 && i % 2 === 0 ? part * by : part));
}

function nightColor(id, type) {
  if (id.startsWith('water')) return NIGHT.water;
  if (id.startsWith('boundary')) return NIGHT.border;
  if (id.includes('casing')) return NIGHT.roadEdge;
  if (/motorway|trunk/.test(id)) return NIGHT.mainRoad;
  if (type === 'line') return NIGHT.road;
  return /wood|grass|park|wetland|pitch|cemetery/.test(id) ? NIGHT.green : NIGHT.built;
}

/** Liberty with larger, bolder names, recolored for night if asked. Leaves `liberty` as it was. */
export function mapStyle(liberty, night) {
  const style = structuredClone(liberty);
  // Neither shaded relief nor 3D buildings suit a radar map
  delete style.sources.ne2_shaded;
  style.layers = style.layers.filter(l => l.type !== 'raster' && l.type !== 'fill-extrusion'
    && !(night && l.id === 'park_outline')); // its dots look like light rain
  for (const { id, type, layout = {}, paint } of style.layers) {
    const place = id.startsWith('label_');
    const water = id.startsWith('water');
    if (type === 'symbol' && (place || water)) {
      layout['text-size'] = scaleSize(layout['text-size'], NAME_SCALE);
      if (place) layout['text-font'] = ['Noto Sans Bold'];
      Object.assign(paint, { 'text-halo-color': '#fff', 'text-halo-width': 2, 'text-halo-blur': 0 });
    }
    if (!night) continue;
    if (type === 'background') paint['background-color'] = NIGHT.land;
    else if (type !== 'symbol') {
      delete paint['fill-pattern'];
      delete paint['fill-outline-color'];
      paint[`${type}-color`] = nightColor(id, type);
    } else if (!id.includes('shield') && !id.includes('arrow')) {
      Object.assign(paint, { 'text-color': water ? NIGHT.waterName : NIGHT.name, 'text-halo-color': NIGHT.nameEdge, 'text-halo-width': 2 });
      if (place) paint['icon-opacity'] = 0; // black dots
    }
  }
  return style;
}

/** False without WebGL, or when it would be drawn in slow software. */
function canDraw() {
  const options = { failIfMajorPerformanceCaveat: true };
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('webgl2', options) ?? canvas.getContext('webgl', options);
  context?.getExtension('WEBGL_lose_context')?.loseContext();
  return Boolean(context);
}

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    Object.assign(script, { src, async: false, onload: resolve, onerror: () => reject(new Error(src)) });
    document.head.append(script);
  });
}

async function loadLiberty() {
  const response = await fetch('vendor/openfreemap/liberty.json');
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

export async function addBaseMap(map, bigTiles) {
  const backup = L.tileLayer('https://basemap.nationalmap.gov/arcgis/rest/services/USGSTopo/MapServer/tile/{z}/{y}/{x}', {
    ...bigTiles,
    className: 'base-map', // recolored by CSS in dark mode
    attribution: 'Map: USGS',
  });
  const useBackup = on => { if (on !== map.hasLayer(backup)) map[on ? 'addLayer' : 'removeLayer'](backup); };

  const timer = setTimeout(useBackup, PATIENCE_MS, true);
  let layer;
  try {
    if (!canDraw()) throw new Error('No WebGL');
    const [liberty] = await Promise.all([
      loadLiberty(), loadScript(`${VENDOR}maplibre-gl.js`), loadScript(`${VENDOR}leaflet-maplibre-gl.js`)]);
    const isNight = () => document.documentElement.dataset.theme === 'dark';
    layer = L.maplibreGL({
      style: mapStyle(liberty, isNight()),
      pixelRatio: Math.min(devicePixelRatio, 2), // sharp enough, and far less to draw
      attributionControl: {
        customAttribution: 'OpenFreeMap © OpenMapTiles © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      },
    });
    layer.addTo(map);
    const drawing = layer.getMaplibreMap();

    // Whenever something failed, look whether there is a map to see
    let check = true;
    drawing.on('error', () => { check = true; if (!drawing.loaded()) useBackup(true); });
    drawing.on('idle', () => {
      if (!check) return;
      check = false;
      clearTimeout(timer);
      useBackup(!drawing.queryRenderedFeatures().length);
    });
    drawing.on('webglcontextlost', () => useBackup(true));
    drawing.on('webglcontextrestored', () => { check = true; });

    const restyle = options => drawing.setStyle(mapStyle(liberty, isNight()), options);
    new MutationObserver(() => restyle()).observe(document.documentElement, { attributeFilter: ['data-theme'] });
    addEventListener('reconnected', () => { if (map.hasLayer(backup)) { check = true; restyle({ diff: false }); } });
  } catch {
    clearTimeout(timer);
    if (layer) map.off(layer.getEvents(), layer);
    useBackup(true);
  }
}
