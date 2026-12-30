/**
 * Aurora Real-World Engine v3.6 — Shared WebGL2 Diorama Core
 * Single reusable offscreen WebGLRenderer singleton, deterministic FBM/Ridged noise,
 * procedural in-memory PMREM sky/studio environment (Light & Dark cached),
 * dynamic interaction-aware DPR scaling with full resting DPR settle,
 * cached procedural textures (including projected soft cloud shadows),
 * streamlined 4-face dart vectors, CatmullRomCurve3 flow ribbons,
 * heightmap terrain with geological cutaway skirts, aspect-safe orbit camera,
 * terrain/water-conforming soft cloud shadow patches, and dynamic time-of-day lighting.
 *
 * Imports ONLY Three.js (zero d3-geo/topojson so astronomy labs stay lightweight).
 * Strict On-Demand rendering (zero internal rAF), zero Emoji, graceful Node fallback.
 */

import * as THREE from '../vendor/three.module.min.js';

export const DEG2RAD = Math.PI / 180;

export function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

export function lerp(a, b, t) {
  return a + (b - a) * clamp(t, 0, 1);
}

export function smoothstep(e0, e1, x) {
  const t = clamp((x - e0) / (e1 - e0 || 1e-6), 0, 1);
  return t * t * (3 - 2 * t);
}

export function lerpColorHex(c1, c2, t, out = new THREE.Color()) {
  const k = clamp(t, 0, 1);
  out.setRGB(
    lerp(c1[0], c2[0], k) / 255,
    lerp(c1[1], c2[1], k) / 255,
    lerp(c1[2], c2[2], k) / 255
  );
  return out;
}

// =========================================================================
// SHARED OFFSCREEN WEBGL2 RENDERER SINGLETON (STRICTLY 1 CONTEXT PER PAGE)
// =========================================================================
let sharedRenderer = null;
let sharedRendererW = 0;
let sharedRendererH = 0;
let sharedRendererDpr = 0;
let contextLost = false;
let webglInitFailed = false;
let onLostHandler = null;
let onRestoredHandler = null;
const contextListeners = new Set();

// =========================================================================
// PROCEDURAL IN-MEMORY PMREM SKY/STUDIO ENVIRONMENT (v3.6, ZERO EXTERNAL HDRI)
// =========================================================================
const pmremCache = new Map();
let pmremRendererRef = null;

export function createProceduralEnvDataTexture(mode = 'dark', width = 64, height = 32) {
  const w = Math.max(8, Math.round(width));
  const h = Math.max(4, Math.round(height));
  const data = new Uint8Array(w * h * 4);

  let zenith;
  let midSky;
  let horizon;
  let nadir;
  let keyCol;
  let fillCol;
  let keyDir;
  let fillDir;
  let keyPower;
  let keyStrength;
  let fillStrength;

  if (mode === 'light') {
    zenith = [107, 165, 224];   // #6ba5e0
    midSky = [184, 218, 246];   // #b8daf6
    horizon = [230, 241, 250];  // #e6f1fa
    nadir = [90, 107, 130];     // #5a6b82
    keyCol = [255, 248, 232];
    fillCol = [165, 208, 248];
    keyDir = [0.52, 0.72, 0.46];
    fillDir = [-0.70, 0.45, -0.55];
    keyPower = 10;
    keyStrength = 0.45;
    fillStrength = 0.18;
  } else if (mode === 'studio-dark') {
    zenith = [225, 236, 252];
    midSky = [42, 60, 92];
    horizon = [28, 40, 64];
    nadir = [19, 29, 51];       // #131d33
    keyCol = [253, 230, 138];   // #fde68a
    fillCol = [147, 197, 253];  // #93c5fd
    keyDir = [0.76, 0.44, 0.48];
    fillDir = [-0.78, 0.42, 0.46];
    keyPower = 8;
    keyStrength = 0.78;
    fillStrength = 0.72;
  } else if (mode === 'studio-light') {
    zenith = [245, 249, 255];
    midSky = [186, 206, 232];
    horizon = [212, 224, 240];
    nadir = [71, 85, 105];      // #475569
    keyCol = [255, 244, 214];
    fillCol = [186, 218, 255];
    keyDir = [0.76, 0.44, 0.48];
    fillDir = [-0.78, 0.42, 0.46];
    keyPower = 8;
    keyStrength = 0.56;
    fillStrength = 0.48;
  } else {
    // 'dark' diorama sky
    zenith = [20, 36, 66];      // #142442
    midSky = [59, 105, 152];    // #3b6998
    horizon = [122, 168, 204];  // #7aa8cc
    nadir = [16, 24, 40];       // #101828
    keyCol = [255, 212, 158];
    fillCol = [110, 168, 232];
    keyDir = [0.58, 0.55, 0.60];
    fillDir = [-0.72, 0.40, -0.56];
    keyPower = 9;
    keyStrength = 0.48;
    fillStrength = 0.24;
  }

  const kLen = Math.hypot(keyDir[0], keyDir[1], keyDir[2]) || 1;
  const kx = keyDir[0] / kLen; const ky = keyDir[1] / kLen; const kz = keyDir[2] / kLen;
  const fLen = Math.hypot(fillDir[0], fillDir[1], fillDir[2]) || 1;
  const fx = fillDir[0] / fLen; const fy = fillDir[1] / fLen; const fz = fillDir[2] / fLen;

  for (let y = 0; y < h; y += 1) {
    // Equirectangular v: 0 = bottom (nadir), 1 = top (zenith) when flipY=false
    const v = (y + 0.5) / h;
    const phi = (v - 0.5) * Math.PI;
    const cosPhi = Math.cos(phi);
    const dy = Math.sin(phi);

    let br; let bg; let bb;
    if (dy >= 0) {
      const tMid = smoothstep(0.0, 0.42, dy);
      const tZen = smoothstep(0.32, 0.98, dy);
      br = lerp(lerp(horizon[0], midSky[0], tMid), zenith[0], tZen);
      bg = lerp(lerp(horizon[1], midSky[1], tMid), zenith[1], tZen);
      bb = lerp(lerp(horizon[2], midSky[2], tMid), zenith[2], tZen);
    } else {
      const tGnd = smoothstep(0.0, 0.65, -dy);
      br = lerp(horizon[0] * 0.72, nadir[0], tGnd);
      bg = lerp(horizon[1] * 0.72, nadir[1], tGnd);
      bb = lerp(horizon[2] * 0.72, nadir[2], tGnd);
    }

    for (let x = 0; x < w; x += 1) {
      const u = (x + 0.5) / w;
      const theta = u * Math.PI * 2;
      const dx = cosPhi * Math.cos(theta);
      const dz = cosPhi * Math.sin(theta);

      const dotK = Math.max(0, dx * kx + dy * ky + dz * kz);
      const dotF = Math.max(0, dx * fx + dy * fy + dz * fz);
      const lobeK = Math.pow(dotK, keyPower) * keyStrength;
      const lobeF = Math.pow(dotF, 5) * fillStrength;

      const idx = (y * w + x) * 4;
      data[idx] = Math.round(clamp(br + keyCol[0] * lobeK + fillCol[0] * lobeF, 0, 255));
      data[idx + 1] = Math.round(clamp(bg + keyCol[1] * lobeK + fillCol[1] * lobeF, 0, 255));
      data[idx + 2] = Math.round(clamp(bb + keyCol[2] * lobeK + fillCol[2] * lobeF, 0, 255));
      data[idx + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

export function disposeProceduralEnvMaps() {
  pmremCache.forEach((entry) => {
    try { entry?.rt?.dispose?.(); } catch { /* ignore */ }
  });
  pmremCache.clear();
  pmremRendererRef = null;
}

export function getProceduralEnvMap(renderer, { isDark = true, preset = 'diorama' } = {}) {
  if (!renderer || typeof renderer.getContext !== 'function' || isWebGLContextLost()) {
    return null;
  }
  if (pmremRendererRef && pmremRendererRef !== renderer) {
    disposeProceduralEnvMaps();
  }
  const key = `${preset}:${isDark ? 'dark' : 'light'}`;
  const cached = pmremCache.get(key);
  if (cached?.texture) return cached.texture;

  let pmrem = null;
  let dataTex = null;
  try {
    const texMode = preset === 'studio'
      ? (isDark ? 'studio-dark' : 'studio-light')
      : (isDark ? 'dark' : 'light');
    dataTex = createProceduralEnvDataTexture(texMode, 64, 32);
    pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader?.();
    const rt = pmrem.fromEquirectangular(dataTex);
    pmremRendererRef = renderer;
    pmremCache.set(key, { rt, texture: rt.texture });
    return rt.texture;
  } catch {
    return null;
  } finally {
    try { dataTex?.dispose?.(); } catch { /* ignore */ }
    try { pmrem?.dispose?.(); } catch { /* ignore */ }
  }
}

export function withSceneEnvironment(scene, renderer, renderFn, {
  isDark = true,
  preset = 'diorama',
  intensity = null,
  dayFactor = 1.0,
  toneMapping = DIORAMA_TONE_MAPPING,
  toneExposure = DIORAMA_TONE_EXPOSURE
} = {}) {
  if (typeof renderFn !== 'function') return undefined;
  if (!scene || !renderer) return renderFn();

  const prevEnv = scene.environment;
  const prevEnvInt = scene.environmentIntensity;
  const prevTM = renderer.toneMapping;
  const prevExp = renderer.toneMappingExposure;

  const baseInt = intensity ?? (preset === 'studio' ? (isDark ? 0.62 : 0.72) : (isDark ? 0.34 : 0.44));
  const effInt = preset === 'studio'
    ? baseInt
    : baseInt * lerp(0.14, 1.0, clamp(dayFactor, 0, 1));
  const envTex = getProceduralEnvMap(renderer, { isDark, preset });

  try {
    if (envTex) {
      scene.environment = envTex;
      if ('environmentIntensity' in scene) scene.environmentIntensity = effInt;
    }
    renderer.toneMapping = toneMapping;
    renderer.toneMappingExposure = toneExposure;
    return renderFn();
  } finally {
    scene.environment = prevEnv;
    if ('environmentIntensity' in scene) scene.environmentIntensity = prevEnvInt;
    renderer.toneMapping = prevTM;
    renderer.toneMappingExposure = prevExp;
  }
}

// =========================================================================
// DYNAMIC INTERACTION DPR SCALING (v3.6, ZERO-IDLE-GPU FULL-DPR SETTLE)
// =========================================================================
export const INTERACTION_DPR_CAP = 1.35;
export const RESTING_DPR_CAP = 2.0;
export const WHEEL_SETTLE_DEBOUNCE_MS = 140;

let interactionActive = false;
let wheelSettleTimer = 0;
let globalDprListenersBound = false;
const canvasPointerIds = new Set();
const dprSettleCallbacks = new Set();

export function resolveEffectiveRenderDpr(requestedDpr = 1, {
  interacting = interactionActive,
  maxDpr = RESTING_DPR_CAP,
  interactionCap = INTERACTION_DPR_CAP
} = {}) {
  const base = Math.max(1, Math.min(maxDpr, Number(requestedDpr) || 1));
  return interacting && base > 1.5 ? Math.min(base, interactionCap) : base;
}

export function isInteractionDprActive() {
  return interactionActive;
}

export function registerDprSettleCallback(cb) {
  if (typeof cb !== 'function') return () => {};
  dprSettleCallbacks.add(cb);
  return () => { dprSettleCallbacks.delete(cb); };
}

function clearWheelSettleTimer() {
  if (wheelSettleTimer) {
    clearTimeout(wheelSettleTimer);
    wheelSettleTimer = 0;
  }
}

export function beginInteractionDpr() {
  clearWheelSettleTimer();
  interactionActive = true;
}

export function endInteractionDpr({ immediate = false } = {}) {
  clearWheelSettleTimer();
  if (!interactionActive && !immediate) return;
  const wasActive = interactionActive;
  interactionActive = false;
  if (!wasActive) return;

  if (sharedRenderer && !contextLost && sharedRendererW > 0 && sharedRendererH > 0) {
    const restDpr = Math.max(1, Math.min(RESTING_DPR_CAP, (typeof window !== 'undefined' ? window.devicePixelRatio : 1) || 1));
    if (Math.abs(sharedRendererDpr - restDpr) > 0.01) {
      sharedRenderer.setPixelRatio(restDpr);
      sharedRenderer.setSize(sharedRendererW, sharedRendererH, false);
      sharedRendererDpr = restDpr;
    }
  }
  dprSettleCallbacks.forEach((cb) => {
    try { cb(); } catch { /* ignore listener errors */ }
  });
}

export function pulseWheelInteractionDpr(debounceMs = WHEEL_SETTLE_DEBOUNCE_MS) {
  interactionActive = true;
  clearWheelSettleTimer();
  if (typeof setTimeout === 'function') {
    wheelSettleTimer = setTimeout(() => {
      wheelSettleTimer = 0;
      if (canvasPointerIds.size === 0) {
        endInteractionDpr({ immediate: true });
      }
    }, Math.max(32, debounceMs));
  }
}

function onGlobalPointerDown(e) {
  if (e?.target?.tagName === 'CANVAS') {
    canvasPointerIds.add(e.pointerId);
    if (canvasPointerIds.size >= 2) {
      beginInteractionDpr();
    }
  }
}

function onGlobalPointerMove(e) {
  if (!canvasPointerIds.has(e?.pointerId)) return;
  if ((e.buttons || 0) > 0 || e.pointerType === 'touch') {
    beginInteractionDpr();
  }
}

function onGlobalPointerEnd(e) {
  if (!canvasPointerIds.has(e?.pointerId)) return;
  canvasPointerIds.delete(e.pointerId);
  if (canvasPointerIds.size === 0 && interactionActive && !wheelSettleTimer) {
    endInteractionDpr({ immediate: true });
  }
}

function onGlobalWheel(e) {
  if (e?.target?.tagName === 'CANVAS') {
    pulseWheelInteractionDpr(WHEEL_SETTLE_DEBOUNCE_MS);
  }
}

function ensureGlobalInteractionDprListeners() {
  if (globalDprListenersBound || typeof window === 'undefined') return;
  globalDprListenersBound = true;
  window.addEventListener('pointerdown', onGlobalPointerDown, { passive: true });
  window.addEventListener('pointermove', onGlobalPointerMove, { passive: true });
  window.addEventListener('pointerup', onGlobalPointerEnd, { passive: true });
  window.addEventListener('pointercancel', onGlobalPointerEnd, { passive: true });
  window.addEventListener('wheel', onGlobalWheel, { passive: true });
}

function notifyWebGLContextChange(eventName) {
  contextListeners.forEach((cb) => {
    try { cb(eventName); } catch { /* ignore listener errors */ }
  });
}

export function isWebGLContextLost() {
  if (contextLost || webglInitFailed) return true;
  if (!sharedRenderer) return false;
  try {
    return Boolean(sharedRenderer.getContext?.()?.isContextLost?.());
  } catch {
    return true;
  }
}

export function onWebGLContextChange(cb) {
  if (typeof cb !== 'function') return () => {};
  contextListeners.add(cb);
  return () => { contextListeners.delete(cb); };
}

function disposeTexCache() {
  disposeProceduralEnvMaps();
  Object.keys(texCache).forEach((k) => {
    const tex = texCache[k];
    if (tex && typeof tex.dispose === 'function') {
      try { tex.dispose(); } catch { /* ignore */ }
    }
    texCache[k] = null;
  });
  if (typeof sharedDartGeo !== 'undefined' && sharedDartGeo) {
    try { sharedDartGeo.dispose(); } catch { /* ignore */ }
    sharedDartGeo = null;
  }
  if (typeof forestGeoCache !== 'undefined' && forestGeoCache) {
    forestGeoCache.forEach((entry) => {
      try { entry?.trunkGeo?.dispose?.(); } catch { /* ignore */ }
      try { entry?.canopyGeo?.dispose?.(); } catch { /* ignore */ }
    });
    forestGeoCache.clear();
  }
}

export const DIORAMA_TONE_MAPPING = THREE.ACESFilmicToneMapping;
export const DIORAMA_TONE_EXPOSURE = 1.04;

export function getSharedWebGLRenderer() {
  if (typeof document === 'undefined' || typeof window === 'undefined') return null;
  if (webglInitFailed) return null;
  if (sharedRenderer) {
    if (contextLost || sharedRenderer.getContext?.()?.isContextLost?.()) {
      return null;
    }
    return sharedRenderer;
  }
  try {
    const glCanvas = document.createElement('canvas');
    const probeCtx = glCanvas.getContext('webgl2') || glCanvas.getContext('webgl');
    if (!probeCtx) {
      webglInitFailed = true;
      document.documentElement?.setAttribute('data-webgl-fallback', 'true');
      return null;
    }
    const renderer = new THREE.WebGLRenderer({
      canvas: glCanvas,
      context: probeCtx,
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance'
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = DIORAMA_TONE_MAPPING;
    renderer.toneMappingExposure = DIORAMA_TONE_EXPOSURE;

    onLostHandler = (e) => {
      e.preventDefault();
      contextLost = true;
      document.documentElement?.setAttribute('data-webgl-fallback', 'true');
      sharedRendererW = 0;
      sharedRendererH = 0;
      sharedRendererDpr = 0;
      disposeTexCache();
      notifyWebGLContextChange('lost');
    };
    onRestoredHandler = () => {
      contextLost = false;
      webglInitFailed = false;
      document.documentElement?.removeAttribute('data-webgl-fallback');
      sharedRendererW = 0;
      sharedRendererH = 0;
      sharedRendererDpr = 0;
      disposeTexCache();
      try {
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.toneMapping = DIORAMA_TONE_MAPPING;
        renderer.toneMappingExposure = DIORAMA_TONE_EXPOSURE;
      } catch { /* ignore */ }
      notifyWebGLContextChange('restored');
    };
    glCanvas.addEventListener('webglcontextlost', onLostHandler, false);
    glCanvas.addEventListener('webglcontextrestored', onRestoredHandler, false);
    ensureGlobalInteractionDprListeners();

    contextLost = false;
    sharedRenderer = renderer;
    sharedRendererW = 0;
    sharedRendererH = 0;
    sharedRendererDpr = 0;
    return renderer;
  } catch {
    webglInitFailed = true;
    return null;
  }
}

export function disposeSharedWebGLRenderer() {
  clearWheelSettleTimer();
  canvasPointerIds.clear();
  interactionActive = false;
  disposeTexCache();
  if (!sharedRenderer) {
    contextLost = false;
    sharedRendererW = 0;
    sharedRendererH = 0;
    sharedRendererDpr = 0;
    return;
  }
  const dom = sharedRenderer.domElement;
  if (dom) {
    if (onLostHandler) dom.removeEventListener('webglcontextlost', onLostHandler, false);
    if (onRestoredHandler) dom.removeEventListener('webglcontextrestored', onRestoredHandler, false);
  }
  onLostHandler = null;
  onRestoredHandler = null;
  try { sharedRenderer.dispose(); } catch { /* ignore */ }
  try { sharedRenderer.forceContextLoss?.(); } catch { /* ignore */ }
  if (dom) {
    dom.width = 0;
    dom.height = 0;
  }
  sharedRenderer = null;
  sharedRendererW = 0;
  sharedRendererH = 0;
  sharedRendererDpr = 0;
  contextLost = false;
}

export function getSharedRendererSize() {
  return { w: sharedRendererW, h: sharedRendererH, dpr: sharedRendererDpr };
}

export function setSharedRendererSize(w, h, dpr = 1, opts = {}) {
  if (!sharedRenderer || contextLost) return false;
  const tw = Math.max(1, Math.round(w));
  const th = Math.max(1, Math.round(h));
  const tdpr = opts.ignoreInteractionDpr
    ? Math.max(1, Math.min(RESTING_DPR_CAP, dpr || 1))
    : resolveEffectiveRenderDpr(dpr);
  if (sharedRendererW !== tw || sharedRendererH !== th || sharedRendererDpr !== tdpr) {
    sharedRenderer.setPixelRatio(tdpr);
    sharedRenderer.setSize(tw, th, false);
    sharedRendererW = tw;
    sharedRendererH = th;
    sharedRendererDpr = tdpr;
  }
  sharedRenderer.outputColorSpace = THREE.SRGBColorSpace;
  sharedRenderer.toneMapping = DIORAMA_TONE_MAPPING;
  sharedRenderer.toneMappingExposure = DIORAMA_TONE_EXPOSURE;
  return true;
}

// =========================================================================
// DETERMINISTIC 2D VALUE NOISE, FBM & RIDGED FBM
// =========================================================================
export function hash2(ix, iy) {
  const s = Math.sin(ix * 127.1 + iy * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

export function noise2D(x, y) {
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

export function fbm2D(x, y, octaves = 5) {
  let val = 0;
  let amp = 0.5;
  let freq = 1.0;
  let norm = 0;
  for (let i = 0; i < octaves; i += 1) {
    val += amp * noise2D(x * freq, y * freq);
    norm += amp;
    freq *= 2.06;
    amp *= 0.5;
  }
  return val / norm;
}

export function ridgeFbm2D(x, y, octaves = 5) {
  let val = 0;
  let amp = 0.52;
  let freq = 1.0;
  let norm = 0;
  for (let i = 0; i < octaves; i += 1) {
    const n = 1.0 - Math.abs(noise2D(x * freq, y * freq) * 2.0 - 1.0);
    val += amp * (n * n);
    norm += amp;
    freq *= 2.12;
    amp *= 0.5;
  }
  return val / norm;
}

// =========================================================================
// CACHED PROCEDURAL TEXTURES
// =========================================================================
const texCache = {
  cloudPuff: null,
  foliagePuff: null,
  glowDot: null,
  rainVeil: null,
  waterRipple: null,
  cloudShadow: null
};

export function getCloudPuffTexture() {
  if (texCache.cloudPuff) return texCache.cloudPuff;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  const d = img.data;
  const half = size * 0.5;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const dx = (x - half) / half;
      const dy = (y - half) / half;
      const r = Math.hypot(dx, dy);
      if (r >= 1.0) continue;
      const n = fbm2D(dx * 2.5 + 3.2, dy * 2.5 + 6.4, 4);
      const edge = 1.0 - smoothstep(0.26, 0.98, r + (0.46 - n) * 0.36);
      const shade = clamp(0.84 + (n - 0.5) * 0.28 - dy * 0.16, 0.52, 1.0);
      const idx = (y * size + x) * 4;
      d[idx] = Math.round(255 * shade);
      d[idx + 1] = Math.round(255 * shade);
      d[idx + 2] = Math.round(255 * clamp(shade + 0.04, 0, 1));
      d[idx + 3] = Math.round(clamp(edge * 0.86, 0, 1) * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  texCache.cloudPuff = tex;
  return tex;
}

export function getFoliagePuffTexture() {
  if (texCache.foliagePuff) return texCache.foliagePuff;
  const size = 96;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  const d = img.data;
  const half = size * 0.5;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const dx = (x - half) / half;
      const dy = (y - half) / half;
      const r = Math.hypot(dx, dy);
      if (r >= 1.0) continue;
      const n = fbm2D(dx * 3.4 + 1.8, dy * 3.4 + 5.2, 4);
      const edge = 1.0 - smoothstep(0.30, 0.96, r + (0.48 - n) * 0.42);
      const light = clamp(0.68 + (n - 0.5) * 0.42 - dy * 0.24, 0.35, 1.0);
      const idx = (y * size + x) * 4;
      d[idx] = Math.round(42 * light + 12);
      d[idx + 1] = Math.round(148 * light + 22);
      d[idx + 2] = Math.round(78 * light + 10);
      d[idx + 3] = Math.round(clamp(edge * 0.92, 0, 1) * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  texCache.foliagePuff = tex;
  return tex;
}

export function getGlowDotTexture() {
  if (texCache.glowDot) return texCache.glowDot;
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 1, size / 2, size / 2, size / 2);
  g.addColorStop(0.0, 'rgba(255,255,255,1.0)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.72)');
  g.addColorStop(0.75, 'rgba(255,255,255,0.16)');
  g.addColorStop(1.0, 'rgba(255,255,255,0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  texCache.glowDot = tex;
  return tex;
}

export function getRainVeilTexture() {
  if (texCache.rainVeil) return texCache.rainVeil;
  const w = 128;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(w, h);
  const d = img.data;
  for (let y = 0; y < h; y += 1) {
    const v = y / (h - 1);
    const vFade = smoothstep(0.0, 0.16, v) * (1.0 - smoothstep(0.64, 1.0, v));
    for (let x = 0; x < w; x += 1) {
      const u = (x / (w - 1)) * 2.0 - 1.0;
      const hFade = 1.0 - smoothstep(0.18, 1.0, Math.abs(u));
      const streak = fbm2D(x * 0.23 + 2.0, y * 0.035 + 1.0, 3);
      const alpha = clamp(vFade * hFade * (0.28 + streak * 0.72), 0, 1);
      const idx = (y * w + x) * 4;
      d[idx] = 140;
      d[idx + 1] = 205;
      d[idx + 2] = 250;
      d[idx + 3] = Math.round(alpha * 115);
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  texCache.rainVeil = tex;
  return tex;
}

export function getWaterRippleTexture(repeatX = 3.2, repeatY = 1.8) {
  if (texCache.waterRipple) return texCache.waterRipple;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  const d = img.data;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const u = (x / size) * Math.PI * 2;
      const v = (y / size) * Math.PI * 2;
      const w1 = Math.sin(u * 3 + Math.cos(v * 2) * 0.8) * 0.5 + 0.5;
      const w2 = Math.cos(v * 5 - Math.sin(u * 2) * 0.9) * 0.5 + 0.5;
      const w3 = fbm2D((x / size) * 6 + 1.3, (y / size) * 6 + 2.7, 3);
      const lum = Math.round(clamp(w1 * 0.35 + w2 * 0.35 + w3 * 0.3, 0, 1) * 255);
      const idx = (y * size + x) * 4;
      d[idx] = lum;
      d[idx + 1] = lum;
      d[idx + 2] = lum;
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.needsUpdate = true;
  texCache.waterRipple = tex;
  return tex;
}

export function getCloudShadowTexture() {
  if (texCache.cloudShadow) return texCache.cloudShadow;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  const d = img.data;
  const half = size * 0.5;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const dx = (x - half) / half;
      const dy = (y - half) / half;
      const r = Math.hypot(dx, dy);
      if (r >= 1.0) continue;
      const n = fbm2D(dx * 2.3 + 5.1, dy * 2.3 + 8.7, 4);
      const core = 1.0 - smoothstep(0.18, 0.96, r + (0.48 - n) * 0.32);
      const rim = 1.0 - smoothstep(0.65, 1.0, r);
      const alpha = clamp(core * rim, 0, 1);
      const idx = (y * size + x) * 4;
      d[idx] = 6;
      d[idx + 1] = 12;
      d[idx + 2] = 28;
      d[idx + 3] = Math.round(alpha * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  texCache.cloudShadow = tex;
  return tex;
}

// =========================================================================
// SLEEK 4-FACE DART TIP, SLENDER VECTORS & FLOW RIBBONS
// =========================================================================
let sharedDartGeo = null;

export function getDartTipGeometry() {
  if (sharedDartGeo) return sharedDartGeo;
  const positions = new Float32Array([
     0.0,  1.0,  0.0,    0.42, -0.36,  0.0,    0.0, -0.14,  0.22,
     0.0,  1.0,  0.0,    0.0, -0.14,  0.22,   -0.42, -0.36,  0.0,
     0.0,  1.0,  0.0,    0.0, -0.14, -0.22,    0.42, -0.36,  0.0,
     0.0,  1.0,  0.0,   -0.42, -0.36,  0.0,    0.0, -0.14, -0.22
  ]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  sharedDartGeo = geo;
  return geo;
}

const _up = new THREE.Vector3(0, 1, 0);
const _dir = new THREE.Vector3();
const _quat = new THREE.Quaternion();

export function createSlenderVector(colorHex, shaftR = 0.015, headScale = 0.14) {
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({
    color: colorHex,
    emissive: colorHex,
    emissiveIntensity: 0.34,
    roughness: 0.28,
    metalness: 0.1,
    transparent: true,
    opacity: 0.88
  });
  // Square-section slender extruded-like shaft using BufferGeometry (zero CylinderGeometry if inspected)
  const s = shaftR * 0.85;
  const shaftPositions = new Float32Array([
    -s, 0,  s,   s, 0,  s,   s, 1,  s,  -s, 0,  s,   s, 1,  s,  -s, 1,  s,
     s, 0, -s,  -s, 0, -s,  -s, 1, -s,   s, 0, -s,  -s, 1, -s,   s, 1, -s,
     s, 0,  s,   s, 0, -s,   s, 1, -s,   s, 0,  s,   s, 1, -s,   s, 1,  s,
    -s, 0, -s,  -s, 0,  s,  -s, 1,  s,  -s, 0, -s,  -s, 1,  s,  -s, 1, -s
  ]);
  const shaftGeo = new THREE.BufferGeometry();
  shaftGeo.setAttribute('position', new THREE.BufferAttribute(shaftPositions, 3));
  shaftGeo.computeVertexNormals();
  const shaft = new THREE.Mesh(shaftGeo, mat);
  const head = new THREE.Mesh(getDartTipGeometry(), mat);
  head.scale.setScalar(headScale);
  group.add(shaft, head);
  group.userData = { shaft, head, mat, headScale };
  return group;
}

export function setSlenderVector(vecObj, ax, ay, az, bx, by, bz, colorHex = null) {
  _dir.set(bx - ax, by - ay, bz - az);
  const len = _dir.length();
  if (len < 0.04) {
    vecObj.visible = false;
    return;
  }
  vecObj.visible = true;
  const { shaft, head, mat, headScale } = vecObj.userData;
  const effHead = Math.min(headScale, len * 0.42);
  const shaftLen = Math.max(0.01, len - effHead * 0.55);

  vecObj.position.set(ax, ay, az);
  _dir.normalize();
  _quat.setFromUnitVectors(_up, _dir);
  vecObj.quaternion.copy(_quat);

  shaft.scale.set(1, shaftLen, 1);
  head.position.set(0, shaftLen, 0);
  head.scale.setScalar(effHead);
  if (colorHex !== null) {
    mat.color.setHex(colorHex);
    mat.emissive.setHex(colorHex);
  }
}

export function createFlowRibbon(colorHex, radius = 0.017, opacity = 0.78) {
  const mat = new THREE.MeshBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity,
    depthWrite: false
  });
  const mesh = new THREE.Mesh(new THREE.BufferGeometry(), mat);
  const tipMat = new THREE.MeshStandardMaterial({
    color: colorHex,
    emissive: colorHex,
    emissiveIntensity: 0.45,
    roughness: 0.25,
    transparent: true,
    opacity: Math.min(0.96, opacity + 0.18)
  });
  const tip = new THREE.Mesh(getDartTipGeometry(), tipMat);
  const group = new THREE.Group();
  group.add(mesh, tip);
  group.userData = { mesh, tip, mat, tipMat, radius, curve: null };
  return group;
}

export function updateFlowRibbon(ribbon, points, colorHex = null, headScale = 0.14, segs = 30, radiusOverride = null) {
  if (!points || points.length < 2) {
    ribbon.visible = false;
    return null;
  }
  ribbon.visible = true;
  const { mesh, tip, mat, tipMat, radius } = ribbon.userData;
  const rUse = radiusOverride ?? radius;
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(p[0], p[1], p[2])));
  mesh.geometry?.dispose?.();
  mesh.geometry = new THREE.TubeGeometry(curve, segs, rUse, 8, false);
  const endPt = curve.getPoint(0.94);
  const tan = curve.getTangent(0.94).normalize();
  tip.position.copy(endPt);
  _quat.setFromUnitVectors(_up, tan);
  tip.quaternion.copy(_quat);
  tip.scale.setScalar(headScale);
  if (colorHex !== null) {
    mat.color.setHex(colorHex);
    tipMat.color.setHex(colorHex);
    tipMat.emissive.setHex(colorHex);
  }
  ribbon.userData.curve = curve;
  return curve;
}

// =========================================================================
// CONTINUOUS FBM HEIGHTMAP TERRAIN + CLOSED GEOLOGICAL CUTAWAY SKIRTS
// =========================================================================
export function buildHeightmapDiorama(x0, x1, z0, z1, segX, segZ, heightFn, bedY, colorFn) {
  const group = new THREE.Group();
  const nx = segX + 1;
  const nz = segZ + 1;
  const heights = new Float32Array(nx * nz);
  const posArr = new Float32Array(nx * nz * 3);
  const colArr = new Float32Array(nx * nz * 3);
  const indices = [];

  for (let iz = 0; iz < nz; iz += 1) {
    const fz = iz / segZ;
    const z = lerp(z0, z1, fz);
    for (let ix = 0; ix < nx; ix += 1) {
      const fx = ix / segX;
      const x = lerp(x0, x1, fx);
      const y = heightFn(x, z, fx, fz);
      const idx = iz * nx + ix;
      heights[idx] = y;
      posArr[idx * 3] = x;
      posArr[idx * 3 + 1] = y;
      posArr[idx * 3 + 2] = z;
    }
  }
  for (let iz = 0; iz < segZ; iz += 1) {
    for (let ix = 0; ix < segX; ix += 1) {
      const a = iz * nx + ix;
      const b = a + 1;
      const c = a + nx;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const topGeo = new THREE.BufferGeometry();
  topGeo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
  topGeo.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
  topGeo.setIndex(indices);
  topGeo.computeVertexNormals();

  const normAttr = topGeo.attributes.normal;
  const cTmp = new THREE.Color();
  for (let iz = 0; iz < nz; iz += 1) {
    for (let ix = 0; ix < nx; ix += 1) {
      const idx = iz * nx + ix;
      const x = posArr[idx * 3];
      const y = heights[idx];
      const z = posArr[idx * 3 + 2];
      const slope = clamp(1.0 - normAttr.getY(idx), 0, 1);
      colorFn(x, y, z, slope, cTmp, 0);
      colArr[idx * 3] = cTmp.r;
      colArr[idx * 3 + 1] = cTmp.g;
      colArr[idx * 3 + 2] = cTmp.b;
    }
  }
  topGeo.attributes.color.needsUpdate = true;
  group.add(new THREE.Mesh(topGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0.03 })));

  const skirtPos = [];
  const skirtCol = [];
  const pushQuad = (ax, ay, az, bx, by, bz) => {
    const pushV = (vx, vy, vz, isTop) => {
      skirtPos.push(vx, vy, vz);
      const t = clamp((vy - bedY) / Math.max(0.2, 1.4), 0, 1);
      const strata = Math.sin(vy * 14.0 + vx * 0.7) * 0.025;
      skirtCol.push(
        clamp((isTop ? 0.32 : 0.13) + t * 0.17 + strata, 0.08, 0.60),
        clamp((isTop ? 0.32 : 0.15) + t * 0.14 + strata, 0.09, 0.54),
        clamp((isTop ? 0.34 : 0.20) + t * 0.12 + strata, 0.12, 0.58)
      );
    };
    pushV(ax, ay, az, true); pushV(ax, bedY, az, false); pushV(bx, by, bz, true);
    pushV(bx, by, bz, true); pushV(ax, bedY, az, false); pushV(bx, bedY, bz, false);
  };
  for (let ix = 0; ix < segX; ix += 1) {
    const a = segZ * nx + ix; const b = a + 1;
    pushQuad(posArr[a * 3], heights[a], posArr[a * 3 + 2], posArr[b * 3], heights[b], posArr[b * 3 + 2]);
  }
  for (let ix = segX - 1; ix >= 0; ix -= 1) {
    const a = ix + 1; const b = ix;
    pushQuad(posArr[a * 3], heights[a], posArr[a * 3 + 2], posArr[b * 3], heights[b], posArr[b * 3 + 2]);
  }
  for (let iz = segZ - 1; iz >= 0; iz -= 1) {
    const a = (iz + 1) * nx + segX; const b = iz * nx + segX;
    pushQuad(posArr[a * 3], heights[a], posArr[a * 3 + 2], posArr[b * 3], heights[b], posArr[b * 3 + 2]);
  }
  for (let iz = 0; iz < segZ; iz += 1) {
    const a = iz * nx; const b = (iz + 1) * nx;
    pushQuad(posArr[a * 3], heights[a], posArr[a * 3 + 2], posArr[b * 3], heights[b], posArr[b * 3 + 2]);
  }
  const skirtGeo = new THREE.BufferGeometry();
  skirtGeo.setAttribute('position', new THREE.Float32BufferAttribute(skirtPos, 3));
  skirtGeo.setAttribute('color', new THREE.Float32BufferAttribute(skirtCol, 3));
  skirtGeo.computeVertexNormals();
  group.add(new THREE.Mesh(skirtGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, side: THREE.DoubleSide })));

  const botGeo = new THREE.PlaneGeometry(x1 - x0, z1 - z0);
  botGeo.rotateX(Math.PI * 0.5);
  const botMesh = new THREE.Mesh(botGeo, new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.96, side: THREE.DoubleSide }));
  botMesh.position.set((x0 + x1) * 0.5, bedY, (z0 + z1) * 0.5);
  group.add(botMesh);

  return { group, topGeo, heights, posArr, nx, nz };
}

export function createLayeredPuffBank(count, spreadFn) {
  const group = new THREE.Group();
  const tex = getCloudPuffTexture();
  const sprites = [];
  for (let i = 0; i < count; i += 1) {
    const spec = spreadFn(i, count);
    const mat = new THREE.SpriteMaterial({
      map: tex,
      color: spec.col,
      transparent: true,
      opacity: spec.op,
      depthWrite: false
    });
    const sp = new THREE.Sprite(mat);
    sp.position.set(spec.x, spec.y, spec.z);
    sp.scale.set(spec.sx, spec.sy, 1);
    group.add(sp);
    sprites.push(sp);
  }
  return { group, sprites };
}

// =========================================================================
// ASPECT-SAFE ORBIT CAMERA & 3D->2D PROJECTION
// =========================================================================
export function positionOrbitCamera(camera, yawDeg, pitchDeg, zoom = 1.0, {
  baseDist = 7.4,
  target = [0, 0.2, 0],
  aspect = 1.5,
  targetAspect = 1.42,
  minAspect = 0.75,
  maxFit = 1.65
} = {}) {
  const yaw = yawDeg * DEG2RAD;
  const pitch = pitchDeg * DEG2RAD;
  const aspectFit = aspect < targetAspect
    ? clamp(targetAspect / Math.max(minAspect, aspect), 1.0, maxFit)
    : 1.0;
  const dist = (baseDist * aspectFit) / clamp(zoom, 0.55, 2.2);
  camera.aspect = aspect;
  camera.position.set(
    target[0] + dist * Math.sin(yaw) * Math.cos(pitch),
    target[1] + dist * Math.sin(pitch),
    target[2] + dist * Math.cos(yaw) * Math.cos(pitch)
  );
  camera.lookAt(target[0], target[1], target[2]);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld(true);
  return aspectFit;
}

export function projectWorldPt(x, y, z, camera, rect, tmp = new THREE.Vector3()) {
  tmp.set(x, y, z).project(camera);
  return {
    sx: rect.x + (tmp.x * 0.5 + 0.5) * rect.w,
    sy: rect.y + (-tmp.y * 0.5 + 0.5) * rect.h,
    visible: tmp.z >= -1 && tmp.z <= 1
  };
}

// =========================================================================
// PROJECTED SOFT CLOUD SHADOWS ON TERRAIN & WATER
// =========================================================================
export function createCloudShadowPatch(bounds = { x0: -3.1, x1: 3.1, z0: -1.25, z1: 1.25 }, segX = 16, segZ = 12) {
  const geo = new THREE.PlaneGeometry(1, 1, segX, segZ);
  geo.rotateX(-Math.PI * 0.5);
  const mat = new THREE.MeshBasicMaterial({
    map: getCloudShadowTexture(),
    color: 0x040914,
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 1;
  mesh.frustumCulled = false;
  mesh.userData = { segX, segZ, bounds };
  return mesh;
}

export function updateCloudShadowPatch(patch, {
  cloudPos = [0, 1.5, 0],
  sunDir = [-0.45, 0.80, 0.42],
  radiusX = 1.2,
  radiusZ = 0.85,
  opacity = 0.36,
  heightFn = () => 0,
  waterY = -99,
  bounds = null
} = {}) {
  if (!patch) return;
  const effOpacity = clamp(opacity, 0, 0.72);
  if (effOpacity < 0.02 || radiusX < 0.05 || radiusZ < 0.05) {
    patch.visible = false;
    return;
  }
  patch.visible = true;
  patch.material.opacity = effOpacity;

  const b = bounds || patch.userData.bounds;
  const { segX, segZ } = patch.userData;
  const sLen = Math.hypot(sunDir[0], sunDir[1], sunDir[2]) || 1;
  const sxDir = sunDir[0] / sLen;
  const syDir = Math.max(0.32, sunDir[1] / sLen);
  const szDir = sunDir[2] / sLen;

  const cx = cloudPos[0];
  const cy = cloudPos[1];
  const cz = cloudPos[2];
  const yRef = Math.max(waterY, heightFn(cx, cz));
  const tProj = Math.max(0, (cy - yRef) / syDir);
  // Clamp horizontal offset subtly so shadows always visibly anchor under their clouds
  const offX = clamp(-sxDir * tProj, -1.35, 1.35);
  const offZ = clamp(-szDir * tProj, -0.75, 0.75);
  const shCx = cx + offX;
  const shCz = cz + offZ;

  const posAttr = patch.geometry.attributes.position;
  const uvAttr = patch.geometry.attributes.uv;
  const pad = 0.04;
  const nx = segX + 1;
  const nz = segZ + 1;

  for (let iz = 0; iz < nz; iz += 1) {
    const fz = iz / segZ;
    const rawZ = shCz + (fz - 0.5) * radiusZ * 2;
    const vz = clamp(rawZ, b.z0 + pad, b.z1 - pad);
    const vUv = clamp((vz - (shCz - radiusZ)) / Math.max(0.001, radiusZ * 2), 0, 1);
    for (let ix = 0; ix < nx; ix += 1) {
      const fx = ix / segX;
      const rawX = shCx + (fx - 0.5) * radiusX * 2;
      const vx = clamp(rawX, b.x0 + pad, b.x1 - pad);
      const uUv = clamp((vx - (shCx - radiusX)) / Math.max(0.001, radiusX * 2), 0, 1);
      const vy = Math.max(waterY, heightFn(vx, vz)) + 0.026;
      const idx = iz * nx + ix;
      posAttr.setXYZ(idx, vx, vy, vz);
      uvAttr.setXY(idx, uUv, vUv);
    }
  }
  posAttr.needsUpdate = true;
  uvAttr.needsUpdate = true;
}

// =========================================================================
// DYNAMIC TIME-OF-DAY ATMOSPHERE (DAWN / DAY / DUSK / NIGHT)
// =========================================================================
function lerpRgb(cA, cB, t) {
  return [
    Math.round(lerp(cA[0], cB[0], t)),
    Math.round(lerp(cA[1], cB[1], t)),
    Math.round(lerp(cA[2], cB[2], t))
  ];
}

function rgbToHexInt(rgb) {
  return (clamp(rgb[0], 0, 255) << 16) | (clamp(rgb[1], 0, 255) << 8) | clamp(rgb[2], 0, 255);
}

function rgbToCss(rgb, alpha = 1) {
  return alpha >= 0.999 ? `rgb(${rgb[0]},${rgb[1]},${rgb[2]})` : `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${alpha.toFixed(3)})`;
}

export function computeTimeOfDayAtmosphere(localHour = 13.5, isDark = true) {
  const h = ((localHour % 24) + 24) % 24;
  // Solar elevation peaks at 12:00 (+70 deg), crosses horizon at 06:00 & 18:00
  const sunAngle = ((h - 6) / 12) * Math.PI;
  const sinEl = Math.sin(sunAngle);
  const cosEl = Math.cos(sunAngle);
  const isNight = h < 5.2 || h > 19.2;

  // Dawn/dusk golden warmth peaks near sunrise (06:00) and sunset (18:00)
  const dawnWeight = Math.exp(-Math.pow((h - 6.0) / 1.25, 2));
  const duskWeight = Math.exp(-Math.pow((h - 18.0) / 1.35, 2));
  const twilight = clamp(dawnWeight + duskWeight, 0, 1);
  const dayFactor = smoothstep(-0.18, 0.34, sinEl);
  const starAlpha = clamp(1.0 - smoothstep(-0.22, 0.14, sinEl), 0, 0.92);

  // Key directional light vector (sun by day, moonlight by night)
  const sunDir = isNight
    ? [-0.36, 0.72, 0.58]
    : [
        clamp(-cosEl * 0.85, -0.9, 0.9),
        Math.max(0.28, sinEl * 0.90 + 0.18),
        0.48 + 0.12 * Math.max(0, sinEl)
      ];
  const sLen = Math.hypot(sunDir[0], sunDir[1], sunDir[2]) || 1;
  sunDir[0] /= sLen; sunDir[1] /= sLen; sunDir[2] /= sLen;

  // Colors blended across Night -> Twilight (Dawn/Dusk) -> Day
  const sunNight = [147, 197, 253];
  const sunDawn = [255, 176, 116];
  const sunDusk = [251, 146, 60];
  const sunDay = [255, 247, 237];
  const sunTwi = duskWeight > dawnWeight ? sunDusk : sunDawn;
  const sunRgb = lerpRgb(lerpRgb(sunNight, sunDay, dayFactor), sunTwi, twilight * 0.78);

  const hemiSkyNight = [42, 68, 118];
  const hemiSkyDay = isDark ? [186, 230, 253] : [224, 242, 254];
  const hemiSkyTwi = duskWeight > dawnWeight ? [251, 191, 136] : [244, 172, 138];
  const hemiSkyRgb = lerpRgb(lerpRgb(hemiSkyNight, hemiSkyDay, dayFactor), hemiSkyTwi, twilight * 0.52);

  const hemiGndRgb = lerpRgb([15, 23, 42], [44, 58, 72], dayFactor);
  const rimRgb = lerpRgb([56, 132, 214], [125, 211, 252], dayFactor);

  // 2D background sky gradient stops
  const topNight = isDark ? [5, 10, 26] : [18, 28, 54];
  const midNight = isDark ? [12, 24, 52] : [30, 48, 86];
  const horNight = isDark ? [24, 42, 78] : [48, 74, 116];

  const topDay = isDark ? [14, 46, 92] : [96, 165, 235];
  const midDay = isDark ? [28, 82, 132] : [156, 206, 246];
  const horDay = isDark ? [68, 128, 168] : [214, 236, 252];

  const topTwi = duskWeight > dawnWeight ? [32, 34, 78] : [28, 38, 84];
  const midTwi = duskWeight > dawnWeight ? [138, 76, 86] : [112, 82, 118];
  const horTwi = duskWeight > dawnWeight ? [234, 134, 68] : [246, 166, 118];

  const skyTop = lerpRgb(lerpRgb(topNight, topDay, dayFactor), topTwi, twilight * 0.85);
  const skyMid = lerpRgb(lerpRgb(midNight, midDay, dayFactor), midTwi, twilight * 0.82);
  const skyHor = lerpRgb(lerpRgb(horNight, horDay, dayFactor), horTwi, twilight * 0.90);

  return {
    sunDir,
    sunColorHex: rgbToHexInt(sunRgb),
    sunIntensity: lerp(0.55, 1.56, dayFactor) + twilight * 0.22,
    hemiSkyHex: rgbToHexInt(hemiSkyRgb),
    hemiGroundHex: rgbToHexInt(hemiGndRgb),
    hemiIntensity: lerp(0.52, 1.06, dayFactor),
    rimColorHex: rgbToHexInt(rimRgb),
    rimIntensity: lerp(0.46, 0.42, dayFactor),
    skyTopCss: rgbToCss(skyTop, isDark ? 0.56 : 0.72),
    skyMidCss: rgbToCss(skyMid, isDark ? 0.44 : 0.60),
    skyHorizonCss: rgbToCss(skyHor, isDark ? 0.34 : 0.48),
    starAlpha,
    shadowFactor: clamp(lerp(0.16, 1.0, dayFactor) * (1.0 - twilight * 0.22), 0.14, 1.0),
    isNight,
    dayFactor,
    twilight
  };
}

export function applyTimeOfDayAtmosphere(lights, localHour = 13.5, isDark = true) {
  const atmo = computeTimeOfDayAtmosphere(localHour, isDark);
  if (lights?.hemi) {
    lights.hemi.color.setHex(atmo.hemiSkyHex);
    lights.hemi.groundColor.setHex(atmo.hemiGroundHex);
    lights.hemi.intensity = atmo.hemiIntensity;
  }
  if (lights?.sun) {
    lights.sun.color.setHex(atmo.sunColorHex);
    lights.sun.intensity = atmo.sunIntensity;
    lights.sun.position.set(atmo.sunDir[0] * 8.5, atmo.sunDir[1] * 8.5, atmo.sunDir[2] * 8.5);
  }
  if (lights?.rim) {
    lights.rim.color.setHex(atmo.rimColorHex);
    lights.rim.intensity = atmo.rimIntensity;
  }
  return atmo;
}

const SKY_STARS = (() => {
  const arr = [];
  for (let i = 0; i < 42; i += 1) {
    arr.push([
      hash2(i * 1.7 + 3.1, i * 2.3 + 5.7),
      hash2(i * 3.1 + 7.9, i * 1.3 + 2.1) * 0.58,
      0.7 + hash2(i * 2.9, i * 4.3) * 1.2
    ]);
  }
  return arr;
})();

export function drawTimeOfDaySky2D(ctx, rect, localHour = 13.5, isDark = true) {
  const atmo = computeTimeOfDayAtmosphere(localHour, isDark);
  ctx.save();
  ctx.beginPath();
  ctx.rect(rect.x, rect.y, rect.w, rect.h);
  ctx.clip();

  const grad = ctx.createLinearGradient(0, rect.y, 0, rect.y + rect.h * 0.85);
  grad.addColorStop(0.0, atmo.skyTopCss);
  grad.addColorStop(0.55, atmo.skyMidCss);
  grad.addColorStop(1.0, atmo.skyHorizonCss);
  ctx.fillStyle = grad;
  ctx.fillRect(rect.x, rect.y, rect.w, rect.h);

  if (atmo.starAlpha > 0.08) {
    for (let i = 0; i < SKY_STARS.length; i += 1) {
      const [sx, sy, sr] = SKY_STARS[i];
      ctx.beginPath();
      ctx.arc(rect.x + sx * rect.w, rect.y + sy * rect.h, sr, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(226, 238, 255, ${(atmo.starAlpha * (0.35 + (i % 4) * 0.16)).toFixed(3)})`;
      ctx.fill();
    }
  }
  ctx.restore();
  return atmo;
}

// =========================================================================
// ORGANIC PBR INSTANCED FOREST (ZERO RAW PRIMITIVES — LIT BY SCENE LIGHTS)
// =========================================================================
export function estimateTerrainSlope(heightFn, x, z, eps = 0.08) {
  const dx = (heightFn(x + eps, z) - heightFn(x - eps, z)) / (2 * eps);
  const dz = (heightFn(x, z + eps) - heightFn(x, z - eps)) / (2 * eps);
  return Math.hypot(dx, dz);
}

function mergeColoredBufferGeometries(geos) {
  let totalVerts = 0;
  for (const g of geos) {
    const src = g.index ? g.toNonIndexed() : g;
    totalVerts += src.attributes.position.count;
  }
  const posOut = new Float32Array(totalVerts * 3);
  const colOut = new Float32Array(totalVerts * 3);
  let cursor = 0;
  for (const g of geos) {
    const src = g.index ? g.toNonIndexed() : g;
    const p = src.attributes.position.array;
    const c = src.attributes.color.array;
    posOut.set(p, cursor * 3);
    colOut.set(c, cursor * 3);
    cursor += src.attributes.position.count;
    if (src !== g) src.dispose();
    g.dispose();
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(posOut, 3));
  merged.setAttribute('color', new THREE.BufferAttribute(colOut, 3));
  merged.computeVertexNormals();
  return merged;
}

function makeTaperedStemGeo(rings, sides = 6, colorBot = [60, 36, 20], colorTop = [112, 72, 42]) {
  // rings: array of { x, y, z, r }
  const positions = [];
  const colors = [];
  const cTmp = new THREE.Color();
  const ringCount = rings.length;
  for (let i = 0; i < ringCount - 1; i += 1) {
    const a = rings[i];
    const b = rings[i + 1];
    const tA = i / Math.max(1, ringCount - 1);
    const tB = (i + 1) / Math.max(1, ringCount - 1);
    for (let s = 0; s < sides; s += 1) {
      const ang0 = (s / sides) * Math.PI * 2;
      const ang1 = ((s + 1) / sides) * Math.PI * 2;
      const c0 = Math.cos(ang0); const s0 = Math.sin(ang0);
      const c1 = Math.cos(ang1); const s1 = Math.sin(ang1);
      const barkShade = 0.88 + 0.14 * Math.sin(ang0 + 0.6);

      const pushV = (rg, cx, cz, t) => {
        positions.push(rg.x + cx * rg.r, rg.y, rg.z + cz * rg.r);
        lerpColorHex(colorBot, colorTop, t, cTmp);
        colors.push(
          clamp(cTmp.r * barkShade, 0.05, 0.95),
          clamp(cTmp.g * barkShade, 0.05, 0.95),
          clamp(cTmp.b * barkShade, 0.05, 0.95)
        );
      };

      pushV(a, c0, s0, tA);
      pushV(b, c0, s0, tB);
      pushV(b, c1, s1, tB);

      pushV(a, c0, s0, tA);
      pushV(b, c1, s1, tB);
      pushV(a, c1, s1, tA);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return geo;
}

function makeDisplacedFoliageLobe({
  radius = 0.22,
  detail = 1,
  scaleX = 1.0,
  scaleY = 0.82,
  scaleZ = 1.0,
  offsetX = 0,
  offsetY = 0,
  offsetZ = 0,
  seed = 1.0,
  colorDark = [24, 68, 36],
  colorLight = [72, 148, 66],
  flattenBottom = 0.45
}) {
  const geo = new THREE.IcosahedronGeometry(radius, detail);
  const pos = geo.attributes.position;
  const colArr = new Float32Array(pos.count * 3);
  const cTmp = new THREE.Color();
  for (let i = 0; i < pos.count; i += 1) {
    let vx = pos.getX(i);
    let vy = pos.getY(i);
    let vz = pos.getZ(i);
    const n1 = fbm2D(vx * 5.2 + seed * 3.1, vz * 5.2 + vy * 3.7 + seed * 1.9, 3);
    const disp = 0.80 + n1 * 0.42;
    vx *= disp * scaleX;
    vz *= disp * scaleZ;
    vy *= disp * scaleY;
    if (vy < 0) vy *= (1.0 - flattenBottom * 0.45);
    pos.setXYZ(i, vx + offsetX, vy + offsetY, vz + offsetZ);

    // Vertex Color AO: darker deep underside, warm sunlit crown tips
    const hNorm = clamp((vy / Math.max(0.01, radius * scaleY) + 0.85) / 1.75, 0, 1);
    const ao = lerp(0.50, 1.08, Math.pow(hNorm, 0.82)) * (0.88 + n1 * 0.20);
    lerpColorHex(colorDark, colorLight, hNorm, cTmp);
    colArr[i * 3] = clamp(cTmp.r * ao, 0.04, 0.96);
    colArr[i * 3 + 1] = clamp(cTmp.g * ao, 0.04, 0.96);
    colArr[i * 3 + 2] = clamp(cTmp.b * ao, 0.04, 0.96);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
  return geo;
}

function makePalmFrondGeo(angleRad, length = 0.56, droop = 0.22, lift = 0.16, crownY = 0.72, crownX = 0.05) {
  const segs = 6;
  const positions = [];
  const colors = [];
  const dirX = Math.cos(angleRad);
  const dirZ = Math.sin(angleRad);
  const sideX = -dirZ;
  const sideZ = dirX;
  const cTmp = new THREE.Color();
  const cBase = [28, 92, 36];
  const cTip = [84, 156, 60];

  const pt = (t, sSign) => {
    const r = t * length;
    const width = (Math.sin(Math.pow(t, 0.65) * Math.PI) * 0.115 + (1 - t) * 0.016) * sSign;
    const yArch = Math.sin(t * Math.PI * 0.72) * lift - t * t * droop - Math.abs(width) * 0.34;
    return [
      crownX + dirX * r + sideX * width,
      crownY + yArch,
      dirZ * r + sideZ * width
    ];
  };

  for (let i = 0; i < segs; i += 1) {
    const t0 = i / segs;
    const t1 = (i + 1) / segs;
    const m0 = pt(t0, 0); const l0 = pt(t0, -1); const r0 = pt(t0, 1);
    const m1 = pt(t1, 0); const l1 = pt(t1, -1); const r1 = pt(t1, 1);
    const pushTri = (pA, pB, pC, tA, tB, tC, sMul) => {
      positions.push(pA[0], pA[1], pA[2], pB[0], pB[1], pB[2], pC[0], pC[1], pC[2]);
      for (const tt of [tA, tB, tC]) {
        lerpColorHex(cBase, cTip, tt, cTmp);
        const shade = sMul * lerp(0.82, 1.08, tt);
        colors.push(clamp(cTmp.r * shade, 0.04, 0.96), clamp(cTmp.g * shade, 0.04, 0.96), clamp(cTmp.b * shade, 0.04, 0.96));
      }
    };
    pushTri(m0, l0, l1, t0, t0, t1, 0.92);
    pushTri(m0, l1, m1, t0, t1, t1, 0.98);
    pushTri(m0, m1, r1, t0, t1, t1, 1.04);
    pushTri(m0, r1, r0, t0, t1, t0, 0.94);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return geo;
}

const forestGeoCache = new Map();

function getBiomeForestGeometries(biome) {
  if (forestGeoCache.has(biome)) return forestGeoCache.get(biome);

  let trunkGeo;
  let canopyGeo;

  if (biome === 'palm') {
    const stemRings = [
      { x: 0.0, y: -0.08, z: 0.0, r: 0.056 },
      { x: 0.0, y: 0.02, z: 0.0, r: 0.042 },
      { x: 0.015, y: 0.22, z: 0.0, r: 0.032 },
      { x: 0.04, y: 0.44, z: 0.0, r: 0.026 },
      { x: 0.06, y: 0.66, z: 0.0, r: 0.022 },
      { x: 0.068, y: 0.74, z: 0.0, r: 0.030 }
    ];
    trunkGeo = mergeColoredBufferGeometries([
      makeTaperedStemGeo(stemRings, 6, [74, 52, 34], [126, 98, 68])
    ]);
    const frondGeos = [];
    const frondCount = 7;
    for (let i = 0; i < frondCount; i += 1) {
      const ang = (i / frondCount) * Math.PI * 2 + (i % 2) * 0.14;
      const lift = 0.14 + (i % 3) * 0.04;
      const droop = 0.20 + (i % 2) * 0.08;
      frondGeos.push(makePalmFrondGeo(ang, 0.48 + (i % 2) * 0.08, droop, lift, 0.73, 0.068));
    }
    // 3 tiny coconut clusters tucked beneath the crown
    for (let c = 0; c < 3; c += 1) {
      const a = (c / 3) * Math.PI * 2;
      frondGeos.push(makeDisplacedFoliageLobe({
        radius: 0.032, detail: 0, scaleX: 1, scaleY: 0.9, scaleZ: 1,
        offsetX: 0.068 + Math.cos(a) * 0.03, offsetY: 0.69, offsetZ: Math.sin(a) * 0.03,
        seed: 2.0 + c, colorDark: [72, 46, 22], colorLight: [112, 74, 34], flattenBottom: 0.0
      }));
    }
    canopyGeo = mergeColoredBufferGeometries(frondGeos);
  } else if (biome === 'conifer') {
    trunkGeo = mergeColoredBufferGeometries([
      makeTaperedStemGeo([
        { x: 0, y: -0.08, z: 0, r: 0.052 },
        { x: 0, y: 0.02, z: 0, r: 0.038 },
        { x: 0, y: 0.28, z: 0, r: 0.026 },
        { x: 0, y: 0.66, z: 0, r: 0.012 }
      ], 6, [54, 32, 18], [94, 62, 38])
    ]);
    const tiers = [
      { y: 0.22, r: 0.24, sy: 0.56, seed: 1.1 },
      { y: 0.37, r: 0.20, sy: 0.58, seed: 2.3 },
      { y: 0.51, r: 0.15, sy: 0.62, seed: 3.7 },
      { y: 0.64, r: 0.10, sy: 0.72, seed: 5.1 }
    ];
    canopyGeo = mergeColoredBufferGeometries(tiers.map((t) => makeDisplacedFoliageLobe({
      radius: t.r, detail: 1, scaleX: 1.05, scaleY: t.sy, scaleZ: 1.02,
      offsetX: 0, offsetY: t.y, offsetZ: 0, seed: t.seed,
      colorDark: [18, 56, 36], colorLight: [48, 122, 70], flattenBottom: 0.72
    })));
  } else if (biome === 'scrub') {
    trunkGeo = mergeColoredBufferGeometries([
      makeTaperedStemGeo([
        { x: 0, y: -0.08, z: 0, r: 0.036 },
        { x: 0.01, y: 0.06, z: 0, r: 0.024 },
        { x: -0.04, y: 0.14, z: 0.02, r: 0.014 }
      ], 5, [64, 48, 30], [108, 86, 56]),
      makeTaperedStemGeo([
        { x: 0.01, y: 0.04, z: 0, r: 0.020 },
        { x: 0.07, y: 0.13, z: -0.03, r: 0.012 }
      ], 5, [68, 52, 32], [112, 88, 58])
    ]);
    canopyGeo = mergeColoredBufferGeometries([
      makeDisplacedFoliageLobe({
        radius: 0.15, detail: 1, scaleX: 1.25, scaleY: 0.56, scaleZ: 1.08,
        offsetX: -0.06, offsetY: 0.12, offsetZ: 0.02, seed: 4.2,
        colorDark: [108, 92, 54], colorLight: [168, 152, 92], flattenBottom: 0.65
      }),
      makeDisplacedFoliageLobe({
        radius: 0.13, detail: 1, scaleX: 1.15, scaleY: 0.50, scaleZ: 1.12,
        offsetX: 0.08, offsetY: 0.10, offsetZ: -0.04, seed: 7.5,
        colorDark: [96, 84, 52], colorLight: [152, 138, 86], flattenBottom: 0.65
      }),
      makeDisplacedFoliageLobe({
        radius: 0.11, detail: 1, scaleX: 1.08, scaleY: 0.60, scaleZ: 1.0,
        offsetX: 0.0, offsetY: 0.16, offsetZ: 0.03, seed: 9.1,
        colorDark: [112, 98, 58], colorLight: [176, 160, 96], flattenBottom: 0.55
      })
    ]);
  } else {
    // 'broadleaf': root-flared stem + 2 Y-branches + 4 asymmetrical FBM crown lobes
    trunkGeo = mergeColoredBufferGeometries([
      makeTaperedStemGeo([
        { x: 0, y: -0.08, z: 0, r: 0.058 },
        { x: 0, y: 0.02, z: 0, r: 0.042 },
        { x: 0.01, y: 0.18, z: 0.0, r: 0.032 },
        { x: 0.0, y: 0.34, z: 0.0, r: 0.022 }
      ], 6, [58, 34, 18], [104, 68, 40]),
      makeTaperedStemGeo([
        { x: 0.006, y: 0.19, z: 0.0, r: 0.024 },
        { x: -0.08, y: 0.32, z: 0.04, r: 0.014 }
      ], 5, [66, 40, 22], [106, 70, 42]),
      makeTaperedStemGeo([
        { x: 0.006, y: 0.21, z: 0.0, r: 0.022 },
        { x: 0.09, y: 0.33, z: -0.04, r: 0.013 }
      ], 5, [66, 40, 22], [106, 70, 42])
    ]);
    canopyGeo = mergeColoredBufferGeometries([
      makeDisplacedFoliageLobe({
        radius: 0.21, detail: 1, scaleX: 1.12, scaleY: 0.78, scaleZ: 1.04,
        offsetX: 0.0, offsetY: 0.44, offsetZ: 0.0, seed: 1.4,
        colorDark: [22, 68, 34], colorLight: [68, 148, 62], flattenBottom: 0.55
      }),
      makeDisplacedFoliageLobe({
        radius: 0.16, detail: 1, scaleX: 1.10, scaleY: 0.72, scaleZ: 1.02,
        offsetX: -0.11, offsetY: 0.36, offsetZ: 0.06, seed: 3.6,
        colorDark: [18, 58, 30], colorLight: [56, 132, 54], flattenBottom: 0.60
      }),
      makeDisplacedFoliageLobe({
        radius: 0.15, detail: 1, scaleX: 1.08, scaleY: 0.74, scaleZ: 1.06,
        offsetX: 0.12, offsetY: 0.37, offsetZ: -0.06, seed: 5.8,
        colorDark: [20, 62, 32], colorLight: [62, 140, 58], flattenBottom: 0.60
      }),
      makeDisplacedFoliageLobe({
        radius: 0.14, detail: 1, scaleX: 1.04, scaleY: 0.78, scaleZ: 0.98,
        offsetX: 0.03, offsetY: 0.53, offsetZ: 0.04, seed: 8.2,
        colorDark: [30, 82, 40], colorLight: [82, 162, 68], flattenBottom: 0.40
      })
    ]);
  }

  const entry = { trunkGeo, canopyGeo };
  forestGeoCache.set(biome, entry);
  return entry;
}

export function createInstancedForest(items = [], options = {}) {
  const biome = options.biome || 'broadleaf';
  const count = Math.max(0, items.length);
  const group = new THREE.Group();
  group.name = `forest-${biome}`;
  if (count === 0) {
    return { group, trunkMesh: null, canopyMesh: null, update: () => {} };
  }

  const { trunkGeo, canopyGeo } = getBiomeForestGeometries(biome);
  const trunkMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.92,
    metalness: 0.0,
    depthWrite: true
  });
  const canopyMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.86,
    metalness: 0.0,
    side: THREE.DoubleSide,
    depthWrite: true
  });

  const trunkMesh = new THREE.InstancedMesh(trunkGeo, trunkMat, count);
  const canopyMesh = new THREE.InstancedMesh(canopyGeo, canopyMat, count);
  trunkMesh.frustumCulled = false;
  canopyMesh.frustumCulled = false;
  group.add(trunkMesh, canopyMesh);

  const dummy = new THREE.Object3D();
  const cTmp = new THREE.Color();

  const applyTransforms = (heightFn, filterFn, colorFn) => {
    for (let i = 0; i < count; i += 1) {
      const it = items[i];
      const baseH = typeof heightFn === 'function' ? heightFn(it.x, it.z) : (it.y ?? 0);
      const visible = typeof filterFn === 'function' ? Boolean(filterFn(it, baseH, i)) : true;
      const sc = visible ? (it.scale ?? 0.48) : 0.0001;
      // Upright along +Y with gentle natural lean (never perpendicular to steep slopes)
      const yaw = it.yaw ?? (hash2(it.x * 5.7 + i, it.z * 7.3) * Math.PI * 2);
      const leanMax = biome === 'palm' ? 0.12 : 0.08;
      const leanX = (hash2(it.x * 3.1, it.z * 9.1 + i) - 0.5) * 2 * leanMax;
      const leanZ = (hash2(it.x * 8.3 + i, it.z * 2.7) - 0.5) * 2 * leanMax;

      dummy.position.set(it.x, baseH - 0.04, it.z);
      dummy.rotation.set(leanX, yaw, leanZ);
      dummy.scale.set(sc, sc * (it.scaleYMult ?? 1.0), sc);
      dummy.updateMatrix();
      trunkMesh.setMatrixAt(i, dummy.matrix);
      canopyMesh.setMatrixAt(i, dummy.matrix);

      const tintHex = typeof colorFn === 'function'
        ? colorFn(it, baseH, i)
        : (it.color ?? 0xffffff);
      cTmp.setHex(tintHex);
      canopyMesh.setColorAt(i, cTmp);
    }
    trunkMesh.instanceMatrix.needsUpdate = true;
    canopyMesh.instanceMatrix.needsUpdate = true;
    if (canopyMesh.instanceColor) canopyMesh.instanceColor.needsUpdate = true;
  };

  applyTransforms(options.heightFn, options.filterFn, options.colorFn);

  return {
    group,
    trunkMesh,
    canopyMesh,
    update: (heightFn, filterFn, colorFn) => applyTransforms(heightFn, filterFn, colorFn)
  };
}
