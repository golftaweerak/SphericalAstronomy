/**
 * Aurora Real-World Engine v3 — Orbitable 3D Climate Feedback & Gulf SLR Dioramas (WebGL2)
 * ZERO PRIMITIVE TOYS Standard:
 *   - Multi-octave fbm2D / ridgeFbm2D heightmap terrain with closed geological cutaway skirts
 *   - Dynamic sea-ice shelf, live thawed-active-layer / frozen-permafrost cutaway, glowing vapor & CH4 particles
 *   - Gulf of Thailand low-lying alluvial coast with organic mangrove canopy sprites & architectural stilt house
 *   - Slender translucent CatmullRomCurve3 energy ribbons + custom 4-face dart tips + rippled seawater slab
 * Shares the single WebGLRenderer owned by globe-engine.js (zero extra WebGL contexts).
 * Strict On-Demand rendering (zero internal rAF), zero roundRect, zero Emoji, graceful Node fallback.
 */

import * as THREE from '../vendor/three.module.min.js';
import {
  DEG2RAD, clamp, lerp, smoothstep, lerpColorHex,
  fbm2D, ridgeFbm2D,
  getGlowDotTexture, getWaterRippleTexture,
  createFlowRibbon, updateFlowRibbon as coreUpdateFlowRibbon,
  createInstancedForest,
  projectWorldPt, getSharedWebGLRenderer, setSharedRendererSize
} from './diorama-core.js?v=10';

function updateFlowRibbon(ribbon, points, radius = null, colorHex = null, headScale = 0.14, segs = 28) {
  return coreUpdateFlowRibbon(ribbon, points, colorHex, headScale, segs, radius);
}

function buildHeightmapDiorama(x0, x1, z0, z1, segX, segZ, heightFn, bedY, colorFn, dynamicFrontSkirt = false) {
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

  // Closed perimeter cutaway skirts (front skirt kept separately when dynamic permafrost coloring is needed)
  const skirtPos = [];
  const skirtCol = [];
  const pushQuadTo = (pOut, cOut, ax, ay, az, bx, by, bz) => {
    const pushV = (vx, vy, vz, isTop) => {
      pOut.push(vx, vy, vz);
      const t = clamp((vy - bedY) / 1.4, 0, 1);
      const strata = Math.sin(vy * 14.0 + vx * 0.7) * 0.025;
      cOut.push(
        clamp((isTop ? 0.30 : 0.13) + t * 0.16 + strata, 0.08, 0.56),
        clamp((isTop ? 0.31 : 0.15) + t * 0.13 + strata, 0.09, 0.52),
        clamp((isTop ? 0.34 : 0.20) + t * 0.11 + strata, 0.12, 0.55)
      );
    };
    pushV(ax, ay, az, true); pushV(ax, bedY, az, false); pushV(bx, by, bz, true);
    pushV(bx, by, bz, true); pushV(ax, bedY, az, false); pushV(bx, bedY, bz, false);
  };

  let frontSkirtMesh = null;
  if (!dynamicFrontSkirt) {
    for (let ix = 0; ix < segX; ix += 1) {
      const a = segZ * nx + ix; const b = a + 1;
      pushQuadTo(skirtPos, skirtCol, posArr[a * 3], heights[a], posArr[a * 3 + 2], posArr[b * 3], heights[b], posArr[b * 3 + 2]);
    }
  } else {
    // Subdivided front wall (8 rows vertically) so permafrost thaw depth updates cleanly!
    const vRows = 8;
    const fPos = [];
    const fCol = [];
    for (let ix = 0; ix < segX; ix += 1) {
      const a = segZ * nx + ix;
      const b = a + 1;
      const ax = posArr[a * 3]; const ay = heights[a]; const az = posArr[a * 3 + 2];
      const bx = posArr[b * 3]; const by = heights[b]; const bz = posArr[b * 3 + 2];
      for (let r = 0; r < vRows; r += 1) {
        const f0 = r / vRows;
        const f1 = (r + 1) / vRows;
        const ay0 = lerp(bedY, ay, f0); const ay1 = lerp(bedY, ay, f1);
        const by0 = lerp(bedY, by, f0); const by1 = lerp(bedY, by, f1);
        fPos.push(ax, ay1, az, ax, ay0, az, bx, by1, bz, bx, by1, bz, ax, ay0, az, bx, by0, bz);
        for (let k = 0; k < 6; k += 1) fCol.push(0.2, 0.25, 0.35);
      }
    }
    const fGeo = new THREE.BufferGeometry();
    fGeo.setAttribute('position', new THREE.Float32BufferAttribute(fPos, 3));
    fGeo.setAttribute('color', new THREE.Float32BufferAttribute(fCol, 3));
    fGeo.computeVertexNormals();
    frontSkirtMesh = new THREE.Mesh(fGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.90, side: THREE.DoubleSide }));
    group.add(frontSkirtMesh);
  }
  for (let ix = segX - 1; ix >= 0; ix -= 1) {
    const a = ix + 1; const b = ix;
    pushQuadTo(skirtPos, skirtCol, posArr[a * 3], heights[a], posArr[a * 3 + 2], posArr[b * 3], heights[b], posArr[b * 3 + 2]);
  }
  for (let iz = segZ - 1; iz >= 0; iz -= 1) {
    const a = (iz + 1) * nx + segX; const b = iz * nx + segX;
    pushQuadTo(skirtPos, skirtCol, posArr[a * 3], heights[a], posArr[a * 3 + 2], posArr[b * 3], heights[b], posArr[b * 3 + 2]);
  }
  for (let iz = 0; iz < segZ; iz += 1) {
    const a = iz * nx; const b = (iz + 1) * nx;
    pushQuadTo(skirtPos, skirtCol, posArr[a * 3], heights[a], posArr[a * 3 + 2], posArr[b * 3], heights[b], posArr[b * 3 + 2]);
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

  return { group, topGeo, frontSkirtMesh, heights, posArr, nx, nz };
}

// =========================================================================
// 1. POLAR ICE-ALBEDO / WATER VAPOR / PERMAFROST 3D DIORAMA (Mode 3A)
// =========================================================================
let fbState3D = null;

function initFeedbackScene() {
  if (fbState3D) return fbState3D;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 1.5, 0.1, 45);

  const hemi = new THREE.HemisphereLight(0xe0f2fe, 0x0f172a, 1.02);
  const sun = new THREE.DirectionalLight(0xfff7ed, 1.50);
  sun.position.set(-4.2, 7.2, 5.2);
  const rim = new THREE.DirectionalLight(0x38bdf8, 0.48);
  rim.position.set(4.8, 2.8, -4.6);
  scene.add(hemi, sun, rim);

  const xMin = -3.2;
  const xMax = 3.2;
  const zMin = -1.35;
  const zMax = 1.35;
  const seaY = 0.04;
  const bedY = -1.04;

  // 88x52 continuous FBM: Left Polar Ice Sheet -> Central Arctic Basin -> Right Tundra & Permafrost Plateau
  const fbHeightFn = (x, z) => {
    const nLow = fbm2D(x * 1.1 + 2.1, z * 1.15 + 3.4, 5);
    const nRidge = ridgeFbm2D(x * 1.8 + 4.3, z * 1.6 + 1.9, 5);
    if (x < -1.45) {
      const rise = smoothstep(-1.45, -2.25, x);
      return lerp(bedY + 0.14, seaY + 0.34 + nRidge * 0.72 + nLow * 0.18, Math.pow(rise, 0.9));
    }
    if (x > 1.15) {
      const rise = smoothstep(1.15, 1.55, x);
      return lerp(bedY + 0.14, seaY + 0.24 + nLow * 0.18 + (x > 2.2 ? nRidge * 0.18 : 0), rise);
    }
    return bedY + 0.06 + nLow * 0.10;
  };
  const terrain = buildHeightmapDiorama(xMin, xMax, zMin, zMax, 88, 52, fbHeightFn, bedY, (x, y, _z, slope, out) => {
    if (x < -1.35 && y > seaY - 0.12) {
      lerpColorHex([192, 224, 248], [244, 249, 255], clamp((y - seaY) * 1.4, 0, 1), out);
    } else if (y < seaY - 0.08) {
      lerpColorHex([14, 28, 48], [58, 80, 102], smoothstep(bedY, seaY - 0.08, y), out);
    } else {
      // Tundra moss top
      lerpColorHex([46, 126, 72], [116, 122, 68], clamp(slope * 1.8 + 0.25, 0, 1), out);
    }
  }, true);
  scene.add(terrain.group);

  // Rippled dark absorbing Arctic ocean surface
  const oceanW = 2.95;
  const oceanD = zMax - zMin;
  const topGeo = new THREE.PlaneGeometry(oceanW, oceanD, 36, 20);
  topGeo.rotateX(-Math.PI * 0.5);
  const rippleTex = getWaterRippleTexture();
  const topMesh = new THREE.Mesh(topGeo, new THREE.MeshPhysicalMaterial({
    color: 0x074675,
    transparent: true,
    opacity: 0.86,
    roughness: 0.16,
    metalness: 0.08,
    bumpMap: rippleTex,
    bumpScale: 0.025,
    side: THREE.DoubleSide
  }));
  topMesh.position.set(-0.15, seaY, 0);
  scene.add(topMesh);

  // Translucent water volume cutaway
  const volMesh = new THREE.Mesh(
    new THREE.BoxGeometry(oceanW - 0.04, seaY - bedY - 0.08, oceanD - 0.02),
    new THREE.MeshStandardMaterial({ color: 0x0369a1, transparent: true, opacity: 0.30, depthWrite: false })
  );
  volMesh.position.set(-0.15, (seaY + bedY + 0.06) * 0.5, 0);
  scene.add(volMesh);

  // Dynamic sculpted floating sea-ice shelf (scales horizontally along X from glacier edge)
  const shelfGeo = new THREE.BoxGeometry(1.0, 0.13, oceanD * 0.90, 14, 1, 12);
  const sp = shelfGeo.attributes.position;
  for (let i = 0; i < sp.count; i += 1) {
    if (sp.getY(i) > 0) {
      sp.setY(i, sp.getY(i) + (ridgeFbm2D(sp.getX(i) * 4 + 1.2, sp.getZ(i) * 2.5 + 3.4, 3) - 0.35) * 0.09);
    }
  }
  shelfGeo.computeVertexNormals();
  const seaIceSlab = new THREE.Mesh(shelfGeo, new THREE.MeshStandardMaterial({
    color: 0xe8f4fc,
    roughness: 0.42,
    metalness: 0.05
  }));
  seaIceSlab.position.set(-1.1, seaY + 0.02, 0);
  scene.add(seaIceSlab);

  // Slender energy flow ribbons (SW incoming, SW reflected, SW absorbed, WV back-rad, Planck LW)
  const swInRib = createFlowRibbon(0xf59e0b, 0.020, 0.86);
  const swRefRib = createFlowRibbon(0xfde047, 0.020, 0.90);
  const swAbsRib = createFlowRibbon(0xf97316, 0.020, 0.84);
  const wvBackRib = createFlowRibbon(0xfb923c, 0.017, 0.78);
  const planckRib = createFlowRibbon(0xef4444, 0.024, 0.90);
  scene.add(swInRib, swRefRib, swAbsRib, wvBackRib, planckRib);

  // Rising glowing water vapor particles (96) + rising violet CH4 methane bubbles (80)
  const vapN = 96;
  const vapGeo = new THREE.BufferGeometry();
  vapGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(vapN * 3), 3));
  const vapPts = new THREE.Points(vapGeo, new THREE.PointsMaterial({
    map: getGlowDotTexture(),
    color: 0x7dd3fc,
    size: 0.13,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  }));
  scene.add(vapPts);

  const ch4N = 80;
  const ch4Geo = new THREE.BufferGeometry();
  ch4Geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(ch4N * 3), 3));
  const ch4Pts = new THREE.Points(ch4Geo, new THREE.PointsMaterial({
    map: getGlowDotTexture(),
    color: 0xc084fc,
    size: 0.22,
    transparent: true,
    opacity: 0.90,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  }));
  scene.add(ch4Pts);

  fbState3D = {
    scene, camera, terrain, topGeo, rippleTex, seaIceSlab,
    swInRib, swRefRib, swAbsRib, wvBackRib, planckRib,
    vapGeo, vapPts, vapN, ch4Geo, ch4Pts, ch4N,
    seaY, bedY, lastThawKey: -1
  };
  return fbState3D;
}

export function renderClimateFeedbackDiorama3D(ctx, rect, fb, cameraOpts = {}, timeSec = 0, opts = {}) {
  const renderer = getSharedWebGLRenderer();
  if (!renderer || typeof document === 'undefined') return { rendered: false };
  const s = initFeedbackScene();
  const dpr = Math.max(1, Math.min(2, opts.dpr || 1));
  const w = Math.max(64, Math.round(rect.w));
  const h = Math.max(64, Math.round(rect.h));
  setSharedRendererSize(w, h, dpr);

  const yawRad = (cameraOpts.fbYawDeg ?? -16) * DEG2RAD;
  const pitchRad = clamp(cameraOpts.fbPitchDeg ?? 22, 6, 72) * DEG2RAD;
  const aspect = w / h;
  const aspectFit = aspect < 1.62 ? clamp(1.62 / Math.max(0.75, aspect), 1.0, 1.56) : 1.0;
  const dist = (7.9 * aspectFit) / clamp(cameraOpts.fbZoom ?? 1.0, 0.68, 1.85);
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

  // Animate water ripples
  s.rippleTex.offset.set(timeSec * 0.035, -timeSec * 0.02);
  const wp = s.topGeo.attributes.position;
  for (let i = 0; i < wp.count; i += 1) {
    const lx = wp.getX(i);
    const lz = wp.getZ(i);
    wp.setY(i, Math.sin(lx * 3.2 + timeSec * 1.8) * 0.014 + Math.cos(lz * 2.8 - timeSec * 1.4) * 0.012);
  }
  wp.needsUpdate = true;
  s.topGeo.computeVertexNormals();

  // Dynamic sea-ice extent extending east from polar glacier (-1.52)
  const iceFrac = fb.enableIceAlbedo ? clamp((fb.iceExtentPct ?? 50) / 100, 0.08, 1.0) : 0.72;
  const slabLen = Math.max(0.28, iceFrac * 2.25);
  s.seaIceSlab.scale.set(slabLen, 1, 1);
  s.seaIceSlab.position.set(-1.52 + slabLen * 0.5, s.seaY + 0.02, 0);

  // Update dynamic permafrost thawed-layer front wall colors
  const thawPct = fb.enablePermafrost ? clamp(fb.permafrostThawPct ?? 30, 0, 100) : 0;
  const tKey = Math.round(thawPct);
  if (s.lastThawKey !== tKey && s.terrain.frontSkirtMesh) {
    const posAttr = s.terrain.frontSkirtMesh.geometry.attributes.position;
    const colAttr = s.terrain.frontSkirtMesh.geometry.attributes.color;
    const activeDepth = lerp(0.10, 0.72, thawPct / 100);
    const c = new THREE.Color();
    for (let i = 0; i < posAttr.count; i += 1) {
      const vx = posAttr.getX(i);
      const vy = posAttr.getY(i);
      if (vx > 1.18) {
        const depth = Math.max(0, 0.28 - vy);
        if (depth < activeDepth) {
          lerpColorHex([122, 82, 54], [84, 54, 34], depth / Math.max(0.1, activeDepth), c);
        } else {
          lerpColorHex([96, 198, 246], [28, 78, 134], clamp((depth - activeDepth) / 0.85, 0, 1), c);
        }
      } else if (vx < -1.42) {
        lerpColorHex([182, 214, 240], [88, 118, 148], clamp((0.4 - vy) / 1.4, 0, 1), c);
      } else {
        lerpColorHex([56, 72, 92], [24, 34, 48], clamp((s.seaY - vy) / 1.1, 0, 1), c);
      }
      colAttr.setXYZ(i, c.r, c.g, c.b);
    }
    colAttr.needsUpdate = true;
    s.lastThawKey = tKey;
  }

  // Energy ribbons
  const iceX = -1.52 + slabLen * 0.55;
  updateFlowRibbon(s.swInRib, [[iceX - 0.55, 1.48, 0.25], [iceX - 0.25, 0.82, 0.25], [iceX, s.seaY + 0.14, 0.25]], 0.020, 0xf59e0b, 0.14);
  updateFlowRibbon(s.swRefRib, [[iceX, s.seaY + 0.14, 0.25], [iceX + 0.28, 0.82, 0.25], [iceX + 0.55, 1.48, 0.25]], 0.012 + iceFrac * 0.018, 0xfde047, 0.14);

  const openX = clamp(Math.max(0.45, -1.52 + slabLen + 0.35), -0.2, 0.92);
  updateFlowRibbon(s.swAbsRib, [[openX - 0.32, 1.42, 0.2], [openX - 0.16, 0.78, 0.2], [openX, s.seaY + 0.06, 0.2]], 0.022, 0xf59e0b, 0.14);

  if (fb.enableWaterVapor) {
    updateFlowRibbon(s.wvBackRib, [[0.18, 1.18, 0.0], [0.22, 0.68, 0.0], [0.16, s.seaY + 0.14, 0.0]], 0.018, 0xfb923c, 0.13);
    s.vapPts.visible = true;
    const vCount = Math.round(s.vapN * clamp((fb.vaporDensityPct ?? 60) / 100, 0.15, 1.0));
    const vArr = s.vapGeo.attributes.position.array;
    for (let i = 0; i < s.vapN; i += 1) {
      if (i >= vCount) { vArr[i * 3 + 1] = -99; continue; }
      const p = ((i / s.vapN) + timeSec * 0.22) % 1;
      vArr[i * 3] = lerp(-0.45, 0.95, (i * 0.6180339887) % 1) + Math.sin(timeSec * 2 + i) * 0.05;
      vArr[i * 3 + 1] = s.seaY + 0.08 + p * 1.18;
      vArr[i * 3 + 2] = (((i * 0.7548776662) % 1) - 0.5) * 1.6;
    }
    s.vapGeo.attributes.position.needsUpdate = true;
  } else {
    s.wvBackRib.visible = false;
    s.vapPts.visible = false;
  }

  // CH4 methane bubbles over thawed permafrost
  if (fb.enablePermafrost && thawPct > 0) {
    s.ch4Pts.visible = true;
    const cCount = Math.round(s.ch4N * (thawPct / 100));
    const cArr = s.ch4Geo.attributes.position.array;
    for (let i = 0; i < s.ch4N; i += 1) {
      if (i >= cCount) { cArr[i * 3 + 1] = -99; continue; }
      const p = ((i / s.ch4N) + timeSec * 0.26) % 1;
      cArr[i * 3] = lerp(1.38, 2.75, (i * 0.6180339887) % 1) + Math.cos(timeSec * 2.5 + i) * 0.05;
      cArr[i * 3 + 1] = 0.26 + p * 1.12;
      cArr[i * 3 + 2] = (((i * 0.7548776662) % 1) - 0.5) * 1.5;
    }
    s.ch4Geo.attributes.position.needsUpdate = true;
  } else {
    s.ch4Pts.visible = false;
  }

  const pScale = clamp(0.015 + ((fb.planckEmissionScale ?? 1.0) - 0.95) * 0.25, 0.012, 0.032);
  updateFlowRibbon(s.planckRib, [[2.62, 0.34, 0.1], [2.62, 0.92, 0.1], [2.62, 1.52, 0.1]], pScale, fb.enablePlanck ? 0xef4444 : 0x991b1b, 0.16);

  renderer.render(s.scene, s.camera);
  ctx.drawImage(renderer.domElement, rect.x, rect.y, w, h);

  const tmp = new THREE.Vector3();
  const project3D = (x, y, z) => projectWorldPt(x, y, z, s.camera, rect, tmp);
  return {
    rendered: true,
    project3D,
    anchors: {
      ice: project3D(-1.95, 1.24, 0.2),
      ocean: project3D(0.18, s.seaY + 0.08, 1.15),
      tundra: project3D(2.05, 0.36, 1.15),
      planck: project3D(2.62, 1.62, 0.1),
      ch4: project3D(2.02, 1.16, 0.2)
    }
  };
}

// =========================================================================
// 2. GULF OF THAILAND COASTAL SEA-LEVEL RISE 3D DIORAMA (Mode 4B)
// =========================================================================
let slrState3D = null;

function gulfHeightFn(x, z) {
  const nLow = fbm2D(x * 1.0 + 3.8, z * 1.15 + 1.4, 5);
  // Shallow Gulf seabed (-0.58) -> ultra-low tidal mudflat -> mangrove marsh -> gently raised coastal plain (+0.48)
  const ramp = smoothstep(-2.85, 2.85, x);
  const shelf = Math.pow(ramp, 1.12);
  return lerp(-0.56, 0.42, shelf) + (nLow - 0.5) * 0.085;
}

function buildGableRoofGeometry(w, h, d) {
  const hw = w * 0.5;
  const hd = d * 0.5;
  const pos = new Float32Array([
    // Left slope
    -hw, 0,  hd,   0, h,  hd,   0, h, -hd,
    -hw, 0,  hd,   0, h, -hd,  -hw, 0, -hd,
    // Right slope
     0, h,  hd,   hw, 0,  hd,   hw, 0, -hd,
     0, h,  hd,   hw, 0, -hd,    0, h, -hd,
    // Front gable triangle
    -hw, 0,  hd,  hw, 0,  hd,    0, h,  hd,
    // Back gable triangle
    hw, 0, -hd,  -hw, 0, -hd,    0, h, -hd
  ]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  return geo;
}

function initGulfSlrScene() {
  if (slrState3D) return slrState3D;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 1.5, 0.1, 45);

  const hemi = new THREE.HemisphereLight(0xe0f2fe, 0x0f172a, 1.04);
  const sun = new THREE.DirectionalLight(0xfff7ed, 1.48);
  sun.position.set(-4.0, 7.0, 4.8);
  const rim = new THREE.DirectionalLight(0x38bdf8, 0.42);
  rim.position.set(4.5, 2.5, -4.5);
  scene.add(hemi, sun, rim);

  const xMin = -3.1;
  const xMax = 3.1;
  const zMin = -1.25;
  const zMax = 1.25;
  const bedY = -0.88;

  const terrain = buildHeightmapDiorama(xMin, xMax, zMin, zMax, 88, 52, gulfHeightFn, bedY, (x, y, _z, slope, out) => {
    if (x < -0.65) {
      lerpColorHex([34, 62, 78], [132, 124, 98], smoothstep(-0.55, -0.10, y), out);
    } else if (x < 0.85) {
      // Dark emerald mangrove tidal marsh
      lerpColorHex([30, 108, 64], [110, 128, 74], clamp(slope * 2.4 + 0.15, 0, 1), out);
    } else {
      lerpColorHex([48, 138, 68], [108, 146, 78], clamp((y - 0.1) * 1.5, 0, 1), out);
    }
  });
  scene.add(terrain.group);

  // PBR InstancedMesh mangrove forest hugging the shoreline (lit by scene lights)
  const mangroveItems = [];
  const mgCols = [0xa8dfb4, 0x86cf9e, 0xbee6c0];
  for (let i = 0; i < 34; i += 1) {
    mangroveItems.push({
      x: lerp(-0.35, 0.90, (i * 0.6180339887) % 1),
      z: lerp(-1.02, 1.02, (i * 0.7548776662) % 1),
      scale: 0.34 + (i % 4) * 0.045,
      scaleYMult: 0.80 + (i % 3) * 0.08,
      color: mgCols[i % 3]
    });
  }
  const mangroveForest = createInstancedForest(mangroveItems, { biome: 'broadleaf', heightFn: gulfHeightFn });
  scene.add(mangroveForest.group);

  // Compact Thai coastal village cluster grounded flush on FBM terrain (zero Cone/Sphere/stick legs)
  const pierMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.90 });
  const timberMat = new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.86 });
  const plasterMat = new THREE.MeshStandardMaterial({ color: 0xe8e4dc, roughness: 0.78 });
  const windowMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.32, metalness: 0.35 });
  const clayRoofMat = new THREE.MeshStandardMaterial({ color: 0xb45309, roughness: 0.72, side: THREE.DoubleSide });
  const slateRoofMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.68, side: THREE.DoubleSide });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0x451a03, roughness: 0.85 });

  // 1) Main raised coastal house (sturdy concrete pier footings, veranda deck, fascia & terracotta gable roof)
  const hx = 1.62;
  const hz = 0.08;
  const hy = gulfHeightFn(hx, hz);
  const village = new THREE.Group();
  const mainHouse = new THREE.Group();
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.22, 0.54), pierMat);
  plinth.position.set(0, -0.04, 0);
  const deck = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.055, 0.60), timberMat);
  deck.position.set(0, 0.095, 0);
  const wall = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.30, 0.44), plasterMat);
  wall.position.set(0.02, 0.27, 0);
  const winFront = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.10, 0.452), windowMat);
  winFront.position.set(0.02, 0.30, 0);
  const winSide = new THREE.Mesh(new THREE.BoxGeometry(0.572, 0.10, 0.24), windowMat);
  winSide.position.set(0.02, 0.30, 0);
  const fascia = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.035, 0.62), trimMat);
  fascia.position.set(0.02, 0.425, 0);
  const roof = new THREE.Mesh(buildGableRoofGeometry(0.76, 0.24, 0.60), clayRoofMat);
  roof.position.set(0.02, 0.435, 0);
  mainHouse.add(plinth, deck, wall, winFront, winSide, fascia, roof);
  mainHouse.position.set(hx, hy, hz);
  village.add(mainHouse);

  // 2) Waterside boathouse / pier shed with dark slate roof & short timber jetty toward mangrove fringe
  const bx = 1.12;
  const bz = -0.34;
  const by = gulfHeightFn(bx, bz);
  const boatHouse = new THREE.Group();
  const bBase = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.22, 0.36), pierMat);
  bBase.position.set(0, -0.05, 0);
  const bDeck = new THREE.Mesh(new THREE.BoxGeometry(0.50, 0.04, 0.40), timberMat);
  bDeck.position.set(0, 0.07, 0);
  const bWall = new THREE.Mesh(new THREE.BoxGeometry(0.40, 0.21, 0.30), timberMat);
  bWall.position.set(0, 0.195, 0);
  const bWin = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.08, 0.312), windowMat);
  bWin.position.set(0, 0.21, 0);
  const bRoof = new THREE.Mesh(buildGableRoofGeometry(0.54, 0.15, 0.42), slateRoofMat);
  bRoof.position.set(0, 0.30, 0);
  const jetty = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.032, 0.16), timberMat);
  jetty.position.set(-0.46, 0.05, 0.02);
  const jPileA = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.24, 0.05), pierMat);
  jPileA.position.set(-0.62, -0.06, -0.04);
  const jPileB = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.24, 0.05), pierMat);
  jPileB.position.set(-0.62, -0.06, 0.08);
  boatHouse.add(bBase, bDeck, bWall, bWin, bRoof, jetty, jPileA, jPileB);
  boatHouse.position.set(bx, by, bz);
  village.add(boatHouse);

  // 3) Rear coastal cottage angled naturally to complete settlement silhouette
  const cx2 = 2.16;
  const cz2 = 0.36;
  const cy2 = gulfHeightFn(cx2, cz2);
  const cottage = new THREE.Group();
  const cBase = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.22, 0.38), pierMat);
  cBase.position.set(0, -0.05, 0);
  const cWall = new THREE.Mesh(new THREE.BoxGeometry(0.40, 0.22, 0.32), plasterMat);
  cWall.position.set(0, 0.16, 0);
  const cWin = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.08, 0.332), windowMat);
  cWin.position.set(0, 0.18, 0);
  const cRoof = new THREE.Mesh(buildGableRoofGeometry(0.54, 0.17, 0.44), clayRoofMat);
  cRoof.position.set(0, 0.27, 0);
  cottage.add(cBase, cWall, cWin, cRoof);
  cottage.position.set(cx2, cy2, cz2);
  cottage.rotation.y = -0.22;
  village.add(cottage);

  scene.add(village);

  // Dynamic rising seawater slab (rippled top + translucent cutaway volume)
  const wWidth = xMax - xMin - 0.02;
  const wDepth = zMax - zMin - 0.02;
  const rippleTex = getWaterRippleTexture();
  const waterTopGeo = new THREE.PlaneGeometry(wWidth, wDepth, 40, 20);
  waterTopGeo.rotateX(-Math.PI * 0.5);
  const waterTop = new THREE.Mesh(waterTopGeo, new THREE.MeshPhysicalMaterial({
    color: 0x0ea5e9,
    transparent: true,
    opacity: 0.76,
    roughness: 0.16,
    metalness: 0.08,
    bumpMap: rippleTex,
    bumpScale: 0.022,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
    side: THREE.DoubleSide
  }));
  scene.add(waterTop);

  const waterVol = new THREE.Mesh(
    new THREE.BoxGeometry(wWidth - 0.04, 1.0, wDepth - 0.04),
    new THREE.MeshStandardMaterial({
      color: 0x0284c7,
      transparent: true,
      opacity: 0.38,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1
    })
  );
  scene.add(waterVol);

  // Crisp active shoreline foam line where waterY == terrainY
  const foamGeo = new THREE.BufferGeometry().setFromPoints(new Array(24).fill(0).map(() => new THREE.Vector3()));
  const foamLine = new THREE.Line(foamGeo, new THREE.LineBasicMaterial({ color: 0xe0f2fe, transparent: true, opacity: 0.90 }));
  scene.add(foamLine);

  slrState3D = {
    scene, camera, waterTopGeo, waterTop, waterVol, rippleTex, foamLine,
    hx, hy, bedY, xMin, xMax, zMin, zMax
  };
  return slrState3D;
}

export function renderGulfSlrDiorama3D(ctx, rect, slr, _sc, cameraOpts = {}, timeSec = 0, opts = {}) {
  const renderer = getSharedWebGLRenderer();
  if (!renderer || typeof document === 'undefined') return { rendered: false };
  const s = initGulfSlrScene();
  const dpr = Math.max(1, Math.min(2, opts.dpr || 1));
  const w = Math.max(64, Math.round(rect.w));
  const h = Math.max(64, Math.round(rect.h));
  setSharedRendererSize(w, h, dpr);

  const yawRad = (cameraOpts.slrYawDeg ?? -22) * DEG2RAD;
  const pitchRad = clamp(cameraOpts.slrPitchDeg ?? 24, 6, 72) * DEG2RAD;
  const aspect = w / h;
  const aspectFit = aspect < 1.85 ? clamp(1.85 / Math.max(0.85, aspect), 1.0, 1.65) : 1.0;
  const dist = (6.8 * aspectFit) / clamp(cameraOpts.slrZoom ?? 1.0, 0.68, 1.85);
  const targetY = -0.02;
  s.camera.aspect = aspect;
  s.camera.position.set(
    Math.sin(yawRad) * Math.cos(pitchRad) * dist,
    targetY + Math.sin(pitchRad) * dist,
    Math.cos(yawRad) * Math.cos(pitchRad) * dist
  );
  s.camera.lookAt(0, targetY, 0);
  s.camera.updateProjectionMatrix();
  s.camera.updateMatrixWorld(true);

  const SLR_MAX_MM = 2200;
  const slrFrac = clamp((slr.totalSlrMm ?? 0) / SLR_MAX_MM, 0, 1.08);
  const waterY = lerp(-0.18, 0.40, slrFrac);
  s.rippleTex.offset.set(timeSec * 0.04, -timeSec * 0.02);

  s.waterTop.position.set(0, waterY, 0);
  const wp = s.waterTopGeo.attributes.position;
  for (let i = 0; i < wp.count; i += 1) {
    const lx = wp.getX(i);
    const lz = wp.getZ(i);
    wp.setY(i, Math.sin(lx * 3.0 + timeSec * 1.9) * 0.012 + Math.cos(lz * 2.5 - timeSec * 1.4) * 0.010);
  }
  wp.needsUpdate = true;
  s.waterTopGeo.computeVertexNormals();

  const volBot = s.bedY + 0.025;
  const volTop = waterY - 0.018;
  const volH = Math.max(0.04, volTop - volBot);
  s.waterVol.scale.set(1, volH, 1);
  s.waterVol.position.set(0, volBot + volH * 0.5, 0);

  // Update white shoreline foam contour (linear interpolation + clean submerged guard)
  const fp = s.foamLine.geometry.attributes.position;
  let anyDry = false;
  for (let i = 0; i < 24; i += 1) {
    const z = lerp(s.zMin + 0.06, s.zMax - 0.06, i / 23);
    let sx = 2.85;
    let prevX = -2.85;
    let prevH = gulfHeightFn(prevX, z);
    if (prevH >= waterY) {
      sx = prevX;
      anyDry = true;
    } else {
      for (let k = 1; k <= 48; k += 1) {
        const tx = lerp(-2.85, 2.85, k / 48);
        const hCur = gulfHeightFn(tx, z);
        if (hCur >= waterY) {
          const frac = (waterY - prevH) / Math.max(1e-5, hCur - prevH);
          sx = lerp(prevX, tx, clamp(frac, 0, 1));
          anyDry = true;
          break;
        }
        prevX = tx;
        prevH = hCur;
      }
    }
    fp.setXYZ(i, sx, waterY + 0.024, z);
  }
  fp.needsUpdate = true;
  s.foamLine.visible = anyDry;

  renderer.render(s.scene, s.camera);
  ctx.drawImage(renderer.domElement, rect.x, rect.y, w, h);

  const tmp = new THREE.Vector3();
  const project3D = (x, y, z) => projectWorldPt(x, y, z, s.camera, rect, tmp);
  return {
    rendered: true,
    project3D,
    anchors: {
      sea: project3D(-1.85, waterY + 0.14, 0.55),
      mangrove: project3D(0.28, gulfHeightFn(0.28, 0.35) + 0.36, 0.35),
      house: project3D(s.hx, s.hy + 0.86, 0.08),
      waterline: project3D(lerp(-0.95, 1.55, slrFrac), waterY + 0.12, 1.15)
    }
  };
}

export function disposeClimateDioramaEngine() {
  for (const st of [fbState3D, slrState3D]) {
    if (!st) continue;
    st.scene.traverse((obj) => {
      obj.geometry?.dispose?.();
      if (Array.isArray(obj.material)) obj.material.forEach((m) => m?.dispose?.());
      else obj.material?.dispose?.();
    });
  }
  fbState3D = null;
  slrState3D = null;
}
