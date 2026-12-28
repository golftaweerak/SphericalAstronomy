/**
 * Aurora Real-World Engine — Shared Precision Physics Lab Core
 * Zero-Build ES Module — Reusable across all GGieSimulations physics 3D labs.
 *
 * Guarantees:
 *   1. True Retina 1:1 DPR WebGL2 compositing (zero double-scaling / zero blur)
 *   2. ACESFilmicToneMapping (exposure 1.12) + sRGB + max Anisotropy mipmaps
 *   3. Real-time PCFSoftShadowMap (1024x1024) onto a Matte Dark Slate Lab Bench
 *   4. In-memory PMREMGenerator Studio Softbox EnvMap (zero external HDR)
 *   5. Reusable precision parts: Dynamic Helical Coil (round wire when compressed),
 *      Digital Laser Photogate, Chamfered Brass Mass Stack, Slender 3D Vector Arrows
 *   6. Strict On-Demand rendering (zero internal rAF), graceful Node fallback
 */

import * as THREE from '../vendor/three.module.min.js';
import {
  getSharedWebGLRenderer,
  setSharedRendererSize,
  disposeSharedWebGLRenderer,
  isWebGLContextLost,
  onWebGLContextChange,
  clamp,
  DEG2RAD
} from './diorama-core.js?v=10';
import {
  computeExternalTangent2D,
  segmentIntersectsAABB2D,
  segmentIntersectsBox3D,
  assertClearanceEnvelope,
  resolveSupportType
} from './physics-solvers.js?v=10';

export {
  computeExternalTangent2D,
  segmentIntersectsAABB2D,
  segmentIntersectsBox3D,
  assertClearanceEnvelope,
  resolveSupportType
};

export const PHYSICS_VEC_COLORS = {
  velocity: 0x10b981,
  momentum: 0x38bdf8,
  force: 0xf97316,
  energy: 0xf59e0b
};

let studioEnvRT = null;
let studioEnvMap = null;
let maxAnisoCache = 1;
let configuredRenderer = null;
const procTexCache = {};
const sceneDisposers = new Set();
const _projTmp = new THREE.Vector3();

let contextListenerBound = false;
let webglUnavailable = false;
function ensureContextLossHook() {
  if (contextListenerBound) return;
  contextListenerBound = true;
  onWebGLContextChange((ev) => {
    if (ev === 'lost') {
      webglUnavailable = true;
      disposePhysicsLabCore();
      sceneDisposers.forEach((fn) => {
        try { fn(); } catch { /* ignore */ }
      });
    } else if (ev === 'restored') {
      webglUnavailable = false;
    }
  });
}

export function isPhysicsWebGLUnavailable() {
  return Boolean(webglUnavailable || isWebGLContextLost());
}

export function registerPhysicsSceneDisposer(fn) {
  if (typeof fn !== 'function') return () => {};
  ensureContextLossHook();
  sceneDisposers.add(fn);
  return () => { sceneDisposers.delete(fn); };
}

export function isEmbeddedFrame() {
  if (typeof window === 'undefined') return false;
  let embedded = false;
  try { embedded = window.self !== window.top; } catch { embedded = true; }
  if (typeof document !== 'undefined' && document.documentElement?.classList?.contains('gg-embed-mode')) {
    embedded = true;
  }
  return embedded;
}

export function isMobileOrEmbeddedGPU() {
  if (typeof window === 'undefined') return false;
  const mobileTouch = (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0) && window.innerWidth <= 900;
  return isEmbeddedFrame() || mobileTouch;
}

export function canUsePhysicsWebGL() {
  return typeof document !== 'undefined' && typeof window !== 'undefined' && !isWebGLContextLost();
}

export function getPhysicsRenderer() {
  if (!canUsePhysicsWebGL()) return null;
  ensureContextLossHook();
  const renderer = getSharedWebGLRenderer();
  if (!renderer) {
    webglUnavailable = true;
    return null;
  }
  configurePhysicsRenderer(renderer);
  return renderer;
}

export function configurePhysicsRenderer(renderer) {
  if (!renderer || configuredRenderer === renderer) return;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  if (renderer.capabilities && typeof renderer.capabilities.getMaxAnisotropy === 'function') {
    maxAnisoCache = Math.max(1, renderer.capabilities.getMaxAnisotropy());
  }
  configuredRenderer = renderer;
}

export function getPhysicsStudioEnvMap(renderer) {
  if (studioEnvMap) return studioEnvMap;
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x131d33);

  const addPanel = (w, h, color, intensity, pos, rot) => {
    const geo = new THREE.PlaneGeometry(w, h);
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(color).multiplyScalar(intensity),
      side: THREE.DoubleSide
    });
    const m = new THREE.Mesh(geo, mat);
    m.position.set(pos[0], pos[1], pos[2]);
    m.rotation.set(rot[0], rot[1], rot[2]);
    envScene.add(m);
  };

  addPanel(16, 10, 0xffffff, 2.45, [0, 7.5, 0], [Math.PI / 2, 0, 0]);
  addPanel(10, 6, 0x93c5fd, 1.65, [-8.5, 2.8, 2.0], [0, Math.PI / 2, 0]);
  addPanel(10, 6, 0xfde68a, 1.50, [8.5, 3.2, 2.5], [0, -Math.PI / 2, 0]);
  addPanel(12, 6, 0xe0e7ff, 1.25, [0, 2.2, 8.5], [0, Math.PI, 0]);
  addPanel(12, 6, 0x38bdf8, 1.00, [0, 3.2, -8.5], [0, 0, 0]);
  addPanel(20, 20, 0x1e293b, 0.72, [0, -6, 0], [-Math.PI / 2, 0, 0]);

  studioEnvRT = pmrem.fromScene(envScene, 0.032);
  studioEnvMap = studioEnvRT.texture;
  envScene.traverse((obj) => {
    if (obj.geometry) obj.geometry.dispose();
    if (obj.material) obj.material.dispose();
  });
  pmrem.dispose();
  return studioEnvMap;
}

export function applyCrispTextureSampling(tex, renderer = null, { repeatX = 1, repeatY = 1, srgb = true } = {}) {
  if (!tex) return tex;
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  const aniso = renderer?.capabilities?.getMaxAnisotropy?.() ?? maxAnisoCache;
  tex.anisotropy = Math.max(1, aniso);
  if (repeatX !== 1 || repeatY !== 1) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
  }
  tex.needsUpdate = true;
  return tex;
}

/**
 * True Retina 1:1 DPR WebGL2 compositor.
 * Renders directly at physical pixel dimensions (rw * dpr × rh * dpr)
 * and blits 1:1 onto the 2D canvas without browser rescaling blur.
 */
/**
 * Blits a WebGL canvas onto a 2D canvas, preserving full rect coverage even when
 * the 2D canvas DPR (e.g. 2 or 3 on smartphones) differs from WebGL renderDpr (e.g. 1.5).
 */
export function blitWebGLToCanvas(ctx, dom, rect, renderDpr) {
  const rx = Math.round(rect.x);
  const ry = Math.round(rect.y);
  const rw = Math.max(1, Math.round(rect.w));
  const rh = Math.max(1, Math.round(rect.h));
  const tx = typeof ctx.getTransform === 'function' ? ctx.getTransform() : null;
  const canvasDprX = (tx && tx.a > 0) ? tx.a : renderDpr;
  const canvasDprY = (tx && tx.d > 0) ? tx.d : renderDpr;
  const exact1to1 = Math.abs(canvasDprX - renderDpr) < 0.01 && Math.abs(canvasDprY - renderDpr) < 0.01;

  ctx.save();
  if (exact1to1) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(
      dom, 0, 0, dom.width, dom.height,
      Math.round(rx * canvasDprX), Math.round(ry * canvasDprY),
      Math.max(1, Math.round(rw * canvasDprX)), Math.max(1, Math.round(rh * canvasDprY))
    );
  } else {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(dom, 0, 0, dom.width, dom.height, rx, ry, rw, rh);
  }
  ctx.restore();
}

export function compositeRetinaWebGL(ctx, renderer, scene, camera, rect, opts = {}) {
  if (!renderer || isWebGLContextLost()) {
    return { rendered: false, reason: 'context-lost' };
  }
  try {
    if (renderer.getContext?.()?.isContextLost?.()) {
      return { rendered: false, reason: 'context-lost' };
    }
  } catch {
    return { rendered: false, reason: 'context-lost' };
  }

  const dprCap = opts.dprCap ?? (isEmbeddedFrame() ? 1.5 : 2);
  const rawDpr = (typeof window !== 'undefined' ? window.devicePixelRatio : 1) || 1;
  const renderDpr = Math.max(1, Math.min(dprCap, rawDpr));
  const rw = Math.max(1, Math.round(rect.w));
  const rh = Math.max(1, Math.round(rect.h));

  const ok = setSharedRendererSize(rw, rh, renderDpr);
  if (!ok) return { rendered: false, reason: 'context-lost' };

  const dom = renderer.domElement;
  renderer.setClearColor(0x000000, 0);
  renderer.render(scene, camera);

  blitWebGLToCanvas(ctx, dom, rect, renderDpr);
  return { rendered: true };
}

export function createLabStudioLights(scene, { shadowSpan = 5.0, shadowSize = null } = {}) {
  const effShadow = shadowSize ?? (isMobileOrEmbeddedGPU() ? 512 : 1024);
  const hemi = new THREE.HemisphereLight(0xe0ecff, 0x1e293b, 0.88);
  scene.add(hemi);

  const key = new THREE.DirectionalLight(0xfff7ed, 2.05);
  key.position.set(4.5, 9.5, 5.5);
  key.castShadow = true;
  key.shadow.mapSize.set(effShadow, effShadow);
  key.shadow.camera.near = 1.0;
  key.shadow.camera.far = 24;
  key.shadow.camera.left = -shadowSpan;
  key.shadow.camera.right = shadowSpan;
  key.shadow.camera.top = shadowSpan;
  key.shadow.camera.bottom = -shadowSpan;
  key.shadow.bias = -0.0005;
  key.shadow.normalBias = 0.022;
  scene.add(key);

  const rim = new THREE.DirectionalLight(0x93c5fd, 1.05);
  rim.position.set(-6.0, 4.5, -5.0);
  scene.add(rim);

  return { hemi, key, rim };
}

function makeSlateBenchTexture(renderer) {
  if (procTexCache.slateBench) return procTexCache.slateBench;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = '#141c2b';
  g.fillRect(0, 0, 512, 512);
  // Subtle deterministic mineral grain
  for (let i = 0; i < 1600; i += 1) {
    const px = (i * 89) % 512;
    const py = (i * 193 + (i % 9) * 37) % 512;
    const v = 22 + (i % 14);
    g.fillStyle = `rgb(${v},${v + 7},${v + 16})`;
    g.fillRect(px, py, 2, 2);
  }
  // Precision machined optical breadboard dots
  g.strokeStyle = 'rgba(148, 163, 184, 0.08)';
  g.lineWidth = 1;
  for (let i = 0; i <= 8; i += 1) {
    const p = (i / 8) * 512;
    g.beginPath();
    g.moveTo(p, 0); g.lineTo(p, 512);
    g.moveTo(0, p); g.lineTo(512, p);
    g.stroke();
  }
  g.fillStyle = 'rgba(148, 163, 184, 0.14)';
  for (let x = 32; x < 512; x += 64) {
    for (let y = 32; y < 512; y += 64) {
      g.beginPath();
      g.arc(x, y, 2.2, 0, Math.PI * 2);
      g.fill();
    }
  }
  const tex = applyCrispTextureSampling(new THREE.CanvasTexture(c), renderer, { repeatX: 3, repeatY: 2 });
  procTexCache.slateBench = tex;
  return tex;
}

export function createLabBenchSurface(renderer, { width = 14, depth = 8.5, y = -0.78 } = {}) {
  const mat = new THREE.MeshStandardMaterial({
    map: makeSlateBenchTexture(renderer),
    color: 0xffffff,
    roughness: 0.80,
    metalness: 0.10
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, depth), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(0, y, 0);
  mesh.receiveShadow = true;
  return mesh;
}

export function setBenchTheme(mesh, isDark = true) {
  if (!mesh || !mesh.material) return;
  mesh.material.color.setHex(isDark ? 0xffffff : 0xdbe4ef);
  mesh.material.roughness = isDark ? 0.80 : 0.72;
}

export function makeHighResRulerTexture(renderer) {
  if (procTexCache.ruler2k) return procTexCache.ruler2k;
  const c = document.createElement('canvas');
  c.width = 2048;
  c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#263244';
  g.fillRect(0, 0, 2048, 256);
  g.fillStyle = '#3b4a61';
  g.fillRect(0, 0, 2048, 42);
  g.strokeStyle = '#e2e8f0';
  g.fillStyle = '#f8fafc';
  g.font = '700 44px monospace, "Sarabun", "Kanit", sans-serif';
  g.textAlign = 'center';
  for (let i = 0; i <= 100; i += 1) {
    const x = (i / 100) * 1984 + 32;
    const major = i % 10 === 0;
    const mid = i % 5 === 0;
    g.lineWidth = major ? 6 : (mid ? 4 : 2.5);
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x, major ? 112 : (mid ? 78 : 50));
    g.stroke();
    if (major && i > 0 && i < 100) {
      g.fillText(`${(i / 10 - 5).toFixed(0)}m`, x, 190);
    }
  }
  const tex = applyCrispTextureSampling(new THREE.CanvasTexture(c), renderer);
  procTexCache.ruler2k = tex;
  return tex;
}

export function makeCarbonWeaveTexture(renderer) {
  if (procTexCache.carbon) return procTexCache.carbon;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#141923';
  g.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y += 16) {
    for (let x = 0; x < 128; x += 16) {
      const alt = ((x + y) / 16) % 2 === 0;
      g.fillStyle = alt ? '#232c3d' : '#18202f';
      g.fillRect(x, y, 8, 8);
      g.fillRect(x + 8, y + 8, 8, 8);
      g.fillStyle = alt ? '#2c374c' : '#111620';
      g.fillRect(x + 8, y, 8, 8);
      g.fillRect(x, y + 8, 8, 8);
    }
  }
  const tex = applyCrispTextureSampling(new THREE.CanvasTexture(c), renderer, { repeatX: 3, repeatY: 2 });
  procTexCache.carbon = tex;
  return tex;
}

export function makeConcreteHazardTexture(renderer) {
  if (procTexCache.concrete) return procTexCache.concrete;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 1024;
  const g = c.getContext('2d');
  g.fillStyle = '#9aa3af';
  g.fillRect(0, 0, 512, 1024);
  for (let i = 0; i < 3200; i += 1) {
    const px = (i * 137) % 512;
    const py = (i * 293 + (i % 11) * 53) % 1024;
    const shade = 132 + ((i * 31) % 48);
    g.fillStyle = `rgb(${shade},${shade + 2},${shade + 4})`;
    g.fillRect(px, py, 2 + (i % 3), 2 + (i % 2));
  }
  g.save();
  g.beginPath();
  g.rect(0, 770, 512, 148);
  g.clip();
  g.fillStyle = '#f59e0b';
  g.fillRect(0, 770, 512, 148);
  g.fillStyle = '#18181b';
  for (let x = -160; x < 680; x += 96) {
    g.beginPath();
    g.moveTo(x, 918);
    g.lineTo(x + 48, 918);
    g.lineTo(x + 112, 770);
    g.lineTo(x + 64, 770);
    g.closePath();
    g.fill();
  }
  g.restore();
  const tex = applyCrispTextureSampling(new THREE.CanvasTexture(c), renderer);
  procTexCache.concrete = tex;
  return tex;
}

export function makeWoodTexture(renderer) {
  if (procTexCache.wood) return procTexCache.wood;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = '#8b5a2b';
  g.fillRect(0, 0, 512, 512);
  for (let y = 0; y < 512; y += 2) {
    const wave = Math.sin(y * 0.05) * 12 + Math.sin(y * 0.17) * 6;
    const shade = 130 + Math.round(wave + Math.sin(y * 0.02) * 18);
    g.fillStyle = `rgb(${Math.min(198, shade + 24)}, ${Math.min(136, Math.round(shade * 0.68))}, ${Math.round(shade * 0.34)})`;
    g.fillRect(0, y, 512, 2);
  }
  const tex = applyCrispTextureSampling(new THREE.CanvasTexture(c), renderer);
  procTexCache.wood = tex;
  return tex;
}

export function makeTableGridTexture(renderer, isDark = true) {
  const key = isDark ? 'tableD' : 'tableL';
  if (procTexCache[key]) return procTexCache[key];
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 1024;
  const g = c.getContext('2d');
  g.fillStyle = isDark ? '#0e2c28' : '#1b5e55';
  g.fillRect(0, 0, 1024, 1024);
  g.strokeStyle = isDark ? 'rgba(148, 224, 210, 0.16)' : 'rgba(226, 252, 245, 0.24)';
  g.lineWidth = 2;
  for (let i = 0; i <= 16; i += 1) {
    const p = (i / 16) * 1024;
    g.beginPath();
    g.moveTo(p, 0); g.lineTo(p, 1024);
    g.moveTo(0, p); g.lineTo(1024, p);
    g.stroke();
  }
  g.strokeStyle = 'rgba(248, 250, 252, 0.38)';
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(0, 512); g.lineTo(1024, 512);
  g.moveTo(512, 0); g.lineTo(512, 1024);
  g.stroke();
  const tex = applyCrispTextureSampling(new THREE.CanvasTexture(c), renderer);
  procTexCache[key] = tex;
  return tex;
}

export function makeBallTexture(renderer, hexBg, numStr) {
  const key = `ball_${numStr}`;
  if (procTexCache[key]) return procTexCache[key];
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = hexBg;
  g.fillRect(0, 0, 512, 256);
  g.fillStyle = 'rgba(255,255,255,0.16)';
  g.fillRect(0, 104, 512, 48);
  g.fillStyle = '#f8fafc';
  g.beginPath();
  g.arc(256, 128, 48, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#0f172a';
  g.font = '700 60px "Sarabun", "Kanit", sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(numStr, 256, 130);
  const tex = applyCrispTextureSampling(new THREE.CanvasTexture(c), renderer);
  procTexCache[key] = tex;
  return tex;
}

export function makeProtractorTexture(renderer) {
  if (procTexCache.protractor) return procTexCache.protractor;
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 512;
  const g = c.getContext('2d');
  g.clearRect(0, 0, 1024, 512);
  const cx = 512;
  const cy = 40;
  const r = 420;
  g.strokeStyle = 'rgba(226, 232, 240, 0.76)';
  g.lineWidth = 4.5;
  g.beginPath();
  g.arc(cx, cy, r, 0.08 * Math.PI, 0.92 * Math.PI);
  g.stroke();
  g.font = '700 28px monospace, "Sarabun", "Kanit", sans-serif';
  g.fillStyle = '#f1f5f9';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (let deg = -75; deg <= 75; deg += 5) {
    const rad = Math.PI * 0.5 - (deg * Math.PI) / 180;
    const major = deg % 15 === 0;
    const inner = r - (major ? 28 : 16);
    g.lineWidth = major ? 4.5 : 2.5;
    g.beginPath();
    g.moveTo(cx + Math.cos(rad) * inner, cy + Math.sin(rad) * inner);
    g.lineTo(cx + Math.cos(rad) * r, cy + Math.sin(rad) * r);
    g.stroke();
    if (major) {
      const labelR = r + 32;
      const lx = cx + Math.cos(rad) * labelR;
      const ly = cy + Math.sin(rad) * labelR;
      g.lineJoin = 'round';
      g.lineWidth = 6;
      g.strokeStyle = 'rgba(6, 11, 25, 0.85)';
      g.strokeText(`${deg}°`, lx, ly);
      g.fillStyle = deg === 0 ? '#fef08a' : '#f1f5f9';
      g.fillText(`${deg}°`, lx, ly);
    }
  }
  const tex = applyCrispTextureSampling(new THREE.CanvasTexture(c), renderer);
  procTexCache.protractor = tex;
  return tex;
}

/**
 * Dynamic Helical Coil Mesh: keeps circular steel wire cross-section intact
 * when compressed by recomputing pitch vertices along the x-axis (zero squashing!).
 */
export function createDynamicHelicalCoil({
  coils = 6,
  radius = 0.13,
  wireRadius = 0.025,
  length = 0.68,
  radialSegs = 8,
  tubularSteps = 76,
  material
} = {}) {
  const ringCount = tubularSteps + 1;
  const vertCount = ringCount * (radialSegs + 1);
  const positions = new Float32Array(vertCount * 3);
  const indices = [];

  for (let i = 0; i < tubularSteps; i += 1) {
    for (let j = 0; j < radialSegs; j += 1) {
      const a = i * (radialSegs + 1) + j;
      const b = (i + 1) * (radialSegs + 1) + j;
      const c = (i + 1) * (radialSegs + 1) + (j + 1);
      const d = i * (radialSegs + 1) + (j + 1);
      indices.push(a, b, d, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setIndex(indices);

  const mesh = new THREE.Mesh(geo, material);
  mesh.castShadow = true;
  let lastLen = -1;

  const updateLength = (newLen) => {
    const L = Math.max(0.10, Number(newLen) || length);
    if (Math.abs(L - lastLen) < 0.002) return;
    lastLen = L;
    const pos = geo.attributes.position.array;
    let ptr = 0;
    for (let i = 0; i <= tubularSteps; i += 1) {
      const t = i / tubularSteps;
      const ang = t * coils * Math.PI * 2;
      const cosA = Math.cos(ang);
      const sinA = Math.sin(ang);
      const cx = t * L;
      const cy = cosA * radius;
      const cz = sinA * radius;

      // Radial outward normal (cosA, sinA) and orthogonal tangent along X
      for (let j = 0; j <= radialSegs; j += 1) {
        const phi = (j / radialSegs) * Math.PI * 2;
        const cosP = Math.cos(phi);
        const sinP = Math.sin(phi);
        // Keep tube cross-section round in (x, radial) plane
        pos[ptr++] = cx + sinP * wireRadius;
        pos[ptr++] = cy + cosA * cosP * wireRadius;
        pos[ptr++] = cz + sinA * cosP * wireRadius;
      }
    }
    geo.attributes.position.needsUpdate = true;
    geo.computeVertexNormals();
  };

  updateLength(length);
  return { mesh, updateLength };
}

/**
 * Digital Laser Photogate Arch with bright red trigger beam.
 */
export function createDigitalPhotogate({ x = 0, zSpan = 1.28, height = 1.18, yBase = 0, frameMat } = {}) {
  const grp = new THREE.Group();
  const postL = new THREE.Mesh(new THREE.BoxGeometry(0.065, height, 0.065), frameMat);
  postL.position.set(x, yBase + height * 0.5, -zSpan * 0.5);
  postL.castShadow = true;
  const postR = postL.clone();
  postR.position.z = zSpan * 0.5;
  const bar = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.075, zSpan + 0.065), frameMat);
  bar.position.set(x, yBase + height, 0);
  bar.castShadow = true;

  // Red laser beam between posts
  const beamMat = new THREE.MeshBasicMaterial({ color: 0xef4444, transparent: true, opacity: 0.42 });
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, zSpan - 0.06, 8), beamMat);
  beam.rotation.x = Math.PI / 2;
  beam.position.set(x, yBase + 0.34, 0);

  const ledMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
  const led = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.04, 0.14), ledMat);
  led.position.set(x, yBase + height + 0.055, 0);

  grp.add(postL, postR, bar, beam, led);

  return {
    group: grp,
    setTriggered(active) {
      beamMat.opacity = active ? 0.92 : 0.34;
      ledMat.color.setHex(active ? 0xef4444 : 0x38bdf8);
    }
  };
}

/**
 * Chamfered brushed brass mass stack (scales visually with glider mass).
 */
export function createBrassMassStack(material) {
  const grp = new THREE.Group();
  const disc1 = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.22, 0.09, 28), material);
  disc1.position.y = 0.045;
  disc1.castShadow = true;
  const disc2 = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.20, 0.08, 28), material);
  disc2.position.y = 0.13;
  disc2.castShadow = true;
  const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.05, 16), material);
  knob.position.y = 0.19;
  grp.add(disc1, disc2, knob);
  return grp;
}

export function createVectorArrow3D(colorHex, shaftRadius = 0.036, headRadius = 0.09, headLen = 0.24) {
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({
    color: colorHex,
    emissive: colorHex,
    emissiveIntensity: 0.32,
    metalness: 0.30,
    roughness: 0.25
  });
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(shaftRadius, shaftRadius, 1, 14), mat);
  shaft.rotation.z = -Math.PI / 2;
  shaft.position.x = 0.5;
  const head = new THREE.Mesh(new THREE.ConeGeometry(headRadius, headLen, 16), mat);
  head.rotation.z = -Math.PI / 2;
  head.position.x = 1.0 + headLen * 0.5;
  group.add(shaft, head);
  group.visible = false;
  group.userData = { shaft, head, headLen, mat };
  return group;
}

export function setArrow3D(arrow, origin, dirVec, length) {
  if (!arrow) return;
  if (!Number.isFinite(length) || length < 0.08) {
    arrow.visible = false;
    return;
  }
  const dx = dirVec[0];
  const dy = dirVec[1];
  const dz = dirVec[2];
  const dLen = Math.hypot(dx, dy, dz);
  if (dLen < 1e-5) {
    arrow.visible = false;
    return;
  }
  arrow.visible = true;
  arrow.position.set(origin[0], origin[1], origin[2]);
  const v = new THREE.Vector3(dx / dLen, dy / dLen, dz / dLen);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), v);
  arrow.quaternion.copy(q);

  const { shaft, head, headLen } = arrow.userData;
  const shaftLen = Math.max(0.06, length - headLen * 0.65);
  shaft.scale.set(1, shaftLen, 1);
  shaft.position.x = shaftLen * 0.5;
  head.position.x = shaftLen + headLen * 0.5;
}

export function positionOrbitCamera(camera, target, cam, baseDist, rect, targetAspect = 1.6) {
  const aspect = Math.max(0.35, rect.w / Math.max(1, rect.h));
  const aspectFit = aspect < targetAspect ? clamp(targetAspect / Math.max(0.56, aspect), 1.0, 2.25) : 1.0;
  const dist = (baseDist * aspectFit) / clamp(cam.zoom || 1.0, 0.55, 2.2);
  const yaw = (cam.yawDeg ?? -18) * DEG2RAD;
  const pitch = clamp(cam.pitchDeg ?? 18, 6, 78) * DEG2RAD;

  const cx = target[0] + dist * Math.cos(pitch) * Math.sin(yaw);
  const cy = target[1] + dist * Math.sin(pitch);
  const cz = target[2] + dist * Math.cos(pitch) * Math.cos(yaw);

  camera.aspect = aspect;
  camera.position.set(cx, cy, cz);
  camera.lookAt(target[0], target[1], target[2]);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
}

export function projectPoint(camera, rect, wx, wy, wz) {
  _projTmp.set(wx, wy, wz).project(camera);
  if (!Number.isFinite(_projTmp.x) || !Number.isFinite(_projTmp.y) || _projTmp.z > 1.05) return null;
  return {
    sx: rect.x + (_projTmp.x * 0.5 + 0.5) * rect.w,
    sy: rect.y + (-_projTmp.y * 0.5 + 0.5) * rect.h
  };
}

export function projectVec3D(camera, rect, origin3, dir3, worldLen, extra = {}) {
  if (!Number.isFinite(worldLen) || worldLen < 0.05) return null;
  const dLen = Math.hypot(dir3[0], dir3[1], dir3[2]);
  if (dLen < 1e-6) return null;
  const ux = dir3[0] / dLen;
  const uy = dir3[1] / dLen;
  const uz = dir3[2] / dLen;
  const p0 = projectPoint(camera, rect, origin3[0], origin3[1], origin3[2]);
  const p1 = projectPoint(camera, rect, origin3[0] + ux * worldLen, origin3[1] + uy * worldLen, origin3[2] + uz * worldLen);
  if (!p0 || !p1) return null;
  if (Math.hypot(p1.sx - p0.sx, p1.sy - p0.sy) < 8) return null;
  return { sx0: p0.sx, sy0: p0.sy, sx1: p1.sx, sy1: p1.sy, ...extra };
}

export function disposeThreeScene(scene) {
  if (!scene || typeof scene.traverse !== 'function') return;
  const sharedTexSet = new Set(Object.values(procTexCache).filter(Boolean));
  const disposeMat = (m) => {
    if (!m) return;
    for (const k of ['map', 'roughnessMap', 'metalnessMap', 'normalMap', 'emissiveMap', 'alphaMap']) {
      const tex = m[k];
      if (tex && !sharedTexSet.has(tex) && tex !== studioEnvMap) {
        try { tex.dispose?.(); } catch { /* ignore */ }
      }
    }
    try { m.dispose?.(); } catch { /* ignore */ }
  };
  scene.traverse((obj) => {
    if (obj.shadow?.map) {
      try { obj.shadow.map.dispose(); } catch { /* ignore */ }
      obj.shadow.map = null;
    }
    if (obj.geometry) {
      try { obj.geometry.dispose?.(); } catch { /* ignore */ }
    }
    if (Array.isArray(obj.material)) obj.material.forEach(disposeMat);
    else if (obj.material) disposeMat(obj.material);
    if (obj.isLight && typeof obj.dispose === 'function') {
      try { obj.dispose(); } catch { /* ignore */ }
    }
  });
  scene.environment = null;
}

export function disposePhysicsLabCore() {
  Object.values(procTexCache).forEach((t) => {
    try { t?.dispose?.(); } catch { /* ignore */ }
  });
  Object.keys(procTexCache).forEach((k) => { delete procTexCache[k]; });
  if (studioEnvRT) {
    try { studioEnvRT.dispose(); } catch { /* ignore */ }
    studioEnvRT = null;
  }
  studioEnvMap = null;
  configuredRenderer = null;
}

export function releasePhysicsWebGL() {
  disposePhysicsLabCore();
  disposeSharedWebGLRenderer();
}

// =========================================================================
// SHARED STATIC BACKDROP CACHE & DEFAULT LAYER VISIBILITY (ZERO-IDLE-GPU)
// =========================================================================
let cachedBackdrop = null;
let cachedBackdropKey = '';

export function drawStaticBackdrop(ctx, width, height, isDark = true) {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const key = `${w}x${h}:${isDark ? 'd' : 'l'}`;

  if (typeof document !== 'undefined' && (!cachedBackdrop || cachedBackdropKey !== key)) {
    const off = document.createElement('canvas');
    off.width = w;
    off.height = h;
    const octx = off.getContext('2d');
    if (octx) {
      paintBackdrop(octx, w, h, isDark);
      cachedBackdrop = off;
      cachedBackdropKey = key;
    }
  }
  if (cachedBackdrop && cachedBackdropKey === key) {
    ctx.drawImage(cachedBackdrop, 0, 0, w, h);
  } else {
    paintBackdrop(ctx, w, h, isDark);
  }
}

export function paintBackdrop(ctx, w, h, isDark = true) {
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  if (isDark) {
    bg.addColorStop(0, '#070e1f');
    bg.addColorStop(0.54, '#0c1830');
    bg.addColorStop(1, '#101c33');
  } else {
    bg.addColorStop(0, '#eef3fa');
    bg.addColorStop(0.58, '#e3ebf7');
    bg.addColorStop(1, '#d3dfef');
  }
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  const glow = ctx.createRadialGradient(w * 0.5, h * 0.42, 10, w * 0.5, h * 0.42, Math.max(w, h) * 0.65);
  if (isDark) {
    glow.addColorStop(0, 'rgba(99, 102, 241, 0.14)');
    glow.addColorStop(0.55, 'rgba(56, 189, 248, 0.05)');
    glow.addColorStop(1, 'rgba(6, 11, 25, 0)');
  } else {
    glow.addColorStop(0, 'rgba(255, 255, 255, 0.62)');
    glow.addColorStop(0.65, 'rgba(79, 70, 229, 0.04)');
    glow.addColorStop(1, 'rgba(203, 213, 225, 0)');
  }
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);
}

export function getDefaultPhysicsLayers(width = 1280, height = 800, extra = {}) {
  const isCompactPortrait = width <= 640 && height > width;
  return {
    showVelocityVec: true,
    showForceVec: true,
    showSecondaryLabels: !isCompactPortrait,
    showMechBar: width >= 1100,
    ...extra
  };
}

// =========================================================================
// SHARED PBR MATERIAL PRESETS & PRECISION RAIL SCAFFOLD
// =========================================================================
export function createLabMaterials(renderer = null) {
  const alumTex = renderer ? makeSlateBenchTexture(renderer) : null;
  const alumMat = new THREE.MeshStandardMaterial({
    color: 0xd1dae6,
    metalness: 0.72,
    roughness: 0.28
  });
  const darkSteel = new THREE.MeshStandardMaterial({
    color: 0x334155,
    metalness: 0.64,
    roughness: 0.36
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xd9a13b,
    metalness: 0.86,
    roughness: 0.24
  });
  const springMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    metalness: 0.90,
    roughness: 0.22
  });
  return { alumMat, darkSteel, brassMat, springMat, alumTex };
}

export function createLabRailScaffold(renderer, { length = 6.2, width = 0.56, yTop = 0, legXs = [-2.5, 0, 2.5], legHeight = 0.30, rulerLength = null } = {}) {
  const group = new THREE.Group();
  const { alumMat, darkSteel } = createLabMaterials(renderer);

  const rail = new THREE.Mesh(new THREE.BoxGeometry(length, 0.14, width), alumMat);
  rail.position.set(0, yTop - 0.07, 0);
  rail.castShadow = true;
  rail.receiveShadow = true;
  group.add(rail);

  const rulerLen = rulerLength ?? Math.max(1, length - 0.2);
  const rulerTex = makeHighResRulerTexture(renderer);
  const rulerMat = new THREE.MeshStandardMaterial({ map: rulerTex, roughness: 0.45, metalness: 0.12 });
  const ruler = new THREE.Mesh(new THREE.PlaneGeometry(rulerLen, 0.105), rulerMat);
  ruler.position.set(0, yTop - 0.07, width * 0.5 + 0.004);
  group.add(ruler);

  const legGeo = new THREE.BoxGeometry(0.18, legHeight, width * 0.92);
  const footGeo = new THREE.BoxGeometry(0.32, 0.045, width * 1.18);
  for (const lx of legXs) {
    const leg = new THREE.Mesh(legGeo, darkSteel);
    leg.position.set(lx, yTop - 0.14 - legHeight * 0.5, 0);
    leg.castShadow = true;
    leg.receiveShadow = true;
    group.add(leg);

    const foot = new THREE.Mesh(footGeo, darkSteel);
    foot.position.set(lx, yTop - 0.14 - legHeight + 0.022, 0);
    foot.receiveShadow = true;
    group.add(foot);
  }

  return group;
}

// =========================================================================
// REUSABLE MECHANICAL PRIMITIVES (SIMPLE MACHINES / STATICS / EQUILIBRIUM)
// =========================================================================
export function createCableWrapArcGeometry(cx, cy, r, aStart, aEnd, tubeRadius = 0.018, z = 0, segs = 24) {
  const pts = [];
  const steps = Math.max(6, Math.round(segs));
  for (let i = 0; i <= steps; i += 1) {
    const a = aStart + (aEnd - aStart) * (i / steps);
    pts.push(new THREE.Vector3(cx + Math.cos(a) * r, cy + Math.sin(a) * r, z));
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  return new THREE.TubeGeometry(curve, steps, tubeRadius, 8, false);
}

/**
 * Steel knife-edge fulcrum on a machined base plinth.
 * Origin at base bottom y = 0; hardened apex rod sits tangent at y = height.
 */
export function createKnifeEdgeFulcrum3D(renderer = null, {
  height = 0.72,
  baseWidth = 0.62,
  depth = 0.56,
  apexRadius = 0.020,
  steelMat = null,
  baseMat = null
} = {}) {
  const mats = (!steelMat || !baseMat) ? createLabMaterials(renderer) : null;
  const sMat = steelMat || mats.alumMat;
  const bMat = baseMat || mats.darkSteel;

  const group = new THREE.Group();
  const baseH = Math.min(0.11, height * 0.18);
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(baseWidth, baseH, depth + 0.10), bMat);
  plinth.position.set(0, baseH * 0.5, 0);
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  group.add(plinth);

  const triH = Math.max(0.12, height - baseH - apexRadius * 0.5);
  const halfW = baseWidth * 0.36;
  const shape = new THREE.Shape();
  shape.moveTo(-halfW, 0);
  shape.lineTo(halfW, 0);
  shape.lineTo(0, triH);
  shape.closePath();

  const extrudeDepth = Math.max(0.12, depth * 0.86);
  const wedgeGeo = new THREE.ExtrudeGeometry(shape, { depth: extrudeDepth, bevelEnabled: false });
  wedgeGeo.translate(0, baseH, -extrudeDepth * 0.5);
  const wedge = new THREE.Mesh(wedgeGeo, sMat);
  wedge.castShadow = true;
  wedge.receiveShadow = true;
  group.add(wedge);

  const apexRod = new THREE.Mesh(
    new THREE.CylinderGeometry(apexRadius, apexRadius, extrudeDepth + 0.04, 16),
    bMat
  );
  apexRod.rotation.x = Math.PI / 2;
  apexRod.position.set(0, height - apexRadius, 0);
  apexRod.castShadow = true;
  group.add(apexRod);

  return { group, apexY: height };
}

/**
 * Heavy pinned clevis hinge pedestal with twin U-yoke cheek plates & through-axle pin.
 * Required whenever a lever/beam reaction can pull downward (Ry <= 0), carry horizontal load,
 * or belong to Class 2 / Class 3. Base sits at y = 0; pin axis is at (0, height, 0).
 */
export function createPinnedClevisHinge3D(renderer = null, {
  height = 1.62,
  baseWidth = 0.62,
  depth = 0.56,
  beamDepth = 0.36,
  pinRadius = 0.042,
  steelMat = null,
  baseMat = null,
  brassMat = null
} = {}) {
  const mats = (!steelMat || !baseMat || !brassMat) ? createLabMaterials(renderer) : null;
  const sMat = steelMat || mats.alumMat;
  const bMat = baseMat || mats.darkSteel;
  const rMat = brassMat || mats.brassMat;

  const group = new THREE.Group();
  const baseH = 0.12;
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(baseWidth, baseH, depth + 0.12), bMat);
  plinth.position.set(0, baseH * 0.5, 0);
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  group.add(plinth);

  const cheekZ = beamDepth * 0.5 + 0.040;
  const colTop = height - 0.16;
  const colH = Math.max(0.20, colTop - baseH);
  const col = new THREE.Mesh(new THREE.BoxGeometry(0.22, colH, cheekZ * 2 + 0.06), bMat);
  col.position.set(0, baseH + colH * 0.5, 0);
  col.castShadow = true;
  col.receiveShadow = true;
  group.add(col);

  // Twin Clevis U-yoke cheek plates embracing the beam front and back
  const cheekH = 0.30;
  const cheekGeo = new THREE.BoxGeometry(0.20, cheekH, 0.036);
  const capGeo = new THREE.CylinderGeometry(0.10, 0.10, 0.036, 20);
  for (const signZ of [-1, 1]) {
    const z = signZ * cheekZ;
    const plate = new THREE.Mesh(cheekGeo, sMat);
    plate.position.set(0, height - cheekH * 0.5, z);
    plate.castShadow = true;
    const ear = new THREE.Mesh(capGeo, sMat);
    ear.rotation.x = Math.PI / 2;
    ear.position.set(0, height, z);
    ear.castShadow = true;
    group.add(plate, ear);
  }

  // Hardened steel through-axle pin + brass retaining cap nuts
  const pinLen = cheekZ * 2 + 0.11;
  const pin = new THREE.Mesh(new THREE.CylinderGeometry(pinRadius, pinRadius, pinLen, 18), rMat);
  pin.rotation.x = Math.PI / 2;
  pin.position.set(0, height, 0);
  pin.castShadow = true;
  group.add(pin);

  const nutGeo = new THREE.CylinderGeometry(pinRadius * 1.48, pinRadius * 1.48, 0.028, 6);
  for (const signZ of [-1, 1]) {
    const nut = new THREE.Mesh(nutGeo, bMat);
    nut.rotation.x = Math.PI / 2;
    nut.position.set(0, height, signZ * (cheekZ + 0.042));
    group.add(nut);
  }

  return { group, pivotY: height };
}

function makeGraduatedBeamTexture(renderer, maxMeters = 4.0) {
  const key = `gradBeam_${maxMeters}`;
  if (procTexCache[key]) return procTexCache[key];
  const c = document.createElement('canvas');
  c.width = 2048;
  c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#dce4ee';
  g.fillRect(0, 0, 2048, 256);
  g.fillStyle = '#b8c4d4';
  g.fillRect(0, 0, 2048, 36);
  g.fillRect(0, 220, 2048, 36);
  g.strokeStyle = '#0f172a';
  g.fillStyle = '#0f172a';
  g.font = '700 62px monospace, "Sarabun", "Kanit", sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const totalTicks = Math.round(maxMeters * 10);
  for (let i = 0; i <= totalTicks; i += 1) {
    const x = 44 + (i / totalTicks) * (2048 - 88);
    const major = i % 10 === 0;
    const mid = i % 5 === 0;
    g.lineWidth = major ? 7 : (mid ? 4.5 : 2.5);
    const tickH = major ? 82 : (mid ? 56 : 36);
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x, tickH);
    g.stroke();
    if (major) {
      g.fillText(`${(i / 10).toFixed(0)}`, x, 148);
    }
  }
  const tex = applyCrispTextureSampling(new THREE.CanvasTexture(c), renderer);
  procTexCache[key] = tex;
  return tex;
}

/**
 * Brushed aluminum graduated lever beam with metric ruler faces on both sides.
 */
export function createGraduatedBeam3D(renderer = null, {
  length = 4.0,
  height = 0.13,
  depth = 0.34,
  maxMeters = 4.0,
  alumMat = null
} = {}) {
  const mats = !alumMat ? createLabMaterials(renderer) : null;
  const aMat = alumMat || mats.alumMat;
  const capMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.72, roughness: 0.32 });

  const group = new THREE.Group();
  const beamMesh = new THREE.Mesh(new THREE.BoxGeometry(length, height, depth), aMat);
  beamMesh.castShadow = true;
  beamMesh.receiveShadow = true;
  group.add(beamMesh);

  if (typeof document !== 'undefined') {
    const tex = makeGraduatedBeamTexture(renderer, maxMeters);
    const faceMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.38, metalness: 0.18 });
    const faceGeo = new THREE.PlaneGeometry(length - 0.04, height * 0.96);
    const front = new THREE.Mesh(faceGeo, faceMat);
    front.position.set(0, 0, depth * 0.5 + 0.002);
    const back = new THREE.Mesh(faceGeo, faceMat);
    back.rotation.y = Math.PI;
    back.position.set(0, 0, -depth * 0.5 - 0.002);
    group.add(front, back);
  }

  const capGeo = new THREE.BoxGeometry(0.05, height + 0.016, depth + 0.016);
  const capL = new THREE.Mesh(capGeo, capMat);
  capL.position.set(-length * 0.5 - 0.015, 0, 0);
  const capR = new THREE.Mesh(capGeo, capMat);
  capR.position.set(length * 0.5 + 0.015, 0, 0);
  group.add(capL, capR);

  return { group, beamMesh, length, height, depth };
}

/**
 * Brass grooved pulley sheave with twin U-bracket cheek plates & eye hook.
 * Guarantees zero intersection between flanges, cheek plates, rope, and crossbar.
 */
export function createGroovedPulleyBlock3D(renderer = null, {
  radius = 0.24,
  width = 0.14,
  bracketSide = 'top',
  hasHook = true,
  brassMat = null,
  steelMat = null
} = {}) {
  const mats = (!brassMat || !steelMat) ? createLabMaterials(renderer) : null;
  const bMat = brassMat || mats.brassMat;
  const sMat = steelMat || mats.darkSteel;

  const group = new THREE.Group();
  const sheaveGroup = new THREE.Group();

  const innerR = Math.max(0.04, radius - 0.016);
  const core = new THREE.Mesh(new THREE.CylinderGeometry(innerR, innerR, width, 32), bMat);
  core.rotation.x = Math.PI / 2;
  core.castShadow = true;

  const flangeR = radius + 0.026;
  const flangeGeo = new THREE.CylinderGeometry(flangeR, flangeR, 0.020, 32);
  const flL = new THREE.Mesh(flangeGeo, bMat);
  flL.rotation.x = Math.PI / 2;
  flL.position.z = -width * 0.5;
  const flR = new THREE.Mesh(flangeGeo, bMat);
  flR.rotation.x = Math.PI / 2;
  flR.position.z = width * 0.5;

  // Contrast spoke bar so pulley rotation is unmistakably visible
  const spoke = new THREE.Mesh(new THREE.BoxGeometry(innerR * 1.65, 0.028, width + 0.046), sMat);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.048, width + 0.056, 16), sMat);
  hub.rotation.x = Math.PI / 2;
  sheaveGroup.add(core, flL, flR, spoke, hub);
  group.add(sheaveGroup);

  const cheekZ = width * 0.5 + 0.042;
  const cheekThickness = 0.026;
  const cheekClear = radius + 0.095;
  const hookOffset = cheekClear + 0.068;

  const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, cheekZ * 2 + 0.05, 14), sMat);
  axle.rotation.x = Math.PI / 2;
  group.add(axle);

  const addBracketSide = (sign) => {
    const barY = sign * cheekClear;
    const strapH = cheekClear + 0.03;
    const strapGeo = new THREE.BoxGeometry(0.09, strapH, cheekThickness);
    const strapL = new THREE.Mesh(strapGeo, sMat);
    strapL.position.set(0, sign * (strapH * 0.5 - 0.015), -cheekZ);
    strapL.castShadow = true;
    const strapR = strapL.clone();
    strapR.position.z = cheekZ;

    const cross = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.038, cheekZ * 2 + cheekThickness), sMat);
    cross.position.set(0, barY, 0);
    cross.castShadow = true;
    group.add(strapL, strapR, cross);

    if (hasHook) {
      const eye = new THREE.Mesh(new THREE.TorusGeometry(0.052, 0.015, 10, 18), sMat);
      eye.position.set(0, sign * hookOffset, 0);
      eye.castShadow = true;
      group.add(eye);
    }
  };

  if (bracketSide === 'top' || bracketSide === 'both') addBracketSide(1);
  if (bracketSide === 'bottom' || bracketSide === 'both') addBracketSide(-1);

  return { group, sheaveGroup, radius, hookOffset };
}

/**
 * 3D Trapezoidal Acme Screw Thread Shaft (procedural helical ridge BufferGeometry).
 * Oriented vertically along Y from y = 0 to y = length.
 */
export function createAcmeScrewThread3D(renderer = null, {
  coreRadius = 0.13,
  threadDepth = 0.038,
  pitch = 0.11,
  length = 1.65,
  turns = null,
  radialSegs = 28,
  steelMat = null
} = {}) {
  const mats = !steelMat ? createLabMaterials(renderer) : null;
  const sMat = steelMat || mats.alumMat;
  const threadMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    metalness: 0.88,
    roughness: 0.22
  });

  const group = new THREE.Group();
  const outerRadius = coreRadius + threadDepth;
  const effTurns = turns ?? Math.max(4, length / Math.max(0.04, pitch));
  const effPitch = length / effTurns;

  const coreMesh = new THREE.Mesh(new THREE.CylinderGeometry(coreRadius, coreRadius, length, radialSegs), sMat);
  coreMesh.position.y = length * 0.5;
  coreMesh.castShadow = true;
  coreMesh.receiveShadow = true;
  group.add(coreMesh);

  // Build continuous trapezoidal Acme helical ribbon (4 profile vertices per step)
  const steps = Math.max(48, Math.round(effTurns * radialSegs));
  const halfRoot = effPitch * 0.30;
  const halfCrest = effPitch * 0.15;
  const profile = [
    [coreRadius - 0.004, -halfRoot],
    [outerRadius, -halfCrest],
    [outerRadius, halfCrest],
    [coreRadius - 0.004, halfRoot]
  ];
  const pCount = profile.length;
  const verts = new Float32Array((steps + 1) * pCount * 3);
  const indices = [];

  let ptr = 0;
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const ang = t * effTurns * Math.PI * 2;
    const cosA = Math.cos(ang);
    const sinA = Math.sin(ang);
    const baseY = t * (length - effPitch) + effPitch * 0.5;
    for (let j = 0; j < pCount; j += 1) {
      const r = profile[j][0];
      const dy = profile[j][1];
      verts[ptr++] = r * cosA;
      verts[ptr++] = baseY + dy;
      verts[ptr++] = r * sinA;
    }
  }
  for (let i = 0; i < steps; i += 1) {
    for (let j = 0; j < pCount - 1; j += 1) {
      const a = i * pCount + j;
      const b = (i + 1) * pCount + j;
      const c = (i + 1) * pCount + (j + 1);
      const d = i * pCount + (j + 1);
      indices.push(a, b, d, b, c, d);
    }
  }
  const threadGeo = new THREE.BufferGeometry();
  threadGeo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
  threadGeo.setIndex(indices);
  threadGeo.computeVertexNormals();

  const threadMesh = new THREE.Mesh(threadGeo, threadMat);
  threadMesh.castShadow = true;
  threadMesh.receiveShadow = true;
  group.add(threadMesh);

  return { group, coreMesh, threadMesh, coreRadius, outerRadius, pitch: effPitch, length };
}
