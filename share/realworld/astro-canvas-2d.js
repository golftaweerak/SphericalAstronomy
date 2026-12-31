/**
 * Aurora Real-World Engine v4.0 — Pure 2D Astronomy Canvas Kit (0 WebGL contexts)
 * Provides:
 *  - Deep-Space Observatory Backdrop in BOTH Dark & Light UI modes (white only on printWhite: true)
 *  - Textured & Terminator-Shaded 2D Planet/Moon Discs using real NASA/USGS WebP maps
 *  - Multi-layer limb-darkened 2D Sun marker with soft solar corona
 */

import {
  PLANET_ATLAS_MANIFEST,
  getPlanetImage,
  getPlanetNightImage
} from './solar-system-atlas.js';

/**
 * Crisp Deep-Space Observatory backdrop with radial vignette, subtle nebula wisps & pinpoint stars.
 * Renders pure white (#ffffff) ONLY when printWhite === true (Diagram PNG export).
 */
export function drawDeepSpaceBackdrop2D(ctx, w, h, {
  printWhite = false,
  starCount = 95,
  nebula = true
} = {}) {
  if (printWhite) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    return;
  }

  const g = ctx.createRadialGradient(
    w * 0.46, h * 0.48, Math.min(w, h) * 0.05,
    w * 0.5, h * 0.5, Math.hypot(w, h) * 0.68
  );
  g.addColorStop(0, '#0d1b36');
  g.addColorStop(0.52, '#070f22');
  g.addColorStop(1, '#030711');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  ctx.save();
  if (nebula) {
    const neb1 = ctx.createRadialGradient(w * 0.20, h * 0.24, 8, w * 0.20, h * 0.24, Math.max(w, h) * 0.36);
    neb1.addColorStop(0, 'rgba(56,189,248,0.085)');
    neb1.addColorStop(0.55, 'rgba(99,102,241,0.035)');
    neb1.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = neb1;
    ctx.fillRect(0, 0, w, h);

    const neb2 = ctx.createRadialGradient(w * 0.80, h * 0.72, 8, w * 0.80, h * 0.72, Math.max(w, h) * 0.34);
    neb2.addColorStop(0, 'rgba(139,92,246,0.075)');
    neb2.addColorStop(0.55, 'rgba(14,165,233,0.03)');
    neb2.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = neb2;
    ctx.fillRect(0, 0, w, h);
  }

  for (let i = 0; i < starCount; i += 1) {
    const sx = (((i * 211.7 + 31) % 997) / 997) * w;
    const sy = (((i * 337.3 + 17) % 991) / 991) * h;
    const sr = i % 13 === 0 ? 1.15 : (i % 4 === 0 ? 0.85 : 0.52);
    const alpha = (0.16 + (i % 6) * 0.065).toFixed(2);
    ctx.fillStyle = i % 17 === 0 ? `rgba(186,230,253,${alpha})` : `rgba(226,232,240,${alpha})`;
    ctx.beginPath();
    ctx.arc(sx, sy, sr, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/**
 * Multi-layer limb-darkened 2D Sun disc with soft radial corona.
 */
export function drawSun2D(ctx, x, y, r, { printWhite = false } = {}) {
  if (!(r > 0)) return;
  ctx.save();
  const glowR = r * 2.9;
  const glow = ctx.createRadialGradient(x, y, r * 0.25, x, y, glowR);
  if (printWhite) {
    glow.addColorStop(0, 'rgba(245, 158, 11, 0.55)');
    glow.addColorStop(0.45, 'rgba(251, 191, 36, 0.18)');
    glow.addColorStop(1, 'rgba(251, 191, 36, 0)');
  } else {
    glow.addColorStop(0, 'rgba(254, 240, 138, 0.92)');
    glow.addColorStop(0.32, 'rgba(251, 191, 36, 0.42)');
    glow.addColorStop(0.66, 'rgba(234, 88, 12, 0.14)');
    glow.addColorStop(1, 'rgba(234, 88, 12, 0)');
  }
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(x, y, glowR, 0, Math.PI * 2);
  ctx.fill();

  const disc = ctx.createRadialGradient(x - r * 0.22, y - r * 0.22, r * 0.08, x, y, r);
  disc.addColorStop(0, '#fffbeb');
  disc.addColorStop(0.55, '#fde047');
  disc.addColorStop(1, '#ea580c');
  ctx.fillStyle = disc;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawSaturnRingHalf2D(ctx, r, isBack, sunAngleRad = Math.PI) {
  ctx.save();
  const start = isBack ? Math.PI : 0;
  const end = isBack ? Math.PI * 2 : Math.PI;
  // Translucent multi-band Saturn rings (kept strictly inside 2.0 R so Roche arcs stay clear!)
  ctx.beginPath();
  ctx.ellipse(0, 0, r * 1.88, r * 0.50, 0, start, end);
  ctx.strokeStyle = isBack ? 'rgba(202, 184, 146, 0.28)' : 'rgba(218, 198, 158, 0.48)';
  ctx.lineWidth = Math.max(1.8, r * 0.20);
  ctx.stroke();

  ctx.beginPath();
  ctx.ellipse(0, 0, r * 1.48, r * 0.39, 0, start, end);
  ctx.strokeStyle = isBack ? 'rgba(226, 208, 170, 0.40)' : 'rgba(244, 228, 190, 0.62)';
  ctx.lineWidth = Math.max(1.6, r * 0.22);
  ctx.stroke();

  // Subtle Cassini division gap
  ctx.beginPath();
  ctx.ellipse(0, 0, r * 1.69, r * 0.45, 0, start, end);
  ctx.strokeStyle = 'rgba(4, 9, 24, 0.45)';
  ctx.lineWidth = Math.max(0.8, r * 0.04);
  ctx.stroke();

  // Planet-on-ring shadow cast across the night-side sector of the rear ring
  if (isBack) {
    const shStart = Math.cos(sunAngleRad) >= 0 ? Math.PI * 1.52 : Math.PI * 1.05;
    const shEnd = Math.cos(sunAngleRad) >= 0 ? Math.PI * 1.95 : Math.PI * 1.48;
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 1.66, r * 0.44, 0, shStart, shEnd);
    ctx.strokeStyle = 'rgba(2, 6, 18, 0.62)';
    ctx.lineWidth = Math.max(3.5, r * 0.42);
    ctx.stroke();
  }
  ctx.restore();
}

function drawProceduralDiscFill(ctx, bodyId, r) {
  const spec = PLANET_ATLAS_MANIFEST[bodyId] || PLANET_ATLAS_MANIFEST.earth;
  const g = ctx.createLinearGradient(0, -r, 0, r);
  if (bodyId === 'jupiter') {
    g.addColorStop(0.0, '#7c6552'); g.addColorStop(0.28, '#c8a986'); g.addColorStop(0.48, '#e8d7be');
    g.addColorStop(0.66, '#b56e45'); g.addColorStop(1.0, '#6a584a');
  } else if (bodyId === 'saturn') {
    g.addColorStop(0.0, '#8f7d5d'); g.addColorStop(0.32, '#e4cf9c'); g.addColorStop(0.60, '#cbb079');
    g.addColorStop(1.0, '#7d6d52');
  } else if (bodyId === 'mars') {
    g.addColorStop(0.0, '#e2e8f0'); g.addColorStop(0.12, '#c2593a'); g.addColorStop(0.88, '#8b3a28');
    g.addColorStop(1.0, '#e2e8f0');
  } else if (bodyId === 'earth') {
    g.addColorStop(0.0, '#bfdbfe'); g.addColorStop(0.18, '#2563eb'); g.addColorStop(0.55, '#0f5298');
    g.addColorStop(0.84, '#1e40af'); g.addColorStop(1.0, '#e2e8f0');
  } else {
    g.addColorStop(0.0, spec.fallback);
    g.addColorStop(1.0, spec.fallback);
  }
  ctx.fillStyle = g;
  ctx.fillRect(-r, -r, r * 2, r * 2);
}

/**
 * Pure 2D textured & terminator-shaded planet/moon disc (0 WebGL contexts).
 * Uses real NASA/USGS WebP equirectangular maps when loaded, with seamless procedural fallback.
 */
export function drawTexturedPlanet2D(ctx, {
  bodyId = 'earth',
  x = 0,
  y = 0,
  r = 18,
  sunAngleRad = Math.PI,
  axialTiltRad = 0,
  spinRad = 0,
  showRings = false,
  showNightLights = false,
  printWhite = false,
  onReady = null
} = {}) {
  if (!(r > 0)) return;
  const id = String(bodyId || 'earth').toLowerCase();
  const spec = PLANET_ATLAS_MANIFEST[id] || PLANET_ATLAS_MANIFEST.earth;
  const isSaturn = showRings || id === 'saturn';
  const img = getPlanetImage(id, onReady);
  const nightImg = (showNightLights && id === 'earth') ? getPlanetNightImage(onReady) : null;

  ctx.save();
  ctx.translate(x, y);
  if (axialTiltRad) ctx.rotate(axialTiltRad);

  if (isSaturn) drawSaturnRingHalf2D(ctx, r, true, sunAngleRad - axialTiltRad);

  // Subtle atmospheric halo (sunlit side glow)
  if (spec.atmo && !printWhite && r >= 8) {
    const rimG = ctx.createRadialGradient(0, 0, r * 0.85, 0, 0, r * 1.24);
    rimG.addColorStop(0, `${spec.atmo}55`);
    rimG.addColorStop(1, `${spec.atmo}00`);
    ctx.fillStyle = rimG;
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.24, 0, Math.PI * 2);
    ctx.fill();
  }

  // Spherical clip + equirectangular texture sample
  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.clip();

  if (img && img.naturalWidth > 0) {
    const spanW = r * 4.0;
    const normSpin = (((spinRad / (Math.PI * 2)) % 1) + 1) % 1;
    const offsetX = -normSpin * spanW;
    ctx.drawImage(img, offsetX - r, -r, spanW, r * 2);
    ctx.drawImage(img, offsetX - r + spanW, -r, spanW, r * 2);
  } else {
    drawProceduralDiscFill(ctx, id, r);
  }

  // Day/Night terminator directional shading oriented toward sunAngleRad
  const lx = Math.cos(sunAngleRad - axialTiltRad);
  const ly = Math.sin(sunAngleRad - axialTiltRad);
  const termG = ctx.createLinearGradient(lx * r * 1.05, ly * r * 1.05, -lx * r * 1.05, -ly * r * 1.05);
  termG.addColorStop(0.0, 'rgba(255, 248, 224, 0.14)');
  termG.addColorStop(0.42, 'rgba(0, 0, 0, 0.0)');
  termG.addColorStop(0.60, 'rgba(4, 9, 24, 0.58)');
  termG.addColorStop(1.0, 'rgba(2, 6, 18, 0.86)');
  ctx.fillStyle = termG;
  ctx.fillRect(-r, -r, r * 2, r * 2);

  // Earth golden night-side city lights masked strictly to the dark hemisphere
  if (nightImg && nightImg.naturalWidth > 0) {
    ctx.save();
    ctx.beginPath();
    const ang = Math.atan2(-ly, -lx);
    ctx.arc(0, 0, r, ang - Math.PI * 0.48, ang + Math.PI * 0.48);
    ctx.closePath();
    ctx.clip();
    ctx.globalAlpha = 0.72;
    const spanW = r * 4.0;
    const normSpin = (((spinRad / (Math.PI * 2)) % 1) + 1) % 1;
    const offsetX = -normSpin * spanW;
    ctx.drawImage(nightImg, offsetX - r, -r, spanW, r * 2);
    ctx.drawImage(nightImg, offsetX - r + spanW, -r, spanW, r * 2);
    ctx.restore();
  }

  // Subtle spherical limb darkening
  const limbG = ctx.createRadialGradient(0, 0, r * 0.58, 0, 0, r);
  limbG.addColorStop(0, 'rgba(0,0,0,0)');
  limbG.addColorStop(1, 'rgba(2,6,18,0.48)');
  ctx.fillStyle = limbG;
  ctx.fillRect(-r, -r, r * 2, r * 2);
  ctx.restore();

  // Crisp subtle edge stroke for printWhite / small radii
  ctx.strokeStyle = printWhite ? 'rgba(15,23,42,0.38)' : 'rgba(255,255,255,0.16)';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.stroke();

  if (isSaturn) drawSaturnRingHalf2D(ctx, r, false);
  ctx.restore();
}
