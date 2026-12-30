/**
 * GGieSimulations — Shared Textbook-Clean Scientific Canvas Typography
 * (Zero Pill-Badge Rule — AGENTS.md Rule 8 & mobile-sim-ux Section 10).
 * Pure ES Module — safe to import in Node.js unit tests (DOM optional).
 */

export function getCleanLabelColors(isDark = true, extraDark = null, extraLight = null) {
  if (isDark !== false) {
    const base = {
      halo: '#060b19d9',
      primary: '#e2e8f0',
      secondary: 'rgba(148, 163, 184, 0.78)',
      leader: 'rgba(148, 163, 184, 0.42)'
    };
    return extraDark ? { ...base, ...extraDark } : base;
  }
  const base = {
    halo: '#f8fafcd9',
    primary: '#1e293b',
    secondary: 'rgba(51, 65, 85, 0.90)',
    leader: 'rgba(71, 85, 105, 0.40)'
  };
  return extraLight ? { ...base, ...extraLight } : base;
}

export function measureCleanLabel(ctx, text, opts = {}) {
  const {
    fontSize = 11,
    padX = 3,
    padY = 2,
    tier = 'secondary',
    weight = null,
    family = "'Sarabun', 'Kanit', 'Noto Sans Thai', 'Leelawadee UI', sans-serif",
    measureTextWidth = null
  } = opts;
  const wStr = weight || (tier === 'primary' ? '600' : '500');
  let tw;
  if (typeof measureTextWidth === 'function') {
    tw = measureTextWidth(ctx, String(text), fontSize, wStr, family);
  } else {
    ctx.font = `${wStr} ${fontSize}px ${family}`;
    tw = ctx.measureText(String(text)).width;
  }
  return {
    w: tw + padX * 2,
    // Reserve vertical headroom for Thai upper/lower vowels and tone marks
    h: Math.ceil(fontSize * 1.55) + padY * 2
  };
}

export function resetCanvasOverlayRects() {
  if (typeof window !== 'undefined') {
    window.__ggCanvasOverlayRects = [];
  }
}

export function measureStageHudAvoidRects(canvas) {
  if (typeof document === 'undefined' || !canvas || !canvas.isConnected) return [];
  const cRect = canvas.getBoundingClientRect();
  if (cRect.width < 10 || cRect.height < 10) return [];
  const sels = [
    '[id$="MechanismBar"]',
    '[id$="MissionHud"]',
    '[id$="MiniChartCard"]',
    '[id$="ControlDock"]',
    '[id$="QuickWrap"]',
    '[id$="DayNightBar"]',
    '.pl-stage-top',
    '[id$="FirstTimeTip"]'
  ];
  const out = [];
  for (const sel of sels) {
    const el = document.querySelector(sel);
    if (!el || el.hidden) continue;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) < 0.05) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) continue;
    const x1 = Math.max(0, r.left - cRect.left);
    const y1 = Math.max(0, r.top - cRect.top);
    const x2 = Math.min(cRect.width, r.right - cRect.left);
    const y2 = Math.min(cRect.height, r.bottom - cRect.top);
    if (x2 > x1 + 2 && y2 > y1 + 2) {
      out.push({ x: x1 - 4, y: y1 - 4, w: (x2 - x1) + 8, h: (y2 - y1) + 8 });
    }
  }
  return out;
}

export function labelCollisionGuard(
  labels,
  bounds = null,
  { minGap = 4, avoidCircles = [], avoidRects = [], dropSecondaryOnOverlap = true } = {}
) {
  const items = labels.map((l, idx) => ({ ...l, _idx: idx, _align: l.opts?.align || 'center' }));
  const boxOf = (it) => {
    const left = it._align === 'left' ? it.sx : (it._align === 'right' ? it.sx - it.w : it.sx - it.w / 2);
    return { left, right: left + it.w, cx: left + it.w / 2 };
  };
  const clampItem = (it) => {
    if (!bounds) return;
    const bMinX = bounds.minX ?? 8;
    const bMaxX = bounds.maxX ?? (bounds.width - 8);
    if (it._align === 'left') {
      if (bMaxX - it.w >= bMinX) it.sx = Math.max(bMinX, Math.min(bMaxX - it.w, it.sx));
    } else if (it._align === 'right') {
      if (bMaxX >= bMinX + it.w) it.sx = Math.max(bMinX + it.w, Math.min(bMaxX, it.sx));
    } else {
      const minX = bMinX + it.w / 2;
      const maxX = bMaxX - it.w / 2;
      if (maxX >= minX) it.sx = Math.max(minX, Math.min(maxX, it.sx));
    }
    const minY = (bounds.minY ?? 8) + it.h / 2;
    const maxY = (bounds.maxY ?? (bounds.height - 8)) - it.h / 2;
    if (maxY >= minY) it.sy = Math.max(minY, Math.min(maxY, it.sy));
  };

  items.forEach(clampItem);

  const hitsRect = (it, rect, pad = 2) => {
    const bx = boxOf(it);
    const top = it.sy - it.h / 2;
    const bot = it.sy + it.h / 2;
    return bx.right > rect.x - pad && bx.left < rect.x + rect.w + pad && bot > rect.y - pad && top < rect.y + rect.h + pad;
  };

  for (let pass = 0; pass < 14; pass += 1) {
    let moved = false;
    for (const it of items) {
      for (const rect of avoidRects) {
        if (!rect || rect.w <= 2 || rect.h <= 2) continue;
        if (hitsRect(it, rect, 2)) {
          const aboveY = rect.y - it.h / 2 - 4;
          const belowY = rect.y + rect.h + it.h / 2 + 4;
          const minY = (bounds?.minY ?? 8) + it.h / 2;
          const maxY = (bounds?.maxY ?? 9999) - it.h / 2;
          if (aboveY >= minY && (Math.abs(it.sy - aboveY) <= Math.abs(it.sy - belowY) || belowY > maxY)) {
            it.sy = aboveY;
          } else if (belowY <= maxY) {
            it.sy = belowY;
          } else {
            it.sy = aboveY;
          }
          clampItem(it);
          moved = true;
        }
      }
      const bx = boxOf(it);
      for (const c of avoidCircles) {
        const dx = Math.abs(bx.cx - c.x);
        const dy = Math.abs(it.sy - c.y);
        const reqX = it.w / 2 + c.r + minGap;
        const reqY = it.h / 2 + c.r + minGap;
        if (dx < reqX && dy < reqY) {
          const topY = c.y - reqY;
          const botY = c.y + reqY;
          it.sy = Math.abs(it.sy - topY) <= Math.abs(it.sy - botY) ? topY : botY;
          clampItem(it);
          moved = true;
        }
      }
    }

    for (let i = 0; i < items.length; i += 1) {
      for (let j = i + 1; j < items.length; j += 1) {
        const a = items[i];
        const b = items[j];
        const ba = boxOf(a);
        const bb = boxOf(b);
        if (ba.right + minGap <= bb.left || bb.right + minGap <= ba.left) continue;
        const dy = b.sy - a.sy;
        const reqY = (a.h + b.h) / 2 + minGap;
        if (Math.abs(dy) < reqY) {
          const push = (reqY - Math.abs(dy)) / 2 + 0.5;
          const sign = dy >= 0 ? 1 : -1;
          a.sy -= sign * push;
          b.sy += sign * push;
          clampItem(a);
          clampItem(b);
          moved = true;
        }
      }
    }
    if (!moved) break;
  }

  items.sort((a, b) => {
    const pa = a.priority ?? a.opts?.priority ?? 1;
    const pb = b.priority ?? b.opts?.priority ?? 1;
    return pa !== pb ? pa - pb : a._idx - b._idx;
  });

  const accepted = [];
  for (const item of items) {
    if (avoidRects.length > 0 && avoidRects.some((r) => r && r.w > 2 && r.h > 2 && hitsRect(item, r, 0))) {
      continue;
    }
    const prio = item.priority ?? item.opts?.priority ?? 1;
    if (dropSecondaryOnOverlap && prio > 1) {
      const bi = boxOf(item);
      const hit = accepted.some((acc) => {
        const ba = boxOf(acc);
        return !(bi.right + minGap - 0.25 <= ba.left || ba.right + minGap - 0.25 <= bi.left)
          && Math.abs(item.sy - acc.sy) < (item.h + acc.h) / 2 + minGap - 0.25;
      });
      if (hit) continue;
    }
    accepted.push(item);
  }
  return accepted;
}

/**
 * Frameless Clean Halo Text Renderer — ZERO roundRect, fillRect, or strokeRect!
 */
export function drawCleanLabel(ctx, text, sx, sy, bounds = null, opts = {}) {
  const {
    isDark = true,
    tier = 'secondary',
    fontSize = 11,
    align = 'center',
    padX = 3,
    padY = 2,
    haloWidth = 3.2,
    weight = null,
    family = "'Sarabun', 'Kanit', 'Noto Sans Thai', 'Leelawadee UI', sans-serif",
    color = null,
    haloColor = null,
    leaderFrom = null,
    palette = null,
    measureTextWidth = null,
    drawText = null
  } = opts;

  const pal = palette || getCleanLabelColors(isDark);
  const fillColor = color || pal[tier] || pal.secondary;
  const effectiveHalo = haloColor || pal.halo;
  const wStr = weight || (tier === 'primary' ? '600' : '500');
  const { w, h } = measureCleanLabel(ctx, text, { fontSize, padX, padY, weight: wStr, family, tier, measureTextWidth });

  let cx = sx;
  let cy = sy;
  if (bounds) {
    const minLeft = bounds.minX ?? 8;
    const maxRight = bounds.maxX ?? (bounds.width - 8);
    const minX = align === 'left' ? minLeft : (align === 'right' ? minLeft + w : minLeft + w / 2);
    const maxX = align === 'left' ? maxRight - w : (align === 'right' ? maxRight : maxRight - w / 2);
    const minY = (bounds.minY ?? 8) + h / 2;
    const maxY = (bounds.maxY ?? (bounds.height - 8)) - h / 2;
    if (maxX >= minX) cx = Math.max(minX, Math.min(maxX, cx));
    if (maxY >= minY) cy = Math.max(minY, Math.min(maxY, cy));
  }

  ctx.save();
  if (leaderFrom && Number.isFinite(leaderFrom.sx) && Number.isFinite(leaderFrom.sy)) {
    const tx = align === 'left' ? cx + w / 2 : (align === 'right' ? cx - w / 2 : cx);
    const dx = tx - leaderFrom.sx;
    const dy = cy - leaderFrom.sy;
    const dist = Math.hypot(dx, dy);
    if (dist > 12) {
      const stop = Math.max(0, dist - Math.min(dist * 0.45, Math.max(h * 0.55, 6)));
      ctx.strokeStyle = pal.leader;
      ctx.lineWidth = 1;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(leaderFrom.sx, leaderFrom.sy);
      ctx.lineTo(leaderFrom.sx + (dx / dist) * stop, leaderFrom.sy + (dy / dist) * stop);
      ctx.stroke();
    }
  }

  if (typeof drawText === 'function') {
    ctx.restore();
    drawText(ctx, String(text), cx, cy, { fillColor, haloColor: effectiveHalo, haloWidth, fontSize, weight: wStr, family, align });
    return;
  }

  ctx.font = `${wStr} ${fontSize}px ${family}`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;
  ctx.lineWidth = haloWidth;
  ctx.strokeStyle = effectiveHalo;
  if (typeof ctx.strokeText === 'function') {
    ctx.strokeText(String(text), cx, cy);
  }
  ctx.fillStyle = fillColor;
  ctx.fillText(String(text), cx, cy);
  ctx.restore();
}

export function flushCleanLabels(ctx, queue, bounds, { isDark = true, minGap = 4, avoidCircles = [], avoidRects = null, avoidDomHud = true, dropSecondary = false, palette = null } = {}) {
  const domAvoid = (avoidDomHud && typeof window !== 'undefined' && ctx?.canvas?.isConnected)
    ? measureStageHudAvoidRects(ctx.canvas)
    : [];
  const mergedAvoid = [...(Array.isArray(avoidRects) ? avoidRects : []), ...domAvoid];
  const measured = queue.map((item) => ({
    ...item,
    ...measureCleanLabel(ctx, item.text, item.opts)
  }));
  const placed = labelCollisionGuard(measured, bounds, {
    minGap,
    avoidCircles,
    avoidRects: mergedAvoid,
    dropSecondaryOnOverlap: dropSecondary
  });
  const canRecord = typeof window !== 'undefined' && ctx?.canvas?.isConnected;
  if (canRecord && !Array.isArray(window.__ggCanvasOverlayRects)) {
    window.__ggCanvasOverlayRects = [];
  }
  for (const item of placed) {
    drawCleanLabel(ctx, item.text, item.sx, item.sy, bounds, { ...item.opts, isDark, palette });
    if (canRecord) {
      const align = item.opts?.align || 'center';
      const x = align === 'left' ? item.sx : (align === 'right' ? item.sx - item.w : item.sx - item.w / 2);
      window.__ggCanvasOverlayRects.push({
        kind: 'label',
        x,
        y: item.sy - item.h / 2,
        w: item.w,
        h: item.h
      });
    }
  }
}
