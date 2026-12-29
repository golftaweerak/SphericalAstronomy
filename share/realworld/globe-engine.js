/**
 * Aurora Real-World Engine v3 — Offline Three.js WebGL2 Planetary Globe Engine
 * Features:
 * - Single reusable offscreen WebGLRenderer (preserveDrawingBuffer: true, DPR <= 2)
 * - Natural Earth baked Equirectangular physical relief + landMask + nightLights
 * - Custom GLSL Day/Night Terminator, Twilight Scatter, Ocean Specular Glint & Belt Overlay
 * - GLSL Rayleigh/Fresnel Atmospheric Rim Glow + Swirling Cloud Deck
 * - Optional 3D Spin Axis, Latitude Circles, Hadley/Ferrel/Polar Arches & Rossby Jet Streams
 * - Exact 3D->2D screen projection (projectLatLon) for frameless drawCleanLabel Thai text
 * - Strict On-Demand rendering (ZERO internal rAF) + Graceful Node/no-WebGL fallback
 */

import * as THREE from '../vendor/three.module.min.js';
import { getGeoData, bakePhysicalEarthTextures } from './cartography-engine.js?v=10';
import {
  getSharedWebGLRenderer as getCoreWebGLRenderer,
  setSharedRendererSize as setCoreRendererSize
} from './diorama-core.js?v=10';

const DEG2RAD = Math.PI / 180;

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

// Local sphere mapping matching THREE.SphereGeometry(1) with CanvasTexture(flipY=true):
// On Three.js SphereGeometry:
//   x = -r * cos(phi) * sin(theta), y = r * cos(theta), z = r * sin(phi) * sin(theta)
// Using Equirectangular UV: u = (lon + 180)/360 maps lon=-180->u=0 (+x=1,z=0), lon=0->u=0.5 (-x=-1,z=0),
// wait — Three's exact formula is:
//   phi = u * 2*PI, x = -r*cos(phi)*sin(theta), z = r*sin(phi)*sin(theta)
// So at u=0.5 (lon=0): phi=PI -> x = +r, z = 0!
//    at u=0.75 (lon=+90E): phi=1.5*PI -> x = 0, z = -r!
//    at u=0.25 (lon=-90W): phi=0.5*PI -> x = 0, z = +r!
// Therefore localPoint(lat, lon) = (r*cos(lat)*cos(lon), r*sin(lat), -r*cos(lat)*sin(lon)).
function latLonToLocalVec(latDeg, lonDeg, r = 1.0, out = new THREE.Vector3()) {
  const lat = latDeg * DEG2RAD;
  const lon = lonDeg * DEG2RAD;
  const cLat = Math.cos(lat);
  return out.set(r * cLat * Math.cos(lon), r * Math.sin(lat), -r * cLat * Math.sin(lon));
}

const EARTH_VERT = /* glsl */ `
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

const EARTH_FRAG = /* glsl */ `
  uniform sampler2D uAlbedo;
  uniform sampler2D uLandMask;
  uniform sampler2D uNightLights;
  uniform vec3 uSunDir;
  uniform float uAmbient;
  uniform float uIsDark;
  uniform float uBeltMode;    // 0=none, 1=3-lat-zones, 2=koppen, 3=3-cell-thermal
  uniform float uBeltAlpha;
  uniform float uTiltRad;
  uniform float uItczLatRad;
  uniform float uHadleyRad;
  uniform float uPolarRad;
  uniform float uRotating;

  varying vec2 vUv;
  varying vec3 vNormalWorld;
  varying vec3 vPosWorld;
  varying vec3 vPosLocal;

  void main() {
    vec3 N = normalize(vNormalWorld);
    vec3 V = normalize(cameraPosition - vPosWorld);
    vec3 L = normalize(uSunDir);

    vec3 albedo = texture2D(uAlbedo, vUv).rgb;
    float land = texture2D(uLandMask, vUv).r;
    vec3 nightCity = texture2D(uNightLights, vUv).rgb;

    float ndl = dot(N, L);
    float dayFactor = smoothstep(-0.18, 0.24, ndl);
    float diff = max(ndl, 0.0);

    // Warm golden-rose twilight band along Day/Night terminator
    float twilight = exp(-pow(ndl * 5.2, 2.0)) * 0.24;
    vec3 twilightCol = vec3(0.95, 0.48, 0.22) * twilight;

    // Ocean-only specular sun glint
    vec3 H = normalize(L + V);
    float specPow = mix(46.0, 12.0, land);
    float spec = pow(max(dot(N, H), 0.0), specPow) * (1.0 - land) * dayFactor * 0.44;

    // Night hemisphere deep navy tint + warm city lights
    vec3 nightBase = albedo * mix(0.24, 0.14, uIsDark) + vec3(0.015, 0.032, 0.075) * (1.0 - land);
    vec3 nightCol = nightBase + nightCity * (1.0 - dayFactor) * mix(0.55, 0.95, uIsDark);

    vec3 dayCol = albedo * (uAmbient + (1.0 - uAmbient) * diff * 1.18) + vec3(0.88, 0.95, 1.0) * spec;
    vec3 color = mix(nightCol, dayCol, dayFactor) + twilightCol;

    // Optional educational climate / thermal belt tinting in geographic latitude
    float latRad = asin(clamp(vPosLocal.y, -1.0, 1.0));
    float absLat = abs(latRad);
    if (uBeltMode > 0.5 && uBeltAlpha > 0.01) {
      vec3 beltCol = vec3(0.0);
      float wgt = 0.0;
      if (uBeltMode < 1.5) {
        // 3 Latitude Climate Zones (Tropical / Temperate / Polar)
        float trop = max(0.20, abs(uTiltRad));
        float pol = 1.5708 - trop;
        if (absLat <= trop) {
          beltCol = vec3(0.96, 0.58, 0.16);
          wgt = 0.30;
        } else if (absLat <= pol) {
          beltCol = vec3(0.16, 0.78, 0.56);
          wgt = 0.24;
        } else {
          beltCol = vec3(0.45, 0.78, 0.98);
          wgt = 0.34;
        }
      } else if (uBeltMode < 2.5) {
        // Simplified Köppen Climate Bands (A, B, C, D north-only, E)
        if (absLat < 0.26) {
          beltCol = vec3(0.08, 0.72, 0.48); wgt = 0.34; // A
        } else if (absLat < 0.54) {
          beltCol = vec3(0.96, 0.68, 0.16); wgt = 0.34; // B
        } else if (absLat < 0.80) {
          beltCol = vec3(0.32, 0.76, 0.36); wgt = 0.30; // C
        } else if (latRad > 0.80 && absLat < 1.16) {
          beltCol = vec3(0.46, 0.58, 0.94); wgt = 0.36; // D (NH only!)
        } else {
          beltCol = vec3(0.68, 0.84, 0.96); wgt = 0.36; // E
        }
      } else {
        // 3-Cell Pressure/Thermal Belts shifted with live ITCZ
        float dItcz = abs(latRad - uItczLatRad);
        if (uRotating > 0.5) {
          float dSubH = min(abs(absLat - uHadleyRad), 1.0);
          float dSubP = min(abs(absLat - uPolarRad), 1.0);
          if (dItcz < 0.16) {
            beltCol = vec3(0.98, 0.46, 0.14); wgt = 0.38 * (1.0 - dItcz / 0.16);
          } else if (dSubH < 0.12) {
            beltCol = vec3(0.98, 0.82, 0.18); wgt = 0.28 * (1.0 - dSubH / 0.12);
          } else if (dSubP < 0.12) {
            beltCol = vec3(0.28, 0.74, 0.98); wgt = 0.32 * (1.0 - dSubP / 0.12);
          }
        } else {
          if (dItcz < 0.28) {
            beltCol = vec3(0.98, 0.46, 0.14); wgt = 0.34 * (1.0 - dItcz / 0.28);
          }
        }
      }
      color = mix(color, mix(color, beltCol, 0.72), wgt * uBeltAlpha);
    }

    // Subtle Rayleigh limb scatter across front hemisphere
    float ndv = max(dot(N, V), 0.0);
    float fres = pow(1.0 - ndv, 2.8);
    color += vec3(0.24, 0.62, 1.0) * fres * (0.28 + 0.42 * dayFactor);

    gl_FragColor = vec4(color, 1.0);
  }
`;

const CLOUD_VERT = /* glsl */ `
  varying vec3 vNormalWorld;
  varying vec3 vPosLocal;
  void main() {
    vPosLocal = position;
    vNormalWorld = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const CLOUD_FRAG = /* glsl */ `
  uniform float uTime;
  uniform vec3 uSunDir;
  uniform float uItczLatRad;
  uniform float uHadleyRad;
  uniform float uPolarRad;
  uniform float uRotating;
  uniform float uOpacity;
  uniform float uConvectiveMode;

  varying vec3 vNormalWorld;
  varying vec3 vPosLocal;

  float hash3(vec3 p) {
    return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453);
  }
  float noise3(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float n000 = hash3(i + vec3(0,0,0));
    float n100 = hash3(i + vec3(1,0,0));
    float n010 = hash3(i + vec3(0,1,0));
    float n110 = hash3(i + vec3(1,1,0));
    float n001 = hash3(i + vec3(0,0,1));
    float n101 = hash3(i + vec3(1,0,1));
    float n011 = hash3(i + vec3(0,1,1));
    float n111 = hash3(i + vec3(1,1,1));
    return mix(
      mix(mix(n000, n100, f.x), mix(n010, n110, f.x), f.y),
      mix(mix(n001, n101, f.x), mix(n011, n111, f.x), f.y),
      f.z
    );
  }
  float fbm3(vec3 p) {
    float v = 0.0; float a = 0.52;
    for (int i = 0; i < 4; i++) {
      v += a * noise3(p);
      p *= 2.07;
      a *= 0.48;
    }
    return v;
  }

  void main() {
    vec3 nLoc = normalize(vPosLocal);
    float lat = asin(clamp(nLoc.y, -1.0, 1.0));
    float lon = atan(-nLoc.z, nLoc.x);
    float ndl = dot(normalize(vNormalWorld), normalize(uSunDir));
    float lit = smoothstep(-0.24, 0.38, ndl);

    float density = 0.0;
    float relief = 0.0;

    if (uConvectiveMode > 0.5) {
      // Physically accurate global circulation cloud bands (Mode 3A):
      // 1) Strong subsidence clearing at ±30° Horse Latitudes (H) and Polar High caps (±90° H)
      float subClear = mix(
        1.0,
        1.0 - 0.94 * exp(-pow((abs(lat) - uHadleyRad) / 0.17, 2.0)),
        uRotating
      );
      float poleClear = 1.0 - 0.88 * smoothstep(1.22, 1.48, abs(lat));

      // 2) ITCZ convective thunderstorm clusters drifting westward along uItczLatRad (L)
      float dW = -uTime * 0.15;
      vec3 qW = vec3(cos(lat) * cos(lon + dW), nLoc.y, -cos(lat) * sin(lon + dW));
      float itczEnv = exp(-pow((lat - uItczLatRad) / 0.115, 2.0));
      float itczNoise = fbm3(qW * 7.5 + vec3(1.2, 0.0, 0.7)) * 0.62 + fbm3(qW * 3.8) * 0.38;
      float itczCloud = itczEnv * smoothstep(0.32, 0.76, itczNoise + 0.18 * itczEnv);

      // 3) Polar Front baroclinic cyclonic cloud bands sheared along Rossby waves drifting eastward (±60° L)
      float dE = uTime * 0.17;
      vec3 qE = vec3(cos(lat) * cos(lon + dE), nLoc.y, -cos(lat) * sin(lon + dE));
      float waveShift = 0.055 * sin(lon * 4.0 - uTime * 0.55);
      float polarEnv = uRotating * exp(-pow((abs(lat) - uPolarRad + waveShift) / 0.125, 2.0));
      float polarNoise = fbm3(vec3(qE.x * 5.2, qE.y * 8.0, qE.z * 5.2));
      float polarCloud = polarEnv * smoothstep(0.34, 0.78, polarNoise + 0.16 * polarEnv);

      density = clamp((itczCloud * 1.15 + polarCloud * 1.05) * subClear * poleClear, 0.0, 1.0);
      // Volumetric sunlit cloud-top relief via tiny sun-direction sample offset
      float nSun = fbm3((uSunDir.x > 0.0 ? qW : qE) * 6.0 + normalize(uSunDir) * 0.08);
      relief = clamp((itczNoise - nSun) * 1.8, -0.35, 0.35);
    } else {
      // Natural weather cloud deck (Mode 1A)
      float drift = uTime * (abs(lat) < uHadleyRad ? -0.14 : 0.16);
      vec3 q = vec3(cos(lat) * cos(lon + drift), nLoc.y, -cos(lat) * sin(lon + drift));
      float n = fbm3(q * 3.6 + vec3(0.0, uTime * 0.02, 0.0));
      float itczBand = exp(-pow((lat - uItczLatRad) / 0.14, 2.0));
      float polarBand = uRotating * exp(-pow((abs(lat) - uPolarRad) / 0.16, 2.0));
      density = smoothstep(0.46, 0.80, n + itczBand * 0.28 + polarBand * 0.22);
    }

    vec3 baseCol = mix(vec3(0.30, 0.38, 0.52), vec3(0.96, 0.985, 1.0), clamp(lit + relief * 0.45, 0.0, 1.0));
    vec3 col = mix(baseCol, vec3(1.0, 0.96, 0.90), clamp(relief * lit * 0.4, 0.0, 0.25));
    float alpha = density * uOpacity * (0.42 + 0.58 * lit);
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

const ATMO_VERT = /* glsl */ `
  varying vec3 vNormalWorld;
  varying vec3 vPosWorld;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vPosWorld = wp.xyz;
    vNormalWorld = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const ATMO_FRAG = /* glsl */ `
  uniform vec3 uSunDir;
  uniform float uIntensity;
  uniform vec3 uColorDay;
  uniform vec3 uColorNight;
  varying vec3 vNormalWorld;
  varying vec3 vPosWorld;
  void main() {
    vec3 N = normalize(vNormalWorld);
    vec3 V = normalize(cameraPosition - vPosWorld);
    float ndv = max(dot(N, V), 0.0);
    float rim = pow(1.0 - ndv, 3.0);
    float sunAmt = smoothstep(-0.45, 0.45, dot(N, normalize(uSunDir)));
    vec3 col = mix(uColorNight, uColorDay, sunAmt);
    float alpha = rim * uIntensity * (0.42 + 0.58 * sunAmt);
    gl_FragColor = vec4(col * alpha, alpha);
  }
`;

// Singleton WebGL engine state
let engine = null;

export function getSharedWebGLRenderer() {
  return getCoreWebGLRenderer();
}

export function setSharedRendererSize(w, h, dpr) {
  const renderer = getCoreWebGLRenderer();
  if (!renderer) return null;
  const tw = Math.max(64, Math.round(w));
  const th = Math.max(64, Math.round(h));
  const tdpr = Math.max(1, Math.min(2, dpr || 1));
  setCoreRendererSize(tw, th, tdpr);
  renderer.setScissorTest(false);
  renderer.setViewport(0, 0, tw, th);
  renderer.setClearColor(0x000000, 0);
  return renderer;
}

function createLatRing(latDeg, r, color, opacity = 0.55, segments = 96) {
  const pts = [];
  for (let i = 0; i <= segments; i += 1) {
    const lon = -180 + (i / segments) * 360;
    pts.push(latLonToLocalVec(latDeg, lon, r));
  }
  const geo = new THREE.BufferGeometry().setFromPoints(pts);
  const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity });
  return new THREE.Line(geo, mat);
}

function initEngine() {
  if (engine) return engine;
  if (typeof document === 'undefined') return null;

  const renderer = getCoreWebGLRenderer();
  if (!renderer) return null;

  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 40);
  camera.position.set(0, 0, 4.65);
  camera.lookAt(0, 0, 0);

  // Transform hierarchy:
  //   tiltGroup (axial tilt Z, e.g., June North Pole toward +X Sun)
  //     -> pitchGroup (camera elevation pitch X)
  //       -> earthSpinGroup (longitude yaw Y)
  const rootGroup = new THREE.Group();
  const tiltGroup = new THREE.Group();
  const pitchGroup = new THREE.Group();
  const earthSpinGroup = new THREE.Group();
  scene.add(rootGroup);
  rootGroup.add(tiltGroup);
  tiltGroup.add(pitchGroup);
  pitchGroup.add(earthSpinGroup);

  // Textures (populated once Natural Earth data is ready)
  const fallbackTex = new THREE.DataTexture(new Uint8Array([12, 54, 96, 255]), 1, 1);
  fallbackTex.needsUpdate = true;
  const fallbackMask = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  fallbackMask.needsUpdate = true;
  const fallbackLights = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  fallbackLights.needsUpdate = true;

  const earthGeo = new THREE.SphereGeometry(1, 64, 48);
  const earthMat = new THREE.ShaderMaterial({
    vertexShader: EARTH_VERT,
    fragmentShader: EARTH_FRAG,
    uniforms: {
      uAlbedo: { value: fallbackTex },
      uLandMask: { value: fallbackMask },
      uNightLights: { value: fallbackLights },
      uSunDir: { value: new THREE.Vector3(1, 0, 0.25).normalize() },
      uAmbient: { value: 0.28 },
      uIsDark: { value: 1.0 },
      uBeltMode: { value: 0.0 },
      uBeltAlpha: { value: 0.0 },
      uTiltRad: { value: 23.5 * DEG2RAD },
      uItczLatRad: { value: 0.0 },
      uHadleyRad: { value: 30 * DEG2RAD },
      uPolarRad: { value: 60 * DEG2RAD },
      uRotating: { value: 1.0 }
    }
  });
  const earthMesh = new THREE.Mesh(earthGeo, earthMat);
  earthSpinGroup.add(earthMesh);

  // Animated semi-transparent cloud deck
  const cloudGeo = new THREE.SphereGeometry(1.016, 48, 36);
  const cloudMat = new THREE.ShaderMaterial({
    vertexShader: CLOUD_VERT,
    fragmentShader: CLOUD_FRAG,
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0.0 },
      uSunDir: { value: new THREE.Vector3(1, 0, 0.25).normalize() },
      uItczLatRad: { value: 0.0 },
      uHadleyRad: { value: 30 * DEG2RAD },
      uPolarRad: { value: 60 * DEG2RAD },
      uRotating: { value: 1.0 },
      uOpacity: { value: 0.55 },
      uConvectiveMode: { value: 0.0 }
    }
  });
  const cloudMesh = new THREE.Mesh(cloudGeo, cloudMat);
  earthSpinGroup.add(cloudMesh);

  // Rayleigh/Fresnel atmospheric rim glow sphere
  const atmoGeo = new THREE.SphereGeometry(1.08, 48, 36);
  const atmoMat = new THREE.ShaderMaterial({
    vertexShader: ATMO_VERT,
    fragmentShader: ATMO_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uSunDir: { value: new THREE.Vector3(1, 0, 0.25).normalize() },
      uIntensity: { value: 1.15 },
      uColorDay: { value: new THREE.Color('#38bdf8') },
      uColorNight: { value: new THREE.Color('#1d4ed8') }
    }
  });
  const atmoMesh = new THREE.Mesh(atmoGeo, atmoMat);
  rootGroup.add(atmoMesh);

  // Outer translucent tropospheric glass shell (for 3A shell toggle)
  const shellGeo = new THREE.SphereGeometry(1.16, 48, 32);
  const shellMat = new THREE.ShaderMaterial({
    vertexShader: ATMO_VERT,
    fragmentShader: ATMO_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uSunDir: { value: new THREE.Vector3(0.4, 0.6, 0.7).normalize() },
      uIntensity: { value: 0.52 },
      uColorDay: { value: new THREE.Color('#34d399') },
      uColorNight: { value: new THREE.Color('#0ea5e9') }
    }
  });
  const shellMesh = new THREE.Mesh(shellGeo, shellMat);
  shellMesh.visible = false;
  rootGroup.add(shellMesh);

  // Subtle 3D latitude reference rings attached to earthSpinGroup
  // (Keep static ±23.5° rings cool slate so they never compete with the bright moving ITCZ markerRing!)
  const ringsGroup = new THREE.Group();
  ringsGroup.add(createLatRing(0, 1.007, 0xf8fafc, 0.34));
  ringsGroup.add(createLatRing(23.5, 1.007, 0x94a3b8, 0.24));
  ringsGroup.add(createLatRing(-23.5, 1.007, 0x94a3b8, 0.24));
  ringsGroup.add(createLatRing(60, 1.007, 0x7dd3fc, 0.26));
  ringsGroup.add(createLatRing(-60, 1.007, 0x7dd3fc, 0.26));
  earthSpinGroup.add(ringsGroup);

  // Dynamic latitude marker ring (probeLat in 1A or ITCZ in 3A) placed ABOVE cloudMesh (1.016)
  const markerRing = createLatRing(0, 1.022, 0xfde047, 0.96);
  markerRing.visible = false;
  earthSpinGroup.add(markerRing);

  // 3D Spin axis rod (shown in 1A tilted globe)
  const axisGeo = new THREE.CylinderGeometry(0.008, 0.008, 2.52, 8);
  const axisMat = new THREE.MeshBasicMaterial({ color: 0x6ee7b7, transparent: true, opacity: 0.85 });
  const axisMesh = new THREE.Mesh(axisGeo, axisMat);
  axisMesh.visible = false;
  pitchGroup.add(axisMesh);

  // Dynamic 3D jets group (for 3A upper-tropospheric Rossby waves)
  const jetsGroup = new THREE.Group();
  earthSpinGroup.add(jetsGroup);

  // WebGL2 3D Ocean Gyres group (for 4A Perpetual Ocean globe with depth occlusion)
  const oceanGyresGroup = new THREE.Group();
  oceanGyresGroup.visible = false;
  earthSpinGroup.add(oceanGyresGroup);

function buildSolarBeamTubeGeo(yCenter, radius = 0.095, xStart = 2.25, segs = 28) {
  const positions = [];
  const uvs = [];
  const zCenter = 0.0;
  for (let i = 0; i < segs; i += 1) {
    const a0 = (i / segs) * Math.PI * 2;
    const a1 = ((i + 1) / segs) * Math.PI * 2;
    const y0 = yCenter + Math.sin(a0) * radius;
    const z0 = zCenter + Math.cos(a0) * radius;
    const y1 = yCenter + Math.sin(a1) * radius;
    const z1 = zCenter + Math.cos(a1) * radius;
    const r0Sq = Math.max(0.01, 1.015 * 1.015 - y0 * y0 - z0 * z0);
    const r1Sq = Math.max(0.01, 1.015 * 1.015 - y1 * y1 - z1 * z1);
    const hx0 = Math.sqrt(r0Sq);
    const hx1 = Math.sqrt(r1Sq);

    positions.push(
      xStart, y0, z0,   hx0, y0, z0,   hx1, y1, z1,
      xStart, y0, z0,   hx1, y1, z1,   xStart, y1, z1
    );
    uvs.push(
      0, 0,   1, 0,   1, 1,
      0, 0,   1, 1,   0, 1
    );
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

function buildSolarFootprintGeo(yCenter, radius = 0.095, segs = 28, rSurf = 1.028) {
  const positions = [];
  const cxSq = Math.max(0.01, rSurf * rSurf - yCenter * yCenter);
  const cx = Math.sqrt(cxSq);
  for (let i = 0; i < segs; i += 1) {
    const a0 = (i / segs) * Math.PI * 2;
    const a1 = ((i + 1) / segs) * Math.PI * 2;
    const y0 = clamp(yCenter + Math.sin(a0) * radius, -0.96, 0.96);
    const z0 = Math.cos(a0) * radius;
    const y1 = clamp(yCenter + Math.sin(a1) * radius, -0.96, 0.96);
    const z1 = Math.cos(a1) * radius;
    const x0 = Math.sqrt(Math.max(0.01, rSurf * rSurf - y0 * y0 - z0 * z0));
    const x1 = Math.sqrt(Math.max(0.01, rSurf * rSurf - y1 * y1 - z1 * z1));
    positions.push(cx, yCenter, 0, x0, y0, z0, x1, y1, z1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  return geo;
}

  const thcGroup = new THREE.Group();
  thcGroup.visible = false;
  earthSpinGroup.add(thcGroup);

  // Optional 3D Solar Beam tubes + curved surface footprints for 1A tilted Earth
  const solarBeamGroup = new THREE.Group();
  solarBeamGroup.visible = false;
  const beamMat = new THREE.MeshBasicMaterial({
    color: 0xfbbf24,
    transparent: true,
    opacity: 0.24,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  const footMat = new THREE.MeshBasicMaterial({
    color: 0xfde047,
    transparent: true,
    opacity: 0.72,
    side: THREE.DoubleSide,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2
  });
  const eqBeamMesh = new THREE.Mesh(buildSolarBeamTubeGeo(0.0, 0.088), beamMat);
  const eqFootMesh = new THREE.Mesh(buildSolarFootprintGeo(0.0, 0.088), footMat);
  const obBeamMesh = new THREE.Mesh(buildSolarBeamTubeGeo(0.68, 0.088), beamMat);
  const obFootMesh = new THREE.Mesh(buildSolarFootprintGeo(0.68, 0.088), footMat);
  solarBeamGroup.add(eqBeamMesh, eqFootMesh, obBeamMesh, obFootMesh);
  rootGroup.add(solarBeamGroup);

  engine = {
    renderer,
    scene,
    camera,
    rootGroup,
    tiltGroup,
    pitchGroup,
    earthSpinGroup,
    earthMesh,
    earthMat,
    cloudMesh,
    cloudMat,
    atmoMesh,
    atmoMat,
    shellMesh,
    shellMat,
    ringsGroup,
    markerRing,
    axisMesh,
    jetsGroup,
    oceanGyresGroup,
    solarBeamGroup,
    gyreCurves: [],
    gyreParticles: null,
    gyreGlowTex: null,
    lastGyreKey: '',
    thcGroup,
    thcCurves: [],
    thcParticles: null,
    thcMarkers: [],
    lastThcKey: '',
    texturesReady: false,
    textures: [],
    lastJetKey: '',
    fallbackTex,
    fallbackMask,
    fallbackLights,
    w: 0,
    h: 0,
    dpr: 0
  };
  return engine;
}

function makeGlobeGlowTex() {
  const size = 32;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 1, size / 2, size / 2, size / 2);
  g.addColorStop(0.0, 'rgba(255,255,255,1.0)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.68)');
  g.addColorStop(1.0, 'rgba(255,255,255,0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  t.needsUpdate = true;
  return t;
}

function ensureOceanGyres(eng, gyreLoops) {
  const key = gyreLoops.map((g) => `${g.name}:${g.pts.length}`).join('|');
  if (eng.lastGyreKey === key && eng.gyreParticles) return;

  // Dispose old gyre objects cleanly
  while (eng.oceanGyresGroup.children.length > 0) {
    const ch = eng.oceanGyresGroup.children.pop();
    ch.geometry?.dispose?.();
    ch.material?.dispose?.();
  }
  eng.gyreCurves = [];

  const rGyre = 1.012;
  const cTmp = new THREE.Color();
  const cNext = new THREE.Color();

  // 1) Smooth 96-sample closed CatmullRomCurve3 TubeGeometry ribbons for each ocean gyre
  for (const loop of gyreLoops) {
    const rawPts = loop.pts.map(([lon, lat]) => latLonToLocalVec(lat, lon, rGyre));
    const curve = new THREE.CatmullRomCurve3(rawPts, true, 'catmullrom', 0.45);
    const tubeGeo = new THREE.TubeGeometry(curve, 96, 0.0056, 6, true);
    const uvAttr = tubeGeo.attributes.uv;
    const colArr = new Float32Array(uvAttr.count * 3);
    const nCol = loop.colors.length;
    for (let i = 0; i < uvAttr.count; i += 1) {
      const f = (uvAttr.getX(i) % 1 + 1) % 1;
      const cf = f * nCol;
      const i0 = Math.floor(cf) % nCol;
      const i1 = (i0 + 1) % nCol;
      cTmp.set(loop.colors[i0]);
      cNext.set(loop.colors[i1]);
      cTmp.lerp(cNext, cf - Math.floor(cf));
      colArr[i * 3] = cTmp.r;
      colArr[i * 3 + 1] = cTmp.g;
      colArr[i * 3 + 2] = cTmp.b;
    }
    tubeGeo.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
    const tubeMat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.72,
      depthTest: true,
      depthWrite: false
    });
    eng.oceanGyresGroup.add(new THREE.Mesh(tubeGeo, tubeMat));
    eng.gyreCurves.push({ curve, colors: loop.colors });
  }

  // 2) Continuous Antarctic Circumpolar Current hugging 54°S
  const accPts = [];
  for (let i = 0; i < 48; i += 1) {
    const lon = -180 + (i / 48) * 360;
    accPts.push(latLonToLocalVec(-54, lon, rGyre));
  }
  const accCurve = new THREE.CatmullRomCurve3(accPts, true);
  const accGeo = new THREE.TubeGeometry(accCurve, 96, 0.0062, 6, true);
  const accMat = new THREE.MeshBasicMaterial({
    color: 0x60a5fa,
    transparent: true,
    opacity: 0.78,
    depthTest: true,
    depthWrite: false
  });
  eng.oceanGyresGroup.add(new THREE.Mesh(accGeo, accMat));
  eng.gyreCurves.push({ curve: accCurve, colors: ['#93c5fd', '#60a5fa'] });

  // 3) 1,200 animated glowing GPU stream particles (automatic WebGL depth occlusion behind Earth!)
  const pCount = 1200;
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pCount * 3), 3));
  pGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(pCount * 3), 3));
  if (!eng.gyreGlowTex) eng.gyreGlowTex = makeGlobeGlowTex();
  const pMat = new THREE.PointsMaterial({
    map: eng.gyreGlowTex,
    vertexColors: true,
    size: 0.028,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0.92,
    depthTest: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  const pts = new THREE.Points(pGeo, pMat);
  eng.oceanGyresGroup.add(pts);
  eng.gyreParticles = { pts, geo: pGeo, mat: pMat, count: pCount };
  eng.lastGyreKey = key;
}

function updateOceanGyreParticles(eng, timeSec, windDrive, omegaScale, gyreActive) {
  if (!eng.gyreParticles || eng.gyreCurves.length === 0) return;
  const { geo, mat, count } = eng.gyreParticles;
  const posArr = geo.attributes.position.array;
  const colArr = geo.attributes.color.array;
  const nCurves = eng.gyreCurves.length;
  const spd = 0.036 * Math.max(0.0, windDrive) * (gyreActive ? Math.max(0.35, Math.pow(omegaScale, 0.45)) : 0.08);
  const tmpPt = new THREE.Vector3();
  const nTmp = new THREE.Vector3();
  const tanTmp = new THREE.Vector3();
  const sideTmp = new THREE.Vector3();
  const c0 = new THREE.Color();
  const c1 = new THREE.Color();

  for (let i = 0; i < count; i += 1) {
    const ci = i % nCurves;
    const g = eng.gyreCurves[ci];
    const base = (i / count) * nCurves;
    const u = ((base + timeSec * spd) % 1 + 1) % 1;
    g.curve.getPointAt(u, tmpPt);
    g.curve.getTangentAt(u, tanTmp);
    nTmp.copy(tmpPt).normalize();
    sideTmp.crossVectors(tanTmp, nTmp).normalize();
    const spread = (((i * 0.6180339887) % 1) - 0.5) * 0.032;
    tmpPt.addScaledVector(sideTmp, spread);
    tmpPt.normalize().multiplyScalar(1.015);
    posArr[i * 3] = tmpPt.x;
    posArr[i * 3 + 1] = tmpPt.y;
    posArr[i * 3 + 2] = tmpPt.z;

    const nc = g.colors.length;
    const cf = u * nc;
    c0.set(g.colors[Math.floor(cf) % nc]);
    c1.set(g.colors[(Math.floor(cf) + 1) % nc]);
    c0.lerp(c1, cf - Math.floor(cf)).lerp(new THREE.Color(0xffffff), 0.25);
    colArr[i * 3] = c0.r;
    colArr[i * 3 + 1] = c0.g;
    colArr[i * 3 + 2] = c0.b;
  }
  geo.attributes.position.needsUpdate = true;
  geo.attributes.color.needsUpdate = true;
  mat.opacity = gyreActive ? clamp(0.45 + windDrive * 0.45, 0.35, 0.96) : 0.18;
}

function ensureThermohalineBelt(eng, thcPaths) {
  const key = Object.keys(thcPaths).sort().map((k) => `${k}:${thcPaths[k].length}`).join('|');
  if (eng.lastThcKey === key && eng.thcParticles) return;

  while (eng.thcGroup.children.length > 0) {
    const ch = eng.thcGroup.children.pop();
    ch.geometry?.dispose?.();
    if (Array.isArray(ch.material)) ch.material.forEach((m) => m?.dispose?.());
    else ch.material?.dispose?.();
  }
  eng.thcCurves = [];
  eng.thcMarkers = [];

  const specs = [
    { key: 'warmSurfaceMain', r: 1.016, tubeR: 0.0072, cA: 0xf97316, cB: 0xef4444, op: 0.86, isWarm: true, weight: 0.42 },
    { key: 'deepAtlanticPacific', r: 1.007, tubeR: 0.0068, cA: 0x3b82f6, cB: 0x6366f1, op: 0.80, isWarm: false, weight: 0.38 },
    { key: 'deepIndianBranch', r: 1.007, tubeR: 0.0062, cA: 0x2563eb, cB: 0x60a5fa, op: 0.78, isWarm: false, weight: 0.10 },
    { key: 'aabwBranch', r: 1.006, tubeR: 0.0062, cA: 0x1d4ed8, cB: 0x818cf8, op: 0.80, isWarm: false, weight: 0.10 }
  ];
  const cTmp = new THREE.Color();
  const cEnd = new THREE.Color();

  for (const sp of specs) {
    const pts = thcPaths[sp.key];
    if (!Array.isArray(pts) || pts.length < 2) continue;
    const rawPts = pts.map(([lon, lat]) => latLonToLocalVec(lat, lon, sp.r));
    const curve = new THREE.CatmullRomCurve3(rawPts, false, 'catmullrom', 0.45);
    const tubeGeo = new THREE.TubeGeometry(curve, Math.max(48, pts.length * 6), sp.tubeR, 6, false);
    const uvAttr = tubeGeo.attributes.uv;
    const colArr = new Float32Array(uvAttr.count * 3);
    for (let i = 0; i < uvAttr.count; i += 1) {
      const f = clamp(uvAttr.getX(i), 0, 1);
      cTmp.setHex(sp.cA);
      cEnd.setHex(sp.cB);
      cTmp.lerp(cEnd, f);
      colArr[i * 3] = cTmp.r;
      colArr[i * 3 + 1] = cTmp.g;
      colArr[i * 3 + 2] = cTmp.b;
    }
    tubeGeo.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
    const tubeMat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: sp.op,
      depthTest: true,
      depthWrite: false
    });
    eng.thcGroup.add(new THREE.Mesh(tubeGeo, tubeMat));
    eng.thcCurves.push({ curve, r: sp.r + 0.003, isWarm: sp.isWarm, weight: sp.weight });
  }

  // Sinking (NADW, AABW) and Upwelling (N. Pacific, Indian) tangent marker rings
  const ringDefs = [
    { lon: -21, lat: 62.5, col: 0x38bdf8 },
    { lon: -34, lat: -66, col: 0x38bdf8 },
    { lon: -155, lat: 42, col: 0xfbbf24 },
    { lon: 72, lat: -15, col: 0xfbbf24 }
  ];
  for (const rd of ringDefs) {
    const rGeo = new THREE.RingGeometry(0.022, 0.038, 24);
    const rMat = new THREE.MeshBasicMaterial({
      color: rd.col,
      transparent: true,
      opacity: 0.90,
      side: THREE.DoubleSide,
      depthTest: true,
      depthWrite: false
    });
    const rm = new THREE.Mesh(rGeo, rMat);
    const pos = latLonToLocalVec(rd.lat, rd.lon, 1.022);
    rm.position.copy(pos);
    rm.lookAt(pos.clone().multiplyScalar(2));
    eng.thcGroup.add(rm);
    eng.thcMarkers.push(rm);
  }

  // 900 glowing GPU flow particles traveling along warm surface vs deep cold ribbons
  const pCount = 900;
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pCount * 3), 3));
  pGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(pCount * 3), 3));
  if (!eng.gyreGlowTex) eng.gyreGlowTex = makeGlobeGlowTex();
  const pMat = new THREE.PointsMaterial({
    map: eng.gyreGlowTex,
    vertexColors: true,
    size: 0.030,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0.94,
    depthTest: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  const ptsMesh = new THREE.Points(pGeo, pMat);
  eng.thcGroup.add(ptsMesh);
  eng.thcParticles = { pts: ptsMesh, geo: pGeo, mat: pMat, count: pCount };
  eng.lastThcKey = key;
}

function updateThermohalineParticles(eng, timeSec, strengthNorm) {
  if (!eng.thcParticles || eng.thcCurves.length === 0) return;
  const { geo, mat, count } = eng.thcParticles;
  const posArr = geo.attributes.position.array;
  const colArr = geo.attributes.color.array;
  const spd = 0.042 * Math.max(0.08, strengthNorm);
  const tmpPt = new THREE.Vector3();
  const warmC = new THREE.Color(0xfdba74);
  const coldC = new THREE.Color(0x93c5fd);

  // Assign particles proportionally to each curve weight
  const totalW = eng.thcCurves.reduce((acc, c) => acc + c.weight, 0) || 1;
  let cursor = 0;
  for (let ci = 0; ci < eng.thcCurves.length; ci += 1) {
    const item = eng.thcCurves[ci];
    const nSeg = ci === eng.thcCurves.length - 1
      ? Math.max(0, count - cursor)
      : Math.round((item.weight / totalW) * count);
    const col = item.isWarm ? warmC : coldC;
    for (let k = 0; k < nSeg && cursor < count; k += 1) {
      const idx = cursor;
      cursor += 1;
      const u = (((k / Math.max(1, nSeg)) + timeSec * spd) % 1 + 1) % 1;
      item.curve.getPointAt(u, tmpPt);
      tmpPt.normalize().multiplyScalar(item.r);
      posArr[idx * 3] = tmpPt.x;
      posArr[idx * 3 + 1] = tmpPt.y;
      posArr[idx * 3 + 2] = tmpPt.z;
      const pulse = 0.72 + 0.28 * Math.sin(u * Math.PI);
      colArr[idx * 3] = col.r * pulse;
      colArr[idx * 3 + 1] = col.g * pulse;
      colArr[idx * 3 + 2] = col.b * pulse;
    }
  }
  geo.attributes.position.needsUpdate = true;
  geo.attributes.color.needsUpdate = true;
  mat.opacity = clamp(0.45 + strengthNorm * 0.45, 0.36, 0.96);
  for (const rm of eng.thcMarkers) {
    const sc = 0.92 + 0.14 * Math.sin(timeSec * 2.2);
    rm.scale.set(sc, sc, 1);
  }
}

function ensureEarthTextures(eng) {
  if (eng.texturesReady) return true;
  if (!getGeoData().ready) return false;
  const baked = bakePhysicalEarthTextures(2048, 1024);
  if (!baked) return false;

  const makeTex = (canvas, isSrgb) => {
    const t = new THREE.CanvasTexture(canvas);
    t.flipY = true;
    t.colorSpace = isSrgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.ClampToEdgeWrapping;
    t.anisotropy = Math.min(4, eng.renderer.capabilities.getMaxAnisotropy?.() || 1);
    t.needsUpdate = true;
    return t;
  };

  const albedoTex = makeTex(baked.albedoCanvas, true);
  const maskTex = makeTex(baked.landMaskCanvas, false);
  const nightTex = makeTex(baked.nightLightsCanvas, true);

  eng.earthMat.uniforms.uAlbedo.value = albedoTex;
  eng.earthMat.uniforms.uLandMask.value = maskTex;
  eng.earthMat.uniforms.uNightLights.value = nightTex;
  eng.textures = [albedoTex, maskTex, nightTex];
  eng.texturesReady = true;
  return true;
}

function rebuildJets(eng, latHadley, latPolar, rotating, phase, isDark) {
  // Dispose old jet lines cleanly
  while (eng.jetsGroup.children.length > 0) {
    const child = eng.jetsGroup.children.pop();
    child.geometry?.dispose?.();
    child.material?.dispose?.();
  }
  if (!rotating) return;
  const rJet = 1.135;
  const specs = [
    { lat: latHadley, amp: 1.8, wave: 3, col: isDark ? 0xfbbf24 : 0xd97706 },
    { lat: -latHadley, amp: 1.8, wave: 3, col: isDark ? 0xfbbf24 : 0xd97706 },
    { lat: latPolar, amp: 4.5, wave: 4, col: isDark ? 0xc084fc : 0x7e22ce },
    { lat: -latPolar, amp: 4.5, wave: 4, col: isDark ? 0xc084fc : 0x7e22ce }
  ];
  for (const s of specs) {
    const pts = [];
    for (let lon = -180; lon <= 180; lon += 4) {
      const wl = s.lat + s.amp * Math.sin(lon * s.wave * DEG2RAD - phase);
      pts.push(latLonToLocalVec(wl, lon, rJet));
    }
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    const mat = new THREE.LineBasicMaterial({ color: s.col, transparent: true, opacity: 0.72 });
    eng.jetsGroup.add(new THREE.Line(geo, mat));
  }
}

function makeAnalyticalProjector(cx, cy, radiusPx, yawDeg, pitchDeg, signedTiltDeg = 0) {
  const pitch = pitchDeg * DEG2RAD;
  const tilt = signedTiltDeg * DEG2RAD;
  const ct = Math.cos(tilt);
  const st = Math.sin(tilt);
  return (latDeg, lonDeg, rMult = 1.0) => {
    const lat = latDeg * DEG2RAD;
    const lon = (lonDeg - yawDeg) * DEG2RAD;
    const x0 = Math.cos(lat) * Math.sin(lon);
    const y0 = Math.sin(lat);
    const z0 = Math.cos(lat) * Math.cos(lon);
    const y1 = y0 * Math.cos(pitch) - z0 * Math.sin(pitch);
    const z1 = y0 * Math.sin(pitch) + z0 * Math.cos(pitch);
    const xt = x0 * ct + y1 * st;
    const yt = -x0 * st + y1 * ct;
    return {
      sx: cx + xt * radiusPx * rMult,
      sy: cy - yt * radiusPx * rMult,
      z: z1,
      visible: z1 >= -0.02
    };
  };
}

/**
 * Renders the Real-World Three.js WebGL2 globe synchronously on demand into ctx inside rect.
 * Returns { rendered, cx, cy, radiusPx, projectLatLon }.
 */
export function renderRealWorldGlobe(ctx, rect, params = {}) {
  const cx = params.cx ?? (rect.x + rect.w * 0.5);
  const cy = params.cy ?? (rect.y + rect.h * 0.5);
  const radiusPx = Math.max(40, params.radiusPx ?? Math.min(rect.w, rect.h) * 0.36);
  const yawDeg = params.yawDeg ?? 100;
  const pitchDeg = clamp(params.pitchDeg ?? 14, -72, 72);
  const signedTiltDeg = params.signedTiltDeg ?? 0;
  const isDark = params.isDark !== false;
  const dpr = Math.max(1, Math.min(2, params.dpr || 1));

  const fallback = {
    rendered: false,
    cx,
    cy,
    radiusPx,
    projectLatLon: makeAnalyticalProjector(cx, cy, radiusPx, yawDeg, pitchDeg, signedTiltDeg)
  };

  if (!getGeoData().ready) return fallback;
  const eng = initEngine();
  if (!eng) return fallback;
  if (!ensureEarthTextures(eng)) return fallback;

  const w = Math.max(64, Math.round(rect.w));
  const h = Math.max(64, Math.round(rect.h));
  const prevToneMapping = eng.renderer.toneMapping;
  const prevExposure = eng.renderer.toneMappingExposure;
  setSharedRendererSize(w, h, dpr);
  eng.renderer.toneMapping = THREE.NoToneMapping;

  try {
  // Exact perspective camera matching desired radiusPx centered at (cx, cy) inside rect
  const fovDeg = 34;
  const fovRad = fovDeg * DEG2RAD;
  const halfHWorld = Math.max(1.2, (h * 0.5) / radiusPx);
  const distZ = halfHWorld / Math.tan(fovRad * 0.5);
  const aspect = w / h;
  const offX = ((cx - (rect.x + w * 0.5)) / radiusPx);
  const offY = ((cy - (rect.y + h * 0.5)) / radiusPx);

  eng.camera.fov = fovDeg;
  eng.camera.aspect = aspect;
  eng.camera.position.set(-offX, offY, distZ);
  eng.camera.lookAt(-offX, offY, 0);
  eng.camera.updateProjectionMatrix();
  eng.camera.updateMatrixWorld(true);

  // Apply geographic rotations (zero-mirror verified: lon=yawDeg faces +Z camera!)
  // Apply axial tilt around Z for 1A so North Pole tilts right (+X Sun) when signedTiltDeg > 0
  eng.tiltGroup.rotation.set(0, 0, -signedTiltDeg * DEG2RAD);
  eng.pitchGroup.rotation.set(pitchDeg * DEG2RAD, 0, 0);
  eng.earthSpinGroup.rotation.set(0, (-yawDeg - 90) * DEG2RAD, 0);
  eng.rootGroup.updateMatrixWorld(true);

  // Sun direction vector
  const sDir = params.sunDir || [1, 0, 0.22];
  eng.earthMat.uniforms.uSunDir.value.set(sDir[0], sDir[1], sDir[2]).normalize();
  eng.cloudMat.uniforms.uSunDir.value.copy(eng.earthMat.uniforms.uSunDir.value);
  eng.atmoMat.uniforms.uSunDir.value.copy(eng.earthMat.uniforms.uSunDir.value);

  // Uniform updates
  eng.earthMat.uniforms.uAmbient.value = params.ambient ?? (isDark ? 0.30 : 0.42);
  eng.earthMat.uniforms.uIsDark.value = isDark ? 1.0 : 0.0;
  eng.earthMat.uniforms.uBeltMode.value = params.beltMode ?? 0.0;
  eng.earthMat.uniforms.uBeltAlpha.value = params.beltAlpha ?? 0.85;
  eng.earthMat.uniforms.uTiltRad.value = (params.axialTiltDeg ?? 23.5) * DEG2RAD;
  eng.earthMat.uniforms.uItczLatRad.value = (params.itczLatDeg ?? 0) * DEG2RAD;
  eng.earthMat.uniforms.uHadleyRad.value = (params.latHadleyDeg ?? 30) * DEG2RAD;
  eng.earthMat.uniforms.uPolarRad.value = (params.latPolarDeg ?? 60) * DEG2RAD;
  eng.earthMat.uniforms.uRotating.value = params.rotating === false ? 0.0 : 1.0;

  eng.cloudMesh.visible = params.showClouds !== false;
  eng.cloudMat.uniforms.uTime.value = params.timeSec ?? 0;
  eng.cloudMat.uniforms.uItczLatRad.value = (params.itczLatDeg ?? 0) * DEG2RAD;
  eng.cloudMat.uniforms.uHadleyRad.value = (params.latHadleyDeg ?? 30) * DEG2RAD;
  eng.cloudMat.uniforms.uPolarRad.value = (params.latPolarDeg ?? 60) * DEG2RAD;
  eng.cloudMat.uniforms.uRotating.value = params.rotating === false ? 0.0 : 1.0;
  eng.cloudMat.uniforms.uOpacity.value = params.cloudOpacity ?? 0.48;
  eng.cloudMat.uniforms.uConvectiveMode.value = params.convectiveClouds ? 1.0 : 0.0;

  eng.atmoMat.uniforms.uIntensity.value = isDark ? 1.18 : 0.72;
  eng.shellMesh.visible = Boolean(params.showAtmShell);
  eng.ringsGroup.visible = params.showLatRings !== false;
  eng.axisMesh.visible = Boolean(params.showSpinAxis);

  // Highlighted latitude ring (probeLat in 1A, ITCZ in 3A) above cloudMesh (1.016)
  if (Number.isFinite(params.markerLatDeg)) {
    const mLat = clamp(params.markerLatDeg, -88, 88);
    const rRing = 1.022;
    const radY = mLat * DEG2RAD;
    const cR = Math.cos(radY) * rRing;
    const yR = Math.sin(radY) * rRing;
    const posArr = eng.markerRing.geometry.attributes.position.array;
    const segs = posArr.length / 3 - 1;
    for (let i = 0; i <= segs; i += 1) {
      const lon = (-180 + (i / segs) * 360) * DEG2RAD;
      posArr[i * 3] = cR * Math.cos(lon);
      posArr[i * 3 + 1] = yR;
      posArr[i * 3 + 2] = -cR * Math.sin(lon);
    }
    eng.markerRing.geometry.attributes.position.needsUpdate = true;
    eng.markerRing.material.color.set(params.markerColor || '#fde047');
    eng.markerRing.visible = true;
  } else {
    eng.markerRing.visible = false;
  }

  // Optional 3D Jet Streams (Mode 3A)
  eng.jetsGroup.visible = Boolean(params.showJets);
  if (params.showJets) {
    const phase = (params.timeSec ?? 0) * 0.55;
    const jKey = `${params.latHadleyDeg ?? 30}:${params.latPolarDeg ?? 60}:${params.rotating !== false}:${Math.round(phase * 12)}:${isDark}`;
    if (jKey !== eng.lastJetKey) {
      rebuildJets(eng, params.latHadleyDeg ?? 30, params.latPolarDeg ?? 60, params.rotating !== false, phase, isDark);
      eng.lastJetKey = jKey;
    }
  }

  // Optional WebGL2 3D Ocean Gyres (Mode 4A Perpetual Ocean globe with depth occlusion)
  const hasOceanGyres = Array.isArray(params.oceanGyres) && params.oceanGyres.length > 0;
  eng.oceanGyresGroup.visible = hasOceanGyres;
  if (hasOceanGyres) {
    ensureOceanGyres(eng, params.oceanGyres);
    const windDrive = params.gyreWindDrive ?? 1.0;
    const omegaScale = params.gyreOmegaScale ?? 1.0;
    const gyreActive = params.gyreActive !== false;
    updateOceanGyreParticles(eng, params.timeSec ?? 0, windDrive, omegaScale, gyreActive);
    for (const ch of eng.oceanGyresGroup.children) {
      if (ch.isMesh && ch.material) {
        ch.material.opacity = gyreActive ? clamp(0.45 + omegaScale * 0.35, 0.35, 0.85) : 0.16;
      }
    }
  }

  // Optional WebGL2 3D Thermohaline Conveyor Belt (Mode 4D NADW/AABW)
  const hasThc = Boolean(params.thermohalineLoops && typeof params.thermohalineLoops === 'object');
  eng.thcGroup.visible = hasThc;
  if (hasThc) {
    ensureThermohalineBelt(eng, params.thermohalineLoops);
    updateThermohalineParticles(eng, params.timeSec ?? 0, params.thcStrengthNorm ?? 1.0);
  }

  // Optional 3D Solar Beams (Mode 1A tilted globe)
  eng.solarBeamGroup.visible = Boolean(params.showSolarBeams);

  // Synchronous on-demand WebGL render (ZERO internal rAF!)
  eng.renderer.render(eng.scene, eng.camera);
  ctx.drawImage(eng.renderer.domElement, rect.x, rect.y, w, h);
  } finally {
    eng.renderer.toneMapping = prevToneMapping;
    eng.renderer.toneMappingExposure = prevExposure;
  }

  // Exact 3D->2D screen-space projector synced with active camera & transform matrix
  const tmpV = new THREE.Vector3();
  const centerWorld = new THREE.Vector3(0, 0, 0);
  const projectLatLon = (latDeg, lonDeg, rMult = 1.0) => {
    latLonToLocalVec(latDeg, lonDeg, rMult, tmpV);
    tmpV.applyMatrix4(eng.earthSpinGroup.matrixWorld);
    const zWorld = tmpV.z;
    tmpV.project(eng.camera);
    const sx = rect.x + (tmpV.x * 0.5 + 0.5) * w;
    const sy = rect.y + (-tmpV.y * 0.5 + 0.5) * h;
    return {
      sx,
      sy,
      z: zWorld - centerWorld.z,
      visible: zWorld >= -0.02 * rMult
    };
  };

  return { rendered: true, cx, cy, radiusPx, projectLatLon };
}

export function disposeGlobeEngine() {
  if (!engine) return;
  const eng = engine;
  engine = null;
  try {
    eng.earthMesh?.geometry?.dispose?.();
    eng.earthMat?.dispose?.();
    eng.cloudMesh?.geometry?.dispose?.();
    eng.cloudMat?.dispose?.();
    eng.atmoMesh?.geometry?.dispose?.();
    eng.atmoMat?.dispose?.();
    eng.shellMesh?.geometry?.dispose?.();
    eng.shellMat?.dispose?.();
    eng.axisMesh?.geometry?.dispose?.();
    eng.axisMesh?.material?.dispose?.();
    eng.markerRing?.geometry?.dispose?.();
    eng.markerRing?.material?.dispose?.();
    eng.ringsGroup?.traverse?.((obj) => {
      obj.geometry?.dispose?.();
      obj.material?.dispose?.();
    });
    eng.jetsGroup?.traverse?.((obj) => {
      obj.geometry?.dispose?.();
      obj.material?.dispose?.();
    });
    eng.oceanGyresGroup?.traverse?.((obj) => {
      obj.geometry?.dispose?.();
      obj.material?.dispose?.();
    });
    eng.thcGroup?.traverse?.((obj) => {
      obj.geometry?.dispose?.();
      obj.material?.dispose?.();
    });
    eng.solarBeamGroup?.traverse?.((obj) => {
      obj.geometry?.dispose?.();
      obj.material?.dispose?.();
    });
    eng.gyreGlowTex?.dispose?.();
    for (const tex of eng.textures) tex?.dispose?.();
    eng.fallbackTex?.dispose?.();
    eng.fallbackMask?.dispose?.();
    eng.fallbackLights?.dispose?.();
    eng.renderer?.dispose?.();
  } catch { /* ignore disposal errors */ }
}
