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
import {
  DEG2RAD, clamp, lerp, smoothstep, lerpColorHex,
  fbm2D, ridgeFbm2D,
  getCloudPuffTexture, getGlowDotTexture, getRainVeilTexture, getWaterRippleTexture,
  createFlowRibbon, updateFlowRibbon,
  buildHeightmapDiorama, createLayeredPuffBank, projectWorldPt,
  getSharedWebGLRenderer, setSharedRendererSize,
  createCloudShadowPatch, updateCloudShadowPatch
} from './diorama-core.js?v=10';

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
  // Rebuilt vertices in place from 4 profile points [x, y] extruded along z in [-zHalf, +zHalf] (closed 6-face prism)
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(36 * 3), 3));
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
  // Right/Slope cap (p1 -> p2)
  f(18, p1[0], p1[1], zHalf); f(19, p1[0], p1[1], -zHalf); f(20, p2[0], p2[1], -zHalf);
  f(21, p1[0], p1[1], zHalf); f(22, p2[0], p2[1], -zHalf); f(23, p2[0], p2[1], zHalf);
  // Left side cap (p0 -> p3)
  f(24, p0[0], p0[1], zHalf); f(25, p3[0], p3[1], zHalf); f(26, p3[0], p3[1], -zHalf);
  f(27, p0[0], p0[1], zHalf); f(28, p3[0], p3[1], -zHalf); f(29, p0[0], p0[1], -zHalf);
  // Bottom face (p0 -> p1)
  f(30, p0[0], p0[1], zHalf); f(31, p0[0], p0[1], -zHalf); f(32, p1[0], p1[1], -zHalf);
  f(33, p0[0], p0[1], zHalf); f(34, p1[0], p1[1], -zHalf); f(35, p1[0], p1[1], zHalf);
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
    new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.45, metalness: 0.2 })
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

  const cloudShadow = createCloudShadowPatch({ x0: -2.95, x1: 2.95, z0: -1.1, z1: 1.1 }, 16, 10);
  scene.add(cloudShadow);
  frState = {
    scene, camera, station, coldWedge, coolWedge, warmWedge, frontLine, frontLineMat,
    ribA, ribB, ribC, flowGeo, flowN, cbBank, warmBank, cloudShadow, veilGroup, veilMat, rainGeo, rainN, rainLines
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
    s.cbBank.group.position.set(clamp(fx + 0.16, -2.05, 2.05), 0.34, 0);
    s.cbBank.group.scale.set(1.05, 1.05, 1.0);
    rainCx = clamp(fx + 0.12, -2.25, 2.25);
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

    const cA = updateFlowRibbon(s.ribA, [[fx + 0.35, 0.04, 0.25], [Math.min(2.6, fx + 1.05), 0.02, 0.25], [Math.min(2.85, fx + 1.65), 0.04, 0.25]], 0x60a5fa, 0.13);
    const cB = updateFlowRibbon(s.ribB, [[Math.max(-2.75, fx - 0.95), 0.14, 0.25], [fx + 0.12, 0.56, 0.25], [Math.min(2.75, fx + 1.95), 1.12, 0.25]], 0xfb923c, 0.14);
    s.ribC.visible = false;
    if (cA) activeCurves.push({ curve: cA, col: 0x93c5fd });
    if (cB) activeCurves.push({ curve: cB, col: 0xfdba74 });

    s.cbBank.group.visible = false;
    s.warmBank.group.visible = true;
    const warmStart = clamp(fx - 0.25, -2.65, 1.35);
    s.warmBank.group.position.set(warmStart, 0.34, 0);
    s.warmBank.group.scale.set(clamp((2.75 - warmStart) / 3.1, 0.40, 1.0), 1.0, 1.0);
    rainCx = clamp(fx + 0.65, -2.25, 2.25);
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
    s.cbBank.group.position.set(clamp(midX, -2.05, 2.05), 0.32, 0);
    s.cbBank.group.scale.set(1.15, 0.96, 1.0);
    rainCx = clamp(midX, -2.25, 2.25);
    rainW = 1.4;
    cloudAnchorY = 1.32;
  } else {
    // Occluded: cold overtakes cool, lifting warm pocket aloft (closed prisms clamped inside diorama)
    const occX = clamp(fx, -2.05, 2.05);
    const tripleX = clamp(occX + 0.16, -2.35, 2.35);
    const warmLeftX = clamp(tripleX - 1.10, -2.96, tripleX - 0.25);
    const warmRightX = clamp(tripleX + 1.10, tripleX + 0.25, 2.96);
    s.coldWedge.visible = true; s.coolWedge.visible = true; s.warmWedge.visible = true;
    setQuadWedge(s.coldWedge, [-2.98, baseY], [occX, baseY], [tripleX, 0.44], [-2.98, topY], zH);
    setQuadWedge(s.coolWedge, [occX, baseY], [2.98, baseY], [2.98, topY], [tripleX, 0.44], zH);
    setQuadWedge(s.warmWedge, [tripleX, 0.44], [warmRightX, topY], [warmLeftX, topY], [tripleX, 0.44], zH);
    linePos.setXYZ(0, occX, baseY + 0.02, zH + 0.02);
    linePos.setXYZ(1, tripleX, 0.44, zH + 0.02);
    linePos.setXYZ(2, warmLeftX, topY, zH + 0.02);
    s.frontLineMat.color.setHex(0xc084fc);

    const cA = updateFlowRibbon(s.ribA, [[Math.max(-2.82, occX - 1.35), 0.10, 0.25], [Math.max(-2.65, occX - 0.55), 0.06, 0.25], [occX - 0.05, 0.14, 0.25]], 0x60a5fa, 0.13);
    const cB = updateFlowRibbon(s.ribB, [[tripleX - 0.02, 0.48, 0.24], [tripleX - 0.06, 0.88, 0.24], [clamp(tripleX - 0.12, -2.75, 2.75), 1.30, 0.24]], 0xfb923c, 0.14);
    s.ribC.visible = false;
    if (cA) activeCurves.push({ curve: cA, col: 0x93c5fd });
    if (cB) activeCurves.push({ curve: cB, col: 0xfdba74 });

    s.cbBank.group.visible = true;
    s.warmBank.group.visible = false;
    s.cbBank.group.position.set(clamp(occX + 0.08, -2.05, 2.05), 0.40, 0);
    s.cbBank.group.scale.set(1.18, 1.04, 1.0);
    rainCx = clamp(occX + 0.12, -2.25, 2.25);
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
    const rx = clamp(rainCx + (((i * 0.6180339887) % 1) - 0.5) * rainW * 1.02, -2.88, 2.88);
    const rz = (((i * 0.7548776662) % 1) - 0.5) * 0.75;
    const p = ((i / s.rainN) + timeSec * 0.72) % 1;
    const ry = 0.42 - p * 0.68;
    rArr[i * 6] = rx; rArr[i * 6 + 1] = ry; rArr[i * 6 + 2] = rz;
    rArr[i * 6 + 3] = rx - 0.04; rArr[i * 6 + 4] = Math.max(-0.26, ry - 0.12); rArr[i * 6 + 5] = rz;
  }
  s.rainGeo.attributes.position.needsUpdate = true;
  updateCloudShadowPatch(s.cloudShadow, {
    cloudPos: [rainCx, cloudAnchorY, 0],
    sunDir: [-4.0, 6.8, 5.0],
    radiusX: Math.max(1.0, rainW * 1.08),
    radiusZ: 0.78,
    opacity: clamp(0.18 + rInt * 0.24, 0.14, 0.42),
    heightFn: frontGroundHeight
  });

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

  // Rippled SST Ocean Surface tucked seamlessly under Vietnam beach slope (zero rectangular gap!)
  const oceanW = 4.10;
  const oceanD = zMax - zMin;
  const topGeo = new THREE.PlaneGeometry(oceanW, oceanD, 48, 24);
  topGeo.rotateX(-Math.PI * 0.5);
  topGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(topGeo.attributes.position.count * 3), 3));
  const rippleTex = getWaterRippleTexture();
  const topMesh = new THREE.Mesh(topGeo, new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.86,
    roughness: 0.16,
    metalness: 0.06,
    bumpMap: rippleTex,
    bumpScale: 0.028,
    side: THREE.DoubleSide
  }));
  topMesh.position.set(1.25, seaY, 0);
  scene.add(topMesh);

  // Translucent sea volume tucked seamlessly against continental shelf
  const volMat = new THREE.MeshStandardMaterial({ color: 0x0369a1, transparent: true, opacity: 0.28, depthWrite: false });
  const volMesh = new THREE.Mesh(new THREE.BoxGeometry(oceanW - 0.04, seaY - bedY - 0.08, oceanD - 0.02), volMat);
  volMesh.position.set(1.25, (seaY + bedY + 0.06) * 0.5, 0);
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

  // Sinking warm dry air arrow in Eye + 4 bold rising latent heat energy conduits
  const eyeSinkRib = createFlowRibbon(0xfde047, 0.016, 0.88);
  const heatRibA = createFlowRibbon(0xf97316, 0.022, 0.88);
  const heatRibB = createFlowRibbon(0xf97316, 0.022, 0.88);
  const heatRibC = createFlowRibbon(0xfbbf24, 0.018, 0.82);
  const heatRibD = createFlowRibbon(0xfbbf24, 0.018, 0.82);
  const outflowRib = createFlowRibbon(0x93c5fd, 0.014, 0.66);
  const evapGlow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: getGlowDotTexture(),
    color: 0xf97316,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  }));
  evapGlow.position.set(0, 0.06, 0);
  evapGlow.scale.set(2.2, 0.9, 1);
  vortex.add(eyeSinkRib, heatRibA, heatRibB, heatRibC, heatRibD, outflowRib, evapGlow);

  scene.add(vortex);

  const cloudShadow = createCloudShadowPatch({ x0: -3.2, x1: 3.2, z0: -1.25, z1: 1.25 }, 16, 12);
  scene.add(cloudShadow);
  cyState = {
    scene, camera, topGeo, rippleTex, volMat, vortex, spinGroup, sprites, cloudShadow,
    pGeo, pCount, eyeSinkRib, heatRibA, heatRibB, heatRibC, heatRibD, evapGlow, outflowRib, seaY, bedY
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

  const hemiSign = (cy.hemisphere === 'SH' || (Number.isFinite(cy.latDeg) && cy.latDeg < 0)) ? -1 : 1;
  s.vortex.position.set(vx, baseTerrainY + 0.06, 0);
  // +Y right-hand rotation = CCW in Northern Hemisphere, CW in Southern Hemisphere
  s.spinGroup.rotation.y = hemiSign * timeSec * (0.45 + intensity * 0.55);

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
      // 3 outer spiral rainband arms sweeping outward with hemisphere chirality
      const k = i - 42;
      const arm = k % 3;
      const t = Math.floor(k / 3) / 7;
      const ang = arm * ((Math.PI * 2) / 3) + hemiSign * t * 2.15;
      const rad = eyeR + 0.56 + t * 0.85;
      sp.position.set(Math.cos(ang) * rad, 0.16 + (1 - t) * wallH * 0.42, Math.sin(ang) * rad);
      sp.scale.set(0.52 - t * 0.10, 0.24, 1);
      sp.material.color.setHex(t < 0.45 ? 0x94a3b8 : 0xcbd5e1);
      sp.material.opacity = 0.36 + (1 - t) * 0.28;
    }
  }

  // 240 spiraling inflow (lower: CCW in NH, CW in SH) & outflow (upper: CW in NH, CCW in SH) GPU particles
  const pArr = s.pGeo.attributes.position.array;
  const cArr = s.pGeo.attributes.color.array;
  const pCol = new THREE.Color();
  for (let i = 0; i < s.pCount; i += 1) {
    const isUpper = i >= 170;
    const prog = ((i * 0.6180339887) + timeSec * (0.28 + intensity * 0.22)) % 1;
    const baseA = (i * 2.3999632) % (Math.PI * 2);
    const rad = isUpper ? lerp(eyeR + 0.12, 1.55, prog) : lerp(1.55, eyeR + 0.08, prog);
    const ang = isUpper
      ? baseA + hemiSign * (prog * 1.4 + timeSec * 0.5)
      : baseA - hemiSign * (prog * 2.8 + timeSec * 0.9);
    const py = isUpper ? wallH * 0.88 + (1 - prog) * 0.08 : lerp(0.10, wallH * 0.68, Math.pow(prog, 2.2));
    pArr[i * 3] = Math.cos(ang) * rad;
    pArr[i * 3 + 1] = py;
    pArr[i * 3 + 2] = Math.sin(ang) * rad;
    pCol.setHex(isUpper ? 0x93c5fd : (cy.code === 'TY' ? 0xfca5a5 : (cy.code === 'TS' ? 0xfde047 : 0x6ee7b7)));
    cArr[i * 3] = pCol.r; cArr[i * 3 + 1] = pCol.g; cArr[i * 3 + 2] = pCol.b;
  }
  s.pGeo.attributes.position.needsUpdate = true;
  s.pGeo.attributes.color.needsUpdate = true;

  // Eye sinking dry-air ribbon + latent heat inflow ribbons aligned with hemiSign
  if (eyeOpen) {
    updateFlowRibbon(s.eyeSinkRib, [[0, wallH * 1.02, 0], [0.03, wallH * 0.52, 0.02], [0, 0.16, 0]], 0xfde047, 0.13, 18);
  } else {
    s.eyeSinkRib.visible = false;
  }
  if (!cy.onLand && cy.sstSufficient) {
    s.evapGlow.visible = true;
    s.evapGlow.material.opacity = clamp(0.28 + warmT * 0.28, 0.20, 0.55);
    updateFlowRibbon(s.heatRibA, [[-eyeR - 0.72, 0.04, 0.44 * hemiSign], [-eyeR - 0.30, 0.14, 0.38 * hemiSign], [-eyeR - 0.12, wallH * 0.58, 0.18 * hemiSign]], 0xf97316, 0.14, 20);
    updateFlowRibbon(s.heatRibB, [[eyeR + 0.72, 0.04, -0.44 * hemiSign], [eyeR + 0.30, 0.14, -0.38 * hemiSign], [eyeR + 0.12, wallH * 0.58, -0.18 * hemiSign]], 0xf97316, 0.14, 20);
    updateFlowRibbon(s.heatRibC, [[0.18 * hemiSign, 0.04, 0.76], [0.12 * hemiSign, 0.16, 0.46], [0.06 * hemiSign, wallH * 0.52, eyeR + 0.14]], 0xfbbf24, 0.12, 18);
    updateFlowRibbon(s.heatRibD, [[-0.18 * hemiSign, 0.04, -0.76], [-0.12 * hemiSign, 0.16, -0.46], [-0.06 * hemiSign, wallH * 0.52, -eyeR - 0.14]], 0xfbbf24, 0.12, 18);
  } else {
    s.evapGlow.visible = false;
    s.heatRibA.visible = false;
    s.heatRibB.visible = false;
    s.heatRibC.visible = false;
    s.heatRibD.visible = false;
  }
  updateFlowRibbon(s.outflowRib, [[eyeR + 0.16, wallH * 0.88, -0.05 * hemiSign], [eyeR + 0.68, wallH * 0.94, 0.28 * hemiSign], [eyeR + 1.22, wallH * 0.82, 0.72 * hemiSign]], 0x93c5fd, 0.12, 20);
  updateCloudShadowPatch(s.cloudShadow, {
    cloudPos: [vx, baseTerrainY + wallH * 0.72, 0],
    sunDir: [-3.2, 7.2, 5.2],
    radiusX: 1.55 + intensity * 0.45,
    radiusZ: 1.15 + intensity * 0.30,
    opacity: clamp(0.20 + intensity * 0.22, 0.16, 0.42),
    heightFn: (x) => (x < -0.35 ? 0.26 : s.seaY),
    waterY: s.seaY
  });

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
  frState = null;
  cyState = null;
}
