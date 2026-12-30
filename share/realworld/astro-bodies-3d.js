/**
 * Aurora Real-World Engine v3.6 — WebGL2 3D Astronomical Bodies & Roche-Lobe Binary Engine
 * Pure Vanilla ES Module (zero external CDN, zero d3-geo/topojson dependency).
 * Shares the SINGLE offscreen WebGLRenderer owned by diorama-core.js (1 context per page).
 *
 * Modules:
 *  1. Procedural High-Res Lunar Albedo + Sobel Normal Map Baker (1024x512, named Maria & rayed craters, IndexedDB cached)
 *  2. renderLunarOrbit3D — Exact off-axis perspective Earth (Blue-Marble + Rayleigh Fresnel/twilight + solar eclipse shadow),
 *     3D cratered Moon (tidal locking + Rayleigh Blood Moon), 3D translucent tidal bulge ellipsoid,
 *     and open-ended translucent Umbra/Penumbra shadow frustums
 *  3. renderLunarCloseUp3D — High-res 3D Moon phase / Blood Moon with ozone fringe / Solar Corona + Diamond Ring
 *  4. renderStar3D — GLSL 3D Simplex boiling photosphere, Eddington limb darkening, corona streamers,
 *     side-by-side 3D comparison & true 3D Cutaway Wedge (5 stellar interior architectures)
 *  5. renderBinaryOrbit3D — Exact 3D Kopal Roche-Lobe Equipotential mesh, von Zeipel gravity darkening,
 *     reflection effect, ballistic L1 plasma stream, GLSL Keplerian differential accretion disk & Type Ia SN shockwave
 *
 * Strict On-Demand rendering (zero internal rAF), zero Emoji, graceful Node/no-WebGL fallback.
 */

import * as THREE from '../vendor/three.module.min.js';
import {
  DEG2RAD,
  clamp,
  lerp,
  smoothstep,
  fbm2D,
  hash2,
  getSharedWebGLRenderer,
  getSharedRendererSize,
  setSharedRendererSize,
  onWebGLContextChange,
  getGlowDotTexture,
  projectWorldPt
} from './diorama-core.js?v=13';

// =========================================================================
// SHARED 3D SIMPLEX NOISE GLSL SNIPPET
// =========================================================================
const GLSL_NOISE_3D = /* glsl */ `
  vec4 mod289_4(vec4 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
  vec3 mod289_3(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
  vec4 permute(vec4 x) { return mod289_4(((x * 34.0) + 1.0) * x); }
  vec4 taylorInvSqrt(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }

  float snoise3D(vec3 v) {
    const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
    const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
    vec3 i  = floor(v + dot(v, C.yyy));
    vec3 x0 = v - i + dot(i, C.xxx);
    vec3 g = step(x0.yzx, x0.xyz);
    vec3 l = 1.0 - g;
    vec3 i1 = min(g.xyz, l.zxy);
    vec3 i2 = max(g.xyz, l.zxy);
    vec3 x1 = x0 - i1 + C.xxx;
    vec3 x2 = x0 - i2 + C.yyy;
    vec3 x3 = x0 - D.yyy;
    i = mod289_3(i);
    vec4 p = permute(permute(permute(
              i.z + vec4(0.0, i1.z, i2.z, 1.0))
            + i.y + vec4(0.0, i1.y, i2.y, 1.0))
            + i.x + vec4(0.0, i1.x, i2.x, 1.0));
    float n_ = 0.142857142857;
    vec3 ns = n_ * D.wyz - D.xzx;
    vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
    vec4 x_ = floor(j * ns.z);
    vec4 y_ = floor(j - 7.0 * x_);
    vec4 x = x_ * ns.x + ns.yyyy;
    vec4 y = y_ * ns.x + ns.yyyy;
    vec4 h = 1.0 - abs(x) - abs(y);
    vec4 b0 = vec4(x.xy, y.xy);
    vec4 b1 = vec4(x.zw, y.zw);
    vec4 s0 = floor(b0) * 2.0 + 1.0;
    vec4 s1 = floor(b1) * 2.0 + 1.0;
    vec4 sh = -step(h, vec4(0.0));
    vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
    vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;
    vec3 p0 = vec3(a0.xy, h.x);
    vec3 p1 = vec3(a0.zw, h.y);
    vec3 p2 = vec3(a1.xy, h.z);
    vec3 p3 = vec3(a1.zw, h.w);
    vec4 norm = taylorInvSqrt(vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3)));
    p0 *= norm.x; p1 *= norm.y; p2 *= norm.z; p3 *= norm.w;
    vec4 m = max(0.6 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), 0.0);
    m = m * m;
    return 42.0 * dot(m * m, vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3)));
  }

  float fbm3D(vec3 p) {
    float v = 0.0;
    float a = 0.52;
    for (int i = 0; i < 4; i++) {
      v += a * snoise3D(p);
      p *= 2.07;
      a *= 0.48;
    }
    return v;
  }
`;

// =========================================================================
// 1. PROCEDURAL HIGH-RES LUNAR ALBEDO + SOBEL NORMAL MAP BAKER (1024x512)
// =========================================================================
let cachedLunarTextures = null;
let lunarUpgradeStarted = false;
let lunarUpgradeCancelled = false;
let onAstroHiResReadyCb = null;
let astroCtxHookBound = false;

export const ASTRO_TEX_CACHE_DB_NAME = 'ggie_engine_tex_v36';
const ASTRO_TEX_CACHE_STORE = 'textures';

export function getLunarTexCacheKey(width = 1024, height = 512) {
  return `lunar_v36_${width}x${height}`;
}

function hasAstroIndexedDB() {
  try {
    return typeof indexedDB !== 'undefined' && indexedDB !== null && typeof indexedDB.open === 'function';
  } catch {
    return false;
  }
}

function openAstroTexCacheDb() {
  if (!hasAstroIndexedDB()) return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(ASTRO_TEX_CACHE_DB_NAME, 1);
      req.onupgradeneeded = () => {
        try {
          const db = req.result;
          if (!db.objectStoreNames.contains(ASTRO_TEX_CACHE_STORE)) {
            db.createObjectStore(ASTRO_TEX_CACHE_STORE);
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

function astroBufferToCanvas(buf, width, height) {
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

export async function readLunarTextureCache(width = 1024, height = 512) {
  if (typeof document === 'undefined' || !hasAstroIndexedDB()) return null;
  const db = await openAstroTexCacheDb();
  if (!db) return null;
  const key = getLunarTexCacheKey(width, height);
  return new Promise((resolve) => {
    let settled = false;
    const finish = (val) => {
      if (settled) return;
      settled = true;
      try { db.close(); } catch { /* ignore */ }
      resolve(val);
    };
    try {
      const tx = db.transaction(ASTRO_TEX_CACHE_STORE, 'readonly');
      const req = tx.objectStore(ASTRO_TEX_CACHE_STORE).get(key);
      req.onsuccess = () => {
        const rec = req.result;
        if (!rec || rec.width !== width || rec.height !== height) {
          finish(null);
          return;
        }
        try {
          const albedoCanvas = astroBufferToCanvas(rec.albedo, width, height);
          const normalCanvas = astroBufferToCanvas(rec.normal, width, height);
          if (albedoCanvas && normalCanvas) {
            finish({ albedoCanvas, normalCanvas, width, height, fromCache: true });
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

async function writeLunarTextureCache(width, height, albedoBuf, normalBuf) {
  if (typeof document === 'undefined' || !hasAstroIndexedDB()) return false;
  const db = await openAstroTexCacheDb();
  if (!db) return false;
  const key = getLunarTexCacheKey(width, height);
  return new Promise((resolve) => {
    let settled = false;
    const finish = (val) => {
      if (settled) return;
      settled = true;
      try { db.close(); } catch { /* ignore */ }
      resolve(val);
    };
    try {
      const tx = db.transaction(ASTRO_TEX_CACHE_STORE, 'readwrite');
      tx.objectStore(ASTRO_TEX_CACHE_STORE).put({ width, height, albedo: albedoBuf, normal: normalBuf }, key);
      tx.oncomplete = () => finish(true);
      tx.onerror = () => finish(false);
      tx.onabort = () => finish(false);
    } catch {
      finish(false);
    }
  });
}

function ensureAstroContextRecovery() {
  if (astroCtxHookBound || typeof document === 'undefined') return;
  astroCtxHookBound = true;
  onWebGLContextChange((ev) => {
    if (ev === 'lost') {
      disposeAstroBodies3D();
    } else if (ev === 'restored') {
      disposeAstroBodies3D();
      onAstroHiResReadyCb?.();
    }
  });
}

export function setAstroHiResCallback(cb) {
  onAstroHiResReadyCb = typeof cb === 'function' ? cb : null;
}

function scheduleIdleSlice(fn) {
  if (typeof requestIdleCallback === 'function') {
    requestIdleCallback(fn, { timeout: 50 });
  } else {
    setTimeout(fn, 0);
  }
}

function scheduleLunarHiResUpgrade(width = 1024, height = 512, sliceBudgetMs = 10) {
  if (lunarUpgradeStarted || typeof document === 'undefined') return;
  lunarUpgradeStarted = true;
  lunarUpgradeCancelled = false;

  const heightBuf = new Float32Array(width * height);
  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = width;
  albedoCanvas.height = height;
  const aCtx = albedoCanvas.getContext('2d');
  const aImg = aCtx.createImageData(width, height);
  const aData = aImg.data;

  const procCraters = [];
  for (let i = 0; i < 170; i += 1) {
    const r1 = hash2(i * 1.73 + 2.1, i * 3.19 + 4.7);
    const r2 = hash2(i * 2.91 + 8.3, i * 1.17 + 1.4);
    const r3 = hash2(i * 4.37 + 5.9, i * 2.13 + 7.2);
    const lat = Math.asin(clamp(r1 * 2 - 1, -0.98, 0.98)) / DEG2RAD;
    const lon = r2 * 360 - 180;
    const rad = 1.1 + Math.pow(r3, 2.2) * 5.8;
    procCraters.push([lat, lon, rad, rad > 4.2 ? 0.18 : 0.08]);
  }

  let py = 0;
  let phase = 'albedo';
  let normalCanvas = null;
  let nCtx = null;
  let nImg = null;
  let nData = null;

  const hAt = (x, y) => {
    const wx = ((x % width) + width) % width;
    const wy = clamp(y, 0, height - 1);
    return heightBuf[wy * width + wx];
  };

  const applyLunarCanvases = (aCanvas, nCanvas) => {
    if (lunarUpgradeCancelled) return;
    const oldTex = cachedLunarTextures;
    const albedoTex = new THREE.CanvasTexture(aCanvas);
    albedoTex.colorSpace = THREE.SRGBColorSpace;
    albedoTex.wrapS = THREE.RepeatWrapping;
    albedoTex.anisotropy = 4;
    albedoTex.needsUpdate = true;

    const normalTex = new THREE.CanvasTexture(nCanvas);
    normalTex.wrapS = THREE.RepeatWrapping;
    normalTex.anisotropy = 4;
    normalTex.needsUpdate = true;

    cachedLunarTextures = { albedoTex, normalTex };
    if (loState?.moonMat?.uniforms) {
      loState.moonMat.uniforms.uAlbedo.value = albedoTex;
      loState.moonMat.uniforms.uNormalMap.value = normalTex;
    }
    if (cuState?.moonMat?.uniforms) {
      cuState.moonMat.uniforms.uAlbedo.value = albedoTex;
      cuState.moonMat.uniforms.uNormalMap.value = normalTex;
    }
    oldTex?.albedoTex?.dispose?.();
    oldTex?.normalTex?.dispose?.();
    onAstroHiResReadyCb?.();
  };

  const step = () => {
    if (lunarUpgradeCancelled) return;
    const start = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    if (phase === 'albedo') {
      while (py < height) {
        const v = py / (height - 1);
        const lat = 90 - v * 180;
        const latRad = lat * DEG2RAD;
        const cosLat = Math.max(0.08, Math.cos(latRad));
        const sinLat = Math.sin(latRad);
        const rowMaria = [];
        for (let m = 0; m < LUNAR_MARIA.length; m += 1) {
          const mr = LUNAR_MARIA[m];
          if (Math.abs(lat - mr[0]) <= mr[2] * 1.45) rowMaria.push(mr);
        }
        const rowNamed = [];
        for (let c = 0; c < LUNAR_CRATERS.length; c += 1) {
          const cr = LUNAR_CRATERS[c];
          if (Math.abs(lat - cr[0]) <= cr[2] * 1.5) rowNamed.push(cr);
        }
        const rowProc = [];
        for (let i = 0; i < procCraters.length; i += 1) {
          const pr = procCraters[i];
          if (Math.abs(lat - pr[0]) <= pr[2] * 1.5) rowProc.push(pr);
        }
        for (let px = 0; px < width; px += 1) {
          const u = px / (width - 1);
          const lon = u * 360 - 180;
          const lonRad = lon * DEG2RAD;
          const nx = cosLat * Math.cos(lonRad);
          const ny = sinLat;
          const nz = cosLat * Math.sin(lonRad);
          const nMacro = fbm2D(nx * 2.8 + nz * 1.9 + 5.2, ny * 2.8 + nx * 0.7 + 3.1, 4);
          const nMicro = fbm2D(nx * 14.0 + 1.7, ny * 14.0 + nz * 11.3 + 4.6, 3);
          let elev = 0.56 + (nMacro - 0.5) * 0.24 + (nMicro - 0.5) * 0.10;
          let darkMask = 0.0;
          for (let m = 0; m < rowMaria.length; m += 1) {
            const mr = rowMaria[m];
            const d = Math.hypot((lat - mr[0]) / mr[2], wrapDLonDeg(lon, mr[1]) / mr[3]);
            if (d < 1.45) {
              const wgt = 1.0 - smoothstep(0.50, 1.18, d + (nMacro - 0.5) * 0.42 + (nMicro - 0.5) * 0.14);
              if (wgt > 0.001) { elev -= wgt * mr[4] * 0.85; darkMask = Math.max(darkMask, wgt * mr[5]); }
            }
          }
          for (let c = 0; c < rowNamed.length; c += 1) {
            const cr = rowNamed[c];
            const dLon = wrapDLonDeg(lon, cr[1]) * cosLat;
            const cRad = cr[2];
            if (Math.abs(dLon) > cRad * 1.5) continue;
            const rn = Math.hypot(lat - cr[0], dLon) / cRad;
            if (rn < 1.45) {
              if (rn < 0.78) { elev -= (1.0 - (rn / 0.78) ** 2) * 0.24; if (cr[4] && rn < 0.22) elev += (1.0 - rn / 0.22) * 0.12; }
              else if (rn < 1.32) elev += Math.exp(-Math.pow((rn - 0.92) / 0.22, 2)) * 0.20;
            }
          }
          for (let i = 0; i < rowProc.length; i += 1) {
            const pr = rowProc[i];
            const cRad = pr[2];
            const dLon = wrapDLonDeg(lon, pr[1]) * cosLat;
            if (Math.abs(dLon) > cRad * 1.5) continue;
            const rn = Math.hypot(lat - pr[0], dLon) / cRad;
            if (rn < 1.35) {
              const cRim = pr[3];
              if (rn < 0.80) elev -= (1.0 - (rn / 0.80) ** 2) * (0.09 + cRim * 0.30);
              else elev += Math.exp(-Math.pow((rn - 0.94) / 0.20, 2)) * (0.06 + cRim * 0.22);
            }
          }
          elev = clamp(elev, 0.0, 1.0);
          heightBuf[py * width + px] = elev;
          const dm = clamp(darkMask * 1.35, 0, 1);
          const regR = lerp(lerp(184, 212, nMacro) / 255, lerp(82, 104, nMacro) / 255, dm);
          const regG = lerp(lerp(190, 216, nMacro) / 255, lerp(88, 111, nMacro) / 255, dm);
          const regB = lerp(lerp(200, 223, nMacro) / 255, lerp(100, 124, nMacro) / 255, dm);
          const microMod = (nMicro - 0.5) * 0.06 + (elev - 0.52) * 0.03;
          const idx = (py * width + px) * 4;
          aData[idx] = Math.round(clamp(regR + microMod, 0.24, 0.89) * 255);
          aData[idx + 1] = Math.round(clamp(regG + microMod, 0.26, 0.90) * 255);
          aData[idx + 2] = Math.round(clamp(regB + microMod, 0.30, 0.92) * 255);
          aData[idx + 3] = 255;
        }
        py += 1;
        const now = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
        if (now - start >= sliceBudgetMs && py < height) {
          scheduleIdleSlice(step);
          return;
        }
      }
      aCtx.putImageData(aImg, 0, 0);
      normalCanvas = document.createElement('canvas');
      normalCanvas.width = width;
      normalCanvas.height = height;
      nCtx = normalCanvas.getContext('2d');
      nImg = nCtx.createImageData(width, height);
      nData = nImg.data;
      py = 0;
      phase = 'normal';
    }

    if (phase === 'normal') {
      const strength = 5.4;
      while (py < height) {
        for (let px = 0; px < width; px += 1) {
          const gx = (hAt(px + 1, py - 1) + 2 * hAt(px + 1, py) + hAt(px + 1, py + 1))
                   - (hAt(px - 1, py - 1) + 2 * hAt(px - 1, py) + hAt(px - 1, py + 1));
          const gy = (hAt(px - 1, py + 1) + 2 * hAt(px, py + 1) + hAt(px + 1, py + 1))
                   - (hAt(px - 1, py - 1) + 2 * hAt(px, py - 1) + hAt(px + 1, py - 1));
          const nx = -gx * strength;
          const ny = gy * strength;
          const nz = 1.0;
          const invL = 1.0 / (Math.hypot(nx, ny, nz) || 1);
          const idx = (py * width + px) * 4;
          nData[idx] = Math.round((nx * invL * 0.5 + 0.5) * 255);
          nData[idx + 1] = Math.round((ny * invL * 0.5 + 0.5) * 255);
          nData[idx + 2] = Math.round((nz * invL * 0.5 + 0.5) * 255);
          nData[idx + 3] = 255;
        }
        py += 1;
        const now = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
        if (now - start >= sliceBudgetMs && py < height) {
          scheduleIdleSlice(step);
          return;
        }
      }
      nCtx.putImageData(nImg, 0, 0);

      if (lunarUpgradeCancelled) return;
      applyLunarCanvases(albedoCanvas, normalCanvas);
      scheduleIdleSlice(() => {
        try {
          writeLunarTextureCache(width, height, aData.buffer.slice(0), nData.buffer.slice(0)).catch(() => {});
        } catch { /* ignore */ }
      });
    }
  };

  setTimeout(() => {
    if (lunarUpgradeCancelled) return;
    readLunarTextureCache(width, height)
      .then((cached) => {
        if (lunarUpgradeCancelled) return;
        if (cached?.albedoCanvas && cached?.normalCanvas) {
          applyLunarCanvases(cached.albedoCanvas, cached.normalCanvas);
          return;
        }
        scheduleIdleSlice(step);
      })
      .catch(() => {
        if (!lunarUpgradeCancelled) scheduleIdleSlice(step);
      });
  }, 40);
}

// Named lunar basaltic Maria basins [latDeg, lonDeg, rLatDeg, rLonDeg, depth, darkness]
// lonDeg = 0 is the Near-Side sub-Earth central meridian; mapped to Three.js u=(lon+180)/360
const LUNAR_MARIA = [
  [ 18, -50, 26, 28, 0.30, 0.50], // Oceanus Procellarum
  [ 33, -17, 17, 19, 0.32, 0.54], // Mare Imbrium
  [ 28,  18, 12, 13, 0.29, 0.52], // Mare Serenitatis
  [  8,  31, 13, 16, 0.30, 0.55], // Mare Tranquillitatis
  [ 17,  59,  7,  9, 0.28, 0.56], // Mare Crisium
  [ -8,  52, 11, 12, 0.26, 0.48], // Mare Fecunditatis
  [-15,  35,  7,  8, 0.24, 0.46], // Mare Nectaris
  [-21, -15, 11, 14, 0.25, 0.46], // Mare Nubium
  [-24, -39,  8,  9, 0.25, 0.49], // Mare Humorum
  [  2,  -1,  6,  9, 0.22, 0.44], // Sinus Medii
  [ 50, -32,  9, 14, 0.24, 0.46], // Sinus Iridum / Mare Frigoris
  [ 56,   4,  7, 28, 0.21, 0.42], // Mare Frigoris E
  [-14, -95, 11, 11, 0.30, 0.44], // Mare Orientale (west limb)
  [-52,-160, 26, 36, 0.26, 0.30], // South Pole-Aitken (far side)
  [ 28, 118, 10, 12, 0.25, 0.42]  // Mare Moscoviense
];

// Named high-relief craters [latDeg, lonDeg, radiusDeg, rayIntensity, hasPeak]
const LUNAR_CRATERS = [
  [-43.3, -11.2, 6.2, 0.92, true],  // Tycho (bright rays)
  [  9.6, -20.1, 5.4, 0.72, true],  // Copernicus
  [  8.1, -38.0, 3.4, 0.58, false], // Kepler
  [ 23.7, -47.5, 3.0, 0.65, false], // Aristarchus
  [ 51.6,  -9.3, 4.4, 0.14, false], // Plato (dark floor)
  [-58.4, -14.4, 7.6, 0.10, false], // Clavius
  [ -5.5, -68.6, 5.2, 0.08, false], // Grimaldi (dark floor)
  [ 14.0,  22.5, 2.9, 0.42, false], // Menelaus
  [-30.0,  18.0, 4.1, 0.22, true],  // Maurolycus
  [ 38.0, -56.0, 3.6, 0.18, false],
  [-15.0,  62.0, 3.8, 0.36, false]
];

function wrapDLonDeg(a, b) {
  let d = a - b;
  if (d > 180) d -= 360;
  if (d < -180) d += 360;
  return d;
}

function bakeLunarTextures(width = 512, height = 256) {
  if (cachedLunarTextures) return cachedLunarTextures;
  if (typeof document === 'undefined') return null;

  const heightBuf = new Float32Array(width * height);
  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = width;
  albedoCanvas.height = height;
  const aCtx = albedoCanvas.getContext('2d');
  const aImg = aCtx.createImageData(width, height);
  const aData = aImg.data;

  // Deterministic procedural crater catalog (~170 multi-scale craters)
  const procCraters = [];
  for (let i = 0; i < 170; i += 1) {
    const r1 = hash2(i * 1.73 + 2.1, i * 3.19 + 4.7);
    const r2 = hash2(i * 2.91 + 8.3, i * 1.17 + 1.4);
    const r3 = hash2(i * 4.37 + 5.9, i * 2.13 + 7.2);
    const lat = Math.asin(clamp(r1 * 2 - 1, -0.98, 0.98)) / DEG2RAD;
    const lon = r2 * 360 - 180;
    const rad = 1.1 + Math.pow(r3, 2.2) * 5.8;
    procCraters.push([lat, lon, rad, rad > 4.2 ? 0.18 : 0.08]);
  }

  // Pass 1: height + albedo (pre-filter Maria & craters per latitude row)
  for (let py = 0; py < height; py += 1) {
    const v = py / (height - 1);
    const lat = 90 - v * 180;
    const latRad = lat * DEG2RAD;
    const cosLat = Math.max(0.08, Math.cos(latRad));
    const sinLat = Math.sin(latRad);

    const rowMaria = [];
    for (let m = 0; m < LUNAR_MARIA.length; m += 1) {
      const mr = LUNAR_MARIA[m];
      if (Math.abs(lat - mr[0]) <= mr[2] * 1.45) rowMaria.push(mr);
    }
    const rowNamed = [];
    for (let c = 0; c < LUNAR_CRATERS.length; c += 1) {
      const cr = LUNAR_CRATERS[c];
      if (Math.abs(lat - cr[0]) <= cr[2] * 1.5) rowNamed.push(cr);
    }
    const rowProc = [];
    for (let i = 0; i < procCraters.length; i += 1) {
      const pr = procCraters[i];
      if (Math.abs(lat - pr[0]) <= pr[2] * 1.5) rowProc.push(pr);
    }

    for (let px = 0; px < width; px += 1) {
      const u = px / (width - 1);
      const lon = u * 360 - 180;
      const lonRad = lon * DEG2RAD;

      // Seamless periodic noise on unit sphere coords
      const nx = cosLat * Math.cos(lonRad);
      const ny = sinLat;
      const nz = cosLat * Math.sin(lonRad);
      const nMacro = fbm2D(nx * 2.8 + nz * 1.9 + 5.2, ny * 2.8 + nx * 0.7 + 3.1, 4);
      const nMicro = fbm2D(nx * 14.0 + 1.7, ny * 14.0 + nz * 11.3 + 4.6, 3);

      let elev = 0.56 + (nMacro - 0.5) * 0.24 + (nMicro - 0.5) * 0.10;
      let darkMask = 0.0;

      // Named Maria basins with FBM-perturbed coastlines (smooth basaltic tones, zero dark dot artifacts)
      for (let m = 0; m < rowMaria.length; m += 1) {
        const mr = rowMaria[m];
        const dLat = (lat - mr[0]) / mr[2];
        const dLon = wrapDLonDeg(lon, mr[1]) / mr[3];
        const d = Math.hypot(dLat, dLon);
        if (d < 1.45) {
          const edge = d + (nMacro - 0.5) * 0.42 + (nMicro - 0.5) * 0.14;
          const wgt = 1.0 - smoothstep(0.50, 1.18, edge);
          if (wgt > 0.001) {
            elev -= wgt * mr[4] * 0.85;
            darkMask = Math.max(darkMask, wgt * mr[5]);
          }
        }
      }

      // Named craters strictly in HEIGHT/NORMAL bump map (ZERO spiderweb ray spokes, ZERO dark albedo circles!)
      for (let c = 0; c < rowNamed.length; c += 1) {
        const cr = rowNamed[c];
        const dLat = lat - cr[0];
        const dLon = wrapDLonDeg(lon, cr[1]) * cosLat;
        const cRad = cr[2];
        if (Math.abs(dLon) > cRad * 1.5) continue;
        const rn = Math.hypot(dLat, dLon) / cRad;
        if (rn < 1.45) {
          if (rn < 0.78) {
            elev -= (1.0 - (rn / 0.78) ** 2) * 0.24;
            if (cr[4] && rn < 0.22) elev += (1.0 - rn / 0.22) * 0.12;
          } else if (rn < 1.32) {
            elev += Math.exp(-Math.pow((rn - 0.92) / 0.22, 2)) * 0.20;
          }
        }
      }

      // Multi-scale procedural craters (strictly heightfield relief only)
      for (let i = 0; i < rowProc.length; i += 1) {
        const pr = rowProc[i];
        const cRad = pr[2];
        const dLon = wrapDLonDeg(lon, pr[1]) * cosLat;
        if (Math.abs(dLon) > cRad * 1.5) continue;
        const dLat = lat - pr[0];
        const rn = Math.hypot(dLat, dLon) / cRad;
        if (rn < 1.35) {
          const cRim = pr[3];
          if (rn < 0.80) elev -= (1.0 - (rn / 0.80) ** 2) * (0.09 + cRim * 0.30);
          else elev += Math.exp(-Math.pow((rn - 0.94) / 0.20, 2)) * (0.06 + cRim * 0.22);
        }
      }

      elev = clamp(elev, 0.0, 1.0);
      heightBuf[py * width + px] = elev;

      // Photorealistic LRO palette: Maria (#525864-#686f7c) vs Highlands (#b8bec8-#d4d8df)
      const mariaR = lerp(82, 104, nMacro) / 255;
      const mariaG = lerp(88, 111, nMacro) / 255;
      const mariaB = lerp(100, 124, nMacro) / 255;
      const highR = lerp(184, 212, nMacro) / 255;
      const highG = lerp(190, 216, nMacro) / 255;
      const highB = lerp(200, 223, nMacro) / 255;
      const regR = lerp(highR, mariaR, clamp(darkMask * 1.35, 0, 1));
      const regG = lerp(highG, mariaG, clamp(darkMask * 1.35, 0, 1));
      const regB = lerp(highB, mariaB, clamp(darkMask * 1.35, 0, 1));
      const microMod = (nMicro - 0.5) * 0.06 + (elev - 0.52) * 0.03;
      const idx = (py * width + px) * 4;
      aData[idx] = Math.round(clamp(regR + microMod, 0.24, 0.89) * 255);
      aData[idx + 1] = Math.round(clamp(regG + microMod, 0.26, 0.90) * 255);
      aData[idx + 2] = Math.round(clamp(regB + microMod, 0.30, 0.92) * 255);
      aData[idx + 3] = 255;
    }
  }
  aCtx.putImageData(aImg, 0, 0);

  // Pass 2: Sobel tangent-space Normal Map from heightfield
  const normalCanvas = document.createElement('canvas');
  normalCanvas.width = width;
  normalCanvas.height = height;
  const nCtx = normalCanvas.getContext('2d');
  const nImg = nCtx.createImageData(width, height);
  const nData = nImg.data;
  const hAt = (x, y) => {
    const wx = ((x % width) + width) % width;
    const wy = clamp(y, 0, height - 1);
    return heightBuf[wy * width + wx];
  };
  const strength = 5.4;
  for (let py = 0; py < height; py += 1) {
    for (let px = 0; px < width; px += 1) {
      const gx = (hAt(px + 1, py - 1) + 2 * hAt(px + 1, py) + hAt(px + 1, py + 1))
               - (hAt(px - 1, py - 1) + 2 * hAt(px - 1, py) + hAt(px - 1, py + 1));
      const gy = (hAt(px - 1, py + 1) + 2 * hAt(px, py + 1) + hAt(px + 1, py + 1))
               - (hAt(px - 1, py - 1) + 2 * hAt(px, py - 1) + hAt(px + 1, py - 1));
      const nx = -gx * strength;
      const ny = gy * strength;
      const nz = 1.0;
      const invL = 1.0 / (Math.hypot(nx, ny, nz) || 1);
      const idx = (py * width + px) * 4;
      nData[idx] = Math.round((nx * invL * 0.5 + 0.5) * 255);
      nData[idx + 1] = Math.round((ny * invL * 0.5 + 0.5) * 255);
      nData[idx + 2] = Math.round((nz * invL * 0.5 + 0.5) * 255);
      nData[idx + 3] = 255;
    }
  }
  nCtx.putImageData(nImg, 0, 0);

  const albedoTex = new THREE.CanvasTexture(albedoCanvas);
  albedoTex.colorSpace = THREE.SRGBColorSpace;
  albedoTex.wrapS = THREE.RepeatWrapping;
  albedoTex.anisotropy = 4;
  albedoTex.needsUpdate = true;

  const normalTex = new THREE.CanvasTexture(normalCanvas);
  normalTex.wrapS = THREE.RepeatWrapping;
  normalTex.anisotropy = 4;
  normalTex.needsUpdate = true;

  cachedLunarTextures = { albedoTex, normalTex };
  return cachedLunarTextures;
}

// =========================================================================
// 2. GLSL SHADERS: EARTH (WITH SOLAR ECLIPSE SHADOW), MOON & BLOOD MOON
// =========================================================================
const EARTH_ORBIT_VERT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vNormalWorld;
  varying vec3 vPosWorld;
  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vPosWorld = wp.xyz;
    vNormalWorld = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const EARTH_ORBIT_FRAG = /* glsl */ `
  uniform sampler2D uAlbedo;
  uniform sampler2D uLandMask;
  uniform sampler2D uNightLights;
  uniform vec3 uSunDir;
  uniform vec3 uMoonPos;
  uniform float uSolarEclipseActive;
  uniform float uSolarTotalMask;
  uniform float uSolarUmbraR;
  uniform float uSolarPenumbraR;
  uniform float uIsDark;

  varying vec2 vUv;
  varying vec3 vNormalWorld;
  varying vec3 vPosWorld;

  void main() {
    vec3 N = normalize(vNormalWorld);
    vec3 V = normalize(cameraPosition - vPosWorld);
    vec3 L = normalize(uSunDir);

    vec3 albedo = texture2D(uAlbedo, vUv).rgb;
    float land = texture2D(uLandMask, vUv).r;
    vec3 nightCity = texture2D(uNightLights, vUv).rgb;

    float ndl = dot(N, L);
    float ndv = max(dot(N, V), 0.0);
    float fres = pow(1.0 - ndv, 3.0);
    float dayFactor = smoothstep(-0.12, 0.12, ndl);
    float diff = max(ndl, 0.0);

    // Subtle warm amber twilight band along terminator (N · L ≈ 0)
    float twilightCore = exp(-pow((ndl + 0.02) * 6.4, 2.0));
    float twilightWide = exp(-pow(ndl * 3.8, 2.0));
    float twilight = (twilightCore * 0.14 + twilightWide * 0.06) * (0.75 + 0.45 * fres);
    vec3 twilightCol = mix(vec3(0.96, 0.42, 0.16), vec3(1.0, 0.64, 0.28), smoothstep(-0.08, 0.10, ndl)) * twilight * mix(0.82, 1.0, uIsDark);

    vec3 H = normalize(L + V);
    float spec = pow(max(dot(N, H), 0.0), 38.0) * (1.0 - land) * dayFactor * 0.48;

    vec3 nightBase = albedo * mix(0.025, 0.012, uIsDark) + vec3(0.001, 0.003, 0.009) * (1.0 - land);
    float nightMask = smoothstep(0.0, -0.22, ndl);
    vec3 nightCol = nightBase + nightCity * nightMask * 0.55;
    vec3 dayOcean = albedo * vec3(1.06, 1.24, 1.48) + vec3(0.006, 0.025, 0.068);
    vec3 dayLand = albedo * 1.06;
    vec3 dayBase = mix(dayOcean, dayLand, land);
    vec3 dayCol = dayBase * (0.06 + 1.08 * diff) + vec3(0.85, 0.94, 1.0) * spec;
    vec3 color = mix(nightCol, dayCol, dayFactor) + twilightCol * 0.68;

    // GLSL Ray-Sphere Solar Eclipse Shadow cast onto Earth continents/oceans
    if (uSolarEclipseActive > 0.5 && ndl > -0.05) {
      vec3 rel = vPosWorld - uMoonPos;
      float along = dot(rel, -L);
      if (along > 0.0) {
        vec3 perpVec = rel - (-L) * along;
        float dPerp = length(perpVec);
        float penW = 1.0 - smoothstep(uSolarUmbraR, max(uSolarUmbraR + 0.02, uSolarPenumbraR), dPerp);
        float umbW = uSolarTotalMask * (1.0 - smoothstep(uSolarUmbraR * 0.65, max(uSolarUmbraR * 0.68, uSolarUmbraR), dPerp));
        float shadowAmt = clamp(penW * (uSolarTotalMask > 0.5 ? 0.54 : 0.42) + umbW * 0.44, 0.0, 0.94);
        // Subtle twilight copper tint right on the umbra perimeter (total solar eclipse only)
        float ringGlow = uSolarTotalMask * exp(-pow((dPerp - uSolarUmbraR) / max(0.04, uSolarUmbraR * 0.45), 2.0)) * 0.16;
        color = mix(color, color * 0.08 + vec3(0.02, 0.02, 0.04), shadowAmt) + vec3(0.95, 0.46, 0.18) * ringGlow;
      }
    }

    vec3 rayleighRim = mix(vec3(0.14, 0.44, 0.94), vec3(0.32, 0.72, 1.0), dayFactor);
    vec3 limbTint = mix(rayleighRim, vec3(0.96, 0.52, 0.22), twilightCore * 0.50);
    color += limbTint * fres * (0.26 + 0.44 * dayFactor) * mix(0.75, 1.0, uIsDark);

    // Ensure proper sRGB output encoding for ShaderMaterial (matches SRGBColorSpace textures)
    gl_FragColor = vec4(pow(max(color, vec3(0.0)), vec3(1.0 / 2.2)), 1.0);
  }
`;

const ATMO_RIM_VERT = /* glsl */ `
  varying vec3 vNormalWorld;
  varying vec3 vPosWorld;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vPosWorld = wp.xyz;
    vNormalWorld = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const ATMO_RIM_FRAG = /* glsl */ `
  uniform vec3 uSunDir;
  uniform float uIntensity;
  uniform float uIsDark;
  varying vec3 vNormalWorld;
  varying vec3 vPosWorld;
  void main() {
    vec3 N = normalize(vNormalWorld);
    vec3 V = normalize(cameraPosition - vPosWorld);
    float rim = pow(1.0 - max(dot(N, V), 0.0), 3.0);
    float ndl = dot(N, normalize(uSunDir));
    float sunAmt = smoothstep(-0.22, 0.36, ndl);
    float twilight = exp(-pow((ndl + 0.02) * 5.2, 2.0));
    vec3 dayBlue = mix(vec3(0.02, 0.52, 0.80), vec3(0.36, 0.76, 1.0), uIsDark);
    vec3 nightBlue = mix(vec3(0.11, 0.23, 0.54), vec3(0.05, 0.14, 0.42), uIsDark);
    vec3 twiAmber = mix(vec3(0.92, 0.36, 0.08), vec3(0.98, 0.56, 0.22), uIsDark);
    vec3 col = mix(mix(nightBlue, dayBlue, sunAmt), twiAmber, twilight * 0.56);
    float alpha = clamp(rim * uIntensity * (0.26 + 0.74 * sunAmt + twilight * 0.20), 0.0, 0.90);
    gl_FragColor = vec4(mix(col, col * alpha, uIsDark), alpha);
  }
`;

const MOON_VERT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vNormalWorld;
  varying vec3 vPosWorld;
  varying vec3 vPosLocal;
  void main() {
    vUv = uv;
    vPosLocal = position;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vPosWorld = wp.xyz;
    vNormalWorld = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const MOON_FRAG = /* glsl */ `
  uniform sampler2D uAlbedo;
  uniform sampler2D uNormalMap;
  uniform sampler2D uRealMoonTex;
  uniform float uHasRealMoon;
  uniform float uPhotoTexel;
  uniform vec3 uSunDir;
  uniform float uNormalScale;
  uniform float uEarthshine;
  uniform float uLunarEclipseMode; // 0=none, 1=orbit3D ray, 2=close-up disc shadow
  uniform vec3 uEarthPos;
  uniform float uEarthUmbraR;
  uniform float uEarthPenumbraR;
  uniform vec2 uShadowOffset; // close-up normalized disc coords
  uniform float uDiscRadius;
  uniform float uEclipseUmbraStrength; // 0..1 depth into umbra

  varying vec2 vUv;
  varying vec3 vNormalWorld;
  varying vec3 vPosWorld;
  varying vec3 vPosLocal;

  vec3 perturbNormal(vec3 N, vec3 p, vec2 uv) {
    vec3 dp1 = dFdx(p);
    vec3 dp2 = dFdy(p);
    vec2 duv1 = dFdx(uv);
    vec2 duv2 = dFdy(uv);
    vec3 dp2perp = cross(dp2, N);
    vec3 dp1perp = cross(N, dp1);
    vec3 T = dp2perp * duv1.x + dp1perp * duv2.x;
    vec3 B = dp2perp * duv1.y + dp1perp * duv2.y;
    float invMax = inversesqrt(max(max(dot(T, T), dot(B, B)), 1e-8));
    vec3 mapN = texture2D(uNormalMap, uv).xyz * 2.0 - 1.0;
    mapN.xy *= uNormalScale;
    return normalize(T * invMax * mapN.x + B * invMax * mapN.y + N * mapN.z);
  }

  float luma3(vec3 c) {
    return dot(c, vec3(0.299, 0.587, 0.114));
  }

  void main() {
    vec3 geomN = normalize(vNormalWorld);
    vec3 procN = perturbNormal(geomN, vPosWorld, vUv);
    vec3 V = normalize(cameraPosition - vPosWorld);
    vec3 L = normalize(uSunDir);

    vec3 procAlbedo = texture2D(uAlbedo, vUv).rgb;
    vec3 pl = normalize(vPosLocal);
    // Exact orthographic mapping to NASA LROC WAC near-side photo:
    // On Three.js SphereGeometry: lon=0 (sub-Earth) is +X, North is +Y, East (Mare Crisium) is -Z
    vec2 disc = vec2(-pl.z, pl.y);
    float dr = length(disc);
    if (dr > 0.978) disc *= 0.978 / dr;
    vec2 photoUv = disc * 0.5 + 0.5;
    float nearW = smoothstep(-0.04, 0.14, pl.x) * uHasRealMoon;
    vec3 photoRgb = texture2D(uRealMoonTex, photoUv).rgb;
    vec3 albedo = mix(procAlbedo, photoRgb, nearW);

    // Subtle luminance-gradient relief on the real NASA photo along the grazing terminator
    float stepUv = max(0.001, uPhotoTexel);
    float lumR = luma3(texture2D(uRealMoonTex, clamp(photoUv + vec2(stepUv, 0.0), 0.01, 0.99)).rgb);
    float lumL = luma3(texture2D(uRealMoonTex, clamp(photoUv - vec2(stepUv, 0.0), 0.01, 0.99)).rgb);
    float lumU = luma3(texture2D(uRealMoonTex, clamp(photoUv + vec2(0.0, stepUv), 0.01, 0.99)).rgb);
    float lumD = luma3(texture2D(uRealMoonTex, clamp(photoUv - vec2(0.0, stepUv), 0.01, 0.99)).rgb);
    float reliefGate = smoothstep(0.18, 0.45, pl.x) * nearW;
    vec3 photoBump = vec3(-(lumR - lumL), -(lumU - lumD), 0.0) * 0.42;
    vec3 rightAxis = normalize(cross(vec3(0.0, 1.0, 0.0), geomN) + vec3(0.0001, 0.0, 0.0));
    vec3 upAxis = normalize(cross(geomN, rightAxis));
    vec3 photoN = normalize(geomN + (rightAxis * photoBump.x + upAxis * photoBump.y) * reliefGate);
    vec3 N = normalize(mix(procN, photoN, nearW * 0.85));

    float ndlGeom = dot(geomN, L);
    float ndlBump = dot(N, L);

    // Realistic matte dusty regolith (crisp craters right at grazing terminator, clean disc elsewhere)
    float lambert = max(ndlBump, 0.0);
    float geomMask = smoothstep(-0.06, 0.07, ndlGeom);
    float ndv = max(dot(N, V), 0.06);
    float ls = lambert / max(0.32, lambert + ndv * 0.62);
    float lit = mix(lambert, ls * 0.95, 0.38) * geomMask;
    float edgeFade = smoothstep(0.0, 0.12, max(dot(geomN, V), 0.0));

    // Smooth, subtle slate-navy Earthshine on dark side (~3-5% brightness after gamma)
    vec3 earthshineBase = mix(vec3(0.002, 0.004, 0.008), albedo * vec3(0.04, 0.07, 0.14), 0.55);
    vec3 earthshineCol = earthshineBase * (uEarthshine * 0.65);
    vec3 color = albedo * (lit * 1.12) * (0.90 + 0.10 * edgeFade) + earthshineCol * (1.0 - geomMask * 0.94);

    float termSoft = smoothstep(-0.04, 0.12, ndlGeom);
    color = mix(earthshineCol, color, mix(0.24, 1.0, termSoft));

    // GLSL Ray-Sphere Earth Umbra / Penumbra & Rayleigh Blood Moon Scattering
    float dPerp = 999.0;
    float rUmbra = 1.0;
    float rPen = 1.5;
    bool inShadowZone = false;

    if (uLunarEclipseMode > 0.5 && uLunarEclipseMode < 1.5) {
      vec3 rel = vPosWorld - uEarthPos;
      float along = dot(rel, -L);
      if (along > 0.0) {
        vec3 perp = rel - (-L) * along;
        dPerp = length(perp);
        rUmbra = uEarthUmbraR;
        rPen = uEarthPenumbraR;
        inShadowZone = dPerp < rPen;
      }
    } else if (uLunarEclipseMode >= 1.5) {
      vec2 rel2 = vPosWorld.xy - uShadowOffset;
      dPerp = length(rel2);
      rUmbra = uDiscRadius * 1.28;
      rPen = uDiscRadius * 2.05;
      inShadowZone = dPerp < rPen;
    }

    if (inShadowZone) {
      float penFactor = 1.0 - smoothstep(rUmbra * 0.96, rPen, dPerp);
      float umbFactor = (1.0 - smoothstep(rUmbra * 0.86, rUmbra * 1.02, dPerp)) * smoothstep(0.0, 0.08, uEclipseUmbraStrength);
      float coreDist = clamp(dPerp / max(0.01, rUmbra), 0.0, 1.0);

      // Physically inspired Rayleigh refracted light inside Earth's umbra:
      // Deep crimson core -> luminous brick-copper mid-umbra -> faint turquoise ozone fringe
      vec3 deepCore = vec3(0.28, 0.04, 0.015);
      vec3 copperRed = vec3(0.88, 0.27, 0.07);
      vec3 bloodTint = mix(deepCore, copperRed, smoothstep(0.05, 0.86, coreDist)) * (0.68 + 0.52 * uEclipseUmbraStrength);
      float ozoneBand = exp(-pow((coreDist - 0.94) / 0.09, 2.0)) * 0.22;
      vec3 refracted = albedo * (bloodTint * 1.55 + vec3(0.18, 0.48, 0.68) * ozoneBand);

      vec3 penDim = color * mix(1.0, 0.36, penFactor);
      color = mix(penDim, refracted, umbFactor * 0.94);
    }

    // Ensure proper sRGB output encoding for ShaderMaterial (matches SRGBColorSpace textures)
    gl_FragColor = vec4(pow(max(color, vec3(0.0)), vec3(1.0 / 2.2)), 1.0);
  }
`;

// Solar Eclipse Close-Up Shader (Corona Streamers + Chromosphere + Diamond Ring + Annular Fire)
const SOLAR_ECLIPSE_FRAG = /* glsl */ `
  uniform float uKind; // 1=total, 2=annular, 3=partial
  uniform float uTime;
  uniform float uMoonRatio; // angular ratio R_moon / R_sun
  uniform vec2 uMoonOffset; // in UV units relative to sun center
  varying vec2 vUv;

  ${GLSL_NOISE_3D}

  void main() {
    vec2 p = (vUv - 0.5) * 2.0; // [-1, 1]
    float r = length(p);
    float ang = atan(p.y, p.x);
    float sunR = 0.56;
    float moonR = sunR * clamp(uMoonRatio, 0.72, 1.12);
    float dMoon = length(p - uMoonOffset);

    vec3 col = vec3(0.0);
    float alpha = 0.0;

    if (uKind < 1.5) {
      // Total Solar Eclipse: streaming pearlescent corona + magenta chromosphere + Diamond Ring
      float rOut = max(0.001, r - moonR);
      float coronaFall = exp(-rOut * 3.8) * 1.25 + exp(-rOut * 9.5) * 0.85;
      float streamN = fbm3D(vec3(cos(ang) * 3.2, sin(ang) * 3.2, r * 1.8 - uTime * 0.08));
      float plumes = 0.55 + 0.65 * abs(sin(ang * 2.0 + streamN * 1.2)) + 0.28 * streamN;
      vec3 coronaCol = mix(vec3(0.45, 0.68, 0.96), vec3(1.0, 0.96, 0.86), exp(-rOut * 5.0));
      float cAlpha = clamp(coronaFall * plumes, 0.0, 1.0) * (1.0 - smoothstep(0.76, 1.0, r));
      col += coronaCol * cAlpha * 1.15;
      alpha = max(alpha, cAlpha);

      // Thin crimson chromosphere ring right along lunar limb
      float chromo = exp(-pow((dMoon - moonR) / 0.018, 2.0));
      col += vec3(1.0, 0.28, 0.42) * chromo * 0.68;

      // Crisp Diamond Ring glint at ~2 o'clock
      vec2 diamPos = normalize(vec2(0.86, 0.50)) * moonR;
      float dDiam = length(p - diamPos);
      float diamond = exp(-dDiam * 26.0) * 1.8 + exp(-pow((abs(p.x - diamPos.x) * 1.4 + abs(p.y - diamPos.y) * 9.0), 1.0) * 4.0) * 0.55;
      col += vec3(1.0, 0.98, 0.88) * diamond;
      alpha = max(alpha, clamp(diamond * 0.85, 0.0, 1.0));

      // Dark lunar silhouette
      float moonMask = 1.0 - smoothstep(moonR - 0.012, moonR + 0.008, dMoon);
      if (moonMask > 0.01) {
        vec3 darkMoon = vec3(0.018, 0.028, 0.052);
        col = mix(col, darkMoon, moonMask);
        alpha = max(alpha, moonMask);
      }
    } else if (uKind < 2.5) {
      // Annular Solar Eclipse: blazing granulated Ring of Fire
      float gran = 0.88 + 0.14 * snoise3D(vec3(p * 14.0, uTime * 0.1));
      float mu = sqrt(max(0.0, 1.0 - (r / sunR) * (r / sunR)));
      vec3 sunCol = mix(vec3(0.96, 0.42, 0.08), vec3(1.0, 0.95, 0.72), pow(mu, 0.45)) * gran;
      float sunMask = 1.0 - smoothstep(sunR - 0.015, sunR + 0.012, r);
      float halo = exp(-max(0.0, r - sunR) * 5.2) * 0.65 * (1.0 - smoothstep(0.76, 1.0, r));
      col = vec3(1.0, 0.72, 0.24) * halo;
      alpha = halo;
      col = mix(col, sunCol, sunMask);
      alpha = max(alpha, sunMask);

      float occR = sunR * clamp(uMoonRatio, 0.85, 0.98);
      float moonMask = 1.0 - smoothstep(occR - 0.012, occR + 0.008, dMoon);
      col = mix(col, vec3(0.022, 0.032, 0.056), moonMask);
      alpha = max(alpha, moonMask);
    } else {
      // Partial Solar Eclipse
      float gran = 0.90 + 0.12 * snoise3D(vec3(p * 12.0, uTime * 0.1));
      float mu = sqrt(max(0.0, 1.0 - (r / sunR) * (r / sunR)));
      vec3 sunCol = mix(vec3(0.96, 0.50, 0.08), vec3(1.0, 0.96, 0.78), pow(mu, 0.45)) * gran;
      float sunMask = 1.0 - smoothstep(sunR - 0.014, sunR + 0.012, r);
      float halo = exp(-max(0.0, r - sunR) * 6.0) * 0.48 * (1.0 - smoothstep(0.74, 1.0, r));
      col = vec3(1.0, 0.80, 0.28) * halo;
      alpha = halo;
      col = mix(col, sunCol, sunMask);
      alpha = max(alpha, sunMask);

      float moonMask = 1.0 - smoothstep(moonR - 0.014, moonR + 0.010, dMoon);
      col = mix(col, vec3(0.022, 0.032, 0.056), moonMask * sunMask);
      alpha = max(alpha, moonMask * sunMask);
    }

    gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
  }
`;

// 3D Translucent Tidal Bulge Ellipsoid Shader
const TIDAL_FRAG = /* glsl */ `
  uniform float uStrength; // 0=neap, 1=spring/king
  varying vec3 vNormalWorld;
  varying vec3 vPosWorld;
  varying vec3 vPosLocal;
  void main() {
    vec3 N = normalize(vNormalWorld);
    vec3 V = normalize(cameraPosition - vPosWorld);
    float fres = pow(1.0 - abs(dot(N, V)), 2.1);
    float bulgeAlign = pow(abs(normalize(vPosLocal).x), 2.0);
    vec3 baseCol = mix(vec3(0.08, 0.52, 0.88), vec3(0.18, 0.88, 0.96), bulgeAlign * 0.75 + uStrength * 0.25);
    float alpha = (0.10 + fres * 0.38 + bulgeAlign * (0.08 + 0.14 * uStrength));
    gl_FragColor = vec4(baseCol, clamp(alpha, 0.0, 0.58));
  }
`;

const SHADOW_CONE_VERT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vNormalWorld;
  varying vec3 vPosWorld;
  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vPosWorld = wp.xyz;
    vNormalWorld = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const SHADOW_CONE_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  varying vec2 vUv;
  varying vec3 vNormalWorld;
  varying vec3 vPosWorld;
  void main() {
    vec3 N = normalize(vNormalWorld);
    vec3 V = normalize(cameraPosition - vPosWorld);
    float edgeFade = smoothstep(0.0, 0.45, abs(dot(N, V)));
    float axialFade = 1.0 - smoothstep(0.45, 1.0, vUv.x);
    gl_FragColor = vec4(uColor, uOpacity * edgeFade * axialFade);
  }
`;

function createOpenFrustumGeo(r0, r1, length, segs = 40) {
  const pos = [];
  const uvs = [];
  const idx = [];
  for (let i = 0; i <= segs; i += 1) {
    const a = (i / segs) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    // Start at x = 0, extend along -X to -length
    pos.push(0, ca * r0, sa * r0);
    uvs.push(0, i / segs);
    pos.push(-length, ca * r1, sa * r1);
    uvs.push(1, i / segs);
  }
  for (let i = 0; i < segs; i += 1) {
    const k = i * 2;
    idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

// =========================================================================
// 3. LUNAR ORBIT 3D SCENE (EXACT OFF-AXIS MATCH TO projection3d.js!)
// =========================================================================
let loState = null;
let cachedRealMoonTex = null;
let cachedRealMoonImgRef = null;
let fallbackMoonPhotoTex = null;

function getFallbackMoonPhotoTex() {
  if (!fallbackMoonPhotoTex) {
    fallbackMoonPhotoTex = new THREE.DataTexture(new Uint8Array([160, 164, 172, 255]), 1, 1);
    fallbackMoonPhotoTex.needsUpdate = true;
  }
  return fallbackMoonPhotoTex;
}

function bindRealMoonPhoto(moonMat, img) {
  if (!moonMat?.uniforms?.uRealMoonTex) return;
  if (img && img.complete && img.naturalWidth > 0) {
    if (!cachedRealMoonTex || cachedRealMoonImgRef !== img) {
      cachedRealMoonTex?.dispose?.();
      const tex = new THREE.Texture(img);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.needsUpdate = true;
      cachedRealMoonTex = tex;
      cachedRealMoonImgRef = img;
    }
    moonMat.uniforms.uRealMoonTex.value = cachedRealMoonTex;
    moonMat.uniforms.uHasRealMoon.value = 1.0;
    moonMat.uniforms.uPhotoTexel.value = 1.0 / Math.max(256, img.naturalWidth);
  } else {
    moonMat.uniforms.uRealMoonTex.value = getFallbackMoonPhotoTex();
    moonMat.uniforms.uHasRealMoon.value = 0.0;
  }
}

function createFallbackEarthTex() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, 128);
  g.addColorStop(0.0, '#dceefb'); g.addColorStop(0.14, '#0d4f8b');
  g.addColorStop(0.5, '#09437c'); g.addColorStop(0.86, '#0d4f8b'); g.addColorStop(1.0, '#dceefb');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 256, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function initLunarOrbitScene() {
  if (loState) return loState;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 1.5, 10, 4000);

  const rootGroup = new THREE.Group();
  scene.add(rootGroup);

  const fallbackTex = createFallbackEarthTex();
  const fallbackMask = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  fallbackMask.needsUpdate = true;
  const fallbackLights = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  fallbackLights.needsUpdate = true;

  const earthGroup = new THREE.Group();
  const earthMat = new THREE.ShaderMaterial({
    vertexShader: EARTH_ORBIT_VERT,
    fragmentShader: EARTH_ORBIT_FRAG,
    uniforms: {
      uAlbedo: { value: fallbackTex },
      uLandMask: { value: fallbackMask },
      uNightLights: { value: fallbackLights },
      uSunDir: { value: new THREE.Vector3(1, 0, 0) },
      uMoonPos: { value: new THREE.Vector3(160, 0, 0) },
      uSolarEclipseActive: { value: 0.0 },
      uSolarTotalMask: { value: 0.0 },
      uSolarUmbraR: { value: 4.0 },
      uSolarPenumbraR: { value: 18.0 },
      uIsDark: { value: 1.0 }
    }
  });
  const earthMesh = new THREE.Mesh(new THREE.SphereGeometry(1, 56, 40), earthMat);
  const atmoMat = new THREE.ShaderMaterial({
    vertexShader: ATMO_RIM_VERT,
    fragmentShader: ATMO_RIM_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uSunDir: { value: new THREE.Vector3(1, 0, 0) },
      uIntensity: { value: 1.08 },
      uIsDark: { value: 1.0 }
    }
  });
  const atmoMesh = new THREE.Mesh(new THREE.SphereGeometry(1.068, 40, 28), atmoMat);
  earthGroup.add(earthMesh, atmoMesh);
  rootGroup.add(earthGroup);

  const tidalMat = new THREE.ShaderMaterial({
    vertexShader: EARTH_ORBIT_VERT.replace('varying vec2 vUv;', 'varying vec2 vUv;\nvarying vec3 vPosLocal;').replace('vUv = uv;', 'vUv = uv;\nvPosLocal = position;'),
    fragmentShader: TIDAL_FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
    uniforms: { uStrength: { value: 0.5 } }
  });
  const tidalMesh = new THREE.Mesh(new THREE.SphereGeometry(1, 56, 36), tidalMat);
  tidalMesh.visible = false;
  rootGroup.add(tidalMesh);

  const moonTex = bakeLunarTextures(256, 128);
  scheduleLunarHiResUpgrade(1024, 512, 10);
  const moonMat = new THREE.ShaderMaterial({
    vertexShader: MOON_VERT,
    fragmentShader: MOON_FRAG,
    uniforms: {
      uAlbedo: { value: moonTex.albedoTex },
      uNormalMap: { value: moonTex.normalTex },
      uRealMoonTex: { value: getFallbackMoonPhotoTex() },
      uHasRealMoon: { value: 0.0 },
      uPhotoTexel: { value: 1.0 / 512.0 },
      uSunDir: { value: new THREE.Vector3(1, 0, 0) },
      uNormalScale: { value: 1.15 },
      uEarthshine: { value: 0.08 },
      uLunarEclipseMode: { value: 1.0 },
      uEarthPos: { value: new THREE.Vector3(0, 0, 0) },
      uEarthUmbraR: { value: 24.0 },
      uEarthPenumbraR: { value: 44.0 },
      uShadowOffset: { value: new THREE.Vector2(0, 0) },
      uDiscRadius: { value: 1.0 },
      uEclipseUmbraStrength: { value: 1.0 }
    }
  });
  const moonMesh = new THREE.Mesh(new THREE.SphereGeometry(1, 52, 36), moonMat);
  rootGroup.add(moonMesh);

  // Translucent open-ended shadow frustums (Earth + Moon umbra/penumbra)
  const earthPenMesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.ShaderMaterial({
    vertexShader: SHADOW_CONE_VERT,
    fragmentShader: SHADOW_CONE_FRAG,
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: { uColor: { value: new THREE.Color(0x0f172a) }, uOpacity: { value: 0.24 } }
  }));
  const earthUmbMesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.ShaderMaterial({
    vertexShader: SHADOW_CONE_VERT,
    fragmentShader: SHADOW_CONE_FRAG,
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: { uColor: { value: new THREE.Color(0x020617) }, uOpacity: { value: 0.44 } }
  }));
  const moonPenMesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.ShaderMaterial({
    vertexShader: SHADOW_CONE_VERT,
    fragmentShader: SHADOW_CONE_FRAG,
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: { uColor: { value: new THREE.Color(0x0f172a) }, uOpacity: { value: 0.26 } }
  }));
  const moonUmbMesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.ShaderMaterial({
    vertexShader: SHADOW_CONE_VERT,
    fragmentShader: SHADOW_CONE_FRAG,
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: { uColor: { value: new THREE.Color(0x020617) }, uOpacity: { value: 0.50 } }
  }));
  rootGroup.add(earthPenMesh, earthUmbMesh, moonPenMesh, moonUmbMesh);

  loState = {
    scene, camera, rootGroup, earthGroup, earthMesh, earthMat, atmoMat,
    tidalMesh, tidalMat, moonMesh, moonMat,
    earthPenMesh, earthUmbMesh, moonPenMesh, moonUmbMesh,
    fallbackTex, fallbackMask, fallbackLights, lastConeKey: '', texBound: false
  };
  return loState;
}

/**
 * Render the 3D Lunar Orbit bodies with exact projection match to projection3d.js!
 */
export function renderLunarOrbit3D(ctx, rect, params = {}) {
  if (isEmbedPrefer2D()) return { rendered: false };
  ensureAstroContextRecovery();
  const renderer = getSharedWebGLRenderer();
  if (!renderer || typeof document === 'undefined') return { rendered: false };
  const s = initLunarOrbitScene();
  const w = Math.max(64, Math.round(rect.w));
  const h = Math.max(64, Math.round(rect.h));
  const dpr = Math.max(1, Math.min(1.5, params.dpr || 1));
  setSharedRendererSize(w, h, dpr);
  const prevToneMapping = renderer.toneMapping;
  try {
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.setClearColor(0x000000, 0);

  // Bind / hot-swap baked Natural Earth textures (disposes old Stage-1 CanvasTextures cleanly)
  if (params.earthTextures?.albedoCanvas && s.boundEarthAlbedo !== params.earthTextures.albedoCanvas) {
    const prevAlb = s.earthMat.uniforms.uAlbedo.value;
    const prevMask = s.earthMat.uniforms.uLandMask.value;
    const prevLights = s.earthMat.uniforms.uNightLights.value;
    const tAlb = new THREE.CanvasTexture(params.earthTextures.albedoCanvas);
    tAlb.colorSpace = THREE.SRGBColorSpace;
    tAlb.anisotropy = 4;
    const tMask = new THREE.CanvasTexture(params.earthTextures.landMaskCanvas);
    const tLights = new THREE.CanvasTexture(params.earthTextures.nightLightsCanvas);
    s.earthMat.uniforms.uAlbedo.value = tAlb;
    s.earthMat.uniforms.uLandMask.value = tMask;
    s.earthMat.uniforms.uNightLights.value = tLights;
    if (prevAlb && prevAlb !== s.fallbackTex) prevAlb.dispose?.();
    if (prevMask && prevMask !== s.fallbackMask) prevMask.dispose?.();
    if (prevLights && prevLights !== s.fallbackLights) prevLights.dispose?.();
    s.boundEarthAlbedo = params.earthTextures.albedoCanvas;
    s.texBound = true;
  }

  // Exact perspective camera matching projection3d.js:
  //   k = focal / (focal - z2), sx = cx + x1 * scale * k, sy = cy - y2 * scale * k
  const yawDeg = params.yawDeg ?? -26;
  const pitchDeg = params.pitchDeg ?? 28;
  const focal = params.focal ?? 1000;
  const zoom = params.zoom ?? 1.0;
  const cx = params.cx ?? (rect.x + w * 0.5);
  const cy = params.cy ?? (rect.y + h * 0.5);

  const fovDeg = 2 * Math.atan((h * 0.5) / (focal * zoom)) * (180 / Math.PI);
  s.camera.fov = fovDeg;
  s.camera.aspect = w / h;
  s.camera.near = 20;
  s.camera.far = Math.max(3000, focal * 4);
  s.camera.position.set(0, 0, focal);
  s.camera.lookAt(0, 0, 0);
  // Off-axis principal point shift so origin (0,0,0) lands EXACTLY on (cx, cy)
  s.camera.setViewOffset(w, h, (w * 0.5) - (cx - rect.x), (h * 0.5) - (cy - rect.y), w, h);
  s.camera.updateProjectionMatrix();
  s.camera.updateMatrixWorld(true);

  // Match projection3d.js transform: rotate Y by +yaw, then X by +pitch
  const qY = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yawDeg * DEG2RAD);
  const qX = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), pitchDeg * DEG2RAD);
  s.rootGroup.quaternion.copy(qX).multiply(qY);
  s.rootGroup.updateMatrixWorld(true);

  // Sun direction (+X in world) transformed into camera space directly from rootGroup.matrixWorld
  // Guarantees dot(sunWorld, umbraAxisWorld) === -1.0 at every yaw/pitch angle.
  const sunWorld = new THREE.Vector3(1, 0, 0).transformDirection(s.rootGroup.matrixWorld).normalize();
  const earthR = params.earthR ?? 30;
  const moonR = params.moonR ?? 15;
  const moonPos = params.moonPos || { x: 160, y: 0, z: 0 };

  // Earth spin aligns localTimeHours at Thailand meridian (100.5°E) so 12:00 faces +X Sun
  const observerLonDeg = Number.isFinite(params.observerLonDeg) ? params.observerLonDeg : 100.5;
  const spinDeg = (params.localTimeHours ?? 12) * 15 - 180 - observerLonDeg;
  s.earthGroup.rotation.set(0, spinDeg * DEG2RAD, 0);
  s.earthGroup.scale.setScalar(earthR);
  const isDarkOrbit = params.isDark !== false;
  s.earthMat.uniforms.uSunDir.value.copy(sunWorld);
  s.earthMat.uniforms.uIsDark.value = isDarkOrbit ? 1.0 : 0.0;
  s.atmoMat.uniforms.uSunDir.value.copy(sunWorld);
  s.atmoMat.uniforms.uIsDark.value = isDarkOrbit ? 1.0 : 0.0;
  s.atmoMat.uniforms.uIntensity.value = isDarkOrbit ? 1.12 : 0.72;
  const nextOrbitAtmoBlend = isDarkOrbit ? THREE.AdditiveBlending : THREE.NormalBlending;
  if (s.atmoMat.blending !== nextOrbitAtmoBlend) {
    s.atmoMat.blending = nextOrbitAtmoBlend;
    s.atmoMat.needsUpdate = true;
  }

  const moonWorld = new THREE.Vector3(moonPos.x, moonPos.y, moonPos.z).applyQuaternion(s.rootGroup.quaternion);
  s.earthMat.uniforms.uMoonPos.value.copy(moonWorld);
  const eclipseKind = params.eclipse?.kind || 'none';
  const isSolar = Boolean(params.eclipse?.isSolar && eclipseKind !== 'none');
  const isSolarTotal = eclipseKind === 'solar-total';
  s.earthMat.uniforms.uSolarEclipseActive.value = isSolar ? 1.0 : 0.0;
  s.earthMat.uniforms.uSolarTotalMask.value = isSolarTotal ? 1.0 : 0.0;
  s.earthMat.uniforms.uSolarUmbraR.value = moonR * (isSolarTotal ? 0.42 : 0.16);
  s.earthMat.uniforms.uSolarPenumbraR.value = moonR * 1.65;

  // Tidal Bulge Ellipsoid (3D translucent shell)
  const showTidal = Boolean(params.tidalAxes && params.showTidalBulge);
  s.tidalMesh.visible = showTidal;
  if (showTidal) {
    const ax = params.tidalAxes;
    s.tidalMesh.scale.set(ax.a, ax.c, ax.b);
    s.tidalMesh.rotation.set(0, (ax.peakAngleDeg || 0) * DEG2RAD, 0);
    s.tidalMat.uniforms.uStrength.value = params.tideStrength ?? 0.65;
  }

  // Moon positioned in orbit & Tidally Locked (near-side u=0.5 faces Earth (0,0,0))
  s.moonMesh.position.set(moonPos.x, moonPos.y, moonPos.z);
  s.moonMesh.scale.setScalar(moonR);
  const yawToEarth = params.tidalLocked !== false
    ? Math.atan2(moonPos.z, -moonPos.x)
    : 0;
  s.moonMesh.rotation.set(0, yawToEarth, 0);

  bindRealMoonPhoto(s.moonMat, params.moonPhotoImg);
  s.moonMat.uniforms.uSunDir.value.copy(sunWorld);
  s.moonMat.uniforms.uEarthPos.value.set(0, 0, 0);
  const isLunar = Boolean(params.eclipse?.isLunar && eclipseKind !== 'none');
  s.moonMat.uniforms.uLunarEclipseMode.value = isLunar ? 1.0 : 0.0;
  if (eclipseKind === 'lunar-penumbral') {
    s.moonMat.uniforms.uEarthUmbraR.value = 0.0;
    s.moonMat.uniforms.uEarthPenumbraR.value = params.earthPenumbraRAtOrbit ?? earthR * 1.48;
    s.moonMat.uniforms.uEclipseUmbraStrength.value = 0.0;
  } else if (eclipseKind === 'lunar-partial') {
    s.moonMat.uniforms.uEarthUmbraR.value = params.earthUmbraRAtOrbit ?? earthR * 0.78;
    s.moonMat.uniforms.uEarthPenumbraR.value = params.earthPenumbraRAtOrbit ?? earthR * 1.42;
    s.moonMat.uniforms.uEclipseUmbraStrength.value = 0.68;
  } else {
    s.moonMat.uniforms.uEarthUmbraR.value = params.earthUmbraRAtOrbit ?? earthR * 0.78;
    s.moonMat.uniforms.uEarthPenumbraR.value = params.earthPenumbraRAtOrbit ?? earthR * 1.38;
    s.moonMat.uniforms.uEclipseUmbraStrength.value = eclipseKind === 'lunar-total' ? 1.0 : 0.0;
  }
  s.moonMat.uniforms.uEarthshine.value = params.elongationDeg < 70 || params.elongationDeg > 290 ? 0.90 : 0.50;

  // Translucent 3D Umbra & Penumbra frustums
  const showCones = Boolean(params.showShadowCones);
  s.earthPenMesh.visible = showCones;
  s.earthUmbMesh.visible = showCones;
  const showMoonCones = Boolean(showCones && params.moonCone);
  s.moonPenMesh.visible = showMoonCones;
  s.moonUmbMesh.visible = showMoonCones;

  if (showCones) {
    const ec = params.earthCone || { umbraLen: 480, umbraEndR: 0, penLen: 480, penEndR: earthR * 2.65 };
    const mc = params.moonCone || { umbraLen: 140, umbraEndR: 0, penLen: 170, penEndR: moonR * 2.0 };
    const earthUmbEndR = Number.isFinite(ec.umbraEndR) ? ec.umbraEndR : 0;
    const moonUmbEndR = Number.isFinite(mc.umbraEndR) ? mc.umbraEndR : 0;
    const earthConeKey = `${earthR.toFixed(1)}:${ec.umbraLen.toFixed(0)}:${earthUmbEndR.toFixed(1)}:${ec.penLen.toFixed(0)}:${ec.penEndR.toFixed(1)}`;
    if (earthConeKey !== s.lastEarthConeKey) {
      s.earthUmbMesh.geometry?.dispose?.();
      s.earthUmbMesh.geometry = createOpenFrustumGeo(earthR * 0.99, earthUmbEndR, ec.umbraLen, 36);
      s.earthPenMesh.geometry?.dispose?.();
      s.earthPenMesh.geometry = createOpenFrustumGeo(earthR * 1.00, ec.penEndR, ec.penLen, 36);
      s.lastEarthConeKey = earthConeKey;
    }
    const moonConeKey = `${moonR.toFixed(1)}:${Math.round(mc.umbraLen / 2)}:${moonUmbEndR.toFixed(1)}:${Math.round(mc.penLen / 2)}:${Math.round(mc.penEndR)}`;
    if (moonConeKey !== s.lastMoonConeKey) {
      s.moonUmbMesh.geometry?.dispose?.();
      s.moonUmbMesh.geometry = createOpenFrustumGeo(moonR * 0.98, moonUmbEndR, mc.umbraLen, 32);
      s.moonPenMesh.geometry?.dispose?.();
      s.moonPenMesh.geometry = createOpenFrustumGeo(moonR * 1.00, mc.penEndR, mc.penLen, 32);
      s.lastMoonConeKey = moonConeKey;
    }
    s.moonUmbMesh.position.set(moonPos.x, moonPos.y, moonPos.z);
    s.moonPenMesh.position.set(moonPos.x, moonPos.y, moonPos.z);
    s.earthUmbMesh.material.uniforms.uOpacity.value = params.eclipse?.isLunar ? 0.56 : 0.34;
    s.moonUmbMesh.material.uniforms.uOpacity.value = params.eclipse?.isSolar ? 0.62 : 0.32;
  }

    renderer.render(s.scene, s.camera);
    ctx.drawImage(renderer.domElement, rect.x, rect.y, w, h);

    // Restore clearViewOffset not needed since dedicated camera per scene
    return { rendered: true };
  } finally {
    renderer.toneMapping = prevToneMapping;
  }
}

// =========================================================================
// 4. HIGH-RES LUNAR CLOSE-UP & SOLAR ECLIPSE CORONA (PiP / Expanded 50:50)
// =========================================================================
let cuState = null;

function initCloseUpScene() {
  if (cuState) return cuState;
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1.45, 1.45, 1.45, -1.45, 0.1, 10);
  camera.position.set(0, 0, 5);
  camera.lookAt(0, 0, 0);

  const tex = bakeLunarTextures(256, 128);
  scheduleLunarHiResUpgrade(1024, 512, 10);
  const moonMat = new THREE.ShaderMaterial({
    vertexShader: MOON_VERT,
    fragmentShader: MOON_FRAG,
    uniforms: {
      uAlbedo: { value: tex.albedoTex },
      uNormalMap: { value: tex.normalTex },
      uRealMoonTex: { value: getFallbackMoonPhotoTex() },
      uHasRealMoon: { value: 0.0 },
      uPhotoTexel: { value: 1.0 / 512.0 },
      uSunDir: { value: new THREE.Vector3(1, 0, 0) },
      uNormalScale: { value: 1.25 },
      uEarthshine: { value: 0.75 },
      uLunarEclipseMode: { value: 0.0 },
      uEarthPos: { value: new THREE.Vector3(0, 0, -10) },
      uEarthUmbraR: { value: 1.3 },
      uEarthPenumbraR: { value: 2.1 },
      uShadowOffset: { value: new THREE.Vector2(0, 0) },
      uDiscRadius: { value: 1.0 },
      uEclipseUmbraStrength: { value: 1.0 }
    }
  });
  const moonMesh = new THREE.Mesh(new THREE.SphereGeometry(1.0, 64, 48), moonMat);
  moonMesh.rotation.order = 'ZYX';
  scene.add(moonMesh);

  const solarMat = new THREE.ShaderMaterial({
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: SOLAR_ECLIPSE_FRAG,
    transparent: true,
    depthWrite: false,
    uniforms: {
      uKind: { value: 1.0 },
      uTime: { value: 0.0 },
      uMoonRatio: { value: 1.03 },
      uMoonOffset: { value: new THREE.Vector2(0, 0) }
    }
  });
  const solarQuad = new THREE.Mesh(new THREE.PlaneGeometry(2.9, 2.9), solarMat);
  solarQuad.visible = false;
  scene.add(solarQuad);

  cuState = { scene, camera, moonMesh, moonMat, solarQuad, solarMat };
  return cuState;
}

export function renderLunarCloseUp3D(ctx, cx, cy, radius, elongationDeg, opts = {}) {
  if (isEmbedPrefer2D()) return { rendered: false };
  if (radius < 10) return { rendered: false };
  ensureAstroContextRecovery();
  const renderer = getSharedWebGLRenderer();
  if (!renderer || typeof document === 'undefined') return { rendered: false };
  const s = initCloseUpScene();
  const isSolar = Boolean(opts.eclipse && opts.eclipse.isSolar && opts.eclipse.kind !== 'none');
  const padMult = isSolar ? 1.44 : 1.08;
  const boxSize = Math.max(32, Math.round(radius * 2 * padMult));
  const dpr = Math.max(1, Math.min(1.5, opts.dpr || 1));
  const cur = getSharedRendererSize();
  const canSubRect = cur.w >= boxSize && cur.h >= boxSize && cur.dpr === dpr;
  if (!canSubRect) {
    setSharedRendererSize(boxSize, boxSize, dpr);
  }
  const prevToneMapping = renderer.toneMapping;
  try {
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.setClearColor(0x000000, 0);

  s.camera.left = -padMult; s.camera.right = padMult;
  s.camera.top = padMult; s.camera.bottom = -padMult;
  s.camera.updateProjectionMatrix();

  if (isSolar) {
    s.moonMesh.visible = false;
    s.solarQuad.visible = true;
    s.solarQuad.scale.setScalar(padMult / 1.45);
    const kind = opts.eclipse.kind;
    s.solarMat.uniforms.uKind.value = kind === 'solar-total' ? 1.0 : (kind === 'solar-annular' ? 2.0 : 3.0);
    s.solarMat.uniforms.uTime.value = opts.timeSec || 0;
    const realRatio = Number.isFinite(opts.eclipse.moonAngDeg) && Number.isFinite(opts.eclipse.sunAngDeg) && opts.eclipse.sunAngDeg > 0
      ? opts.eclipse.moonAngDeg / opts.eclipse.sunAngDeg
      : opts.eclipse.angularRatio;
    s.solarMat.uniforms.uMoonRatio.value = Number.isFinite(realRatio)
      ? realRatio
      : (kind === 'solar-total' ? 1.03 : 0.93);
    if (kind === 'solar-partial') {
      const mag = clamp(Number.isFinite(opts.eclipse.umbralMagnitude) ? opts.eclipse.umbralMagnitude : 0.55, 0.1, 0.95);
      const latSign = (opts.eclipse.eclipticLatDeg ?? 0) >= 0 ? 1 : -1;
      const distOff = lerp(0.86, 0.14, mag);
      s.solarMat.uniforms.uMoonOffset.value.set(distOff * 0.52, latSign * distOff * 0.85);
    } else {
      s.solarMat.uniforms.uMoonOffset.value.set(0.0, 0.0);
    }
  } else {
    s.solarQuad.visible = false;
    s.moonMesh.visible = true;
    bindRealMoonPhoto(s.moonMat, opts.moonPhotoImg);
    const psiRad = elongationDeg * DEG2RAD;
    const rotZ = opts.rotationRad || 0;
    // Near-side texture u=0.5 faces +Z camera when rotation.y = -PI/2; +rotZ rotates CCW around +Z (matching brightLimbAngleRad)
    s.moonMesh.rotation.set(0, -Math.PI * 0.5 + (opts.surfaceYawRad || 0), rotZ);
    // Waxing (0..180): lit from RIGHT (+X). Full (180): lit from +Z. Waning (180..360): lit from LEFT (-X).
    // Rotate sun direction by the exact same +rotZ so horizon Zenith-Up view tilts crescent toward Sun!
    const sx0 = Math.sin(psiRad);
    const sy0 = 0.04;
    const sz0 = -Math.cos(psiRad);
    const cosR = Math.cos(rotZ);
    const sinR = Math.sin(rotZ);
    s.moonMat.uniforms.uSunDir.value.set(sx0 * cosR - sy0 * sinR, sx0 * sinR + sy0 * cosR, sz0).normalize();
    s.moonMat.uniforms.uEarthshine.value = (elongationDeg < 72 || elongationDeg > 288) ? 0.95 : 0.55;

    if (opts.eclipse?.isLunar) {
      const kind = opts.eclipse.kind;
      const latSign = (opts.eclipse.eclipticLatDeg ?? 0) >= 0 ? 1 : -1;
      s.moonMat.uniforms.uLunarEclipseMode.value = 2.0;
      s.moonMat.uniforms.uDiscRadius.value = 1.0;
      if (kind === 'lunar-total') {
        const yOff = clamp((opts.eclipse.eclipticLatDeg ?? 0) * 0.25, -0.35, 0.35);
        s.moonMat.uniforms.uShadowOffset.value.set(0.0, yOff);
        s.moonMat.uniforms.uEclipseUmbraStrength.value = 1.0;
      } else if (kind === 'lunar-partial') {
        const uMag = clamp(Number.isFinite(opts.eclipse.umbralMagnitude) ? opts.eclipse.umbralMagnitude : 0.52, 0.1, 0.95);
        const offDist = lerp(1.95, 0.58, uMag);
        s.moonMat.uniforms.uShadowOffset.value.set(-offDist * 0.88, latSign * offDist * 0.35);
        s.moonMat.uniforms.uEclipseUmbraStrength.value = 0.82;
      } else {
        const pMag = clamp(Number.isFinite(opts.eclipse.penumbralMagnitude) ? opts.eclipse.penumbralMagnitude : 0.5, 0.1, 1.0);
        const offDist = lerp(2.05, 1.48, pMag);
        s.moonMat.uniforms.uShadowOffset.value.set(-offDist * 0.92, latSign * offDist * 0.28);
        s.moonMat.uniforms.uEclipseUmbraStrength.value = 0.0;
      }
    } else {
      s.moonMat.uniforms.uLunarEclipseMode.value = 0.0;
    }
  }

    if (canSubRect) {
      renderer.setScissorTest(true);
      renderer.setViewport(0, cur.h - boxSize, boxSize, boxSize);
      renderer.setScissor(0, cur.h - boxSize, boxSize, boxSize);
      renderer.clear(true, true, true);
      renderer.render(s.scene, s.camera);
      const srcPx = Math.round(boxSize * cur.dpr);
      ctx.drawImage(renderer.domElement, 0, 0, srcPx, srcPx, cx - boxSize * 0.5, cy - boxSize * 0.5, boxSize, boxSize);
    } else {
      renderer.render(s.scene, s.camera);
      ctx.drawImage(renderer.domElement, cx - boxSize * 0.5, cy - boxSize * 0.5, boxSize, boxSize);
    }
    return { rendered: true };
  } finally {
    if (canSubRect) {
      renderer.setScissorTest(false);
      renderer.setViewport(0, 0, cur.w, cur.h);
    }
    renderer.toneMapping = prevToneMapping;
  }
}

// =========================================================================
// 5. GLSL STELLAR PHOTOSPHERE, CORONA & 3D CUTAWAY WEDGE ENGINE
// =========================================================================
const STAR_VERT = /* glsl */ `
  varying vec3 vNormalWorld;
  varying vec3 vPosLocal;
  varying vec3 vPosWorld;
  void main() {
    vPosLocal = position;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vPosWorld = wp.xyz;
    vNormalWorld = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const STAR_SURF_FRAG = /* glsl */ `
  uniform vec3 uBaseColor;
  uniform float uTime;
  uniform float uTempK;
  uniform float uGranScale;
  uniform float uSpotAmt;
  uniform float uNightVision;
  varying vec3 vNormalWorld;
  varying vec3 vPosLocal;
  varying vec3 vPosWorld;

  ${GLSL_NOISE_3D}

  void main() {
    vec3 N = normalize(vNormalWorld);
    vec3 V = normalize(cameraPosition - vPosWorld);
    float mu = max(dot(N, V), 0.0);

    vec3 p = normalize(vPosLocal);
    float g1 = snoise3D(p * uGranScale + vec3(uTime * 0.08, -uTime * 0.05, uTime * 0.04));
    float g2 = snoise3D(p * uGranScale * 2.4 + vec3(-uTime * 0.12, uTime * 0.09, 0.0));
    float superGran = fbm3D(p * (uGranScale * 0.42) + vec3(0.0, uTime * 0.03, 0.0));
    float cells = 0.5 + 0.30 * g1 + 0.16 * g2 + 0.14 * superGran;

    // Temperature-dependent Eddington quadratic limb darkening
    float u1 = mix(0.66, 0.28, clamp((uTempK - 3000.0) / 28000.0, 0.0, 1.0));
    float u2 = 0.22;
    float ld = 1.0 - u1 * (1.0 - mu) - u2 * (1.0 - mu) * (1.0 - mu);

    // Optional cool starspots on M/K stars or sunspot belt
    float spotNoise = snoise3D(p * 3.8 + vec3(1.2, 0.4, 2.3));
    float spotMask = smoothstep(0.68 - uSpotAmt * 0.32, 0.80 - uSpotAmt * 0.22, spotNoise) * uSpotAmt;

    vec3 hotCore = mix(uBaseColor, vec3(1.0, 0.99, 0.96), 0.48);
    vec3 coolEdge = uBaseColor * vec3(0.76, 0.54, 0.38);
    vec3 surf = mix(coolEdge, hotCore, clamp(cells * 1.15 - 0.10, 0.0, 1.0));
    surf *= (1.0 - spotMask * 0.62);
    surf *= (0.36 + 0.86 * ld);

    // Subtle chromospheric limb emission
    float limbGlow = pow(1.0 - mu, 3.2) * 0.45;
    surf += mix(uBaseColor, vec3(1.0, 0.88, 0.72), 0.35) * limbGlow;

    if (uNightVision > 0.5) {
      float lum = dot(surf, vec3(0.30, 0.59, 0.11));
      surf = vec3(lum * 1.15, lum * 0.12, lum * 0.08);
    }
    gl_FragColor = vec4(surf, 1.0);
  }
`;

const STAR_CUT_FRAG = /* glsl */ `
  uniform float uStructType; // 0=solar, 1=fully-conv, 2=massive-ms, 3=giant, 4=white-dwarf, 5=blue-supergiant
  uniform vec3 uBaseColor;
  uniform float uTime;
  uniform float uNightVision;
  varying vec3 vPosLocal;

  ${GLSL_NOISE_3D}

  void main() {
    float r = clamp(length(vPosLocal), 0.0, 1.0);
    float n = snoise3D(vPosLocal * 7.5 + vec3(uTime * 0.12, -uTime * 0.08, 0.0));
    vec3 col = uBaseColor;
    float b1 = 0.0;
    float b2 = 0.0;

    if (uStructType < 0.5) {
      // Solar-type: fusion core (0..0.28), radiative zone (0.28..0.72), convective envelope (0.72..1.0)
      if (r < 0.28) col = mix(vec3(1.0, 1.0, 0.96), vec3(1.0, 0.92, 0.48), smoothstep(0.0, 0.28, r));
      else if (r < 0.72) col = mix(vec3(1.0, 0.74, 0.18), vec3(0.95, 0.46, 0.08), (r - 0.28) / 0.44 + 0.05 * sin(r * 65.0 - uTime * 2.0));
      else col = mix(vec3(0.92, 0.34, 0.06), vec3(0.98, 0.62, 0.20), 0.45 + 0.42 * n);
      b1 = smoothstep(0.008, 0.0, abs(r - 0.28));
      b2 = smoothstep(0.008, 0.0, abs(r - 0.72));
    } else if (uStructType < 1.5) {
      // Fully convective M dwarf: core (0..0.24), convective throughout (0.24..1.0)
      if (r < 0.24) col = mix(vec3(1.0, 0.95, 0.62), vec3(0.98, 0.56, 0.14), r / 0.24);
      else col = mix(vec3(0.72, 0.18, 0.04), vec3(0.96, 0.36, 0.08), 0.45 + 0.45 * n);
      b1 = smoothstep(0.008, 0.0, abs(r - 0.24));
    } else if (uStructType < 2.5) {
      // Massive MS: convective CNO core (0..0.42), radiative envelope (0.42..1.0)
      if (r < 0.42) col = mix(vec3(0.95, 0.98, 1.0), vec3(0.56, 0.84, 1.0), 0.4 + 0.35 * n);
      else col = mix(vec3(0.08, 0.48, 0.88), vec3(0.32, 0.72, 0.98), (r - 0.42) / 0.58 + 0.04 * sin(r * 58.0));
      b1 = smoothstep(0.008, 0.0, abs(r - 0.42));
    } else if (uStructType < 3.5) {
      // Red/Yellow Giant or Red Supergiant: compact He/heavy core, thin H-burning shell, deep convective envelope
      if (r < 0.14) col = vec3(1.0, 0.98, 0.68);
      else if (r < 0.28) col = mix(vec3(1.0, 0.68, 0.18), vec3(0.95, 0.38, 0.08), (r - 0.14) / 0.14);
      else col = mix(vec3(0.58, 0.16, 0.04), vec3(0.88, 0.32, 0.08), 0.42 + 0.45 * n);
      b1 = smoothstep(0.008, 0.0, abs(r - 0.14));
      b2 = smoothstep(0.008, 0.0, abs(r - 0.28));
    } else if (uStructType < 4.5) {
      // White Dwarf: isothermal degenerate C-O core (0..0.90) + thin H/He atmosphere (0.90..1.0)
      if (r < 0.90) col = mix(vec3(0.98, 0.99, 1.0), vec3(0.68, 0.86, 1.0), pow(r / 0.90, 1.35));
      else col = mix(vec3(0.58, 0.82, 0.98), vec3(0.84, 0.94, 1.0), (r - 0.90) / 0.10);
      b1 = smoothstep(0.008, 0.0, abs(r - 0.90));
    } else {
      // Blue/Hot Supergiant: compact convective He/heavy core (0..0.22) + deep blue radiative envelope (0.22..1.0)
      if (r < 0.22) col = mix(vec3(1.0, 1.0, 0.98), vec3(0.76, 0.92, 1.0), 0.45 + 0.3 * n);
      else col = mix(vec3(0.10, 0.46, 0.90), vec3(0.42, 0.78, 1.0), (r - 0.22) / 0.78 + 0.04 * sin(r * 62.0));
      b1 = smoothstep(0.008, 0.0, abs(r - 0.22));
    }

    // Crisp faint boundary rings for readability
    col = mix(col, vec3(1.0), clamp((b1 + b2) * 0.42, 0.0, 0.5));

    if (uNightVision > 0.5) {
      float lum = dot(col, vec3(0.30, 0.59, 0.11));
      col = vec3(lum * 1.15, lum * 0.12, lum * 0.08);
    }
    gl_FragColor = vec4(col, 1.0);
  }
`;

const STAR_CORONA_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uIntensity;
  uniform float uTime;
  varying vec2 vUv;
  void main() {
    vec2 p = (vUv - 0.5) * 2.0;
    float r = length(p);
    float ang = atan(p.y, p.x);
    float glow = exp(-max(0.0, r - 0.46) * 3.8) * (1.0 - smoothstep(0.72, 1.0, r));
    float rays = 0.82 + 0.18 * sin(ang * 8.0 + uTime * 0.3);
    float alpha = clamp(glow * rays * uIntensity, 0.0, 1.0);
    gl_FragColor = vec4(uColor * alpha, alpha);
  }
`;

function hexToThreeRgb(tempK) {
  // Simple physically-grounded blackbody sRGB approximation
  const t = clamp(tempK, 1500, 42000) / 100;
  let r; let g; let b;
  if (t <= 66) {
    r = 255;
    g = clamp(99.4708025861 * Math.log(t) - 161.1195681661, 0, 255);
    b = t <= 19 ? 0 : clamp(138.5177312231 * Math.log(t - 10) - 305.0447927307, 0, 255);
  } else {
    r = clamp(329.698727446 * Math.pow(t - 60, -0.1332047592), 0, 255);
    g = clamp(288.1221695283 * Math.pow(t - 60, -0.0755148492), 0, 255);
    b = 255;
  }
  return new THREE.Color(r / 255, g / 255, b / 255);
}

let starState3D = null;

function createStarCutawayMesh(surfMat, cutMat) {
  const group = new THREE.Group();
  // Remove front-right-upper octant (phi from 0 to PI/2, theta from 0 to PI/2) by building 2 complementary meshes
  const bodyBot = new THREE.Mesh(new THREE.SphereGeometry(1.0, 56, 24, 0, Math.PI * 2, Math.PI * 0.5, Math.PI * 0.5), surfMat);
  const bodyTop = new THREE.Mesh(new THREE.SphereGeometry(1.0, 48, 24, Math.PI, Math.PI * 1.5, 0, Math.PI * 0.5), surfMat);

  // Quarter-circle cross-section cap faces sealing the removed octant
  const capA = new THREE.Mesh(new THREE.CircleGeometry(1.0, 32, 0, Math.PI * 0.5), cutMat); // z = 0 (+X,+Y)
  const capB = new THREE.Mesh(new THREE.CircleGeometry(1.0, 32, 0, Math.PI * 0.5), cutMat); // x = 0 (+Y,+Z)
  capB.rotation.y = -Math.PI * 0.5;
  const capC = new THREE.Mesh(new THREE.CircleGeometry(1.0, 32, -Math.PI * 0.5, Math.PI * 0.5), cutMat); // y = 0 (+X,+Z)
  capC.rotation.x = -Math.PI * 0.5;

  // Crisp glowing hairline outline along cut edges
  const edgePts = [
    new THREE.Vector3(0, 1.005, 0), new THREE.Vector3(0, 0, 0), new THREE.Vector3(1.005, 0, 0),
    new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, 1.005)
  ];
  const edgeLine = new THREE.LineSegments(
    new THREE.BufferGeometry().setFromPoints(edgePts),
    new THREE.LineBasicMaterial({ color: 0xf8fafc, transparent: true, opacity: 0.72 })
  );

  group.add(bodyBot, bodyTop, capA, capB, capC, edgeLine);
  return group;
}

function initStar3DScene() {
  if (starState3D) return starState3D;
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-2.0, 2.0, 1.0, -1.0, 0.1, 20);
  camera.position.set(0, 0, 6);
  camera.lookAt(0, 0, 0);

  const surfMat = new THREE.ShaderMaterial({
    vertexShader: STAR_VERT,
    fragmentShader: STAR_SURF_FRAG,
    side: THREE.DoubleSide,
    uniforms: {
      uBaseColor: { value: new THREE.Color(1, 0.9, 0.6) },
      uTime: { value: 0 },
      uTempK: { value: 5772 },
      uGranScale: { value: 6.5 },
      uSpotAmt: { value: 0.15 },
      uNightVision: { value: 0 }
    }
  });
  const cutMat = new THREE.ShaderMaterial({
    vertexShader: STAR_VERT,
    fragmentShader: STAR_CUT_FRAG,
    side: THREE.DoubleSide,
    uniforms: {
      uStructType: { value: 0 },
      uBaseColor: { value: new THREE.Color(1, 0.9, 0.6) },
      uTime: { value: 0 },
      uNightVision: { value: 0 }
    }
  });
  const coronaMat = new THREE.ShaderMaterial({
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: STAR_CORONA_FRAG,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uColor: { value: new THREE.Color(1, 0.85, 0.5) }, uIntensity: { value: 0.65 }, uTime: { value: 0 } }
  });

  const mainStar = new THREE.Mesh(new THREE.SphereGeometry(1.0, 56, 40), surfMat);
  const coronaQuad = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 3.2), coronaMat);
  coronaQuad.position.z = -1.2;
  const cutawayGroup = createStarCutawayMesh(surfMat, cutMat);

  const ambientLight = new THREE.AmbientLight(0xffffff, 0.48);
  const hemiLight = new THREE.HemisphereLight(0xe0f2fe, 0x0f172a, 0.42);
  const keyLight = new THREE.DirectionalLight(0xffffff, 2.1);
  keyLight.position.set(3.2, 2.4, 4.5);
  scene.add(ambientLight, hemiLight, keyLight);

  const refMat = new THREE.MeshStandardMaterial({
    color: 0xfde047,
    roughness: 0.46,
    metalness: 0.06,
    emissive: new THREE.Color(0xf59e0b),
    emissiveIntensity: 0.35
  });
  const refSphere = new THREE.Mesh(new THREE.SphereGeometry(1.0, 32, 24), refMat);
  const orbitRingGroup = new THREE.Group();
  for (const au of [0.39, 1.0, 1.52]) {
    const pts = [];
    for (let i = 0; i <= 64; i += 1) {
      const a = (i / 64) * Math.PI * 2;
      pts.push(new THREE.Vector3(Math.cos(a) * au, Math.sin(a) * au, 0));
    }
    orbitRingGroup.add(new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints(pts),
      new THREE.LineBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.55 })
    ));
  }

  scene.add(coronaQuad, mainStar, cutawayGroup, refSphere, orbitRingGroup);
  starState3D = { scene, camera, surfMat, cutMat, coronaMat, mainStar, coronaQuad, cutawayGroup, refSphere, refMat, orbitRingGroup };
  return starState3D;
}

function isEmbedPrefer2D() {
  if (typeof document === 'undefined' || typeof window === 'undefined') return false;
  if (!document.documentElement.classList.contains('gg-embed-mode')) return false;
  try {
    return new URLSearchParams(window.location.search || '').get('view') !== '3d';
  } catch {
    return true;
  }
}

export function renderStar3D(ctx, rect, params = {}) {
  if (isEmbedPrefer2D()) return { rendered: false };
  ensureAstroContextRecovery();
  const renderer = getSharedWebGLRenderer();
  if (!renderer || typeof document === 'undefined') return { rendered: false };
  const s = initStar3DScene();
  const w = Math.max(80, Math.round(rect.w));
  const h = Math.max(60, Math.round(rect.h));
  const dpr = Math.max(1, Math.min(2, params.dpr || 1));

  setSharedRendererSize(w, h, dpr);
  const prevToneMapping = renderer.toneMapping;
  try {
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.setClearColor(0x000000, 0);

  const aspect = w / h;
  const halfH = 1.0;
  const halfW = halfH * aspect;
  s.camera.left = -halfW; s.camera.right = halfW;
  s.camera.top = halfH; s.camera.bottom = -halfH;
  s.camera.updateProjectionMatrix();

  const tempK = params.tempK ?? 5772;
  const rSun = params.radiusSolar ?? 1.0;
  const style = params.structure?.cls?.surfaceStyle || 'smooth-glow';
  const stType = params.structure?.structureType || 'solar-type';
  const isNight = params.visualMode === 'night-vision';
  const compact = Boolean(params.compact);
  const mode = params.mode || 'surface';
  const timeSec = params.timeSec || 0;

  const baseCol = hexToThreeRgb(tempK);
  s.surfMat.uniforms.uBaseColor.value.copy(baseCol);
  s.surfMat.uniforms.uTime.value = timeSec;
  s.surfMat.uniforms.uTempK.value = tempK;
  s.surfMat.uniforms.uGranScale.value = style === 'convective-cells' ? 3.2 : (style === 'compact-intense' ? 9.0 : 6.8);
  s.surfMat.uniforms.uSpotAmt.value = style === 'dim-red' ? 0.65 : (style === 'smooth-glow' ? 0.16 : 0.08);
  s.surfMat.uniforms.uNightVision.value = isNight ? 1.0 : 0.0;

  const stMap = { 'solar-type': 0, 'fully-convective': 1, 'massive-ms': 2, 'giant-supergiant': 3, 'white-dwarf': 4, 'blue-supergiant': 5 };
  s.cutMat.uniforms.uStructType.value = stMap[stType] ?? 0;
  s.cutMat.uniforms.uBaseColor.value.copy(baseCol);
  s.cutMat.uniforms.uTime.value = timeSec;
  s.cutMat.uniforms.uNightVision.value = isNight ? 1.0 : 0.0;

  s.coronaMat.uniforms.uColor.value.copy(isNight ? new THREE.Color(1, 0.25, 0.25) : baseCol);
  s.coronaMat.uniforms.uIntensity.value = style === 'uv-halo' ? 0.72 : (style === 'convective-cells' ? 0.64 : 0.50);
  s.coronaMat.uniforms.uTime.value = timeSec;

  const yawRad = (params.yawDeg ?? 24) * DEG2RAD;
  const pitchRad = clamp(params.pitchDeg ?? 16, -65, 65) * DEG2RAD;

  if (mode === 'cutaway') {
    s.mainStar.visible = false;
    s.refSphere.visible = false;
    s.orbitRingGroup.visible = false;
    s.cutawayGroup.visible = true;
    const starX = -halfW * (compact ? 0.28 : 0.42);
    const starR = Math.min(halfH * 0.74, halfW * (compact ? 0.44 : 0.36));
    s.cutawayGroup.position.set(starX, -0.04, 0);
    s.cutawayGroup.scale.setScalar(starR);
    s.cutawayGroup.rotation.set(pitchRad * 0.85, -yawRad * 0.85, 0);
    s.coronaQuad.position.set(starX, -0.04, -1.2);
    s.coronaQuad.scale.setScalar(starR * 0.90);
    s.coronaMat.uniforms.uIntensity.value = 0.34;
  } else {
    s.cutawayGroup.visible = false;
    s.mainStar.visible = true;
    const starX = -halfW * 0.44;
    const maxR = Math.min(halfH * 0.62, halfW * (compact ? 0.36 : 0.32));
    s.mainStar.rotation.set(pitchRad, yawRad, 0);

    if (rSun > 15) {
      // Giant / Supergiant vs planetary orbits (Mercury 0.39, Earth 1.0, Mars 1.52 AU)
      const rAU = rSun / 215.032;
      const maxAU = Math.max(1.7, rAU * 1.18);
      const uPerAU = (Math.min(halfH * 0.78, halfW * 0.48)) / maxAU;
      const starR = Math.max(0.04, rAU * uPerAU);
      s.mainStar.position.set(starX, 0.04, 0);
      s.mainStar.scale.setScalar(starR);
      s.coronaQuad.position.set(starX, 0.04, -1.2);
      s.coronaQuad.scale.setScalar(starR * 1.05);
      s.refSphere.visible = false;
      s.orbitRingGroup.visible = true;
      s.orbitRingGroup.position.set(starX, 0.04, 0.8);
      s.orbitRingGroup.scale.setScalar(uPerAU);
    } else {
      s.orbitRingGroup.visible = false;
      s.refSphere.visible = true;
      let starR; let refR;
      if (rSun < 0.05) {
        const ratio = rSun / 0.00916;
        const norm = Math.max(1, ratio);
        starR = Math.max(0.08, (ratio / norm) * maxR * 0.92);
        refR = Math.max(0.08, (1 / norm) * maxR * 0.92);
        if (isNight) {
          s.refMat.color.setHex(0xdc2626);
          s.refMat.emissive.setHex(0x7f1d1d);
          s.refMat.emissiveIntensity = 0.24;
          s.refMat.roughness = 0.58;
        } else {
          s.refMat.color.setHex(0x38bdf8);
          s.refMat.emissive.setHex(0x075985);
          s.refMat.emissiveIntensity = 0.16;
          s.refMat.roughness = 0.54;
        }
      } else {
        const norm = Math.max(1, rSun);
        starR = Math.max(0.09, Math.pow(rSun / norm, 0.45) * maxR * 0.92);
        refR = Math.max(0.09, Math.pow(1 / norm, 0.45) * maxR * 0.92);
        if (isNight) {
          s.refMat.color.setHex(0xdc2626);
          s.refMat.emissive.setHex(0x991b1b);
          s.refMat.emissiveIntensity = 0.32;
          s.refMat.roughness = 0.45;
        } else {
          s.refMat.color.setHex(0xfde047);
          s.refMat.emissive.setHex(0xf59e0b);
          s.refMat.emissiveIntensity = 0.40;
          s.refMat.roughness = 0.44;
        }
      }
      s.mainStar.position.set(starX, 0.08, 0);
      s.mainStar.scale.setScalar(starR);
      s.coronaQuad.position.set(starX, 0.08, -1.2);
      s.coronaQuad.scale.setScalar(starR * 1.02);
      s.refSphere.position.set(halfW * 0.44, 0.08, 0);
      s.refSphere.scale.setScalar(refR);
    }
  }

    renderer.render(s.scene, s.camera);
    ctx.drawImage(renderer.domElement, rect.x, rect.y, w, h);
    return { rendered: true };
  } finally {
    renderer.toneMapping = prevToneMapping;
  }
}

// =========================================================================
// 6. 3D ROCHE-LOBE BINARY, DIFFERENTIAL ACCRETION DISK & TYPE Ia SUPERNOVA
// =========================================================================
function rocheOmega3D(x, y, z, q) {
  const r1 = Math.max(1e-5, Math.hypot(x, y, z));
  const r2 = Math.max(1e-5, Math.hypot(x - 1, y, z));
  const xCm = q / (1 + q);
  const dxCm = x - xCm;
  return 1 / r1 + q / r2 + 0.5 * (1 + q) * (dxCm * dxCm + y * y);
}

function solveL1(q) {
  let lo = 1e-5; let hi = 1 - 1e-5;
  for (let i = 0; i < 48; i += 1) {
    const m = 0.5 * (lo + hi);
    const f = -1 / (m * m) + q / ((1 - m) * (1 - m)) + (1 + q) * m - q;
    if (f < 0) lo = m; else hi = m;
  }
  return 0.5 * (lo + hi);
}

function buildRocheLobeMeshGeo(q, fill, isStar1, rSphereFrac, segU = 36, segV = 24) {
  const xL1 = solveL1(q);
  const omegaL1 = rocheOmega3D(xL1, 0, 0, q);
  const xCm = q / (1 + q);
  const cx = isStar1 ? 0 : 1;
  const rMaxLobe = isStar1 ? xL1 : (1 - xL1);
  const effFill = clamp(fill, 0.10, 1.02);

  // Evaluate exact Roche potential at the star's polar radius so detached radii match 1:1 (includes both masses + centrifugal term)
  const polarR = Math.max(0.02, Math.min(rMaxLobe * 0.98, rSphereFrac));
  const polarOmega = rocheOmega3D(cx, 0, polarR, q);
  const targetOmega = effFill > 0.99
    ? omegaL1 * 0.975
    : (effFill >= 0.96 ? omegaL1 : Math.max(omegaL1 + 0.01, polarOmega));

  const geo = new THREE.SphereGeometry(1, segU, segV);
  const pos = geo.attributes.position;
  const gravAttr = new Float32Array(pos.count);
  const gradMag = new Float32Array(pos.count);
  let gMin = Infinity; let gMax = 0;

  for (let i = 0; i < pos.count; i += 1) {
    const dx = pos.getX(i);
    const dy = pos.getY(i);
    const dz = pos.getZ(i);
    let lo = 0.008;
    const towardL1 = isStar1 ? dx > 0.25 : dx < -0.25;
    let hi = (effFill > 0.99 && towardL1)
      ? Math.max(rMaxLobe, Math.abs(xL1 - cx) * 1.04)
      : rMaxLobe * (effFill > 0.99 ? 1.12 : 0.995);
    const isoTarget = targetOmega;
    for (let it = 0; it < 22; it += 1) {
      const m = 0.5 * (lo + hi);
      if (rocheOmega3D(cx + m * dx, m * dy, m * dz, q) > isoTarget) lo = m; else hi = m;
    }
    let r = 0.5 * (lo + hi);
    if (effFill > 0.99 && towardL1) {
      const maxToL1 = Math.abs(xL1 - cx) / Math.max(0.25, Math.abs(dx));
      r = Math.min(r, maxToL1 * 1.02);
    }
    const px = cx + r * dx;
    const py = r * dy;
    const pz = r * dz;
    pos.setXYZ(i, px - xCm, py, pz);

    // Numerical gradient magnitude |grad Omega| for von Zeipel Gravity Darkening
    const eps = 0.004;
    const gx = (rocheOmega3D(px + eps, py, pz, q) - rocheOmega3D(px - eps, py, pz, q)) / (2 * eps);
    const gy = (rocheOmega3D(px, py + eps, pz, q) - rocheOmega3D(px, py - eps, pz, q)) / (2 * eps);
    const gz = (rocheOmega3D(px, py, pz + eps, q) - rocheOmega3D(px, py, pz - eps, q)) / (2 * eps);
    const gm = Math.hypot(gx, gy, gz);
    gradMag[i] = gm;
    if (gm < gMin) gMin = gm;
    if (gm > gMax) gMax = gm;
  }

  const span = Math.max(1e-4, gMax - gMin);
  for (let i = 0; i < pos.count; i += 1) {
    gravAttr[i] = clamp((gradMag[i] - gMin) / span, 0, 1);
  }
  geo.setAttribute('aGravNorm', new THREE.BufferAttribute(gravAttr, 1));
  geo.computeVertexNormals();
  return geo;
}

const BINARY_STAR_VERT = /* glsl */ `
  attribute float aGravNorm;
  varying float vGrav;
  varying vec3 vNormalWorld;
  varying vec3 vPosLocal;
  varying vec3 vPosWorld;
  void main() {
    vGrav = aGravNorm;
    vPosLocal = position;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vPosWorld = wp.xyz;
    vNormalWorld = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const BINARY_STAR_FRAG = /* glsl */ `
  uniform vec3 uBaseColor;
  uniform vec3 uOtherPosWorld;
  uniform float uOtherTempRatio; // otherT / myT
  uniform float uUseLimbDark;
  uniform float uUseGravDark;
  uniform float uUseReflection;
  uniform float uTime;
  varying float vGrav;
  varying vec3 vNormalWorld;
  varying vec3 vPosLocal;
  varying vec3 vPosWorld;

  ${GLSL_NOISE_3D}

  void main() {
    vec3 N = normalize(vNormalWorld);
    vec3 V = normalize(cameraPosition - vPosWorld);
    float mu = max(dot(N, V), 0.0);

    float gran = 0.5 + 0.28 * snoise3D(vPosLocal * 14.0 + vec3(uTime * 0.25, -uTime * 0.18, 0.0));
    vec3 col = mix(uBaseColor * 0.82, mix(uBaseColor, vec3(1.0), 0.42), gran);

    if (uUseGravDark > 0.5) {
      float gd = mix(0.46, 1.06, pow(clamp(vGrav, 0.0, 1.0), 0.65));
      col *= gd;
    }
    if (uUseReflection > 0.5 && uOtherTempRatio > 1.15) {
      vec3 toOther = normalize(uOtherPosWorld - vPosWorld);
      float irrad = max(dot(N, toOther), 0.0);
      float boost = clamp((uOtherTempRatio - 1.1) * 0.35, 0.0, 0.68);
      col = mix(col, mix(vec3(0.84, 0.94, 1.0), vec3(1.0), 0.3), irrad * boost);
    }
    if (uUseLimbDark > 0.5) {
      float ld = 1.0 - 0.52 * (1.0 - mu);
      col *= (0.42 + 0.72 * ld);
    }
    gl_FragColor = vec4(col, 1.0);
  }
`;

const ACCRETION_DISK_FRAG = /* glsl */ `
  uniform float uTime;
  varying vec2 vUv;
  ${GLSL_NOISE_3D}
  void main() {
    vec2 p = (vUv - 0.5) * 2.0;
    float r = length(p);
    if (r < 0.12 || r > 1.0) discard;
    float ang = atan(p.y, p.x);
    // Differential Keplerian shear spiral (inner rings spin much faster!)
    float omega = 1.0 / max(0.22, pow(r, 1.5));
    float spiral = sin(ang * 4.0 + r * 14.0 - uTime * 2.2 * clamp(omega, 0.6, 3.2)) * 0.5 + 0.5;
    float n = fbm3D(vec3(cos(ang + r * 4.0) * 3.0, sin(ang + r * 4.0) * 3.0, uTime * 0.45)) * 0.5 + 0.5;
    float temp = clamp(1.0 - (r - 0.12) / 0.88, 0.0, 1.0);
    vec3 col = mix(vec3(0.88, 0.18, 0.06), vec3(0.99, 0.72, 0.22), smoothstep(0.0, 0.58, temp));
    col = mix(col, vec3(0.76, 0.92, 1.0), smoothstep(0.58, 1.0, temp));
    // Hot spot where ballistic plasma stream strikes outer rim
    float hotSpot = exp(-pow(r - 0.78, 2.0) * 45.0) * exp(-pow(sin((ang - 0.8) * 0.5), 2.0) * 18.0);
    col += vec3(1.0, 0.96, 0.86) * hotSpot * 1.4;
    float alpha = smoothstep(0.12, 0.22, r) * (1.0 - smoothstep(0.72, 1.0, r)) * (0.48 + 0.42 * (spiral * 0.6 + n * 0.4));
    gl_FragColor = vec4(col * 1.15, clamp(alpha + hotSpot * 0.65, 0.0, 0.95));
  }
`;

const SN1A_SHELL_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uDayNorm;
  varying vec3 vNormalWorld;
  varying vec3 vPosLocal;
  varying vec3 vPosWorld;
  ${GLSL_NOISE_3D}
  void main() {
    vec3 N = normalize(vNormalWorld);
    vec3 V = normalize(cameraPosition - vPosWorld);
    float fres = pow(1.0 - abs(dot(N, V)), 1.45);
    float fil = fbm3D(normalize(vPosLocal) * 4.8 + vec3(uTime * 0.22, -uTime * 0.16, 0.0));
    float fade = mix(1.0, 0.42, clamp(uDayNorm, 0.0, 1.0));
    vec3 inner = mix(vec3(0.96, 0.36, 0.08), vec3(1.0, 0.90, 0.52), smoothstep(-0.2, 0.5, fil));
    vec3 rim = vec3(0.42, 0.82, 1.0);
    vec3 col = mix(inner, rim, fres * 0.72);
    float alpha = clamp((0.28 + fres * 0.65) * (0.55 + 0.65 * abs(fil)) * fade, 0.0, 0.92);
    gl_FragColor = vec4(col * 1.25, alpha);
  }
`;

let binState3D = null;

function initBinary3DScene() {
  if (binState3D) return binState3D;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 1.35, 0.05, 30);

  const orbitPlane = new THREE.Group();
  scene.add(orbitPlane);

  const makeStarMat = () => new THREE.ShaderMaterial({
    vertexShader: BINARY_STAR_VERT,
    fragmentShader: BINARY_STAR_FRAG,
    uniforms: {
      uBaseColor: { value: new THREE.Color(1, 1, 1) },
      uOtherPosWorld: { value: new THREE.Vector3(1, 0, 0) },
      uOtherTempRatio: { value: 1.0 },
      uUseLimbDark: { value: 1.0 },
      uUseGravDark: { value: 1.0 },
      uUseReflection: { value: 1.0 },
      uTime: { value: 0 }
    }
  });
  const star1Mat = makeStarMat();
  const star2Mat = makeStarMat();
  const star1Mesh = new THREE.Mesh(new THREE.BufferGeometry(), star1Mat);
  const star2Mesh = new THREE.Mesh(new THREE.BufferGeometry(), star2Mat);
  orbitPlane.add(star1Mesh, star2Mesh);

  // Orbit rings & Roche equipotential figure-8 lines
  const orb1Line = new THREE.LineLoop(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.34 }));
  const orb2Line = new THREE.LineLoop(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.34 }));
  const roche1Line = new THREE.LineLoop(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.45 }));
  const roche2Line = new THREE.LineLoop(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.45 }));
  orbitPlane.add(orb1Line, orb2Line, roche1Line, roche2Line);

  // Differential Keplerian Accretion Disk (for WD / compact accretor)
  const diskMat = new THREE.ShaderMaterial({
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: ACCRETION_DISK_FRAG,
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 } }
  });
  const diskMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.68, 0.68), diskMat);
  orbitPlane.add(diskMesh);

  // Ballistic plasma stream ribbon + animated glowing packets
  const streamMat = new THREE.MeshBasicMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.72, blending: THREE.AdditiveBlending, depthWrite: false });
  const streamMesh = new THREE.Mesh(new THREE.BufferGeometry(), streamMat);
  const pktN = 24;
  const pktGeo = new THREE.BufferGeometry();
  pktGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pktN * 3), 3));
  const pktPts = new THREE.Points(pktGeo, new THREE.PointsMaterial({
    map: getGlowDotTexture(), color: 0xe0f2fe, size: 0.085, transparent: true, opacity: 0.95, depthWrite: false, blending: THREE.AdditiveBlending
  }));
  orbitPlane.add(streamMesh, pktPts);

  // Center of Mass crosshair & L1 point dot
  const comLine = new THREE.LineSegments(
    new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-0.04, 0, 0), new THREE.Vector3(0.04, 0, 0),
      new THREE.Vector3(0, -0.04, 0), new THREE.Vector3(0, 0.04, 0)
    ]),
    new THREE.LineBasicMaterial({ color: 0xfbbf24 })
  );
  const l1Dot = new THREE.Mesh(new THREE.OctahedronGeometry(0.022, 0), new THREE.MeshBasicMaterial({ color: 0xfbbf24 }));
  orbitPlane.add(comLine, l1Dot);

  // Type Ia Supernova 3D Shockwave Shell + Surviving Donor Star
  const snMat = new THREE.ShaderMaterial({
    vertexShader: STAR_VERT,
    fragmentShader: SN1A_SHELL_FRAG,
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uDayNorm: { value: 0 } }
  });
  const snShell = new THREE.Mesh(new THREE.SphereGeometry(1.0, 48, 36), snMat);
  const snRim = new THREE.Mesh(
    new THREE.SphereGeometry(1.12, 48, 36),
    new THREE.ShaderMaterial({
      vertexShader: STAR_VERT,
      fragmentShader: `
        varying vec3 vNormalWorld;
        varying vec3 vPosWorld;
        void main() {
          float fres = pow(1.0 - abs(dot(normalize(vNormalWorld), normalize(cameraPosition - vPosWorld))), 2.6);
          gl_FragColor = vec4(mix(vec3(0.22, 0.74, 0.98), vec3(0.88, 0.96, 1.0), fres), fres * 0.52);
        }
      `,
      transparent: true,
      depthWrite: false,
      side: THREE.FrontSide,
      blending: THREE.AdditiveBlending
    })
  );
  const snSurvMat = makeStarMat();
  const snSurvMesh = new THREE.Mesh(new THREE.SphereGeometry(0.11, 24, 18), snSurvMat);
  scene.add(snShell, snRim, snSurvMesh);

  binState3D = {
    scene, camera, orbitPlane, star1Mesh, star2Mesh, star1Mat, star2Mat,
    orb1Line, orb2Line, roche1Line, roche2Line, diskMesh, diskMat,
    streamMesh, pktPts, pktGeo, pktN, comLine, l1Dot,
    snShell, snMat, snRim, snSurvMesh, snSurvMat,
    lastGeoKey: '', lastStreamKey: '', streamCurve: null
  };
  return binState3D;
}

export function renderBinaryOrbit3D(ctx, rect, params = {}) {
  if (isEmbedPrefer2D()) return { rendered: false };
  ensureAstroContextRecovery();
  const renderer = getSharedWebGLRenderer();
  if (!renderer || typeof document === 'undefined') return { rendered: false };
  const s = initBinary3DScene();
  const w = Math.max(80, Math.round(rect.w));
  const h = Math.max(80, Math.round(rect.h));
  const dpr = Math.max(1, Math.min(2, params.dpr || 1));

  setSharedRendererSize(w, h, dpr);
  const prevToneMapping = renderer.toneMapping;
  try {
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.setClearColor(0x000000, 0);

  const aspect = w / h;
  s.camera.aspect = aspect;
  const dist = (aspect < 1.2 ? 2.85 / Math.max(0.75, aspect) : 2.38);
  s.camera.position.set(0, 0, dist);
  s.camera.lookAt(0, 0, 0);
  s.camera.updateProjectionMatrix();
  s.camera.updateMatrixWorld(true);

  const tmp = new THREE.Vector3();
  const proj = (vec) => projectWorldPt(vec.x, vec.y, vec.z, s.camera, rect, tmp);

  // Type Ia Supernova Mode (ZERO central remnant!)
  if (params.sn1aExploded && params.snState) {
    s.orbitPlane.visible = false;
    s.snShell.visible = true;
    s.snRim.visible = true;
    s.snSurvMesh.visible = true;
    const day = params.snState.day ?? 1;
    const frac = clamp(Math.pow(day / 65, 0.72), 0.10, 0.92);
    s.snShell.scale.setScalar(frac * 0.85);
    s.snShell.rotation.y = (params.timeSec || 0) * 0.22;
    s.snRim.scale.setScalar(frac * 0.88);
    s.snRim.rotation.x = (params.timeSec || 0) * 0.14;
    s.snMat.uniforms.uTime.value = params.timeSec || 0;
    s.snMat.uniforms.uDayNorm.value = clamp(day / 110, 0, 1);

    s.snSurvMesh.position.set(0.82, 0.22, 0.12);
    s.snSurvMat.uniforms.uBaseColor.value.copy(hexToThreeRgb(params.t2K ?? 3800));
    s.snSurvMat.uniforms.uOtherPosWorld.value.set(0, 0, 0);
    s.snSurvMat.uniforms.uOtherTempRatio.value = 3.0;
    s.snSurvMat.uniforms.uUseReflection.value = 1.0;

    renderer.render(s.scene, s.camera);
    ctx.drawImage(renderer.domElement, rect.x, rect.y, w, h);
    return {
      rendered: true,
      mode: 'sn1a',
      anchors: {
        surv: proj(s.snSurvMesh.position)
      }
    };
  }

  s.snShell.visible = false;
  s.snRim.visible = false;
  s.snSurvMesh.visible = false;
  s.orbitPlane.visible = true;

  const q = clamp(params.qRatio ?? 0.5, 0.1, 1.0);
  const xCm = q / (1 + q);
  const xL1 = solveL1(q);
  const xL1Cm = xL1 - xCm;
  const rch = params.roche || { fill1: 0.5, fill2: 0.5, morphology: 'detached', massTransferDirection: 'none' };
  const sep = Math.max(0.5, params.separationSolar ?? 10);
  const r1Frac = clamp((params.r1Solar ?? 1.8) / sep, 0.025, 0.55);
  const r2Frac = clamp((params.r2Solar ?? 1.0) / sep, 0.025, 0.55);

  const geoKey = `${q.toFixed(3)}:${rch.fill1.toFixed(2)}:${rch.fill2.toFixed(2)}:${r1Frac.toFixed(3)}:${r2Frac.toFixed(3)}`;
  if (geoKey !== s.lastGeoKey) {
    s.star1Mesh.geometry?.dispose?.();
    s.star1Mesh.geometry = buildRocheLobeMeshGeo(q, rch.fill1, true, r1Frac, 36, 22);
    s.star2Mesh.geometry?.dispose?.();
    s.star2Mesh.geometry = buildRocheLobeMeshGeo(q, rch.fill2, false, r2Frac, 36, 22);

    // Update orbital circles in orbital XY plane
    const makeCirc = (rad) => {
      const pts = [];
      for (let i = 0; i <= 64; i += 1) {
        const a = (i / 64) * Math.PI * 2;
        pts.push(new THREE.Vector3(Math.cos(a) * rad, Math.sin(a) * rad, 0));
      }
      return new THREE.BufferGeometry().setFromPoints(pts);
    };
    s.orb1Line.geometry?.dispose?.();
    s.orb1Line.geometry = makeCirc(xCm);
    s.orb2Line.geometry?.dispose?.();
    s.orb2Line.geometry = makeCirc(1 - xCm);

    if (params.rocheContour) {
      s.roche1Line.geometry?.dispose?.();
      s.roche1Line.geometry = new THREE.BufferGeometry().setFromPoints(
        params.rocheContour.lobe1.map((p) => new THREE.Vector3(p.x, p.y, 0))
      );
      s.roche2Line.geometry?.dispose?.();
      s.roche2Line.geometry = new THREE.BufferGeometry().setFromPoints(
        params.rocheContour.lobe2.map((p) => new THREE.Vector3(p.x, p.y, 0))
      );
    }
    s.lastGeoKey = geoKey;
  }

  s.roche1Line.visible = Boolean(params.showRoche);
  s.roche2Line.visible = Boolean(params.showRoche);
  s.l1Dot.visible = Boolean(params.showRoche);
  s.l1Dot.position.set(xL1Cm, 0, 0);

  // Sync exact orbital rotation with binary.js:
  // phase 0 -> Star 2 at +Z (front of Star 1), phase 0.25 -> Star 2 at +X
  const theta = (params.phase ?? 0) * Math.PI * 2;
  const incRad = (params.inclinationDeg ?? 88) * DEG2RAD;
  const qRotZ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), theta - Math.PI * 0.5);
  const qIncX = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -incRad);
  s.orbitPlane.quaternion.copy(qIncX).multiply(qRotZ);
  s.orbitPlane.updateMatrixWorld(true);

  const star1World = new THREE.Vector3(-xCm, 0, 0).applyMatrix4(s.orbitPlane.matrixWorld);
  const star2World = new THREE.Vector3(1 - xCm, 0, 0).applyMatrix4(s.orbitPlane.matrixWorld);
  const l1World = new THREE.Vector3(xL1Cm, 0, 0).applyMatrix4(s.orbitPlane.matrixWorld);

  s.star1Mat.uniforms.uBaseColor.value.copy(hexToThreeRgb(params.t1K ?? 9000));
  s.star1Mat.uniforms.uOtherPosWorld.value.copy(star2World);
  s.star1Mat.uniforms.uOtherTempRatio.value = (params.t2K ?? 5000) / Math.max(100, params.t1K ?? 9000);
  s.star1Mat.uniforms.uUseLimbDark.value = params.limbDarkening ? 1.0 : 0.0;
  s.star1Mat.uniforms.uUseGravDark.value = params.gravityDarkening ? 1.0 : 0.0;
  s.star1Mat.uniforms.uUseReflection.value = params.reflection ? 1.0 : 0.0;
  s.star1Mat.uniforms.uTime.value = params.timeSec || 0;

  s.star2Mat.uniforms.uBaseColor.value.copy(hexToThreeRgb(params.t2K ?? 5000));
  s.star2Mat.uniforms.uOtherPosWorld.value.copy(star1World);
  s.star2Mat.uniforms.uOtherTempRatio.value = (params.t1K ?? 9000) / Math.max(100, params.t2K ?? 5000);
  s.star2Mat.uniforms.uUseLimbDark.value = params.limbDarkening ? 1.0 : 0.0;
  s.star2Mat.uniforms.uUseGravDark.value = params.gravityDarkening ? 1.0 : 0.0;
  s.star2Mat.uniforms.uUseReflection.value = params.reflection ? 1.0 : 0.0;
  s.star2Mat.uniforms.uTime.value = params.timeSec || 0;

  // Differential Accretion Disk (WD) & Ballistic Plasma Stream from L1
  const isWd = Boolean(params.isWhiteDwarfSystem);
  const transferDir = isWd ? '2->1' : (rch.massTransferDirection || 'none');
  s.diskMesh.visible = isWd;
  if (isWd) {
    s.diskMesh.position.set(-xCm, 0, 0);
    const dScale = clamp((xL1Cm - (-xCm)) * 1.15, 0.45, 0.92);
    s.diskMesh.scale.setScalar(dScale);
    s.diskMat.uniforms.uTime.value = params.timeSec || 0;
  }

  const showStream = transferDir === '2->1' || transferDir === '1->2';
  s.streamMesh.visible = showStream;
  s.pktPts.visible = showStream;
  if (showStream) {
    const sKey = `${transferDir}:${xCm.toFixed(3)}:${xL1Cm.toFixed(3)}`;
    if (sKey !== s.lastStreamKey) {
      const targetX = transferDir === '2->1' ? (-xCm + (isWd ? 0.16 : r1Frac * 0.65)) : (1 - xCm - r2Frac * 0.65);
      const midX = (xL1Cm + targetX) * 0.5;
      const bendY = transferDir === '2->1' ? 0.14 : -0.14;
      s.streamCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(xL1Cm, 0, 0),
        new THREE.Vector3(midX, bendY, 0.01),
        new THREE.Vector3(targetX, bendY * 0.35, 0)
      ]);
      s.streamMesh.geometry?.dispose?.();
      s.streamMesh.geometry = new THREE.TubeGeometry(s.streamCurve, 24, 0.014, 6, false);
      s.lastStreamKey = sKey;
    }
    const pArr = s.pktGeo.attributes.position.array;
    const pTmp = new THREE.Vector3();
    for (let i = 0; i < s.pktN; i += 1) {
      const u = ((i / s.pktN) + (params.phase || 0) * 4.5) % 1;
      s.streamCurve.getPointAt(u, pTmp);
      pArr[i * 3] = pTmp.x;
      pArr[i * 3 + 1] = pTmp.y;
      pArr[i * 3 + 2] = pTmp.z;
    }
    s.pktGeo.attributes.position.needsUpdate = true;
  }

  renderer.render(s.scene, s.camera);
  ctx.drawImage(renderer.domElement, rect.x, rect.y, w, h);

  const p1Screen = proj(star1World);
  const p2Screen = proj(star2World);
  const r1Top = proj(star1World.clone().add(new THREE.Vector3(0, isWd ? 0.24 : Math.max(0.10, r1Frac * 1.15), 0)));
  const r2Top = proj(star2World.clone().add(new THREE.Vector3(0, Math.max(0.10, r2Frac * 1.15), 0)));
  const r1Px = Math.max(18, Math.abs(p1Screen.sy - r1Top.sy));
  const r2Px = Math.max(18, Math.abs(p2Screen.sy - r2Top.sy));

    return {
      rendered: true,
      mode: 'binary',
      anchors: {
        star1: p1Screen,
        star2: p2Screen,
        l1: proj(l1World),
        com: projectWorldPt(0, 0, 0, s.camera, rect, tmp),
        r1Px,
        r2Px
      }
    };
  } finally {
    renderer.toneMapping = prevToneMapping;
  }
}

// =========================================================================
// 6. CELESTIAL SPHERE CENTER EARTH (Exact Observer Zenith Alignment!)
// =========================================================================
let ceState = null;

function initCelestialEarthScene() {
  if (ceState) return ceState;
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1.16, 1.16, 1.16, -1.16, 0.1, 10);
  camera.position.set(0, 0, 4);
  camera.lookAt(0, 0, 0);

  const fallbackTex = createFallbackEarthTex();
  const fallbackMask = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  fallbackMask.needsUpdate = true;
  const fallbackLights = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  fallbackLights.needsUpdate = true;

  const earthGroup = new THREE.Group();
  const earthMat = new THREE.ShaderMaterial({
    vertexShader: EARTH_ORBIT_VERT,
    fragmentShader: EARTH_ORBIT_FRAG,
    uniforms: {
      uAlbedo: { value: fallbackTex },
      uLandMask: { value: fallbackMask },
      uNightLights: { value: fallbackLights },
      uSunDir: { value: new THREE.Vector3(1, 0, 0) },
      uMoonPos: { value: new THREE.Vector3(99, 0, 0) },
      uSolarEclipseActive: { value: 0.0 },
      uSolarUmbraR: { value: 1.0 },
      uSolarPenumbraR: { value: 2.0 },
      uIsDark: { value: 1.0 }
    }
  });
  const earthMesh = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 34), earthMat);
  const atmoMat = new THREE.ShaderMaterial({
    vertexShader: ATMO_RIM_VERT,
    fragmentShader: ATMO_RIM_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uSunDir: { value: new THREE.Vector3(1, 0, 0) },
      uIntensity: { value: 1.05 },
      uIsDark: { value: 1.0 }
    }
  });
  const atmoMesh = new THREE.Mesh(new THREE.SphereGeometry(1.075, 36, 26), atmoMat);
  earthGroup.add(earthMesh, atmoMesh);
  scene.add(earthGroup);

  const obsDot = new THREE.Mesh(
    new THREE.SphereGeometry(0.055, 16, 12),
    new THREE.MeshBasicMaterial({ color: 0x34d399 })
  );
  scene.add(obsDot);

  ceState = { scene, camera, earthGroup, earthMat, atmoMat, obsDot, texBound: false };
  return ceState;
}

export function renderCelestialCenterEarth3D(ctx, cx, cy, earthR, opts = {}) {
  if (isEmbedPrefer2D()) return { rendered: false };
  if (earthR < 8) return { rendered: false };
  ensureAstroContextRecovery();
  const renderer = getSharedWebGLRenderer();
  if (!renderer || typeof document === 'undefined') return { rendered: false };
  const s = initCelestialEarthScene();

  if (opts.earthTextures?.albedoCanvas && !s.texBound) {
    const tAlb = new THREE.CanvasTexture(opts.earthTextures.albedoCanvas);
    tAlb.colorSpace = THREE.SRGBColorSpace;
    tAlb.anisotropy = 4;
    s.earthMat.uniforms.uAlbedo.value = tAlb;
    s.earthMat.uniforms.uLandMask.value = new THREE.CanvasTexture(opts.earthTextures.landMaskCanvas);
    s.earthMat.uniforms.uNightLights.value = new THREE.CanvasTexture(opts.earthTextures.nightLightsCanvas);
    s.texBound = true;
  }

  const padMult = 1.16;
  const boxSize = Math.max(24, Math.round(earthR * 2 * padMult));
  const dpr = Math.max(1, Math.min(2, opts.dpr || 1));
  setSharedRendererSize(boxSize, boxSize, dpr);
  const prevToneMapping = renderer.toneMapping;
  try {
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.setClearColor(0x000000, 0);

  // Build Earth-local -> target frame matrix M_obs
  const lat = (opts.latDeg ?? 13.76) * DEG2RAD;
  const lon = (opts.lonDeg ?? 100.50) * DEG2RAD;
  const cLat = Math.cos(lat); const sLat = Math.sin(lat);
  const cLon = Math.cos(lon); const sLon = Math.sin(lon);
  const isNcpUp = Boolean(opts.ncpUp);
  const mObs = isNcpUp
    // Right-handed (det=+1) NCP-Up: North Pole (0,1,0)->(0,0,1), observer meridian->+X, East->+Y
    ? new THREE.Matrix4().set(
        cLon,  0, -sLon, 0,
       -sLon,  0, -cLon, 0,
        0,     1,  0,    0,
        0,     0,  0,    1
      )
    // Topocentric Horizontal (N=+X, W=+Y, Z=+Z)
    : new THREE.Matrix4().set(
       -sLat * cLon,  cLat,  sLat * sLon, 0,
        sLon,         0,     cLon,        0,
        cLat * cLon,  sLat, -cLat * sLon, 0,
        0,            0,     0,           1
      );

  // Match sphere3d.js camera: sx = -x*sinA + y*cosA, sy = -(x*cosA+y*sinA)*sinE + z*cosE, sz = (x*cosA+y*sinA)*cosE + z*sinE
  const camAz = opts.camAz ?? 0.6;
  const camEl = opts.camEl ?? 0.45;
  const cA = Math.cos(camAz); const sA = Math.sin(camAz);
  const cE = Math.cos(camEl); const sE = Math.sin(camEl);
  const mCam = new THREE.Matrix4().set(
    -sA,       cA,       0,  0,
    -cA * sE, -sA * sE,  cE, 0,
     cA * cE,  sA * cE,  sE, 0,
     0,        0,        0,  1
  );

  const mTotal = mCam.clone().multiply(mObs);
  s.earthGroup.quaternion.setFromRotationMatrix(mTotal);

  const sunVec = opts.sunVec || { x: 0.7, y: 0.5, z: 0.4 };
  const sunCam = new THREE.Vector3(sunVec.x, sunVec.y, sunVec.z).applyMatrix4(mCam).normalize();
  const isDarkCe = opts.isDark !== false;
  s.earthMat.uniforms.uSunDir.value.copy(sunCam);
  s.earthMat.uniforms.uIsDark.value = isDarkCe ? 1.0 : 0.0;
  s.atmoMat.uniforms.uSunDir.value.copy(sunCam);
  s.atmoMat.uniforms.uIsDark.value = isDarkCe ? 1.0 : 0.0;
  s.atmoMat.uniforms.uIntensity.value = isDarkCe ? 1.06 : 0.72;
  const nextCeAtmoBlend = isDarkCe ? THREE.AdditiveBlending : THREE.NormalBlending;
  if (s.atmoMat.blending !== nextCeAtmoBlend) {
    s.atmoMat.blending = nextCeAtmoBlend;
    s.atmoMat.needsUpdate = true;
  }

  // Observer city marker sits at (cos φ, 0, sin φ) in NCP-Up or Zenith (0, 0, 1.02) in horizontal frame
  const obsPos = isNcpUp
    ? new THREE.Vector3(cLat * 1.02, 0, sLat * 1.02).applyMatrix4(mCam)
    : new THREE.Vector3(0, 0, 1.02).applyMatrix4(mCam);
  s.obsDot.position.copy(obsPos);
  s.obsDot.visible = obsPos.z > -0.15;

    renderer.render(s.scene, s.camera);
    ctx.drawImage(renderer.domElement, cx - boxSize * 0.5, cy - boxSize * 0.5, boxSize, boxSize);
    return { rendered: true, obsPos };
  } finally {
    renderer.toneMapping = prevToneMapping;
  }
}

// =========================================================================
// 7. CONFORMAL STEREOGRAPHIC REAL-PHOTO MILKY WAY SKY RENDERER (v36)
// =========================================================================
const MW_SKY_VERT = /* glsl */`
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const MW_SKY_FRAG = /* glsl */`
precision highp float;
varying vec2 vUv;
uniform sampler2D uMilkyWayTex;
uniform vec2 uRes;
uniform vec2 uCenter;
uniform float uFocal;
uniform vec3 uFwd;
uniform vec3 uRight;
uniform vec3 uUp;
uniform mat3 uHorizToGal;
uniform float uBrightness;
uniform float uSkyFade;
uniform float uNightVision;

void main() {
  vec2 px = vec2(vUv.x * uRes.x, (1.0 - vUv.y) * uRes.y);
  float X = (px.x - uCenter.x) / max(1.0, uFocal);
  float Y = (uCenter.y - px.y) / max(1.0, uFocal);
  float d2 = X * X + Y * Y;
  float denom = 4.0 + d2;
  float f = (4.0 - d2) / denom;
  float invS = 4.0 / denom;
  vec3 vH = normalize(f * uFwd + (X * invS) * uRight + (Y * invS) * uUp);
  float horMask = smoothstep(-0.04, 0.03, vH.z);
  if (horMask <= 0.001) {
    gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
    return;
  }
  vec3 g = normalize(uHorizToGal * vH);
  float l = atan(g.y, g.x);
  float b = asin(clamp(g.z, -1.0, 1.0));
  float uCoord = fract(0.5 - l / 6.28318530718);
  float vCoord = clamp(0.5 + b / 3.14159265359, 0.001, 0.999);
  vec3 tex = texture2D(uMilkyWayTex, vec2(uCoord, vCoord)).rgb;
  // Strip dark photo background floor cleanly so Gaia DR2 dust lanes & star clouds stay crisp
  vec3 clean = max(tex - vec3(0.020, 0.022, 0.028), vec3(0.0));
  clean = pow(clean, vec3(1.35)) * 0.34;
  float galMask = 0.14 + 0.86 * exp(-pow(abs(b) / 0.50, 2.0));
  float brightLin = uBrightness * uBrightness;
  vec3 outCol = clean * galMask * brightLin * uSkyFade * horMask;
  if (uNightVision > 0.5) {
    float lum = dot(outCol, vec3(0.299, 0.587, 0.114));
    outCol = vec3(lum * 1.15, lum * 0.08, lum * 0.05);
  }
  gl_FragColor = vec4(pow(clamp(outCol, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
}
`;

let mwState = null;
let cachedMwTex = null;
let cachedMwImgRef = null;

function initMilkyWaySkyScene() {
  if (mwState) return mwState;
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const fallback = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  fallback.needsUpdate = true;
  const mat = new THREE.ShaderMaterial({
    vertexShader: MW_SKY_VERT,
    fragmentShader: MW_SKY_FRAG,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      uMilkyWayTex: { value: fallback },
      uRes: { value: new THREE.Vector2(1, 1) },
      uCenter: { value: new THREE.Vector2(0.5, 0.5) },
      uFocal: { value: 260 },
      uFwd: { value: new THREE.Vector3(1, 0, 0) },
      uRight: { value: new THREE.Vector3(0, -1, 0) },
      uUp: { value: new THREE.Vector3(0, 0, 1) },
      uHorizToGal: { value: new THREE.Matrix3() },
      uBrightness: { value: 0.65 },
      uSkyFade: { value: 1.0 },
      uNightVision: { value: 0.0 }
    }
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  scene.add(quad);
  mwState = { scene, camera, mat, fallback };
  return mwState;
}

/**
 * Render an authentic equirectangular Galactic Milky Way panorama using the exact
 * inverse conformal stereographic projection matching `projectObserverInside`.
 */
export function renderMilkyWaySky3D(ctx, w, h, opts = {}) {
  if (isEmbedPrefer2D()) return { rendered: false };
  const brightness = Math.max(0, Math.min(1, opts.brightness ?? 0.65));
  const skyFade = Math.max(0, Math.min(1, opts.skyFade ?? 1.0));
  const img = opts.image;
  if (brightness <= 0.005 || skyFade <= 0.01) return { rendered: false };
  if (!img || !img.complete || !(img.naturalWidth > 0)) return { rendered: false };
  const renderer = getSharedWebGLRenderer();
  if (!renderer || typeof document === 'undefined') return { rendered: false };

  const s = initMilkyWaySkyScene();
  if (!cachedMwTex || cachedMwImgRef !== img) {
    cachedMwTex?.dispose?.();
    const tex = new THREE.Texture(img);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.flipY = true;
    tex.needsUpdate = true;
    cachedMwTex = tex;
    cachedMwImgRef = img;
  }
  s.mat.uniforms.uMilkyWayTex.value = cachedMwTex;

  const rw = Math.max(64, Math.round(w));
  const rh = Math.max(64, Math.round(h));
  const dpr = Math.max(1, Math.min(2, opts.dpr || 1));
  setSharedRendererSize(rw, rh, dpr);
  const prevToneMapping = renderer.toneMapping;
  try {
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.setClearColor(0x000000, 1);

    const az = opts.insideAz ?? 0;
    const alt = opts.insideAlt ?? 0.45;
    const cosAz = Math.cos(az), sinAz = Math.sin(az);
    const cosAlt = Math.cos(alt), sinAlt = Math.sin(alt);

    s.mat.uniforms.uRes.value.set(w, h);
    s.mat.uniforms.uCenter.value.set(opts.cx ?? w * 0.5, opts.cy ?? h * 0.5);
    s.mat.uniforms.uFocal.value = Math.max(10, opts.focal ?? 260);
    s.mat.uniforms.uFwd.value.set(cosAlt * cosAz, -cosAlt * sinAz, sinAlt);
    s.mat.uniforms.uRight.value.set(-sinAz, -cosAz, 0);
    s.mat.uniforms.uUp.value.set(-sinAlt * cosAz, sinAlt * sinAz, cosAlt);

    const m = opts.horizToGalMat3;
    if (m && m.length === 9) {
      s.mat.uniforms.uHorizToGal.value.set(
        m[0], m[1], m[2],
        m[3], m[4], m[5],
        m[6], m[7], m[8]
      );
    }
    s.mat.uniforms.uBrightness.value = brightness;
    s.mat.uniforms.uSkyFade.value = skyFade;
    s.mat.uniforms.uNightVision.value = opts.isNightVision ? 1.0 : 0.0;

    renderer.render(s.scene, s.camera);
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.drawImage(renderer.domElement, 0, 0, w, h);
    ctx.restore();
    return { rendered: true };
  } finally {
    renderer.toneMapping = prevToneMapping;
  }
}

// =========================================================================
// CLEAN DISPOSAL
// =========================================================================
export function disposeAstroBodies3D() {
  lunarUpgradeCancelled = true;
  lunarUpgradeStarted = false;
  for (const st of [loState, cuState, starState3D, binState3D, ceState, mwState]) {
    if (!st?.scene) continue;
    st.scene.traverse((obj) => {
      obj.geometry?.dispose?.();
      if (Array.isArray(obj.material)) obj.material.forEach((m) => m?.dispose?.());
      else obj.material?.dispose?.();
    });
  }
  if (cachedLunarTextures) {
    cachedLunarTextures.albedoTex?.dispose?.();
    cachedLunarTextures.normalTex?.dispose?.();
    cachedLunarTextures = null;
  }
  if (cachedRealMoonTex) {
    cachedRealMoonTex.dispose?.();
    cachedRealMoonTex = null;
    cachedRealMoonImgRef = null;
  }
  if (fallbackMoonPhotoTex) {
    fallbackMoonPhotoTex.dispose?.();
    fallbackMoonPhotoTex = null;
  }
  if (cachedMwTex) {
    cachedMwTex.dispose?.();
    cachedMwTex = null;
    cachedMwImgRef = null;
  }
  loState = null;
  cuState = null;
  starState3D = null;
  binState3D = null;
  ceState = null;
  mwState = null;
}
