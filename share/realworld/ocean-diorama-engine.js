/**
 * Aurora Real-World Engine v3 — NASA SVS / NOAA Quality 3D Ocean Cutaway Dioramas (Three.js WebGL2)
 * ZERO PRIMITIVE TOYS Edition:
 *   - Multi-octave FBM & Ridged heightmap terrain with closed cutaway skirts (NO ConeGeometry peaks, NO lollipop trees)
 *   - Soft radial-FBM procedural sprite billboard anvil Cb cloud + translucent rain veil curtain + 160 rain streaks
 *   - Subtle procedural water ripple texture on SST/upwelling wave surface
 *   - Slender translucent CatmullRomCurve3 circulation ribbons + sleek 4-face dart tips + glowing GPU flow particles
 * Shares the single WebGLRenderer owned by globe-engine.js (zero extra WebGL contexts).
 * Strict On-Demand rendering (zero internal rAF), zero roundRect, zero Emoji, graceful Node fallback.
 */

import * as THREE from '../vendor/three.module.min.js';
import { getSharedWebGLRenderer, setSharedRendererSize } from './globe-engine.js?v=10';

const DEG2RAD = Math.PI / 180;

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function lerp(a, b, t) {
  return a + (b - a) * clamp(t, 0, 1);
}

function smoothstep(e0, e1, x) {
  const t = clamp((x - e0) / (e1 - e0 || 1e-6), 0, 1);
  return t * t * (3 - 2 * t);
}

function lerpColorHex(c1, c2, t, out = new THREE.Color()) {
  const k = clamp(t, 0, 1);
  out.setRGB(
    lerp(c1[0], c2[0], k) / 255,
    lerp(c1[1], c2[1], k) / 255,
    lerp(c1[2], c2[2], k) / 255
  );
  return out;
}

// =========================================================================
// DETERMINISTIC 2D VALUE NOISE, FBM & RIDGED FBM
// =========================================================================
function hash2(ix, iy) {
  const s = Math.sin(ix * 127.1 + iy * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function noise2D(x, y) {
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

function fbm2D(x, y, octaves = 5) {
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

function ridgeFbm2D(x, y, octaves = 5) {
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
// CACHED PROCEDURAL TEXTURES (CLOUD PUFF, GLOW DOT, RAIN VEIL, WATER RIPPLE)
// =========================================================================
const texCache = {
  cloudPuff: null,
  glowDot: null,
  rainVeil: null,
  waterRipple: null
};

function getCloudPuffTexture() {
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
      const n = fbm2D(dx * 2.4 + 4.1, dy * 2.4 + 7.3, 4);
      const edge = 1.0 - smoothstep(0.28, 0.98, r + (0.45 - n) * 0.38);
      const shade = clamp(0.86 + (n - 0.5) * 0.28 - dy * 0.14, 0.55, 1.0);
      const idx = (y * size + x) * 4;
      d[idx] = Math.round(255 * shade);
      d[idx + 1] = Math.round(255 * shade);
      d[idx + 2] = Math.round(255 * clamp(shade + 0.04, 0, 1));
      d[idx + 3] = Math.round(clamp(edge * 0.88, 0, 1) * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  texCache.cloudPuff = tex;
  return tex;
}

function getGlowDotTexture() {
  if (texCache.glowDot) return texCache.glowDot;
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 1, size / 2, size / 2, size / 2);
  g.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  g.addColorStop(0.35, 'rgba(255, 255, 255, 0.72)');
  g.addColorStop(0.75, 'rgba(255, 255, 255, 0.16)');
  g.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  texCache.glowDot = tex;
  return tex;
}

function getRainVeilTexture() {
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
    const vFade = smoothstep(0.0, 0.18, v) * (1.0 - smoothstep(0.62, 1.0, v));
    for (let x = 0; x < w; x += 1) {
      const u = (x / (w - 1)) * 2.0 - 1.0;
      const hFade = 1.0 - smoothstep(0.18, 1.0, Math.abs(u));
      const streak = fbm2D(x * 0.22 + 2.0, y * 0.035 + 1.0, 3);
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

function getWaterRippleTexture() {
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
  tex.repeat.set(3.2, 1.8);
  tex.needsUpdate = true;
  texCache.waterRipple = tex;
  return tex;
}

// =========================================================================
// SLEEK 4-FACE DART TIP & TRANSLUCENT RIBBON HELPERS (ZERO CONE/PIPE TOYS)
// =========================================================================
let sharedDartGeo = null;
function getDartTipGeometry() {
  if (sharedDartGeo) return sharedDartGeo;
  // Streamlined 4-face arrowhead pointing along +Y, notched rear skirt for crisp vector look
  const positions = new Float32Array([
    // Top-right face
     0.0,  1.0,  0.0,    0.42, -0.36,  0.0,    0.0, -0.14,  0.22,
    // Top-left face
     0.0,  1.0,  0.0,    0.0, -0.14,  0.22,   -0.42, -0.36,  0.0,
    // Back-right face
     0.0,  1.0,  0.0,    0.0, -0.14, -0.22,    0.42, -0.36,  0.0,
    // Back-left face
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

function createSlenderVector(colorHex, shaftR = 0.015, headScale = 0.14) {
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
  const shaftGeo = new THREE.CylinderGeometry(shaftR * 0.72, shaftR, 1, 8);
  shaftGeo.translate(0, 0.5, 0);
  const shaft = new THREE.Mesh(shaftGeo, mat);
  const head = new THREE.Mesh(getDartTipGeometry(), mat);
  head.scale.setScalar(headScale);
  group.add(shaft, head);
  group.userData = { shaft, head, mat, headScale };
  return group;
}

function setSlenderVector(vecObj, ax, ay, az, bx, by, bz, colorHex = null) {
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

function createFlowRibbon(colorHex, radius = 0.016, opacity = 0.68) {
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
    opacity: Math.min(0.95, opacity + 0.24)
  });
  const tip = new THREE.Mesh(getDartTipGeometry(), tipMat);
  const group = new THREE.Group();
  group.add(mesh, tip);
  group.userData = { mesh, tip, mat, tipMat, radius, curve: null };
  return group;
}

function updateFlowRibbon(ribbon, points, colorHex = null, headScale = 0.14, segs = 36) {
  if (!points || points.length < 2) {
    ribbon.visible = false;
    return null;
  }
  ribbon.visible = true;
  const { mesh, tip, mat, tipMat, radius } = ribbon.userData;
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(p[0], p[1], p[2])));
  mesh.geometry?.dispose?.();
  mesh.geometry = new THREE.TubeGeometry(curve, segs, radius, 8, false);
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

// Streamlined custom diamond fish silhouette (NO ConeGeometry / sphere toys)
function createSleekFish(colorHex = 0xe0f2fe) {
  const pos = new Float32Array([
    // Left flank
     0.11,  0.0,   0.0,    0.0,  0.036,  0.018,  -0.08,  0.0,   0.0,
     0.11,  0.0,   0.0,   -0.08, 0.0,    0.0,     0.0,  -0.032, 0.018,
    // Right flank
     0.11,  0.0,   0.0,   -0.08, 0.0,    0.0,     0.0,   0.036, -0.018,
     0.11,  0.0,   0.0,    0.0, -0.032, -0.018,  -0.08,  0.0,    0.0,
    // Forked caudal fin
    -0.06,  0.0,   0.0,   -0.13, 0.036,  0.0,    -0.11,  0.0,    0.0,
    -0.06,  0.0,   0.0,   -0.11, 0.0,    0.0,    -0.13, -0.036,  0.0
  ]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({
    color: colorHex,
    emissive: 0x38bdf8,
    emissiveIntensity: 0.20,
    roughness: 0.26,
    metalness: 0.25,
    side: THREE.DoubleSide
  });
  return new THREE.Mesh(geo, mat);
}

// =========================================================================
// CONTINUOUS FBM HEIGHTMAP TERRAIN + CLOSED CUTAWAY SKIRT BUILDER
// =========================================================================
function buildHeightmapDiorama(x0, x1, z0, z1, segX, segZ, heightFn, bedY, colorFn) {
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

  const topMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.86,
    metalness: 0.03,
    flatShading: false
  });
  const topMesh = new THREE.Mesh(topGeo, topMat);
  group.add(topMesh);

  // Build 4 closed perimeter cutaway skirts down to bedY (geological strata coloring)
  const skirtPos = [];
  const skirtCol = [];
  const pushQuad = (ax, ay, az, bx, by, bz) => {
    const pushV = (vx, vy, vz, isTop) => {
      skirtPos.push(vx, vy, vz);
      const t = clamp((vy - bedY) / Math.max(0.2, 1.4), 0, 1);
      const strata = Math.sin(vy * 14.0 + vx * 0.8) * 0.03;
      const r = clamp((isTop ? 0.34 : 0.14) + t * 0.18 + strata, 0.08, 0.62);
      const g = clamp((isTop ? 0.33 : 0.16) + t * 0.14 + strata, 0.09, 0.56);
      const b = clamp((isTop ? 0.35 : 0.21) + t * 0.12 + strata, 0.12, 0.58);
      skirtCol.push(r, g, b);
    };
    pushV(ax, ay, az, true);
    pushV(ax, bedY, az, false);
    pushV(bx, by, bz, true);
    pushV(bx, by, bz, true);
    pushV(ax, bedY, az, false);
    pushV(bx, bedY, bz, false);
  };

  // Front edge (iz = segZ)
  for (let ix = 0; ix < segX; ix += 1) {
    const a = segZ * nx + ix;
    const b = a + 1;
    pushQuad(posArr[a * 3], heights[a], posArr[a * 3 + 2], posArr[b * 3], heights[b], posArr[b * 3 + 2]);
  }
  // Back edge (iz = 0)
  for (let ix = segX - 1; ix >= 0; ix -= 1) {
    const a = ix + 1;
    const b = ix;
    pushQuad(posArr[a * 3], heights[a], posArr[a * 3 + 2], posArr[b * 3], heights[b], posArr[b * 3 + 2]);
  }
  // Right edge (ix = segX)
  for (let iz = segZ - 1; iz >= 0; iz -= 1) {
    const a = (iz + 1) * nx + segX;
    const b = iz * nx + segX;
    pushQuad(posArr[a * 3], heights[a], posArr[a * 3 + 2], posArr[b * 3], heights[b], posArr[b * 3 + 2]);
  }
  // Left edge (ix = 0)
  for (let iz = 0; iz < segZ; iz += 1) {
    const a = iz * nx;
    const b = (iz + 1) * nx;
    pushQuad(posArr[a * 3], heights[a], posArr[a * 3 + 2], posArr[b * 3], heights[b], posArr[b * 3 + 2]);
  }

  const skirtGeo = new THREE.BufferGeometry();
  skirtGeo.setAttribute('position', new THREE.Float32BufferAttribute(skirtPos, 3));
  skirtGeo.setAttribute('color', new THREE.Float32BufferAttribute(skirtCol, 3));
  skirtGeo.computeVertexNormals();
  const skirtMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.92,
    metalness: 0.04,
    side: THREE.DoubleSide
  });
  group.add(new THREE.Mesh(skirtGeo, skirtMat));

  // Closed bottom slab plate
  const botGeo = new THREE.PlaneGeometry(x1 - x0, z1 - z0);
  botGeo.rotateX(Math.PI * 0.5);
  const botMesh = new THREE.Mesh(
    botGeo,
    new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.96, side: THREE.DoubleSide })
  );
  botMesh.position.set((x0 + x1) * 0.5, bedY, (z0 + z1) * 0.5);
  group.add(botMesh);

  return { group, topGeo, heights, posArr, nx, nz };
}

// =========================================================================
// VOLUMETRIC PROCEDURAL ANVIL Cb CLOUD (48 LAYERED THREE.Sprite BILLBOARDS)
// =========================================================================
function createSpriteAnvilCloud() {
  const group = new THREE.Group();
  const tex = getCloudPuffTexture();
  const sprites = [];

  const pushPuff = (lx, ly, lz, sx, sy, colHex, op) => {
    const mat = new THREE.SpriteMaterial({
      map: tex,
      color: colHex,
      transparent: true,
      opacity: op,
      depthWrite: false
    });
    const sp = new THREE.Sprite(mat);
    sp.position.set(lx, ly, lz);
    sp.scale.set(sx, sy, 1);
    group.add(sp);
    sprites.push(sp);
  };

  // 14 dark indigo-slate storm base sprites (flat base)
  for (let i = 0; i < 14; i += 1) {
    const u = ((i * 0.6180339887) % 1) - 0.5;
    const v = ((i * 0.7548776662) % 1) - 0.5;
    pushPuff(
      u * 1.15,
      0.06 + ((i % 3) * 0.04),
      v * 0.68,
      0.66 + (i % 4) * 0.09,
      0.32 + (i % 3) * 0.05,
      i % 2 === 0 ? 0x475569 : 0x334155,
      0.68
    );
  }
  // 16 convective mid-level towering core sprites
  for (let i = 0; i < 16; i += 1) {
    const hFrac = i / 15;
    const spread = lerp(0.55, 0.72, hFrac);
    const u = ((i * 0.4142135623) % 1) - 0.5;
    const v = ((i * 0.7320508075) % 1) - 0.5;
    pushPuff(
      u * spread,
      0.20 + hFrac * 0.42,
      v * 0.48,
      0.56 + (i % 3) * 0.10,
      0.42 + (i % 4) * 0.06,
      hFrac > 0.5 ? 0xe2e8f0 : 0x94a3b8,
      0.64
    );
  }
  // 18 sunlit cream-white flaring anvil top sprites
  for (let i = 0; i < 18; i += 1) {
    const ang = (i / 18) * Math.PI * 2;
    const rad = i < 6 ? 0.18 + (i % 3) * 0.14 : 0.48 + (i % 4) * 0.16;
    const ax = Math.cos(ang) * rad * 1.42;
    const az = Math.sin(ang) * rad * 0.78;
    const ay = 0.68 + (1.0 - clamp(rad / 1.0, 0, 1)) * 0.16 + ((i % 3) - 1) * 0.03;
    pushPuff(
      ax,
      ay,
      az,
      0.68 + (i % 4) * 0.11,
      0.34 + (i % 3) * 0.05,
      i % 3 === 0 ? 0xfffdf5 : 0xf8fafc,
      0.72
    );
  }

  // Soft translucent Rain Curtain (2 crossed vertical gradient veil planes)
  const veilTex = getRainVeilTexture();
  const veilMat = new THREE.MeshBasicMaterial({
    map: veilTex,
    transparent: true,
    opacity: 0.76,
    side: THREE.DoubleSide,
    depthWrite: false
  });
  const veilGeo = new THREE.PlaneGeometry(1.18, 0.72);
  const veilA = new THREE.Mesh(veilGeo, veilMat);
  veilA.position.set(0, -0.34, 0);
  const veilB = new THREE.Mesh(veilGeo, veilMat);
  veilB.position.set(0, -0.34, 0);
  veilB.rotation.y = Math.PI * 0.38;
  const veilGroup = new THREE.Group();
  veilGroup.add(veilA, veilB);

  return { cloudGroup: group, sprites, veilGroup, veilMat };
}

function projectWorldPt(x, y, z, camera, rect, tmp = new THREE.Vector3()) {
  tmp.set(x, y, z).project(camera);
  return {
    sx: rect.x + (tmp.x * 0.5 + 0.5) * rect.w,
    sy: rect.y + (-tmp.y * 0.5 + 0.5) * rect.h,
    visible: tmp.z >= -1 && tmp.z <= 1
  };
}

// =========================================================================
// 1. EKMAN COASTAL UPWELLING / DOWNWELLING 3D DIORAMA (72x48 FBM TERRAIN)
// =========================================================================
let ekState = null;

function initEkmanScene() {
  if (ekState) return ekState;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 1.5, 0.1, 45);

  const hemi = new THREE.HemisphereLight(0xe0f2fe, 0x0c4a6e, 1.0);
  const sun = new THREE.DirectionalLight(0xfff7ed, 1.48);
  sun.position.set(-4.5, 7.2, 4.5);
  const rim = new THREE.DirectionalLight(0x38bdf8, 0.48);
  rim.position.set(5.2, 2.8, -4.8);
  scene.add(hemi, sun, rim);

  const xMin = -2.35;
  const xMax = 2.35;
  const zMin = -1.35;
  const zMax = 1.35;
  const seaY = 0.28;
  const bedY = -1.16;
  const coastEdgeX = 1.12;
  const oceanW = coastEdgeX - xMin + 0.12;
  const oceanD = zMax - zMin;
  const oceanCx = xMin + oceanW * 0.5;

  // Continuous 72x48 FBM seabed -> continental slope -> sandy beach -> verdant coastal hills
  const ekHeightFn = (x, z) => {
    const t = smoothstep(0.18, 1.35, x);
    const nLow = fbm2D(x * 1.1 + 3.2, z * 1.1 + 1.8, 5);
    const nRidge = ridgeFbm2D(x * 1.65 + 7.1, z * 1.45 + 2.4, 4);
    if (x < 0.18) {
      return bedY + 0.04 + nLow * 0.12;
    }
    if (x < 1.18) {
      const shelf = smoothstep(0.18, 1.18, x);
      return lerp(bedY + 0.10, seaY + 0.04, Math.pow(shelf, 1.25)) + (nLow - 0.5) * 0.07;
    }
    const inland = smoothstep(1.18, 2.35, x);
    return seaY + 0.04 + inland * 0.52 + (nRidge - 0.28) * inland * 0.58 + (nLow - 0.5) * 0.14;
  };
  const ekColorFn = (_x, y, _z, slope, out) => {
    if (y < seaY - 0.06) {
      const d = smoothstep(bedY, seaY - 0.06, y);
      lerpColorHex([24, 38, 56], [82, 102, 120], d, out);
    } else if (y < seaY + 0.10) {
      lerpColorHex([198, 178, 130], [176, 152, 104], clamp(slope * 2.2, 0, 1), out);
    } else if (slope > 0.34 || y > seaY + 0.68) {
      lerpColorHex([100, 112, 118], [148, 163, 175], clamp((y - seaY - 0.35) * 1.5, 0, 1), out);
    } else {
      lerpColorHex([34, 118, 62], [72, 148, 74], clamp((y - seaY) * 1.8, 0, 1), out);
    }
  };
  const terrain = buildHeightmapDiorama(xMin, xMax, zMin, zMax, 72, 48, ekHeightFn, bedY, ekColorFn);
  scene.add(terrain.group);

  // Subtle ripple-textured animated ocean top surface
  const segX = 32;
  const segZ = 22;
  const topGeo = new THREE.PlaneGeometry(oceanW, oceanD, segX, segZ);
  topGeo.rotateX(-Math.PI * 0.5);
  topGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(topGeo.attributes.position.count * 3), 3));
  const rippleTex = getWaterRippleTexture();
  const topMat = new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.72,
    roughness: 0.18,
    metalness: 0.06,
    bumpMap: rippleTex,
    bumpScale: 0.024,
    side: THREE.DoubleSide
  });
  const topMesh = new THREE.Mesh(topGeo, topMat);
  topMesh.position.set(oceanCx, seaY, 0);
  scene.add(topMesh);

  // Translucent cutaway ocean volume box
  const volMat = new THREE.MeshStandardMaterial({
    color: 0x0369a1,
    transparent: true,
    opacity: 0.24,
    roughness: 0.32,
    depthWrite: false
  });
  const volMesh = new THREE.Mesh(new THREE.BoxGeometry(oceanW - 0.02, seaY - bedY - 0.08, oceanD - 0.02), volMat);
  volMesh.position.set(oceanCx, (seaY + bedY + 0.06) * 0.5, 0);
  scene.add(volMesh);

  // Subtle glass cutaway edge outline
  const rimLine = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(oceanW, seaY - bedY - 0.06, oceanD)),
    new THREE.LineBasicMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.28 })
  );
  rimLine.position.set(oceanCx, (seaY + bedY + 0.06) * 0.5, 0);
  scene.add(rimLine);

  // Sloped 3D Thermocline glowing plane + front bright edge ribbon
  const thermoGeo = new THREE.PlaneGeometry(oceanW - 0.06, oceanD - 0.06, 20, 6);
  thermoGeo.rotateX(-Math.PI * 0.5);
  const thermoMat = new THREE.MeshStandardMaterial({
    color: 0xfde047,
    emissive: 0xf59e0b,
    emissiveIntensity: 0.45,
    transparent: true,
    opacity: 0.46,
    side: THREE.DoubleSide,
    depthWrite: false
  });
  const thermoMesh = new THREE.Mesh(thermoGeo, thermoMat);
  thermoMesh.position.set(oceanCx, 0, 0);
  scene.add(thermoMesh);

  const thermoEdgeGeo = new THREE.BufferGeometry().setFromPoints(new Array(21).fill(0).map(() => new THREE.Vector3()));
  const thermoEdge = new THREE.Line(thermoEdgeGeo, new THREE.LineBasicMaterial({ color: 0xfef08a }));
  scene.add(thermoEdge);

  // Fine mast & Ekman spiral vectors (slender + custom dart tip)
  const mast = new THREE.Mesh(
    new THREE.CylinderGeometry(0.008, 0.008, 0.88, 6),
    new THREE.MeshBasicMaterial({ color: 0xe2e8f0, transparent: true, opacity: 0.38 })
  );
  mast.position.set(-0.62, seaY - 0.44, 0);
  scene.add(mast);

  const windVec = createSlenderVector(0xfacc15, 0.018, 0.14);
  const netVec = createSlenderVector(0x34d399, 0.018, 0.14);
  const vertRibbon = createFlowRibbon(0x38bdf8, 0.015, 0.72);
  const spiralVecs = [
    createSlenderVector(0x22d3ee, 0.024, 0.16),
    createSlenderVector(0x38bdf8, 0.021, 0.14),
    createSlenderVector(0x818cf8, 0.018, 0.125),
    createSlenderVector(0xc084fc, 0.015, 0.11)
  ];
  for (const sv of spiralVecs) {
    sv.userData.mat.emissiveIntensity = 0.62;
    sv.userData.mat.opacity = 0.96;
  }
  scene.add(windVec, netVec, vertRibbon, ...spiralVecs);

  const spiralTubeMat = new THREE.MeshBasicMaterial({
    color: 0xe0f2fe,
    transparent: true,
    opacity: 0.90,
    depthTest: true
  });
  const spiralTube = new THREE.Mesh(new THREE.BufferGeometry(), spiralTubeMat);
  scene.add(spiralTube);

  // Soft glowing nutrient/plankton plume (THREE.Points with glow sprite)
  const plumeN = 96;
  const plumeGeo = new THREE.BufferGeometry();
  plumeGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(plumeN * 3), 3));
  const plumeMat = new THREE.PointsMaterial({
    map: getGlowDotTexture(),
    color: 0x34d399,
    size: 0.14,
    transparent: true,
    opacity: 0.82,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  const plumePts = new THREE.Points(plumeGeo, plumeMat);
  scene.add(plumePts);

  // Streamlined fish school
  const fishes = [];
  for (let i = 0; i < 7; i += 1) {
    const f = createSleekFish(0xe0f2fe);
    scene.add(f);
    fishes.push(f);
  }

  ekState = {
    scene, camera, topGeo, topMat, rippleTex, thermoGeo, thermoEdge,
    windVec, netVec, vertRibbon, spiralVecs, spiralTube, lastSpiralKey: '',
    plumeGeo, plumeMat, plumePts, fishes,
    oceanW, oceanD, oceanCx, seaY, bedY, volMat, plumeN
  };
  return ekState;
}

export function renderEkmanDiorama3D(ctx, rect, ekman, cameraOpts = {}, timeSec = 0, opts = {}) {
  const renderer = getSharedWebGLRenderer();
  if (!renderer || typeof document === 'undefined') return { rendered: false };
  const s = initEkmanScene();
  const isDark = opts.isDark !== false;
  const dpr = Math.max(1, Math.min(2, opts.dpr || 1));
  const w = Math.max(64, Math.round(rect.w));
  const h = Math.max(64, Math.round(rect.h));
  setSharedRendererSize(w, h, dpr);

  s.volMat.color.setHex(isDark ? 0x0369a1 : 0x0284c7);
  s.volMat.opacity = isDark ? 0.24 : 0.20;

  const yawRad = (cameraOpts.yawDeg ?? -26) * DEG2RAD;
  const pitchRad = clamp(cameraOpts.pitchDeg ?? 24, 4, 78) * DEG2RAD;
  const aspect = w / h;
  const aspectFit = aspect < 1.48 ? clamp(1.48 / Math.max(0.72, aspect), 1.0, 1.55) : 1.0;
  const dist = (6.5 * aspectFit) / clamp(cameraOpts.zoom ?? 1.0, 0.68, 1.85);
  const targetY = -0.02;
  s.camera.aspect = aspect;
  s.camera.position.set(
    Math.sin(yawRad) * Math.cos(pitchRad) * dist,
    targetY + Math.sin(pitchRad) * dist,
    Math.cos(yawRad) * Math.cos(pitchRad) * dist
  );
  s.camera.lookAt(0.08, targetY, 0);
  s.camera.updateProjectionMatrix();
  s.camera.updateMatrixWorld(true);

  const isUp = ekman.regime === 'upwelling';
  const isNeutral = ekman.regime === 'neutral';
  const intensity = clamp(ekman.intensity ?? 0.6, 0, 1.3);
  const signedI = isNeutral ? 0 : (isUp ? intensity : -intensity);

  // Animate subtle water ripple UV offset
  s.rippleTex.offset.set(timeSec * 0.04, -timeSec * 0.025);

  const pos = s.topGeo.attributes.position;
  const col = s.topGeo.attributes.color;
  const cTmp = new THREE.Color();
  const cOffshore = isDark ? [12, 108, 168] : [14, 165, 233];
  const cBloom = [16, 185, 129];
  const cWarm = [249, 115, 22];
  for (let i = 0; i < pos.count; i += 1) {
    const lx = pos.getX(i);
    const lz = pos.getZ(i);
    const wave = Math.sin(lx * 3.1 + timeSec * 1.9) * 0.018 + Math.cos(lz * 2.6 - timeSec * 1.4) * 0.014;
    const tilt = -signedI * ((lx / s.oceanW) + 0.5) * 0.055;
    pos.setY(i, wave + tilt);

    const nearCoast = clamp((lx + s.oceanW * 0.5) / s.oceanW, 0, 1);
    const coastFactor = Math.pow(nearCoast, 2.2);
    if (isUp) {
      lerpColorHex(cOffshore, cBloom, coastFactor * (0.35 + intensity * 0.65), cTmp);
    } else if (!isNeutral) {
      lerpColorHex(cOffshore, cWarm, coastFactor * (0.28 + intensity * 0.45), cTmp);
    } else {
      lerpColorHex(cOffshore, [56, 189, 248], coastFactor * 0.25, cTmp);
    }
    col.setXYZ(i, cTmp.r, cTmp.g, cTmp.b);
  }
  pos.needsUpdate = true;
  col.needsUpdate = true;
  s.topGeo.computeVertexNormals();

  // Sloped 3D thermocline
  const tPos = s.thermoGeo.attributes.position;
  const thEdgePos = s.thermoEdge.geometry.attributes.position;
  const baseThY = -0.34;
  for (let i = 0; i < tPos.count; i += 1) {
    const lx = tPos.getX(i);
    const frac = clamp((lx / (s.oceanW - 0.06)) + 0.5, 0, 1);
    const y = clamp(baseThY + signedI * (frac - 0.35) * 0.56, s.bedY + 0.16, s.seaY - 0.06);
    tPos.setY(i, y);
  }
  tPos.needsUpdate = true;
  s.thermoGeo.computeVertexNormals();
  for (let k = 0; k <= 20; k += 1) {
    const frac = k / 20;
    const wx = s.oceanCx - (s.oceanW - 0.06) * 0.5 + frac * (s.oceanW - 0.06);
    const wy = clamp(baseThY + signedI * (frac - 0.35) * 0.56, s.bedY + 0.16, s.seaY - 0.06);
    thEdgePos.setXYZ(k, wx, wy, (s.oceanD - 0.06) * 0.5 + 0.01);
  }
  thEdgePos.needsUpdate = true;

  // Wind & Ekman spiral vectors
  const wRad = (ekman.windDirDeg ?? 0) * DEG2RAD;
  const wdx = Math.sin(wRad);
  const wdz = -Math.cos(wRad);
  const windLen = 0.78 + clamp(ekman.windSpeedMs ?? 10, 2, 20) * 0.04;
  const wMidX = -0.62;
  const wY = s.seaY + 0.50;
  setSlenderVector(
    s.windVec,
    wMidX - wdx * windLen * 0.45, wY, -wdz * windLen * 0.45,
    wMidX + wdx * windLen * 0.55, wY, wdz * windLen * 0.55
  );

  const hemiSign = Math.abs(ekman.latDeg ?? -15) < 2 ? 0 : ((ekman.latDeg ?? -15) > 0 ? 1 : -1);
  const mastX = -0.62;
  const wDir = ekman.windDirDeg ?? 0;
  for (let i = 0; i < 4; i += 1) {
    const depth = 0.08 + i * 0.22;
    const ang = (wDir + hemiSign * (45 + i * 45)) * DEG2RAD;
    const len = 0.88 * Math.exp(-i * 0.48);
    setSlenderVector(s.spiralVecs[i], mastX, s.seaY - depth, 0, mastX + Math.sin(ang) * len, s.seaY - depth, -Math.cos(ang) * len);
  }
  const spKey = `${Math.round(wDir)}:${hemiSign}`;
  if (s.lastSpiralKey !== spKey) {
    const spPts = [];
    for (let k = 0; k < 28; k += 1) {
      const f = k / 27;
      const depth = 0.08 + f * 0.68;
      const ang = (wDir + hemiSign * (45 + f * 135)) * DEG2RAD;
      const len = 0.88 * Math.exp(-f * 1.44);
      spPts.push(new THREE.Vector3(mastX + Math.sin(ang) * len, s.seaY - depth, -Math.cos(ang) * len));
    }
    const spCurve = new THREE.CatmullRomCurve3(spPts);
    s.spiralTube.geometry?.dispose?.();
    s.spiralTube.geometry = new THREE.TubeGeometry(spCurve, 44, 0.011, 8, false);
    s.lastSpiralKey = spKey;
  }

  const netAng = ((ekman.windDirDeg ?? 0) + hemiSign * 90) * DEG2RAD;
  const netLen = isNeutral ? 0.0 : 0.96;
  setSlenderVector(
    s.netVec,
    mastX, s.seaY + 0.07, 0,
    mastX + Math.sin(netAng) * netLen, s.seaY + 0.07, -Math.cos(netAng) * netLen,
    0x34d399
  );

  // Curved vertical upwelling/downwelling ribbon + glowing plume
  if (isNeutral) {
    s.vertRibbon.visible = false;
    s.plumePts.visible = false;
  } else if (isUp) {
    updateFlowRibbon(
      s.vertRibbon,
      [[-0.35, s.bedY + 0.22, 0.42], [0.22, s.bedY + 0.34, 0.42], [0.58, -0.35, 0.42], [0.45, s.seaY - 0.14, 0.42]],
      0x38bdf8, 0.14, 28
    );
    s.plumePts.visible = true;
    s.plumeMat.color.setHex(0x34d399);
    const pArr = s.plumeGeo.attributes.position.array;
    for (let i = 0; i < s.plumeN; i += 1) {
      const rise = ((i / s.plumeN) + timeSec * 0.18) % 1;
      const spreadX = (((i * 0.7548776662) % 1) - 0.5) * 0.92;
      const spreadZ = (((i * 0.6180339887) % 1) - 0.5) * 2.15;
      pArr[i * 3] = clamp(0.62 - rise * 0.56 + spreadX * 0.55, -1.8, 0.96);
      pArr[i * 3 + 1] = s.bedY + 0.18 + rise * (s.seaY - s.bedY - 0.24);
      pArr[i * 3 + 2] = spreadZ;
    }
    s.plumeGeo.attributes.position.needsUpdate = true;
  } else {
    updateFlowRibbon(
      s.vertRibbon,
      [[0.18, s.seaY - 0.08, 0.42], [0.56, -0.18, 0.42], [0.48, -0.68, 0.42], [0.08, s.bedY + 0.24, 0.42]],
      0xfb923c, 0.14, 28
    );
    s.plumePts.visible = true;
    s.plumeMat.color.setHex(0xfdba74);
    const pArr = s.plumeGeo.attributes.position.array;
    for (let i = 0; i < s.plumeN; i += 1) {
      const drop = ((i / s.plumeN) + timeSec * 0.18) % 1;
      const spreadX = (((i * 0.7548776662) % 1) - 0.5) * 0.64;
      const spreadZ = (((i * 0.6180339887) % 1) - 0.5) * 2.1;
      pArr[i * 3] = clamp(0.56 - drop * 0.28 + spreadX * 0.44, -1.5, 0.95);
      pArr[i * 3 + 1] = s.seaY - 0.08 - drop * (s.seaY - s.bedY - 0.28);
      pArr[i * 3 + 2] = spreadZ;
    }
    s.plumeGeo.attributes.position.needsUpdate = true;
  }

  const activeFish = isNeutral ? 1 : (isUp ? Math.max(2, Math.min(7, Math.round(2 + intensity * 4))) : 1);
  for (let i = 0; i < s.fishes.length; i += 1) {
    const f = s.fishes[i];
    f.visible = i < activeFish;
    if (f.visible) {
      const ph = timeSec * 0.9 + i * 1.1;
      f.position.set(
        isUp ? (0.36 - (i % 3) * 0.34 + Math.sin(ph) * 0.08) : (-0.12 - i * 0.22),
        s.seaY - 0.24 - (i % 2) * 0.18 + Math.cos(ph) * 0.03,
        -0.62 + (i * 0.24)
      );
      f.rotation.y = Math.sin(ph) * 0.18;
    }
  }

  renderer.render(s.scene, s.camera);
  ctx.drawImage(renderer.domElement, rect.x, rect.y, w, h);

  const tmp = new THREE.Vector3();
  const project3D = (x, y, z) => projectWorldPt(x, y, z, s.camera, rect, tmp);
  return {
    rendered: true,
    project3D,
    anchors: {
      wind: project3D(wMidX + wdx * 0.25, wY + 0.22, wdz * 0.25),
      netEkman: project3D(mastX + Math.sin(netAng) * 0.65, s.seaY + 0.20, -Math.cos(netAng) * 0.65),
      coast: project3D(1.80, s.seaY + 0.88, 0),
      thermocline: project3D(-1.35, baseThY, 1.35),
      verticalFlow: project3D(0.68, (s.seaY + s.bedY) * 0.45, 0.85)
    }
  };
}

// =========================================================================
// 2. PACIFIC ENSO 3D ORBITABLE DIORAMA (96x64 FBM + SPRITE Cb + RIBBONS)
// =========================================================================
let enState = null;

function initEnsoScene() {
  if (enState) return enState;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 1.5, 0.1, 50);

  const hemi = new THREE.HemisphereLight(0xe0f2fe, 0x0f172a, 1.02);
  const sun = new THREE.DirectionalLight(0xfff7ed, 1.52);
  sun.position.set(-3.4, 7.6, 5.4);
  const rim = new THREE.DirectionalLight(0x38bdf8, 0.50);
  rim.position.set(4.8, 2.8, -5.0);
  scene.add(hemi, sun, rim);

  const oceanW = 4.68;
  const oceanD = 2.34;
  const seaY = 0.08;
  const bedY = -1.08;
  const xMin = -3.45;
  const xMax = 3.45;
  const zMin = -oceanD * 0.5;
  const zMax = oceanD * 0.5;

  // Continuous 96x64 FBM heightmap: West Thailand/Indonesia -> deep Pacific trench -> East Peru & ridged snow-capped Andes
  const enHeightFn = (x, z) => {
    const nLow = fbm2D(x * 1.15 + 4.3, z * 1.2 + 2.1, 5);
    const nRidge = ridgeFbm2D(x * 1.9 + 1.7, z * 1.8 + 5.2, 5);

    if (x < -2.24) {
      // West: lush terraced Thailand / Maritime Continent archipelago hills
      const coast = smoothstep(-2.24, -2.62, x);
      const peak = (nRidge * 0.58 + nLow * 0.42);
      return lerp(bedY + 0.12, seaY + 0.24 + peak * 0.58, Math.pow(coast, 0.92));
    }
    if (x > 2.24) {
      // East: Peru coastal shelf -> dramatic ridged Andes cordillera
      const coast = smoothstep(2.24, 2.52, x);
      const cordillera = Math.exp(-Math.pow((x - 2.98) / 0.42, 2.0));
      const saddle = 0.65 + 0.35 * Math.sin(z * 2.1 + 0.4);
      const andesH = cordillera * (0.68 + nRidge * 1.05) * saddle + nLow * 0.22 * coast;
      return lerp(bedY + 0.10, seaY + 0.18 + andesH, Math.pow(coast, 0.85));
    }
    // Pacific Ocean abyssal floor + gentle mid-ocean ridges
    const wSlope = smoothstep(-1.75, -2.24, x);
    const eSlope = smoothstep(1.75, 2.24, x);
    const shelfRise = Math.max(wSlope, eSlope) * 0.42;
    return bedY + 0.04 + shelfRise + nLow * 0.10;
  };

  const enColorFn = (x, y, _z, slope, out, eb) => {
    if (y < seaY - 0.08) {
      const d = smoothstep(bedY, seaY - 0.08, y);
      lerpColorHex([16, 30, 50], [64, 86, 108], d, out);
      return;
    }
    if (x < 0) {
      // West: lush rainforest green (La Niña) -> dry savanna amber (El Niño)
      const lush = [26 + slope * 38, 128 - slope * 28, 56];
      const dry = [174 - slope * 18, 134 - slope * 24, 62];
      const sand = [194, 172, 122];
      const base = new THREE.Color();
      lerpColorHex(lush, dry, eb, base);
      if (y < seaY + 0.12) {
        lerpColorHex(sand, [base.r * 255, base.g * 255, base.b * 255], smoothstep(seaY, seaY + 0.12, y), out);
      } else {
        out.copy(base);
      }
      return;
    }
    // East: arid Peruvian coast -> steep dark rock Andes -> snow-capped peaks
    const elev = y - seaY;
    if (elev < 0.24) {
      lerpColorHex([182, 152, 108], [134, 114, 88], smoothstep(0.0, 0.24, elev), out);
    } else if (elev < 0.96) {
      lerpColorHex([112, 104, 98], [78, 82, 92], clamp(slope * 1.4, 0, 1), out);
    } else {
      const snowT = smoothstep(0.92, 1.18, elev - slope * 0.18);
      lerpColorHex([96, 102, 114], [242, 246, 252], snowT, out);
    }
  };

  const terrain = buildHeightmapDiorama(xMin, xMax, zMin, zMax, 96, 64, enHeightFn, bedY, (x, y, z, slope, out) => {
    enColorFn(x, y, z, slope, out, 0.0);
  });
  scene.add(terrain.group);

  // Cache vertex normals for fast West-terrain biome updates when ENSO phase changes
  const terrainNormAttr = terrain.topGeo.attributes.normal;
  const terrainColAttr = terrain.topGeo.attributes.color;

  // Dynamic SST Wave Surface with procedural water ripple texture
  const topGeo = new THREE.PlaneGeometry(oceanW, oceanD, 48, 20);
  topGeo.rotateX(-Math.PI * 0.5);
  topGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(topGeo.attributes.position.count * 3), 3));
  const rippleTex = getWaterRippleTexture();
  const topMat = new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.84,
    roughness: 0.18,
    metalness: 0.06,
    bumpMap: rippleTex,
    bumpScale: 0.024,
    side: THREE.DoubleSide
  });
  const topMesh = new THREE.Mesh(topGeo, topMat);
  topMesh.position.set(0, seaY, 0);
  scene.add(topMesh);

  // Translucent deep cold water cutaway box
  const volMesh = new THREE.Mesh(
    new THREE.BoxGeometry(oceanW - 0.04, seaY - bedY - 0.04, oceanD - 0.04),
    new THREE.MeshStandardMaterial({ color: 0x075985, transparent: true, opacity: 0.34, depthWrite: false })
  );
  volMesh.position.set(0, (seaY + bedY) * 0.5, 0);
  scene.add(volMesh);

  // Equator & Date Line 180° surface hairlines
  const eqLine = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-oceanW * 0.5, seaY + 0.04, 0), new THREE.Vector3(oceanW * 0.5, seaY + 0.04, 0)]),
    new THREE.LineBasicMaterial({ color: 0xf8fafc, transparent: true, opacity: 0.38 })
  );
  const dlLine = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, seaY + 0.04, -oceanD * 0.5), new THREE.Vector3(0, seaY + 0.04, oceanD * 0.5)]),
    new THREE.LineBasicMaterial({ color: 0xf8fafc, transparent: true, opacity: 0.38 })
  );
  scene.add(eqLine, dlLine);

  // Glowing 3D Thermocline Surface + Front Edge Ribbon
  const thermoGeo = new THREE.PlaneGeometry(oceanW - 0.06, oceanD - 0.06, 28, 6);
  thermoGeo.rotateX(-Math.PI * 0.5);
  const thermoMat = new THREE.MeshStandardMaterial({
    color: 0xfde047,
    emissive: 0xf59e0b,
    emissiveIntensity: 0.50,
    transparent: true,
    opacity: 0.52,
    side: THREE.DoubleSide,
    depthWrite: false
  });
  scene.add(new THREE.Mesh(thermoGeo, thermoMat));

  const thermoEdgeGeo = new THREE.BufferGeometry().setFromPoints(new Array(29).fill(0).map(() => new THREE.Vector3()));
  const thermoEdge = new THREE.Line(thermoEdgeGeo, new THREE.LineBasicMaterial({ color: 0xfef08a }));
  scene.add(thermoEdge);

  // Warm upper-ocean cutaway front curtain
  const wfSegs = 28;
  const warmFrontGeo = new THREE.BufferGeometry();
  warmFrontGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array((wfSegs + 1) * 2 * 3), 3));
  warmFrontGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array((wfSegs + 1) * 2 * 3), 3));
  const wfIdx = [];
  for (let i = 0; i < wfSegs; i += 1) {
    const a = i * 2;
    wfIdx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  warmFrontGeo.setIndex(wfIdx);
  scene.add(new THREE.Mesh(warmFrontGeo, new THREE.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.58,
    side: THREE.DoubleSide,
    depthWrite: false
  })));

  // Slender translucent CatmullRomCurve3 Walker Circulation ribbons (NO thick rigid pipes!)
  const tradeRib = createFlowRibbon(0x34d399, 0.017, 0.72);
  const tradeRib2 = createFlowRibbon(0xf97316, 0.015, 0.72);
  const upperRib = createFlowRibbon(0xfb923c, 0.015, 0.70);
  const upperRib2 = createFlowRibbon(0xfb923c, 0.014, 0.68);
  const riseRib = createFlowRibbon(0xf87171, 0.016, 0.74);
  const sinkRib = createFlowRibbon(0x60a5fa, 0.016, 0.72);
  const sinkRib2 = createFlowRibbon(0x60a5fa, 0.014, 0.66);
  const upwellRib = createFlowRibbon(0x7dd3fc, 0.016, 0.76);
  scene.add(tradeRib, tradeRib2, upperRib, upperRib2, riseRib, sinkRib, sinkRib2, upwellRib);

  // Animated glowing flow particles along Walker Circulation curves
  const flowN = 96;
  const flowGeo = new THREE.BufferGeometry();
  flowGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(flowN * 3), 3));
  flowGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(flowN * 3), 3));
  const flowPts = new THREE.Points(flowGeo, new THREE.PointsMaterial({
    map: getGlowDotTexture(),
    vertexColors: true,
    size: 0.14,
    transparent: true,
    opacity: 0.90,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  }));
  scene.add(flowPts);

  // 48 layered sprite anvil Cb cloud + translucent rain veil curtain + 160 rain streaks
  const { cloudGroup, veilGroup, veilMat } = createSpriteAnvilCloud();
  scene.add(cloudGroup, veilGroup);

  const rainN = 160;
  const rainGeo = new THREE.BufferGeometry();
  rainGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(rainN * 6), 3));
  const rainLines = new THREE.LineSegments(
    rainGeo,
    new THREE.LineBasicMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.64 })
  );
  scene.add(rainLines);

  // Peru coastal plankton glow plume + streamlined fish school
  const pPlumeN = 48;
  const pPlumeGeo = new THREE.BufferGeometry();
  pPlumeGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pPlumeN * 3), 3));
  const pPlumePts = new THREE.Points(pPlumeGeo, new THREE.PointsMaterial({
    map: getGlowDotTexture(),
    color: 0x34d399,
    size: 0.14,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  }));
  scene.add(pPlumePts);

  const fishes = [];
  for (let i = 0; i < 7; i += 1) {
    const f = createSleekFish(0xe0f2fe);
    scene.add(f);
    fishes.push(f);
  }

  enState = {
    scene, camera, terrain, terrainNormAttr, terrainColAttr, enColorFn, lastEb: -1,
    topGeo, rippleTex, thermoGeo, thermoEdge, warmFrontGeo,
    tradeRib, tradeRib2, upperRib, upperRib2, riseRib, sinkRib, sinkRib2, upwellRib,
    flowGeo, flowN, cloudGroup, veilGroup, veilMat,
    rainLines, rainGeo, rainN, pPlumeGeo, pPlumePts, pPlumeN, fishes,
    oceanW, oceanD, seaY, bedY, wfSegs
  };
  return enState;
}

export function renderEnsoDiorama3D(ctx, rect, enso, walker, cameraOpts = {}, timeSec = 0, opts = {}) {
  const renderer = getSharedWebGLRenderer();
  if (!renderer || typeof document === 'undefined') return { rendered: false };
  const s = initEnsoScene();
  const dpr = Math.max(1, Math.min(2, opts.dpr || 1));
  const w = Math.max(64, Math.round(rect.w));
  const h = Math.max(64, Math.round(rect.h));
  setSharedRendererSize(w, h, dpr);

  const yawRad = (cameraOpts.yawDeg ?? -14) * DEG2RAD;
  const pitchRad = clamp(cameraOpts.pitchDeg ?? 20, 2, 72) * DEG2RAD;
  const aspect = w / h;
  const aspectFit = aspect < 1.62 ? clamp(1.62 / Math.max(0.75, aspect), 1.0, 1.58) : 1.0;
  const dist = (8.3 * aspectFit) / clamp(cameraOpts.zoom ?? 1.0, 0.68, 1.85);
  const targetY = 0.24;
  s.camera.aspect = aspect;
  s.camera.position.set(
    Math.sin(yawRad) * Math.cos(pitchRad) * dist,
    targetY + Math.sin(pitchRad) * dist,
    Math.cos(yawRad) * Math.cos(pitchRad) * dist
  );
  s.camera.lookAt(0, targetY, 0);
  s.camera.updateProjectionMatrix();
  s.camera.updateMatrixWorld(true);

  const eb = walker.elNinoBlend ?? (enso.phase === 'el-nino' ? 1 : 0);
  const cTmp = new THREE.Color();

  // Re-tint West terrain (lush green La Niña <-> dry amber El Niño) only when eb moves noticeably
  if (Math.abs(eb - s.lastEb) > 0.02) {
    const posArr = s.terrain.posArr;
    for (let i = 0; i < s.terrain.heights.length; i += 1) {
      const x = posArr[i * 3];
      if (x >= 0) continue;
      const y = s.terrain.heights[i];
      const z = posArr[i * 3 + 2];
      const slope = clamp(1.0 - s.terrainNormAttr.getY(i), 0, 1);
      s.enColorFn(x, y, z, slope, cTmp, eb);
      s.terrainColAttr.setXYZ(i, cTmp.r, cTmp.g, cTmp.b);
    }
    s.terrainColAttr.needsUpdate = true;
    s.lastEb = eb;
  }

  // Animate subtle water ripple UV offset
  s.rippleTex.offset.set(-timeSec * 0.032, timeSec * 0.018);

  const tiltAmp = clamp((1 - enso.oniIndex * 0.45) * 0.08, -0.02, 0.12);
  const seaTopAtX = (x) => {
    const f = clamp((x + s.oceanW * 0.5) / s.oceanW, 0, 1);
    return s.seaY + lerp(tiltAmp, -tiltAmp * 0.4, f);
  };
  const pos = s.topGeo.attributes.position;
  const col = s.topGeo.attributes.color;
  for (let i = 0; i < pos.count; i += 1) {
    const lx = pos.getX(i);
    const lz = pos.getZ(i);
    const f = clamp((lx + s.oceanW * 0.5) / s.oceanW, 0, 1);
    const wave = Math.sin(lx * 2.5 + timeSec * 1.8) * 0.016 + Math.cos(lz * 2.8 - timeSec * 1.2) * 0.011;
    pos.setY(i, (seaTopAtX(lx) - s.seaY) + wave);

    const warmC = lerpColorHex([249, 115, 22], [14, 165, 233], eb);
    const midC = lerpColorHex([251, 146, 60], [234, 179, 8], eb);
    const eastC = lerpColorHex([3, 105, 161], [239, 68, 68], eb);
    if (f < 0.45) cTmp.copy(warmC).lerp(midC, f / 0.45);
    else cTmp.copy(midC).lerp(eastC, (f - 0.45) / 0.55);
    col.setXYZ(i, cTmp.r, cTmp.g, cTmp.b);
  }
  pos.needsUpdate = true;
  col.needsUpdate = true;
  s.topGeo.computeVertexNormals();

  // Sloped 3D thermocline & warm upper-layer front curtain
  const depthToY = (depthM, topY) => clamp(topY - (clamp(depthM, 0, 250) / 250) * (topY - s.bedY), s.bedY + 0.08, topY - 0.04);
  const sampleProfileDepth = (f) => {
    const prof = enso.profile;
    if (!prof || prof.length === 0) return 120;
    const idx = clamp(f * (prof.length - 1), 0, prof.length - 1);
    const i0 = Math.floor(idx);
    const i1 = Math.min(prof.length - 1, i0 + 1);
    return lerp(prof[i0].depthM, prof[i1].depthM, idx - i0);
  };

  const tPos = s.thermoGeo.attributes.position;
  for (let i = 0; i < tPos.count; i += 1) {
    const lx = tPos.getX(i);
    const f = clamp((lx + (s.oceanW - 0.06) * 0.5) / (s.oceanW - 0.06), 0, 1);
    tPos.setY(i, depthToY(sampleProfileDepth(f), seaTopAtX(lx)));
  }
  tPos.needsUpdate = true;
  s.thermoGeo.computeVertexNormals();

  const thEdge = s.thermoEdge.geometry.attributes.position;
  const wfPos = s.warmFrontGeo.attributes.position;
  const wfCol = s.warmFrontGeo.attributes.color;
  for (let i = 0; i <= s.wfSegs; i += 1) {
    const f = i / s.wfSegs;
    const lx = -s.oceanW * 0.5 + f * s.oceanW;
    const topY = seaTopAtX(lx);
    const thY = depthToY(sampleProfileDepth(f), topY);
    const zF = s.oceanD * 0.5 + 0.004;
    thEdge.setXYZ(i, lx, thY, zF + 0.008);
    wfPos.setXYZ(i * 2, lx, topY, zF);
    wfPos.setXYZ(i * 2 + 1, lx, thY, zF);
    const cTop = f < 0.5
      ? lerpColorHex([251, 146, 60], [56, 189, 248], eb)
      : lerpColorHex([14, 165, 233], [239, 68, 68], eb);
    wfCol.setXYZ(i * 2, cTop.r, cTop.g, cTop.b);
    wfCol.setXYZ(i * 2 + 1, cTop.r * 0.85, cTop.g * 0.72, cTop.b * 0.65);
  }
  thEdge.needsUpdate = true;
  wfPos.needsUpdate = true;
  wfCol.needsUpdate = true;

  // Walker Circulation slender curved CatmullRomCurve3 ribbons + soft sprite Cb cloud
  const isTwoCell = eb >= 0.5;
  const lowX = -s.oceanW * 0.5 + walker.lowFrac * s.oceanW;
  const highX = isTwoCell ? (-s.oceanW * 0.5 + 0.14 * s.oceanW) : (-s.oceanW * 0.5 + 0.86 * s.oceanW);
  const skyY = 1.62;
  const surfArrowY = s.seaY + 0.28;
  const cloudBaseY = 0.78;
  const cScale = clamp(0.80 + (walker.rainIntensity ?? 1.0) * 0.28, 0.80, 1.18);

  s.cloudGroup.position.set(lowX, cloudBaseY, 0);
  s.cloudGroup.scale.set(cScale, cScale, cScale);
  s.veilGroup.position.set(lowX, cloudBaseY, 0);
  s.veilGroup.scale.set(cScale, (cloudBaseY - s.seaY) / 0.72, cScale);
  s.veilMat.opacity = clamp(0.45 + (walker.rainIntensity ?? 0.9) * 0.42, 0.35, 0.86);

  const activeCurves = [];
  if (!isTwoCell) {
    const cT = updateFlowRibbon(s.tradeRib, [
      [highX - 0.18, surfArrowY, 0],
      [(highX + lowX) * 0.5, surfArrowY - 0.04, 0],
      [lowX + 0.26, surfArrowY + 0.04, 0]
    ], 0x34d399, 0.14);
    s.tradeRib2.visible = false;
    const cU = updateFlowRibbon(s.upperRib, [
      [lowX + 0.24, skyY - 0.04, 0],
      [(highX + lowX) * 0.5, skyY + 0.08, 0],
      [highX - 0.08, skyY - 0.05, 0]
    ], 0xfb923c, 0.13);
    s.upperRib2.visible = false;
    s.sinkRib2.visible = false;
    if (cT) activeCurves.push({ curve: cT, col: 0x6ee7b7 });
    if (cU) activeCurves.push({ curve: cU, col: 0xfdba74 });
  } else {
    const cT1 = updateFlowRibbon(s.tradeRib, [
      [highX + 0.14, surfArrowY, 0],
      [(highX + lowX) * 0.5, surfArrowY - 0.03, 0],
      [lowX - 0.28, surfArrowY + 0.03, 0]
    ], 0xf97316, 0.13);
    const cT2 = updateFlowRibbon(s.tradeRib2, [
      [s.oceanW * 0.44, surfArrowY, 0],
      [(s.oceanW * 0.44 + lowX) * 0.5, surfArrowY - 0.03, 0],
      [lowX + 0.28, surfArrowY + 0.03, 0]
    ], 0x34d399, 0.13);
    const cU1 = updateFlowRibbon(s.upperRib, [
      [lowX - 0.22, skyY - 0.02, 0],
      [(highX + lowX) * 0.5, skyY + 0.08, 0],
      [highX + 0.08, skyY - 0.04, 0]
    ], 0xfb923c, 0.12);
    const cU2 = updateFlowRibbon(s.upperRib2, [
      [lowX + 0.22, skyY - 0.02, 0],
      [(s.oceanW * 0.44 + lowX) * 0.5, skyY + 0.08, 0],
      [s.oceanW * 0.44 - 0.06, skyY - 0.04, 0]
    ], 0xfb923c, 0.12);
    const cS2 = updateFlowRibbon(s.sinkRib2, [
      [s.oceanW * 0.44, skyY - 0.06, 0.16],
      [s.oceanW * 0.44 + 0.04, (skyY + surfArrowY) * 0.5, 0.18],
      [s.oceanW * 0.44, surfArrowY + 0.08, 0.14]
    ], 0x60a5fa, 0.12);
    if (cT1) activeCurves.push({ curve: cT1, col: 0xfdba74 });
    if (cT2) activeCurves.push({ curve: cT2, col: 0x6ee7b7 });
    if (cU1) activeCurves.push({ curve: cU1, col: 0xfdba74 });
    if (cU2) activeCurves.push({ curve: cU2, col: 0xfdba74 });
    if (cS2) activeCurves.push({ curve: cS2, col: 0x93c5fd });
  }
  const cR = updateFlowRibbon(s.riseRib, [
    [lowX, surfArrowY + 0.04, 0.34],
    [lowX, (surfArrowY + cloudBaseY) * 0.5, 0.36],
    [lowX, cloudBaseY + 0.04, 0.32]
  ], 0xf87171, 0.13);
  const cS = updateFlowRibbon(s.sinkRib, [
    [highX, skyY - 0.06, 0.22],
    [highX + (isTwoCell ? -0.04 : 0.04), (skyY + surfArrowY) * 0.5, 0.24],
    [highX, surfArrowY + 0.10, 0.20]
  ], 0x60a5fa, 0.13);
  if (cR) activeCurves.push({ curve: cR, col: 0xfca5a5 });
  if (cS) activeCurves.push({ curve: cS, col: 0x93c5fd });

  // Stream animated glowing particles along the exact Walker CatmullRomCurve3 paths
  const fPos = s.flowGeo.attributes.position.array;
  const fCol = s.flowGeo.attributes.color.array;
  const spd = 0.22 + clamp(enso.tradeWindStrength ?? 1.0, 0.2, 1.8) * 0.16;
  const tmpPt = new THREE.Vector3();
  const cFlow = new THREE.Color();
  for (let i = 0; i < s.flowN; i += 1) {
    if (activeCurves.length === 0) break;
    const item = activeCurves[i % activeCurves.length];
    const u = ((i / s.flowN) * 3.0 + timeSec * spd) % 1;
    item.curve.getPointAt(u, tmpPt);
    const jitterZ = (((i * 0.6180339887) % 1) - 0.5) * 0.14;
    fPos[i * 3] = tmpPt.x;
    fPos[i * 3 + 1] = tmpPt.y;
    fPos[i * 3 + 2] = tmpPt.z + jitterZ;
    cFlow.setHex(item.col);
    fCol[i * 3] = cFlow.r;
    fCol[i * 3 + 1] = cFlow.g;
    fCol[i * 3 + 2] = cFlow.b;
  }
  s.flowGeo.attributes.position.needsUpdate = true;
  s.flowGeo.attributes.color.needsUpdate = true;

  // 160 fine animated slanting raindrop streaks beneath Cb cloud
  const rArr = s.rainGeo.attributes.position.array;
  const activeRain = Math.round(s.rainN * clamp(walker.rainIntensity ?? 0.9, 0.2, 1.0));
  const slant = -0.05 + eb * 0.10;
  for (let i = 0; i < s.rainN; i += 1) {
    if (i >= activeRain) {
      rArr.fill(0, i * 6, i * 6 + 6);
      continue;
    }
    const rx = lowX + (((i * 0.6180339887) % 1) - 0.5) * 0.98 * cScale;
    const rz = (((i * 0.7548776662) % 1) - 0.5) * 0.66 * cScale;
    const prog = ((i / s.rainN) + timeSec * 0.72) % 1;
    const ry = cloudBaseY - prog * (cloudBaseY - s.seaY - 0.04);
    rArr[i * 6] = rx;
    rArr[i * 6 + 1] = ry;
    rArr[i * 6 + 2] = rz;
    rArr[i * 6 + 3] = rx + slant;
    rArr[i * 6 + 4] = Math.max(s.seaY, ry - 0.13);
    rArr[i * 6 + 5] = rz;
  }
  s.rainGeo.attributes.position.needsUpdate = true;

  // Peru coastal upwelling smooth ribbon, plankton glow plume & fish school
  const upStr = clamp(enso.peruUpwellingIndex ?? 1.0, 0.05, 1.8);
  if (upStr > 0.25) {
    const topY = s.bedY + 0.16 + Math.min(0.92, 0.52 * upStr);
    updateFlowRibbon(s.upwellRib, [
      [1.45, s.bedY + 0.18, 0.62],
      [1.82, (s.bedY + topY) * 0.45, 0.64],
      [1.98, topY, 0.62]
    ], 0x7dd3fc, 0.13, 24);
    s.pPlumePts.visible = true;
    const pArr = s.pPlumeGeo.attributes.position.array;
    for (let i = 0; i < s.pPlumeN; i += 1) {
      const rise = ((i / s.pPlumeN) + timeSec * 0.18) % 1;
      pArr[i * 3] = 1.98 - rise * 0.56 + (((i * 0.7548776662) % 1) - 0.5) * 0.24;
      pArr[i * 3 + 1] = s.bedY + 0.16 + rise * (s.seaY - s.bedY - 0.22);
      pArr[i * 3 + 2] = 0.25 + (((i * 0.6180339887) % 1) - 0.5) * 1.4;
    }
    s.pPlumeGeo.attributes.position.needsUpdate = true;
  } else {
    s.upwellRib.visible = false;
    s.pPlumePts.visible = false;
  }

  const activeFish = upStr <= 0.25 ? 0 : Math.max(1, Math.min(7, Math.round(upStr * 4.2)));
  for (let i = 0; i < s.fishes.length; i += 1) {
    const f = s.fishes[i];
    f.visible = i < activeFish;
    if (f.visible) {
      f.position.set(1.88 - (i % 3) * 0.34, s.seaY - 0.18 - Math.floor(i / 3) * 0.20, 0.42 + (i % 2) * 0.34);
      f.rotation.y = Math.PI + Math.sin(timeSec + i) * 0.18;
    }
  }

  renderer.render(s.scene, s.camera);
  ctx.drawImage(renderer.domElement, rect.x, rect.y, w, h);

  const tmp = new THREE.Vector3();
  const project3D = (x, y, z) => projectWorldPt(x, y, z, s.camera, rect, tmp);
  return {
    rendered: true,
    project3D,
    anchors: {
      low: project3D(lowX, cloudBaseY + 1.02 * cScale, 0.38),
      high: project3D(isTwoCell ? highX + 0.28 : highX - 0.28, surfArrowY + 0.42, 0.45),
      tradeWind: project3D((lowX + highX) * 0.5, surfArrowY + 0.22, 0.28),
      thermocline: project3D(0, depthToY(sampleProfileDepth(0.5), s.seaY) - 0.16, s.oceanD * 0.52),
      equator: project3D(0, s.seaY + 0.08, 0),
      westCoast: project3D(-2.82, s.seaY + 0.88, 0),
      eastCoast: project3D(2.92, s.seaY + 1.56, 0)
    }
  };
}

export function disposeOceanDioramaEngine() {
  for (const st of [ekState, enState]) {
    if (!st) continue;
    st.scene.traverse((obj) => {
      obj.geometry?.dispose?.();
      if (Array.isArray(obj.material)) obj.material.forEach((m) => m?.dispose?.());
      else obj.material?.dispose?.();
    });
  }
  for (const k of Object.keys(texCache)) {
    texCache[k]?.dispose?.();
    texCache[k] = null;
  }
  sharedDartGeo?.dispose?.();
  sharedDartGeo = null;
  ekState = null;
  enState = null;
}
