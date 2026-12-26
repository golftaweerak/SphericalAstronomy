/**
 * Aurora Real-World Engine v3 — Orbitable 3D Weather Front & Tropical Cyclone Dioramas (WebGL2)
 * ZERO PRIMITIVE TOYS Standard:
 *   - Multi-octave fbm2D / ridgeFbm2D heightmap terrain with closed geological cutaway skirts
 *   - Soft radial-FBM volumetric THREE.Sprite cloud billboards (48-64 sprites) + translucent rain veil curtains
 *   - Procedural water ripple texture on SST ocean surface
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
    const vFade = smoothstep(0.0, 0.16, v) * (1.0 - smoothstep(0.65, 1.0, v));
    for (let x = 0; x < w; x += 1) {
      const u = (x / (w - 1)) * 2.0 - 1.0;
      const hFade = 1.0 - smoothstep(0.18, 1.0, Math.abs(u));
      const streak = fbm2D(x * 0.24 + 2.0, y * 0.035 + 1.0, 3);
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
  tex.repeat.set(3.0, 1.8);
  tex.needsUpdate = true;
  texCache.waterRipple = tex;
  return tex;
}

// =========================================================================
// SLEEK 4-FACE DART TIP & RIBBON HELPERS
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

function createFlowRibbon(colorHex, radius = 0.017, opacity = 0.76) {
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
    opacity: Math.min(0.96, opacity + 0.20)
  });
  const tip = new THREE.Mesh(getDartTipGeometry(), tipMat);
  const group = new THREE.Group();
  group.add(mesh, tip);
  group.userData = { mesh, tip, mat, tipMat, radius, curve: null };
  return group;
}

function updateFlowRibbon(ribbon, points, colorHex = null, headScale = 0.14, segs = 32) {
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
      const strata = Math.sin(vy * 14.0 + vx * 0.7) * 0.028;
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
// 1. WEATHER FRONT 3D ORBIT DIORAMA (Mode 3B: Cold, Warm, Stationary, Occluded)
// =========================================================================
let frState = null;

function frontGroundHeight(x, z) {
  const low = fbm2D(x * 0.72 + 2.4, z * 0.85 + 1.1, 5);
  const ridge = ridgeFbm2D(x * 1.15 + 5.1, z * 0.95 + 3.4, 4);
  const backRise = smoothstep(0.25, -1.25, z) * 0.28;
  return -0.26 + (low - 0.5) * 0.14 + backRise * (0.55 + ridge * 0.75);
}

function createTranslucentSlab(colorHex, opacity = 0.28) {
  const geo = new THREE.BoxGeometry(1, 1, 1);
  const mat = new THREE.MeshBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity,
    side: THREE.DoubleSide,
    depthWrite: false
  });
  return new THREE.Mesh(geo, mat);
}

function createWedgeMesh(colorHex, opacity = 0.34) {
  // Rebuilt vertices in place from 4 profile points [x, y] extruded along z in [-zHalf, +zHalf]
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(24 * 3), 3));
  const mat = new THREE.MeshBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity,
    side: THREE.DoubleSide,
    depthWrite: false
  });
  return new THREE.Mesh(geo, mat);
}

function setQuadWedge(mesh, p0, p1, p2, p3, zHalf = 1.18) {
  const arr = mesh.geometry.attributes.position.array;
  const f = (i, x, y, z) => { arr[i * 3] = x; arr[i * 3 + 1] = y; arr[i * 3 + 2] = z; };
  // Front face
  f(0, p0[0], p0[1], zHalf); f(1, p1[0], p1[1], zHalf); f(2, p2[0], p2[1], zHalf);
  f(3, p0[0], p0[1], zHalf); f(4, p2[0], p2[1], zHalf); f(5, p3[0], p3[1], zHalf);
  // Back face
  f(6, p0[0], p0[1], -zHalf); f(7, p2[0], p2[1], -zHalf); f(8, p1[0], p1[1], -zHalf);
  f(9, p0[0], p0[1], -zHalf); f(10, p3[0], p3[1], -zHalf); f(11, p2[0], p2[1], -zHalf);
  // Top/Slope face (p3 -> p2)
  f(12, p3[0], p3[1], zHalf); f(13, p2[0], p2[1], zHalf); f(14, p2[0], p2[1], -zHalf);
  f(15, p3[0], p3[1], zHalf); f(16, p2[0], p2[1], -zHalf); f(17, p3[0], p3[1], -zHalf);
  // Front/Slope cap (p1 -> p2)
  f(18, p1[0], p1[1], zHalf); f(19, p1[0], p1[1], -zHalf); f(20, p2[0], p2[1], -zHalf);
  f(21, p1[0], p1[1], zHalf); f(22, p2[0], p2[1], -zHalf); f(23, p2[0], p2[1], zHalf);
  mesh.geometry.attributes.position.needsUpdate = true;
  mesh.geometry.computeVertexNormals();
}

function initFrontScene() {
  if (frState) return frState;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 1.5, 0.1, 45);

  const hemi = new THREE.HemisphereLight(0xe0f2fe, 0x0f172a, 1.0);
  const sun = new THREE.DirectionalLight(0xfff7ed, 1.48);
  sun.position.set(-4.0, 6.8, 5.0);
  const rim = new THREE.DirectionalLight(0x38bdf8, 0.44);
  rim.position.set(4.5, 2.5, -4.5);
  scene.add(hemi, sun, rim);

  const xMin = -3.0;
  const xMax = 3.0;
  const zMin = -1.25;
  const zMax = 1.25;
  const bedY = -0.85;

  const terrain = buildHeightmapDiorama(xMin, xMax, zMin, zMax, 80, 48, frontGroundHeight, bedY, (_x, y, z, slope, out) => {
    if (slope > 0.34 || z < -0.95) {
      lerpColorHex([82, 98, 106], [126, 142, 152], clamp((y + 0.3) * 1.4, 0, 1), out);
    } else if (y > -0.10) {
      lerpColorHex([44, 122, 68], [94, 138, 72], clamp((y + 0.25) * 1.6, 0, 1), out);
    } else {
      lerpColorHex([24, 108, 60], [52, 138, 76], clamp((y + 0.4) * 1.8, 0, 1), out);
    }
  });
  scene.add(terrain.group);

  // Miniature weather station cabin (architectural shelter + pitched slab + thin mast)
  const station = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(0.24, 0.18, 0.18),
    new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.72 })
  );
  body.position.y = 0.09;
  const roof = new THREE.Mesh(
    new THREE.BoxGeometry(0.30, 0.04, 0.24),
    new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.55 })
  );
  roof.position.y = 0.19;
  const mast = new THREE.Mesh(
    new THREE.CylinderGeometry(0.008, 0.010, 0.34, 6),
    new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.4, roughness: 0.4 })
  );
  mast.position.set(0.14, 0.17, 0);
  const cup = new THREE.Mesh(
    new THREE.BoxGeometry(0.09, 0.015, 0.015),
    new THREE.MeshBasicMaterial({ color: 0xf59e0b })
  );
  cup.position.set(0.14, 0.33, 0);
  station.add(body, roof, mast, cup);
  scene.add(station);

  // Translucent 3D air-mass wedges + boundary highlight line
  const coldWedge = createWedgeMesh(0x2563eb, 0.22);
  const coolWedge = createWedgeMesh(0x38bdf8, 0.18);
  const warmWedge = createWedgeMesh(0xf97316, 0.18);
  const frontLineGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()]);
  const frontLineMat = new THREE.LineBasicMaterial({ color: 0x60a5fa });
  const frontLine = new THREE.Line(frontLineGeo, frontLineMat);
  scene.add(coldWedge, coolWedge, warmWedge, frontLine);

  // Airflow CatmullRomCurve3 ribbons
  const ribA = createFlowRibbon(0x60a5fa, 0.016, 0.78);
  const ribB = createFlowRibbon(0xfb923c, 0.017, 0.80);
  const ribC = createFlowRibbon(0xf87171, 0.015, 0.74);
  scene.add(ribA, ribB, ribC);

  // 96 animated glowing GPU flow particles
  const flowN = 96;
  const flowGeo = new THREE.BufferGeometry();
  flowGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(flowN * 3), 3));
  flowGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(flowN * 3), 3));
  const flowPts = new THREE.Points(flowGeo, new THREE.PointsMaterial({
    map: getGlowDotTexture(),
    vertexColors: true,
    size: 0.13,
    transparent: true,
    opacity: 0.90,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  }));
  scene.add(flowPts);

  // 48-sprite convective Cb anvil cloud (for cold / stationary / occluded)
  const cbBank = createLayeredPuffBank(48, (i) => {
    if (i < 14) {
      const u = ((i * 0.6180339887) % 1) - 0.5;
      const v = ((i * 0.7548776662) % 1) - 0.5;
      return { x: u * 1.12, y: 0.06 + (i % 3) * 0.04, z: v * 0.72, sx: 0.68, sy: 0.34, col: i % 2 === 0 ? 0x475569 : 0x334155, op: 0.68 };
    }
    if (i < 30) {
      const h = (i - 14) / 15;
      const u = ((i * 0.4142135623) % 1) - 0.5;
      const v = ((i * 0.7320508075) % 1) - 0.5;
      return { x: u * lerp(0.55, 0.75, h), y: 0.22 + h * 0.62, z: v * 0.52, sx: 0.60, sy: 0.44, col: h > 0.5 ? 0xe2e8f0 : 0x94a3b8, op: 0.64 };
    }
    const ang = ((i - 30) / 18) * Math.PI * 2;
    const rad = 0.25 + ((i % 4) * 0.16);
    return {
      x: Math.cos(ang) * rad * 1.38,
      y: 0.90 + (1 - clamp(rad, 0, 1)) * 0.16,
      z: Math.sin(ang) * rad * 0.78,
      sx: 0.72,
      sy: 0.36,
      col: i % 3 === 0 ? 0xfffdf5 : 0xf8fafc,
      op: 0.72
    };
  });

  // 4-stage layered clouds for warm front (Ns -> As -> Cs -> Ci)
  const warmBank = createLayeredPuffBank(44, (i) => {
    const f = i / 43;
    const lx = f * 3.1;
    const ly = 0.08 + f * 0.92;
    const lz = (((i * 0.7548776662) % 1) - 0.5) * 1.05;
    const isHigh = f > 0.6;
    return {
      x: lx,
      y: ly,
      z: lz,
      sx: isHigh ? 0.95 : 0.76,
      sy: isHigh ? 0.16 : 0.28,
      col: f < 0.25 ? 0x475569 : (f < 0.55 ? 0x94a3b8 : 0xf1f5f9),
      op: isHigh ? 0.54 : 0.64
    };
  });
  scene.add(cbBank.group, warmBank.group);

  // Soft rain veil curtain + 160 slanting raindrop streaks
  const veilMat = new THREE.MeshBasicMaterial({
    map: getRainVeilTexture(),
    transparent: true,
    opacity: 0.72,
    side: THREE.DoubleSide,
    depthWrite: false
  });
  const veilGeo = new THREE.PlaneGeometry(1.15, 0.85);
  const veilA = new THREE.Mesh(veilGeo, veilMat);
  const veilB = new THREE.Mesh(veilGeo, veilMat);
  veilB.rotation.y = Math.PI * 0.38;
  const veilGroup = new THREE.Group();
  veilGroup.add(veilA, veilB);
  scene.add(veilGroup);

  const rainN = 160;
  const rainGeo = new THREE.BufferGeometry();
  rainGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(rainN * 6), 3));
  const rainLines = new THREE.LineSegments(rainGeo, new THREE.LineBasicMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.62 }));
  scene.add(rainLines);

  frState = {
    scene, camera, station, coldWedge, coolWedge, warmWedge, frontLine, frontLineMat,
    ribA, ribB, ribC, flowGeo, flowN, cbBank, warmBank, veilGroup, veilMat, rainGeo, rainN, rainLines
  };
  return frState;
}

export function renderFrontDiorama3D(ctx, rect, frontState, cameraOpts = {}, timeSec = 0, opts = {}) {
  const renderer = getSharedWebGLRenderer();
  if (!renderer || typeof document === 'undefined') return { rendered: false };
  const s = initFrontScene();
  const dpr = Math.max(1, Math.min(2, opts.dpr || 1));
  const w = Math.max(64, Math.round(rect.w));
  const h = Math.max(64, Math.round(rect.h));
  setSharedRendererSize(w, h, dpr);

  const yawRad = (cameraOpts.frontYawDeg ?? -14) * DEG2RAD;
  const pitchRad = clamp(cameraOpts.frontPitchDeg ?? 18, 4, 72) * DEG2RAD;
  const aspect = w / h;
  const aspectFit = aspect < 1.58 ? clamp(1.58 / Math.max(0.75, aspect), 1.0, 1.55) : 1.0;
  const dist = (8.3 * aspectFit) / clamp(cameraOpts.frontZoom ?? 1.0, 0.68, 1.85);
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

  const fType = frontState.front?.id || 'cold';
  const fx = lerp(-2.2, 2.2, frontState.frontPosNorm ?? 0.52);
  const stX = lerp(-2.4, 2.4, frontState.stationX ?? 0.58);
  const stY = frontGroundHeight(stX, 0.45);
  s.station.position.set(stX, stY, 0.45);

  const baseY = -0.22;
  const topY = 1.48;
  const zH = 1.15;
  const linePos = s.frontLine.geometry.attributes.position;
  const activeCurves = [];
  let rainCx = fx;
  let rainW = 1.05;
  let cloudAnchorY = 1.32;

  if (fType === 'cold') {
    const slopeTop = Math.max(-2.95, fx - 0.85);
    s.coldWedge.visible = true; s.coolWedge.visible = false; s.warmWedge.visible = true;
    setQuadWedge(s.coldWedge, [-2.98, baseY], [fx, baseY], [slopeTop, topY], [-2.98, topY], zH);
    setQuadWedge(s.warmWedge, [fx, baseY], [2.98, baseY], [2.98, topY], [slopeTop, topY], zH);
    linePos.setXYZ(0, fx, baseY + 0.02, zH + 0.02);
    linePos.setXYZ(1, (fx + slopeTop) * 0.5 + 0.14, (baseY + topY) * 0.5, zH + 0.02);
    linePos.setXYZ(2, slopeTop, topY, zH + 0.02);
    s.frontLineMat.color.setHex(0x60a5fa);

    const cA = updateFlowRibbon(s.ribA, [[Math.max(-2.7, fx - 1.35), 0.12, 0.25], [fx - 0.55, 0.06, 0.25], [fx - 0.08, 0.14, 0.25]], 0x60a5fa, 0.14);
    const cB = updateFlowRibbon(s.ribB, [[fx + 0.55, 0.08, 0.22], [fx + 0.16, 0.42, 0.22], [fx + 0.28, 1.18, 0.22]], 0xf87171, 0.14);
    s.ribC.visible = false;
    if (cA) activeCurves.push({ curve: cA, col: 0x93c5fd });
    if (cB) activeCurves.push({ curve: cB, col: 0xfca5a5 });

    s.cbBank.group.visible = true;
    s.warmBank.group.visible = false;
    s.cbBank.group.position.set(fx + 0.16, 0.34, 0);
    s.cbBank.group.scale.set(1.05, 1.05, 1.0);
    rainCx = fx + 0.12;
    cloudAnchorY = 1.44;
  } else if (fType === 'warm') {
    const slopeRight = Math.min(2.95, fx + 2.55);
    s.coldWedge.visible = true; s.coolWedge.visible = false; s.warmWedge.visible = true;
    setQuadWedge(s.coldWedge, [fx, baseY], [2.98, baseY], [2.98, 0.92], [slopeRight, 0.92], zH);
    setQuadWedge(s.warmWedge, [-2.98, baseY], [fx, baseY], [slopeRight, 0.92], [-2.98, topY], zH);
    linePos.setXYZ(0, fx, baseY + 0.02, zH + 0.02);
    linePos.setXYZ(1, lerp(fx, slopeRight, 0.5), lerp(baseY, 0.92, 0.5), zH + 0.02);
    linePos.setXYZ(2, slopeRight, 0.92, zH + 0.02);
    s.frontLineMat.color.setHex(0xf87171);

    const cA = updateFlowRibbon(s.ribA, [[fx + 0.35, 0.04, 0.25], [fx + 1.05, 0.02, 0.25], [fx + 1.65, 0.04, 0.25]], 0x60a5fa, 0.13);
    const cB = updateFlowRibbon(s.ribB, [[fx - 0.95, 0.14, 0.25], [fx + 0.12, 0.56, 0.25], [Math.min(2.75, fx + 1.95), 1.12, 0.25]], 0xfb923c, 0.14);
    s.ribC.visible = false;
    if (cA) activeCurves.push({ curve: cA, col: 0x93c5fd });
    if (cB) activeCurves.push({ curve: cB, col: 0xfdba74 });

    s.cbBank.group.visible = false;
    s.warmBank.group.visible = true;
    s.warmBank.group.position.set(fx - 0.25, 0.34, 0);
    rainCx = fx + 0.65;
    rainW = 1.65;
    cloudAnchorY = 1.38;
  } else if (fType === 'stationary') {
    const midX = lerp(-0.55, 0.55, frontState.frontPosNorm ?? 0.52);
    s.coldWedge.visible = true; s.coolWedge.visible = false; s.warmWedge.visible = true;
    setQuadWedge(s.coldWedge, [-2.98, baseY], [midX, baseY], [midX - 0.32, topY], [-2.98, topY], zH);
    setQuadWedge(s.warmWedge, [midX, baseY], [2.98, baseY], [2.98, topY], [midX - 0.32, topY], zH);
    linePos.setXYZ(0, midX, baseY + 0.02, zH + 0.02);
    linePos.setXYZ(1, midX - 0.16, (baseY + topY) * 0.5, zH + 0.02);
    linePos.setXYZ(2, midX - 0.32, topY, zH + 0.02);
    s.frontLineMat.color.setHex(0xa855f7);

    const cA = updateFlowRibbon(s.ribA, [[midX - 1.45, 0.12, 0.26], [midX - 0.72, 0.08, 0.26], [midX - 0.16, 0.12, 0.26]], 0x60a5fa, 0.13);
    const cB = updateFlowRibbon(s.ribB, [[midX + 1.45, 0.12, 0.26], [midX + 0.72, 0.08, 0.26], [midX + 0.16, 0.16, 0.26]], 0xfb923c, 0.13);
    const cC = updateFlowRibbon(s.ribC, [[midX, 0.24, 0.24], [midX - 0.05, 0.65, 0.24], [midX - 0.02, 1.05, 0.24]], 0xc084fc, 0.13);
    if (cA) activeCurves.push({ curve: cA, col: 0x93c5fd });
    if (cB) activeCurves.push({ curve: cB, col: 0xfdba74 });
    if (cC) activeCurves.push({ curve: cC, col: 0xd8b4fe });

    s.cbBank.group.visible = true;
    s.warmBank.group.visible = false;
    s.cbBank.group.position.set(midX, 0.32, 0);
    s.cbBank.group.scale.set(1.15, 0.96, 1.0);
    rainCx = midX;
    rainW = 1.4;
    cloudAnchorY = 1.32;
  } else {
    // Occluded: cold overtakes cool, lifting warm pocket aloft
    s.coldWedge.visible = true; s.coolWedge.visible = true; s.warmWedge.visible = true;
    setQuadWedge(s.coldWedge, [-2.98, baseY], [fx, baseY], [fx + 0.16, 0.44], [-2.98, topY], zH);
    setQuadWedge(s.coolWedge, [fx, baseY], [2.98, baseY], [2.98, topY], [fx + 0.16, 0.44], zH);
    setQuadWedge(s.warmWedge, [fx + 0.16, 0.44], [fx + 1.15, topY], [fx - 0.95, topY], [fx + 0.16, 0.44], zH);
    linePos.setXYZ(0, fx, baseY + 0.02, zH + 0.02);
    linePos.setXYZ(1, fx + 0.16, 0.44, zH + 0.02);
    linePos.setXYZ(2, fx - 0.85, topY, zH + 0.02);
    s.frontLineMat.color.setHex(0xc084fc);

    const cA = updateFlowRibbon(s.ribA, [[fx - 1.35, 0.10, 0.25], [fx - 0.55, 0.06, 0.25], [fx - 0.05, 0.14, 0.25]], 0x60a5fa, 0.13);
    const cB = updateFlowRibbon(s.ribB, [[fx + 0.14, 0.48, 0.24], [fx + 0.10, 0.88, 0.24], [fx + 0.04, 1.30, 0.24]], 0xfb923c, 0.14);
    s.ribC.visible = false;
    if (cA) activeCurves.push({ curve: cA, col: 0x93c5fd });
    if (cB) activeCurves.push({ curve: cB, col: 0xfdba74 });

    s.cbBank.group.visible = true;
    s.warmBank.group.visible = false;
    s.cbBank.group.position.set(fx + 0.08, 0.40, 0);
    s.cbBank.group.scale.set(1.18, 1.04, 1.0);
    rainCx = fx + 0.12;
    rainW = 1.4;
    cloudAnchorY = 1.44;
  }
  linePos.needsUpdate = true;

  // Stream GPU flow particles along active ribbons
  const fPos = s.flowGeo.attributes.position.array;
  const fCol = s.flowGeo.attributes.color.array;
  const tmpPt = new THREE.Vector3();
  const cFlow = new THREE.Color();
  for (let i = 0; i < s.flowN; i += 1) {
    if (!activeCurves.length) break;
    const item = activeCurves[i % activeCurves.length];
    const u = ((i / s.flowN) * 2.5 + timeSec * 0.28) % 1;
    item.curve.getPointAt(u, tmpPt);
    fPos[i * 3] = tmpPt.x;
    fPos[i * 3 + 1] = tmpPt.y;
    fPos[i * 3 + 2] = tmpPt.z + (((i * 0.6180339887) % 1) - 0.5) * 0.16;
    cFlow.setHex(item.col);
    fCol[i * 3] = cFlow.r; fCol[i * 3 + 1] = cFlow.g; fCol[i * 3 + 2] = cFlow.b;
  }
  s.flowGeo.attributes.position.needsUpdate = true;
  s.flowGeo.attributes.color.needsUpdate = true;

  // Rain veil & 160 raindrop streaks
  const rInt = clamp(frontState.rainIntensity ?? 0.5, 0, 1);
  s.veilGroup.visible = rInt > 0.08;
  s.veilGroup.position.set(rainCx, 0.08, 0);
  s.veilGroup.scale.set(rainW, 0.72, 1.0);
  s.veilMat.opacity = clamp(rInt * 0.76, 0, 0.80);

  const rArr = s.rainGeo.attributes.position.array;
  const nDrops = Math.round(s.rainN * rInt);
  for (let i = 0; i < s.rainN; i += 1) {
    if (i >= nDrops) { rArr.fill(0, i * 6, i * 6 + 6); continue; }
    const rx = rainCx + (((i * 0.6180339887) % 1) - 0.5) * rainW * 1.02;
    const rz = (((i * 0.7548776662) % 1) - 0.5) * 0.75;
    const p = ((i / s.rainN) + timeSec * 0.72) % 1;
    const ry = 0.42 - p * 0.68;
    rArr[i * 6] = rx; rArr[i * 6 + 1] = ry; rArr[i * 6 + 2] = rz;
    rArr[i * 6 + 3] = rx - 0.04; rArr[i * 6 + 4] = Math.max(-0.26, ry - 0.12); rArr[i * 6 + 5] = rz;
  }
  s.rainGeo.attributes.position.needsUpdate = true;

  renderer.render(s.scene, s.camera);
  ctx.drawImage(renderer.domElement, rect.x, rect.y, w, h);

  const tmp = new THREE.Vector3();
  const project3D = (x, y, z) => projectWorldPt(x, y, z, s.camera, rect, tmp);
  return {
    rendered: true,
    project3D,
    anchors: {
      coldAir: project3D(fType === 'warm' ? Math.min(2.2, fx + 1.35) : Math.max(-2.2, fx - 1.2), 0.18, 0.9),
      warmAir: project3D(fType === 'warm' ? Math.max(-2.1, fx - 1.1) : Math.min(2.1, fx + 1.2), fType === 'occluded' ? 1.12 : 0.34, 0.9),
      frontTip: project3D(fx, baseY + 0.05, zH),
      station: project3D(stX + 0.14, stY + 0.44, 0.45),
      cloudTop: project3D(rainCx, cloudAnchorY, 0)
    }
  };
}

// =========================================================================
// 2. TROPICAL CYCLONE 3D VORTEX DIORAMA (Mode 4B: South China Sea -> Vietnam -> Thailand)
// =========================================================================
let cyState = null;

function initCycloneScene() {
  if (cyState) return cyState;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 1.5, 0.1, 50);

  const hemi = new THREE.HemisphereLight(0xe0f2fe, 0x0f172a, 1.0);
  const sun = new THREE.DirectionalLight(0xfff7ed, 1.5);
  sun.position.set(-3.2, 7.2, 5.2);
  const rim = new THREE.DirectionalLight(0x38bdf8, 0.46);
  rim.position.set(4.5, 2.5, -4.8);
  scene.add(hemi, sun, rim);

  const xMin = -3.3;
  const xMax = 3.3;
  const zMin = -1.35;
  const zMax = 1.35;
  const seaY = 0.02;
  const bedY = -0.92;

  // Continuous 96x64 FBM: West Thailand plains -> Annamite ridged highlands -> South China Sea
  const cyHeightFn = (x, z) => {
    const nLow = fbm2D(x * 1.1 + 1.7, z * 1.2 + 3.1, 5);
    const nRidge = ridgeFbm2D(x * 1.85 + 6.2, z * 1.65 + 1.4, 5);
    if (x < -0.35) {
      const coast = smoothstep(-0.35, -0.78, x);
      const annamite = Math.exp(-Math.pow((x + 1.12) / 0.48, 2.0)) * (0.48 + nRidge * 0.72);
      const thaiPlain = smoothstep(-1.6, -2.5, x) * (0.14 + nLow * 0.16);
      return lerp(bedY + 0.14, seaY + 0.12 + annamite + thaiPlain + (nLow - 0.5) * 0.08, coast);
    }
    const shelf = smoothstep(0.65, -0.35, x);
    return bedY + 0.06 + shelf * 0.36 + nLow * 0.08;
  };
  const terrain = buildHeightmapDiorama(xMin, xMax, zMin, zMax, 96, 64, cyHeightFn, bedY, (x, y, _z, slope, out) => {
    if (y < seaY - 0.06) {
      lerpColorHex([16, 30, 50], [64, 86, 108], smoothstep(bedY, seaY - 0.06, y), out);
    } else if (y < seaY + 0.12) {
      lerpColorHex([194, 174, 128], [160, 142, 98], clamp(slope * 2.0, 0, 1), out);
    } else if (y > seaY + 0.54 || slope > 0.36) {
      lerpColorHex([82, 108, 76], [122, 130, 136], clamp((y - seaY - 0.40) * 1.6, 0, 1), out);
    } else {
      lerpColorHex([28, 124, 62], [68, 152, 74], clamp(x < -1.8 ? 0.55 : 0.25, 0, 1), out);
    }
  });
  scene.add(terrain.group);

  // Rippled SST Ocean Surface (x in [-0.35, 3.3])
  const oceanW = 3.72;
  const oceanD = zMax - zMin;
  const topGeo = new THREE.PlaneGeometry(oceanW, oceanD, 44, 24);
  topGeo.rotateX(-Math.PI * 0.5);
  topGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(topGeo.attributes.position.count * 3), 3));
  const rippleTex = getWaterRippleTexture();
  const topMesh = new THREE.Mesh(topGeo, new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.84,
    roughness: 0.18,
    metalness: 0.06,
    bumpMap: rippleTex,
    bumpScale: 0.028,
    side: THREE.DoubleSide
  }));
  topMesh.position.set(1.44, seaY, 0);
  scene.add(topMesh);

  // Translucent sea volume
  const volMat = new THREE.MeshStandardMaterial({ color: 0x0369a1, transparent: true, opacity: 0.28, depthWrite: false });
  const volMesh = new THREE.Mesh(new THREE.BoxGeometry(oceanW - 0.02, seaY - bedY - 0.08, oceanD - 0.02), volMat);
  volMesh.position.set(1.44, (seaY + bedY + 0.06) * 0.5, 0);
  scene.add(volMesh);

  // Cyclone Vortex Group (hollow eye + 64 layered sprites + 3 outer spiral rainbands + CCW ribbons + 240 GPU particles)
  const vortex = new THREE.Group();
  const spinGroup = new THREE.Group();
  vortex.add(spinGroup);

  const cloudTex = getCloudPuffTexture();
  const sprites = [];
  for (let i = 0; i < 64; i += 1) {
    const mat = new THREE.SpriteMaterial({
      map: cloudTex,
      color: 0xf1f5f9,
      transparent: true,
      opacity: 0.62,
      depthWrite: false
    });
    const sp = new THREE.Sprite(mat);
    spinGroup.add(sp);
    sprites.push(sp);
  }

  // 240 glowing CCW vortex flow particles
  const pCount = 240;
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pCount * 3), 3));
  pGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(pCount * 3), 3));
  const pPts = new THREE.Points(pGeo, new THREE.PointsMaterial({
    map: getGlowDotTexture(),
    vertexColors: true,
    size: 0.12,
    transparent: true,
    opacity: 0.88,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  }));
  vortex.add(pPts);

  // Sinking warm dry air arrow in Eye + 2 rising latent heat inflow ribbons
  const eyeSinkRib = createFlowRibbon(0xfde047, 0.015, 0.84);
  const heatRibA = createFlowRibbon(0xf97316, 0.014, 0.72);
  const heatRibB = createFlowRibbon(0xf97316, 0.014, 0.72);
  const outflowRib = createFlowRibbon(0x93c5fd, 0.014, 0.66);
  vortex.add(eyeSinkRib, heatRibA, heatRibB, outflowRib);

  scene.add(vortex);

  cyState = {
    scene, camera, topGeo, rippleTex, volMat, vortex, spinGroup, sprites,
    pGeo, pCount, eyeSinkRib, heatRibA, heatRibB, outflowRib, seaY, bedY
  };
  return cyState;
}

export function renderCycloneDiorama3D(ctx, rect, cy, cameraOpts = {}, timeSec = 0, opts = {}) {
  const renderer = getSharedWebGLRenderer();
  if (!renderer || typeof document === 'undefined') return { rendered: false };
  const s = initCycloneScene();
  const dpr = Math.max(1, Math.min(2, opts.dpr || 1));
  const w = Math.max(64, Math.round(rect.w));
  const h = Math.max(64, Math.round(rect.h));
  setSharedRendererSize(w, h, dpr);

  const yawRad = (cameraOpts.cycYawDeg ?? -18) * DEG2RAD;
  const pitchRad = clamp(cameraOpts.cycPitchDeg ?? 28, 8, 76) * DEG2RAD;
  const aspect = w / h;
  const aspectFit = aspect < 1.62 ? clamp(1.62 / Math.max(0.75, aspect), 1.0, 1.56) : 1.0;
  const dist = (8.6 * aspectFit) / clamp(cameraOpts.cycZoom ?? 1.0, 0.68, 1.85);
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

  // Rippled SST ocean colored dynamically by 26.5°C threshold
  s.rippleTex.offset.set(-timeSec * 0.04, timeSec * 0.025);
  const warmT = clamp((cy.sstC - 23.0) / 8.0, 0, 1);
  const pos = s.topGeo.attributes.position;
  const col = s.topGeo.attributes.color;
  const cTmp = new THREE.Color();
  for (let i = 0; i < pos.count; i += 1) {
    const lx = pos.getX(i);
    const lz = pos.getZ(i);
    const wave = Math.sin(lx * 3.0 + timeSec * 2.2) * 0.018 + Math.cos(lz * 2.6 - timeSec * 1.6) * 0.014;
    pos.setY(i, wave);
    lerpColorHex([18, 90, 146], [16, 190, 186], warmT * 0.90, cTmp);
    col.setXYZ(i, cTmp.r, cTmp.g, cTmp.b);
  }
  pos.needsUpdate = true;
  col.needsUpdate = true;
  s.topGeo.computeVertexNormals();

  // Vortex horizontal track (crosses Vietnam coast x = -0.35 exactly at landfallPct === 20%)
  const lf = (cy.landfallPct ?? 0) / 100;
  const vx = lf <= 0.20 ? lerp(2.05, -0.35, lf / 0.20) : lerp(-0.35, -2.35, (lf - 0.20) / 0.80);
  const baseTerrainY = Math.max(s.seaY, vx < -0.35 ? 0.26 : s.seaY);
  const intensity = clamp(cy.rainBandIntensity ?? 0.7, 0.22, 1.0);
  const eyeOpen = Boolean(cy.eyeVisible);
  const eyeR = eyeOpen ? 0.28 + intensity * 0.08 : 0.05;
  const wallH = 0.65 + intensity * 0.82;

  s.vortex.position.set(vx, baseTerrainY + 0.06, 0);
  // Northern Hemisphere CCW rotation around +Y axis
  s.spinGroup.rotation.y = timeSec * (0.45 + intensity * 0.55);

  // Arrange 64 layered sprites: 24 hollow Eyewall base/mid, 18 sunlit anvil crown, 22 outer spiral rainbands
  for (let i = 0; i < s.sprites.length; i += 1) {
    const sp = s.sprites[i];
    if (i < 24) {
      const ang = (i / 24) * Math.PI * 2;
      const layer = i % 3;
      const rad = eyeR + 0.14 + layer * 0.10;
      sp.position.set(Math.cos(ang) * rad, 0.16 + layer * (wallH * 0.26), Math.sin(ang) * rad);
      sp.scale.set(0.46 + layer * 0.08, 0.34 + intensity * 0.12, 1);
      sp.material.color.setHex(layer === 0 ? 0x475569 : (layer === 1 ? 0x94a3b8 : 0xe2e8f0));
      sp.material.opacity = 0.58 + intensity * 0.22;
    } else if (i < 42) {
      const ang = ((i - 24) / 18) * Math.PI * 2;
      const rad = eyeR + 0.30 + ((i % 3) * 0.18);
      sp.position.set(Math.cos(ang) * rad, wallH * 0.84 + ((i % 2) * 0.08), Math.sin(ang) * rad);
      sp.scale.set(0.62 + intensity * 0.22, 0.26 + intensity * 0.08, 1);
      sp.material.color.setHex(i % 2 === 0 ? 0xfffdf5 : 0xf1f5f9);
      sp.material.opacity = 0.64 + intensity * 0.18;
    } else {
      // 3 outer spiral rainband arms sweeping outward CCW
      const k = i - 42;
      const arm = k % 3;
      const t = Math.floor(k / 3) / 7;
      const ang = arm * ((Math.PI * 2) / 3) + t * 2.15;
      const rad = eyeR + 0.56 + t * 0.85;
      sp.position.set(Math.cos(ang) * rad, 0.16 + (1 - t) * wallH * 0.42, Math.sin(ang) * rad);
      sp.scale.set(0.52 - t * 0.10, 0.24, 1);
      sp.material.color.setHex(t < 0.45 ? 0x94a3b8 : 0xcbd5e1);
      sp.material.opacity = 0.36 + (1 - t) * 0.28;
    }
  }

  // 240 CCW spiraling inflow (bottom) & outflow (top) glowing GPU particles
  const pArr = s.pGeo.attributes.position.array;
  const cArr = s.pGeo.attributes.color.array;
  const pCol = new THREE.Color();
  for (let i = 0; i < s.pCount; i += 1) {
    const isUpper = i >= 170;
    const prog = ((i * 0.6180339887) + timeSec * (0.28 + intensity * 0.22)) % 1;
    const baseA = (i * 2.3999632) % (Math.PI * 2);
    const rad = isUpper ? lerp(eyeR + 0.12, 1.55, prog) : lerp(1.55, eyeR + 0.08, prog);
    const ang = isUpper ? (baseA - prog * 1.4 - timeSec * 0.5) : (baseA + prog * 2.8 + timeSec * 0.9);
    const py = isUpper ? wallH * 0.88 + (1 - prog) * 0.08 : lerp(0.10, wallH * 0.68, Math.pow(prog, 2.2));
    pArr[i * 3] = Math.cos(ang) * rad;
    pArr[i * 3 + 1] = py;
    pArr[i * 3 + 2] = Math.sin(ang) * rad;
    pCol.setHex(isUpper ? 0x93c5fd : (cy.code === 'TY' ? 0xfca5a5 : (cy.code === 'TS' ? 0xfde047 : 0x6ee7b7)));
    cArr[i * 3] = pCol.r; cArr[i * 3 + 1] = pCol.g; cArr[i * 3 + 2] = pCol.b;
  }
  s.pGeo.attributes.position.needsUpdate = true;
  s.pGeo.attributes.color.needsUpdate = true;

  // Eye sinking dry-air ribbon + latent heat inflow ribbons
  if (eyeOpen) {
    updateFlowRibbon(s.eyeSinkRib, [[0, wallH * 1.02, 0], [0.03, wallH * 0.52, 0.02], [0, 0.16, 0]], 0xfde047, 0.13, 18);
  } else {
    s.eyeSinkRib.visible = false;
  }
  if (!cy.onLand && cy.sstSufficient) {
    updateFlowRibbon(s.heatRibA, [[-eyeR - 0.65, 0.06, 0.42], [-eyeR - 0.28, 0.12, 0.36], [-eyeR - 0.14, wallH * 0.52, 0.18]], 0xf97316, 0.12, 20);
    updateFlowRibbon(s.heatRibB, [[eyeR + 0.65, 0.06, -0.42], [eyeR + 0.28, 0.12, -0.36], [eyeR + 0.14, wallH * 0.52, -0.18]], 0xf97316, 0.12, 20);
  } else {
    s.heatRibA.visible = false;
    s.heatRibB.visible = false;
  }
  updateFlowRibbon(s.outflowRib, [[eyeR + 0.16, wallH * 0.88, 0.20], [eyeR + 0.65, wallH * 0.94, 0.46], [eyeR + 1.25, wallH * 0.82, 0.24]], 0x93c5fd, 0.12, 20);

  renderer.render(s.scene, s.camera);
  ctx.drawImage(renderer.domElement, rect.x, rect.y, w, h);

  const tmp = new THREE.Vector3();
  const project3D = (x, y, z) => projectWorldPt(x, y, z, s.camera, rect, tmp);
  return {
    rendered: true,
    project3D,
    anchors: {
      eye: project3D(vx, baseTerrainY + wallH * 1.16, 0),
      eyewall: project3D(vx + eyeR + 0.42, baseTerrainY + wallH * 0.62, 0.35),
      sea: project3D(2.1, s.seaY + 0.08, 0.95),
      coast: project3D(-0.85, 0.72, 0),
      land: project3D(-2.35, 0.44, 0.55)
    }
  };
}

export function disposeWeatherDioramaEngine() {
  for (const st of [frState, cyState]) {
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
  frState = null;
  cyState = null;
}
