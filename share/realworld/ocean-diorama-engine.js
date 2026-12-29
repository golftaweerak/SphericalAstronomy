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
import {
  DEG2RAD, clamp, lerp, smoothstep, lerpColorHex,
  fbm2D, ridgeFbm2D,
  getCloudPuffTexture, getGlowDotTexture, getRainVeilTexture, getWaterRippleTexture,
  buildHeightmapDiorama, projectWorldPt,
  getSharedWebGLRenderer, setSharedRendererSize,
  createCloudShadowPatch, updateCloudShadowPatch,
  createInstancedForest, estimateTerrainSlope,
  DIORAMA_TONE_MAPPING, DIORAMA_TONE_EXPOSURE
} from './diorama-core.js?v=10';

// Deterministic inset coastal tree layouts (margin >= 0.35 from all cutaway edges)
const EKMAN_COAST_TREES = Array.from({ length: 18 }, (_, i) => {
  const u = (i * 0.6180339887) % 1;
  const v = (i * 0.7548776662) % 1;
  return {
    x: 1.56 + u * 0.40,
    z: -0.96 + v * 1.92,
    scale: 0.42 + ((i * 0.381966) % 1) * 0.20
  };
});

const ENSO_WEST_TREES = Array.from({ length: 18 }, (_, i) => {
  const u = (i * 0.6180339887) % 1;
  const v = (i * 0.7548776662) % 1;
  return {
    x: -3.06 + u * 0.42,
    z: -0.78 + v * 1.56,
    scale: 0.42 + ((i * 0.381966) % 1) * 0.20
  };
});

export function getOceanTreeAuditSpecs() {
  return [
    { name: '4C ekman-coast', bounds: { x0: -2.35, x1: 2.35, z0: -1.35, z1: 1.35 }, items: EKMAN_COAST_TREES },
    { name: '4B enso-west', bounds: { x0: -3.45, x1: 3.45, z0: -1.17, z1: 1.17 }, items: ENSO_WEST_TREES }
  ];
}

export const SLIM_VECTOR_SPEC_OCEAN = Object.freeze({
  shaftRadius: 0.013,
  headRadius: 0.038,
  headLength: 0.14
});

const _ocUp = new THREE.Vector3(0, 1, 0);
const _ocDir = new THREE.Vector3();
const _ocQuat = new THREE.Quaternion();
let _ocShaftGeo = null;
let _ocHeadGeo = null;

function buildOceanPrismGeo(rBot, rTop, height, sides = 8) {
  const pos = [];
  for (let i = 0; i < sides; i += 1) {
    const a0 = (i / sides) * Math.PI * 2;
    const a1 = ((i + 1) / sides) * Math.PI * 2;
    const c0 = Math.cos(a0); const s0 = Math.sin(a0);
    const c1 = Math.cos(a1); const s1 = Math.sin(a1);
    if (rTop > 1e-5) {
      pos.push(
        c0 * rBot, 0, s0 * rBot, c1 * rBot, 0, s1 * rBot, c1 * rTop, height, s1 * rTop,
        c0 * rBot, 0, s0 * rBot, c1 * rTop, height, s1 * rTop, c0 * rTop, height, s0 * rTop
      );
    } else {
      pos.push(c0 * rBot, 0, s0 * rBot, c1 * rBot, 0, s1 * rBot, 0, height, 0);
      pos.push(0, 0, 0, c1 * rBot, 0, s1 * rBot, c0 * rBot, 0, s0 * rBot);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  return geo;
}

function createSlimOceanVector(colorHex, scaleMult = 1.0) {
  if (!_ocShaftGeo) _ocShaftGeo = buildOceanPrismGeo(SLIM_VECTOR_SPEC_OCEAN.shaftRadius, SLIM_VECTOR_SPEC_OCEAN.shaftRadius, 1.0, 8);
  if (!_ocHeadGeo) _ocHeadGeo = buildOceanPrismGeo(SLIM_VECTOR_SPEC_OCEAN.headRadius, 0, SLIM_VECTOR_SPEC_OCEAN.headLength, 8);
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({
    color: colorHex, emissive: colorHex, emissiveIntensity: 0.36,
    roughness: 0.28, metalness: 0.12, transparent: false, depthWrite: true
  });
  const shaft = new THREE.Mesh(_ocShaftGeo, mat);
  const head = new THREE.Mesh(_ocHeadGeo, mat);
  group.add(shaft, head);
  group.userData = { shaft, head, mat, scaleMult };
  return group;
}

function setSlimOceanVector(vecObj, ax, ay, az, bx, by, bz, colorHex = null) {
  _ocDir.set(bx - ax, by - ay, bz - az);
  const len = _ocDir.length();
  if (len < 0.04) { vecObj.visible = false; return; }
  vecObj.visible = true;
  const { shaft, head, mat, scaleMult } = vecObj.userData;
  const rm = clamp(scaleMult, 0.72, 1.15);
  const headScale = Math.min(rm, (len * 0.36) / SLIM_VECTOR_SPEC_OCEAN.headLength);
  const effHeadLen = SLIM_VECTOR_SPEC_OCEAN.headLength * headScale;
  const shaftLen = Math.max(0.02, len - effHeadLen * 0.90);
  vecObj.position.set(ax, ay, az);
  _ocDir.normalize();
  _ocQuat.setFromUnitVectors(_ocUp, _ocDir);
  vecObj.quaternion.copy(_ocQuat);
  shaft.scale.set(rm, shaftLen, rm);
  head.position.set(0, shaftLen, 0);
  head.scale.set(headScale, headScale, headScale);
  if (colorHex !== null) {
    mat.color.setHex(colorHex);
    mat.emissive.setHex(colorHex);
  }
}

function createStreamlineSegments(count, segs = 6, opacity = 0.92) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * segs * 2 * 3), 3));
  geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(count * segs * 2 * 3), 3));
  const lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({
    vertexColors: true, transparent: true, opacity, depthWrite: false
  }));
  return { lines, geo, count, segs };
}

function writeCurveStreaks(streamObj, curveEntries, timeSec, speed, isDark, zSpread = 0.45, arcSpan = 0.24) {
  const pos = streamObj.geo.attributes.position.array;
  const col = streamObj.geo.attributes.color.array;
  const tailCol = new THREE.Color(isDark ? 0x0f172a : 0xdbeafe);
  const headCol = new THREE.Color();
  const pt0 = new THREE.Vector3();
  const pt1 = new THREE.Vector3();
  let vp = 0; let cp = 0;
  for (let i = 0; i < streamObj.count; i += 1) {
    if (!curveEntries.length) {
      for (let s = 0; s < streamObj.segs * 6; s += 1) { pos[vp++] = 0; col[cp++] = 0; }
      continue;
    }
    const entry = curveEntries[i % curveEntries.length];
    headCol.setHex(isDark ? entry.colDark : entry.colLight);
    const zOff = ((((i * 0.6180339887) % 1) - 0.5) * 2) * zSpread;
    const uHead = ((Math.floor(i / curveEntries.length) / Math.max(1, Math.ceil(streamObj.count / curveEntries.length))) + timeSec * speed) % 1;
    for (let s = 0; s < streamObj.segs; s += 1) {
      const f0 = (s + 1) / streamObj.segs;
      const f1 = s / streamObj.segs;
      const u0 = clamp(uHead - f0 * arcSpan, 0, 1);
      const u1 = clamp(uHead - f1 * arcSpan, 0, 1);
      if (u1 - u0 < 0.005) {
        pos[vp++] = 0; pos[vp++] = -99; pos[vp++] = 0;
        pos[vp++] = 0; pos[vp++] = -99; pos[vp++] = 0;
        cp += 6;
        continue;
      }
      entry.curve.getPointAt(u0, pt0);
      entry.curve.getPointAt(u1, pt1);
      pos[vp++] = pt0.x; pos[vp++] = pt0.y; pos[vp++] = pt0.z + zOff;
      pos[vp++] = pt1.x; pos[vp++] = pt1.y; pos[vp++] = pt1.z + zOff;
      const w0 = Math.pow(1 - f0, 1.15);
      const w1 = Math.pow(1 - f1, 1.15);
      col[cp++] = lerp(tailCol.r, headCol.r, w0);
      col[cp++] = lerp(tailCol.g, headCol.g, w0);
      col[cp++] = lerp(tailCol.b, headCol.b, w0);
      col[cp++] = lerp(tailCol.r, headCol.r, w1);
      col[cp++] = lerp(tailCol.g, headCol.g, w1);
      col[cp++] = lerp(tailCol.b, headCol.b, w1);
    }
  }
  streamObj.geo.attributes.position.needsUpdate = true;
  streamObj.geo.attributes.color.needsUpdate = true;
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
// VOLUMETRIC PROCEDURAL ANVIL Cb CLOUD (48 LAYERED THREE.Sprite BILLBOARDS)
// =========================================================================
function createSpriteAnvilCloud() {
  const group = new THREE.Group();
  const tex = getCloudPuffTexture();
  const sprites = [];
  const baseSprites = [];

  const pushPuff = (lx, ly, lz, sx, sy, colHex, op, isBase = false) => {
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
    if (isBase) baseSprites.push(sp);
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
      0.68,
      true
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

  return { cloudGroup: group, sprites, baseSprites, veilGroup, veilMat };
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
  terrain.group.renderOrder = 0;
  scene.add(terrain.group);

  // Forested coastal landmass (margin >= 0.35 from cutaway walls & shoreline)
  const coastForest = createInstancedForest(EKMAN_COAST_TREES, { biome: 'broadleaf' });
  coastForest.update(ekHeightFn, (it, y) => y > seaY + 0.08 && estimateTerrainSlope(ekHeightFn, it.x, it.z) < 0.80);
  scene.add(coastForest.group);

  // Subtle ripple-textured animated ocean top surface (depthWrite: false so underwater Ekman spiral stays 100% visible!)
  const segX = 32;
  const segZ = 22;
  const topGeo = new THREE.PlaneGeometry(oceanW, oceanD, segX, segZ);
  topGeo.rotateX(-Math.PI * 0.5);
  topGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(topGeo.attributes.position.count * 3), 3));
  const rippleTex = getWaterRippleTexture();
  const topMat = new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.56,
    roughness: 0.18,
    metalness: 0.06,
    bumpMap: rippleTex,
    bumpScale: 0.024,
    side: THREE.DoubleSide,
    depthWrite: false
  });
  const topMesh = new THREE.Mesh(topGeo, topMat);
  topMesh.position.set(oceanCx, seaY, 0);
  topMesh.renderOrder = 3;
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
  volMesh.renderOrder = 1;
  scene.add(volMesh);

  // Subtle glass cutaway edge outline
  const rimLine = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(oceanW, seaY - bedY - 0.06, oceanD)),
    new THREE.LineBasicMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.28 })
  );
  rimLine.position.set(oceanCx, (seaY + bedY + 0.06) * 0.5, 0);
  rimLine.renderOrder = 4;
  scene.add(rimLine);

  // Sloped 3D Thermocline translucent plane + front bright edge ribbon (polygonOffset prevents z-fighting)
  const thermoGeo = new THREE.PlaneGeometry(oceanW - 0.06, oceanD - 0.06, 20, 6);
  thermoGeo.rotateX(-Math.PI * 0.5);
  const thermoMat = new THREE.MeshStandardMaterial({
    color: 0xfde047,
    emissive: 0xf59e0b,
    emissiveIntensity: 0.38,
    transparent: true,
    opacity: 0.28,
    side: THREE.DoubleSide,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1
  });
  const thermoMesh = new THREE.Mesh(thermoGeo, thermoMat);
  thermoMesh.position.set(oceanCx, 0, 0);
  thermoMesh.renderOrder = 2;
  scene.add(thermoMesh);

  const thermoEdgeGeo = new THREE.BufferGeometry().setFromPoints(new Array(21).fill(0).map(() => new THREE.Vector3()));
  const thermoEdge = new THREE.Line(thermoEdgeGeo, new THREE.LineBasicMaterial({ color: 0xfef08a }));
  thermoEdge.renderOrder = 4;
  scene.add(thermoEdge);

  // Fine hexagonal prism mast & Ekman spiral vectors (ZERO CylinderGeometry!)
  const mastMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0, roughness: 0.45, metalness: 0.12, transparent: true, opacity: 0.78, depthWrite: true
  });
  const mast = new THREE.Mesh(
    buildOceanPrismGeo(0.008, 0.008, 0.88, 6),
    mastMat
  );
  mast.position.set(-0.62, seaY - 0.88, 0);
  mast.renderOrder = 5;
  scene.add(mast);

  const windVec = createSlimOceanVector(0xf59e0b, 1.0);
  const netVec = createSlimOceanVector(0x10b981, 1.0);
  windVec.renderOrder = 7; windVec.userData.shaft.renderOrder = 7; windVec.userData.head.renderOrder = 7;
  netVec.renderOrder = 7; netVec.userData.shaft.renderOrder = 7; netVec.userData.head.renderOrder = 7;
  const windStream = createStreamlineSegments(18, 5, 0.88);
  windStream.lines.renderOrder = 7;
  const vertStream = createStreamlineSegments(32, 6, 0.94);
  vertStream.lines.renderOrder = 5;
  const spiralVecs = [
    createSlimOceanVector(0x22d3ee, 1.06),
    createSlimOceanVector(0x38bdf8, 0.98),
    createSlimOceanVector(0x818cf8, 0.90),
    createSlimOceanVector(0xc084fc, 0.82)
  ];
  for (const sv of spiralVecs) {
    sv.userData.mat.emissiveIntensity = 0.42;
    sv.renderOrder = 6;
    sv.userData.shaft.renderOrder = 6;
    sv.userData.head.renderOrder = 6;
  }
  scene.add(windVec, netVec, windStream.lines, vertStream.lines, ...spiralVecs);

  const spiralTubeMat = new THREE.MeshBasicMaterial({
    color: 0xe0f2fe,
    transparent: true,
    opacity: 0.92,
    depthTest: true
  });
  const spiralTube = new THREE.Mesh(new THREE.BufferGeometry(), spiralTubeMat);
  spiralTube.renderOrder = 5;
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
  plumePts.renderOrder = 5;
  scene.add(plumePts);

  // Streamlined fish school
  const fishes = [];
  for (let i = 0; i < 7; i += 1) {
    const f = createSleekFish(0xe0f2fe);
    f.renderOrder = 5;
    scene.add(f);
    fishes.push(f);
  }

  ekState = {
    scene, camera, topGeo, topMat, rippleTex, thermoGeo, thermoMat, thermoEdge, mastMat,
    windVec, netVec, windStream, vertStream, spiralVecs, spiralTube, spiralTubeMat, lastSpiralKey: '',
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

  s.topMat.opacity = isDark ? 0.58 : 0.48;
  s.volMat.color.setHex(isDark ? 0x0369a1 : 0x0284c7);
  s.volMat.opacity = isDark ? 0.24 : 0.20;
  s.thermoMat.opacity = isDark ? 0.30 : 0.22;
  s.thermoMat.emissiveIntensity = isDark ? 0.42 : 0.20;
  s.mastMat.color.setHex(isDark ? 0xe2e8f0 : 0x334155);
  s.mastMat.opacity = isDark ? 0.65 : 0.80;
  s.spiralTubeMat.color.setHex(isDark ? 0xe0f2fe : 0x0369a1);
  const desiredEkBlend = isDark ? THREE.AdditiveBlending : THREE.NormalBlending;
  if (s.plumeMat.blending !== desiredEkBlend) {
    s.plumeMat.blending = desiredEkBlend;
    s.plumeMat.needsUpdate = true;
  }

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
  setSlimOceanVector(
    s.windVec,
    wMidX - wdx * windLen * 0.45, wY, -wdz * windLen * 0.45,
    wMidX + wdx * windLen * 0.55, wY, wdz * windLen * 0.55
  );

  // Animated surface wind streamline streaks aligned with windDirDeg
  const wPx = -wdz;
  const wPz = wdx;
  const windCurves = [-0.45, 0, 0.45].map((off) => ({
    curve: new THREE.CatmullRomCurve3([
      new THREE.Vector3(wMidX - wdx * 0.85 + wPx * off, wY, -wdz * 0.85 + wPz * off),
      new THREE.Vector3(wMidX + wPx * off, wY + 0.02, wPz * off),
      new THREE.Vector3(wMidX + wdx * 0.85 + wPx * off, wY, wdz * 0.85 + wPz * off)
    ]),
    colDark: 0xfbbf24,
    colLight: 0xd97706
  }));
  writeCurveStreaks(s.windStream, windCurves, timeSec, 0.35 + (ekman.windSpeedMs ?? 10) * 0.02, isDark, 0.14, 0.28);

  const hemiSign = Math.abs(ekman.latDeg ?? -15) < 2 ? 0 : ((ekman.latDeg ?? -15) > 0 ? 1 : -1);
  const mastX = -0.62;
  const wDir = ekman.windDirDeg ?? 0;
  const spiralCols = isDark
    ? [0x22d3ee, 0x38bdf8, 0x818cf8, 0xc084fc]
    : [0x0369a1, 0x1d4ed8, 0x4338ca, 0x7e22ce];
  for (let i = 0; i < 4; i += 1) {
    const depth = 0.08 + i * 0.22;
    const ang = (wDir + hemiSign * (45 + i * 45)) * DEG2RAD;
    const len = 0.88 * Math.exp(-i * 0.48);
    setSlimOceanVector(s.spiralVecs[i], mastX, s.seaY - depth, 0, mastX + Math.sin(ang) * len, s.seaY - depth, -Math.cos(ang) * len, spiralCols[i]);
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
  setSlimOceanVector(
    s.netVec,
    mastX, s.seaY + 0.07, 0,
    mastX + Math.sin(netAng) * netLen, s.seaY + 0.07, -Math.cos(netAng) * netLen,
    0x10b981
  );

  // Smooth animated 3D upwelling / downwelling streamline streaks + glowing plume (ZERO pipe arrows!)
  if (isNeutral) {
    s.vertStream.lines.visible = false;
    s.plumePts.visible = false;
  } else if (isUp) {
    s.vertStream.lines.visible = true;
    const upCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.65, s.bedY + 0.20, 0.22),
      new THREE.Vector3(0.18, s.bedY + 0.34, 0.22),
      new THREE.Vector3(0.56, -0.34, 0.22),
      new THREE.Vector3(0.32, s.seaY - 0.12, 0.22),
      new THREE.Vector3(-0.55, s.seaY - 0.08, 0.22)
    ]);
    writeCurveStreaks(s.vertStream, [{ curve: upCurve, colDark: 0x38bdf8, colLight: 0x0284c7 }], timeSec, 0.26 + intensity * 0.12, isDark, 0.68, 0.26);
    s.plumePts.visible = true;
    s.plumeMat.color.setHex(isDark ? 0x34d399 : 0x047857);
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
    s.vertStream.lines.visible = true;
    const dnCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.45, s.seaY - 0.08, 0.22),
      new THREE.Vector3(0.38, s.seaY - 0.10, 0.22),
      new THREE.Vector3(0.56, -0.22, 0.22),
      new THREE.Vector3(0.42, -0.72, 0.22),
      new THREE.Vector3(-0.22, s.bedY + 0.24, 0.22)
    ]);
    writeCurveStreaks(s.vertStream, [{ curve: dnCurve, colDark: 0xfb923c, colLight: 0xea580c }], timeSec, 0.24 + intensity * 0.12, isDark, 0.68, 0.26);
    s.plumePts.visible = true;
    s.plumeMat.color.setHex(isDark ? 0xfdba74 : 0xd97706);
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

  try {
    renderer.toneMapping = DIORAMA_TONE_MAPPING;
    renderer.toneMappingExposure = DIORAMA_TONE_EXPOSURE;
    renderer.render(s.scene, s.camera);
  } finally {
    renderer.toneMapping = DIORAMA_TONE_MAPPING;
    renderer.toneMappingExposure = DIORAMA_TONE_EXPOSURE;
  }
  ctx.drawImage(renderer.domElement, rect.x, rect.y, w, h);

  const tmp = new THREE.Vector3();
  const project3D = (x, y, z) => projectWorldPt(x, y, z, s.camera, rect, tmp);
  return {
    rendered: true,
    project3D,
    anchors: {
      wind: project3D(wMidX + wdx * 0.25, wY + 0.22, wdz * 0.25),
      netEkman: project3D(mastX + Math.sin(netAng) * 0.65, s.seaY + 0.20, -Math.cos(netAng) * 0.65),
      coast: project3D(1.80, s.seaY + 0.96, 0),
      thermocline: project3D(-1.62, baseThY + 0.08, 1.35),
      verticalFlow: project3D(0.55, -0.34, 0.92)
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

  // West coastline forest (Thailand/Indonesia: lush green La Niña -> dry amber El Niño)
  const westForest = createInstancedForest(ENSO_WEST_TREES, { biome: 'broadleaf' });
  westForest.canopyMesh?.material && (westForest.canopyMesh.material.vertexColors = false);
  westForest.update(
    enHeightFn,
    (it, y) => y > seaY + 0.08 && estimateTerrainSlope(enHeightFn, it.x, it.z) < 0.85,
    () => 0x229844
  );
  scene.add(westForest.group);

  // Cache vertex normals for fast West-terrain biome updates when ENSO phase changes
  const terrainNormAttr = terrain.topGeo.attributes.normal;
  const terrainColAttr = terrain.topGeo.attributes.color;

  // Dynamic SST Wave Surface with procedural water ripple texture (depthWrite: false for crisp underwater elements)
  const topGeo = new THREE.PlaneGeometry(oceanW, oceanD, 48, 20);
  topGeo.rotateX(-Math.PI * 0.5);
  topGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(topGeo.attributes.position.count * 3), 3));
  const rippleTex = getWaterRippleTexture();
  const topMat = new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.80,
    roughness: 0.18,
    metalness: 0.06,
    bumpMap: rippleTex,
    bumpScale: 0.024,
    side: THREE.DoubleSide,
    depthWrite: false
  });
  const topMesh = new THREE.Mesh(topGeo, topMat);
  topMesh.position.set(0, seaY, 0);
  topMesh.renderOrder = 3;
  scene.add(topMesh);

  // Translucent deep cold water cutaway box
  const volMesh = new THREE.Mesh(
    new THREE.BoxGeometry(oceanW - 0.04, seaY - bedY - 0.04, oceanD - 0.04),
    new THREE.MeshStandardMaterial({ color: 0x075985, transparent: true, opacity: 0.34, depthWrite: false })
  );
  volMesh.position.set(0, (seaY + bedY) * 0.5, 0);
  volMesh.renderOrder = 1;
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
  const thermoEnsoMesh = new THREE.Mesh(thermoGeo, thermoMat);
  thermoEnsoMesh.renderOrder = 2;
  scene.add(thermoEnsoMesh);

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

  // Smooth animated 3D Walker Circulation & Peru upwelling streamline streaks (ZERO rigid pipes!)
  const walkerStream = createStreamlineSegments(64, 6, 0.94);
  const upwellStream = createStreamlineSegments(24, 6, 0.94);
  walkerStream.lines.renderOrder = 6;
  upwellStream.lines.renderOrder = 5;
  scene.add(walkerStream.lines, upwellStream.lines);

  // Animated glowing flow particles along Walker Circulation curves
  const flowN = 96;
  const flowGeo = new THREE.BufferGeometry();
  flowGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(flowN * 3), 3));
  flowGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(flowN * 3), 3));
  const flowMat = new THREE.PointsMaterial({
    map: getGlowDotTexture(),
    vertexColors: true,
    size: 0.14,
    transparent: true,
    opacity: 0.90,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  const flowPts = new THREE.Points(flowGeo, flowMat);
  flowPts.renderOrder = 6;
  scene.add(flowPts);

  // 48 layered sprite anvil Cb cloud + translucent rain veil curtain + 160 rain streaks
  const { cloudGroup, baseSprites, veilGroup, veilMat } = createSpriteAnvilCloud();
  const cloudShadow = createCloudShadowPatch({ x0: -3.25, x1: 3.25, z0: -1.18, z1: 1.18 }, 18, 12);
  scene.add(cloudGroup, veilGroup, cloudShadow);

  const rainN = 160;
  const rainGeo = new THREE.BufferGeometry();
  rainGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(rainN * 6), 3));
  const rainMat = new THREE.LineBasicMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.64 });
  const rainLines = new THREE.LineSegments(rainGeo, rainMat);
  rainLines.renderOrder = 6;
  scene.add(rainLines);

  // Peru coastal plankton glow plume + streamlined fish school
  const pPlumeN = 48;
  const pPlumeGeo = new THREE.BufferGeometry();
  pPlumeGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pPlumeN * 3), 3));
  const pPlumeMat = new THREE.PointsMaterial({
    map: getGlowDotTexture(),
    color: 0x34d399,
    size: 0.14,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  const pPlumePts = new THREE.Points(pPlumeGeo, pPlumeMat);
  pPlumePts.renderOrder = 5;
  scene.add(pPlumePts);

  const fishes = [];
  for (let i = 0; i < 7; i += 1) {
    const f = createSleekFish(0xe0f2fe);
    f.renderOrder = 5;
    scene.add(f);
    fishes.push(f);
  }

  enState = {
    scene, camera, terrain, westForest, enHeightFn, terrainNormAttr, terrainColAttr, enColorFn, lastEb: -1,
    topGeo, rippleTex, thermoGeo, thermoEdge, warmFrontGeo,
    walkerStream, upwellStream,
    flowGeo, flowMat, flowN, cloudGroup, baseSprites, veilGroup, veilMat,
    rainLines, rainGeo, rainMat, rainN, pPlumeGeo, pPlumeMat, pPlumePts, pPlumeN, fishes, cloudShadow,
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
    const treeTint = lerpColorHex([34, 152, 68], [217, 119, 6], eb).getHex();
    s.westForest.update(
      s.enHeightFn,
      (it, y) => y > s.seaY + 0.08 && estimateTerrainSlope(s.enHeightFn, it.x, it.z) < 0.85,
      () => treeTint
    );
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
  updateCloudShadowPatch(s.cloudShadow, {
    cloudPos: [lowX, cloudBaseY + 0.35, 0],
    sunDir: [-3.4, 7.6, 5.4],
    radiusX: 1.18 * cScale,
    radiusZ: 0.78 * cScale,
    opacity: clamp(0.28 + (walker.rainIntensity ?? 0.9) * 0.16, 0.20, 0.44),
    heightFn: () => s.seaY,
    waterY: s.seaY
  });

  const isDark = opts.isDark !== false;
  // Soften dark storm base underside slightly in Light Mode so clouds stay crisp without murkiness
  for (let i = 0; i < s.baseSprites.length; i += 1) {
    const sm = s.baseSprites[i].material;
    sm.color.setHex(isDark ? (i % 2 === 0 ? 0x475569 : 0x334155) : (i % 2 === 0 ? 0x7b8ea3 : 0x64748b));
    sm.opacity = isDark ? 0.68 : 0.50;
  }
  const desiredBlend = isDark ? THREE.AdditiveBlending : THREE.NormalBlending;
  if (s.flowMat.blending !== desiredBlend) {
    s.flowMat.blending = desiredBlend;
    s.flowMat.needsUpdate = true;
  }
  s.flowMat.size = isDark ? 0.14 : 0.17;
  s.flowMat.opacity = isDark ? 0.90 : 0.96;
  s.rainMat.color.setHex(isDark ? 0x7dd3fc : 0x0284c7);
  s.rainMat.opacity = isDark ? 0.64 : 0.84;
  if (s.pPlumeMat.blending !== desiredBlend) {
    s.pPlumeMat.blending = desiredBlend;
    s.pPlumeMat.needsUpdate = true;
  }
  s.pPlumeMat.color.setHex(isDark ? 0x34d399 : 0x047857);

  const activeCurves = [];
  const mkCurve = (pts, colDark, colLight, beadDark, beadLight) => {
    const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(p[0], p[1], p[2])));
    activeCurves.push({ curve, colDark, colLight, beadDark, beadLight });
  };
  if (!isTwoCell) {
    mkCurve([[highX - 0.18, surfArrowY, 0], [(highX + lowX) * 0.5, surfArrowY - 0.04, 0], [lowX + 0.26, surfArrowY + 0.04, 0]], 0x34d399, 0x059669, 0x6ee7b7, 0x047857);
    mkCurve([[lowX + 0.24, skyY - 0.04, 0], [(highX + lowX) * 0.5, skyY + 0.08, 0], [highX - 0.08, skyY - 0.05, 0]], 0xfb923c, 0xc2410c, 0xfdba74, 0xd97706);
  } else {
    mkCurve([[highX + 0.14, surfArrowY, 0], [(highX + lowX) * 0.5, surfArrowY - 0.03, 0], [lowX - 0.28, surfArrowY + 0.03, 0]], 0xf97316, 0xc2410c, 0xfdba74, 0xc2410c);
    mkCurve([[s.oceanW * 0.44, surfArrowY, 0], [(s.oceanW * 0.44 + lowX) * 0.5, surfArrowY - 0.03, 0], [lowX + 0.28, surfArrowY + 0.03, 0]], 0x34d399, 0x059669, 0x6ee7b7, 0x047857);
    mkCurve([[lowX - 0.22, skyY - 0.02, 0], [(highX + lowX) * 0.5, skyY + 0.08, 0], [highX + 0.08, skyY - 0.04, 0]], 0xfb923c, 0xc2410c, 0xfdba74, 0xd97706);
    mkCurve([[lowX + 0.22, skyY - 0.02, 0], [(s.oceanW * 0.44 + lowX) * 0.5, skyY + 0.08, 0], [s.oceanW * 0.44 - 0.06, skyY - 0.04, 0]], 0xfb923c, 0xc2410c, 0xfdba74, 0xd97706);
    mkCurve([[s.oceanW * 0.44, skyY - 0.06, 0.16], [s.oceanW * 0.44 + 0.04, (skyY + surfArrowY) * 0.5, 0.18], [s.oceanW * 0.44, surfArrowY + 0.08, 0.14]], 0x60a5fa, 0x1d4ed8, 0x93c5fd, 0x1d4ed8);
  }
  mkCurve([[lowX, surfArrowY + 0.04, 0.34], [lowX, (surfArrowY + cloudBaseY) * 0.5, 0.36], [lowX, cloudBaseY + 0.04, 0.32]], 0xf87171, 0xdc2626, 0xfca5a5, 0xb91c1c);
  mkCurve([[highX, skyY - 0.06, 0.22], [highX + (isTwoCell ? -0.04 : 0.04), (skyY + surfArrowY) * 0.5, 0.24], [highX, surfArrowY + 0.10, 0.20]], 0x60a5fa, 0x1d4ed8, 0x93c5fd, 0x1d4ed8);

  const spd = 0.22 + clamp(enso.tradeWindStrength ?? 1.0, 0.2, 1.8) * 0.16;
  writeCurveStreaks(s.walkerStream, activeCurves, timeSec, spd, isDark, 0.28, 0.28);

  // Stream animated glowing particles along the exact Walker CatmullRomCurve3 paths
  const fPos = s.flowGeo.attributes.position.array;
  const fCol = s.flowGeo.attributes.color.array;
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
    cFlow.setHex(isDark ? item.beadDark : item.beadLight);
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

  // Peru coastal upwelling smooth streamline streaks, plankton glow plume & fish school
  const upStr = clamp(enso.peruUpwellingIndex ?? 1.0, 0.05, 1.8);
  if (upStr > 0.25) {
    s.upwellStream.lines.visible = true;
    const topY = s.bedY + 0.16 + Math.min(0.92, 0.52 * upStr);
    const peruCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(1.40, s.bedY + 0.16, 0.42),
      new THREE.Vector3(1.82, (s.bedY + topY) * 0.45, 0.44),
      new THREE.Vector3(1.98, topY, 0.42)
    ]);
    writeCurveStreaks(s.upwellStream, [{ curve: peruCurve, colDark: 0x7dd3fc, colLight: 0x0284c7 }], timeSec, 0.24 + upStr * 0.10, isDark, 0.42, 0.34);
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
    s.upwellStream.lines.visible = false;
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

  try {
    renderer.toneMapping = DIORAMA_TONE_MAPPING;
    renderer.toneMappingExposure = DIORAMA_TONE_EXPOSURE;
    renderer.render(s.scene, s.camera);
  } finally {
    renderer.toneMapping = DIORAMA_TONE_MAPPING;
    renderer.toneMappingExposure = DIORAMA_TONE_EXPOSURE;
  }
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
      westCoast: project3D(-2.82, s.seaY + 1.28, 0),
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
  ekState = null;
  enState = null;
}
