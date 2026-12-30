/**
 * Aurora Real-World Engine v3.6 — Shared Natural Earth Cartography & Texture Baker
 * Pure Vanilla ES Module using offline d3-geo + topojson-client + Natural Earth TopoJSON.
 * Includes version-keyed IndexedDB cache (ggie_engine_tex_v36) for Stage-2 Earth textures
 * with safe no-op fallback in Node/restricted contexts.
 * Zero-Build, Zero Emoji, Zero roundRect, graceful Node.js fallback.
 */

import * as d3Geo from '../vendor/d3-geo.min.js';
import * as topojson from '../vendor/topojson-client.min.js';

const DEG2RAD = Math.PI / 180;

const WORLD_TOPO_URL = new URL('../geo/world-110m.topo.json', import.meta.url).href;
const ASIA_TOPO_URL = new URL('../geo/asia-thailand-50m.topo.json', import.meta.url).href;

// Major physical mountain ranges [latDeg, lonDeg] for realistic relief shading
const RELIEF_CHAINS = {
  asia: [
    { name: 'himalayas', pts: [[34.5, 73], [32.0, 77], [30.2, 81], [28.6, 85], [28.0, 89], [28.2, 93], [29.1, 97]], width: 4.5 },
    { name: 'tibet', pts: [[34.5, 82], [33.5, 89], [33.0, 96]], width: 6.0 },
    { name: 'thanon-thong-chai', pts: [[20.2, 98.2], [18.5, 98.5], [16.9, 98.7]], width: 1.5 },
    { name: 'tenasserim', pts: [[16.8, 98.3], [14.5, 98.9], [12.1, 99.3], [9.8, 98.9]], width: 1.4 },
    { name: 'dong-phaya-yen', pts: [[17.3, 101.2], [15.8, 101.4], [14.5, 101.7]], width: 1.2 },
    { name: 'annamite', pts: [[19.5, 104.2], [17.4, 106.0], [15.2, 107.6], [12.4, 108.4]], width: 1.8 }
  ]
};

// Major population/city-light hubs [lat, lon, intensity, radiusDeg] for realistic night-side glow
const CITY_LIGHT_CLUSTERS = [
  // East Asia
  [35.7, 139.7, 1.0, 3.2], [34.7, 135.5, 0.85, 2.2], [37.5, 127.0, 0.88, 2.2],
  [39.9, 116.4, 0.95, 3.6], [31.2, 121.5, 1.0, 3.4], [23.1, 113.3, 0.92, 3.0],
  [25.0, 121.5, 0.78, 1.6], [30.6, 104.1, 0.65, 2.4], [34.3, 108.9, 0.62, 2.2],
  // SE Asia & Thailand
  [13.75, 100.5, 0.82, 1.8], [18.8, 99.0, 0.45, 1.2], [10.8, 106.7, 0.65, 1.7],
  [21.0, 105.8, 0.65, 1.7], [1.35, 103.8, 0.78, 1.6], [3.1, 101.7, 0.65, 1.5],
  [-6.2, 106.8, 0.76, 2.0], [14.6, 121.0, 0.68, 1.5],
  // South Asia
  [28.6, 77.2, 0.95, 3.5], [19.1, 72.9, 0.85, 2.6], [22.6, 88.4, 0.82, 2.4],
  [13.1, 80.3, 0.72, 2.0], [24.9, 67.0, 0.68, 1.9], [31.5, 74.3, 0.72, 2.2],
  [12.9, 77.6, 0.72, 1.9], [23.8, 90.4, 0.76, 1.8],
  // Middle East & Europe
  [25.2, 55.3, 0.72, 1.8], [24.7, 46.7, 0.58, 1.8], [30.0, 31.2, 0.85, 2.2],
  [41.0, 29.0, 0.75, 2.0], [51.5, -0.1, 0.95, 3.4], [48.9, 2.35, 0.92, 3.4],
  [52.5, 13.4, 0.86, 3.2], [45.5, 9.2, 0.82, 2.6], [40.4, -3.7, 0.74, 2.4],
  [55.75, 37.6, 0.86, 3.0], [50.4, 30.5, 0.62, 2.2], [52.2, 21.0, 0.68, 2.2],
  // Africa
  [6.5, 3.4, 0.58, 1.7], [-26.2, 28.0, 0.62, 1.8], [33.6, -7.6, 0.52, 1.5],
  [36.8, 3.0, 0.52, 1.5], [-1.3, 36.8, 0.42, 1.4],
  // North America
  [40.7, -74.0, 1.0, 4.2], [41.9, -87.6, 0.88, 3.5], [29.8, -95.4, 0.82, 2.8],
  [34.0, -118.2, 0.92, 3.2], [37.8, -122.4, 0.78, 2.2], [43.7, -79.4, 0.76, 2.6],
  [25.8, -80.2, 0.74, 2.0], [19.4, -99.1, 0.80, 2.2], [33.7, -84.4, 0.72, 2.6],
  [47.6, -122.3, 0.65, 2.0], [39.7, -105.0, 0.55, 2.0],
  // South America & Australia
  [-23.5, -46.6, 0.84, 2.6], [-22.9, -43.2, 0.70, 1.8], [-34.6, -58.4, 0.74, 2.2],
  [-12.0, -77.0, 0.52, 1.6], [4.7, -74.1, 0.50, 1.5], [-33.4, -70.6, 0.55, 1.6],
  [-33.9, 151.2, 0.70, 2.0], [-37.8, 145.0, 0.64, 1.8], [-27.5, 153.0, 0.52, 1.5],
  [-31.9, 115.9, 0.48, 1.4]
];

// Physical biome centers (deserts & high mountain plateaus) for offline Equirectangular baking
const DESERT_ZONES = [
  [23.5, 12.0, 28.0, 9.5, 0.95],  // Sahara
  [23.5, 46.0, 12.5, 8.0, 0.90],  // Arabia
  [38.5, 62.0, 14.0, 7.5, 0.70],  // Kara-Kum / Central Asia
  [41.5, 102.0, 14.0, 6.2, 0.78], // Gobi / Taklamakan
  [-24.0, 132.0, 16.0, 9.0, 0.82],// Australian Outback
  [-23.0, 18.0, 7.5, 6.5, 0.65],  // Kalahari / Namib
  [34.0, -112.0, 8.5, 7.0, 0.65], // Mojave / Sonoran
  [-24.0, -69.5, 2.6, 8.5, 0.72]  // Atacama
];

const HIGHLAND_ZONES = [
  [32.5, 88.0, 15.0, 6.0, 1.0],   // Tibetan Plateau & Himalayas
  [39.0, 72.0, 7.0, 4.5, 0.75],   // Pamir / Hindu Kush
  [46.5, 10.5, 6.0, 2.5, 0.62],   // Alps
  [-18.0, -69.5, 3.8, 22.0, 0.90],// Andes
  [43.0, -110.0, 6.5, 14.0, 0.72],// Rockies
  [9.5, 39.5, 5.5, 5.5, 0.58],    // Ethiopian Highlands
  [68.0, -42.0, 14.0, 12.0, 0.85] // Greenland Ice Cap
];

let geoState = {
  ready: false,
  loading: false,
  worldTopo: null,
  asiaTopo: null,
  worldCountries: null,
  worldLand: null,
  asiaCountries: null,
  asiaLand: null,
  thailandFeature: null
};
let loadPromise = null;

function decodeTopologies(worldTopo, asiaTopo) {
  const worldCountries = topojson.feature(worldTopo, worldTopo.objects.countries);
  const worldLand = worldTopo.objects.land
    ? topojson.feature(worldTopo, worldTopo.objects.land)
    : topojson.merge(worldTopo, worldTopo.objects.countries.geometries);
  const asiaCountries = topojson.feature(asiaTopo, asiaTopo.objects.countries);
  const asiaLand = topojson.merge(asiaTopo, asiaTopo.objects.countries.geometries);
  const thailandFeature = asiaCountries.features.find((f) => String(f.id) === '764') || null;
  geoState = {
    ready: true,
    loading: false,
    worldTopo,
    asiaTopo,
    worldCountries,
    worldLand,
    asiaCountries,
    asiaLand,
    thailandFeature
  };
  return geoState;
}

export function setGeoDataSync(worldTopo, asiaTopo) {
  if (!worldTopo || !asiaTopo) return geoState;
  return decodeTopologies(worldTopo, asiaTopo);
}

export function getGeoData() {
  return geoState;
}

function decodeWorldOnly(worldTopo) {
  const worldCountries = topojson.feature(worldTopo, worldTopo.objects.countries);
  const worldLand = worldTopo.objects.land
    ? topojson.feature(worldTopo, worldTopo.objects.land)
    : topojson.merge(worldTopo, worldTopo.objects.countries.geometries);
  geoState = {
    ...geoState,
    ready: true,
    loading: false,
    worldTopo,
    worldCountries,
    worldLand
  };
  return geoState;
}

let worldLoadPromise = null;
export async function loadWorldGeoData() {
  if (geoState.ready && geoState.worldTopo) return geoState;
  if (worldLoadPromise) return worldLoadPromise;
  geoState.loading = true;
  worldLoadPromise = (async () => {
    try {
      const wRes = await fetch(WORLD_TOPO_URL);
      if (!wRes.ok) {
        throw new Error(`World TopoJSON fetch failed: world=${wRes.status}`);
      }
      const worldTopo = await wRes.json();
      return decodeWorldOnly(worldTopo);
    } catch (err) {
      geoState.loading = false;
      worldLoadPromise = null;
      throw err;
    }
  })();
  return worldLoadPromise;
}

export async function loadGeoData() {
  if (geoState.ready && geoState.asiaTopo) return geoState;
  if (loadPromise) return loadPromise;
  geoState.loading = true;
  loadPromise = (async () => {
    try {
      const [wRes, aRes] = await Promise.all([
        fetch(WORLD_TOPO_URL),
        fetch(ASIA_TOPO_URL)
      ]);
      if (!wRes.ok || !aRes.ok) {
        throw new Error(`TopoJSON fetch failed: world=${wRes.status}, asia=${aRes.status}`);
      }
      const [worldTopo, asiaTopo] = await Promise.all([wRes.json(), aRes.json()]);
      return decodeTopologies(worldTopo, asiaTopo);
    } catch (err) {
      geoState.loading = false;
      loadPromise = null;
      throw err;
    }
  })();
  return loadPromise;
}

function makeGeoBoxFeature(lonMin, latMin, lonMax, latMax) {
  // d3-geo spherical polygons use CLOCKWISE winding for exterior rings smaller than a hemisphere
  return {
    type: 'Feature',
    properties: {},
    geometry: {
      type: 'Polygon',
      coordinates: [[
        [lonMin, latMin],
        [lonMin, latMax],
        [lonMax, latMax],
        [lonMax, latMin],
        [lonMin, latMin]
      ]]
    }
  };
}

/**
 * Creates a d3-geo projection fitted cleanly inside rect { x, y, w, h }.
 * Supported kinds: 'naturalEarth1', 'asiaMercator', 'conicConformal', 'orthographic'
 */
export function createGeoProjection(kind, rect, opts = {}) {
  const pad = opts.pad ?? 0;
  const x0 = rect.x + pad;
  const y0 = rect.y + pad;
  const x1 = Math.max(x0 + 10, rect.x + rect.w - pad);
  const y1 = Math.max(y0 + 10, rect.y + rect.h - pad);

  let projection;
  if (kind === 'asiaMercator') {
    const bounds = opts.bounds || [66, -10, 126, 40];
    projection = d3Geo.geoMercator().fitExtent(
      [[x0, y0], [x1, y1]],
      makeGeoBoxFeature(bounds[0], bounds[1], bounds[2], bounds[3])
    );
  } else if (kind === 'conicConformal') {
    const bounds = opts.bounds || [66, -10, 126, 40];
    projection = d3Geo.geoConicConformal()
      .parallels([10, 28])
      .rotate([-(bounds[0] + bounds[2]) * 0.5, 0])
      .fitExtent([[x0, y0], [x1, y1]], makeGeoBoxFeature(bounds[0], bounds[1], bounds[2], bounds[3]));
  } else if (kind === 'orthographic') {
    const cx = (x0 + x1) * 0.5;
    const cy = (y0 + y1) * 0.5;
    const r = Math.min(x1 - x0, y1 - y0) * 0.48;
    projection = d3Geo.geoOrthographic()
      .translate([cx, cy])
      .scale(r)
      .clipAngle(90)
      .rotate([-(opts.yawDeg ?? 100), -(opts.pitchDeg ?? 14), 0]);
  } else {
    projection = d3Geo.geoNaturalEarth1().fitExtent(
      [[x0, y0], [x1, y1]],
      opts.fitObject || { type: 'Sphere' }
    );
  }

  return {
    projection,
    path: (ctx) => d3Geo.geoPath(projection, ctx),
    project: (lon, lat) => {
      const p = projection([lon, lat]);
      return p ? { x: p[0], y: p[1], valid: true } : { x: NaN, y: NaN, valid: false };
    },
    invert: (px, py) => {
      if (typeof projection.invert !== 'function') return null;
      const ll = projection.invert([px, py]);
      return ll && Number.isFinite(ll[0]) && Number.isFinite(ll[1]) ? { lon: ll[0], lat: ll[1] } : null;
    }
  };
}

// Offscreen basemap caches
const basemapCache = new Map();

function getOrBuildCache(key, width, height, dpr, drawFn) {
  if (typeof document === 'undefined') return null;
  const hit = basemapCache.get(key);
  if (hit) return hit;
  if (basemapCache.size > 8) {
    const firstKey = basemapCache.keys().next().value;
    basemapCache.delete(firstKey);
  }
  const off = document.createElement('canvas');
  off.width = Math.max(1, Math.round(width * dpr));
  off.height = Math.max(1, Math.round(height * dpr));
  const octx = off.getContext('2d');
  if (!octx) return null;
  octx.setTransform(dpr, 0, 0, dpr, 0, 0);
  drawFn(octx);
  basemapCache.set(key, off);
  return off;
}

function paintWorldBasemap(ctx, w, h, geoProj, isDark) {
  const geoPath = geoProj.path(ctx);
  const sphere = { type: 'Sphere' };

  // Ocean sphere backdrop with polar-to-equator bathymetry gradient
  ctx.save();
  ctx.beginPath();
  geoPath(sphere);
  const og = ctx.createLinearGradient(0, 0, 0, h);
  if (isDark) {
    og.addColorStop(0, '#071b30');
    og.addColorStop(0.28, '#092e4e');
    og.addColorStop(0.5, '#0b3c61');
    og.addColorStop(0.72, '#092e4e');
    og.addColorStop(1, '#071b30');
  } else {
    og.addColorStop(0, '#a8d8f0');
    og.addColorStop(0.28, '#c8e6f7');
    og.addColorStop(0.5, '#dcf0fb');
    og.addColorStop(0.72, '#c8e6f7');
    og.addColorStop(1, '#a8d8f0');
  }
  ctx.fillStyle = og;
  ctx.fill();
  ctx.clip();

  // Subtle graticule lines
  const graticule = d3Geo.geoGraticule().step([30, 30]);
  ctx.strokeStyle = isDark ? 'rgba(186, 230, 253, 0.14)' : 'rgba(15, 23, 42, 0.12)';
  ctx.lineWidth = 0.7;
  ctx.beginPath();
  geoPath(graticule());
  ctx.stroke();

  // Highlight Equator subtly
  const eq = { type: 'LineString', coordinates: [[-180, 0], [-90, 0], [0, 0], [90, 0], [180, 0]] };
  ctx.strokeStyle = isDark ? 'rgba(226, 232, 240, 0.28)' : 'rgba(30, 58, 138, 0.25)';
  ctx.lineWidth = 1.0;
  ctx.setLineDash([5, 4]);
  ctx.beginPath();
  geoPath(eq);
  ctx.stroke();
  ctx.setLineDash([]);

  // Continental shelf halo around real Natural Earth land
  ctx.strokeStyle = isDark ? 'rgba(56, 189, 248, 0.16)' : 'rgba(14, 165, 233, 0.24)';
  ctx.lineWidth = 5.5;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  geoPath(geoState.worldLand);
  ctx.stroke();

  // Physical latitude-toned land fill
  ctx.beginPath();
  geoPath(geoState.worldLand);
  const lg = ctx.createLinearGradient(0, 0, 0, h);
  if (isDark) {
    lg.addColorStop(0.0, '#64748b');
    lg.addColorStop(0.14, '#36495c');
    lg.addColorStop(0.32, '#3d4f49');
    lg.addColorStop(0.50, '#2c4a3e');
    lg.addColorStop(0.68, '#465249');
    lg.addColorStop(0.86, '#4f6274');
    lg.addColorStop(1.0, '#94a3b8');
  } else {
    lg.addColorStop(0.0, '#eef2f6');
    lg.addColorStop(0.16, '#cfd8cf');
    lg.addColorStop(0.32, '#d8cfb2');
    lg.addColorStop(0.50, '#b5cfa9');
    lg.addColorStop(0.68, '#d4cda8');
    lg.addColorStop(0.86, '#cbd5e1');
    lg.addColorStop(1.0, '#f1f5f9');
  }
  ctx.fillStyle = lg;
  ctx.fill();

  // Faint country borders
  ctx.strokeStyle = isDark ? 'rgba(148, 163, 184, 0.24)' : 'rgba(71, 85, 105, 0.26)';
  ctx.lineWidth = 0.5;
  ctx.beginPath();
  geoPath(geoState.worldCountries);
  ctx.stroke();

  // Crisp coastline stroke
  ctx.strokeStyle = isDark ? 'rgba(186, 230, 253, 0.42)' : 'rgba(51, 65, 85, 0.48)';
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  geoPath(geoState.worldLand);
  ctx.stroke();
  ctx.restore();

  // Outer sphere border
  ctx.strokeStyle = isDark ? 'rgba(148, 163, 184, 0.34)' : 'rgba(30, 41, 59, 0.28)';
  ctx.lineWidth = 1.0;
  ctx.beginPath();
  geoPath(sphere);
  ctx.stroke();
}

/**
 * Draws a cached Natural Earth 1 world basemap inside rect.
 * Returns { ready, geoProj } for live overlays & streamline placement.
 */
export function drawWorldBasemap(ctx, rect, opts = {}) {
  const isDark = opts.isDark !== false;
  const dpr = Math.max(1, Math.min(2, opts.dpr || 1));
  const geoProj = createGeoProjection('naturalEarth1', rect, { pad: opts.pad ?? 2 });
  if (!geoState.ready || !geoState.worldLand) {
    return { ready: false, geoProj };
  }

  const w = Math.max(10, Math.round(rect.w));
  const h = Math.max(10, Math.round(rect.h));
  const key = `world:${w}x${h}@${dpr}:${isDark ? 'd' : 'l'}`;
  const off = getOrBuildCache(key, w, h, dpr, (octx) => {
    const localProj = createGeoProjection('naturalEarth1', { x: 0, y: 0, w, h }, { pad: opts.pad ?? 2 });
    paintWorldBasemap(octx, w, h, localProj, isDark);
  });

  if (off) {
    ctx.drawImage(off, rect.x, rect.y, w, h);
  } else {
    paintWorldBasemap(ctx, w, h, geoProj, isDark);
  }
  return { ready: true, geoProj };
}

function paintAsiaBasemap(ctx, w, h, geoProj, isDark, highlightThailand = true) {
  const geoPath = geoProj.path(ctx);

  // Bathymetric ocean backdrop
  const og = ctx.createLinearGradient(0, 0, 0, h);
  if (isDark) {
    og.addColorStop(0, '#0a2d4a');
    og.addColorStop(0.45, '#07243d');
    og.addColorStop(1, '#041628');
  } else {
    og.addColorStop(0, '#cbe9f8');
    og.addColorStop(0.5, '#a8daf4');
    og.addColorStop(1, '#8cc9ec');
  }
  ctx.fillStyle = og;
  ctx.fillRect(0, 0, w, h);

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, w, h);
  ctx.clip();

  // Graticule lines (10 deg grid)
  const graticule = d3Geo.geoGraticule().step([10, 10]);
  ctx.strokeStyle = isDark ? 'rgba(186, 230, 253, 0.14)' : 'rgba(15, 23, 42, 0.12)';
  ctx.lineWidth = 0.7;
  ctx.setLineDash([3, 4]);
  ctx.beginPath();
  geoPath(graticule());
  ctx.stroke();
  ctx.setLineDash([]);

  // Continental shelf shallow-water glow (Gulf of Thailand, Sunda Shelf, Andaman)
  ctx.strokeStyle = isDark ? 'rgba(45, 212, 191, 0.16)' : 'rgba(56, 189, 248, 0.42)';
  ctx.lineWidth = 9.0;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  geoPath(geoState.asiaLand);
  ctx.stroke();

  ctx.strokeStyle = isDark ? 'rgba(56, 189, 248, 0.18)' : 'rgba(125, 211, 252, 0.48)';
  ctx.lineWidth = 4.0;
  ctx.beginPath();
  geoPath(geoState.asiaLand);
  ctx.stroke();

  // Physical land shading (cooler north highlands -> lush tropical SE Asia)
  const lg = ctx.createLinearGradient(0, 0, 0, h);
  if (isDark) {
    lg.addColorStop(0.0, '#444c58');
    lg.addColorStop(0.32, '#304347');
    lg.addColorStop(0.66, '#234039');
    lg.addColorStop(1.0, '#1f3932');
  } else {
    lg.addColorStop(0.0, '#dcd6c4');
    lg.addColorStop(0.35, '#cce0be');
    lg.addColorStop(0.70, '#b5d6a7');
    lg.addColorStop(1.0, '#a6cfa0');
  }
  ctx.fillStyle = lg;
  ctx.beginPath();
  geoPath(geoState.asiaLand);
  ctx.fill();

  // Shaded relief chains (Himalayas, Tibet, Thanon Thong Chai, Tenasserim, Dong Phaya Yen, Annamite)
  for (const chain of RELIEF_CHAINS.asia) {
    const pts = chain.pts.map(([lat, lon]) => geoProj.project(lon, lat)).filter((p) => p.valid);
    if (pts.length < 2) continue;
    const isMajor = chain.name === 'himalayas' || chain.name === 'tibet';
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = isDark
      ? (isMajor ? 'rgba(148, 163, 184, 0.24)' : 'rgba(148, 163, 184, 0.20)')
      : (isMajor ? 'rgba(120, 113, 108, 0.30)' : 'rgba(100, 116, 139, 0.24)');
    ctx.lineWidth = isMajor ? chain.width * 3.0 : chain.width * 2.2;
    ctx.beginPath();
    pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.stroke();

    ctx.strokeStyle = isDark ? 'rgba(226, 232, 240, 0.38)' : 'rgba(71, 85, 105, 0.42)';
    ctx.lineWidth = isMajor ? 1.8 : 1.15;
    ctx.beginPath();
    pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.stroke();
    ctx.restore();
  }

  // Country borders
  ctx.strokeStyle = isDark ? 'rgba(148, 163, 184, 0.32)' : 'rgba(71, 85, 105, 0.34)';
  ctx.lineWidth = 0.7;
  ctx.beginPath();
  geoPath(geoState.asiaCountries);
  ctx.stroke();

  // Thailand highlighted cleanly with emerald tint
  if (highlightThailand && geoState.thailandFeature) {
    ctx.fillStyle = isDark ? 'rgba(16, 185, 129, 0.28)' : 'rgba(16, 185, 129, 0.24)';
    ctx.strokeStyle = isDark ? '#34d399' : '#059669';
    ctx.lineWidth = 1.65;
    ctx.beginPath();
    geoPath(geoState.thailandFeature);
    ctx.fill();
    ctx.stroke();
  }

  // Outer coastline ink
  ctx.strokeStyle = isDark ? 'rgba(186, 230, 253, 0.46)' : 'rgba(30, 41, 59, 0.48)';
  ctx.lineWidth = 0.95;
  ctx.beginPath();
  geoPath(geoState.asiaLand);
  ctx.stroke();
  ctx.restore();

  // Frame border
  ctx.strokeStyle = isDark ? 'rgba(148, 163, 184, 0.32)' : 'rgba(15, 23, 42, 0.25)';
  ctx.lineWidth = 1.0;
  ctx.strokeRect(0, 0, w, h);
}

/**
 * Draws the high-resolution Natural Earth 50m Asia-Thailand basemap (cached offscreen).
 */
export function drawAsiaThailandBasemap(ctx, rect, opts = {}) {
  const isDark = opts.isDark !== false;
  const dpr = Math.max(1, Math.min(2, opts.dpr || 1));
  const bounds = opts.bounds || [66, -10, 126, 40];
  const highlightThailand = opts.highlightThailand !== false;
  const geoProj = createGeoProjection('asiaMercator', rect, { bounds, pad: 0 });
  if (!geoState.ready || !geoState.asiaLand) {
    return { ready: false, geoProj };
  }

  const w = Math.max(10, Math.round(rect.w));
  const h = Math.max(10, Math.round(rect.h));
  const key = `asia:${w}x${h}@${dpr}:${isDark ? 'd' : 'l'}:${bounds.join(',')}:${highlightThailand ? '1' : '0'}`;
  const off = getOrBuildCache(key, w, h, dpr, (octx) => {
    const localProj = createGeoProjection('asiaMercator', { x: 0, y: 0, w, h }, { bounds, pad: 0 });
    paintAsiaBasemap(octx, w, h, localProj, isDark, highlightThailand);
  });

  if (off) {
    ctx.drawImage(off, rect.x, rect.y, w, h);
  } else {
    paintAsiaBasemap(ctx, w, h, geoProj, isDark, highlightThailand);
  }
  return { ready: true, geoProj };
}

/**
 * Deterministic lightweight 2D value noise for procedural land biome variation
 */
function hash2(x, y) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}
function valueNoise2(x, y) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy);
  const b = hash2(ix + 1, iy);
  const c = hash2(ix, iy + 1);
  const d = hash2(ix + 1, iy + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/**
 * Bakes high-resolution offline Equirectangular textures from Natural Earth vector land:
 * - albedoCanvas: deep-to-shelf ocean bathymetry + rainforests/deserts/highlands/polar ice + borders
 * - landMaskCanvas: R=255 for land, R=0 for ocean (used by GLSL specular highlight)
 * - nightLightsCanvas: warm city-light clusters masked strictly onto land
 */
export function bakePhysicalEarthTextures(width = 2048, height = 1024) {
  if (typeof document === 'undefined' || !geoState.ready || !geoState.worldLand) {
    return null;
  }

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = width;
  albedoCanvas.height = height;
  const actx = albedoCanvas.getContext('2d');

  const landMaskCanvas = document.createElement('canvas');
  landMaskCanvas.width = width;
  landMaskCanvas.height = height;
  const mctx = landMaskCanvas.getContext('2d');

  const nightLightsCanvas = document.createElement('canvas');
  nightLightsCanvas.width = width;
  nightLightsCanvas.height = height;
  const nctx = nightLightsCanvas.getContext('2d');

  const proj = d3Geo.geoEquirectangular()
    .scale(width / (2 * Math.PI))
    .translate([width * 0.5, height * 0.5]);
  const aPath = d3Geo.geoPath(proj, actx);
  const mPath = d3Geo.geoPath(proj, mctx);
  const nPath = d3Geo.geoPath(proj, nctx);

  // 1) Land mask (black ocean, white land)
  mctx.fillStyle = '#000000';
  mctx.fillRect(0, 0, width, height);
  mctx.fillStyle = '#ffffff';
  mctx.beginPath();
  mPath(geoState.worldLand);
  mctx.fill();

  // 2) Vibrant NASA Blue-Marble ocean bathymetry base + glowing turquoise continental shelf halo
  const oceanG = actx.createLinearGradient(0, 0, 0, height);
  oceanG.addColorStop(0.0, '#134778');
  oceanG.addColorStop(0.18, '#0e3c6b');
  oceanG.addColorStop(0.50, '#0a3868');
  oceanG.addColorStop(0.82, '#0e3c6b');
  oceanG.addColorStop(1.0, '#134778');
  actx.fillStyle = oceanG;
  actx.fillRect(0, 0, width, height);

  // Rich continental shelf bathymetry rings
  actx.strokeStyle = 'rgba(22, 146, 200, 0.48)';
  actx.lineWidth = Math.max(6, width * 0.015);
  actx.lineJoin = 'round';
  actx.beginPath();
  aPath(geoState.worldLand);
  actx.stroke();

  actx.strokeStyle = 'rgba(54, 194, 226, 0.44)';
  actx.lineWidth = Math.max(3, width * 0.0055);
  actx.beginPath();
  aPath(geoState.worldLand);
  actx.stroke();

  // Subtle ocean mid-basin texture
  const mData = mctx.getImageData(0, 0, width, height).data;
  const aImg = actx.getImageData(0, 0, width, height);
  const aData = aImg.data;

  for (let py = 0; py < height; py += 1) {
    const lat = 90 - (py / height) * 180;
    const absLat = Math.abs(lat);
    for (let px = 0; px < width; px += 1) {
      const idx = (py * width + px) * 4;
      const isLand = mData[idx] > 120;
      const lon = (px / width) * 360 - 180;
      const n1 = valueNoise2((lon + 180) * 0.09, (lat + 90) * 0.09);
      const n2 = valueNoise2((lon + 180) * 0.24, (lat + 90) * 0.24);
      const grain = (n1 * 0.65 + n2 * 0.35) - 0.5;

      if (!isLand) {
        // Gentle oceanic depth variation + polar sea-ice tint near ±80°
        const iceT = absLat > 78 ? Math.min(1, (absLat - 78) / 8) : 0;
        const dr = grain * 10;
        const dg = grain * 18;
        const db = grain * 24;
        aData[idx] = Math.max(0, Math.min(255, aData[idx] + dr + iceT * 185));
        aData[idx + 1] = Math.max(0, Math.min(255, aData[idx + 1] + dg + iceT * 175));
        aData[idx + 2] = Math.max(0, Math.min(255, aData[idx + 2] + db + iceT * 155));
        aData[idx + 3] = 255;
        continue;
      }

      // Base physical biome gradient from equator (vibrant emerald) to boreal/tundra to polar ice
      let r = 34; let g = 114; let b = 56;
      if (absLat < 16) {
        // Tropical rainforest & monsoon emerald
        r = 28 + grain * 24;
        g = 122 + grain * 34;
        b = 52 + grain * 16;
      } else if (absLat < 38) {
        const t = (absLat - 16) / 22;
        r = (28 + t * 58) + grain * 30;
        g = (122 + t * 14) + grain * 28;
        b = (52 + t * 18) + grain * 16;
      } else if (absLat < 64) {
        const t = (absLat - 38) / 26;
        r = (76 + t * 18) + grain * 26;
        g = (118 - t * 14) + grain * 24;
        b = (64 + t * 14) + grain * 16;
      } else {
        // Sub-polar tundra -> ice sheet
        const t = Math.min(1, (absLat - 64) / 14);
        r = 132 + t * 108 + grain * 18;
        g = 142 + t * 102 + grain * 16;
        b = 138 + t * 112 + grain * 16;
      }

      // Desert zones (Sahara, Arabia, Gobi, Outback, Atacama, Mojave)
      let desertW = 0;
      for (const [dLat, dLon, rLon, rLat, str] of DESERT_ZONES) {
        const dx = (lon - dLon) / rLon;
        const dy = (lat - dLat) / rLat;
        const d2 = dx * dx + dy * dy;
        if (d2 < 1.35) {
          const wgt = Math.max(0, 1 - d2 / 1.35) * str;
          if (wgt > desertW) desertW = wgt;
        }
      }
      if (desertW > 0) {
        const ds = Math.min(1, desertW * (0.85 + n1 * 0.35));
        r = r + (212 + grain * 22 - r) * ds;
        g = g + (178 + grain * 20 - g) * ds;
        b = b + (124 + grain * 18 - b) * ds;
      }

      // Mountain highlands & snow-capped plateaus (Himalayas, Andes, Rockies, Alps, Greenland)
      let mtnW = 0;
      for (const [hLat, hLon, rLon, rLat, str] of HIGHLAND_ZONES) {
        const dx = (lon - hLon) / rLon;
        const dy = (lat - hLat) / rLat;
        const d2 = dx * dx + dy * dy;
        if (d2 < 1.25) {
          const wgt = Math.max(0, 1 - d2 / 1.25) * str;
          if (wgt > mtnW) mtnW = wgt;
        }
      }
      if (mtnW > 0) {
        const snowLine = hIsPolar(lat, lon) ? 0.25 : 0.62;
        const rockT = Math.min(1, mtnW * 1.15);
        r = r + (132 + grain * 28 - r) * rockT;
        g = g + (120 + grain * 24 - g) * rockT;
        b = b + (108 + grain * 20 - b) * rockT;
        if (mtnW > snowLine) {
          const sT = Math.min(1, (mtnW - snowLine) / (1 - snowLine + 0.05));
          r = r + (232 - r) * sT;
          g = g + (238 - g) * sT;
          b = b + (246 - b) * sT;
        }
      }

      // Antarctica full polar ice cap
      if (lat < -65) {
        const iceT = Math.min(1, (-65 - lat) / 8);
        r = r + (226 - r) * iceT;
        g = g + (234 - g) * iceT;
        b = b + (244 - b) * iceT;
      }

      aData[idx] = Math.max(0, Math.min(255, r));
      aData[idx + 1] = Math.max(0, Math.min(255, g));
      aData[idx + 2] = Math.max(0, Math.min(255, b));
      aData[idx + 3] = 255;
    }
  }
  actx.putImageData(aImg, 0, 0);

  // Subtle Natural Earth country borders & crisp coastline stroke
  actx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
  actx.lineWidth = Math.max(0.5, width / 1600);
  actx.beginPath();
  aPath(geoState.worldCountries);
  actx.stroke();

  actx.strokeStyle = 'rgba(186, 230, 253, 0.34)';
  actx.lineWidth = Math.max(0.7, width / 1200);
  actx.beginPath();
  aPath(geoState.worldLand);
  actx.stroke();

  // 3) Night lights canvas (warm sodium-amber city glow masked strictly to land!)
  nctx.fillStyle = '#000000';
  nctx.fillRect(0, 0, width, height);
  nctx.save();
  nctx.beginPath();
  nPath(geoState.worldLand);
  nctx.clip();
  for (const [lat, lon, intensity, radDeg] of CITY_LIGHT_CLUSTERS) {
    const cx = ((lon + 180) / 360) * width;
    const cy = ((90 - lat) / 180) * height;
    const radPx = Math.max(2.5, (radDeg / 360) * width * 1.45);
    const g = nctx.createRadialGradient(cx, cy, 0.5, cx, cy, radPx);
    g.addColorStop(0, `rgba(255, 224, 150, ${Math.min(1, intensity * 0.95).toFixed(2)})`);
    g.addColorStop(0.35, `rgba(255, 178, 72, ${(intensity * 0.52).toFixed(2)})`);
    g.addColorStop(1, 'rgba(255, 140, 32, 0)');
    nctx.fillStyle = g;
    nctx.beginPath();
    nctx.arc(cx, cy, radPx, 0, Math.PI * 2);
    nctx.fill();
  }
  nctx.restore();

  return { albedoCanvas, landMaskCanvas, nightLightsCanvas, width, height };
}

/**
 * Two-stage friendly async Earth texture baker (non-blocking idle chunks <= sliceBudgetMs).
 * Never uses requestAnimationFrame so IdleRAF(300ms) remains 0.
 */
export const TEX_CACHE_DB_NAME = 'ggie_engine_tex_v36';
export const TEX_CACHE_STORE = 'textures';

export function getEarthTexCacheKey(width = 1024, height = 512) {
  return `earth_v36_${width}x${height}`;
}

function hasIndexedDB() {
  try {
    return typeof indexedDB !== 'undefined' && indexedDB !== null && typeof indexedDB.open === 'function';
  } catch {
    return false;
  }
}

function openTexCacheDb() {
  if (!hasIndexedDB()) return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(TEX_CACHE_DB_NAME, 1);
      req.onupgradeneeded = () => {
        try {
          const db = req.result;
          if (!db.objectStoreNames.contains(TEX_CACHE_STORE)) {
            db.createObjectStore(TEX_CACHE_STORE);
          }
        } catch { /* ignore */ }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function bufferToCanvas(buf, width, height) {
  const expected = width * height * 4;
  if (!buf || buf.byteLength !== expected) return null;
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.putImageData(new ImageData(new Uint8ClampedArray(buf), width, height), 0, 0);
  return c;
}

export async function readEarthTextureCache(width = 1024, height = 512) {
  if (typeof document === 'undefined' || !hasIndexedDB()) return null;
  const db = await openTexCacheDb();
  if (!db) return null;
  const key = getEarthTexCacheKey(width, height);
  return new Promise((resolve) => {
    let settled = false;
    const finish = (val) => {
      if (settled) return;
      settled = true;
      try { db.close(); } catch { /* ignore */ }
      resolve(val);
    };
    try {
      const tx = db.transaction(TEX_CACHE_STORE, 'readonly');
      const req = tx.objectStore(TEX_CACHE_STORE).get(key);
      req.onsuccess = () => {
        const rec = req.result;
        if (!rec || rec.width !== width || rec.height !== height) {
          finish(null);
          return;
        }
        try {
          const albedoCanvas = bufferToCanvas(rec.albedo, width, height);
          const landMaskCanvas = bufferToCanvas(rec.landMask, width, height);
          const nightLightsCanvas = bufferToCanvas(rec.nightLights, width, height);
          if (albedoCanvas && landMaskCanvas && nightLightsCanvas) {
            finish({ albedoCanvas, landMaskCanvas, nightLightsCanvas, width, height, fromCache: true });
          } else {
            finish(null);
          }
        } catch {
          finish(null);
        }
      };
      req.onerror = () => finish(null);
      tx.onabort = () => finish(null);
    } catch {
      finish(null);
    }
  });
}

async function writeEarthTextureCache(width, height, { albedoCanvas, landMaskCanvas, nightLightsCanvas }) {
  if (typeof document === 'undefined' || !hasIndexedDB()) return false;
  const db = await openTexCacheDb();
  if (!db) return false;
  try {
    const aBuf = albedoCanvas.getContext('2d').getImageData(0, 0, width, height).data.buffer.slice(0);
    const mBuf = landMaskCanvas.getContext('2d').getImageData(0, 0, width, height).data.buffer.slice(0);
    const nBuf = nightLightsCanvas.getContext('2d').getImageData(0, 0, width, height).data.buffer.slice(0);
    const key = getEarthTexCacheKey(width, height);
    return await new Promise((resolve) => {
      try {
        const tx = db.transaction(TEX_CACHE_STORE, 'readwrite');
        tx.objectStore(TEX_CACHE_STORE).put({ width, height, albedo: aBuf, landMask: mBuf, nightLights: nBuf }, key);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
        tx.onabort = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
  } catch {
    return false;
  } finally {
    try { db.close(); } catch { /* ignore */ }
  }
}

export async function bakePhysicalEarthTexturesAsync(width = 1024, height = 512, { sliceBudgetMs = 10, useCache = true } = {}) {
  if (typeof document === 'undefined' || !geoState.ready || !geoState.worldLand) {
    return null;
  }
  if (useCache) {
    const cached = await readEarthTextureCache(width, height);
    if (cached) return cached;
  }
  const scheduleSlice = (fn) => {
    if (typeof requestIdleCallback === 'function') {
      requestIdleCallback(fn, { timeout: 50 });
    } else {
      setTimeout(fn, 0);
    }
  };

  return new Promise((resolve) => {
    const albedoCanvas = document.createElement('canvas');
    albedoCanvas.width = width;
    albedoCanvas.height = height;
    const actx = albedoCanvas.getContext('2d');

    const landMaskCanvas = document.createElement('canvas');
    landMaskCanvas.width = width;
    landMaskCanvas.height = height;
    const mctx = landMaskCanvas.getContext('2d');

    const nightLightsCanvas = document.createElement('canvas');
    nightLightsCanvas.width = width;
    nightLightsCanvas.height = height;
    const nctx = nightLightsCanvas.getContext('2d');

    const proj = d3Geo.geoEquirectangular()
      .scale(width / (2 * Math.PI))
      .translate([width * 0.5, height * 0.5]);
    const aPath = d3Geo.geoPath(proj, actx);
    const mPath = d3Geo.geoPath(proj, mctx);
    const nPath = d3Geo.geoPath(proj, nctx);

    // 1) Land mask
    mctx.fillStyle = '#000000';
    mctx.fillRect(0, 0, width, height);
    mctx.fillStyle = '#ffffff';
    mctx.beginPath();
    mPath(geoState.worldLand);
    mctx.fill();

    // 2) Ocean bathymetry base + shelf halo
    const oceanG = actx.createLinearGradient(0, 0, 0, height);
    oceanG.addColorStop(0.0, '#134778');
    oceanG.addColorStop(0.18, '#0e3c6b');
    oceanG.addColorStop(0.50, '#0a3868');
    oceanG.addColorStop(0.82, '#0e3c6b');
    oceanG.addColorStop(1.0, '#134778');
    actx.fillStyle = oceanG;
    actx.fillRect(0, 0, width, height);

    actx.strokeStyle = 'rgba(22, 146, 200, 0.48)';
    actx.lineWidth = Math.max(6, width * 0.015);
    actx.lineJoin = 'round';
    actx.beginPath();
    aPath(geoState.worldLand);
    actx.stroke();

    actx.strokeStyle = 'rgba(54, 194, 226, 0.44)';
    actx.lineWidth = Math.max(3, width * 0.0055);
    actx.beginPath();
    aPath(geoState.worldLand);
    actx.stroke();

    const mData = mctx.getImageData(0, 0, width, height).data;
    const aImg = actx.getImageData(0, 0, width, height);
    const aData = aImg.data;
    let py = 0;

    const processRows = () => {
      const start = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
      while (py < height) {
        const lat = 90 - (py / height) * 180;
        const absLat = Math.abs(lat);
        for (let px = 0; px < width; px += 1) {
          const idx = (py * width + px) * 4;
          const isLand = mData[idx] > 120;
          const lon = (px / width) * 360 - 180;
          const n1 = valueNoise2((lon + 180) * 0.09, (lat + 90) * 0.09);
          const n2 = valueNoise2((lon + 180) * 0.24, (lat + 90) * 0.24);
          const grain = (n1 * 0.65 + n2 * 0.35) - 0.5;

          if (!isLand) {
            const iceT = absLat > 78 ? Math.min(1, (absLat - 78) / 8) : 0;
            aData[idx] = Math.max(0, Math.min(255, aData[idx] + grain * 10 + iceT * 185));
            aData[idx + 1] = Math.max(0, Math.min(255, aData[idx + 1] + grain * 18 + iceT * 175));
            aData[idx + 2] = Math.max(0, Math.min(255, aData[idx + 2] + grain * 24 + iceT * 155));
            aData[idx + 3] = 255;
            continue;
          }

          let r = 34; let g = 114; let b = 56;
          if (absLat < 16) {
            r = 28 + grain * 24; g = 122 + grain * 34; b = 52 + grain * 16;
          } else if (absLat < 38) {
            const t = (absLat - 16) / 22;
            r = (28 + t * 58) + grain * 30; g = (122 + t * 14) + grain * 28; b = (52 + t * 18) + grain * 16;
          } else if (absLat < 64) {
            const t = (absLat - 38) / 26;
            r = (76 + t * 18) + grain * 26; g = (118 - t * 14) + grain * 24; b = (64 + t * 14) + grain * 16;
          } else {
            const t = Math.min(1, (absLat - 64) / 14);
            r = 132 + t * 108 + grain * 18; g = 142 + t * 102 + grain * 16; b = 138 + t * 112 + grain * 16;
          }

          let desertW = 0;
          for (const [dLat, dLon, rLon, rLat, str] of DESERT_ZONES) {
            const dx = (lon - dLon) / rLon;
            const dy = (lat - dLat) / rLat;
            const d2 = dx * dx + dy * dy;
            if (d2 < 1.35) {
              const wgt = Math.max(0, 1 - d2 / 1.35) * str;
              if (wgt > desertW) desertW = wgt;
            }
          }
          if (desertW > 0) {
            const ds = Math.min(1, desertW * (0.85 + n1 * 0.35));
            r = r + (212 + grain * 22 - r) * ds;
            g = g + (178 + grain * 20 - g) * ds;
            b = b + (124 + grain * 18 - b) * ds;
          }

          let mtnW = 0;
          for (const [hLat, hLon, rLon, rLat, str] of HIGHLAND_ZONES) {
            const dx = (lon - hLon) / rLon;
            const dy = (lat - hLat) / rLat;
            const d2 = dx * dx + dy * dy;
            if (d2 < 1.25) {
              const wgt = Math.max(0, 1 - d2 / 1.25) * str;
              if (wgt > mtnW) mtnW = wgt;
            }
          }
          if (mtnW > 0) {
            const snowLine = hIsPolar(lat, lon) ? 0.25 : 0.62;
            const rockT = Math.min(1, mtnW * 1.15);
            r = r + (132 + grain * 28 - r) * rockT;
            g = g + (120 + grain * 24 - g) * rockT;
            b = b + (108 + grain * 20 - b) * rockT;
            if (mtnW > snowLine) {
              const sT = Math.min(1, (mtnW - snowLine) / (1 - snowLine + 0.05));
              r = r + (232 - r) * sT;
              g = g + (238 - g) * sT;
              b = b + (246 - b) * sT;
            }
          }

          if (lat < -65) {
            const iceT = Math.min(1, (-65 - lat) / 8);
            r = r + (226 - r) * iceT;
            g = g + (234 - g) * iceT;
            b = b + (244 - b) * iceT;
          }

          aData[idx] = Math.max(0, Math.min(255, r));
          aData[idx + 1] = Math.max(0, Math.min(255, g));
          aData[idx + 2] = Math.max(0, Math.min(255, b));
          aData[idx + 3] = 255;
        }
        py += 1;
        const now = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
        if (now - start >= sliceBudgetMs && py < height) {
          scheduleSlice(processRows);
          return;
        }
      }

      actx.putImageData(aImg, 0, 0);

      actx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
      actx.lineWidth = Math.max(0.5, width / 1600);
      actx.beginPath();
      aPath(geoState.worldCountries);
      actx.stroke();

      actx.strokeStyle = 'rgba(186, 230, 253, 0.34)';
      actx.lineWidth = Math.max(0.7, width / 1200);
      actx.beginPath();
      aPath(geoState.worldLand);
      actx.stroke();

      nctx.fillStyle = '#000000';
      nctx.fillRect(0, 0, width, height);
      nctx.save();
      nctx.beginPath();
      nPath(geoState.worldLand);
      nctx.clip();
      for (const [lat, lon, intensity, radDeg] of CITY_LIGHT_CLUSTERS) {
        const cx = ((lon + 180) / 360) * width;
        const cy = ((90 - lat) / 180) * height;
        const radPx = Math.max(2.5, (radDeg / 360) * width * 1.45);
        const g = nctx.createRadialGradient(cx, cy, 0.5, cx, cy, radPx);
        g.addColorStop(0, `rgba(255, 224, 150, ${Math.min(1, intensity * 0.95).toFixed(2)})`);
        g.addColorStop(0.35, `rgba(255, 178, 72, ${(intensity * 0.52).toFixed(2)})`);
        g.addColorStop(1, 'rgba(255, 140, 32, 0)');
        nctx.fillStyle = g;
        nctx.beginPath();
        nctx.arc(cx, cy, radPx, 0, Math.PI * 2);
        nctx.fill();
      }
      nctx.restore();

      const result = { albedoCanvas, landMaskCanvas, nightLightsCanvas, width, height, fromCache: false };
      resolve(result);
      if (useCache) {
        scheduleSlice(() => {
          writeEarthTextureCache(width, height, result).catch(() => {});
        });
      }
    };

    scheduleSlice(processRows);
  });
}

function hIsPolar(lat, lon) {
  return lat > 58 && lon > -62 && lon < -18;
}

/**
 * Clips current 2D canvas context strictly inside the projection's Sphere outline.
 */
export function clipToProjectionSphere(ctx, geoProj) {
  if (!ctx || !geoProj?.path) return false;
  ctx.beginPath();
  geoProj.path(ctx)({ type: 'Sphere' });
  ctx.clip();
  return true;
}

/**
 * Returns true if (lon, lat) lies on Natural Earth land (used to keep ocean streamlines strictly offshore).
 */
export function isPointOnWorldLand(lon, lat) {
  if (!geoState.ready || !geoState.worldLand) return false;
  return Boolean(d3Geo.geoContains(geoState.worldLand, [lon, lat]));
}

export { d3Geo, topojson, DEG2RAD };
