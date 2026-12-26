/**
 * Aurora Real-World Engine v3 — Orbitable 3D Local Winds, Adiabatic Parcel, Stability & Inversion Basin Dioramas
 * ZERO PRIMITIVE TOYS Standard:
 *   - Multi-octave fbm2D / ridgeFbm2D heightmap terrain with closed geological cutaway skirts
 *   - Soft radial-FBM volumetric THREE.Sprite cloud/fog/smog billboards (zero opaque sphere clouds!)
 *   - Procedural water ripple texture & organic sprite coastal foliage (zero lollipop trees!)
 *   - Slender translucent CatmullRomCurve3 airflow ribbons + custom 4-face dart tips + glowing GPU flow particles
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
// CACHED PROCEDURAL TEXTURES
// =========================================================================
const texCache = {
  cloudPuff: null,
  foliagePuff: null,
  glowDot: null,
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

function getFoliagePuffTexture() {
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

function getGlowDotTexture() {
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
  tex.repeat.set(3.0, 1.8);
  tex.needsUpdate = true;
  texCache.waterRipple = tex;
  return tex;
}

// =========================================================================
// SHARED GEOMETRY HELPERS
// =========================================================================
let sharedDartGeo = null;
function getDartTipGeometry() {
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
const _quat = new THREE.Quaternion();

function createFlowRibbon(colorHex, radius = 0.018, opacity = 0.78) {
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
    emissiveIntensity: 0.48,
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

function updateFlowRibbon(ribbon, points, colorHex = null, headScale = 0.14, segs = 30) {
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

function buildHeightmapDiorama(x0, x1, z0, z1, segX, segZ, heightFn, bedY, colorFn) {
  const group = new THREE.Group();
  const nx = segX + 1;
  const nz = segZ + 1;
  const heights = new Float32Array(nx * nz);
  const posArr = new Float32Array(nx * nz * 3);
  const colArr = new Float32Array(nx * nz * 3);
  const indices = [];

  for (let iz = 0; iz < nz; iz += 1) {
    const z = lerp(z0, z1, iz / segZ);
    for (let ix = 0; ix < nx; ix += 1) {
      const x = lerp(x0, x1, ix / segX);
      const y = heightFn(x, z);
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
  for (let i = 0; i < nx * nz; i += 1) {
    const slope = clamp(1.0 - normAttr.getY(i), 0, 1);
    colorFn(posArr[i * 3], heights[i], posArr[i * 3 + 2], slope, cTmp);
    colArr[i * 3] = cTmp.r;
    colArr[i * 3 + 1] = cTmp.g;
    colArr[i * 3 + 2] = cTmp.b;
  }
  topGeo.attributes.color.needsUpdate = true;
  group.add(new THREE.Mesh(topGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0.03 })));

  // Closed geological strata cutaway skirts down to bedY
  const skirtPos = [];
  const skirtCol = [];
  const pushQuad = (ax, ay, az, bx, by, bz) => {
    const pushV = (vx, vy, vz, isTop) => {
      skirtPos.push(vx, vy, vz);
      const t = clamp((vy - bedY) / 1.4, 0, 1);
      const strata = Math.sin(vy * 14.0 + vx * 0.7) * 0.025;
      skirtCol.push(
        clamp((isTop ? 0.30 : 0.13) + t * 0.16 + strata, 0.08, 0.56),
        clamp((isTop ? 0.31 : 0.15) + t * 0.13 + strata, 0.09, 0.52),
        clamp((isTop ? 0.34 : 0.20) + t * 0.11 + strata, 0.12, 0.55)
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

function createLayeredPuffBank(count, spreadFn) {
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

function projectWorldPt(x, y, z, camera, rect, tmp = new THREE.Vector3()) {
  tmp.set(x, y, z).project(camera);
  return {
    sx: rect.x + (tmp.x * 0.5 + 0.5) * rect.w,
    sy: rect.y + (-tmp.y * 0.5 + 0.5) * rect.h,
    visible: tmp.z >= -1 && tmp.z <= 1
  };
}

// =========================================================================
// 1. LOCAL WIND 3D DIORAMAS (atmospheric-circulation 2A: coast & valley)
// =========================================================================
let coastState = null;
let valleyState = null;

function coastHeightFn(x, z) {
  const nLow = fbm2D(x * 0.9 + 1.8, z * 0.95 + 2.5, 4);
  if (x < 0.05) {
    const slope = smoothstep(0.05, -0.55, x);
    const hill = smoothstep(-1.4, -2.8, x) * (0.26 + ridgeFbm2D(x * 1.4 + 2.2, z * 1.3 + 4.1, 4) * 0.34);
    return lerp(-0.18, 0.08 + hill + (nLow - 0.5) * 0.09, slope);
  }
  return -0.62 + smoothstep(1.2, 0.05, x) * 0.34 + nLow * 0.05;
}

function initCoastScene() {
  if (coastState) return coastState;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 1.5, 0.1, 45);
  const hemi = new THREE.HemisphereLight(0xe0f2fe, 0x0f172a, 1.0);
  const sun = new THREE.DirectionalLight(0xfff7ed, 1.5);
  sun.position.set(-4.0, 6.8, 4.8);
  const rim = new THREE.DirectionalLight(0x38bdf8, 0.45);
  rim.position.set(4.5, 2.5, -4.5);
  scene.add(hemi, sun, rim);

  const bedY = -0.88;
  const terrain = buildHeightmapDiorama(-3.1, 3.1, -1.25, 1.25, 88, 52, coastHeightFn, bedY, (x, y, _z, slope, out) => {
    if (y < -0.10) {
      lerpColorHex([20, 44, 66], [108, 120, 108], smoothstep(-0.62, -0.10, y), out);
    } else if (x > -0.82 && y < 0.16) {
      lerpColorHex([214, 186, 122], [186, 158, 96], clamp(slope * 2.0, 0, 1), out);
    } else {
      lerpColorHex([34, 126, 66], [78, 148, 72], clamp((y - 0.1) * 1.4, 0, 1), out);
    }
  });
  scene.add(terrain.group);

  // Rippled translucent ocean (x in [0.0, 3.1])
  const seaY = -0.02;
  const oceanW = 3.14;
  const topGeo = new THREE.PlaneGeometry(oceanW, 2.50, 36, 20);
  topGeo.rotateX(-Math.PI * 0.5);
  const rippleTex = getWaterRippleTexture();
  const topMat = new THREE.MeshPhysicalMaterial({
    color: 0x0284c7,
    transparent: true,
    opacity: 0.80,
    roughness: 0.16,
    metalness: 0.08,
    bumpMap: rippleTex,
    bumpScale: 0.024,
    side: THREE.DoubleSide
  });
  const topMesh = new THREE.Mesh(topGeo, topMat);
  topMesh.position.set(1.52, seaY, 0);
  scene.add(topMesh);

  const volMesh = new THREE.Mesh(
    new THREE.BoxGeometry(oceanW - 0.04, seaY - bedY - 0.06, 2.46),
    new THREE.MeshStandardMaterial({ color: 0x0369a1, transparent: true, opacity: 0.30, depthWrite: false })
  );
  volMesh.position.set(1.52, (seaY + bedY + 0.04) * 0.5, 0);
  scene.add(volMesh);

  // Organic coastal foliage sprites (zero lollipop spheres/cylinders!)
  const fTex = getFoliagePuffTexture();
  for (let i = 0; i < 22; i += 1) {
    const fx = lerp(-2.75, -0.95, (i * 0.6180339887) % 1);
    const fz = lerp(-1.02, 1.02, (i * 0.7548776662) % 1);
    const fy = coastHeightFn(fx, fz);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({
      map: fTex,
      color: i % 2 === 0 ? 0x22c55e : 0x15803d,
      transparent: true,
      opacity: 0.90,
      depthWrite: false
    }));
    const sc = 0.28 + (i % 3) * 0.04;
    sp.position.set(fx, fy + sc * 0.30, fz);
    sp.scale.set(sc * 1.25, sc * 0.85, 1);
    scene.add(sp);
  }

  // Campfire glow + rising smoke sprites bending with sea/land breeze
  const fireX = -0.62;
  const fireZ = 0.35;
  const fireY = coastHeightFn(fireX, fireZ);
  const fireGlow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: getGlowDotTexture(),
    color: 0xf97316,
    transparent: true,
    opacity: 0.95,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  }));
  fireGlow.position.set(fireX, fireY + 0.08, fireZ);
  fireGlow.scale.set(0.32, 0.32, 1);
  scene.add(fireGlow);

  const smokeSprites = [];
  const smokeTex = getCloudPuffTexture();
  for (let i = 0; i < 14; i += 1) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({
      map: smokeTex,
      color: 0xcbd5e1,
      transparent: true,
      opacity: 0.45,
      depthWrite: false
    }));
    scene.add(sp);
    smokeSprites.push(sp);
  }

  // Circulation ribbons & glowing flow particles
  const ribBot = createFlowRibbon(0x38bdf8, 0.020, 0.84);
  const ribUp = createFlowRibbon(0xfb923c, 0.020, 0.84);
  const ribTop = createFlowRibbon(0xf59e0b, 0.018, 0.78);
  const ribDown = createFlowRibbon(0x60a5fa, 0.018, 0.78);
  scene.add(ribBot, ribUp, ribTop, ribDown);

  const flowN = 96;
  const flowGeo = new THREE.BufferGeometry();
  flowGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(flowN * 3), 3));
  flowGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(flowN * 3), 3));
  const flowPts = new THREE.Points(flowGeo, new THREE.PointsMaterial({
    map: getGlowDotTexture(),
    vertexColors: true,
    size: 0.13,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  }));
  scene.add(flowPts);

  // Soft volumetric cumulus cloud bank over active rising column
  const cloudBank = createLayeredPuffBank(36, (i) => {
    const u = ((i * 0.6180339887) % 1) - 0.5;
    const v = ((i * 0.7548776662) % 1) - 0.5;
    const layer = i % 3;
    return {
      x: u * 1.35,
      y: layer * 0.14 + (1 - Math.abs(u) * 1.5) * 0.08,
      z: v * 0.85,
      sx: 0.62,
      sy: 0.30,
      col: layer === 0 ? 0x64748b : (layer === 1 ? 0xcbd5e1 : 0xf8fafc),
      op: 0.58 + layer * 0.08
    };
  });
  scene.add(cloudBank.group);

  coastState = {
    scene, camera, sun, hemi, topGeo, topMat, rippleTex, smokeSprites, fireX, fireY, fireZ,
    ribBot, ribUp, ribTop, ribDown, flowGeo, flowN, cloudBank, seaY
  };
  return coastState;
}

function valleyHeightFn(x, z) {
  const nLow = fbm2D(x * 0.95 + 3.2, z * 1.05 + 1.9, 5);
  const nRidge = ridgeFbm2D(x * 1.65 + 4.4, z * 1.4 + 2.7, 5);
  const leftPeak = Math.exp(-Math.pow((x + 2.05) / 0.92, 2.0)) * (0.98 + nRidge * 0.68);
  const rightPeak = Math.exp(-Math.pow((x - 2.05) / 0.92, 2.0)) * (0.94 + nRidge * 0.64);
  const floorRiver = Math.exp(-Math.pow(x / 0.36, 2.0)) * -0.10;
  return -0.22 + leftPeak + rightPeak + floorRiver + (nLow - 0.5) * 0.10;
}

function initValleyScene() {
  if (valleyState) return valleyState;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 1.5, 0.1, 45);
  const hemi = new THREE.HemisphereLight(0xe0f2fe, 0x0f172a, 0.95);
  const sun = new THREE.DirectionalLight(0xfff7ed, 1.52);
  sun.position.set(-4.0, 6.8, 4.8);
  const rim = new THREE.DirectionalLight(0x60a5fa, 0.45);
  rim.position.set(4.6, 2.8, -4.6);
  scene.add(hemi, sun, rim);

  const bedY = -0.86;
  const terrain = buildHeightmapDiorama(-3.2, 3.2, -1.35, 1.35, 92, 56, valleyHeightFn, bedY, (x, y, _z, slope, out) => {
    if (Math.abs(x) < 0.24 && y < -0.18) {
      lerpColorHex([28, 98, 152], [56, 158, 204], clamp((y + 0.32) * 3.0, 0, 1), out);
    } else if (y > 0.72 || slope > 0.44) {
      lerpColorHex([92, 106, 114], [148, 160, 168], clamp((y - 0.65) * 1.4, 0, 1), out);
    } else if (y > 0.25) {
      lerpColorHex([34, 112, 62], [72, 128, 70], clamp((y - 0.25) * 1.8, 0, 1), out);
    } else {
      lerpColorHex([26, 118, 66], [62, 148, 78], clamp(slope * 2.2, 0, 1), out);
    }
  });
  scene.add(terrain.group);

  // Subtle valley river ribbon running along central floor
  const riverMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.78, side: THREE.DoubleSide });
  const riverGeo = new THREE.PlaneGeometry(0.32, 2.66);
  riverGeo.rotateX(-Math.PI * 0.5);
  const river = new THREE.Mesh(riverGeo, riverMat);
  river.position.set(0, -0.25, 0);
  scene.add(river);

  // Upslope / downslope CatmullRomCurve3 breeze ribbons (left slope, right slope, mid-valley return)
  const ribL = createFlowRibbon(0xfb923c, 0.022, 0.88);
  const ribR = createFlowRibbon(0xfb923c, 0.022, 0.88);
  const ribMid = createFlowRibbon(0x60a5fa, 0.017, 0.72);
  scene.add(ribL, ribR, ribMid);

  const flowN = 110;
  const flowGeo = new THREE.BufferGeometry();
  flowGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(flowN * 3), 3));
  flowGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(flowN * 3), 3));
  const flowPts = new THREE.Points(flowGeo, new THREE.PointsMaterial({
    map: getGlowDotTexture(),
    vertexColors: true,
    size: 0.13,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  }));
  scene.add(flowPts);

  // Soft cumulus crest clouds (daytime Valley Breeze)
  const makeCrestCloud = (cx) => createLayeredPuffBank(20, (i) => {
    const u = ((i * 0.6180339887) % 1) - 0.5;
    const v = ((i * 0.7548776662) % 1) - 0.5;
    const layer = i % 2;
    return {
      x: cx + u * 0.95,
      y: 1.56 + layer * 0.14 + (1 - Math.abs(u) * 1.4) * 0.08,
      z: v * 0.78,
      sx: 0.56,
      sy: 0.28,
      col: layer === 0 ? 0xcbd5e1 : 0xf8fafc,
      op: 0.68
    };
  });
  const leftCloud = makeCrestCloud(-2.05);
  const rightCloud = makeCrestCloud(2.05);
  scene.add(leftCloud.group, rightCloud.group);

  // Translucent morning valley fog bank hugging valley floor (nighttime Mountain Breeze)
  const fogBank = createLayeredPuffBank(36, (i) => {
    const u = ((i * 0.6180339887) % 1) - 0.5;
    const v = ((i * 0.7548776662) % 1) - 0.5;
    return {
      x: u * 1.85,
      y: -0.02 + (i % 3) * 0.08,
      z: v * 2.15,
      sx: 0.78,
      sy: 0.28,
      col: i % 2 === 0 ? 0xe0f2fe : 0xcbd5e1,
      op: 0.34
    };
  });
  scene.add(fogBank.group);

  valleyState = {
    scene, camera, sun, hemi, ribL, ribR, ribMid, flowGeo, flowN, leftCloud, rightCloud, fogBank
  };
  return valleyState;
}

export function renderLocalWindDiorama3D(ctx, rect, info, cameraOpts = {}, timeSec = 0, opts = {}) {
  const renderer = getSharedWebGLRenderer();
  if (!renderer || typeof document === 'undefined') return { rendered: false };
  const dpr = Math.max(1, Math.min(2, opts.dpr || 1));
  const w = Math.max(64, Math.round(rect.w));
  const h = Math.max(64, Math.round(rect.h));
  setSharedRendererSize(w, h, dpr);

  const yawRad = (cameraOpts.localYawDeg ?? -14) * DEG2RAD;
  const pitchRad = clamp(cameraOpts.localPitchDeg ?? 19, 6, 72) * DEG2RAD;
  const aspect = w / h;
  const aspectFit = aspect < 1.62 ? clamp(1.62 / Math.max(0.75, aspect), 1.0, 1.56) : 1.0;
  const dist = (8.1 * aspectFit) / clamp(cameraOpts.localZoom ?? 1.0, 0.68, 1.85);
  const tmp = new THREE.Vector3();

  if (info.subMode === 'valley') {
    const s = initValleyScene();
    const targetY = 0.42;
    s.camera.aspect = aspect;
    s.camera.position.set(
      Math.sin(yawRad) * Math.cos(pitchRad) * dist,
      targetY + Math.sin(pitchRad) * dist,
      Math.cos(yawRad) * Math.cos(pitchRad) * dist
    );
    s.camera.lookAt(0, targetY, 0);
    s.camera.updateProjectionMatrix();
    s.camera.updateMatrixWorld(true);

    const isDay = info.valleyTimeOfDay === 'day' || info.surfaceFlowDir > 0;
    const isNight = info.valleyTimeOfDay === 'night' || info.surfaceFlowDir < 0;
    s.sun.intensity = isDay ? 1.62 : (isNight ? 0.36 : 0.90);
    s.sun.color.setHex(isDay ? 0xfff7ed : (isNight ? 0x93c5fd : 0xfdba74));
    s.hemi.intensity = isDay ? 1.08 : 0.56;

    const curves = [];
    if (isDay) {
      // Upslope Valley Breeze (warm orange-amber ribbons climbing both slopes)
      const cL = updateFlowRibbon(s.ribL, [[-0.25, 0.04, 0.25], [-1.05, 0.48, 0.25], [-1.92, 1.32, 0.25]], 0xf97316, 0.14);
      const cR = updateFlowRibbon(s.ribR, [[0.25, 0.04, 0.25], [1.05, 0.48, 0.25], [1.92, 1.28, 0.25]], 0xf97316, 0.14);
      const cM = updateFlowRibbon(s.ribMid, [[0.0, 1.48, 0.12], [0.0, 0.85, 0.12], [0.0, 0.22, 0.12]], 0x60a5fa, 0.12);
      if (cL) curves.push({ curve: cL, col: 0xfdba74 });
      if (cR) curves.push({ curve: cR, col: 0xfdba74 });
      if (cM) curves.push({ curve: cM, col: 0x93c5fd });
    } else if (isNight) {
      // Downslope Mountain Breeze (cold cyan-blue ribbons draining into valley floor)
      const cL = updateFlowRibbon(s.ribL, [[-1.92, 1.32, 0.25], [-1.05, 0.46, 0.25], [-0.24, 0.02, 0.25]], 0x38bdf8, 0.14);
      const cR = updateFlowRibbon(s.ribR, [[1.92, 1.28, 0.25], [1.05, 0.46, 0.25], [0.24, 0.02, 0.25]], 0x38bdf8, 0.14);
      s.ribMid.visible = false;
      if (cL) curves.push({ curve: cL, col: 0x7dd3fc });
      if (cR) curves.push({ curve: cR, col: 0x7dd3fc });
    } else {
      s.ribL.visible = false; s.ribR.visible = false; s.ribMid.visible = false;
    }

    const fPos = s.flowGeo.attributes.position.array;
    const fCol = s.flowGeo.attributes.color.array;
    const cFlow = new THREE.Color();
    const pTmp = new THREE.Vector3();
    for (let i = 0; i < s.flowN; i += 1) {
      if (!curves.length) { fPos[i * 3 + 1] = -99; continue; }
      const item = curves[i % curves.length];
      const u = ((i / s.flowN) * 2.5 + timeSec * 0.30) % 1;
      item.curve.getPointAt(u, pTmp);
      fPos[i * 3] = pTmp.x;
      fPos[i * 3 + 1] = pTmp.y;
      fPos[i * 3 + 2] = pTmp.z + (((i * 0.6180339887) % 1) - 0.5) * 0.22;
      cFlow.setHex(item.col);
      fCol[i * 3] = cFlow.r; fCol[i * 3 + 1] = cFlow.g; fCol[i * 3 + 2] = cFlow.b;
    }
    s.flowGeo.attributes.position.needsUpdate = true;
    s.flowGeo.attributes.color.needsUpdate = true;

    // Ridge cumulus visible during daytime Valley Breeze; valley fog visible during nighttime Mountain Breeze
    const cloudOp = clamp(info.ridgeCloudOpacity ?? (isDay ? 0.72 : 0), 0, 1);
    s.leftCloud.group.visible = cloudOp > 0.05;
    s.rightCloud.group.visible = cloudOp > 0.05;
    for (const sp of [...s.leftCloud.sprites, ...s.rightCloud.sprites]) sp.material.opacity = cloudOp * 0.74;

    const fogOp = clamp(info.fogIntensity ?? (isNight ? 0.78 : 0), 0, 1);
    s.fogBank.group.visible = fogOp > 0.05;
    for (const sp of s.fogBank.sprites) sp.material.opacity = fogOp * 0.44;

    renderer.render(s.scene, s.camera);
    ctx.drawImage(renderer.domElement, rect.x, rect.y, w, h);

    const project3D = (x, y, z) => projectWorldPt(x, y, z, s.camera, rect, tmp);
    return {
      rendered: true,
      mode: 'valley',
      anchors: {
        leftPeak: project3D(-2.05, 1.38, 0.2),
        rightPeak: project3D(2.05, 1.34, 0.2),
        valleyFloor: project3D(0, -0.05, 0.9),
        fog: project3D(0, 0.14, 0.1),
        leftCloud: project3D(-2.05, 1.88, 0),
        rightCloud: project3D(2.05, 1.86, 0)
      }
    };
  }

  // Coastal Sea/Land Breeze 3D Diorama
  const s = initCoastScene();
  const targetY = 0.28;
  s.camera.aspect = aspect;
  s.camera.position.set(
    Math.sin(yawRad) * Math.cos(pitchRad) * dist,
    targetY + Math.sin(pitchRad) * dist,
    Math.cos(yawRad) * Math.cos(pitchRad) * dist
  );
  s.camera.lookAt(0, targetY, 0);
  s.camera.updateProjectionMatrix();
  s.camera.updateMatrixWorld(true);

  const isDay = info.surfaceFlowDir < 0;
  const isNight = info.surfaceFlowDir > 0;
  s.sun.intensity = isDay ? 1.62 : (isNight ? 0.36 : 0.92);
  s.sun.color.setHex(isDay ? 0xfff7ed : (isNight ? 0x93c5fd : 0xfdba74));
  s.hemi.intensity = isDay ? 1.08 : 0.56;
  s.rippleTex.offset.set(timeSec * (isDay ? -0.05 : 0.04), timeSec * 0.02);

  // Campfire smoke bending with surfaceFlowDir (-1 = landward sea breeze, +1 = seaward land breeze)
  const dir = info.surfaceFlowDir || 0;
  for (let i = 0; i < s.smokeSprites.length; i += 1) {
    const sp = s.smokeSprites[i];
    const t = ((i / s.smokeSprites.length) + timeSec * 0.28) % 1;
    sp.position.set(s.fireX + dir * t * 1.45, s.fireY + 0.10 + t * 0.88, s.fireZ + Math.sin(t * 6 + i) * 0.05);
    const sc = 0.18 + t * 0.36;
    sp.scale.set(sc, sc * 0.86, 1);
    sp.material.opacity = (1 - t) * 0.46;
  }

  const curves = [];
  if (isDay) {
    const cB = updateFlowRibbon(s.ribBot, [[1.75, 0.18, 0.18], [0.2, 0.12, 0.18], [-1.55, 0.22, 0.18]], 0x38bdf8, 0.14);
    const cU = updateFlowRibbon(s.ribUp, [[-1.65, 0.26, 0.18], [-1.72, 0.78, 0.18], [-1.58, 1.30, 0.18]], 0xf97316, 0.14);
    const cT = updateFlowRibbon(s.ribTop, [[-1.45, 1.32, 0.18], [0.15, 1.34, 0.18], [1.65, 1.24, 0.18]], 0xfb923c, 0.13);
    const cD = updateFlowRibbon(s.ribDown, [[1.75, 1.18, 0.18], [1.80, 0.72, 0.18], [1.75, 0.24, 0.18]], 0x60a5fa, 0.13);
    if (cB) curves.push({ curve: cB, col: 0x7dd3fc });
    if (cU) curves.push({ curve: cU, col: 0xfdba74 });
    if (cT) curves.push({ curve: cT, col: 0xfde047 });
    if (cD) curves.push({ curve: cD, col: 0x93c5fd });
    s.cloudBank.group.visible = true;
    s.cloudBank.group.position.set(-1.62, 1.36, 0);
  } else if (isNight) {
    const cB = updateFlowRibbon(s.ribBot, [[-1.55, 0.22, 0.18], [0.15, 0.12, 0.18], [1.75, 0.18, 0.18]], 0x38bdf8, 0.14);
    const cU = updateFlowRibbon(s.ribUp, [[1.78, 0.24, 0.18], [1.82, 0.76, 0.18], [1.72, 1.26, 0.18]], 0xf97316, 0.14);
    const cT = updateFlowRibbon(s.ribTop, [[1.58, 1.32, 0.18], [0.05, 1.34, 0.18], [-1.52, 1.26, 0.18]], 0xfb923c, 0.13);
    const cD = updateFlowRibbon(s.ribDown, [[-1.62, 1.18, 0.18], [-1.66, 0.72, 0.18], [-1.62, 0.28, 0.18]], 0x60a5fa, 0.13);
    if (cB) curves.push({ curve: cB, col: 0x7dd3fc });
    if (cU) curves.push({ curve: cU, col: 0xfdba74 });
    if (cT) curves.push({ curve: cT, col: 0xfde047 });
    if (cD) curves.push({ curve: cD, col: 0x93c5fd });
    s.cloudBank.group.visible = true;
    s.cloudBank.group.position.set(1.70, 1.34, 0);
  } else {
    s.ribBot.visible = false; s.ribUp.visible = false; s.ribTop.visible = false; s.ribDown.visible = false;
    s.cloudBank.group.visible = false;
  }

  const fPos = s.flowGeo.attributes.position.array;
  const fCol = s.flowGeo.attributes.color.array;
  const cFlow = new THREE.Color();
  const pTmp = new THREE.Vector3();
  for (let i = 0; i < s.flowN; i += 1) {
    if (!curves.length) { fPos[i * 3 + 1] = -99; continue; }
    const item = curves[i % curves.length];
    const u = ((i / s.flowN) * 2.5 + timeSec * 0.30) % 1;
    item.curve.getPointAt(u, pTmp);
    fPos[i * 3] = pTmp.x;
    fPos[i * 3 + 1] = pTmp.y;
    fPos[i * 3 + 2] = pTmp.z + (((i * 0.6180339887) % 1) - 0.5) * 0.18;
    cFlow.setHex(item.col);
    fCol[i * 3] = cFlow.r; fCol[i * 3 + 1] = cFlow.g; fCol[i * 3 + 2] = cFlow.b;
  }
  s.flowGeo.attributes.position.needsUpdate = true;
  s.flowGeo.attributes.color.needsUpdate = true;

  renderer.render(s.scene, s.camera);
  ctx.drawImage(renderer.domElement, rect.x, rect.y, w, h);

  const project3D = (x, y, z) => projectWorldPt(x, y, z, s.camera, rect, tmp);
  return {
    rendered: true,
    mode: 'coast',
    anchors: {
      land: project3D(-1.62, 0.22, 0.92),
      sea: project3D(1.72, 0.08, 0.92),
      cloud: project3D(isDay ? -1.62 : 1.70, 1.82, 0),
      smoke: project3D(s.fireX + dir * 0.5, s.fireY + 0.55, s.fireZ)
    }
  };
}

// =========================================================================
// 2. ADIABATIC AIR PARCEL & RADIOSONDE 3D DIORAMA (stability-clouds 1B)
// =========================================================================
let adState3D = null;

function initAdiabaticScene() {
  if (adState3D) return adState3D;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 1.5, 0.1, 45);
  scene.add(new THREE.HemisphereLight(0xe0f2fe, 0x0f172a, 1.0));
  const sun = new THREE.DirectionalLight(0xfff7ed, 1.48);
  sun.position.set(-4.0, 6.8, 5.0);
  scene.add(sun);

  const terrain = buildHeightmapDiorama(-2.6, 2.6, -1.2, 1.2, 72, 44, (x, z) => {
    const ridge = smoothstep(-0.3, -2.5, x) * (0.28 + ridgeFbm2D(x * 1.4 + 2.1, z * 1.5 + 3.4, 4) * 0.44);
    const n = fbm2D(x * 1.1 + 1.3, z * 1.1 + 2.7, 4);
    return -0.68 + ridge + (n - 0.5) * 0.08;
  }, -1.16, (_x, y, _z, slope, out) => {
    if (y > -0.30 || slope > 0.36) lerpColorHex([96, 110, 118], [138, 152, 160], clamp(y + 0.4, 0, 1), out);
    else lerpColorHex([28, 118, 66], [70, 148, 78], clamp(slope * 2.0, 0, 1), out);
  });
  scene.add(terrain.group);

  // Translucent LCL condensation level plane
  const lclMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false });
  const lclPlane = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 2.1), lclMat);
  lclPlane.rotation.x = -Math.PI * 0.5;
  scene.add(lclPlane);

  const lclRing = new THREE.LineLoop(
    new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-2.2, 0, -1.05), new THREE.Vector3(2.2, 0, -1.05),
      new THREE.Vector3(2.2, 0, 1.05), new THREE.Vector3(-2.2, 0, 1.05)
    ]),
    new THREE.LineBasicMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.72 })
  );
  scene.add(lclRing);

  // Ascending faceted air parcel (IcosahedronGeometry — NOT SphereGeometry!)
  const parcelMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: 0xf59e0b,
    emissiveIntensity: 0.35,
    transparent: true,
    opacity: 0.80,
    roughness: 0.28,
    flatShading: true
  });
  const parcelMesh = new THREE.Mesh(new THREE.IcosahedronGeometry(0.24, 2), parcelMat);
  scene.add(parcelMesh);

  // Ascent path ribbon
  const pathRib = createFlowRibbon(0xfb923c, 0.018, 0.78);
  scene.add(pathRib);

  // Radiosonde weather balloon probe offset slightly right
  const sondeGroup = new THREE.Group();
  const sBalloon = new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.10, 1),
    new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.35 })
  );
  const sLine = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, -0.09, 0), new THREE.Vector3(0, -0.26, 0)]),
    new THREE.LineBasicMaterial({ color: 0xe2e8f0 })
  );
  const sBox = new THREE.Mesh(
    new THREE.BoxGeometry(0.06, 0.05, 0.05),
    new THREE.MeshStandardMaterial({ color: 0x0ea5e9, roughness: 0.45 })
  );
  sBox.position.y = -0.27;
  sondeGroup.add(sBalloon, sLine, sBox);
  scene.add(sondeGroup);

  // Soft cumulus bank forming strictly above LCL when parcel reaches condensation
  const cloudBank = createLayeredPuffBank(44, (i) => {
    const u = ((i * 0.6180339887) % 1) - 0.5;
    const v = ((i * 0.7548776662) % 1) - 0.5;
    const layer = i % 3;
    return {
      x: u * 1.9,
      y: 0.14 + layer * 0.22 + (1 - Math.abs(u) * 1.4) * 0.12,
      z: v * 0.96,
      sx: 0.72,
      sy: 0.38,
      col: layer === 0 ? 0x64748b : (layer === 1 ? 0xcbd5e1 : 0xf8fafc),
      op: 0.60 + layer * 0.08
    };
  });
  scene.add(cloudBank.group);

  adState3D = { scene, camera, lclPlane, lclRing, parcelMesh, parcelMat, pathRib, sondeGroup, cloudBank };
  return adState3D;
}

export function renderAdiabaticParcelDiorama3D(ctx, rect, ad, cameraOpts = {}, timeSec = 0, opts = {}) {
  const renderer = getSharedWebGLRenderer();
  if (!renderer || typeof document === 'undefined') return { rendered: false };
  const s = initAdiabaticScene();
  const dpr = Math.max(1, Math.min(2, opts.dpr || 1));
  const w = Math.max(64, Math.round(rect.w));
  const h = Math.max(64, Math.round(rect.h));
  setSharedRendererSize(w, h, dpr);

  const yawRad = (cameraOpts.adYawDeg ?? cameraOpts.yawDeg ?? -16) * DEG2RAD;
  const pitchRad = clamp(cameraOpts.adPitchDeg ?? cameraOpts.pitchDeg ?? 18, 6, 70) * DEG2RAD;
  const aspect = w / h;
  const aspectFit = aspect < 1.58 ? clamp(1.58 / Math.max(0.75, aspect), 1.0, 1.58) : 1.0;
  const dist = (7.4 * aspectFit) / clamp(cameraOpts.adZoom ?? cameraOpts.zoom ?? 1.0, 0.68, 1.85);
  const targetY = 0.55;
  s.camera.aspect = aspect;
  s.camera.position.set(
    Math.sin(yawRad) * Math.cos(pitchRad) * dist,
    targetY + Math.sin(pitchRad) * dist,
    Math.cos(yawRad) * Math.cos(pitchRad) * dist
  );
  s.camera.lookAt(0, targetY, 0);
  s.camera.updateProjectionMatrix();
  s.camera.updateMatrixWorld(true);

  const altToY = (km) => lerp(-0.52, 1.92, clamp(km / 6.0, 0, 1));
  const lclY = altToY(ad.lclKm ?? 1.2);
  const pY = altToY(ad.parcelAltKm ?? 1.5);
  const bob = Math.sin(timeSec * 2.2) * 0.025;

  s.lclPlane.position.set(0, lclY, 0);
  s.lclRing.position.set(0, lclY, 0);

  const volScale = clamp(Math.cbrt(ad.volumeRatio ?? 1.0), 0.92, 1.72);
  s.parcelMesh.position.set(0.0, pY + bob, 0.15);
  s.parcelMesh.scale.setScalar(volScale);
  const pCol = ad.isSaturated ? 0x38bdf8 : 0xf59e0b;
  s.parcelMat.color.setHex(pCol);
  s.parcelMat.emissive.setHex(pCol);

  updateFlowRibbon(s.pathRib, [[0, -0.56, 0.15], [0, lerp(-0.56, pY, 0.5), 0.15], [0, Math.max(-0.42, pY - 0.16), 0.15]], pCol, 0.13, 18);

  s.sondeGroup.position.set(1.38, pY + 0.18 + Math.sin(timeSec * 1.8) * 0.03, 0.1);
  s.cloudBank.group.visible = (ad.parcelAltKm ?? 0) >= (ad.lclKm ?? 1.2) - 0.12;
  s.cloudBank.group.position.set(0, lclY + 0.06, -0.15);
  const cGrowth = clamp(((ad.parcelAltKm ?? 0) - (ad.lclKm ?? 1.2) + 0.25) / 2.2, 0.35, 1.15);
  s.cloudBank.group.scale.set(cGrowth, clamp(cGrowth, 0.4, 1.25), 1.0);

  renderer.render(s.scene, s.camera);
  ctx.drawImage(renderer.domElement, rect.x, rect.y, w, h);

  const tmp = new THREE.Vector3();
  const project3D = (x, y, z) => projectWorldPt(x, y, z, s.camera, rect, tmp);
  return {
    rendered: true,
    anchors: {
      parcel: project3D(0.0, pY, 0.15),
      lcl: project3D(-2.05, lclY, 0.72),
      cloudTop: project3D(0, lclY + 0.65 * cGrowth, -0.15),
      sonde: project3D(1.38, pY + 0.35, 0.1),
      ground: project3D(0, -0.62, 0.95)
    }
  };
}

// =========================================================================
// 3. STABILITY PARCEL & CLOUD MORPHOLOGY 3D DIORAMA (stability-clouds 2A)
// =========================================================================
let stState3D = null;

function initStabilityScene() {
  if (stState3D) return stState3D;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 1.2, 0.1, 45);
  scene.add(new THREE.HemisphereLight(0xe0f2fe, 0x0f172a, 1.02));
  const sun = new THREE.DirectionalLight(0xfff7ed, 1.48);
  sun.position.set(-3.5, 6.8, 4.8);
  scene.add(sun);

  const terrain = buildHeightmapDiorama(-2.2, 2.2, -1.1, 1.1, 64, 40, (x, z) => {
    const n = fbm2D(x * 1.1 + 3.1, z * 1.2 + 0.9, 4);
    return -0.78 + (n - 0.5) * 0.12;
  }, -1.16, (_x, y, _z, slope, out) => {
    lerpColorHex([28, 120, 68], [80, 146, 78], clamp(slope * 2.0 + (y + 0.8), 0, 1), out);
  });
  scene.add(terrain.group);

  const lclLine = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-2.1, 0, 0), new THREE.Vector3(2.1, 0, 0)]),
    new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.78 })
  );
  scene.add(lclLine);

  const parcelMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b, emissive: 0xf59e0b, emissiveIntensity: 0.35,
    transparent: true, opacity: 0.86, roughness: 0.28, flatShading: true
  });
  const parcelMesh = new THREE.Mesh(new THREE.IcosahedronGeometry(0.22, 2), parcelMat);
  scene.add(parcelMesh);

  const updraftRib = createFlowRibbon(0xf97316, 0.020, 0.82);
  scene.add(updraftRib);

  const cloudBank = createLayeredPuffBank(48, (i) => {
    const u = ((i * 0.6180339887) % 1) - 0.5;
    const v = ((i * 0.7548776662) % 1) - 0.5;
    return { x: u, y: 0, z: v, sx: 0.60, sy: 0.30, col: 0xf1f5f9, op: 0.66 };
  });
  scene.add(cloudBank.group);

  stState3D = { scene, camera, lclLine, parcelMesh, parcelMat, updraftRib, cloudBank };
  return stState3D;
}

export function renderStabilityParcelDiorama3D(ctx, rect, stab, cameraOpts = {}, timeSec = 0, opts = {}) {
  const renderer = getSharedWebGLRenderer();
  if (!renderer || typeof document === 'undefined') return { rendered: false };
  const s = initStabilityScene();
  const dpr = Math.max(1, Math.min(2, opts.dpr || 1));
  const w = Math.max(64, Math.round(rect.w));
  const h = Math.max(64, Math.round(rect.h));
  setSharedRendererSize(w, h, dpr);

  const yawRad = (cameraOpts.stYawDeg ?? cameraOpts.yawDeg ?? -12) * DEG2RAD;
  const pitchRad = clamp(cameraOpts.stPitchDeg ?? cameraOpts.pitchDeg ?? 14, 4, 65) * DEG2RAD;
  const aspect = w / h;
  const aspectFit = aspect < 1.25 ? clamp(1.25 / Math.max(0.62, aspect), 1.0, 1.75) : 1.0;
  const dist = (6.8 * aspectFit) / clamp(cameraOpts.stZoom ?? cameraOpts.zoom ?? 1.0, 0.68, 1.85);
  const targetY = 0.62;
  s.camera.aspect = aspect;
  s.camera.position.set(
    Math.sin(yawRad) * Math.cos(pitchRad) * dist,
    targetY + Math.sin(pitchRad) * dist,
    Math.cos(yawRad) * Math.cos(pitchRad) * dist
  );
  s.camera.lookAt(0, targetY, 0);
  s.camera.updateProjectionMatrix();
  s.camera.updateMatrixWorld(true);

  const altToY = (km) => lerp(-0.62, 1.98, clamp(km / 10.0, 0, 1));
  const lclY = altToY(stab.lclKm ?? 1.4);
  s.lclLine.position.set(0, lclY, 0.25);

  const regime = stab.regime;
  const isUnstable = regime === 'absolute-unstable' || (regime === 'conditional' && stab.capeJKg > 80);
  const isStable = regime === 'absolute-stable';

  // Arrange 48 cloud sprites by stability regime: Stratus sheet vs towering Cb anvil!
  for (let i = 0; i < s.cloudBank.sprites.length; i += 1) {
    const sp = s.cloudBank.sprites[i];
    const u = ((i * 0.6180339887) % 1) - 0.5;
    const v = ((i * 0.7548776662) % 1) - 0.5;
    if (isStable) {
      sp.position.set(u * 3.1, lclY + 0.08 + (i % 3) * 0.05, v * 1.1);
      sp.scale.set(0.76, 0.16, 1);
      sp.material.color.setHex(i % 2 === 0 ? 0x94a3b8 : 0xcbd5e1);
      sp.material.opacity = 0.52;
    } else if (regime === 'neutral') {
      sp.position.set(u * 1.8, lclY + 0.14 + (i % 3) * 0.12, v * 0.9);
      sp.scale.set(0.58, 0.28, 1);
      sp.material.color.setHex(i % 2 === 0 ? 0xcbd5e1 : 0xe2e8f0);
      sp.material.opacity = 0.58;
    } else {
      // Towering cumulus / anvil Cb using polar radial packing for a cohesive volumetric core
      const hFrac = i / 47;
      const isAnvil = hFrac > 0.66;
      const topH = regime === 'absolute-unstable' ? 1.92 : clamp(altToY(stab.elKm ?? 7.5), lclY + 0.9, 1.92);
      const yPos = lerp(lclY + 0.06, topH, hFrac);
      const ang = i * 2.3999632297; // golden angle
      const rad = Math.sqrt((i % 12) / 12);
      const spreadR = isAnvil ? 1.45 : lerp(0.68, 0.52, hFrac);
      sp.position.set(
        Math.cos(ang) * rad * spreadR,
        yPos,
        Math.sin(ang) * rad * spreadR * (isAnvil ? 0.68 : 0.76)
      );
      sp.scale.set(isAnvil ? 0.96 : 0.78, isAnvil ? 0.42 : 0.56, 1);
      sp.material.color.setHex(hFrac < 0.25 ? 0x475569 : (hFrac < 0.62 ? 0x94a3b8 : 0xf8fafc));
      sp.material.opacity = isAnvil ? 0.78 : (hFrac < 0.25 ? 0.74 : 0.68);
    }
  }

  // Animated parcel & updraft arrow
  const targetAlt = isStable ? Math.min(stab.forcedLiftKm ?? 1.2, 2.2) : (isUnstable ? Math.min(stab.elKm ?? 8.2, 8.8) : 3.2);
  const animFrac = (timeSec * 0.28) % 1;
  const pAlt = isStable
    ? 0.8 + Math.sin(timeSec * 2.0) * 0.45
    : lerp(0.5, targetAlt, animFrac);
  const pY = altToY(pAlt);
  s.parcelMesh.position.set(0, pY, 0.55);
  s.parcelMesh.scale.setScalar(clamp(0.85 + pAlt * 0.06, 0.85, 1.38));
  const pCol = isStable ? 0x38bdf8 : (isUnstable ? 0xef4444 : 0xfbbf24);
  s.parcelMat.color.setHex(pCol);
  s.parcelMat.emissive.setHex(pCol);

  if (isStable) {
    updateFlowRibbon(s.updraftRib, [[0, lclY - 0.08, 0.55], [0.22, -0.18, 0.55], [0, -0.52, 0.55]], 0x38bdf8, 0.13, 18);
  } else {
    updateFlowRibbon(s.updraftRib, [[0, -0.58, 0.55], [0, lerp(-0.58, altToY(targetAlt) - 0.18, 0.5), 0.55], [0, altToY(targetAlt) - 0.12, 0.55]], pCol, 0.14, 22);
  }

  renderer.render(s.scene, s.camera);
  ctx.drawImage(renderer.domElement, rect.x, rect.y, w, h);

  const tmp = new THREE.Vector3();
  const project3D = (x, y, z) => projectWorldPt(x, y, z, s.camera, rect, tmp);
  return {
    rendered: true,
    anchors: {
      lcl: project3D(-1.85, lclY, 0.25),
      parcel: project3D(0, pY, 0.55),
      cloud: project3D(0, isStable ? lclY + 0.34 : 1.72, 0.2)
    }
  };
}

// =========================================================================
// 4. URBAN BASIN TEMPERATURE INVERSION & PM2.5 3D DIORAMA (stability-clouds 2B)
// =========================================================================
let invState3D = null;

function basinHeightFn(x, z) {
  const dist = Math.hypot(x / 2.25, z / 1.12);
  const rim = smoothstep(0.62, 1.32, dist);
  const nRidge = ridgeFbm2D(x * 1.4 + 2.8, z * 1.5 + 1.1, 5);
  const nLow = fbm2D(x * 1.1 + 1.2, z * 1.1 + 3.4, 4);
  // Subtle opening on front-center edge so students see straight into the basin!
  const frontNotch = z > 0.4 ? smoothstep(0.4, 1.3, z) * smoothstep(1.3, 0.0, Math.abs(x)) * 0.65 : 0;
  return -0.54 + Math.max(0, rim - frontNotch * 0.85) * (0.76 + nRidge * 0.72) + (nLow - 0.5) * 0.07;
}

function initInversionScene() {
  if (invState3D) return invState3D;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 1.5, 0.1, 45);
  scene.add(new THREE.HemisphereLight(0xe0f2fe, 0x0f172a, 0.96));
  const sun = new THREE.DirectionalLight(0xfff7ed, 1.45);
  sun.position.set(-4.0, 6.8, 5.2);
  scene.add(sun);

  const terrain = buildHeightmapDiorama(-3.1, 3.1, -1.35, 1.35, 92, 56, basinHeightFn, -0.96, (_x, y, _z, slope, out) => {
    if (y > 0.28 || slope > 0.40) lerpColorHex([82, 102, 96], [126, 138, 144], clamp(y, 0, 1), out);
    else if (y > -0.34) lerpColorHex([28, 118, 66], [68, 136, 70], clamp(slope * 2.0, 0, 1), out);
    else lerpColorHex([64, 72, 82], [86, 94, 104], clamp(slope * 2.0, 0, 1), out);
  });
  scene.add(terrain.group);

  // Grounded urban city block cluster in the flat basin floor (architectural volumes, zero sticks/cones)
  const city = new THREE.Group();
  const bSpecs = [
    [-0.72, -0.10, 0.30, 0.36, 0.26, 0x94a3b8],
    [-0.36,  0.14, 0.24, 0.56, 0.24, 0xcbd5e1],
    [ 0.00, -0.06, 0.28, 0.68, 0.26, 0xe2e8f0],
    [ 0.36,  0.12, 0.26, 0.46, 0.24, 0x94a3b8],
    [ 0.72, -0.12, 0.28, 0.34, 0.24, 0x64748b],
    [-0.18, -0.44, 0.34, 0.38, 0.22, 0x64748b],
    [ 0.24, -0.42, 0.30, 0.42, 0.22, 0xcbd5e1]
  ];
  const winMat = new THREE.MeshBasicMaterial({ color: 0xfde68a, transparent: true, opacity: 0.45 });
  for (const [bx, bz, bw, bh, bd, col] of bSpecs) {
    const by = basinHeightFn(bx, bz);
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(bw, bh, bd),
      new THREE.MeshStandardMaterial({ color: col, roughness: 0.68 })
    );
    mesh.position.set(bx, by + bh * 0.5 - 0.06, bz);
    city.add(mesh);
    const wBand = new THREE.Mesh(new THREE.BoxGeometry(bw + 0.008, bh * 0.52, bd + 0.008), winMat);
    wBand.position.set(bx, by + bh * 0.56 - 0.06, bz);
    city.add(wBand);
  }
  scene.add(city);

  // Translucent warm inversion lid plane (ELR < 0 cap)
  const lidMat = new THREE.MeshBasicMaterial({
    color: 0xf59e0b, transparent: true, opacity: 0.24, side: THREE.DoubleSide, depthWrite: false
  });
  const lidPlane = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 2.2), lidMat);
  lidPlane.rotation.x = -Math.PI * 0.5;
  scene.add(lidPlane);

  const lidBorder = new THREE.LineLoop(
    new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-2.1, 0, -1.1), new THREE.Vector3(2.1, 0, -1.1),
      new THREE.Vector3(2.1, 0, 1.1), new THREE.Vector3(-2.1, 0, 1.1)
    ]),
    new THREE.LineBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.85 })
  );
  scene.add(lidBorder);

  // 240 PM2.5 haze particles trapped beneath the inversion lid
  const pmN = 240;
  const pmGeo = new THREE.BufferGeometry();
  pmGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pmN * 3), 3));
  const pmMat = new THREE.PointsMaterial({
    map: getGlowDotTexture(),
    color: 0xfb923c,
    size: 0.14,
    transparent: true,
    opacity: 0.82,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  const pmPts = new THREE.Points(pmGeo, pmMat);
  scene.add(pmPts);

  // Soft smog veil sprites trapped in basin
  const smogBank = createLayeredPuffBank(28, (i) => {
    const u = ((i * 0.6180339887) % 1) - 0.5;
    const v = ((i * 0.7548776662) % 1) - 0.5;
    return { x: u * 2.8, y: -0.22 + (i % 3) * 0.12, z: v * 1.45, sx: 0.92, sy: 0.34, col: 0xd97706, op: 0.28 };
  });
  scene.add(smogBank.group);

  // Vertical dispersion ribbons (visible when daytime heating breaks the lid)
  const ventA = createFlowRibbon(0x34d399, 0.018, 0.80);
  const ventB = createFlowRibbon(0x34d399, 0.018, 0.80);
  scene.add(ventA, ventB);

  invState3D = { scene, camera, sun, lidPlane, lidMat, lidBorder, pmGeo, pmMat, pmN, smogBank, ventA, ventB };
  return invState3D;
}

export function renderInversionBasinDiorama3D(ctx, rect, inv, cameraOpts = {}, timeSec = 0, opts = {}) {
  const renderer = getSharedWebGLRenderer();
  if (!renderer || typeof document === 'undefined') return { rendered: false };
  const s = initInversionScene();
  const dpr = Math.max(1, Math.min(2, opts.dpr || 1));
  const w = Math.max(64, Math.round(rect.w));
  const h = Math.max(64, Math.round(rect.h));
  setSharedRendererSize(w, h, dpr);

  const yawRad = (cameraOpts.invYawDeg ?? cameraOpts.yawDeg ?? -18) * DEG2RAD;
  const pitchRad = clamp(cameraOpts.invPitchDeg ?? cameraOpts.pitchDeg ?? 24, 8, 72) * DEG2RAD;
  const aspect = w / h;
  const aspectFit = aspect < 1.62 ? clamp(1.62 / Math.max(0.75, aspect), 1.0, 1.56) : 1.0;
  const dist = (7.9 * aspectFit) / clamp(cameraOpts.invZoom ?? cameraOpts.zoom ?? 1.0, 0.68, 1.85);
  const targetY = 0.14;
  s.camera.aspect = aspect;
  s.camera.position.set(
    Math.sin(yawRad) * Math.cos(pitchRad) * dist,
    targetY + Math.sin(pitchRad) * dist,
    Math.cos(yawRad) * Math.cos(pitchRad) * dist
  );
  s.camera.lookAt(0, targetY, 0);
  s.camera.updateProjectionMatrix();
  s.camera.updateMatrixWorld(true);

  const isTrapped = inv.inversionActive;
  const lidY = lerp(-0.08, 1.38, clamp((inv.mixingHeightM - 150) / 1450, 0, 1));
  s.lidPlane.position.set(0, lidY, 0);
  s.lidBorder.position.set(0, lidY, 0);
  s.lidPlane.visible = isTrapped || inv.mixingHeightM < 1200;
  s.lidBorder.visible = s.lidPlane.visible;
  s.lidMat.opacity = isTrapped ? 0.28 : 0.10;
  s.sun.intensity = inv.hourOfDay >= 7 && inv.hourOfDay <= 17.5 ? 1.55 : 0.50;

  const hazeFrac = clamp(inv.pm25UgM3 / 150, 0.10, 1.0);
  const pmColor = inv.pm25UgM3 > 75 ? 0xef4444 : (inv.pm25UgM3 > 37.5 ? 0xf97316 : 0x34d399);
  s.pmMat.color.setHex(pmColor);
  const nShow = Math.round(s.pmN * hazeFrac);
  const arr = s.pmGeo.attributes.position.array;
  for (let i = 0; i < s.pmN; i += 1) {
    if (i >= nShow) { arr[i * 3 + 1] = -99; continue; }
    const bx = (((i * 0.6180339887) % 1) - 0.5) * (isTrapped ? 2.8 : 3.6);
    const bz = (((i * 0.7548776662) % 1) - 0.5) * 1.45;
    const p = ((i / s.pmN) + timeSec * (isTrapped ? 0.08 : 0.22)) % 1;
    const py = isTrapped
      ? lerp(-0.44, Math.max(-0.18, lidY - 0.08), p)
      : lerp(-0.44, 1.55, p);
    arr[i * 3] = bx + Math.sin(timeSec + i) * 0.06;
    arr[i * 3 + 1] = py;
    arr[i * 3 + 2] = bz;
  }
  s.pmGeo.attributes.position.needsUpdate = true;

  s.smogBank.group.visible = hazeFrac > 0.22;
  for (const sp of s.smogBank.sprites) {
    sp.material.color.setHex(inv.pm25UgM3 > 75 ? 0x9a3412 : 0xd97706);
    sp.material.opacity = clamp((hazeFrac - 0.16) * (isTrapped ? 0.42 : 0.18), 0.02, 0.38);
  }

  if (!isTrapped) {
    updateFlowRibbon(s.ventA, [[-0.45, -0.35, 0.25], [-0.40, 0.52, 0.25], [-0.52, 1.42, 0.25]], 0x34d399, 0.14);
    updateFlowRibbon(s.ventB, [[0.45, -0.35, 0.25], [0.40, 0.52, 0.25], [0.52, 1.42, 0.25]], 0x34d399, 0.14);
  } else {
    s.ventA.visible = false;
    s.ventB.visible = false;
  }

  renderer.render(s.scene, s.camera);
  ctx.drawImage(renderer.domElement, rect.x, rect.y, w, h);

  const tmp = new THREE.Vector3();
  const project3D = (x, y, z) => projectWorldPt(x, y, z, s.camera, rect, tmp);
  return {
    rendered: true,
    anchors: {
      lid: project3D(-1.75, lidY + 0.12, 0.85),
      city: project3D(0, 0.25, 0.2),
      ridge: project3D(2.25, 0.78, -0.3)
    }
  };
}

// =========================================================================
// 5. 3-STAGE THUNDERSTORM & FRACTAL LIGHTNING 3D DIORAMA (stability-clouds 4A)
//    Zero flat-disc saucers, zero primitive cones/cylinders/spheres.
// =========================================================================
let tsState3D = null;

function stormTerrainFn(x, z) {
  const n1 = fbm2D(x * 0.72 + 4.1, z * 0.78 + 2.3, 4);
  const n2 = ridgeFbm2D(x * 1.1 + 1.5, z * 1.0 + 3.7, 3);
  const backRidge = smoothstep(0.45, -1.35, z) * (0.28 + n2 * 0.34);
  return -0.92 + (n1 - 0.48) * 0.16 + backRidge;
}

function buildFractalBoltPositions(start, end, depth = 3, spread = 0.22, seed = 1.0, out = []) {
  const pts = [start.clone(), end.clone()];
  for (let d = 0; d < depth; d += 1) {
    const next = [];
    const amp = spread * Math.pow(0.54, d);
    for (let i = 0; i < pts.length - 1; i += 1) {
      const a = pts[i];
      const b = pts[i + 1];
      const mid = a.clone().add(b).multiplyScalar(0.5);
      const h1 = Math.sin((i * 19.3 + d * 7.1 + seed * 13.7)) * 43758.5453;
      const h2 = Math.cos((i * 11.7 + d * 23.9 + seed * 5.3)) * 24634.6345;
      mid.x += ((h1 - Math.floor(h1)) * 2 - 1) * amp;
      mid.z += ((h2 - Math.floor(h2)) * 2 - 1) * amp * 0.7;
      next.push(a, mid);
    }
    next.push(pts[pts.length - 1]);
    pts.splice(0, pts.length, ...next);
  }
  for (let i = 0; i < pts.length - 1; i += 1) {
    out.push(pts[i].x, pts[i].y, pts[i].z, pts[i + 1].x, pts[i + 1].y, pts[i + 1].z);
  }
  // Fork branches
  if (depth >= 2 && pts.length > 6) {
    for (const frac of [0.35, 0.62]) {
      const idx = Math.floor(pts.length * frac);
      const root = pts[idx];
      const sgn = frac < 0.5 ? -1 : 1;
      const tip = root.clone().add(new THREE.Vector3(sgn * 0.42, -0.44, sgn * 0.14));
      const fMid = root.clone().add(tip).multiplyScalar(0.5).add(new THREE.Vector3(sgn * 0.12, -0.06, -0.05));
      out.push(root.x, root.y, root.z, fMid.x, fMid.y, fMid.z);
      out.push(fMid.x, fMid.y, fMid.z, tip.x, tip.y, tip.z);
    }
  }
  return out;
}

function initThunderstormScene() {
  if (tsState3D) return tsState3D;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 1.55, 0.1, 48);
  const hemi = new THREE.HemisphereLight(0xcbd5e1, 0x0f172a, 0.96);
  const sun = new THREE.DirectionalLight(0xfff7ed, 1.45);
  sun.position.set(-4.2, 6.8, 5.2);
  const rim = new THREE.DirectionalLight(0x38bdf8, 0.44);
  rim.position.set(4.8, 2.2, -3.5);
  scene.add(hemi, sun, rim);

  const terrain = buildHeightmapDiorama(-3.2, 3.2, -1.35, 1.35, 76, 48, stormTerrainFn, -1.34, (_x, y, _z, slope, out) => {
    if (y > -0.58) lerpColorHex([52, 108, 72], [96, 118, 92], clamp(slope * 1.8, 0, 1), out);
    else lerpColorHex([28, 104, 62], [68, 128, 66], clamp((y + 0.98) * 1.6, 0, 1), out);
  });
  scene.add(terrain.group);

  // 64 layered soft FBM volumetric cloud sprites (zero flat discs!)
  const cloudBank = createLayeredPuffBank(64, (i) => {
    const ang = i * 2.3999632297;
    const rad = Math.sqrt((i % 12) / 12);
    return { x: Math.cos(ang) * rad * 0.8, y: 0.6, z: Math.sin(ang) * rad * 0.5, sx: 0.9, sy: 0.5, col: 0xf1f5f9, op: 0.68 };
  });
  scene.add(cloudBank.group);

  // Updraft (orange), Downdraft (cyan) & dual Gust Front / Microburst outflow ribbons
  const updraftRib = createFlowRibbon(0xf97316, 0.022, 0.86);
  const downdraftRib = createFlowRibbon(0x38bdf8, 0.022, 0.86);
  const gustLeftRib = createFlowRibbon(0x7dd3fc, 0.017, 0.78);
  const gustRightRib = createFlowRibbon(0x7dd3fc, 0.017, 0.78);
  scene.add(updraftRib, downdraftRib, gustLeftRib, gustRightRib);

  // Glowing upward/downward flow particles
  const flowN = 120;
  const flowGeo = new THREE.BufferGeometry();
  flowGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(flowN * 3), 3));
  flowGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(flowN * 3), 3));
  const flowPts = new THREE.Points(flowGeo, new THREE.PointsMaterial({
    map: getGlowDotTexture(), size: 0.11, vertexColors: true, transparent: true, opacity: 0.88, depthWrite: false, blending: THREE.AdditiveBlending
  }));
  scene.add(flowPts);

  // Soft translucent rain veil curtain + 220 slanted raindrop LineSegments
  const veilCanvas = document.createElement('canvas');
  veilCanvas.width = 64; veilCanvas.height = 128;
  const vctx = veilCanvas.getContext('2d');
  const vg = vctx.createLinearGradient(0, 0, 0, 128);
  vg.addColorStop(0.0, 'rgba(148,163,184,0.0)');
  vg.addColorStop(0.18, 'rgba(125,211,252,0.34)');
  vg.addColorStop(0.85, 'rgba(56,189,248,0.22)');
  vg.addColorStop(1.0, 'rgba(56,189,248,0.0)');
  vctx.fillStyle = vg;
  vctx.fillRect(0, 0, 64, 128);
  const veilTex = new THREE.CanvasTexture(veilCanvas);
  const veilMat = new THREE.MeshBasicMaterial({ map: veilTex, transparent: true, opacity: 0.56, side: THREE.DoubleSide, depthWrite: false });
  const rainVeil = new THREE.Mesh(new THREE.PlaneGeometry(1.75, 1.35), veilMat);
  rainVeil.position.set(0.32, -0.22, 0.08);
  scene.add(rainVeil);

  const rainN = 220;
  const rainGeo = new THREE.BufferGeometry();
  rainGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(rainN * 6), 3));
  const rainLines = new THREE.LineSegments(rainGeo, new THREE.LineBasicMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.58 }));
  scene.add(rainLines);

  // 3D Fractal branching Lightning (Cloud-to-Ground + Intra-Cloud)
  const cgPos = [];
  buildFractalBoltPositions(new THREE.Vector3(-0.08, 0.16, 0.34), new THREE.Vector3(-0.14, stormTerrainFn(-0.14, 0.34) + 0.02, 0.34), 3, 0.22, 1.7, cgPos);
  buildFractalBoltPositions(new THREE.Vector3(0.45, 0.72, 0.28), new THREE.Vector3(-0.28, 1.36, 0.24), 2, 0.16, 3.1, cgPos);
  const boltGeo = new THREE.BufferGeometry();
  boltGeo.setAttribute('position', new THREE.Float32BufferAttribute(cgPos, 3));
  const boltMat = new THREE.LineBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.96 });
  const boltLines = new THREE.LineSegments(boltGeo, boltMat);
  scene.add(boltLines);

  // Soft flash glow at ground strike point
  const strikeGlow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: getGlowDotTexture(), color: 0xfef08a, transparent: true, opacity: 0.75, depthWrite: false, blending: THREE.AdditiveBlending
  }));
  strikeGlow.position.set(-0.14, stormTerrainFn(-0.14, 0.34) + 0.06, 0.34);
  strikeGlow.scale.set(0.55, 0.36, 1);
  scene.add(strikeGlow);

  tsState3D = {
    scene, camera, sun, cloudBank, updraftRib, downdraftRib, gustLeftRib, gustRightRib,
    flowGeo, flowN, rainVeil, veilMat, rainGeo, rainN, rainLines, boltLines, boltMat, strikeGlow
  };
  return tsState3D;
}

export function renderThunderstormDiorama3D(ctx, rect, storm, _lightning, cameraOpts = {}, timeSec = 0, opts = {}) {
  const renderer = getSharedWebGLRenderer();
  if (!renderer || typeof document === 'undefined') return { rendered: false };
  const s = initThunderstormScene();
  const dpr = Math.max(1, Math.min(2, opts.dpr || 1));
  const w = Math.max(64, Math.round(rect.w));
  const h = Math.max(64, Math.round(rect.h));
  setSharedRendererSize(w, h, dpr);

  const yawRad = (cameraOpts.tsYawDeg ?? cameraOpts.yawDeg ?? -18) * DEG2RAD;
  const pitchRad = clamp(cameraOpts.tsPitchDeg ?? cameraOpts.pitchDeg ?? 15, 5, 65) * DEG2RAD;
  const aspect = w / h;
  const aspectFit = aspect < 1.55 ? clamp(1.55 / Math.max(0.72, aspect), 1.0, 1.62) : 1.0;
  const dist = (7.6 * aspectFit) / clamp(cameraOpts.tsZoom ?? cameraOpts.zoom ?? 1.0, 0.68, 1.85);
  const targetY = 0.42;
  s.camera.aspect = aspect;
  s.camera.position.set(
    Math.sin(yawRad) * Math.cos(pitchRad) * dist,
    targetY + Math.sin(pitchRad) * dist,
    Math.cos(yawRad) * Math.cos(pitchRad) * dist
  );
  s.camera.lookAt(0, targetY, 0);
  s.camera.updateProjectionMatrix();
  s.camera.updateMatrixWorld(true);

  const stageId = storm?.id || 'mature';
  const isCumulus = stageId === 'cumulus';
  const isMature = stageId === 'mature';
  const isDiss = stageId === 'dissipating';
  const sprites = s.cloudBank.sprites;

  // Arrange 64 soft volumetric puffs organically by thunderstorm stage (zero flat discs!)
  for (let i = 0; i < sprites.length; i += 1) {
    const sp = sprites[i];
    const ang = i * 2.3999632297;
    const rad = Math.sqrt((i % 13) / 13);
    if (isCumulus) {
      if (i >= 32) { sp.visible = false; continue; }
      sp.visible = true;
      const hf = i / 31;
      const spread = lerp(0.88, 0.54, hf);
      sp.position.set(-0.22 + Math.cos(ang) * rad * spread, lerp(0.14, 0.98, hf), Math.sin(ang) * rad * 0.54);
      sp.scale.set(lerp(0.90, 0.70, hf), lerp(0.44, 0.52, hf), 1);
      sp.material.color.setHex(hf < 0.28 ? 0x64748b : (hf < 0.68 ? 0xcbd5e1 : 0xf8fafc));
      sp.material.opacity = lerp(0.68, 0.80, hf);
    } else if (isMature) {
      sp.visible = true;
      if (i < 16) {
        // Dark rain-heavy storm base (flat condensation shelf)
        sp.position.set(-0.08 + Math.cos(ang) * rad * 1.38, 0.14 + (i % 3) * 0.08, Math.sin(ang) * rad * 0.72);
        sp.scale.set(1.08, 0.44, 1);
        sp.material.color.setHex(i < 8 ? 0x334155 : 0x475569);
        sp.material.opacity = 0.80;
      } else if (i < 38) {
        // Dense vertical convective core tower
        const hf = (i - 16) / 21;
        sp.position.set(-0.18 + Math.cos(ang) * rad * lerp(0.92, 0.78, hf), lerp(0.36, 1.56, hf), Math.sin(ang) * rad * 0.64);
        sp.scale.set(lerp(0.96, 1.05, hf), lerp(0.56, 0.62, hf), 1);
        sp.material.color.setHex(hf < 0.45 ? 0x64748b : (hf < 0.80 ? 0xcbd5e1 : 0xf1f5f9));
        sp.material.opacity = 0.74;
      } else {
        // 26 billowing downwind fibrous anvil puffs — organic volumetric plume, NO flat saucer!
        const af = (i - 38) / 25;
        const driftX = lerp(-0.52, 2.08, Math.pow(af, 0.82)) + Math.sin(ang) * 0.24;
        const thickY = lerp(0.38, 0.16, af);
        const puffY = 1.62 + (Math.cos(ang * 1.7) * thickY) + lerp(0.10, -0.06, af);
        const puffZ = Math.sin(ang) * rad * lerp(0.72, 0.96, af);
        sp.position.set(driftX, puffY, puffZ);
        sp.scale.set(lerp(0.95, 1.18, af), lerp(0.52, 0.34, af), 1);
        sp.material.color.setHex(af > 0.35 ? 0xf8fafc : 0xe2e8f0);
        sp.material.opacity = lerp(0.72, 0.34, af * 0.85);
      }
    } else {
      // Dissipating remnant cloud wisps
      if (i >= 38) { sp.visible = false; continue; }
      sp.visible = true;
      const df = i / 37;
      sp.position.set(0.12 + Math.cos(ang) * rad * 1.85, lerp(0.28, 1.28, df), Math.sin(ang) * rad * 0.82);
      sp.scale.set(1.02, 0.38, 1);
      sp.material.color.setHex(df < 0.4 ? 0x64748b : 0x94a3b8);
      sp.material.opacity = lerp(0.46, 0.26, df);
    }
  }

  s.sun.intensity = isMature ? 1.18 : 1.48;

  // Ribbons
  if (isCumulus) {
    updateFlowRibbon(s.updraftRib, [[-0.36, -0.82, 0.28], [-0.30, 0.05, 0.26], [-0.22, 0.98, 0.22]], 0xf97316, 0.14);
    s.downdraftRib.visible = false;
    s.gustLeftRib.visible = false;
    s.gustRightRib.visible = false;
  } else if (isMature) {
    updateFlowRibbon(s.updraftRib, [[-0.64, -0.82, 0.32], [-0.50, 0.18, 0.28], [-0.26, 1.32, 0.18]], 0xf97316, 0.14);
    updateFlowRibbon(s.downdraftRib, [[0.32, 1.12, 0.22], [0.36, 0.18, 0.26], [0.34, -0.74, 0.30]], 0x38bdf8, 0.14);
    updateFlowRibbon(s.gustLeftRib, [[0.28, -0.74, 0.30], [-0.18, -0.82, 0.40], [-0.95, -0.82, 0.56]], 0x7dd3fc, 0.12);
    updateFlowRibbon(s.gustRightRib, [[0.40, -0.74, 0.30], [0.98, -0.80, 0.36], [1.75, -0.80, 0.48]], 0x7dd3fc, 0.12);
  } else {
    s.updraftRib.visible = false;
    updateFlowRibbon(s.downdraftRib, [[0.18, 0.92, 0.22], [0.22, 0.05, 0.24], [0.20, -0.76, 0.28]], 0x38bdf8, 0.13);
    s.gustLeftRib.visible = false;
    s.gustRightRib.visible = false;
  }

  // Animated flow particles
  const fPos = s.flowGeo.attributes.position.array;
  const fCol = s.flowGeo.attributes.color.array;
  for (let i = 0; i < s.flowN; i += 1) {
    const isUp = i < s.flowN * 0.5;
    if ((isCumulus && !isUp) || (isDiss && isUp)) { fPos[i * 3 + 1] = -99; continue; }
    const ph = ((i * 0.6180339887) + timeSec * (isUp ? 0.36 : 0.42)) % 1;
    const jx = (((i * 0.7548776662) % 1) - 0.5) * 0.36;
    const jz = (((i * 0.5698402909) % 1) - 0.5) * 0.26;
    if (isUp) {
      fPos[i * 3] = lerp(-0.56, -0.22, ph) + jx;
      fPos[i * 3 + 1] = lerp(-0.82, 1.32, ph);
      fPos[i * 3 + 2] = 0.28 + jz;
      fCol[i * 3] = 0.98; fCol[i * 3 + 1] = 0.52; fCol[i * 3 + 2] = 0.16;
    } else {
      fPos[i * 3] = (isDiss ? 0.20 : 0.34) + jx;
      fPos[i * 3 + 1] = lerp(1.06, -0.82, ph);
      fPos[i * 3 + 2] = 0.26 + jz;
      fCol[i * 3] = 0.28; fCol[i * 3 + 1] = 0.78; fCol[i * 3 + 2] = 0.98;
    }
  }
  s.flowGeo.attributes.position.needsUpdate = true;
  s.flowGeo.attributes.color.needsUpdate = true;

  // Rain veil & slanted streaks
  const rainLevel = storm?.rainIntensity ?? (isMature ? 1.0 : (isDiss ? 0.25 : 0.0));
  s.rainVeil.visible = rainLevel > 0.12;
  s.veilMat.opacity = clamp(rainLevel * 0.52, 0, 0.60);
  s.rainLines.visible = rainLevel > 0.12;
  const rArr = s.rainGeo.attributes.position.array;
  const rActive = Math.round(s.rainN * clamp(rainLevel, 0, 1));
  for (let i = 0; i < s.rainN; i += 1) {
    if (i >= rActive) { rArr[i * 6 + 1] = -99; rArr[i * 6 + 4] = -99; continue; }
    const rx = -0.35 + ((i * 0.6180339887) % 1) * 1.48;
    const rz = -0.25 + ((i * 0.7548776662) % 1) * 0.78;
    const fall = ((i * 0.37 + timeSec * 1.4) % 1);
    const ry = lerp(0.18, -0.86, fall);
    rArr[i * 6] = rx; rArr[i * 6 + 1] = ry; rArr[i * 6 + 2] = rz;
    rArr[i * 6 + 3] = rx + 0.04; rArr[i * 6 + 4] = ry - 0.16; rArr[i * 6 + 5] = rz;
  }
  s.rainGeo.attributes.position.needsUpdate = true;

  // Lightning (visible prominently in Mature stage with subtle pulse)
  s.boltLines.visible = isMature;
  s.strikeGlow.visible = isMature;
  const pulse = 0.72 + Math.abs(Math.sin(timeSec * 5.2)) * 0.28;
  s.boltMat.opacity = isMature ? pulse : 0;
  s.strikeGlow.material.opacity = isMature ? 0.52 + (pulse - 0.72) : 0;

  renderer.render(s.scene, s.camera);
  ctx.drawImage(renderer.domElement, rect.x, rect.y, w, h);

  const tmp = new THREE.Vector3();
  const project3D = (x, y, z) => projectWorldPt(x, y, z, s.camera, rect, tmp);
  return {
    rendered: true,
    anchors: {
      anvil: project3D(1.18, 1.88, 0.1),
      posCharge: project3D(0.32, 1.62, 0.42),
      negCharge: project3D(-0.55, 0.20, 0.58),
      groundPos: project3D(-0.14, stormTerrainFn(-0.14, 0.34) + 0.06, 0.58),
      updraft: project3D(-0.78, 0.28, 0.32),
      downdraft: project3D(0.68, 0.34, 0.30),
      gustFront: project3D(1.62, -0.78, 0.48),
      strike: project3D(-0.14, stormTerrainFn(-0.14, 0.34) + 0.05, 0.34)
    }
  };
}

// =========================================================================
// 6. 3D SUPERCELL, WIND SHEAR & BENT TORNADO VORTEX (stability-clouds 4B)
//    Strictly ZERO ConeGeometry / CylinderGeometry / SphereGeometry!
// =========================================================================
let tnState3D = null;

function prairieHeightFn(x, z) {
  const n = fbm2D(x * 0.65 + 7.2, z * 0.72 + 1.9, 4);
  const scour = Math.exp(-Math.pow((x + 0.12 - z * 0.18) * 1.4, 2)) * 0.035;
  return -0.94 + (n - 0.5) * 0.12 - scour;
}

function initTornadoScene() {
  if (tnState3D) return tnState3D;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 1.55, 0.1, 48);
  const hemi = new THREE.HemisphereLight(0xcbd5e1, 0x0f172a, 0.92);
  const sun = new THREE.DirectionalLight(0xfef3c7, 1.38);
  sun.position.set(-4.5, 6.2, 5.0);
  const rim = new THREE.DirectionalLight(0x38bdf8, 0.46);
  rim.position.set(4.5, 2.0, -4.2);
  scene.add(hemi, sun, rim);

  const terrain = buildHeightmapDiorama(-3.2, 3.2, -1.35, 1.35, 80, 50, prairieHeightFn, -1.34, (x, y, z, slope, out) => {
    const scour = Math.exp(-Math.pow((x + 0.12 - z * 0.18) * 1.6, 2));
    lerpColorHex([44, 108, 62], [116, 98, 66], clamp(scour * 0.65 + slope * 1.2 + (y + 0.95), 0, 1), out);
  });
  scene.add(terrain.group);

  // 56 Supercell canopy + lowered dark-slate Wall Cloud collar sprites
  const supercell = createLayeredPuffBank(56, (i) => {
    const ang = i * 2.3999632297;
    const rad = Math.sqrt((i % 14) / 14);
    const isWall = i < 16;
    return {
      x: isWall ? Math.cos(ang) * rad * 0.92 : Math.cos(ang) * rad * 2.45 + 0.25,
      y: isWall ? 1.12 + (i % 3) * 0.08 : 1.48 + (i % 5) * 0.11,
      z: Math.sin(ang) * rad * (isWall ? 0.62 : 1.08),
      sx: isWall ? 0.95 : 1.25,
      sy: isWall ? 0.36 : 0.46,
      col: isWall ? 0x334155 : (i < 34 ? 0x64748b : 0xcbd5e1),
      op: isWall ? 0.84 : 0.72
    };
  });
  scene.add(supercell.group);

  // Wind Shear ribbons (low vs high) + rising helical Mesocyclone ribbon
  const lowShearRib = createFlowRibbon(0x38bdf8, 0.017, 0.80);
  const highShearRib = createFlowRibbon(0xfbbf24, 0.017, 0.82);
  const mesoRib = createFlowRibbon(0xf97316, 0.020, 0.84);
  scene.add(lowShearRib, highShearRib, mesoRib);

  // 38 stacked translucent swirling sprite puffs along a natural bent sinusoidal centerline
  const funnelPuffs = createLayeredPuffBank(38, (i) => ({
    x: 0, y: lerp(-0.9, 1.16, i / 37), z: 0, sx: 0.2, sy: 0.2, col: 0x94a3b8, op: 0.56
  }));
  scene.add(funnelPuffs.group);

  // 1,100 high-speed helical vortex particles spiraling around bent centerline
  const voxN = 1100;
  const voxGeo = new THREE.BufferGeometry();
  voxGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(voxN * 3), 3));
  const voxPts = new THREE.Points(voxGeo, new THREE.PointsMaterial({
    map: getGlowDotTexture(), color: 0xe2e8f0, size: 0.068, transparent: true, opacity: 0.68, depthWrite: false, blending: THREE.AdditiveBlending
  }));
  scene.add(voxPts);

  // 26 earthy ground Debris Cloud sprites + 260 swirling debris particles
  const debrisCloud = createLayeredPuffBank(26, (i) => {
    const ang = i * 2.3999632297;
    const rad = Math.sqrt((i + 1) / 26);
    return {
      x: Math.cos(ang) * rad * 0.68,
      y: -0.82 + (i % 3) * 0.08,
      z: Math.sin(ang) * rad * 0.48,
      sx: 0.46, sy: 0.24, col: i % 2 === 0 ? 0x785a3c : 0x9a7b56, op: 0.46
    };
  });
  scene.add(debrisCloud.group);

  const debN = 260;
  const debGeo = new THREE.BufferGeometry();
  debGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(debN * 3), 3));
  const debPts = new THREE.Points(debGeo, new THREE.PointsMaterial({
    map: getGlowDotTexture(), color: 0xc29b6a, size: 0.075, transparent: true, opacity: 0.72, depthWrite: false
  }));
  scene.add(debPts);

  tnState3D = {
    scene, camera, supercell, lowShearRib, highShearRib, mesoRib,
    funnelPuffs, voxGeo, voxPts, voxN, debrisCloud, debGeo, debPts, debN
  };
  return tnState3D;
}

export function renderTornadoDiorama3D(ctx, rect, tornado, cameraOpts = {}, timeSec = 0, opts = {}) {
  const renderer = getSharedWebGLRenderer();
  if (!renderer || typeof document === 'undefined') return { rendered: false };
  const s = initTornadoScene();
  const dpr = Math.max(1, Math.min(2, opts.dpr || 1));
  const w = Math.max(64, Math.round(rect.w));
  const h = Math.max(64, Math.round(rect.h));
  setSharedRendererSize(w, h, dpr);

  const yawRad = (cameraOpts.tnYawDeg ?? cameraOpts.yawDeg ?? -20) * DEG2RAD;
  const pitchRad = clamp(cameraOpts.tnPitchDeg ?? cameraOpts.pitchDeg ?? 14, 4, 65) * DEG2RAD;
  const aspect = w / h;
  const aspectFit = aspect < 1.55 ? clamp(1.55 / Math.max(0.72, aspect), 1.0, 1.62) : 1.0;
  const dist = (7.4 * aspectFit) / clamp(cameraOpts.tnZoom ?? cameraOpts.zoom ?? 1.0, 0.68, 1.85);
  const targetY = 0.28;
  s.camera.aspect = aspect;
  s.camera.position.set(
    Math.sin(yawRad) * Math.cos(pitchRad) * dist,
    targetY + Math.sin(pitchRad) * dist,
    Math.cos(yawRad) * Math.cos(pitchRad) * dist
  );
  s.camera.lookAt(0, targetY, 0);
  s.camera.updateProjectionMatrix();
  s.camera.updateMatrixWorld(true);

  const active = Boolean(tornado?.mesocycloneActive);
  const windKmh = tornado?.windKmh ?? 120;
  const shear = tornado?.windShearMsPerKm ?? 6;
  const efNorm = clamp((windKmh - 105) / 245, 0.08, 1.0); // EF0..EF5 visual scale

  // Wind shear ribbons scale with windShearMsPerKm (hide when shear < 0.5)
  if (shear < 0.5) {
    s.lowShearRib.visible = false;
    s.highShearRib.visible = false;
  } else {
    const shearLen = lerp(0.85, 2.15, clamp(shear / 12, 0, 1));
    updateFlowRibbon(s.lowShearRib, [[-shearLen, -0.58, 0.72], [-0.4, -0.56, 0.76], [shearLen * 0.45, -0.55, 0.68]], 0x38bdf8, 0.12);
    updateFlowRibbon(s.highShearRib, [[shearLen, 0.96, 0.56], [0.2, 0.98, 0.62], [-shearLen * 0.85, 1.02, 0.52]], 0xfbbf24, 0.12);
  }

  // Rising helical mesocyclone tube
  const mesoPts = [];
  for (let i = 0; i <= 22; i += 1) {
    const t = i / 22;
    const ang = t * Math.PI * 3.8 - timeSec * 1.4;
    const mr = lerp(0.55, 0.92, t);
    mesoPts.push([Math.cos(ang) * mr, lerp(0.28, 1.32, t), Math.sin(ang) * mr * 0.68]);
  }
  if (active) {
    updateFlowRibbon(s.mesoRib, mesoPts, 0xf97316, 0.13, 36);
  } else {
    s.mesoRib.visible = false;
  }

  // Bent / roping sinusoidal centerline helper
  const bendX = lerp(0.44, 0.18, efNorm);
  const centerAt = (t) => {
    const cx = Math.sin(t * Math.PI * 1.35 + timeSec * 0.65) * bendX * (1 - t * 0.55) - (1 - t) * 0.14;
    const cz = Math.cos(t * Math.PI * 1.15 + timeSec * 0.48) * bendX * 0.36 * (1 - t * 0.5);
    const cy = lerp(-0.92, 1.16, t);
    const r = lerp(lerp(0.055, 0.24, efNorm), lerp(0.24, 0.72, efNorm), Math.pow(t, 1.72));
    return { x: cx, y: cy, z: cz, r };
  };

  s.funnelPuffs.group.visible = active;
  s.voxPts.visible = active;
  s.debrisCloud.group.visible = active;
  s.debPts.visible = active;

  if (active) {
    // 38 stacked swirling condensation puffs along bent centerline
    for (let i = 0; i < s.funnelPuffs.sprites.length; i += 1) {
      const sp = s.funnelPuffs.sprites[i];
      const t = i / (s.funnelPuffs.sprites.length - 1);
      const c = centerAt(t);
      const wobble = Math.sin(i * 1.9 + timeSec * 4.5) * c.r * 0.18;
      sp.position.set(c.x + wobble, c.y, c.z);
      const sx = c.r * 2.55;
      const sy = Math.max(0.16, c.r * 0.92);
      sp.scale.set(sx, sy, 1);
      sp.material.color.setHex(t < 0.28 ? 0x9c8974 : (t < 0.72 ? 0xcbd5e1 : 0x64748b));
      sp.material.opacity = lerp(0.62, 0.42, t * 0.6) * (0.72 + efNorm * 0.28);
    }

    // 1,100 high-speed helical vortex particles
    const vArr = s.voxGeo.attributes.position.array;
    for (let i = 0; i < s.voxN; i += 1) {
      const t = ((i * 0.6180339887) + timeSec * (0.28 + efNorm * 0.22)) % 1;
      const c = centerAt(t);
      const spinSpeed = lerp(9.0, 2.8, t) * (0.75 + efNorm * 0.55);
      const ang = i * 2.39996 + timeSec * spinSpeed + t * 14.0;
      const rOff = c.r * (0.85 + ((i * 0.37) % 1) * 0.65);
      vArr[i * 3] = c.x + Math.cos(ang) * rOff;
      vArr[i * 3 + 1] = c.y;
      vArr[i * 3 + 2] = c.z + Math.sin(ang) * rOff * 0.92;
    }
    s.voxGeo.attributes.position.needsUpdate = true;

    // Ground debris cloud puffs & swirling debris particles anchored at touchdown
    const base = centerAt(0);
    const debSpread = lerp(0.42, 1.15, efNorm);
    for (let i = 0; i < s.debrisCloud.sprites.length; i += 1) {
      const sp = s.debrisCloud.sprites[i];
      const ang = i * 2.39996 + timeSec * 1.8;
      const rad = Math.sqrt((i + 1) / s.debrisCloud.sprites.length);
      sp.position.set(base.x + Math.cos(ang) * rad * debSpread, base.y + 0.08 + (i % 3) * 0.07, base.z + Math.sin(ang) * rad * debSpread * 0.72);
      sp.scale.set(lerp(0.36, 0.74, efNorm), lerp(0.20, 0.36, efNorm), 1);
      sp.material.opacity = lerp(0.24, 0.58, efNorm);
    }
    const dArr = s.debGeo.attributes.position.array;
    for (let i = 0; i < s.debN; i += 1) {
      const ang = i * 2.39996 + timeSec * 5.2;
      const rad = Math.sqrt((i + 1) / s.debN) * debSpread * 1.18;
      dArr[i * 3] = base.x + Math.cos(ang) * rad;
      dArr[i * 3 + 1] = base.y + 0.04 + ((i * 0.7548776662) % 1) * lerp(0.24, 0.68, efNorm);
      dArr[i * 3 + 2] = base.z + Math.sin(ang) * rad * 0.8;
    }
    s.debGeo.attributes.position.needsUpdate = true;
  }

  renderer.render(s.scene, s.camera);
  ctx.drawImage(renderer.domElement, rect.x, rect.y, w, h);

  const tmp = new THREE.Vector3();
  const project3D = (x, y, z) => projectWorldPt(x, y, z, s.camera, rect, tmp);
  const midF = centerAt(0.50);
  const baseF = centerAt(0.05);
  return {
    rendered: true,
    anchors: {
      wallCloud: project3D(-0.98, 1.18, 0.42),
      mesocyclone: project3D(0.95, 1.05, 0.35),
      funnel: project3D(midF.x + midF.r + 0.25, midF.y, midF.z),
      debris: project3D(baseF.x + 0.72, baseF.y + 0.14, baseF.z + 0.2),
      lowShear: project3D(-1.35, -0.56, 0.72),
      highShear: project3D(1.35, 0.98, 0.56)
    }
  };
}

export function disposeStabilityDioramaEngine() {
  for (const st of [coastState, valleyState, adState3D, stState3D, invState3D, tsState3D, tnState3D]) {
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
  coastState = null;
  valleyState = null;
  adState3D = null;
  stState3D = null;
  invState3D = null;
  tsState3D = null;
  tnState3D = null;
}
