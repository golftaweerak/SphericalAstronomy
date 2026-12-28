/**
 * Shared Procedural TikZ-Style Canvas 2D Engine (v10)
 * Pure Vanilla ES Module — Zero DOM / Three.js dependencies, safe for Node unit tests.
 * Zero roundRect() calls (strict Zero Pill-Badge textbook compliance).
 *
 * Exports:
 *   - getTikzPalette(isDark)
 *   - drawTikzHatchedSurface(ctx, x1, y1, x2, y2, opts)
 *   - drawTikzStealthArrow(ctx, x1, y1, x2, y2, opts)
 *   - drawTikzCoilSpring(ctx, x1, y1, x2, y2, opts)
 *   - drawTikzMassBlock(ctx, cx, cy, w, h, opts)
 *   - drawTikzDimensionLine(ctx, x1, y1, x2, y2, opts)
 *   - drawTikzAngleArc(ctx, cx, cy, r, startRad, endRad, opts)
 *   - drawTikzRightAngle(ctx, vx, vy, u1x, u1y, u2x, u2y, size, opts)
 *   - drawTikzPlaneSymbol(ctx, cx, cy, kind, opts)
 *   - drawTikzFulcrum(ctx, apexX, apexY, opts)
 *   - drawTikzPulley(ctx, cx, cy, r, opts)
 *   - drawTikzTorqueArc(ctx, cx, cy, r, opts)
 *   - drawProjectedVectorSet(ctx, vectors, palette)
 *   - computeExternalTangent2D(c1, c2, side)
 */

import { computeExternalTangent2D } from './physics-solvers.js?v=10';
export { computeExternalTangent2D };

export function getTikzPalette(isDark = true, { transparentBg = false, printWhite = false } = {}) {
  if (printWhite) {
    return {
      isDark: false,
      isPrint: true,
      printWhite: true,
      bg: '#ffffff',
      ink: '#0f172a',
      muted: '#475569',
      hatch: 'rgba(15, 23, 42, 0.42)',
      blockFill: '#e2e8f0',
      blockAltFill: '#dbeafe',
      woodFill: '#fde68a',
      tableFill: 'rgba(209, 250, 229, 0.45)',
      tableGrid: 'rgba(15, 23, 42, 0.14)',
      v: '#047857',
      p: '#0369a1',
      f: '#c2410c',
      mg: '#b91c1c',
      n: '#6d28d9',
      t: '#6d28d9',
      ek: '#b45309',
      ep: '#047857',
      es: '#0369a1',
      eth: '#c2410c',
      angle: '#92400e',
      accent: '#3730a3',
      halo: null
    };
  }
  if (isDark) {
    return {
      isDark: true,
      isPrint: false,
      printWhite: false,
      bg: '#0a1224',
      ink: '#e2e8f0',
      muted: '#94a3b8',
      hatch: 'rgba(148, 163, 184, 0.44)',
      blockFill: 'rgba(30, 41, 59, 0.88)',
      blockAltFill: 'rgba(30, 58, 138, 0.50)',
      woodFill: 'rgba(180, 83, 9, 0.36)',
      tableFill: 'rgba(14, 44, 40, 0.55)',
      tableGrid: 'rgba(148, 224, 210, 0.14)',
      v: '#34d399',
      p: '#38bdf8',
      f: '#fb923c',
      mg: '#f87171',
      n: '#c084fc',
      t: '#c084fc',
      ek: '#fbbf24',
      ep: '#34d399',
      es: '#38bdf8',
      eth: '#fb923c',
      angle: '#fef08a',
      accent: '#a5b4fc',
      halo: 'rgba(6, 11, 25, 0.88)'
    };
  }
  return {
    isDark: false,
    isPrint: false,
    printWhite: false,
    bg: '#faf8f3',
    ink: '#1e293b',
    muted: '#64748b',
    hatch: 'rgba(30, 41, 59, 0.42)',
    blockFill: '#e2e8f0',
    blockAltFill: '#dbeafe',
    woodFill: '#fde68a',
    tableFill: 'rgba(209, 250, 229, 0.42)',
    tableGrid: 'rgba(15, 23, 42, 0.10)',
    v: '#047857',
    p: '#0369a1',
    f: '#c2410c',
    mg: '#dc2626',
    n: '#7c3aed',
    t: '#7c3aed',
    ek: '#b45309',
    ep: '#047857',
    es: '#0369a1',
    eth: '#c2410c',
    angle: '#a16207',
    accent: '#4f46e5',
    halo: transparentBg ? 'rgba(255, 255, 255, 0.94)' : 'rgba(250, 248, 243, 0.92)'
  };
}

/**
 * Draws a crisp textbook edge with 45° clipped parallel hatching (///////).
 * side: 'below' | 'above' | 'left' | 'right'
 */
export function drawTikzHatchedSurface(ctx, x1, y1, x2, y2, {
  side = 'below',
  depth = 11,
  spacing = 8,
  color = '#94a3b8',
  hatchColor = 'rgba(148, 163, 184, 0.44)',
  lineWidth = 1.6
} = {}) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len < 1) return;

  const tx = dx / len;
  const ty = dy / len;
  // Choose perpendicular normal pointing toward requested side
  let nx = -ty;
  let ny = tx;
  if (side === 'below' && ny < 0) { nx = -nx; ny = -ny; }
  else if (side === 'above' && ny > 0) { nx = -nx; ny = -ny; }
  else if (side === 'right' && nx < 0) { nx = -nx; ny = -ny; }
  else if (side === 'left' && nx > 0) { nx = -nx; ny = -ny; }

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.lineTo(x2 + nx * depth, y2 + ny * depth);
  ctx.lineTo(x1 + nx * depth, y1 + ny * depth);
  ctx.closePath();
  ctx.clip();

  ctx.strokeStyle = hatchColor;
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  const slant = depth;
  for (let s = -depth - spacing; s <= len + depth + spacing; s += spacing) {
    const sx = x1 + tx * s;
    const sy = y1 + ty * s;
    ctx.moveTo(sx, sy);
    ctx.lineTo(sx + nx * depth - tx * slant, sy + ny * depth - ty * slant);
  }
  ctx.stroke();
  ctx.restore();

  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.lineCap = 'square';
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  ctx.restore();
}

/**
 * Draws a true LaTeX TikZ -{Stealth} concave-back arrow.
 * Automatically scales arrowhead when vector is short so it never looks bloated.
 */
export function drawTikzStealthArrow(ctx, x1, y1, x2, y2, {
  color = '#38bdf8',
  lineWidth = 2.0,
  headLen = 11,
  headHalfW = 4.2,
  inset = 2.6,
  dashed = false,
  originDot = false,
  dotRadius = 2.8,
  haloColor = null
} = {}) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (!Number.isFinite(len) || len < 4) return;

  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy;
  const ny = ux;

  const scale = Math.min(1, len / 28);
  const hl = Math.max(5.5, headLen * scale);
  const hw = Math.max(2.3, headHalfW * scale);
  const ins = Math.max(1.2, inset * scale);
  const shaftEndX = x2 - ux * (hl - ins);
  const shaftEndY = y2 - uy * (hl - ins);

  const barbLX = x2 - ux * hl + nx * hw;
  const barbLY = y2 - uy * hl + ny * hw;
  const barbRX = x2 - ux * hl - nx * hw;
  const barbRY = y2 - uy * hl - ny * hw;

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (haloColor) {
    ctx.strokeStyle = haloColor;
    ctx.lineWidth = lineWidth + 2.6;
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(shaftEndX, shaftEndY);
    ctx.stroke();

    ctx.fillStyle = haloColor;
    ctx.strokeStyle = haloColor;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(x2, y2);
    ctx.lineTo(barbLX, barbLY);
    ctx.lineTo(shaftEndX, shaftEndY);
    ctx.lineTo(barbRX, barbRY);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  if (dashed) ctx.setLineDash([5, 4]);
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(shaftEndX, shaftEndY);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x2, y2);
  ctx.lineTo(barbLX, barbLY);
  ctx.lineTo(shaftEndX, shaftEndY);
  ctx.lineTo(barbRX, barbRY);
  ctx.closePath();
  ctx.fill();

  if (originDot) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x1, y1, dotRadius, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/**
 * Draws a smooth TikZ decoration={coil} helical spring with straight end leads.
 */
export function drawTikzCoilSpring(ctx, x1, y1, x2, y2, {
  coils = 6,
  amp = 7.5,
  lead = 9,
  color = '#cbd5e1',
  lineWidth = 1.6
} = {}) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len < 4) return;

  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy;
  const ny = ux;

  const effLead = Math.min(lead, len * 0.16);
  const bodyLen = Math.max(2, len - effLead * 2);
  const loopR = Math.min(amp * 0.58, Math.max(2.4, bodyLen / Math.max(2.6, coils * 1.45)));
  const steps = Math.max(36, Math.round(coils * 18));

  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x1 + ux * effLead, y1 + uy * effLead);

  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const phi = t * coils * Math.PI * 2;
    const env = Math.sin(Math.min(1, Math.min(t * 6, (1 - t) * 6)) * Math.PI * 0.5);
    const s = effLead + bodyLen * t - loopR * Math.cos(phi) * env;
    const off = amp * Math.sin(phi) * env;
    ctx.lineTo(x1 + ux * s + nx * off, y1 + uy * s + ny * off);
  }

  ctx.lineTo(x2 - ux * effLead, y2 - uy * effLead);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  ctx.restore();
}

/**
 * Draws a crisp textbook rectangular mass block with optional center-of-mass dot.
 */
export function drawTikzMassBlock(ctx, cx, cy, w, h, {
  fill = '#e2e8f0',
  stroke = '#1e293b',
  lineWidth = 1.6,
  comDot = true,
  comColor = null
} = {}) {
  ctx.save();
  ctx.fillStyle = fill;
  ctx.strokeStyle = stroke;
  ctx.lineWidth = lineWidth;
  ctx.fillRect(cx - w * 0.5, cy - h * 0.5, w, h);
  ctx.strokeRect(cx - w * 0.5, cy - h * 0.5, w, h);
  if (comDot) {
    ctx.fillStyle = comColor || stroke;
    ctx.beginPath();
    ctx.arc(cx, cy, 2.5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/**
 * Draws a double-headed TikZ dimension line with perpendicular witness ticks: |<--- h --->|
 */
export function drawTikzDimensionLine(ctx, x1, y1, x2, y2, {
  color = '#94a3b8',
  tick = 6,
  lineWidth = 1.25
} = {}) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len < 6) return;

  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy;
  const ny = ux;

  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.beginPath();
  ctx.moveTo(x1 - nx * tick, y1 - ny * tick);
  ctx.lineTo(x1 + nx * tick, y1 + ny * tick);
  ctx.moveTo(x2 - nx * tick, y2 - ny * tick);
  ctx.lineTo(x2 + nx * tick, y2 + ny * tick);
  ctx.stroke();

  const midX = (x1 + x2) * 0.5;
  const midY = (y1 + y2) * 0.5;
  drawTikzStealthArrow(ctx, midX, midY, x1, y1, { color, lineWidth, headLen: 7.5, headHalfW: 3.0, inset: 1.8 });
  drawTikzStealthArrow(ctx, midX, midY, x2, y2, { color, lineWidth, headLen: 7.5, headHalfW: 3.0, inset: 1.8 });
  ctx.restore();
}

/**
 * Draws a clean circular angle arc.
 */
export function drawTikzAngleArc(ctx, cx, cy, r, startRad, endRad, {
  color = '#fef08a',
  lineWidth = 1.3,
  anticlockwise = false,
  dashed = false
} = {}) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  if (dashed) ctx.setLineDash([3, 3]);
  ctx.beginPath();
  ctx.arc(cx, cy, r, startRad, endRad, anticlockwise);
  ctx.stroke();
  ctx.restore();
}

/**
 * Draws a perpendicular right-angle corner mark (90°).
 */
export function drawTikzRightAngle(ctx, vx, vy, u1x, u1y, u2x, u2y, size = 12, {
  color = '#fef08a',
  lineWidth = 1.4
} = {}) {
  const p1x = vx + u1x * size;
  const p1y = vy + u1y * size;
  const p2x = vx + (u1x + u2x) * size;
  const p2y = vy + (u1y + u2y) * size;
  const p3x = vx + u2x * size;
  const p3y = vy + u2y * size;

  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.lineJoin = 'miter';
  ctx.beginPath();
  ctx.moveTo(p1x, p1y);
  ctx.lineTo(p2x, p2y);
  ctx.lineTo(p3x, p3y);
  ctx.stroke();
  ctx.restore();
}

/**
 * Draws standard out-of-page (⊙, 'out') or into-page (⊗, 'in') vector symbol.
 */
export function drawTikzPlaneSymbol(ctx, cx, cy, kind = 'out', {
  r = 6.5,
  color = '#60a5fa',
  lineWidth = 1.4,
  fillBg = null
} = {}) {
  ctx.save();
  if (fillBg) {
    ctx.fillStyle = fillBg;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();

  if (kind === 'out') {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(cx, cy, Math.max(1.8, r * 0.34), 0, Math.PI * 2);
    ctx.fill();
  } else {
    const d = r * 0.65;
    ctx.beginPath();
    ctx.moveTo(cx - d, cy - d);
    ctx.lineTo(cx + d, cy + d);
    ctx.moveTo(cx - d, cy + d);
    ctx.lineTo(cx + d, cy - d);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Draws a textbook knife-edge fulcrum triangle anchored on a 45° hatched floor.
 */
export function drawTikzFulcrum(ctx, apexX, apexY, {
  size = 22,
  color = '#cbd5e1',
  fill = 'rgba(100, 116, 139, 0.35)',
  hatchColor = 'rgba(148, 163, 184, 0.44)',
  lineWidth = 1.6,
  baseExtend = 12,
  pinRadius = 2.6
} = {}) {
  const halfW = size * 0.62;
  const baseY = apexY + size;

  ctx.save();
  ctx.fillStyle = fill;
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(apexX, apexY);
  ctx.lineTo(apexX - halfW, baseY);
  ctx.lineTo(apexX + halfW, baseY);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  if (pinRadius > 0) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(apexX, apexY, pinRadius, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  drawTikzHatchedSurface(ctx, apexX - halfW - baseExtend, baseY, apexX + halfW + baseExtend, baseY, {
    side: 'below',
    depth: 9,
    spacing: 7,
    color,
    hatchColor,
    lineWidth: Math.max(1.2, lineWidth - 0.2)
  });
}

/**
 * Draws a textbook grooved pulley wheel with axle, rotating spokes, optional U-bracket,
 * and optional rim-tangent rope lines ({ side: 'left' | 'right' | 'angle', angleRad, toX, toY }).
 */
export function drawTikzPulley(ctx, cx, cy, r, {
  color = '#e2e8f0',
  fill = 'rgba(217, 161, 59, 0.22)',
  axleColor = null,
  lineWidth = 1.6,
  bracket = 'none',
  bracketLen = 0,
  groove = true,
  spokeAngle = 0,
  ropes = []
} = {}) {
  ctx.save();
  // Optional rim-tangent ropes drawn behind wheel rim
  for (const rp of ropes) {
    if (!rp) continue;
    const x1 = rp.x1 !== undefined ? rp.x1 : (
      rp.side === 'left' ? cx - r : (rp.side === 'right' ? cx + r : cx + Math.cos(rp.angleRad || 0) * r)
    );
    const y1 = rp.y1 !== undefined ? rp.y1 : (
      (rp.side === 'left' || rp.side === 'right') ? cy : cy + Math.sin(rp.angleRad || 0) * r
    );
    ctx.strokeStyle = rp.color || color;
    ctx.lineWidth = rp.lineWidth || Math.max(1.5, lineWidth);
    if (rp.dashed) ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(rp.toX, rp.toY);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Outer flange circle
  ctx.fillStyle = fill;
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  if (groove && r > 6) {
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(0.8, lineWidth * 0.52);
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.78, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Rotating spoke index cross
  if (r > 7) {
    ctx.strokeStyle = axleColor || color;
    ctx.lineWidth = Math.max(1.0, lineWidth * 0.65);
    const sr = r * 0.72;
    ctx.beginPath();
    for (let k = 0; k < 2; k += 1) {
      const a = spokeAngle + k * (Math.PI * 0.5);
      ctx.moveTo(cx - Math.cos(a) * sr, cy - Math.sin(a) * sr);
      ctx.lineTo(cx + Math.cos(a) * sr, cy + Math.sin(a) * sr);
    }
    ctx.stroke();
  }

  // Optional U-bracket / clevis arm
  const armLen = bracketLen > 0 ? bracketLen : r + 12;
  const drawArm = (sign) => {
    ctx.strokeStyle = axleColor || color;
    ctx.lineWidth = Math.max(1.8, lineWidth + 0.3);
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx, cy + sign * armLen);
    ctx.stroke();
  };
  if (bracket === 'top' || bracket === 'both') drawArm(-1);
  if (bracket === 'bottom' || bracket === 'both') drawArm(1);

  // Center pivot pin
  ctx.fillStyle = axleColor || color;
  ctx.beginPath();
  ctx.arc(cx, cy, Math.max(2.2, r * 0.14), 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/**
 * Draws a curved TikZ moment/torque arc with tangent stealth arrowhead.
 * dir: 'ccw' (counter-clockwise on screen) | 'cw' (clockwise on screen)
 */
export function drawTikzTorqueArc(ctx, cx, cy, r, {
  dir = 'ccw',
  startRad = null,
  sweepRad = Math.PI * 0.72,
  color = '#fb923c',
  lineWidth = 1.8,
  headLen = 8.5,
  headHalfW = 3.4,
  dashed = false
} = {}) {
  const isCCW = dir === 'ccw';
  const a0 = startRad !== null ? startRad : (isCCW ? Math.PI * 0.22 : -Math.PI * 0.78);
  const a1 = isCCW ? a0 - sweepRad : a0 + sweepRad;

  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  if (dashed) ctx.setLineDash([4, 3]);
  ctx.beginPath();
  ctx.arc(cx, cy, r, a0, a1, isCCW);
  ctx.stroke();
  ctx.setLineDash([]);

  const ex = cx + Math.cos(a1) * r;
  const ey = cy + Math.sin(a1) * r;
  const tx = isCCW ? Math.sin(a1) : -Math.sin(a1);
  const ty = isCCW ? -Math.cos(a1) : Math.cos(a1);
  drawTikzStealthArrow(ctx, ex - tx * (headLen * 1.1), ey - ty * (headLen * 1.1), ex + tx * 2, ey + ty * 2, {
    color,
    lineWidth,
    headLen,
    headHalfW,
    inset: 2.0
  });
  ctx.restore();
}

/**
 * Helper to draw a list of projected TikZ Stealth vector descriptors onto a 2D overlay.
 */
export function drawProjectedVectorSet(ctx, vectors, palette, { useHalo = true } = {}) {
  if (!Array.isArray(vectors)) return;
  for (const vec of vectors) {
    if (!vec) continue;
    const color = vec.color || palette[vec.kind] || palette.ink;
    drawTikzStealthArrow(ctx, vec.sx0, vec.sy0, vec.sx1, vec.sy1, {
      color,
      lineWidth: vec.lineWidth ?? (vec.dashed ? 1.5 : 2.15),
      headLen: vec.headLen ?? (vec.dashed ? 8.5 : 11.5),
      headHalfW: vec.headHalfW ?? (vec.dashed ? 3.3 : 4.3),
      dashed: Boolean(vec.dashed),
      originDot: Boolean(vec.originDot),
      dotRadius: vec.dotRadius ?? 2.8,
      haloColor: useHalo ? palette.halo : null
    });
  }
}

/**
 * Shared clean label queue wrapper for TikZ diagrams.
 * Respects printWhite mode (noHalo: true -> zero strokeText!)
 */
export function createDiagramLabelQueue(ctx, rect, tp, lPal, { compact = false, makeMathOpts, drawCleanLabel, createLabelCollisionGuard } = {}) {
  const queue = [];
  const push = (text, x, y, opts = {}) => {
    queue.push({
      text,
      x,
      y,
      color: opts.color || tp.ink,
      fontSize: opts.fontSize ?? (compact ? 10.5 : 11.5),
      weight: opts.weight || '600',
      align: opts.align || 'center',
      ...opts
    });
  };
  const flush = () => {
    if (!drawCleanLabel || !createLabelCollisionGuard) return;
    const guard = createLabelCollisionGuard({
      x: rect.x + 6,
      y: rect.y + 6,
      w: Math.max(20, rect.w - 12),
      h: Math.max(20, rect.h - 12)
    });
    const noHalo = Boolean(tp.printWhite || !tp.halo);
    for (const item of queue) {
      const baseOpts = {
        color: item.color,
        haloColor: noHalo ? null : (tp.halo || lPal.halo),
        haloWidth: noHalo ? 0 : 3.2,
        noHalo,
        fontSize: item.fontSize,
        weight: item.weight,
        align: item.align,
        guard
      };
      const opts = makeMathOpts ? makeMathOpts(baseOpts) : baseOpts;
      drawCleanLabel(ctx, item.text, item.x, item.y, opts);
    }
  };
  return { queue, push, flush };
}

/**
 * Exports a clean 2x Retina white-sheet PNG diagram and releases offscreen bitmap immediately.
 */
export function exportDiagramPng(renderFn, state, filename = 'diagram.png', { width = 800, height = 450, scale = 2, printWhite = true, hideHeader = true } = {}) {
  if (typeof document === 'undefined' || typeof renderFn !== 'function') return null;
  const off = document.createElement('canvas');
  off.width = Math.round(width * scale);
  off.height = Math.round(height * scale);
  const octx = off.getContext('2d');
  if (!octx) return null;
  octx.setTransform(scale, 0, 0, scale, 0, 0);
  renderFn(octx, { x: 0, y: 0, w: width, h: height }, state, { isDark: false, printWhite, hideHeader });
  const dataUrl = off.toDataURL('image/png');
  const link = document.createElement('a');
  link.download = filename;
  link.href = dataUrl;
  link.click();
  // Immediately release offscreen bitmap memory on iOS Safari
  off.width = 0;
  off.height = 0;
  return dataUrl;
}
