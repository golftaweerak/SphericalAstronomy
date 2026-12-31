/**
 * Aurora Real-World Engine v4.0 — Luminous Corona, Nebula & Particle Sprite Kit
 * Promoted & hardened from AI Studio Cosmology Lab textureUtils.ts (Zero-Build, Zero-Alloc).
 * Provides:
 *  - Deterministic mulberry32 PRNG
 *  - Cached radial star sprite, soft bulge/corona glow, and dust-lane textures
 *  - Multi-layer HDR Corona Billboards (Light-Mode safe NormalBlending vs Dark AdditiveBlending)
 *  - Subtle directional thruster plume mesh for spacecraft Δv burns
 */

const spriteCache = new Map();

/** Deterministic pseudo-random generator for reproducible scientific scenes */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Soft radial glowing star sprite for particle galaxies, clusters & pinpoints */
export function createStarSpriteTexture(THREE, { innerColor = '#ffffff', size = 128 } = {}) {
  if (!THREE || typeof document === 'undefined') return null;
  const key = `star:${size}:${innerColor}`;
  if (spriteCache.has(key)) return spriteCache.get(key);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const half = size * 0.5;
  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0.0, innerColor);
  grad.addColorStop(0.18, 'rgba(255,255,255,0.92)');
  grad.addColorStop(0.42, 'rgba(210,232,255,0.38)');
  grad.addColorStop(0.75, 'rgba(130,175,255,0.08)');
  grad.addColorStop(1.0, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  spriteCache.set(key, tex);
  return tex;
}

/** Smooth soft radial glow disc for galactic bulges, bars & solar coronas */
export function createSoftGlowTexture(THREE, { size = 256, warm = true } = {}) {
  if (!THREE || typeof document === 'undefined') return null;
  const key = `glow:${size}:${warm ? 'w' : 'c'}`;
  if (spriteCache.has(key)) return spriteCache.get(key);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const half = size * 0.5;
  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  if (warm) {
    grad.addColorStop(0.0, 'rgba(255, 246, 220, 1.0)');
    grad.addColorStop(0.22, 'rgba(255, 215, 145, 0.72)');
    grad.addColorStop(0.50, 'rgba(224, 165, 92, 0.24)');
    grad.addColorStop(0.80, 'rgba(110, 95, 120, 0.04)');
    grad.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
  } else {
    grad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
    grad.addColorStop(0.22, 'rgba(186, 230, 253, 0.70)');
    grad.addColorStop(0.50, 'rgba(56, 189, 248, 0.22)');
    grad.addColorStop(0.82, 'rgba(30, 64, 175, 0.04)');
    grad.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  spriteCache.set(key, tex);
  return tex;
}

/** Soft translucent dark dust-lane puff texture for spiral arms & galactic bars */
export function createDustTexture(THREE, { size = 128 } = {}) {
  if (!THREE || typeof document === 'undefined') return null;
  const key = `dust:${size}`;
  if (spriteCache.has(key)) return spriteCache.get(key);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const half = size * 0.5;
  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0.0, 'rgba(20, 12, 8, 0.78)');
  grad.addColorStop(0.5, 'rgba(32, 18, 12, 0.35)');
  grad.addColorStop(1.0, 'rgba(20, 12, 8, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  spriteCache.set(key, tex);
  return tex;
}

/**
 * Multi-layer HDR Corona Billboard Group for stars, supernovae, and black-hole cores.
 * Safe in Light Mode via updateCoronaTheme().
 */
export function createCoronaBillboard(THREE, {
  color = 0xfef08a,
  outerColor = 0xf97316,
  scale = 1.8,
  opacity = 0.85,
  warm = true
} = {}) {
  const tex = createSoftGlowTexture(THREE, { size: 256, warm });
  const grp = new THREE.Group();

  const innerMat = new THREE.SpriteMaterial({
    map: tex,
    color,
    transparent: true,
    opacity,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  const outerMat = new THREE.SpriteMaterial({
    map: tex,
    color: outerColor,
    transparent: true,
    opacity: opacity * 0.52,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });

  const inner = new THREE.Sprite(innerMat);
  inner.scale.setScalar(scale * 0.85);
  inner.renderOrder = 3;

  const outer = new THREE.Sprite(outerMat);
  outer.scale.setScalar(scale * 1.48);
  outer.renderOrder = 2;

  grp.add(outer, inner);
  grp.userData = { inner, outer, innerMat, outerMat, baseScale: scale, baseOpacity: opacity, isDark: true };
  return grp;
}

/** Updates corona billboard blending/color safely when switching Dark <-> Light modes */
export function updateCoronaTheme(group, { isDark = true, scale = null, opacity = null, color = null, outerColor = null } = {}) {
  if (!group?.userData?.innerMat) return;
  const ud = group.userData;
  const targetBlend = isDark ? (ud.innerMat.blending === 2 ? 2 : ud.innerMat.blending) : ud.innerMat.blending;
  // THREE.AdditiveBlending === 2, THREE.NormalBlending === 1
  const nextBlend = isDark ? 2 : 1;
  if (ud.innerMat.blending !== nextBlend) {
    ud.innerMat.blending = nextBlend;
    ud.outerMat.blending = nextBlend;
    ud.innerMat.needsUpdate = true;
    ud.outerMat.needsUpdate = true;
  }
  const s = scale ?? ud.baseScale;
  const op = opacity ?? ud.baseOpacity;
  ud.inner.scale.setScalar(s * 0.85);
  ud.outer.scale.setScalar(s * 1.48);
  ud.innerMat.opacity = isDark ? op : op * 0.62;
  ud.outerMat.opacity = isDark ? op * 0.52 : op * 0.34;
  if (color !== null) ud.innerMat.color.setHex(color);
  if (outerColor !== null) ud.outerMat.color.setHex(outerColor);
  ud.isDark = isDark;
  void targetBlend;
}

/** Subtle tapered thruster plasma plume mesh for spacecraft Δv burns */
export function createThrusterPlumeMesh(THREE, { color = 0x38bdf8, coreColor = 0xfef08a } = {}) {
  const grp = new THREE.Group();
  const outerGeo = new THREE.ConeGeometry(0.055, 0.28, 12, 1, true);
  outerGeo.translate(0, -0.14, 0);
  outerGeo.rotateZ(-Math.PI * 0.5);
  const outerMat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: 0.62,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide
  });
  const innerGeo = new THREE.ConeGeometry(0.028, 0.16, 10);
  innerGeo.translate(0, -0.08, 0);
  innerGeo.rotateZ(-Math.PI * 0.5);
  const innerMat = new THREE.MeshBasicMaterial({
    color: coreColor,
    transparent: true,
    opacity: 0.88,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  grp.add(new THREE.Mesh(outerGeo, outerMat), new THREE.Mesh(innerGeo, innerMat));
  grp.visible = false;
  return grp;
}

export function disposeLuminousCoronaKit() {
  for (const t of spriteCache.values()) {
    try { t?.dispose?.(); } catch { /* ignore */ }
  }
  spriteCache.clear();
}
