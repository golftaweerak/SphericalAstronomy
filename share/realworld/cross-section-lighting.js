/**
 * Aurora Real-World Engine v3 — Volumetric 3D/2.5D Ocean & Atmospheric Cross-Sections
 * Lit multi-lobe Anvil Cumulonimbus, cumulus banks, Peru coastal Ekman upwelling cutaway,
 * and Tropical Pacific ENSO Walker Circulation cutaway block.
 * Zero roundRect, Zero Emoji, Zero per-frame object-pool allocations.
 */

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function lerp(a, b, t) {
  return a + (b - a) * clamp(t, 0, 1);
}

function lerpRgb(c1, c2, t) {
  const k = clamp(t, 0, 1);
  return `rgb(${Math.round(lerp(c1[0], c2[0], k))}, ${Math.round(lerp(c1[1], c2[1], k))}, ${Math.round(lerp(c1[2], c2[2], k))})`;
}

// Pre-allocated Float32Array pools for rain, upwelling plankton & ENSO streamlines
const ENSO_AIR_N = 52;
const ensoAirBuf = new Float32Array(ENSO_AIR_N);
for (let i = 0; i < ENSO_AIR_N; i += 1) ensoAirBuf[i] = (i * 0.6180339887) % 1;

const ENSO_RAIN_N = 64;
const ensoRainBuf = new Float32Array(ENSO_RAIN_N * 2);
for (let i = 0; i < ENSO_RAIN_N; i += 1) {
  ensoRainBuf[i * 2] = (i * 0.6180339887) % 1;
  ensoRainBuf[i * 2 + 1] = (i * 0.7548776662) % 1;
}

const EKMAN_PLUME_N = 36;
const ekmanPlumeBuf = new Float32Array(EKMAN_PLUME_N * 2);
for (let i = 0; i < EKMAN_PLUME_N; i += 1) {
  ekmanPlumeBuf[i * 2] = (i * 0.6180339887) % 1;
  ekmanPlumeBuf[i * 2 + 1] = (i * 0.7548776662) % 1;
}

function drawVecArrow(ctx, x1, y1, x2, y2, color, width = 2.2, dash = null, headLen = 8) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len < 4) return;
  const ux = dx / len;
  const uy = dy / len;
  const h = Math.min(headLen, Math.max(5.5, len * 0.34));
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  if (Array.isArray(dash) && dash.length > 0) ctx.setLineDash(dash);
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.moveTo(x2, y2);
  ctx.lineTo(x2 - ux * h - uy * h * 0.48, y2 - uy * h + ux * h * 0.48);
  ctx.lineTo(x2 - ux * h + uy * h * 0.48, y2 - uy * h - ux * h * 0.48);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawWaveSurface(ctx, xL, yTL, xR, yTR, yBot, { amp = 2.2, freq = 0.048, phase = 0, fillStyle = '#0284c7', crestColor = null } = {}) {
  const span = Math.max(8, xR - xL);
  const steps = Math.max(18, Math.min(76, Math.round(span / 8)));
  ctx.save();
  ctx.beginPath();
  for (let i = 0; i <= steps; i += 1) {
    const f = i / steps;
    const x = xL + f * span;
    const y = yTL + (yTR - yTL) * f + Math.sin(x * freq + phase) * amp;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.lineTo(xR, yBot);
  ctx.lineTo(xL, yBot);
  ctx.closePath();
  ctx.fillStyle = fillStyle;
  ctx.fill();
  if (crestColor) {
    ctx.beginPath();
    for (let i = 0; i <= steps; i += 1) {
      const f = i / steps;
      const x = xL + f * span;
      const y = yTL + (yTR - yTL) * f + Math.sin(x * freq + phase) * amp;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = crestColor;
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }
  ctx.restore();
}

function drawDetailedTree(ctx, x, y, scale, foliageColor, shadowColor, trunkColor) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.fillStyle = trunkColor;
  ctx.beginPath();
  ctx.moveTo(-2.1, 0); ctx.lineTo(-1.0, -10.5); ctx.lineTo(1.0, -10.5); ctx.lineTo(2.1, 0);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = shadowColor;
  ctx.beginPath();
  ctx.arc(-4.0, -11.2, 4.4, 0, Math.PI * 2);
  ctx.arc(4.0, -11.2, 4.4, 0, Math.PI * 2);
  ctx.arc(0, -10.8, 5.0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = foliageColor;
  ctx.beginPath();
  ctx.arc(-2.5, -14.5, 4.2, 0, Math.PI * 2);
  ctx.arc(2.5, -14.0, 4.0, 0, Math.PI * 2);
  ctx.arc(0, -17.1, 4.8, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawFishGlyph(ctx, x, y, size, dir, color) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(dir, 1);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(0, 0, size, size * 0.44, 0, 0, Math.PI * 2);
  ctx.moveTo(-size * 0.85, 0);
  ctx.lineTo(-size * 1.48, -size * 0.45);
  ctx.lineTo(-size * 1.48, size * 0.45);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/**
 * Multi-lobe Volumetric Anvil Cumulonimbus (Cb) with sunlit crown & rain-dark flat base.
 */
export function drawVolumetricAnvilCb(ctx, cx, baseY, w, h, opts = {}) {
  const isDark = opts.isDark !== false;
  const topY = baseY - h;
  const anvilHalf = Math.max(w * 0.56, Math.min(w * 0.88, h * 0.72));
  const trunkHalf = Math.max(w * 0.28, anvilHalf * 0.54);

  ctx.save();
  // Soft ambient dark under-glow beneath rain-charged cloud base
  const under = ctx.createRadialGradient(cx, baseY + 3, 2, cx, baseY + 4, trunkHalf * 1.25);
  under.addColorStop(0, isDark ? 'rgba(15, 23, 42, 0.55)' : 'rgba(51, 65, 85, 0.24)');
  under.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = under;
  ctx.beginPath();
  ctx.ellipse(cx, baseY + 3, trunkHalf * 1.25, 8, 0, 0, Math.PI * 2);
  ctx.fill();

  // Main anvil Cb silhouette
  const g = ctx.createLinearGradient(cx - trunkHalf * 0.4, topY, cx + trunkHalf * 0.4, baseY);
  if (isDark) {
    g.addColorStop(0.0, '#f8fafc');
    g.addColorStop(0.24, '#cbd5e1');
    g.addColorStop(0.62, '#64748b');
    g.addColorStop(1.0, '#334155');
  } else {
    g.addColorStop(0.0, '#ffffff');
    g.addColorStop(0.28, '#e2e8f0');
    g.addColorStop(0.64, '#94a3b8');
    g.addColorStop(1.0, '#475569');
  }

  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(cx - trunkHalf * 0.96, baseY);
  ctx.bezierCurveTo(cx - trunkHalf * 1.15, baseY - h * 0.34, cx - trunkHalf * 0.98, topY + h * 0.34, cx - anvilHalf * 0.94, topY + h * 0.22);
  ctx.bezierCurveTo(cx - anvilHalf * 1.08, topY + h * 0.04, cx - anvilHalf * 0.46, topY - h * 0.02, cx + anvilHalf * 0.12, topY);
  ctx.bezierCurveTo(cx + anvilHalf * 0.72, topY - h * 0.01, cx + anvilHalf * 1.16, topY + h * 0.05, cx + anvilHalf * 1.02, topY + h * 0.23);
  ctx.bezierCurveTo(cx + trunkHalf * 1.12, topY + h * 0.30, cx + trunkHalf * 1.08, baseY - h * 0.38, cx + trunkHalf * 0.96, baseY);
  ctx.closePath();
  ctx.fill();

  // Sunlit internal crown highlight
  const crown = ctx.createRadialGradient(cx - anvilHalf * 0.12, topY + h * 0.10, 2, cx, topY + h * 0.18, anvilHalf * 0.95);
  crown.addColorStop(0, isDark ? 'rgba(255,255,255,0.45)' : 'rgba(255,255,255,0.72)');
  crown.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = crown;
  ctx.fill();

  // Crisp flat base shadow strip
  ctx.strokeStyle = isDark ? 'rgba(255, 255, 255, 0.30)' : 'rgba(255, 255, 255, 0.78)';
  ctx.lineWidth = 1.0;
  ctx.stroke();
  ctx.restore();
}

/**
 * Flat-bottomed sunlit cumulus bank with directional lighting.
 */
export function drawLitCumulusBank(ctx, cx, baseY, w, h, opts = {}) {
  const isDark = opts.isDark !== false;
  const topY = baseY - h;
  ctx.save();
  const g = ctx.createLinearGradient(0, topY, 0, baseY);
  if (opts.storm) {
    g.addColorStop(0, isDark ? '#cbd5e1' : '#f1f5f9');
    g.addColorStop(0.55, isDark ? '#64748b' : '#94a3b8');
    g.addColorStop(1, isDark ? '#334155' : '#475569');
  } else {
    g.addColorStop(0, isDark ? '#f8fafc' : '#ffffff');
    g.addColorStop(0.62, isDark ? '#cbd5e1' : '#e2e8f0');
    g.addColorStop(1, isDark ? '#64748b' : '#94a3b8');
  }
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(cx - w * 0.46, baseY);
  ctx.bezierCurveTo(cx - w * 0.56, baseY - h * 0.14, cx - w * 0.50, topY + h * 0.30, cx - w * 0.28, topY + h * 0.28);
  ctx.bezierCurveTo(cx - w * 0.22, topY - h * 0.06, cx + w * 0.06, topY - h * 0.08, cx + w * 0.16, topY + h * 0.16);
  ctx.bezierCurveTo(cx + w * 0.34, topY + h * 0.04, cx + w * 0.56, topY + h * 0.26, cx + w * 0.48, baseY);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.34)' : 'rgba(255,255,255,0.82)';
  ctx.lineWidth = 0.9;
  ctx.stroke();
  ctx.restore();
}

/**
 * 3D Isometric Coastal Ekman Spiral & Peru Upwelling/Downwelling Block (Mode 4A-ekman).
 */
export function drawCoastalUpwellingBlock3D(ctx, rect, ekman, timeSec, opts = {}) {
  const isDark = opts.isDark !== false;
  const pal = opts.palette || { highH: '#60a5fa', lowL: '#f87171', accent: '#34d399', itcz: '#fbbf24' };
  const isUp = ekman.regime === 'upwelling';
  const isNeutral = ekman.regime === 'neutral';
  const windSpd = clamp(ekman.windSpeedMs ?? 10, 2, 20);
  const flowPhase = (timeSec * 0.34 * (windSpd / 10)) % 1;

  const isCompact = rect.h < 300;
  const frontW = clamp(rect.w - (isCompact ? 110 : 120), 220, 620);
  const depthX = clamp(frontW * 0.18, 42, 108);
  const depthY = clamp(depthX * 0.48, 22, 52);
  const totalW = frontW + depthX;
  const ox = rect.x + (rect.w - totalW) * 0.5;
  const seaTop = rect.y + Math.max(isCompact ? 54 : 84, rect.h * 0.34);
  const seaBot = Math.min(rect.y + rect.h - 24, seaTop + clamp(rect.h * 0.50, 96, 210));
  const seaH = Math.max(76, seaBot - seaTop);
  const waterW = frontW * 0.72;
  const waterRight = ox + waterW;

  const iso = (u, v, w) => ({
    x: ox + u * frontW + v * depthX,
    y: seaTop + (1 - w) * seaH - v * depthY
  });

  ctx.save();
  // 1) 3D top ocean surface with subtle sun caustics & Ekman drift
  const oFL = iso(0, 0, 1);
  const oFR = iso(0.72, 0, 1);
  const oBR = iso(0.72, 1, 1);
  const oBL = iso(0, 1, 1);
  const topG = ctx.createLinearGradient(oFL.x, oFL.y, oFR.x, oFR.y);
  if (isUp) {
    topG.addColorStop(0, '#0284c7');
    topG.addColorStop(0.65, '#0369a1');
    topG.addColorStop(1, '#0d9488'); // cool nutrient-rich teal near shore
  } else {
    topG.addColorStop(0, '#0284c7');
    topG.addColorStop(0.65, '#ea580c');
    topG.addColorStop(1, '#f97316'); // piled warm surface water
  }
  ctx.fillStyle = topG;
  ctx.beginPath();
  ctx.moveTo(oFL.x, oFL.y); ctx.lineTo(oFR.x, oFR.y); ctx.lineTo(oBR.x, oBR.y); ctx.lineTo(oBL.x, oBL.y);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(224, 242, 254, 0.45)';
  ctx.lineWidth = 1.0;
  ctx.stroke();

  // Translucent front cutaway ocean face (cold abyss -> sunlit surface)
  const frontG = ctx.createLinearGradient(0, seaTop, 0, seaBot);
  frontG.addColorStop(0, 'rgba(2, 132, 199, 0.88)');
  frontG.addColorStop(0.45, 'rgba(3, 105, 161, 0.92)');
  frontG.addColorStop(1, 'rgba(8, 47, 73, 0.96)');
  drawWaveSurface(ctx, ox, seaTop, waterRight + 10, seaTop, seaBot, {
    amp: 2.0, freq: 0.055, phase: timeSec * 1.4, fillStyle: frontG, crestColor: 'rgba(224, 242, 254, 0.72)'
  });

  // Glowing slanted thermocline separating warm surface water from deep cold water
  const thermoL = seaTop + seaH * (isNeutral ? 0.42 : (isUp ? 0.56 : 0.30));
  const thermoR = seaTop + seaH * (isNeutral ? 0.42 : (isUp ? 0.14 : 0.76));
  const wPool = ctx.createLinearGradient(ox, seaTop, ox, seaBot);
  wPool.addColorStop(0, isUp ? 'rgba(251, 146, 60, 0.62)' : 'rgba(249, 115, 22, 0.78)');
  wPool.addColorStop(1, 'rgba(234, 88, 12, 0.18)');
  ctx.fillStyle = wPool;
  ctx.beginPath();
  ctx.moveTo(ox, seaTop + 1);
  ctx.lineTo(waterRight, seaTop + 1);
  ctx.lineTo(waterRight, thermoR);
  ctx.quadraticCurveTo(ox + waterW * 0.5, (thermoL + thermoR) * 0.5, ox, thermoL);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = '#fde047';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(ox, thermoL);
  ctx.quadraticCurveTo(ox + waterW * 0.5, (thermoL + thermoR) * 0.5, waterRight, thermoR);
  ctx.stroke();

  // Rising cold nutrient plume (upwelling) with animated particles
  if (isUp) {
    const plumeG = ctx.createLinearGradient(waterRight - 28, seaBot, waterRight - 10, seaTop);
    plumeG.addColorStop(0, 'rgba(56, 189, 248, 0.0)');
    plumeG.addColorStop(0.5, 'rgba(56, 189, 248, 0.28)');
    plumeG.addColorStop(1, 'rgba(52, 211, 153, 0.36)');
    ctx.fillStyle = plumeG;
    ctx.beginPath();
    ctx.moveTo(waterRight - 46, seaBot);
    ctx.lineTo(waterRight - 4, seaBot);
    ctx.lineTo(waterRight - 4, seaTop + 2);
    ctx.lineTo(waterRight - 72, seaTop + 2);
    ctx.closePath();
    ctx.fill();

    for (let i = 0; i < EKMAN_PLUME_N; i += 1) {
      const f = (ekmanPlumeBuf[i * 2 + 1] + flowPhase) % 1;
      const px = waterRight - 10 - ekmanPlumeBuf[i * 2] * (26 + f * 48);
      const py = seaBot - 8 - f * (seaH - 18);
      ctx.fillStyle = `rgba(110, 231, 183, ${(0.28 + 0.58 * Math.sin(f * Math.PI)).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(px, py, 2.0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Right 3D Coastal Plateau & Andes Foothills
  const lTFL = iso(0.72, 0, 1.06);
  const lTFR = iso(1.0, 0, 1.18);
  const lTBR = iso(1.0, 1, 1.18);
  const lTBL = iso(0.72, 1, 1.06);
  ctx.fillStyle = isDark ? '#334155' : '#65a30d';
  ctx.beginPath();
  ctx.moveTo(lTFL.x, lTFL.y); ctx.lineTo(lTFR.x, lTFR.y); ctx.lineTo(lTBR.x, lTBR.y); ctx.lineTo(lTBL.x, lTBL.y);
  ctx.closePath(); ctx.fill();

  const pk = iso(0.88, 0.62, 1.56);
  ctx.fillStyle = isDark ? '#64748b' : '#78716c';
  ctx.beginPath();
  ctx.moveTo(iso(0.76, 0.42, 1.08).x, iso(0.76, 0.42, 1.08).y);
  ctx.lineTo(pk.x, pk.y);
  ctx.lineTo(lTBR.x, lTBR.y);
  ctx.lineTo(lTFR.x, lTFR.y);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = isDark ? 'rgba(226, 232, 240, 0.72)' : 'rgba(248, 250, 252, 0.88)';
  ctx.beginPath();
  ctx.moveTo(pk.x, pk.y); ctx.lineTo(pk.x - 6, pk.y + 10); ctx.lineTo(pk.x + 6, pk.y + 10);
  ctx.closePath(); ctx.fill();

  // Coastal cliff cutaway face
  const cliffG = ctx.createLinearGradient(0, lTFL.y, 0, seaBot);
  cliffG.addColorStop(0, isDark ? '#57534e' : '#a8a29e');
  cliffG.addColorStop(1, isDark ? '#1e293b' : '#475569');
  ctx.fillStyle = cliffG;
  ctx.beginPath();
  ctx.moveTo(waterRight - 14, seaBot);
  ctx.lineTo(lTFL.x, lTFL.y);
  ctx.lineTo(lTFR.x, lTFR.y);
  ctx.lineTo(ox + frontW, seaBot);
  ctx.closePath(); ctx.fill();

  // Right side wall
  ctx.fillStyle = isDark ? '#1e293b' : '#475569';
  ctx.beginPath();
  ctx.moveTo(lTFR.x, lTFR.y); ctx.lineTo(lTBR.x, lTBR.y);
  ctx.lineTo(ox + frontW + depthX, seaBot - depthY); ctx.lineTo(ox + frontW, seaBot);
  ctx.closePath(); ctx.fill();

  // Grounded trees along coastal plain
  const tPos = [iso(0.76, 0.25, 1.07), iso(0.81, 0.44, 1.09)];
  for (const tp of tPos) {
    drawDetailedTree(ctx, tp.x, tp.y, 0.74, isUp ? '#22c55e' : '#eab308', isUp ? '#15803d' : '#a16207', '#78350f');
  }

  // 3D Wind, Surface Current (45°) & Net Ekman Transport (90°) arrows on top surface
  const pMid = iso(0.46, 0.50, 1.01);
  const wRad = ((ekman.windDirDeg - 90) * Math.PI) / 180;
  const scRad = ((ekman.surfaceCurrentDirDeg - 90) * Math.PI) / 180;
  const ekRad = ((ekman.ekmanDirDeg - 90) * Math.PI) / 180;
  const aLen = clamp(24 + windSpd * 1.4, 24, 46);
  drawVecArrow(ctx, pMid.x, pMid.y, pMid.x + Math.cos(wRad) * aLen, pMid.y + Math.sin(wRad) * aLen * 0.62, '#fde047', 2.4, null, 7.5);
  drawVecArrow(ctx, pMid.x, pMid.y, pMid.x + Math.cos(scRad) * (aLen * 0.86), pMid.y + Math.sin(scRad) * (aLen * 0.52), '#38bdf8', 2.0, null, 6.5);
  drawVecArrow(ctx, pMid.x, pMid.y, pMid.x + Math.cos(ekRad) * (aLen * 0.82), pMid.y + Math.sin(ekRad) * (aLen * 0.50), pal.accent, 2.6, null, 8.0);

  // Depth cutaway upwelling / downwelling arrow + nutrient fish school
  if (isUp) {
    drawVecArrow(ctx, waterRight - 22, seaBot - 14, waterRight - 22, seaTop + 14, '#7dd3fc', 2.6, null, 8.5);
    drawVecArrow(ctx, waterRight - 28, seaTop + 14, ox + 28, seaTop + 14, pal.accent, 2.2, null, 7.5);
    for (let f = 0; f < 5; f += 1) {
      drawFishGlyph(ctx, waterRight - 46 - (f % 3) * 20, seaTop + 26 + Math.floor(f / 3) * 14, 5.2, -1, '#e0f2fe');
    }
  } else if (!isNeutral) {
    drawVecArrow(ctx, ox + 26, seaTop + 14, waterRight - 28, seaTop + 14, '#fb923c', 2.2, null, 7.5);
    drawVecArrow(ctx, waterRight - 22, seaTop + 16, waterRight - 22, seaBot - 16, '#fb923c', 2.6, null, 8.5);
    drawFishGlyph(ctx, ox + 52, seaBot - 24, 4.6, 1, 'rgba(224, 242, 254, 0.55)');
  }
  ctx.restore();

  return { ox, seaTop, seaBot, frontW, waterRight, depthX, depthY, pMid, thermoL, thermoR };
}

/**
 * Full 3D Isometric/Perspective Tropical Pacific ENSO Block (Mode 4B):
 * Indonesia/Thailand (West) <-> Peru/Andes (East) with tilted Thermocline, Warm Pool,
 * Volumetric Anvil Cb rainstorm, Walker Circulation streamlines & upwelling/fish response.
 */
export function drawPacificEnsoBlock3D(ctx, rect, enso, walker, timeSec, dtSec, opts = {}) {
  const isDark = opts.isDark !== false;
  const pal = opts.palette || { highH: '#60a5fa', lowL: '#f87171', accent: '#34d399', itcz: '#fbbf24' };
  const isCompact = rect.h < 300;
  const marginX = isCompact ? 14 : 26;
  const depthX = clamp((rect.w - marginX * 2) * 0.11, 24, 82);
  const depthY = clamp(depthX * 0.42, 12, 34);
  const frontW = Math.max(220, rect.w - marginX * 2 - depthX);
  const originX = rect.x + (rect.w - (frontW + depthX)) * 0.5;
  const seaTopBase = rect.y + Math.max(isCompact ? 98 : 148, rect.h * (isCompact ? 0.50 : 0.49));
  const seaBot = Math.min(rect.y + rect.h - 24, seaTopBase + clamp(rect.h * 0.34, 62, 165));
  const effFrontH = Math.max(58, seaBot - seaTopBase);

  const westU = 0.12;
  const eastU = 0.88;
  const oceanLeft = originX + westU * frontW;
  const oceanRight = originX + eastU * frontW;
  const oceanW = Math.max(120, oceanRight - oceanLeft);

  const iso = (u, v, w) => ({
    x: originX + u * frontW + v * depthX,
    y: seaTopBase + (1 - w) * effFrontH - v * depthY
  });

  const eb = walker.elNinoBlend ?? (enso.phase === 'el-nino' ? 1 : 0);
  const westTiltPx = clamp((1 - enso.oniIndex * 0.45) * 8, -3, 12);
  const seaTopW = seaTopBase - westTiltPx;
  const seaTopE = seaTopBase + westTiltPx * 0.4;
  const yOfDepth = (m, topY) => topY + (clamp(m, 0, 250) / 250) * Math.max(40, seaBot - topY);
  const westY = yOfDepth(enso.westThermoclineM, seaTopW);
  const eastY = yOfDepth(enso.eastThermoclineM, seaTopE);

  ctx.save();
  // 1) 3D top Pacific Ocean SST surface
  const oFL = { x: oceanLeft, y: seaTopW };
  const oFR = { x: oceanRight, y: seaTopE };
  const oBR = { x: oceanRight + depthX, y: seaTopE - depthY };
  const oBL = { x: oceanLeft + depthX, y: seaTopW - depthY };
  const sstG = ctx.createLinearGradient(oFL.x, oFL.y, oFR.x, oFR.y);
  sstG.addColorStop(0, lerpRgb([249, 115, 22], [14, 165, 233], eb));
  sstG.addColorStop(0.35, lerpRgb([251, 146, 60], [234, 179, 8], eb));
  sstG.addColorStop(0.65, lerpRgb([14, 165, 233], [249, 115, 22], eb));
  sstG.addColorStop(1, lerpRgb([3, 105, 161], [239, 68, 68], eb));
  ctx.fillStyle = sstG;
  ctx.beginPath();
  ctx.moveTo(oFL.x, oFL.y); ctx.lineTo(oFR.x, oFR.y); ctx.lineTo(oBR.x, oBR.y); ctx.lineTo(oBL.x, oBL.y);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(224, 242, 254, 0.42)';
  ctx.lineWidth = 0.9;
  ctx.stroke();

  // Equator & Date Line 180°
  const seaTopAtU = (u) => seaTopW + ((u - westU) / Math.max(0.01, eastU - westU)) * (seaTopE - seaTopW);
  ctx.save();
  ctx.setLineDash([4, 4]);
  ctx.strokeStyle = 'rgba(248, 250, 252, 0.50)';
  ctx.lineWidth = 0.95;
  ctx.beginPath();
  ctx.moveTo(oceanLeft + 0.5 * depthX, seaTopW - 0.5 * depthY);
  ctx.lineTo(oceanRight + 0.5 * depthX, seaTopE - 0.5 * depthY);
  ctx.moveTo(originX + 0.5 * frontW, seaTopAtU(0.5));
  ctx.lineTo(originX + 0.5 * frontW + depthX, seaTopAtU(0.5) - depthY);
  ctx.stroke();
  ctx.restore();

  // West landmass: Thailand / Indonesia (vegetation lush in La Niña -> dry amber in El Niño)
  const capColor = lerpRgb([22, 163, 74], [161, 98, 7], eb);
  const lTFL = iso(0, 0, 1.18);
  const lTFR = iso(westU, 0, 1.10);
  const lTBR = iso(westU, 1, 1.10);
  const lTBL = iso(0, 1, 1.18);
  ctx.fillStyle = capColor;
  ctx.beginPath();
  ctx.moveTo(lTFL.x, lTFL.y); ctx.lineTo(lTFR.x, lTFR.y); ctx.lineTo(lTBR.x, lTBR.y); ctx.lineTo(lTBL.x, lTBL.y);
  ctx.closePath(); ctx.fill();

  const laNinaBlend = clamp((-enso.oniIndex - 0.10) / 0.80, 0, 1);
  const foliageColor = eb > 0 ? lerpRgb([34, 197, 94], [234, 179, 8], eb) : lerpRgb([34, 197, 94], [52, 211, 153], laNinaBlend);
  const shadowColor = eb > 0 ? lerpRgb([21, 128, 61], [161, 98, 7], eb) : '#15803d';
  for (const [tu, tv, ts] of [[0.04, 0.30, 0.68], [0.08, 0.62, 0.80], [0.05, 0.85, 0.60]]) {
    const pt = iso(tu, tv, 1.14);
    drawDetailedTree(ctx, pt.x, pt.y, ts, foliageColor, shadowColor, '#78350f');
  }

  // East landmass: Peru & Snow-capped Andes
  const rTFL = iso(eastU, 0, 1.12);
  const rTFR = iso(1, 0, 1.24);
  const rTBR = iso(1, 1, 1.24);
  const rTBL = iso(eastU, 1, 1.12);
  ctx.fillStyle = isDark ? '#475569' : '#78716c';
  ctx.beginPath();
  ctx.moveTo(rTFL.x, rTFL.y); ctx.lineTo(rTFR.x, rTFR.y); ctx.lineTo(rTBR.x, rTBR.y); ctx.lineTo(rTBL.x, rTBL.y);
  ctx.closePath(); ctx.fill();

  const pk1 = iso(eastU + 0.05, 0.45, 1.56);
  const pk2 = iso(eastU + 0.09, 0.72, 1.72);
  ctx.fillStyle = isDark ? '#64748b' : '#94a3b8';
  ctx.beginPath();
  ctx.moveTo(iso(eastU + 0.01, 0.30, 1.14).x, iso(eastU + 0.01, 0.30, 1.14).y);
  ctx.lineTo(pk1.x, pk1.y);
  ctx.lineTo(iso(eastU + 0.07, 0.56, 1.28).x, iso(eastU + 0.07, 0.56, 1.28).y);
  ctx.lineTo(pk2.x, pk2.y);
  ctx.lineTo(iso(1, 0.85, 1.24).x, iso(1, 0.85, 1.24).y);
  ctx.lineTo(rTFR.x, rTFR.y);
  ctx.lineTo(rTFL.x, rTFL.y);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = isDark ? 'rgba(226, 232, 240, 0.84)' : 'rgba(248, 250, 252, 0.94)';
  ctx.beginPath();
  ctx.moveTo(pk2.x, pk2.y); ctx.lineTo(pk2.x - 7, pk2.y + 11); ctx.lineTo(pk2.x, pk2.y + 8); ctx.lineTo(pk2.x + 7, pk2.y + 11);
  ctx.closePath(); ctx.fill();

  // Front deep ocean cutaway face
  const deepG = ctx.createLinearGradient(0, seaTopBase, 0, seaBot);
  deepG.addColorStop(0, '#0284c7');
  deepG.addColorStop(0.52, '#0369a1');
  deepG.addColorStop(1, '#082f49');
  drawWaveSurface(ctx, oceanLeft - 4, seaTopW, oceanRight + 4, seaTopE, seaBot, {
    amp: 2.2, freq: 0.048, phase: timeSec * 1.4, fillStyle: deepG, crestColor: 'rgba(224, 242, 254, 0.74)'
  });

  // Glowing translucent Warm Pool above Thermocline
  const warmG = ctx.createLinearGradient(oceanLeft, 0, oceanRight, 0);
  warmG.addColorStop(0, lerpRgb([251, 146, 60], [56, 189, 248], eb));
  warmG.addColorStop(0.55, lerpRgb([234, 88, 12], [251, 146, 60], eb));
  warmG.addColorStop(1, lerpRgb([56, 189, 248], [239, 68, 68], eb));
  ctx.fillStyle = warmG;
  ctx.beginPath();
  ctx.moveTo(oceanLeft, seaTopW + 1);
  ctx.lineTo(oceanRight, seaTopE + 1);
  for (let idx = enso.profile.length - 1; idx >= 0; idx -= 1) {
    const p = enso.profile[idx];
    ctx.lineTo(oceanLeft + p.f * oceanW, yOfDepth(p.depthM, seaTopW + p.f * (seaTopE - seaTopW)));
  }
  ctx.closePath(); ctx.fill();

  // Luminous golden Thermocline surface line
  ctx.strokeStyle = '#fde047';
  ctx.lineWidth = 2.8;
  ctx.beginPath();
  enso.profile.forEach((p, idx) => {
    const px = oceanLeft + p.f * oceanW;
    const py = yOfDepth(p.depthM, seaTopW + p.f * (seaTopE - seaTopW));
    if (idx === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  });
  ctx.stroke();

  // Depth dashed markers (100m, 180m)
  ctx.save();
  ctx.strokeStyle = 'rgba(224, 242, 254, 0.16)';
  ctx.lineWidth = 0.8;
  ctx.setLineDash([4, 6]);
  for (const dm of [100, 180]) {
    ctx.beginPath();
    ctx.moveTo(oceanLeft + 4, yOfDepth(dm, seaTopW));
    ctx.lineTo(oceanRight - 4, yOfDepth(dm, seaTopE));
    ctx.stroke();
  }
  ctx.restore();

  // Land front cutaway walls
  const lSoil = ctx.createLinearGradient(0, lTFL.y, 0, seaBot);
  lSoil.addColorStop(0, isDark ? '#57534e' : '#78716c');
  lSoil.addColorStop(1, isDark ? '#1e293b' : '#475569');
  ctx.fillStyle = lSoil;
  ctx.beginPath();
  ctx.moveTo(originX, seaBot); ctx.lineTo(lTFL.x, lTFL.y); ctx.lineTo(lTFR.x, lTFR.y); ctx.lineTo(oceanLeft + 18, seaBot);
  ctx.closePath(); ctx.fill();

  const rSoil = ctx.createLinearGradient(0, rTFL.y, 0, seaBot);
  rSoil.addColorStop(0, isDark ? '#64748b' : '#94a3b8');
  rSoil.addColorStop(1, isDark ? '#1e293b' : '#475569');
  ctx.fillStyle = rSoil;
  ctx.beginPath();
  ctx.moveTo(oceanRight - 18, seaBot); ctx.lineTo(rTFL.x, rTFL.y); ctx.lineTo(rTFR.x, rTFR.y); ctx.lineTo(originX + frontW, seaBot);
  ctx.closePath(); ctx.fill();

  ctx.fillStyle = isDark ? '#1e293b' : '#475569';
  ctx.beginPath();
  ctx.moveTo(rTFR.x, rTFR.y); ctx.lineTo(rTBR.x, rTBR.y);
  ctx.lineTo(originX + frontW + depthX, seaBot - depthY); ctx.lineTo(originX + frontW, seaBot);
  ctx.closePath(); ctx.fill();

  // Walker Circulation loop + volumetric Anvil Cb storm over L
  const isTwoCell = eb >= 0.5;
  const lowU = westU + (eastU - westU) * walker.lowFrac;
  const highU = isTwoCell ? (westU + (eastU - westU) * 0.17) : (westU + (eastU - westU) * 0.84);
  const lowSurf = iso(lowU, 0.5, 1.04);
  const highSurf = iso(highU, 0.5, 1.04);
  const lowX = lowSurf.x;
  const highX = highSurf.x;
  const tradeY = lowSurf.y - 10;
  const skyTop = rect.y + (isCompact ? 38 : 54);
  const cloudBaseY = Math.max(skyTop + 42, tradeY - 30);
  const upperCol = isDark ? '#fb923c' : '#c2410c';

  let windLabelX = (highX + lowX) * 0.5;
  let windLabelText = `ลมค้า ${Math.round(enso.tradeWindStrength * 100)}%`;

  if (!isTwoCell) {
    const tradeLW = clamp(1.8 + enso.tradeWindStrength * 1.1, 1.8, 3.6);
    if (highX - lowX > 36) drawVecArrow(ctx, highX - 16, tradeY, lowX + 16, tradeY, pal.accent, tradeLW, null, 8.5);
    drawVecArrow(ctx, lowX, skyTop + 4, highX, skyTop + 4, upperCol, 2.1, [5, 4], 7);
  } else {
    if (lowX - highX > 36) {
      drawVecArrow(ctx, highX + 18, tradeY, lowX - 18, tradeY, isDark ? '#f97316' : '#c2410c', 2.4, null, 8.5);
      drawVecArrow(ctx, lowX, skyTop + 4, highX, skyTop + 4, upperCol, 2.1, [5, 4], 7);
    }
    if (oceanRight + depthX * 0.4 - lowX > 52) {
      drawVecArrow(ctx, oceanRight + depthX * 0.4 - 18, tradeY, lowX + 18, tradeY, pal.accent, 2.0, null, 7.5);
      const eastSinkX = oceanRight - 10;
      drawVecArrow(ctx, lowX + 14, skyTop + 4, eastSinkX, skyTop + 4, upperCol, 1.6, [4, 4], 6);
      drawVecArrow(ctx, eastSinkX, skyTop + 14, eastSinkX, tradeY - 4, pal.highH, 1.6, [3, 3], 6);
    }
    windLabelText = enso.oniIndex >= 1.8 ? 'ลมค้าอ่อน/กลับทิศ' : 'ลมตะวันตกผิดปกติ / ลมค้าอ่อน';
  }
  drawVecArrow(ctx, lowX, tradeY - 4, lowX, cloudBaseY - 4, pal.lowL, 2.4, null, 8);
  drawVecArrow(ctx, highX, skyTop + 16, highX, tradeY - 4, pal.highH, 2.4, null, 8);

  // Smooth calm air streaks across top ocean surface
  const windSpd = clamp(0.06 + enso.tradeWindStrength * 0.09, 0.06, 0.24);
  ctx.lineWidth = 1.45;
  ctx.lineCap = 'round';
  for (let i = 0; i < ENSO_AIR_N; i += 1) {
    let f = ensoAirBuf[i];
    let au = westU + f * (eastU - westU);
    let pSign = -1;
    let fadeDist = Math.sin(clamp(f, 0, 1) * Math.PI);
    if (isTwoCell) {
      pSign = au < lowU ? 1 : -1;
      if (dtSec > 0) {
        f += dtSec * windSpd * pSign;
        if (Math.abs(westU + f * (eastU - westU) - lowU) < 0.025 || f < 0 || f > 1) {
          f = i % 3 === 0 ? 0.96 - ((i * 0.371) % 0.14) : 0.04 + ((i * 0.371) % 0.14);
        }
        ensoAirBuf[i] = f;
        au = westU + f * (eastU - westU);
        pSign = au < lowU ? 1 : -1;
      }
      fadeDist = Math.min(Math.sin(clamp(f, 0, 1) * Math.PI), clamp(Math.abs(au - lowU) / 0.10, 0, 1));
    } else if (dtSec > 0) {
      f = (f - dtSec * windSpd + 1) % 1;
      ensoAirBuf[i] = f;
      au = westU + f * (eastU - westU);
    }
    if (fadeDist < 0.10) continue;
    const isWarmBlow = isTwoCell && pSign > 0;
    ctx.strokeStyle = isWarmBlow
      ? (isDark ? `rgba(251, 146, 60, ${(0.22 + 0.65 * fadeDist).toFixed(3)})` : `rgba(194, 65, 12, ${(0.25 + 0.65 * fadeDist).toFixed(3)})`)
      : (isDark ? `rgba(110, 231, 183, ${(0.22 + 0.65 * fadeDist).toFixed(3)})` : `rgba(5, 150, 105, ${(0.22 + 0.62 * fadeDist).toFixed(3)})`);
    const pAir = iso(au, 0.22 + (i % 3) * 0.26, 1.05);
    const tipX = pAir.x + pSign * 14;
    ctx.beginPath();
    ctx.moveTo(pAir.x, pAir.y); ctx.lineTo(tipX, pAir.y);
    if (i % 2 === 0) {
      ctx.moveTo(tipX - pSign * 4.2, pAir.y - 2.8);
      ctx.lineTo(tipX, pAir.y);
      ctx.lineTo(tipX - pSign * 4.2, pAir.y + 2.8);
    }
    ctx.stroke();
  }

  // Volumetric Anvil Cumulonimbus rainstorm + broad scattered rain curtain
  const cbW = clamp(frontW * 0.16, 72, 118);
  const cbH = Math.max(36, Math.min(isCompact ? 48 : 68, cloudBaseY - skyTop - 2));
  drawVolumetricAnvilCb(ctx, lowX, cloudBaseY, cbW, cbH, { isDark });
  const rainCount = Math.min(ENSO_RAIN_N, Math.round(42 * walker.rainIntensity));
  ctx.strokeStyle = isDark ? 'rgba(56, 189, 248, 0.72)' : 'rgba(2, 132, 199, 0.72)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  const rainSlant = -2 + eb * 4.5;
  for (let i = 0; i < rainCount; i += 1) {
    const rx = lowX - cbW * 0.34 + ensoRainBuf[i * 2] * (cbW * 0.68);
    const rySpan = Math.max(10, tradeY - cloudBaseY - 2);
    const ry = cloudBaseY + ((ensoRainBuf[i * 2 + 1] + timeSec * 0.55) % 1) * rySpan;
    ctx.moveTo(rx, ry);
    ctx.lineTo(rx + rainSlant, ry + 7);
  }
  ctx.stroke();

  // Peru coastal upwelling & scaled fish school
  const upStrength = clamp(enso.peruUpwellingIndex, 0.08, 1.8);
  if (upStrength > 0.25) {
    const upTop = seaBot - 14 - Math.min(effFrontH * 0.72, effFrontH * 0.44 * upStrength);
    drawVecArrow(ctx, oceanRight - 22, seaBot - 12, oceanRight - 22, upTop, '#7dd3fc', 1.4 + upStrength * 1.3, null, 7.5);
  }
  const fishCount = upStrength <= 0.25 ? 0 : Math.max(1, Math.round(upStrength * 4.5));
  for (let f = 0; f < fishCount; f += 1) {
    drawFishGlyph(ctx, oceanRight - 42 - (f % 4) * 16, seaTopE + 20 + Math.floor(f / 4) * 13, 5.2, -1, '#e0f2fe');
  }
  ctx.restore();

  return {
    lowX, highX, tradeY, skyTop, windLabelX, windLabelText,
    originX, frontW, oceanLeft, oceanRight, oceanW, seaTopBase, seaBot, effFrontH, westY, eastY
  };
}
