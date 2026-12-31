/**
 * Aurora Real-World Engine v4.0 — Solar System Planet Atlas & Terminator Shaders
 * Pure Vanilla ES Module (Zero-Build, 100% Offline via static import.meta.url WebP assets).
 *
 * Uses explicit static `new URL('../assets/planets/<file>.webp', import.meta.url)` literals
 * so scripts/sync-standalone.mjs (collectLabShareDeps) transitively syncs the 9 WebP maps
 * ONLY into the labs that import this module.
 *
 * Provides:
 *  - Two-Stage instant procedural fallback + async WebP decode + IndexedDB cache
 *  - Reusable Earth Day/Night Terminator + Golden City Lights + Rayleigh Rim GLSL material
 *  - Reusable Planet solar-terminator GLSL material
 *  - Accurate Saturn Ring mesh with Cassini Division & Encke Gap radial alpha strip
 */

const ATLAS_DB_NAME = 'ggie_planet_atlas_v4';
const ATLAS_STORE = 'maps';

// Explicit static literals for transitive sync detection (sync-standalone.mjs metaUrlRe)
const PLANET_URLS = {
  earth_day: new URL('../assets/planets/earth_day.webp', import.meta.url).href,
  earth_night: new URL('../assets/planets/earth_night.webp', import.meta.url).href,
  moon_lro: new URL('../assets/planets/moon_lro.webp', import.meta.url).href,
  mars_viking: new URL('../assets/planets/mars_viking.webp', import.meta.url).href,
  jupiter_cassini: new URL('../assets/planets/jupiter_cassini.webp', import.meta.url).href,
  saturn_cassini: new URL('../assets/planets/saturn_cassini.webp', import.meta.url).href,
  saturn_ring_alpha: new URL('../assets/planets/saturn_ring_alpha.webp', import.meta.url).href,
  venus_magellan: new URL('../assets/planets/venus_magellan.webp', import.meta.url).href,
  mercury_messenger: new URL('../assets/planets/mercury_messenger.webp', import.meta.url).href
};

export const PLANET_ATLAS_MANIFEST = Object.freeze({
  earth: { day: 'earth_day', night: 'earth_night', fallback: '#1d4ed8', atmo: '#38bdf8', labelTh: 'โลก' },
  moon: { day: 'moon_lro', fallback: '#9ca3af', atmo: null, labelTh: 'ดวงจันทร์' },
  mars: { day: 'mars_viking', fallback: '#c2593a', atmo: '#fb923c', labelTh: 'ดาวอังคาร' },
  jupiter: { day: 'jupiter_cassini', fallback: '#c8a986', atmo: '#e2c59d', labelTh: 'ดาวพฤหัสบดี' },
  saturn: { day: 'saturn_cassini', ring: 'saturn_ring_alpha', fallback: '#e4cf9c', atmo: '#fde68a', labelTh: 'ดาวเสาร์' },
  venus: { day: 'venus_magellan', fallback: '#d8c290', atmo: '#fde68a', labelTh: 'ดาวศุกร์' },
  mercury: { day: 'mercury_messenger', fallback: '#9ca3af', atmo: null, labelTh: 'ดาวพุธ' },
  uranus: { day: null, fallback: '#7dd3fc', atmo: '#bae6fd', labelTh: 'ดาวยูเรนัส' },
  neptune: { day: null, fallback: '#3b82f6', atmo: '#60a5fa', labelTh: 'ดาวเนปจูน' },
  pluto: { day: 'moon_lro', fallback: '#cbd5e1', atmo: null, labelTh: 'ดาวพลูโต' },
  charon: { day: 'moon_lro', fallback: '#94a3b8', atmo: null, labelTh: 'คารอน' }
});

const imgCache = new Map(); // assetKey -> { img, status: 'loading'|'ok'|'err', cbs: Set<Function> }
const texCache = new Map(); // assetKey -> THREE.Texture
const procTexCache = new Map(); // bodyId -> THREE.CanvasTexture

function resolveAssetKey(bodyIdOrKey) {
  if (PLANET_URLS[bodyIdOrKey]) return bodyIdOrKey;
  const spec = PLANET_ATLAS_MANIFEST[String(bodyIdOrKey || '').toLowerCase()];
  return spec?.day || null;
}

export function getPlanetAtlasUrl(bodyIdOrKey) {
  const key = resolveAssetKey(bodyIdOrKey);
  return key ? PLANET_URLS[key] : null;
}

export function getPlanetNightAtlasUrl() {
  return PLANET_URLS.earth_night;
}

export function getSaturnRingAtlasUrl() {
  return PLANET_URLS.saturn_ring_alpha;
}

function openAtlasDb() {
  try {
    if (typeof indexedDB === 'undefined' || !indexedDB?.open) return Promise.resolve(null);
    return new Promise((resolve) => {
      const req = indexedDB.open(ATLAS_DB_NAME, 1);
      req.onupgradeneeded = () => {
        try {
          if (!req.result.objectStoreNames.contains(ATLAS_STORE)) {
            req.result.createObjectStore(ATLAS_STORE);
          }
        } catch { /* ignore */ }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    });
  } catch {
    return Promise.resolve(null);
  }
}

function loadAssetImage(assetKey, onReady = null) {
  if (typeof Image === 'undefined' || !assetKey || !PLANET_URLS[assetKey]) return null;
  let rec = imgCache.get(assetKey);
  if (rec) {
    if (rec.status === 'ok') return rec.img;
    if (rec.status === 'loading' && typeof onReady === 'function') rec.cbs.add(onReady);
    return null;
  }

  const img = new Image();
  rec = { img, status: 'loading', cbs: new Set() };
  if (typeof onReady === 'function') rec.cbs.add(onReady);
  imgCache.set(assetKey, rec);

  const notify = () => {
    const callbacks = [...rec.cbs];
    rec.cbs.clear();
    for (const cb of callbacks) {
      try { cb(assetKey, img); } catch { /* ignore */ }
    }
  };

  img.onload = () => {
    rec.status = img.naturalWidth > 0 ? 'ok' : 'err';
    if (rec.status === 'ok') notify();
    else rec.cbs.clear();
  };
  img.onerror = () => {
    rec.status = 'err';
    rec.cbs.clear();
  };

  // Warm-cache check via IndexedDB (instant on repeat offline visits)
  const fallbackSrc = PLANET_URLS[assetKey];
  if (typeof indexedDB !== 'undefined' && typeof fetch === 'function' && typeof URL !== 'undefined' && URL.createObjectURL) {
    openAtlasDb()
      .then((db) => {
        if (!db) { img.src = fallbackSrc; return; }
        const tx = db.transaction(ATLAS_STORE, 'readonly');
        const req = tx.objectStore(ATLAS_STORE).get(assetKey);
        req.onsuccess = () => {
          const blob = req.result;
          if (blob && blob instanceof Blob && blob.size > 512) {
            const objUrl = URL.createObjectURL(blob);
            img.addEventListener('load', () => { try { URL.revokeObjectURL(objUrl); } catch { /* ignore */ } }, { once: true });
            img.addEventListener('error', () => {
              try { URL.revokeObjectURL(objUrl); } catch { /* ignore */ }
              img.src = fallbackSrc;
            }, { once: true });
            img.src = objUrl;
          } else {
            img.src = fallbackSrc;
            // Cache asynchronously without blocking paint
            fetch(fallbackSrc)
              .then((r) => (r.ok ? r.blob() : null))
              .then((b) => {
                if (!b || b.size < 512) return;
                try {
                  const wtx = db.transaction(ATLAS_STORE, 'readwrite');
                  wtx.objectStore(ATLAS_STORE).put(b, assetKey);
                } catch { /* ignore */ }
              })
              .catch(() => {});
          }
        };
        req.onerror = () => { img.src = fallbackSrc; };
      })
      .catch(() => { img.src = fallbackSrc; });
  } else {
    img.src = fallbackSrc;
  }

  return null;
}

export function getPlanetImage(bodyIdOrKey, onReady = null) {
  const key = resolveAssetKey(bodyIdOrKey);
  if (!key) return null;
  return loadAssetImage(key, onReady);
}

export function getPlanetNightImage(onReady = null) {
  return loadAssetImage('earth_night', onReady);
}

export function getSaturnRingImage(onReady = null) {
  return loadAssetImage('saturn_ring_alpha', onReady);
}

function buildFallbackCanvasTexture(THREE, bodyId) {
  if (typeof document === 'undefined') return null;
  const k = String(bodyId || 'earth').toLowerCase();
  if (procTexCache.has(k)) return procTexCache.get(k);
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  const g = ctx.createLinearGradient(0, 0, 0, c.height);
  if (k === 'jupiter') {
    g.addColorStop(0.0, '#7c6552'); g.addColorStop(0.25, '#c8a986'); g.addColorStop(0.45, '#e8d7be');
    g.addColorStop(0.60, '#b56e45'); g.addColorStop(0.80, '#d8be9e'); g.addColorStop(1.0, '#6a584a');
  } else if (k === 'saturn') {
    g.addColorStop(0.0, '#8f7d5d'); g.addColorStop(0.28, '#e4cf9c'); g.addColorStop(0.50, '#cbb079');
    g.addColorStop(0.72, '#f0dfb4'); g.addColorStop(1.0, '#7d6d52');
  } else if (k === 'mars') {
    g.addColorStop(0.0, '#e2e8f0'); g.addColorStop(0.09, '#b45334'); g.addColorStop(0.5, '#c2593a');
    g.addColorStop(0.91, '#8b3a28'); g.addColorStop(1.0, '#e2e8f0');
  } else if (k === 'venus') {
    g.addColorStop(0.0, '#d8c290'); g.addColorStop(0.4, '#eed9a5'); g.addColorStop(1.0, '#b59457');
  } else if (k === 'uranus') {
    g.addColorStop(0.0, '#a5f3fc'); g.addColorStop(0.5, '#67e8f9'); g.addColorStop(1.0, '#22d3ee');
  } else if (k === 'neptune') {
    g.addColorStop(0.0, '#1d4ed8'); g.addColorStop(0.5, '#3b82f6'); g.addColorStop(1.0, '#1e3a8a');
  } else if (k === 'moon' || k === 'mercury' || k === 'pluto' || k === 'charon') {
    g.addColorStop(0.0, '#94a3b8'); g.addColorStop(0.5, '#cbd5e1'); g.addColorStop(1.0, '#64748b');
  } else {
    g.addColorStop(0.0, '#e2e8f0'); g.addColorStop(0.14, '#1d4ed8'); g.addColorStop(0.5, '#0f5298');
    g.addColorStop(0.86, '#1e40af'); g.addColorStop(1.0, '#e2e8f0');
  }
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, c.width, c.height);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  procTexCache.set(k, tex);
  return tex;
}

export function getPlanetTexture(bodyIdOrKey, THREE, onReady = null) {
  if (!THREE || typeof document === 'undefined') return null;
  const key = resolveAssetKey(bodyIdOrKey);
  if (!key) return buildFallbackCanvasTexture(THREE, bodyIdOrKey);
  if (texCache.has(key)) return texCache.get(key);

  const img = loadAssetImage(key, () => {
    if (!texCache.has(key)) {
      const readyImg = imgCache.get(key)?.img;
      if (readyImg && readyImg.naturalWidth > 0) {
        const tex = new THREE.Texture(readyImg);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.generateMipmaps = true;
        tex.needsUpdate = true;
        texCache.set(key, tex);
      }
    }
    if (typeof onReady === 'function') onReady(bodyIdOrKey, texCache.get(key) || null);
  });

  if (img && img.naturalWidth > 0) {
    const tex = new THREE.Texture(img);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = true;
    tex.needsUpdate = true;
    texCache.set(key, tex);
    return tex;
  }
  return buildFallbackCanvasTexture(THREE, bodyIdOrKey);
}

// =========================================================================
// REUSABLE GLSL SHADERS (EARTH DAY/NIGHT CITY LIGHTS + PLANET TERMINATOR)
// =========================================================================
const PLANET_VERT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vNormalW;
  varying vec3 vPosW;
  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vPosW = wp.xyz;
    vNormalW = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const EARTH_DAY_NIGHT_FRAG = /* glsl */ `
  uniform sampler2D uAlbedo;
  uniform sampler2D uNightLights;
  uniform vec3 uSunDir;
  uniform float uHasDayTex;
  uniform float uHasNightTex;
  uniform float uIsDark;
  varying vec2 vUv;
  varying vec3 vNormalW;
  varying vec3 vPosW;
  void main() {
    vec3 N = normalize(vNormalW);
    vec3 V = normalize(cameraPosition - vPosW);
    vec3 L = normalize(uSunDir);
    float ndl = dot(N, L);
    float ndv = max(dot(N, V), 0.0);
    float fres = pow(1.0 - ndv, 4.4);
    float dayF = smoothstep(-0.18, 0.24, ndl);
    float diff = max(ndl, 0.0);

    vec3 baseCol = uHasDayTex > 0.5
      ? texture2D(uAlbedo, vUv).rgb
      : mix(vec3(0.06, 0.28, 0.62), vec3(0.18, 0.54, 0.34), smoothstep(0.35, 0.65, sin(vUv.x * 16.0) * cos(vUv.y * 10.0) * 0.5 + 0.5));
    vec3 nightCity = uHasNightTex > 0.5 ? texture2D(uNightLights, vUv).rgb : vec3(0.0);

    // Subtle cool-amber twilight scattering (prevents muddy brown band across terminator)
    float twilight = exp(-pow((ndl + 0.01) * 7.2, 2.0));
    vec3 twiCol = vec3(0.75, 0.56, 0.42) * twilight * 0.08 * (0.45 + 0.55 * fres);

    // Golden Black-Marble city lights shine cleanly on the dark night hemisphere
    float nightMask = smoothstep(0.02, -0.24, ndl);
    vec3 cityBoost = nightCity * vec3(1.18, 0.94, 0.62) * nightMask * mix(0.65, 1.25, uIsDark);
    vec3 nightCol = baseCol * mix(0.16, 0.07, uIsDark) + cityBoost;
    // Balanced sunlit albedo (prevents blown-out pure-white Sahara / Arabia)
    vec3 dayCol = baseCol * (0.22 + 0.64 * diff);
    vec3 col = mix(nightCol, dayCol, dayF) + twiCol;

    // Velvety Rayleigh atmospheric rim (zero hard circular step cutoff)
    vec3 rayleigh = mix(vec3(0.16, 0.50, 0.90), vec3(0.36, 0.78, 1.0), dayF);
    col += rayleigh * fres * (0.09 + 0.16 * dayF) * mix(0.68, 1.0, uIsDark);
    gl_FragColor = vec4(pow(clamp(col, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
  }
`;

const PLANET_LIT_FRAG = /* glsl */ `
  uniform sampler2D uAlbedo;
  uniform vec3 uBaseColor;
  uniform vec3 uSunDir;
  uniform float uHasTex;
  uniform float uIsDark;
  varying vec2 vUv;
  varying vec3 vNormalW;
  varying vec3 vPosW;
  void main() {
    vec3 N = normalize(vNormalW);
    vec3 V = normalize(cameraPosition - vPosW);
    vec3 L = normalize(uSunDir);
    float ndl = dot(N, L);
    float ndv = max(dot(N, V), 0.0);
    float dayF = smoothstep(-0.10, 0.20, ndl);
    float lambert = max(ndl, 0.0) * 0.92 + 0.14;
    vec3 albedo = uHasTex > 0.5 ? texture2D(uAlbedo, vUv).rgb : uBaseColor;
    vec3 lit = albedo * lambert * 1.12;
    vec3 night = albedo * mix(0.24, 0.09, uIsDark);
    vec3 col = mix(night, lit, dayF);
    float rim = pow(1.0 - ndv, 3.2) * (0.12 + 0.22 * dayF);
    col += mix(uBaseColor, vec3(0.95, 0.97, 1.0), 0.45) * rim;
    gl_FragColor = vec4(pow(clamp(col, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
  }
`;

export function createEarthDayNightMaterial(THREE, { onReady = null, sunDir = null, isDark = true } = {}) {
  const dayTex = getPlanetTexture('earth_day', THREE, (k, t) => {
    if (t && mat.uniforms.uAlbedo) {
      mat.uniforms.uAlbedo.value = t;
      mat.uniforms.uHasDayTex.value = 1.0;
    }
    onReady?.(k);
  });
  const nightTex = getPlanetTexture('earth_night', THREE, (k, t) => {
    if (t && mat.uniforms.uNightLights) {
      mat.uniforms.uNightLights.value = t;
      mat.uniforms.uHasNightTex.value = 1.0;
    }
    onReady?.(k);
  });
  const dayReady = texCache.has('earth_day');
  const nightReady = texCache.has('earth_night');

  const mat = new THREE.ShaderMaterial({
    vertexShader: PLANET_VERT,
    fragmentShader: EARTH_DAY_NIGHT_FRAG,
    uniforms: {
      uAlbedo: { value: dayTex },
      uNightLights: { value: nightTex },
      uSunDir: { value: sunDir || new THREE.Vector3(-1, 0, 0) },
      uHasDayTex: { value: dayReady ? 1.0 : 0.0 },
      uHasNightTex: { value: nightReady ? 1.0 : 0.0 },
      uIsDark: { value: isDark ? 1.0 : 0.0 }
    }
  });
  return mat;
}

export function createPlanetLitMaterial(THREE, bodyId = 'mars', { onReady = null, sunDir = null, isDark = true } = {}) {
  const key = resolveAssetKey(bodyId);
  const spec = PLANET_ATLAS_MANIFEST[String(bodyId || '').toLowerCase()] || PLANET_ATLAS_MANIFEST.mars;
  const tex = key ? getPlanetTexture(key, THREE, (k, t) => {
    if (t && mat.uniforms.uAlbedo) {
      mat.uniforms.uAlbedo.value = t;
      mat.uniforms.uHasTex.value = 1.0;
    }
    onReady?.(k);
  }) : null;
  const mat = new THREE.ShaderMaterial({
    vertexShader: PLANET_VERT,
    fragmentShader: PLANET_LIT_FRAG,
    uniforms: {
      uAlbedo: { value: tex },
      uBaseColor: { value: new THREE.Color(spec.fallback) },
      uSunDir: { value: sunDir || new THREE.Vector3(-1, 0, 0) },
      uHasTex: { value: key && texCache.has(key) ? 1.0 : 0.0 },
      uIsDark: { value: isDark ? 1.0 : 0.0 }
    }
  });
  return mat;
}

/**
 * Updates an existing planet lit ShaderMaterial to switch between bodies smoothly (zero allocation).
 */
export function bindPlanetMaterialBody(material, THREE, bodyId, onReady = null) {
  if (!material?.uniforms) return;
  const id = String(bodyId || 'mars').toLowerCase();
  const key = resolveAssetKey(id);
  const spec = PLANET_ATLAS_MANIFEST[id] || PLANET_ATLAS_MANIFEST.mars;
  if (material.uniforms.uBaseColor) material.uniforms.uBaseColor.value.set(spec.fallback);
  if (!key) {
    if (material.uniforms.uHasTex) material.uniforms.uHasTex.value = 0.0;
    return;
  }
  const tex = getPlanetTexture(key, THREE, (k, t) => {
    if (material.userData?._activeBodyId === id && t && material.uniforms.uAlbedo) {
      material.uniforms.uAlbedo.value = t;
      material.uniforms.uHasTex.value = 1.0;
    }
    onReady?.(k);
  });
  material.userData = material.userData || {};
  material.userData._activeBodyId = id;
  if (tex && material.uniforms.uAlbedo) {
    material.uniforms.uAlbedo.value = tex;
    material.uniforms.uHasTex.value = texCache.has(key) ? 1.0 : 0.0;
  }
}

/**
 * Builds a radial-UV Saturn Ring mesh using the NASA Cassini alpha strip (Cassini Division + Encke Gap).
 */
export function createSaturnRingMesh(THREE, innerR = 1.24, outerR = 2.32, { onReady = null, opacity = 0.92 } = {}) {
  const geo = new THREE.RingGeometry(innerR, outerR, 72, 1);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  const span = Math.max(1e-4, outerR - innerR);
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const r = Math.hypot(x, y);
    const u = Math.max(0, Math.min(1, (r - innerR) / span));
    uv.setXY(i, u, 0.5);
  }
  geo.rotateX(-Math.PI * 0.5);
  const defaultSun = new THREE.Vector3(0.8, 0.3, 0.5).normalize();
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false,
    uniforms: {
      uMap: { value: null },
      uHasTex: { value: 0.0 },
      uOpacity: { value: opacity },
      uSunDir: { value: defaultSun }
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vLocalPos;
      void main() {
        vUv = uv;
        vLocalPos = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform float uHasTex;
      uniform float uOpacity;
      uniform vec3 uSunDir;
      varying vec2 vUv;
      varying vec3 vLocalPos;
      void main() {
        vec4 base = uHasTex > 0.5
          ? texture2D(uMap, vUv)
          : vec4(0.95, 0.89, 0.74, 0.85 * smoothstep(0.0, 0.12, vUv.x) * (1.0 - smoothstep(0.90, 1.0, vUv.x)));
        // Authentic planet-on-ring shadow cylinder behind night hemisphere
        vec3 L = normalize(uSunDir);
        float proj = dot(vLocalPos, L);
        float shadow = 1.0;
        if (proj < 0.0) {
          float perpDist = length(vLocalPos - L * proj);
          shadow = mix(0.18, 1.0, smoothstep(0.92, 1.08, perpDist));
        }
        gl_FragColor = vec4(base.rgb * shadow, base.a * uOpacity);
      }
    `
  });
  const tex = getPlanetTexture('saturn_ring_alpha', THREE, (k, t) => {
    if (t) {
      mat.uniforms.uMap.value = t;
      mat.uniforms.uHasTex.value = 1.0;
    }
    onReady?.(k);
  });
  if (tex && texCache.has('saturn_ring_alpha')) {
    mat.uniforms.uMap.value = tex;
    mat.uniforms.uHasTex.value = 1.0;
  }
  const mesh = new THREE.Mesh(geo, mat);
  mesh.rotation.z = 0.34;
  return mesh;
}

export function disposePlanetAtlas() {
  for (const t of texCache.values()) {
    try { t?.dispose?.(); } catch { /* ignore */ }
  }
  texCache.clear();
  for (const t of procTexCache.values()) {
    try { t?.dispose?.(); } catch { /* ignore */ }
  }
  procTexCache.clear();
}
