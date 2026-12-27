/**
 * GGieSimulations — Shared Physics Charts Core
 * Reusable HiDPI canvas setup, colorblind-safe palettes, 0-based axes,
 * conservation bar charts (with math-token labels & zero raw underscores),
 * and smooth series curve helpers.
 */

import { drawMathTokens } from './math-core.js?v=10';

export function prepChartCanvas(canvasOrId, minW = 280, minH = 170) {
  const el = typeof canvasOrId === 'string' ? document.getElementById(canvasOrId) : canvasOrId;
  if (!el) return null;
  const r = el.getBoundingClientRect();
  const w = Math.max(minW, Math.round(r.width || el.clientWidth || minW));
  const h = Math.max(minH, Math.round(r.height || el.clientHeight || minH));
  const dpr = Math.min(2, (typeof window !== 'undefined' ? window.devicePixelRatio : 1) || 1);
  if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) {
    el.width = Math.round(w * dpr);
    el.height = Math.round(h * dpr);
  }
  const ctx = el.getContext('2d');
  if (!ctx) return null;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  return { ctx, w, h };
}

export function getChartPalette(isDark = true) {
  return isDark
    ? {
        isDark: true,
        bg: 'rgba(10, 18, 36, 0.35)',
        ink: '#e2e8f0',
        muted: '#94a3b8',
        axis: 'rgba(148, 163, 184, 0.55)',
        grid: 'rgba(148, 163, 184, 0.14)',
        ek: '#fbbf24',
        ep: '#34d399',
        es: '#38bdf8',
        eth: '#fb923c',
        p: '#38bdf8',
        v: '#34d399',
        f: '#fb923c',
        n: '#c084fc',
        mg: '#f87171',
        total: '#a5b4fc',
        ref: 'rgba(226, 232, 240, 0.65)',
        halo: 'rgba(6, 11, 25, 0.85)'
      }
    : {
        isDark: false,
        bg: 'rgba(248, 250, 252, 0.6)',
        ink: '#1e293b',
        muted: '#64748b',
        axis: 'rgba(30, 41, 59, 0.55)',
        grid: 'rgba(30, 41, 59, 0.10)',
        ek: '#d97706',
        ep: '#059669',
        es: '#0284c7',
        eth: '#ea580c',
        p: '#0284c7',
        v: '#059669',
        f: '#ea580c',
        n: '#7c3aed',
        mg: '#dc2626',
        total: '#4f46e5',
        ref: 'rgba(15, 23, 42, 0.55)',
        halo: 'rgba(248, 250, 252, 0.90)'
      };
}

export function drawChartFrame(ctx, w, h, {
  pad = { l: 50, r: 18, t: 22, b: 32 },
  xMin = 0,
  xMax = 10,
  yMin = 0,
  yMax = 100,
  xLabel = '',
  yLabel = '',
  xTicks = 5,
  yTicks = 4,
  xFormat = (v) => String(Math.round(v * 10) / 10),
  yFormat = (v) => String(Math.round(v * 10) / 10),
  pal = null
} = {}) {
  const p = pal || getChartPalette(true);
  const pw = Math.max(40, w - pad.l - pad.r);
  const ph = Math.max(40, h - pad.t - pad.b);
  const xSpan = xMax - xMin || 1;
  const ySpan = yMax - yMin || 1;
  const toX = (xv) => pad.l + ((xv - xMin) / xSpan) * pw;
  const toY = (yv) => pad.t + ph - ((yv - yMin) / ySpan) * ph;

  ctx.save();
  ctx.strokeStyle = p.grid;
  ctx.lineWidth = 1;
  ctx.font = '500 10px Sarabun, sans-serif';
  ctx.fillStyle = p.muted;

  // Horizontal grid + Y ticks
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (let i = 0; i <= yTicks; i += 1) {
    const val = yMin + (i / yTicks) * ySpan;
    const py = toY(val);
    ctx.beginPath();
    ctx.moveTo(pad.l, py);
    ctx.lineTo(pad.l + pw, py);
    ctx.stroke();
    ctx.fillText(yFormat(val), pad.l - 6, py);
  }

  // Vertical X ticks
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  for (let i = 0; i <= xTicks; i += 1) {
    const val = xMin + (i / xTicks) * xSpan;
    const px = toX(val);
    ctx.fillText(xFormat(val), px, pad.t + ph + 5);
  }

  // Axes
  ctx.strokeStyle = p.axis;
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.moveTo(pad.l, pad.t);
  ctx.lineTo(pad.l, pad.t + ph);
  ctx.lineTo(pad.l + pw, pad.t + ph);
  ctx.stroke();

  if (yLabel) {
    ctx.fillStyle = p.ink;
    ctx.font = '600 10.5px Sarabun, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillText(yLabel, pad.l, pad.t - 5);
  }
  if (xLabel) {
    ctx.fillStyle = p.muted;
    ctx.font = '600 10px Sarabun, sans-serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText(xLabel, pad.l + pw, h - 2);
  }
  ctx.restore();
  return { pad, pw, ph, xMin, xMax, yMin, yMax, toX, toY };
}

export function drawSeriesCurve(ctx, frame, pts, { color = '#38bdf8', lineWidth = 2.2, dashed = false, markerPt = null } = {}) {
  if (!pts || pts.length === 0) return;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  if (dashed) ctx.setLineDash([6, 4]);
  ctx.beginPath();
  pts.forEach((pt, idx) => {
    const px = frame.toX(pt.x);
    const py = frame.toY(pt.y);
    if (idx === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  });
  ctx.stroke();
  ctx.setLineDash([]);
  if (markerPt) {
    const mx = frame.toX(markerPt.x);
    const my = frame.toY(markerPt.y);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(mx, my, 4.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }
  ctx.restore();
}

export function drawConservationBars(ctx, w, h, bars, {
  refValue = 100,
  refLabel = '',
  pal = null,
  tokenize = null,
  compact = false,
  formatVal = (v) => `${v.toFixed(0)} J`
} = {}) {
  const p = pal || getChartPalette(true);
  const pad = { l: compact ? 14 : 26, r: compact ? 14 : 26, t: compact ? 24 : 30, b: compact ? 26 : 32 };
  const pw = Math.max(80, w - pad.l - pad.r);
  const ph = Math.max(48, h - pad.t - pad.b);
  const maxVal = Math.max(1e-3, refValue, ...bars.map((b) => Math.max(0, b.value))) * 1.16;
  const baseY = pad.t + ph;
  const gap = compact ? 8 : 14;
  const barW = Math.max(14, (pw - gap * (bars.length + 1)) / Math.max(1, bars.length));

  ctx.save();
  // Baseline
  ctx.strokeStyle = p.axis;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(pad.l, baseY);
  ctx.lineTo(pad.l + pw, baseY);
  ctx.stroke();

  // Reference 100% dashed line
  if (refValue > 0) {
    const refY = baseY - (refValue / maxVal) * ph;
    ctx.save();
    ctx.strokeStyle = p.ref;
    ctx.lineWidth = 1.25;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(pad.l, refY);
    ctx.lineTo(pad.l + pw, refY);
    ctx.stroke();
    ctx.setLineDash([]);
    if (refLabel) {
      ctx.fillStyle = p.muted;
      ctx.font = `600 ${compact ? 9 : 10}px Sarabun, sans-serif`;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'bottom';
      ctx.fillText(refLabel, pad.l + pw - 2, refY - 3);
    }
    ctx.restore();
  }

  bars.forEach((b, i) => {
    const bx = pad.l + gap + i * (barW + gap);
    const val = Math.max(0, b.value);
    const bh = (val / maxVal) * ph;
    const by = baseY - bh;

    ctx.fillStyle = b.color || p.ek;
    ctx.fillRect(bx, by, barW, bh);

    // Value readout above bar
    ctx.fillStyle = p.ink;
    ctx.font = `600 ${compact ? 9 : 10.5}px Sarabun, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText(formatVal(val), bx + barW * 0.5, by - 3);

    // Label below bar via drawMathTokens (zero raw underscores!)
    const lx = bx + barW * 0.5;
    const ly = baseY + (compact ? 13 : 15);
    if (tokenize) {
      drawMathTokens(ctx, tokenize(b.label), lx, ly, p.ink, compact ? 10 : 11.5, '600', 'Sarabun, sans-serif', 'center', null);
    } else {
      ctx.fillStyle = p.ink;
      ctx.font = `600 ${compact ? 10 : 11.5}px Sarabun, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(b.label || ''), lx, ly);
    }
  });
  ctx.restore();
}
