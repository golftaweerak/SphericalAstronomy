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
import {
  DEG2RAD, clamp, lerp, smoothstep, lerpColorHex,
  fbm2D, ridgeFbm2D,
  getCloudPuffTexture, getFoliagePuffTexture, getGlowDotTexture, getRainVeilTexture, getWaterRippleTexture,
  createFlowRibbon, updateFlowRibbon,
  buildHeightmapDiorama, createLayeredPuffBank, projectWorldPt,
  getSharedWebGLRenderer, setSharedRendererSize,
  createCloudShadowPatch, updateCloudShadowPatch,
  applyTimeOfDayAtmosphere, drawTimeOfDaySky2D,
  createInstancedForest, estimateTerrainSlope
} from './diorama-core.js?v=10';

// Shared night-dimming helper for unlit SpriteMaterial clouds, fog, smoke & smog
const _spriteColTmp = new THREE.Color();
const _spriteNightCol = new THREE.Color(0x334b70);
const _spriteTwiCol = new THREE.Color(0xfdba74);
function applySpriteDaylight(mat, baseHex, atmo, nightFloor = 0.34) {
  _spriteColTmp.setHex(baseHex);
  _spriteColTmp.multiplyScalar(lerp(nightFloor, 1.0, atmo.dayFactor));
  if (atmo.dayFactor < 0.7) {
    _spriteColTmp.lerp(_spriteNightCol, (1 - atmo.dayFactor) * 0.28);
  }
  if (atmo.twilight > 0.05) {
    _spriteColTmp.lerp(_spriteTwiCol, atmo.twilight * 0.24);
  }
  mat.color.copy(_spriteColTmp);
}

// =========================================================================
// 1. LOCAL WIND 3D DIORAMAS (atmospheric-circulation 2A: coast & valley)
// =========================================================================
let coastState = null;
let valleyState = null;
let oroState = null;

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

  // Campfire coordinates kept clear of beachfront coconut palms
  const fireX = -0.62;
  const fireZ = 0.35;
  const fireY = coastHeightFn(fireX, fireZ);

  // PBR InstancedMesh vegetation: 8 beachfront coconut palms + 26 coastal hillside broadleaf trees
  const palmItems = [];
  for (let i = 0; i < 16 && palmItems.length < 8; i += 1) {
    const px = lerp(-1.18, -0.78, (i * 0.6180339887) % 1);
    const pz = lerp(-1.04, 1.04, (i * 0.7548776662) % 1);
    if (Math.hypot(px - fireX, pz - fireZ) < 0.48) continue;
    palmItems.push({
      x: px,
      z: pz,
      scale: 0.56 + (palmItems.length % 4) * 0.055,
      color: [0xe6f2d8, 0xd8ecc8, 0xf0f6dc][palmItems.length % 3]
    });
  }
  const coastPalms = createInstancedForest(palmItems, { biome: 'palm', heightFn: coastHeightFn });
  scene.add(coastPalms.group);

  const broadleafItems = [];
  for (let i = 0; i < 52 && broadleafItems.length < 26; i += 1) {
    const bx = lerp(-2.85, -1.12, (i * 0.6180339887) % 1);
    const bz = lerp(-1.08, 1.08, (i * 0.7548776662) % 1);
    if (estimateTerrainSlope(coastHeightFn, bx, bz) >= 0.44) continue;
    broadleafItems.push({
      x: bx,
      z: bz,
      scale: 0.42 + (broadleafItems.length % 5) * 0.048,
      scaleYMult: 0.90 + (broadleafItems.length % 3) * 0.09,
      color: [0xdcefd4, 0xc8e4c4, 0xe8f0cc, 0xbcdcb8][broadleafItems.length % 4]
    });
  }
  const coastTrees = createInstancedForest(broadleafItems, { biome: 'broadleaf', heightFn: coastHeightFn });
  scene.add(coastTrees.group);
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
  const cloudShadow = createCloudShadowPatch({ x0: -3.05, x1: 3.05, z0: -1.2, z1: 1.2 }, 16, 10);
  scene.add(cloudShadow);

  coastState = {
    scene, camera, sun, hemi, rim, topGeo, topMat, rippleTex, smokeSprites, fireX, fireY, fireZ,
    ribBot, ribUp, ribTop, ribDown, flowGeo, flowN, cloudBank, cloudShadow, seaY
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

  // Lit PBR valley river ribbon running along central floor
  const riverMat = new THREE.MeshStandardMaterial({
    color: 0x1e88c8,
    roughness: 0.24,
    metalness: 0.08,
    bumpMap: getWaterRippleTexture(1.4, 4.5),
    bumpScale: 0.015,
    transparent: true,
    opacity: 0.84,
    side: THREE.DoubleSide
  });
  const riverGeo = new THREE.PlaneGeometry(0.32, 2.66);
  riverGeo.rotateX(-Math.PI * 0.5);
  const river = new THREE.Mesh(riverGeo, riverMat);
  river.position.set(0, -0.25, 0);
  scene.add(river);

  // PBR InstancedMesh valley & foothill forests (28 broadleaf on banks + 28 conifers mid-slope)
  const valBroadItems = [];
  for (let i = 0; i < 120 && valBroadItems.length < 28; i += 1) {
    const side = i % 2 === 0 ? -1 : 1;
    const vx = side * lerp(0.36, 1.45, ((i * 0.6180339887) % 1));
    const vz = lerp(-1.16, 1.16, ((i * 0.7548776662) % 1));
    const vy = valleyHeightFn(vx, vz);
    if (vy >= 0.44 || estimateTerrainSlope(valleyHeightFn, vx, vz) >= 0.68) continue;
    valBroadItems.push({
      x: vx,
      z: vz,
      scale: 0.36 + (valBroadItems.length % 4) * 0.045,
      scaleYMult: 0.92 + (valBroadItems.length % 3) * 0.07,
      color: [0xdcf0d6, 0xc4e2c2, 0xe4eed0][valBroadItems.length % 3]
    });
  }
  const valBroadForest = createInstancedForest(valBroadItems, { biome: 'broadleaf', heightFn: valleyHeightFn });
  scene.add(valBroadForest.group);

  const valConiferItems = [];
  for (let i = 0; i < 200 && valConiferItems.length < 28; i += 1) {
    const side = i % 2 === 0 ? -1 : 1;
    const vx = side * lerp(0.75, 2.75, ((i * 0.5772156649) % 1));
    const vz = lerp(-1.18, 1.18, ((i * 0.7548776662 + 0.13) % 1));
    const vy = valleyHeightFn(vx, vz);
    if (vy < 0.08 || vy > 0.72 || estimateTerrainSlope(valleyHeightFn, vx, vz) >= 1.15) continue;
    valConiferItems.push({
      x: vx,
      z: vz,
      scale: 0.40 + (valConiferItems.length % 4) * 0.048,
      scaleYMult: 0.98 + (valConiferItems.length % 3) * 0.08,
      color: [0xcce4d0, 0xbad8c4, 0xd8ecd4][valConiferItems.length % 3]
    });
  }
  const valConiferForest = createInstancedForest(valConiferItems, { biome: 'conifer', heightFn: valleyHeightFn });
  scene.add(valConiferForest.group);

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
  const leftShadow = createCloudShadowPatch({ x0: -3.15, x1: 3.15, z0: -1.3, z1: 1.3 }, 14, 10);
  const rightShadow = createCloudShadowPatch({ x0: -3.15, x1: 3.15, z0: -1.3, z1: 1.3 }, 14, 10);
  scene.add(leftShadow, rightShadow);

  valleyState = {
    scene, camera, sun, hemi, rim, ribL, ribR, ribMid, flowGeo, flowN, leftCloud, rightCloud, fogBank, leftShadow, rightShadow
  };
  return valleyState;
}

export function renderOrographicDiorama3D(ctx, rect, oro = {}, cameraOpts = {}, timeSec = 0, opts = {}) {
  const renderer = getSharedWebGLRenderer();
  if (!renderer || typeof document === 'undefined') return { rendered: false };
  const dpr = Math.max(1, Math.min(2, opts.dpr || 1));
  const w = Math.max(64, Math.round(rect.w));
  const h = Math.max(64, Math.round(rect.h));
  setSharedRendererSize(w, h, dpr);

  const bedY = -0.88;
  const seaY = -0.03;
  const mtnCenterX = 0.14;
  const oroHeightFn = (x, z, hScale) => {
    const nLow = fbm2D(x * 0.88 + 1.4, z * 0.96 + 2.1, 4);
    const nRidge = ridgeFbm2D(x * 1.58 + 2.3, z * 1.42 + 3.1, 5);
    const nBack = ridgeFbm2D(x * 1.35 + 5.7, z * 1.30 + 1.2, 4);
    if (x < -1.55) {
      const shelf = smoothstep(-1.55, -2.15, x);
      return lerp(-0.04, -0.58 + (nLow - 0.5) * 0.08, shelf);
    }
    const coastRise = smoothstep(-1.55, -1.05, x) * 0.09;
    const primary = Math.exp(-Math.pow((x - mtnCenterX) / 1.12, 2.0)) * (0.90 + nRidge * 0.56) * hScale;
    const backShoulder = smoothstep(0.15, -1.15, z) * Math.exp(-Math.pow((x + 0.36) / 1.15, 2.0)) * (0.34 + nBack * 0.28) * hScale;
    const foothills = Math.exp(-Math.pow((x + 0.92) / 0.55, 2.0)) * 0.16 * hScale;
    const plain = smoothstep(-1.10, -0.65, x) * 0.04 + (nLow - 0.5) * 0.07;
    return -0.04 + coastRise + plain + primary + backShoulder + foothills;
  };

  if (!oroState) {
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(34, 1.5, 0.1, 45);
    const hemi = new THREE.HemisphereLight(0xe0f2fe, 0x0f172a, 0.98);
    const sun = new THREE.DirectionalLight(0xfff7ed, 1.55);
    sun.position.set(-4.2, 7.2, 5.2);
    const rim = new THREE.DirectionalLight(0x60a5fa, 0.48);
    rim.position.set(4.8, 2.8, -4.6);
    scene.add(hemi, sun, rim);

    const terrainRoot = new THREE.Group();
    scene.add(terrainRoot);

    // Rippled translucent windward ocean (x in [-3.25, -1.48])
    const oceanW = 1.78;
    const oceanX = -2.37;
    const topGeo = new THREE.PlaneGeometry(oceanW, 2.68, 28, 18);
    topGeo.rotateX(-Math.PI * 0.5);
    const rippleTex = getWaterRippleTexture(2.6, 1.8);
    const topMat = new THREE.MeshPhysicalMaterial({
      color: 0x0284c7,
      transparent: true,
      opacity: 0.82,
      roughness: 0.16,
      metalness: 0.08,
      bumpMap: rippleTex,
      bumpScale: 0.024,
      side: THREE.DoubleSide
    });
    const oceanTop = new THREE.Mesh(topGeo, topMat);
    oceanTop.position.set(oceanX, seaY, 0);
    scene.add(oceanTop);

    const oceanVol = new THREE.Mesh(
      new THREE.BoxGeometry(oceanW - 0.04, seaY - bedY - 0.05, 2.64),
      new THREE.MeshStandardMaterial({ color: 0x0369a1, transparent: true, opacity: 0.30, depthWrite: false })
    );
    oceanVol.position.set(oceanX, (seaY + bedY + 0.04) * 0.5, 0);
    scene.add(oceanVol);

    // PBR InstancedMesh vegetation: windward broadleaf + windward conifers + leeward arid scrub
    const wwBroadItems = [];
    for (let i = 0; i < 24; i += 1) {
      wwBroadItems.push({
        x: lerp(-1.44, -0.40, (i * 0.6180339887) % 1),
        z: lerp(-1.14, 1.14, (i * 0.7548776662) % 1),
        scale: 0.38 + (i % 4) * 0.042,
        scaleYMult: 0.92 + (i % 3) * 0.07,
        color: [0xdcefd4, 0xc6e2c2, 0xe4eed0][i % 3]
      });
    }
    const windwardForest = createInstancedForest(wwBroadItems, {
      biome: 'broadleaf',
      heightFn: (x, z) => oroHeightFn(x, z, 1.0)
    });
    scene.add(windwardForest.group);

    const wwConiferItems = [];
    for (let i = 0; i < 14; i += 1) {
      wwConiferItems.push({
        x: lerp(-0.85, -0.08, (i * 0.5772156649) % 1),
        z: lerp(-1.12, 1.12, (i * 0.7548776662 + 0.19) % 1),
        scale: 0.38 + (i % 3) * 0.048,
        scaleYMult: 0.95 + (i % 2) * 0.10,
        color: [0xcce4d0, 0xbad8c4][i % 2]
      });
    }
    const windwardConifers = createInstancedForest(wwConiferItems, {
      biome: 'conifer',
      heightFn: (x, z) => oroHeightFn(x, z, 1.0)
    });
    scene.add(windwardConifers.group);

    const leeScrubItems = [];
    for (let i = 0; i < 16; i += 1) {
      leeScrubItems.push({
        x: lerp(1.18, 3.00, (i * 0.6180339887) % 1),
        z: lerp(-1.10, 1.10, (i * 0.7548776662) % 1),
        scale: 0.42 + (i % 4) * 0.052,
        color: 0xa88248
      });
    }
    const leewardScrub = createInstancedForest(leeScrubItems, {
      biome: 'scrub',
      heightFn: (x, z) => oroHeightFn(x, z, 1.0)
    });
    scene.add(leewardScrub.group);

    // Dashed cyan LCL condensation reference line along front cutaway edge
    const lclGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-2.15, 0.5, 1.38),
      new THREE.Vector3(mtnCenterX + 0.04, 0.5, 1.38)
    ]);
    const lclMat = new THREE.LineDashedMaterial({
      color: 0x38bdf8,
      dashSize: 0.14,
      gapSize: 0.09,
      transparent: true,
      opacity: 0.85
    });
    const lclLine = new THREE.Line(lclGeo, lclMat);
    lclLine.computeLineDistances();
    scene.add(lclLine);

    // Volumetric orographic cloud bank on windward slope (48 soft FBM sprites)
    const cloudBank = createLayeredPuffBank(48, (i) => {
      const u = ((i * 0.6180339887) % 1);
      const v = ((i * 0.7548776662) % 1) - 0.5;
      const layer = i % 3;
      return {
        x: lerp(-1.42, 0.22, u),
        y: layer * 0.16 + Math.sin(u * Math.PI) * 0.24,
        z: v * 1.48,
        sx: 0.78 + (layer === 0 ? 0.16 : 0),
        sy: 0.42,
        col: layer === 0 ? 0x64748b : (layer === 1 ? 0xcbd5e1 : 0xf8fafc),
        op: 0.72 + layer * 0.09
      };
    });
    scene.add(cloudBank.group);
    const cloudShadow = createCloudShadowPatch({ x0: -3.25, x1: 3.25, z0: -1.35, z1: 1.35 }, 16, 10);
    scene.add(cloudShadow);

    // Volumetric windward rain curtains using shared rain veil texture
    const rainTex = getRainVeilTexture();
    const rainMat = new THREE.MeshBasicMaterial({
      map: rainTex,
      color: 0x7dd3fc,
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
      side: THREE.DoubleSide
    });
    const rainCards = [];
    for (let i = 0; i < 6; i += 1) {
      const cardGeo = new THREE.PlaneGeometry(1.05, 1.0);
      const mesh = new THREE.Mesh(cardGeo, rainMat);
      mesh.position.set(lerp(-1.22, -0.22, i / 5), 0.5, lerp(-0.55, 0.92, (i * 0.6180339887) % 1));
      mesh.rotation.z = 0.08;
      scene.add(mesh);
      rainCards.push(mesh);
    }

    // 3 windward moist ascent ribbons + 3 leeward dry Foehn descent ribbons
    const ribWind = [
      createFlowRibbon(0x38bdf8, 0.019, 0.84),
      createFlowRibbon(0x38bdf8, 0.022, 0.88),
      createFlowRibbon(0x38bdf8, 0.019, 0.84)
    ];
    const ribLee = [
      createFlowRibbon(0xf97316, 0.019, 0.84),
      createFlowRibbon(0xf97316, 0.022, 0.88),
      createFlowRibbon(0xf97316, 0.019, 0.84)
    ];
    scene.add(...ribWind, ...ribLee);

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

    oroState = {
      scene, camera, sun, hemi, rim, terrainRoot, terrainKey: '',
      oceanTop, rippleTex, windwardForest, windwardConifers, leewardScrub,
      lclLine, cloudBank, cloudShadow, rainCards, rainMat, rainTex,
      ribWind, ribLee, flowGeo, flowN
    };
  }

  const s = oroState;
  const mtnKm = clamp(oro.mountainHeightKm ?? 2.5, 0.5, 5.0);
  const hScale = clamp(mtnKm / 2.5, 0.36, 1.65);
  const peakWorldY = oroHeightFn(mtnCenterX, 0, hScale);
  const rainShadowBlend = oro.hasRainShadow ? 1.0 : 0.25;
  const hasSnow = (oro.summitTempC ?? 10) <= 0;
  const hFreezeKm = hasSnow ? Math.max(0, mtnKm - (-(oro.summitTempC ?? 0)) / 5.5) : 99;
  const snowLineY = hasSnow ? lerp(0.08, peakWorldY, clamp(hFreezeKm / Math.max(0.5, mtnKm), 0.18, 0.92)) : 99;

  // Rebuild parametric terrain & skirts only when quantized slider state changes
  const nextKey = `${hScale.toFixed(2)}|${snowLineY.toFixed(2)}|${rainShadowBlend.toFixed(2)}|${hasSnow ? 1 : 0}`;
  if (s.terrainKey !== nextKey) {
    s.terrainKey = nextKey;
    while (s.terrainRoot.children.length > 0) {
      const child = s.terrainRoot.children.pop();
      child.traverse((obj) => {
        obj.geometry?.dispose?.();
        if (Array.isArray(obj.material)) obj.material.forEach((m) => m?.dispose?.());
        else obj.material?.dispose?.();
      });
    }
    const dio = buildHeightmapDiorama(-3.25, 3.25, -1.35, 1.35, 84, 46, (x, z) => oroHeightFn(x, z, hScale), bedY, (x, y, _z, slope, out) => {
      if (y < -0.04) {
        lerpColorHex([20, 44, 68], [106, 122, 114], smoothstep(-0.58, -0.04, y), out);
        return;
      }
      if (hasSnow && y >= snowLineY && slope < 0.85) {
        lerpColorHex([216, 228, 240], [248, 250, 252], clamp((y - snowLineY) * 2.2, 0, 1), out);
        return;
      }
      const leeT = smoothstep(-0.08, 0.58, x) * rainShadowBlend;
      const wetCol = new THREE.Color();
      const dryCol = new THREE.Color();
      const rockT = clamp(Math.max((y - 0.60 * hScale) * 1.45, (slope - 0.38) * 1.65), 0, 1);
      lerpColorHex([20, 124, 66], [86, 104, 114], rockT, wetCol);
      lerpColorHex([196, 124, 54], [134, 98, 76], rockT * 0.65, dryCol);
      out.copy(wetCol).lerp(dryCol, leeT);
    });
    s.terrainRoot.add(dio.group);

    const curHeight = (x, z) => oroHeightFn(x, z, hScale);
    s.windwardForest.update(
      curHeight,
      (it, baseY) => baseY >= 0.0 && baseY < snowLineY - 0.10 && estimateTerrainSlope(curHeight, it.x, it.z) < 0.85,
      (_it, _baseY, idx) => [0xdcefd4, 0xc6e2c2, 0xe4eed0][idx % 3]
    );
    s.windwardConifers.update(
      curHeight,
      (it, baseY) => baseY >= 0.12 && baseY <= Math.min(snowLineY - 0.06, peakWorldY * 0.82) && estimateTerrainSlope(curHeight, it.x, it.z) < 1.15,
      (_it, _baseY, idx) => [0xcce4d0, 0xbad8c4][idx % 2]
    );
    s.leewardScrub.update(
      curHeight,
      (it) => estimateTerrainSlope(curHeight, it.x, it.z) < 0.72,
      (_it, _baseY, idx) => (oro.hasRainShadow ? [0xa88248, 0x84724e][idx % 2] : [0x5d943c, 0x4c8236][idx % 2])
    );
  }

  // Sky & lighting matching Aurora Real-World 3D Diorama standard
  const isDark = opts.isDark !== false;
  const atmo = applyTimeOfDayAtmosphere({ hemi: s.hemi, sun: s.sun, rim: s.rim }, 10.8, isDark);
  if (opts.drawSky === true) drawTimeOfDaySky2D(ctx, rect, 10.8, isDark);

  const yawRad = (cameraOpts.oroYawDeg ?? -10) * DEG2RAD;
  const pitchRad = clamp(cameraOpts.oroPitchDeg ?? 17, 5, 70) * DEG2RAD;
  const aspect = w / h;
  const aspectFit = aspect < 1.62 ? clamp(1.62 / Math.max(0.75, aspect), 1.0, 1.56) : 1.0;
  const dist = (8.3 * aspectFit) / clamp(cameraOpts.oroZoom ?? 1.0, 0.68, 1.85);
  const targetY = 0.34 + (hScale - 1.0) * 0.22;
  s.camera.aspect = aspect;
  s.camera.position.set(
    Math.sin(yawRad) * Math.cos(pitchRad) * dist,
    targetY + Math.sin(pitchRad) * dist,
    Math.cos(yawRad) * Math.cos(pitchRad) * dist
  );
  s.camera.lookAt(0, targetY, 0);
  s.camera.updateProjectionMatrix();
  s.camera.updateMatrixWorld(true);

  // Subtle scrolling ocean ripples
  s.rippleTex.offset.x = (timeSec * 0.055) % 1;
  s.rippleTex.offset.y = (timeSec * 0.015) % 1;

  // LCL condensation line, volumetric orographic cloud bank & rain curtain
  const lclFrac = clamp((oro.lclKm ?? 1.0) / Math.max(0.5, mtnKm), 0.14, 1.05);
  const lclWorldY = lerp(0.08, peakWorldY, lclFrac);
  const hasCloud = Boolean(oro.hasCloud);
  s.lclLine.visible = hasCloud;
  if (hasCloud) {
    const pos = s.lclLine.geometry.attributes.position.array;
    pos[1] = lclWorldY;
    pos[4] = lclWorldY;
    s.lclLine.geometry.attributes.position.needsUpdate = true;
    s.lclLine.computeLineDistances();
  }

  s.cloudBank.group.visible = hasCloud;
  if (hasCloud) {
    const storm = (oro.rainRateMmHr ?? 0) > 10;
    const baseYCloud = lclWorldY + 0.12;
    s.cloudBank.group.position.set(0, baseYCloud, 0);
    s.cloudBank.sprites.forEach((sp, i) => {
      const layer = i % 3;
      sp.material.color.setHex(
        layer === 0 ? (storm ? 0x64748b : 0x94a3b8) : (layer === 1 ? (storm ? 0xb4c1cf : 0xe2e8f0) : 0xffffff)
      );
      sp.material.opacity = clamp((storm ? 0.76 : 0.68) + layer * 0.08, 0.55, 0.94);
    });
  }
  updateCloudShadowPatch(s.cloudShadow, {
    cloudPos: [-0.52, lclWorldY + 0.34, 0],
    sunDir: atmo.sunDir,
    radiusX: 1.25,
    radiusZ: 0.98,
    opacity: hasCloud ? 0.36 * atmo.shadowFactor : 0,
    heightFn: (x, z) => oroHeightFn(x, z, hScale),
    waterY: seaY
  });

  const rainRate = Math.max(0, oro.rainRateMmHr ?? 0);
  const showRain = hasCloud && rainRate > 0.2;
  s.rainMat.opacity = clamp(0.28 + rainRate * 0.022, 0.28, 0.72);
  s.rainTex.offset.y = (timeSec * (0.85 + Math.min(1.2, rainRate * 0.04))) % 1;
  const cloudBottomY = lclWorldY;
  for (let i = 0; i < s.rainCards.length; i += 1) {
    const card = s.rainCards[i];
    card.visible = showRain;
    if (showRain) {
      const cx = card.position.x;
      const cz = card.position.z;
      const gY = oroHeightFn(cx, cz, hScale);
      const topY = Math.max(gY + 0.18, lclWorldY + 0.12);
      const hSpan = Math.max(0.28, topY - gY);
      card.scale.set(1.05, hSpan, 1);
      card.position.y = gY + hSpan * 0.5;
    }
  }

  // 3D terrain-following airflow ribbons & glowing particles
  const zLanes = [-0.46, 0.0, 0.46];
  const windPts = [];
  const leePts = [];
  const leeColorHex = oro.hasRainShadow ? 0xf97316 : 0x94a3b8;
  const fullCurves = [];
  for (let l = 0; l < 3; l += 1) {
    const zl = zLanes[l];
    const wArr = [];
    for (let k = 0; k <= 5; k += 1) {
      const x = lerp(-2.90, mtnCenterX, k / 5);
      wArr.push([x, Math.max(seaY + 0.24, oroHeightFn(x, zl, hScale) + 0.30), zl]);
    }
    const lArr = [];
    for (let k = 0; k <= 5; k += 1) {
      const x = lerp(mtnCenterX, 2.90, k / 5);
      lArr.push([x, Math.max(0.24, oroHeightFn(x, zl, hScale) + 0.30), zl]);
    }
    updateFlowRibbon(s.ribWind[l], wArr, 0x38bdf8, 0.13);
    updateFlowRibbon(s.ribLee[l], lArr, leeColorHex, 0.13);
    const full = [...wArr, ...lArr.slice(1)].map((p) => new THREE.Vector3(p[0], p[1], p[2]));
    fullCurves.push(new THREE.CatmullRomCurve3(full));
    windPts.push(wArr);
    leePts.push(lArr);
  }
  void windPts; void leePts;

  const spd = clamp(0.14 + (oro.windSpeedMs ?? 8) * 0.015, 0.14, 0.46);
  const fPos = s.flowGeo.attributes.position.array;
  const fCol = s.flowGeo.attributes.color.array;
  const cTmp = new THREE.Color();
  const pTmp = new THREE.Vector3();
  for (let i = 0; i < s.flowN; i += 1) {
    const curve = fullCurves[i % fullCurves.length];
    const u = ((i / s.flowN) * 2.2 + timeSec * spd) % 1;
    curve.getPointAt(u, pTmp);
    fPos[i * 3] = pTmp.x;
    fPos[i * 3 + 1] = pTmp.y;
    fPos[i * 3 + 2] = pTmp.z + (((i * 0.6180339887) % 1) - 0.5) * 0.18;
    if (pTmp.x < mtnCenterX) {
      if (hasCloud && pTmp.y >= lclWorldY) cTmp.setHex(0xe0f2fe);
      else cTmp.setHex(0x38bdf8);
    } else {
      cTmp.setHex(oro.hasRainShadow ? 0xfb923c : 0x94a3b8);
    }
    fCol[i * 3] = cTmp.r;
    fCol[i * 3 + 1] = cTmp.g;
    fCol[i * 3 + 2] = cTmp.b;
  }
  s.flowGeo.attributes.position.needsUpdate = true;
  s.flowGeo.attributes.color.needsUpdate = true;

  renderer.render(s.scene, s.camera);
  ctx.drawImage(renderer.domElement, rect.x, rect.y, rect.w, rect.h);

  const tmp = new THREE.Vector3();
  const proj = (x, y, z) => projectWorldPt(x, y, z, s.camera, rect, tmp);
  return {
    rendered: true,
    anchors: {
      ocean: proj(-2.35, seaY + 0.08, 0.95),
      windwardBase: proj(-1.12, oroHeightFn(-1.12, 1.18, hScale) - 0.04, 1.18),
      lcl: proj(-2.42, lclWorldY + 0.14, 1.25),
      rain: proj(-1.42, Math.max(0.86, cloudBottomY + 0.22), 0.72),
      summit: proj(mtnCenterX, peakWorldY + 0.54, 0.05),
      leeward: proj(2.22, oroHeightFn(2.22, 0.85, hScale) + 0.12, 0.85)
    }
  };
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
    const fallbackHour = isDay ? 14 : (isNight ? 2 : 18);
    const localHour = info.localHour ?? info.coastHour ?? info.valleyHour ?? fallbackHour;
    const isDark = opts.isDark !== false;
    const atmo = applyTimeOfDayAtmosphere({ hemi: s.hemi, sun: s.sun, rim: s.rim }, localHour, isDark);
    if (opts.drawSky !== false) drawTimeOfDaySky2D(ctx, rect, localHour, isDark);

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
    s.leftCloud.sprites.forEach((sp, i) => {
      sp.material.opacity = cloudOp * 0.74;
      applySpriteDaylight(sp.material, i % 2 === 0 ? 0xcbd5e1 : 0xf8fafc, atmo, 0.34);
    });
    s.rightCloud.sprites.forEach((sp, i) => {
      sp.material.opacity = cloudOp * 0.74;
      applySpriteDaylight(sp.material, i % 2 === 0 ? 0xcbd5e1 : 0xf8fafc, atmo, 0.34);
    });

    const fogOp = clamp(info.fogIntensity ?? (isNight ? 0.78 : 0), 0, 1);
    s.fogBank.group.visible = fogOp > 0.05;
    s.fogBank.sprites.forEach((sp, i) => {
      sp.material.opacity = fogOp * 0.44;
      applySpriteDaylight(sp.material, i % 2 === 0 ? 0xe0f2fe : 0xcbd5e1, atmo, 0.36);
    });
    updateCloudShadowPatch(s.leftShadow, {
      cloudPos: [-2.05, 1.62, 0],
      sunDir: atmo.sunDir,
      radiusX: 0.95,
      radiusZ: 0.65,
      opacity: cloudOp * 0.34 * atmo.shadowFactor,
      heightFn: valleyHeightFn,
      waterY: -0.25
    });
    updateCloudShadowPatch(s.rightShadow, {
      cloudPos: [2.05, 1.62, 0],
      sunDir: atmo.sunDir,
      radiusX: 0.95,
      radiusZ: 0.65,
      opacity: cloudOp * 0.34 * atmo.shadowFactor,
      heightFn: valleyHeightFn,
      waterY: -0.25
    });

    renderer.render(s.scene, s.camera);
    ctx.drawImage(renderer.domElement, rect.x, rect.y, w, h);

    const project3D = (x, y, z) => projectWorldPt(x, y, z, s.camera, rect, tmp);
    return {
      rendered: true,
      mode: 'valley',
      anchors: {
        leftPeak: project3D(-2.05, 1.08, 0.96),
        rightPeak: project3D(2.05, 1.04, 0.96),
        valleyFloor: project3D(0, -0.05, 0.9),
        fog: project3D(0, 0.14, 0.1),
        leftCloud: project3D(-2.05, 2.04, -0.08),
        rightCloud: project3D(2.05, 2.02, -0.08)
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
  const fallbackHour = isDay ? 14 : (isNight ? 2 : 18);
  const localHour = info.localHour ?? info.coastHour ?? info.valleyHour ?? fallbackHour;
  const isDark = opts.isDark !== false;
  const atmo = applyTimeOfDayAtmosphere({ hemi: s.hemi, sun: s.sun, rim: s.rim }, localHour, isDark);
  if (opts.drawSky !== false) drawTimeOfDaySky2D(ctx, rect, localHour, isDark);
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
    applySpriteDaylight(sp.material, 0xcbd5e1, atmo, 0.36);
  }
  s.cloudBank.sprites.forEach((sp, i) => {
    const layer = i % 3;
    applySpriteDaylight(sp.material, layer === 0 ? 0x64748b : (layer === 1 ? 0xcbd5e1 : 0xf8fafc), atmo, 0.34);
  });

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
  updateCloudShadowPatch(s.cloudShadow, {
    cloudPos: [isDay ? -1.62 : 1.70, 1.42, 0],
    sunDir: atmo.sunDir,
    radiusX: 1.05,
    radiusZ: 0.72,
    opacity: s.cloudBank.group.visible ? (0.34 * atmo.shadowFactor) : 0,
    heightFn: coastHeightFn,
    waterY: s.seaY
  });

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
  const forcedAlt = clamp(stab.forcedLiftKm ?? 1.2, 0.2, 5.0);
  const canFreeConvect = stab.freeConvectionTriggered !== undefined
    ? Boolean(stab.freeConvectionTriggered)
    : (regime === 'absolute-unstable' || (regime === 'conditional' && stab.lfcKm !== null && forcedAlt >= stab.lfcKm));
  const isUnstable = regime === 'absolute-unstable' || (regime === 'conditional' && stab.capeJKg > 80);
  const hasDeepConvection = regime === 'absolute-unstable' || (regime === 'conditional' && canFreeConvect && (stab.capeJKg ?? 0) > 80);
  const isStable = regime === 'absolute-stable';

  // Arrange 48 cloud sprites by stability regime: Stratus sheet vs shallow Cu (CIN-capped) vs towering Cb anvil!
  for (let i = 0; i < s.cloudBank.sprites.length; i += 1) {
    const sp = s.cloudBank.sprites[i];
    const u = ((i * 0.6180339887) % 1) - 0.5;
    const v = ((i * 0.7548776662) % 1) - 0.5;
    if (isStable) {
      sp.visible = true;
      sp.position.set(u * 3.1, lclY + 0.08 + (i % 3) * 0.05, v * 1.1);
      sp.scale.set(0.76, 0.16, 1);
      sp.material.color.setHex(i % 2 === 0 ? 0x94a3b8 : 0xcbd5e1);
      sp.material.opacity = 0.52;
    } else if (regime === 'neutral') {
      sp.visible = true;
      sp.position.set(u * 1.8, lclY + 0.14 + (i % 3) * 0.12, v * 0.9);
      sp.scale.set(0.58, 0.28, 1);
      sp.material.color.setHex(i % 2 === 0 ? 0xcbd5e1 : 0xe2e8f0);
      sp.material.opacity = 0.58;
    } else if (regime === 'conditional' && !hasDeepConvection) {
      // Capped fair-weather Cumulus (blocked by CIN — NO towering Cb anvil!)
      sp.visible = i < 24;
      if (sp.visible) {
        const ang = i * 2.3999632297;
        const rad = Math.sqrt((i + 0.5) / 24);
        const hFrac = i < 8 ? 0 : (i - 8) / 15;
        sp.position.set(
          Math.cos(ang) * rad * (0.85 - hFrac * 0.28),
          lclY + 0.10 + hFrac * 0.30,
          Math.sin(ang) * rad * 0.52
        );
        sp.scale.set(0.62 - hFrac * 0.12, 0.32 - hFrac * 0.06, 1);
        sp.material.color.setHex(i < 8 ? 0x94a3b8 : 0xf1f5f9);
        sp.material.opacity = i < 8 ? 0.66 : 0.74;
      }
    } else {
      sp.visible = true;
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

  // Animated parcel & updraft arrow (respect full 0..5 km forcedLiftKm and LFC gating in conditional instability)
  const targetAlt = isStable
    ? forcedAlt
    : (regime === 'conditional' && !canFreeConvect
      ? forcedAlt
      : (isUnstable ? Math.min(stab.elKm ?? 8.2, 8.8) : Math.max(2.0, forcedAlt)));
  const animFrac = (timeSec * 0.28) % 1;
  const pAlt = isStable || (regime === 'conditional' && !canFreeConvect)
    ? Math.max(0.2, forcedAlt * (0.65 + 0.35 * Math.sin(timeSec * 2.0)))
    : lerp(0.5, targetAlt, animFrac);
  const pY = altToY(pAlt);
  s.parcelMesh.position.set(0, pY, 0.55);
  s.parcelMesh.scale.setScalar(clamp(0.85 + pAlt * 0.06, 0.85, 1.38));
  const pCol = (isStable || (regime === 'conditional' && !canFreeConvect)) ? 0x38bdf8 : (isUnstable ? 0xef4444 : 0xfbbf24);
  s.parcelMat.color.setHex(pCol);
  s.parcelMat.emissive.setHex(pCol);

  if (isStable || (regime === 'conditional' && !canFreeConvect)) {
    const sinkEndY = -0.56;
    const rawCapY = Math.min(lclY - 0.06, altToY(forcedAlt));
    const capY = Math.max(sinkEndY + 0.24, rawCapY);
    updateFlowRibbon(s.updraftRib, [[0, capY, 0.55], [0.22, lerp(sinkEndY, capY, 0.5), 0.55], [0, sinkEndY, 0.55]], 0x38bdf8, 0.13, 18);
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
      cloud: project3D(0, isStable ? lclY + 0.34 : (hasDeepConvection ? 1.72 : lclY + 0.48), 0.2)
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
  const hemi = new THREE.HemisphereLight(0xe0f2fe, 0x0f172a, 0.96);
  const sun = new THREE.DirectionalLight(0xfff7ed, 1.45);
  sun.position.set(-4.0, 6.8, 5.2);
  const rim = new THREE.DirectionalLight(0x38bdf8, 0.38);
  rim.position.set(4.5, 2.5, -4.5);
  scene.add(hemi, sun, rim);

  const terrain = buildHeightmapDiorama(-3.1, 3.1, -1.35, 1.35, 92, 56, basinHeightFn, -0.96, (_x, y, _z, slope, out) => {
    if (y > 0.28 || slope > 0.40) lerpColorHex([82, 102, 96], [126, 138, 144], clamp(y, 0, 1), out);
    else if (y > -0.34) lerpColorHex([28, 118, 66], [68, 136, 70], clamp(slope * 2.0, 0, 1), out);
    else lerpColorHex([64, 72, 82], [86, 94, 104], clamp(slope * 2.0, 0, 1), out);
  });
  scene.add(terrain.group);

  // Grounded urban city block cluster in the flat basin floor (architectural volumes, zero sticks/cones)
  const city = new THREE.Group();
  const bSpecs = [
    [-0.72, -0.10, 0.30, 0.16, 0.26, 0x94a3b8],
    [-0.36,  0.14, 0.24, 0.24, 0.24, 0xcbd5e1],
    [ 0.00, -0.06, 0.28, 0.28, 0.26, 0xe2e8f0],
    [ 0.36,  0.12, 0.26, 0.20, 0.24, 0x94a3b8],
    [ 0.72, -0.12, 0.28, 0.15, 0.24, 0x64748b],
    [-0.18, -0.44, 0.34, 0.17, 0.22, 0x64748b],
    [ 0.24, -0.42, 0.30, 0.19, 0.22, 0xcbd5e1]
  ];
  const winMat = new THREE.MeshStandardMaterial({
    color: 0xfde68a,
    emissive: 0xfde68a,
    emissiveIntensity: 0.45,
    roughness: 0.4,
    transparent: true,
    opacity: 0.55
  });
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

  invState3D = { scene, camera, hemi, sun, rim, winMat, lidPlane, lidMat, lidBorder, pmGeo, pmMat, pmN, smogBank, ventA, ventB };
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
  const lidY = lerp(-0.16, 1.38, clamp((inv.mixingHeightM - 150) / 1450, 0, 1));
  s.lidPlane.position.set(0, lidY, 0);
  s.lidBorder.position.set(0, lidY, 0);
  s.lidPlane.visible = isTrapped || inv.mixingHeightM < 1200;
  s.lidBorder.visible = s.lidPlane.visible;
  s.lidMat.opacity = isTrapped ? 0.28 : 0.10;
  const invHour = Number.isFinite(inv.hourOfDay) ? inv.hourOfDay : 7.0;
  const atmo = applyTimeOfDayAtmosphere({ hemi: s.hemi, sun: s.sun, rim: s.rim }, invHour, opts.isDark !== false);
  if (opts.drawSky !== false) drawTimeOfDaySky2D(ctx, rect, invHour, opts.isDark !== false);
  if (s.winMat) {
    s.winMat.emissiveIntensity = lerp(0.85, 0.06, atmo.dayFactor);
    s.winMat.opacity = lerp(0.74, 0.20, atmo.dayFactor);
  }

  const hazeFrac = clamp(inv.pm25UgM3 / 150, 0.10, 1.0);
  const pmColor = inv.pm25UgM3 > 75 ? 0xef4444 : (inv.pm25UgM3 > 37.5 ? 0xf97316 : 0x34d399);
  applySpriteDaylight(s.pmMat, pmColor, atmo, 0.52);
  s.pmMat.opacity = lerp(0.56, 0.84, atmo.dayFactor);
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
    applySpriteDaylight(sp.material, inv.pm25UgM3 > 75 ? 0x9a3412 : 0xd97706, atmo, 0.38);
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

  const cloudShadow = createCloudShadowPatch({ x0: -3.1, x1: 3.1, z0: -1.3, z1: 1.3 }, 18, 12);
  scene.add(cloudShadow);
  tsState3D = {
    scene, camera, sun, cloudBank, cloudShadow, updraftRib, downdraftRib, gustLeftRib, gustRightRib,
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
  updateCloudShadowPatch(s.cloudShadow, {
    cloudPos: [isDiss ? 0.12 : -0.10, 0.90, 0],
    sunDir: [-4.2, 6.8, 5.2],
    radiusX: isCumulus ? 0.95 : (isMature ? 1.85 : 1.45),
    radiusZ: isCumulus ? 0.65 : 1.0,
    opacity: isCumulus ? 0.24 : (isMature ? 0.44 : 0.20),
    heightFn: stormTerrainFn
  });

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

  // Rising helical mesocyclone tube (CCW viewed from +Y overhead in Northern Hemisphere)
  const mesoPts = [];
  for (let i = 0; i <= 22; i += 1) {
    const t = i / 22;
    const ang = -t * Math.PI * 3.8 - timeSec * 1.4;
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

    // 1,100 high-speed helical vortex particles (CCW viewed from +Y overhead)
    const vArr = s.voxGeo.attributes.position.array;
    for (let i = 0; i < s.voxN; i += 1) {
      const t = ((i * 0.6180339887) + timeSec * (0.28 + efNorm * 0.22)) % 1;
      const c = centerAt(t);
      const spinSpeed = lerp(9.0, 2.8, t) * (0.75 + efNorm * 0.55);
      const ang = i * 2.39996 - timeSec * spinSpeed - t * 14.0;
      const rOff = c.r * (0.85 + ((i * 0.37) % 1) * 0.65);
      vArr[i * 3] = c.x + Math.cos(ang) * rOff;
      vArr[i * 3 + 1] = c.y;
      vArr[i * 3 + 2] = c.z + Math.sin(ang) * rOff * 0.92;
    }
    s.voxGeo.attributes.position.needsUpdate = true;

    // Ground debris cloud puffs & swirling debris particles anchored at touchdown (CCW)
    const base = centerAt(0);
    const debSpread = lerp(0.42, 1.15, efNorm);
    for (let i = 0; i < s.debrisCloud.sprites.length; i += 1) {
      const sp = s.debrisCloud.sprites[i];
      const ang = i * 2.39996 - timeSec * 1.8;
      const rad = Math.sqrt((i + 1) / s.debrisCloud.sprites.length);
      sp.position.set(base.x + Math.cos(ang) * rad * debSpread, base.y + 0.08 + (i % 3) * 0.07, base.z + Math.sin(ang) * rad * debSpread * 0.72);
      sp.scale.set(lerp(0.36, 0.74, efNorm), lerp(0.20, 0.36, efNorm), 1);
      sp.material.opacity = lerp(0.24, 0.58, efNorm);
    }
    const dArr = s.debGeo.attributes.position.array;
    for (let i = 0; i < s.debN; i += 1) {
      const ang = i * 2.39996 - timeSec * 5.2;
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

// =========================================================================
// 6. 3D ATMOSPHERIC CLOUD ATLAS DIORAMA (10 WMO Genera + 4 Lifting + 3 Fog)
//    Strictly ZERO Cone / Cylinder / Sphere / Lollipop primitives!
// =========================================================================
let caState3D = null;
let cirrusTexCache = null;
let halo22TexCache = null;
let frostedSunTexCache = null;

function getCirrusStreakTexture() {
  if (cirrusTexCache) return cirrusTexCache;
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const g = c.getContext('2d');
  g.clearRect(0, 0, 256, 128);
  // Anisotropic wispy mare's-tail ice crystal filaments
  for (let i = 0; i < 11; i += 1) {
    const sy = 26 + i * 7.2 + Math.sin(i * 1.7) * 4;
    const len = 155 + (i % 4) * 22;
    const grad = g.createLinearGradient(16, sy, 16 + len, sy - 18);
    grad.addColorStop(0.0, 'rgba(241,245,249,0.0)');
    grad.addColorStop(0.22, 'rgba(241,245,249,0.58)');
    grad.addColorStop(0.68, 'rgba(226,232,240,0.42)');
    grad.addColorStop(1.0, 'rgba(226,232,240,0.0)');
    g.strokeStyle = grad;
    g.lineWidth = 2.0 + (i % 3) * 1.2;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(16 + (i % 3) * 8, sy + 12);
    g.bezierCurveTo(84, sy + 4, 152, sy - 10, 16 + len, sy - 22 - (i % 2) * 8);
    g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  cirrusTexCache = tex;
  return tex;
}

function getHalo22Texture() {
  if (halo22TexCache) return halo22TexCache;
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const g = c.getContext('2d');
  const cx = 128;
  const cy = 128;
  // Soft inner sunlit veil + luminous 22 deg optical dispersion ring (warm red inner -> ice-blue outer)
  const core = g.createRadialGradient(cx, cy, 0, cx, cy, 126);
  core.addColorStop(0.0, 'rgba(255,252,235,0.96)');
  core.addColorStop(0.09, 'rgba(254,240,138,0.68)');
  core.addColorStop(0.22, 'rgba(226,232,240,0.14)');
  core.addColorStop(0.56, 'rgba(148,163,184,0.04)');
  core.addColorStop(0.68, 'rgba(248,113,113,0.18)');
  core.addColorStop(0.72, 'rgba(253,224,71,0.52)');
  core.addColorStop(0.76, 'rgba(240,249,255,0.66)');
  core.addColorStop(0.81, 'rgba(125,211,252,0.28)');
  core.addColorStop(0.90, 'rgba(186,230,253,0.06)');
  core.addColorStop(1.0, 'rgba(186,230,253,0.0)');
  g.fillStyle = core;
  g.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  halo22TexCache = tex;
  return tex;
}

function getFrostedSunTexture() {
  if (frostedSunTexCache) return frostedSunTexCache;
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d');
  const rad = g.createRadialGradient(64, 64, 2, 64, 64, 58);
  rad.addColorStop(0.0, 'rgba(255,252,232,0.75)');
  rad.addColorStop(0.24, 'rgba(254,243,199,0.34)');
  rad.addColorStop(0.60, 'rgba(203,213,225,0.12)');
  rad.addColorStop(1.0, 'rgba(148,163,184,0.0)');
  g.fillStyle = rad;
  g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  frostedSunTexCache = tex;
  return tex;
}

function cloudAtlasHeightFn(x, z) {
  const nLow = fbm2D(x * 0.72 + 1.4, z * 0.85 + 2.3, 4);
  const nRidge = ridgeFbm2D(x * 1.15 + 3.1, z * 1.05 + 1.7, 5);
  // Left ocean basin (x < -2.45)
  if (x < -2.35) {
    const tCoast = smoothstep(-2.35, -3.15, x);
    return lerp(-0.24, -0.78, tCoast) + (nLow - 0.5) * 0.05;
  }
  // Gentle valley basin centered around x = -0.35 (pools radiation fog authentically)
  const valleyDip = Math.exp(-Math.pow((x + 0.35) / 1.45, 2.0)) * -0.14;
  // Dramatic FBM mountain massif on right (x > 1.25)
  const mtnMask = smoothstep(1.15, 2.55, x) * smoothstep(4.55, 3.35, x);
  const mtnPeak = mtnMask * (0.64 + nRidge * 0.72) * (0.78 + 0.22 * Math.cos(z * 0.9));
  return -0.22 + valleyDip + mtnPeak + (nLow - 0.5) * 0.12;
}

function addPuffSprite(group, tex, x, y, z, sx, sy, colHex, baseOp) {
  const mat = new THREE.SpriteMaterial({
    map: tex,
    color: colHex,
    transparent: true,
    opacity: baseOp,
    depthWrite: false
  });
  const sp = new THREE.Sprite(mat);
  sp.position.set(x, y, z);
  sp.scale.set(sx, sy, 1);
  sp.userData.baseOp = baseOp;
  group.add(sp);
  return sp;
}

function buildRainCurtain(cx, topY, botY, spreadX, spreadZ, count, colorHex, op) {
  const pos = new Float32Array(count * 6);
  for (let i = 0; i < count; i += 1) {
    const u = ((i * 0.6180339887) % 1) - 0.5;
    const v = ((i * 0.7548776662) % 1) - 0.5;
    const rx = cx + u * spreadX;
    const rz = v * spreadZ;
    const hDrop = 0.22 + (i % 4) * 0.08;
    const y0 = lerp(botY + 0.08, topY - 0.06, (i * 0.3819660113) % 1);
    const y1 = Math.max(botY, y0 - hDrop);
    pos[i * 6] = rx;
    pos[i * 6 + 1] = y0;
    pos[i * 6 + 2] = rz;
    pos[i * 6 + 3] = rx - 0.06;
    pos[i * 6 + 4] = y1;
    pos[i * 6 + 5] = rz;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.LineBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity: op,
    depthWrite: false
  });
  const lines = new THREE.LineSegments(geo, mat);
  lines.userData.baseOp = op;
  return lines;
}

function initCloudAtlasScene() {
  if (caState3D) return caState3D;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(33, 1.5, 0.1, 60);
  const hemi = new THREE.HemisphereLight(0xe0f2fe, 0x0f172a, 1.0);
  const sun = new THREE.DirectionalLight(0xfff7ed, 1.55);
  sun.position.set(-4.2, 8.2, 5.2);
  const rim = new THREE.DirectionalLight(0x38bdf8, 0.42);
  rim.position.set(4.8, 3.0, -5.0);
  scene.add(hemi, sun, rim);

  const bedY = -1.04;
  const terrain = buildHeightmapDiorama(-4.4, 4.4, -1.75, 1.75, 96, 54, cloudAtlasHeightFn, bedY, (x, y, _z, slope, out) => {
    if (x < -2.35 && y < -0.30) {
      lerpColorHex([16, 46, 74], [96, 120, 118], smoothstep(-0.78, -0.30, y), out);
    } else if (x < -1.85 && y < -0.14) {
      lerpColorHex([204, 180, 124], [120, 148, 88], smoothstep(-0.30, -0.14, y), out);
    } else if (y > 0.34 || slope > 0.46) {
      lerpColorHex([96, 108, 116], [164, 174, 182], clamp((y - 0.30) * 1.6, 0, 1), out);
    } else {
      lerpColorHex([28, 114, 62], [72, 146, 74], clamp((y + 0.34) * 1.4, 0, 1), out);
    }
  });
  scene.add(terrain.group);

  // Rippled left ocean
  const seaY = -0.34;
  const seaGeo = new THREE.PlaneGeometry(2.12, 3.48, 28, 20);
  seaGeo.rotateX(-Math.PI * 0.5);
  const seaMat = new THREE.MeshPhysicalMaterial({
    color: 0x0284c7,
    transparent: true,
    opacity: 0.84,
    roughness: 0.16,
    metalness: 0.08,
    bumpMap: getWaterRippleTexture(),
    bumpScale: 0.025,
    side: THREE.DoubleSide
  });
  const seaMesh = new THREE.Mesh(seaGeo, seaMat);
  seaMesh.position.set(-3.36, seaY, 0);
  scene.add(seaMesh);

  // PBR InstancedMesh vegetation along foothills & valley plain (zero blurry sprites!)
  const caBroadItems = [];
  const caConiferItems = [];
  for (let i = 0; i < 64 && (caBroadItems.length + caConiferItems.length) < 28; i += 1) {
    const fx = lerp(-1.85, 2.15, (i * 0.6180339887) % 1);
    const fz = lerp(-1.42, 1.42, (i * 0.7548776662) % 1);
    const fy = cloudAtlasHeightFn(fx, fz);
    if (fy > 0.28 || fy < -0.28 || estimateTerrainSlope(cloudAtlasHeightFn, fx, fz) >= 0.78) continue;
    const item = {
      x: fx,
      z: fz,
      scale: 0.30 + (i % 3) * 0.048,
      scaleYMult: 0.92 + (i % 2) * 0.08,
      color: i % 2 === 0 ? 0xd8eed2 : 0xc2e0be
    };
    if (fy > 0.0 || fx > 1.05) caConiferItems.push(item);
    else caBroadItems.push(item);
  }
  const caBroadForest = createInstancedForest(caBroadItems, { biome: 'broadleaf', heightFn: cloudAtlasHeightFn });
  const caConiferForest = createInstancedForest(caConiferItems, { biome: 'conifer', heightFn: cloudAtlasHeightFn });
  scene.add(caBroadForest.group, caConiferForest.group);

  // Soft projected cloud shadows conforming to terrain under Cu, Ns, Cb
  const shCu = createCloudShadowPatch({ x0: -4.3, x1: 4.3, z0: -1.68, z1: 1.68 }, 12, 8);
  const shNs = createCloudShadowPatch({ x0: -4.3, x1: 4.3, z0: -1.68, z1: 1.68 }, 12, 8);
  const shCb = createCloudShadowPatch({ x0: -4.3, x1: 4.3, z0: -1.68, z1: 1.68 }, 12, 8);
  scene.add(shCu, shNs, shCb);

  // Subtle horizontal altitude reference hairlines (2 km, 6 km, 12 km) along back plane
  const yOfKm = (km) => lerp(-0.26, 2.52, km / 12.0);
  const altLinePos = [];
  for (const km of [2, 6, 12]) {
    const ly = yOfKm(km);
    altLinePos.push(-4.25, ly, -1.68, 4.25, ly, -1.68);
  }
  const altLineGeo = new THREE.BufferGeometry();
  altLineGeo.setAttribute('position', new THREE.Float32BufferAttribute(altLinePos, 3));
  scene.add(new THREE.LineSegments(altLineGeo, new THREE.LineBasicMaterial({
    color: 0x94a3b8,
    transparent: true,
    opacity: 0.28,
    depthWrite: false
  })));

  // Soft emerald selection halo billboard moved behind selected genus
  const selGlow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: getGlowDotTexture(),
    color: 0x34d399,
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  }));
  scene.add(selGlow);

  const puffTex = getCloudPuffTexture();
  const cirrusTex = getCirrusStreakTexture();
  const haloTex = getHalo22Texture();
  const frostTex = getFrostedSunTexture();

  const cloudGroups = {};
  const cloudCenters = {
    Ci: { x: -3.35, y: 2.30, z: -0.35 },
    Cc: { x: -1.85, y: 2.20, z: -0.45 },
    Cs: { x: -0.35, y: 2.12, z: -0.48 },
    Ac: { x: 0.95, y: 1.32, z: -0.22 },
    As: { x: 2.35, y: 1.24, z: -0.34 },
    St: { x: -3.28, y: 0.14, z: 0.36 },
    Sc: { x: -1.82, y: 0.44, z: 0.38 },
    Ns: { x: -0.28, y: 0.64, z: 0.24 },
    Cu: { x: 1.18, y: 0.68, z: 0.28 },
    Cb: { x: 2.86, y: 1.28, z: 0.08 }
  };

  // --- High Clouds (6–12 km, ice crystals) ---
  const gCi = new THREE.Group();
  for (let i = 0; i < 7; i += 1) {
    addPuffSprite(
      gCi, cirrusTex,
      cloudCenters.Ci.x + (i - 3) * 0.24,
      cloudCenters.Ci.y + Math.sin(i * 1.4) * 0.12,
      cloudCenters.Ci.z + ((i % 3) - 1) * 0.18,
      1.12 + (i % 2) * 0.22,
      0.42 + (i % 3) * 0.06,
      0xf1f5f9,
      0.72
    );
  }
  cloudGroups.Ci = gCi;

  const gCc = new THREE.Group();
  for (let r = 0; r < 3; r += 1) {
    for (let k = -2; k <= 2; k += 1) {
      addPuffSprite(
        gCc, puffTex,
        cloudCenters.Cc.x + k * 0.24 + (r === 1 ? 0.10 : 0),
        cloudCenters.Cc.y + (r - 1) * 0.10 + Math.sin(k * 1.3) * 0.03,
        cloudCenters.Cc.z + (r - 1) * 0.18,
        0.30, 0.15, 0xf8fafc, 0.64
      );
    }
  }
  cloudGroups.Cc = gCc;

  const gCs = new THREE.Group();
  for (let i = 0; i < 8; i += 1) {
    addPuffSprite(
      gCs, puffTex,
      cloudCenters.Cs.x + (i - 3.5) * 0.22,
      cloudCenters.Cs.y + ((i % 2) - 0.5) * 0.09,
      cloudCenters.Cs.z + ((i % 3) - 1) * 0.12,
      0.95, 0.34, 0xe2e8f0, 0.24
    );
  }
  // Authentic circular 22 deg Solar Halo optical ring billboard (ZERO shuttlecock cone!)
  const haloSp = addPuffSprite(gCs, haloTex, cloudCenters.Cs.x, cloudCenters.Cs.y + 0.04, cloudCenters.Cs.z + 0.14, 1.05, 1.05, 0xffffff, 0.92);
  haloSp.material.blending = THREE.AdditiveBlending;
  cloudGroups.Cs = gCs;

  // --- Middle Clouds (2–6 km, mixed water + ice) ---
  const gAc = new THREE.Group();
  for (let i = 0; i < 16; i += 1) {
    const u = ((i * 0.6180339887) % 1) - 0.5;
    const v = ((i * 0.7548776662) % 1) - 0.5;
    const isTop = i % 2 === 0;
    addPuffSprite(
      gAc, puffTex,
      cloudCenters.Ac.x + u * 1.25,
      cloudCenters.Ac.y + (isTop ? 0.07 : -0.04) + Math.sin(i * 1.9) * 0.05,
      cloudCenters.Ac.z + v * 0.62,
      0.46, 0.26, isTop ? 0xf8fafc : 0x94a3b8, isTop ? 0.78 : 0.58
    );
  }
  cloudGroups.Ac = gAc;

  const gAs = new THREE.Group();
  for (let i = 0; i < 10; i += 1) {
    addPuffSprite(
      gAs, puffTex,
      cloudCenters.As.x + (i - 4.5) * 0.18,
      cloudCenters.As.y + (i % 2 === 0 ? 0.04 : -0.05),
      cloudCenters.As.z + ((i % 3) - 1) * 0.14,
      0.86, 0.34, i % 2 === 0 ? 0xcbd5e1 : 0x64748b, 0.44
    );
  }
  addPuffSprite(gAs, frostTex, cloudCenters.As.x, cloudCenters.As.y + 0.02, cloudCenters.As.z + 0.16, 0.72, 0.72, 0xfff7ed, 0.72);
  cloudGroups.As = gAs;

  // --- Low & Vertical Development Clouds (0–12 km) ---
  const gSt = new THREE.Group();
  for (let i = 0; i < 12; i += 1) {
    addPuffSprite(
      gSt, puffTex,
      cloudCenters.St.x + (i - 5.5) * 0.14,
      cloudCenters.St.y + ((i % 3) - 1) * 0.04,
      cloudCenters.St.z + ((i % 2) - 0.5) * 0.26,
      0.72, 0.24, i % 2 === 0 ? 0xcbd5e1 : 0x94a3b8, 0.58
    );
  }
  cloudGroups.St = gSt;

  const gSc = new THREE.Group();
  for (let i = 0; i < 16; i += 1) {
    const col = i % 4;
    const row = Math.floor(i / 4);
    const isTop = row % 2 === 0;
    addPuffSprite(
      gSc, puffTex,
      cloudCenters.Sc.x + (col - 1.5) * 0.36 + (row % 2) * 0.09,
      cloudCenters.Sc.y + (isTop ? 0.08 : -0.06),
      cloudCenters.Sc.z + (row - 1.5) * 0.18,
      0.56, 0.28, isTop ? 0xe2e8f0 : 0x475569, 0.68
    );
  }
  cloudGroups.Sc = gSc;

  const gNs = new THREE.Group();
  for (let i = 0; i < 20; i += 1) {
    const u = ((i * 0.6180339887) % 1) - 0.5;
    const v = ((i * 0.7548776662) % 1) - 0.5;
    const layer = i % 3;
    addPuffSprite(
      gNs, puffTex,
      cloudCenters.Ns.x + u * 1.48,
      cloudCenters.Ns.y + (layer - 1) * 0.16,
      cloudCenters.Ns.z + v * 0.56,
      0.86, 0.42, layer === 0 ? 0x1e293b : (layer === 1 ? 0x475569 : 0x64748b), 0.72
    );
  }
  const nsRain = buildRainCurtain(cloudCenters.Ns.x, cloudCenters.Ns.y - 0.18, -0.32, 1.15, 0.48, 34, 0x38bdf8, 0.48);
  gNs.add(nsRain);
  cloudGroups.Ns = gNs;

  const gCu = new THREE.Group();
  for (let i = 0; i < 22; i += 1) {
    const ang = i * 2.3999632297;
    const rad = Math.sqrt((i + 0.5) / 22);
    const hFrac = i < 8 ? 0.0 : Math.pow((i - 7) / 14, 0.9);
    addPuffSprite(
      gCu, puffTex,
      cloudCenters.Cu.x + Math.cos(ang) * rad * (0.62 - hFrac * 0.24),
      0.42 + hFrac * 0.52,
      cloudCenters.Cu.z + Math.sin(ang) * rad * 0.34,
      0.56 - hFrac * 0.10,
      0.34 - hFrac * 0.06,
      i < 8 ? 0x94a3b8 : 0xf8fafc,
      i < 8 ? 0.74 : 0.84
    );
  }
  cloudGroups.Cu = gCu;

  // Monumental Towering Cb Cumulonimbus with Fibrous Anvil Top (Incus), Heavy Rain & Lightning
  const gCb = new THREE.Group();
  const cbX = cloudCenters.Cb.x;
  const cbZ = cloudCenters.Cb.z;
  for (let i = 0; i < 58; i += 1) {
    const ang = i * 2.3999632297;
    const rad = Math.sqrt((i % 15) / 15);
    if (i < 16) {
      // Dark flat storm base around ~1 km
      addPuffSprite(gCb, puffTex, cbX + Math.cos(ang) * rad * 0.76, 0.22 + (i % 3) * 0.06, cbZ + Math.sin(ang) * rad * 0.44, 0.76, 0.34, 0x334155, 0.80);
    } else if (i < 38) {
      // Thick billowing cauliflower column shooting up toward tropopause
      const hf = (i - 16) / 21;
      const spread = 0.52 + Math.sin(hf * Math.PI) * 0.18;
      addPuffSprite(gCb, puffTex, cbX + Math.cos(ang) * rad * spread, 0.34 + hf * 1.92, cbZ + Math.sin(ang) * rad * 0.38, 0.72 + (i % 3) * 0.10, 0.54, hf > 0.45 ? 0xf1f5f9 : 0x94a3b8, 0.78);
    } else {
      // Sweeping downwind fibrous anvil (Incus) near 11–12 km
      const af = (i - 38) / 19;
      addPuffSprite(gCb, puffTex, cbX - 0.18 + af * 1.38 + Math.sin(ang) * 0.16, 2.28 + Math.cos(ang * 1.7) * 0.16, cbZ + Math.sin(ang * 1.3) * 0.36, 0.82 + af * 0.18, 0.42 - af * 0.12, af > 0.6 ? 0xe2e8f0 : 0xf8fafc, 0.68 - af * 0.20);
    }
  }
  const cbRain = buildRainCurtain(cbX, 0.18, -0.32, 0.92, 0.46, 44, 0x38bdf8, 0.62);
  gCb.add(cbRain);
  // Subtle branching lightning bolt + flash sprite inside Cb
  const boltGeo = new THREE.BufferGeometry();
  boltGeo.setAttribute('position', new THREE.Float32BufferAttribute([
    cbX - 0.06, 0.20, cbZ + 0.22,
    cbX + 0.08, -0.02, cbZ + 0.24,
    cbX - 0.04, -0.18, cbZ + 0.25,
    cbX + 0.04, -0.36, cbZ + 0.22
  ], 3));
  const boltLine = new THREE.Line(boltGeo, new THREE.LineBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.0 }));
  const boltFlash = new THREE.Sprite(new THREE.SpriteMaterial({ map: getGlowDotTexture(), color: 0xfef08a, transparent: true, opacity: 0.0, depthWrite: false, blending: THREE.AdditiveBlending }));
  boltFlash.position.set(cbX, 0.35, cbZ + 0.26);
  boltFlash.scale.set(1.2, 0.9, 1);
  gCb.add(boltLine, boltFlash);
  cloudGroups.Cb = gCb;

  Object.values(cloudGroups).forEach((grp) => scene.add(grp));

  // --- 4 Lifting Mechanism Ribbons & Flow Particles ---
  const ribA = createFlowRibbon(0xfb923c, 0.028, 0.88);
  const ribB = createFlowRibbon(0x38bdf8, 0.028, 0.88);
  scene.add(ribA, ribB);

  // --- 3 Fog Banks (layered soft translucent mist clinging to terrain/coast/valley) ---
  const fogBank = createLayeredPuffBank(24, () => ({ x: 0, y: 0, z: 0, sx: 0.8, sy: 0.28, col: 0xe2e8f0, op: 0.48 }));
  scene.add(fogBank.group);

  caState3D = {
    scene, camera, sun, hemi, rim, seaMesh, selGlow, cloudGroups, cloudCenters,
    shCu, shNs, shCb, ribA, ribB, fogBank, nsRain, cbRain, boltLine, boltFlash, yOfKm
  };
  return caState3D;
}

export function renderCloudAtlasDiorama3D(ctx, rect, cloudState = {}, cameraOpts = {}, timeSec = 0, opts = {}) {
  const renderer = getSharedWebGLRenderer();
  if (!renderer || typeof document === 'undefined') return { rendered: false };
  const s = initCloudAtlasScene();
  const isDark = opts.isDark !== false;
  const fogType = cloudState.fogType || 'none';
  const dpr = Math.max(1, Math.min(2, opts.dpr || 1));
  const w = Math.max(64, Math.round(rect.w));
  const h = Math.max(64, Math.round(rect.h));
  setSharedRendererSize(w, h, dpr);

  // Dynamic sky lighting (cool dawn tint during radiation fog)
  const hour = fogType === 'radiation' ? 5.8 : 13.5;
  drawTimeOfDaySky2D(ctx, rect, hour, isDark);
  const atmo = applyTimeOfDayAtmosphere(s, hour, isDark);

  const yawRad = (cameraOpts.caYawDeg ?? cameraOpts.yawDeg ?? -10) * DEG2RAD;
  const pitchRad = clamp(cameraOpts.caPitchDeg ?? cameraOpts.pitchDeg ?? 13, 3, 62) * DEG2RAD;
  const aspect = w / h;
  const aspectFit = aspect < 1.65 ? clamp(1.65 / Math.max(0.72, aspect), 1.0, 1.72) : 1.0;
  const dist = (11.6 * aspectFit) / clamp(cameraOpts.caZoom ?? cameraOpts.zoom ?? 1.0, 0.65, 1.9);
  const targetY = 0.85;
  s.camera.aspect = aspect;
  s.camera.position.set(
    Math.sin(yawRad) * Math.cos(pitchRad) * dist,
    targetY + Math.sin(pitchRad) * dist,
    Math.cos(yawRad) * Math.cos(pitchRad) * dist
  );
  s.camera.lookAt(0, targetY, 0);
  s.camera.updateProjectionMatrix();
  s.camera.updateMatrixWorld(true);

  // Highlight selected cloud genus cleanly while dimming others subtly for height comparison
  const selected = cloudState.selectedCloudCode || 'Cb';
  for (const [code, grp] of Object.entries(s.cloudGroups)) {
    const isSel = code === selected;
    const mul = isSel ? 1.05 : 0.46;
    grp.children.forEach((child) => {
      if (child.material && child.userData.baseOp !== undefined) {
        child.material.opacity = clamp(child.userData.baseOp * mul, 0.08, 0.98);
      }
    });
  }
  const selC = s.cloudCenters[selected] || s.cloudCenters.Cb;
  s.selGlow.position.set(selC.x, selC.y, selC.z - 0.18);
  s.selGlow.scale.set(selected === 'Cb' ? 2.4 : 1.65, selected === 'Cb' ? 2.6 : 1.15, 1);

  // Project soft ground shadows beneath Cu, Ns, Cb (options object matching diorama-core.js)
  const fogFade = fogType !== 'none' ? 0.48 : 1.0;
  const shMul = atmo.shadowFactor * fogFade;
  updateCloudShadowPatch(s.shCu, {
    cloudPos: [s.cloudCenters.Cu.x, s.cloudCenters.Cu.y, s.cloudCenters.Cu.z],
    sunDir: atmo.sunDir,
    radiusX: 0.95,
    radiusZ: 0.65,
    opacity: (isDark ? 0.30 : 0.24) * shMul,
    heightFn: cloudAtlasHeightFn,
    waterY: -0.34
  });
  updateCloudShadowPatch(s.shNs, {
    cloudPos: [s.cloudCenters.Ns.x, s.cloudCenters.Ns.y, s.cloudCenters.Ns.z],
    sunDir: atmo.sunDir,
    radiusX: 1.25,
    radiusZ: 0.80,
    opacity: (isDark ? 0.38 : 0.30) * shMul,
    heightFn: cloudAtlasHeightFn,
    waterY: -0.34
  });
  updateCloudShadowPatch(s.shCb, {
    cloudPos: [s.cloudCenters.Cb.x, s.cloudCenters.Cb.y, s.cloudCenters.Cb.z],
    sunDir: atmo.sunDir,
    radiusX: 1.45,
    radiusZ: 0.92,
    opacity: (isDark ? 0.46 : 0.36) * shMul,
    heightFn: cloudAtlasHeightFn,
    waterY: -0.34
  });

  // Periodic soft lightning flash inside Cb
  const flashWave = Math.sin(timeSec * 3.1) > 0.92 || Math.sin(timeSec * 7.3) > 0.97;
  const flashOp = (selected === 'Cb' ? 1.0 : 0.55) * (flashWave ? 0.92 : 0.0);
  s.boltLine.material.opacity = flashOp;
  s.boltFlash.material.opacity = flashOp * 0.55;

  // 4 Lifting mechanism airflow ribbons
  const liftId = cloudState.liftingMechanism || 'convection';
  if (liftId === 'convection') {
    s.ribB.visible = false;
    updateFlowRibbon(s.ribA, [[0.92, -0.22, 0.58], [1.05, 0.22, 0.44], [1.18, 0.68, 0.30]], 0xfb923c, 0.14);
  } else if (liftId === 'orographic') {
    s.ribB.visible = false;
    updateFlowRibbon(s.ribA, [[1.05, -0.14, 0.52], [1.75, 0.24, 0.44], [2.42, 0.72, 0.30], [2.88, 1.15, 0.16]], 0x38bdf8, 0.14);
  } else if (liftId === 'frontal') {
    updateFlowRibbon(s.ribB, [[-1.65, -0.20, 0.54], [-0.85, -0.22, 0.52], [-0.15, -0.20, 0.50]], 0x60a5fa, 0.14);
    updateFlowRibbon(s.ribA, [[-0.55, -0.14, 0.52], [0.05, 0.32, 0.42], [0.72, 0.92, 0.28]], 0xfb923c, 0.14);
  } else {
    updateFlowRibbon(s.ribB, [[-1.35, -0.20, 0.54], [-0.55, -0.18, 0.48], [-0.10, 0.34, 0.38]], 0x34d399, 0.13);
    updateFlowRibbon(s.ribA, [[1.25, -0.16, 0.52], [0.42, -0.14, 0.46], [0.02, 0.38, 0.38]], 0x34d399, 0.13);
  }

  // 3 Fog types clinging naturally to 3D FBM terrain
  const seaY = -0.34;
  s.fogBank.group.visible = fogType !== 'none';
  if (fogType !== 'none') {
    const drift = Math.sin(timeSec * 0.7) * 0.18;
    s.fogBank.sprites.forEach((sp, i) => {
      const u = ((i * 0.6180339887) % 1);
      const v = ((i * 0.7548776662) % 1) - 0.5;
      let fx; let fz; let fy;
      if (fogType === 'radiation') {
        fx = lerp(-1.75, 1.05, u) + drift * 0.25;
        fz = v * 2.2;
        fy = cloudAtlasHeightFn(fx, fz) + 0.08 + (i % 3) * 0.04;
      } else if (fogType === 'advection') {
        fx = lerp(-4.1, -1.35, u) + drift * 0.5;
        fz = v * 2.6;
        fy = Math.max(seaY, cloudAtlasHeightFn(fx, fz)) + 0.10 + (i % 3) * 0.05;
      } else {
        fx = lerp(1.35, 3.35, u) + drift * 0.22;
        fz = v * 2.2;
        fy = cloudAtlasHeightFn(fx, fz) + 0.10 + (i % 3) * 0.05;
      }
      sp.position.set(fx, fy, fz);
      sp.scale.set(0.92 + (i % 3) * 0.16, 0.30, 1);
      applySpriteDaylight(sp.material, fogType === 'radiation' ? 0xdbeafe : 0xe2e8f0, atmo, 0.42);
      sp.material.opacity = isDark ? 0.42 : 0.54;
    });
  }

  renderer.render(s.scene, s.camera);
  ctx.drawImage(renderer.domElement, rect.x, rect.y, w, h);

  const tmp = new THREE.Vector3();
  const proj = (x, y, z) => projectWorldPt(x, y, z, s.camera, rect, tmp);
  const cloudAnchors = {};
  for (const [code, c] of Object.entries(s.cloudCenters)) {
    cloudAnchors[code] = proj(c.x, c.y, c.z);
  }
  const fogAnchor = fogType === 'none'
    ? null
    : (fogType === 'radiation'
      ? proj(-0.35, 0.02, 0.55)
      : (fogType === 'advection' ? proj(-2.65, -0.04, 0.55) : proj(2.25, 0.55, 0.55)));
  return {
    rendered: true,
    cloudAnchors,
    altAnchors: {
      km2: proj(-4.22, s.yOfKm(2), -1.62),
      km6: proj(-4.22, s.yOfKm(6), -1.62),
      km12: proj(-4.22, s.yOfKm(12), -1.62)
    },
    fogAnchor
  };
}

export function disposeStabilityDioramaEngine() {
  for (const st of [coastState, valleyState, oroState, adState3D, stState3D, invState3D, tsState3D, tnState3D, caState3D]) {
    if (!st) continue;
    st.scene.traverse((obj) => {
      obj.geometry?.dispose?.();
      if (Array.isArray(obj.material)) obj.material.forEach((m) => m?.dispose?.());
      else obj.material?.dispose?.();
    });
  }
  for (const t of [cirrusTexCache, halo22TexCache, frostedSunTexCache]) {
    t?.dispose?.();
  }
  cirrusTexCache = null;
  halo22TexCache = null;
  frostedSunTexCache = null;
  coastState = null;
  valleyState = null;
  oroState = null;
  adState3D = null;
  stState3D = null;
  invState3D = null;
  tsState3D = null;
  tnState3D = null;
  caState3D = null;
}
