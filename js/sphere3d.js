(function (root) {
  'use strict';

  function createRenderer(deps) {
    const {
      state,
      el,
      astro,
      catalogs: catalogsDep,
      getTargetDisplayName,
      getObjectLiveCoords
    } = deps;

    const {
      DEG2RAD,
      RAD2DEG,
      clamp,
      utcMsFromParts,
      mod360,
      pad2,
      degToHmsParts,
      computeAngularSeparation,
      eclipticToEq,
      eqToHorizVector,
      galacticToEqJ2000,
      gmstFromJd,
      precessJ2000ToDate,
      slerpPoints,
      projectObserverInside,
      sampleVerticalCircleToZenith,
      solarCoordsAtJd
    } = astro;

    const catalogsRef = catalogsDep || root.SphericalCatalogs || {};
    const SKY_STARS = catalogsRef.SKY_STARS || {};
    const CONSTELLATIONS = catalogsRef.CONSTELLATIONS || [];
    const BUILTIN_BY_SKYKEY = catalogsRef.BUILTIN_BY_SKYKEY || {};

    const NGP_RA_DEG = astro.NGP_RA_DEG;
    const NGP_DEC_DEG = astro.NGP_DEC_DEG;

    let activePlacedLabels = [];
    let last3DHitItems = [];
    let analemmaCacheKey = '';
    let analemmaCachePts = null;
    let eclCacheKey = '';
    let eclCachePts = null;
    let galCacheKey = '';
    let galCachePts = null;
    let galCacheGC = null;
    let galCacheNGP = null;
    let const3DCacheKey = '';
    let const3DCacheData = null;
    let curInsideFocal = 260;
    let curInsideMaxJump = 1800;

  function project3D(v, cx, cy, R) {
    if (state.sphereViewMode === 'inside') {
      return projectObserverInside(v, state.insideAz, state.insideAlt, cx, cy, curInsideFocal);
    }

    const cosA = Math.cos(state.camAz);
    const sinA = Math.sin(state.camAz);
    const cosE = Math.cos(state.camEl);
    const sinE = Math.sin(state.camEl);

    const sx = -v.x * sinA + v.y * cosA;
    const horizDepth = v.x * cosA + v.y * sinA;
    const sy = -horizDepth * sinE + v.z * cosE;
    const depth = horizDepth * cosE + v.z * sinE;

    const persp = 1 / (1 - depth * 0.14);
    return {
      px: cx + sx * R * persp,
      py: cy - sy * R * persp,
      depth,
      visible: true
    };
  }

  function isOnScreen(p, w, h, pad) {
    if (!p || !p.visible || !Number.isFinite(p.px) || !Number.isFinite(p.py)) return false;
    if (state.sphereViewMode !== 'inside') return true;
    const m = pad !== undefined ? pad : 32;
    return p.px >= -m && p.px <= w + m && p.py >= -m && p.py <= h + m;
  }

  function formatConstLabel(rawName) {
    const m = String(rawName || '').match(/^([^(]+)\(([^)]+)\)$/);
    if (m) return `${m[2].trim()} (${m[1].trim()})`;
    return String(rawName || '');
  }

  function drawSampledCurve(ctx, points3D, cx, cy, R, frontStyle, backStyle, lineWidth, backDash) {
    if (!points3D || points3D.length < 2) return;
    const isInside = state.sphereViewMode === 'inside';
    const isDome = state.sphereShapeMode === 'dome';
    let curFront = null;
    let pathOpen = false;
    const mode = getVisualMode();
    const isLight = mode === 'light';
    const isNv = mode === 'night-vision';

    const flush = () => {
      if (!pathOpen) return;
      ctx.lineWidth = (isInside || curFront) ? lineWidth : Math.max(1, lineWidth * 0.75);
      const rawStyle = (isInside || curFront) ? frontStyle : backStyle;
      ctx.strokeStyle = (isNv || isLight) ? themeColor(rawStyle, mode) : rawStyle;
      ctx.setLineDash((!isInside && !curFront && backDash) ? backDash : []);
      ctx.stroke();
      pathOpen = false;
    };

    const drawSegment = (pA, pB) => {
      if (isInside) {
        const segOk = pA.visible && pB.visible &&
          Math.hypot(pB.px - pA.px, pB.py - pA.py) <= curInsideMaxJump;
        if (!segOk) {
          flush();
          curFront = null;
          return;
        }
        if (!pathOpen) {
          curFront = true;
          ctx.beginPath();
          ctx.moveTo(pA.px, pA.py);
          pathOpen = true;
        }
        ctx.lineTo(pB.px, pB.py);
        return;
      }

      const isFront = (pA.depth + pB.depth) * 0.5 >= -0.02;
      if (isFront !== curFront) {
        flush();
        curFront = isFront;
        ctx.beginPath();
        ctx.moveTo(pA.px, pA.py);
        pathOpen = true;
      }
      ctx.lineTo(pB.px, pB.py);
    };

    for (let i = 0; i < points3D.length - 1; i++) {
      let a = points3D[i];
      let b = points3D[i + 1];
      if (isDome) {
        const za = a.z;
        const zb = b.z;
        if (za < 0 && zb < 0) {
          flush();
          curFront = null;
          continue;
        }
        if (za < 0 && zb >= 0) {
          const t = za / (za - zb);
          a = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: 0 };
          flush();
          curFront = null;
        } else if (za >= 0 && zb < 0) {
          const t = za / (za - zb);
          b = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: 0 };
        }
      }
      const pA = project3D(a, cx, cy, R);
      const pB = project3D(b, cx, cy, R);
      drawSegment(pA, pB);
      if (isDome && points3D[i + 1].z < 0) {
        flush();
        curFront = null;
      }
    }
    flush();
    ctx.setLineDash([]);
  }

  function getVisualMode() {
    if (typeof document !== 'undefined' && document.documentElement) {
      if (document.documentElement.getAttribute('data-theme') === 'night-vision') return 'night-vision';
      if (document.documentElement.getAttribute('data-color-mode') === 'light') return 'light';
    }
    if (state && (state.theme === 'night-vision' || state.theme === 'light')) return state.theme;
    return 'dark';
  }

  function themeColor(color, mode) {
    if (mode === 'night-vision') {
      if (typeof color !== 'string') return '#ef4444';
      const s = color.toLowerCase();
      if (s.includes('f8fafc') || s.includes('ffffff') || s.includes('e2e8f0') || s.includes('f4f4f5') || s.includes('fef08a') || s.includes('fde047') || s.includes('fde68a')) {
        return '#fca5a5';
      }
      if (s.includes('94a3b8') || s.includes('cbd5e1') || s.includes('64748b') || s.includes('7dd3fc') || s.includes('bae6fd') || s.includes('93c5fd')) {
        return '#dc2626';
      }
      if (s.includes('10b981') || s.includes('34d399') || s.includes('6ee7b7') || s.includes('2dd4bf') || s.includes('5eead4')) {
        return '#ef4444';
      }
      if (s.includes('38bdf8') || s.includes('a78bfa') || s.includes('c4b5fd') || s.includes('c084fc') || s.includes('d8b4fe')) {
        return '#f87171';
      }
      if (s.includes('fb923c') || s.includes('f97316') || s.includes('f59e0b') || s.includes('fbbf24') || s.includes('fdba74') || s.includes('fed7aa')) {
        return '#ef4444';
      }
      if (s.startsWith('rgba(')) {
        const m = s.match(/rgba\([^,]+,[^,]+,[^,]+,\s*([0-9.]+)\)/);
        const a = m ? m[1] : '0.6';
        return `rgba(220, 38, 38, ${a})`;
      }
      return '#f87171';
    }
    if (mode === 'light') {
      if (typeof color !== 'string') return '#0f172a';
      const map = {
        '#f8fafc': '#0f172a',
        '#ffffff': '#0f172a',
        '#e2e8f0': '#1e293b',
        '#f4f4f5': '#0f172a',
        '#cbd5e1': '#334155',
        '#94a3b8': '#475569',
        '#34d399': '#047857',
        '#6ee7b7': '#065f46',
        '#10b981': '#047857',
        '#38bdf8': '#0369a1',
        '#7dd3fc': '#075985',
        '#bae6fd': '#0369a1',
        '#93c5fd': '#1d4ed8',
        '#5eead4': '#0f766e',
        '#2dd4bf': '#0f766e',
        '#fde047': '#b45309',
        '#fde68a': '#92400e',
        '#fef08a': '#b45309',
        '#fbbf24': '#b45309',
        '#f59e0b': '#b45309',
        '#fb923c': '#c2410c',
        '#f97316': '#c2410c',
        '#fdba74': '#9a3412',
        '#c4b5fd': '#6d28d9',
        '#a78bfa': '#6d28d9',
        '#ddd6fe': '#5b21b6',
        '#f0abfc': '#86198f',
        '#d8b4fe': '#6b21a8',
        '#e879f9': '#86198f',
        '#c084fc': '#7e22ce',
        '#fda4af': '#be123c',
        '#fb7185': '#be123c',
        '#f87171': '#b91c1c',
        '#fca5a5': '#991b1b',
        '#fbcfe8': '#9d174d',
        '#f472b6': '#be185d'
      };
      const lower = color.toLowerCase();
      if (map[lower]) return map[lower];
    }
    return color;
  }

  function drawLabelPill(ctx, text, px, py, color, bgAlpha) {
    const mode = getVisualMode();
    ctx.font = '600 12px "Sarabun", sans-serif';
    const m = ctx.measureText(text);
    const w = m.width + 10;
    const h = 20;

    const minY = h / 2 + 16;
    let finalY = Math.max(minY, py);
    const overlaps = (yTest) => {
      const x1 = px - w / 2 - 2;
      const y1 = yTest - h / 2 - 1;
      const x2 = px + w / 2 + 2;
      const y2 = yTest + h / 2 + 1;
      for (let i = 0; i < activePlacedLabels.length; i++) {
        const b = activePlacedLabels[i];
        if (x1 < b.x2 && x2 > b.x1 && y1 < b.y2 && y2 > b.y1) return true;
      }
      return false;
    };

    if (overlaps(finalY)) {
      const offsets = [22, -22, 44, -44, 66, -66];
      for (let i = 0; i < offsets.length; i++) {
        const candidateY = Math.max(minY, py + offsets[i]);
        if (!overlaps(candidateY)) {
          finalY = candidateY;
          break;
        }
      }
    }
    finalY = Math.max(minY, finalY);
    activePlacedLabels.push({
      x1: px - w / 2 - 2,
      y1: finalY - h / 2 - 1,
      x2: px + w / 2 + 2,
      y2: finalY + h / 2 + 1
    });

    if (mode === 'night-vision') {
      ctx.fillStyle = `rgba(22, 3, 3, ${Math.max(0.86, bgAlpha || 0.86)})`;
    } else if (mode === 'light') {
      ctx.fillStyle = `rgba(255, 255, 255, ${Math.max(0.9, bgAlpha || 0.9)})`;
    } else {
      ctx.fillStyle = `rgba(11, 20, 43, ${bgAlpha || 0.78})`;
    }
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') {
      ctx.roundRect(px - w / 2, finalY - h / 2, w, h, 5);
    } else {
      ctx.rect(px - w / 2, finalY - h / 2, w, h);
    }
    ctx.fill();
    if (mode === 'light') {
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.16)';
      ctx.stroke();
    } else if (mode === 'night-vision') {
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(220, 38, 38, 0.42)';
      ctx.stroke();
    }
    ctx.fillStyle = themeColor(color, mode);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, px, finalY + 0.5);
  }

  function drawHaloLabel(ctx, text, px, py, color, fontSpec, alpha) {
    const mode = getVisualMode();
    ctx.save();
    ctx.font = fontSpec || '600 11px "IBM Plex Sans Thai", "Sarabun", sans-serif';
    const m = ctx.measureText(text);
    const w = m.width + 6;
    const h = 15;

    let finalY = py;
    const overlaps = (yTest) => {
      const x1 = px - w / 2;
      const y1 = yTest - h / 2;
      const x2 = px + w / 2;
      const y2 = yTest + h / 2;
      for (let i = 0; i < activePlacedLabels.length; i++) {
        const b = activePlacedLabels[i];
        if (x1 < b.x2 && x2 > b.x1 && y1 < b.y2 && y2 > b.y1) return true;
      }
      return false;
    };

    if (overlaps(finalY)) {
      const offsets = [16, -16, 32, -32];
      for (let i = 0; i < offsets.length; i++) {
        if (!overlaps(py + offsets[i])) {
          finalY = py + offsets[i];
          break;
        }
      }
    }
    activePlacedLabels.push({
      x1: px - w / 2,
      y1: finalY - h / 2,
      x2: px + w / 2,
      y2: finalY + h / 2
    });

    ctx.globalAlpha = alpha !== undefined ? alpha : 1;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3.2;
    ctx.strokeStyle = mode === 'light'
      ? 'rgba(248, 250, 252, 0.94)'
      : (mode === 'night-vision' ? 'rgba(5, 0, 0, 0.95)' : 'rgba(5, 7, 11, 0.92)');
    ctx.strokeText(text, px, finalY);
    ctx.fillStyle = themeColor(color, mode);
    ctx.fillText(text, px, finalY);
    ctx.restore();
  }

  function computeAnalemma3DPoints() {
    const key = `${state.dateStr || '2025-01-15'}|${state.timeStr || '12:00:00'}|${state.latDeg.toFixed(4)}|${state.lonDeg.toFixed(4)}|${state.tzOffset}`;
    if (key === analemmaCacheKey && analemmaCachePts) {
      return analemmaCachePts;
    }
    const partsDate = (state.dateStr || '2025-01-15').split('-').map(Number);
    const partsTime = (state.timeStr || '12:00:00').split(':').map(Number);
    const Y = partsDate[0] || 2025;
    const hh = partsTime[0] || 0;
    const mm = partsTime[1] || 0;
    const ss = partsTime[2] || 0;

    const jan1UtcMs = utcMsFromParts(Y, 0, 1, hh, mm, ss) - state.tzOffset * 3600 * 1000;
    const jdJan1 = jan1UtcMs / 86400000 + 2440587.5;

    const pts = [];
    for (let day = 0; day <= 365; day += 5) {
      const jd = jdJan1 + day;
      const lst = mod360(gmstFromJd(jd) + state.lonDeg);
      const sun = solarCoordsAtJd(jd);
      const hv = eqToHorizVector(sun.raDeg, sun.decDeg, lst, state.latDeg);
      pts.push({ x: hv.x, y: hv.y, z: hv.z, az: hv.azDeg, alt: hv.altDeg, day });
    }
    analemmaCacheKey = key;
    analemmaCachePts = pts;
    return pts;
  }

  function drawCelestialSphere() {
    const canvas = el.canvas;
    const rect = el.canvasStage.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(rect.width);
    const h = Math.round(rect.height);
    const bw = Math.round(w * dpr);
    const bh = Math.round(h * dpr);
    if (canvas.width !== bw || canvas.height !== bh) {
      canvas.width = bw;
      canvas.height = bh;
    }

    const ctx = canvas.getContext('2d');
    ctx.save();
    ctx.scale(bw / w, bh / h);
    ctx.clearRect(0, 0, w, h);
    activePlacedLabels = [];
    last3DHitItems = [];

    const isInside = state.sphereViewMode === 'inside';
    const isDome = state.sphereShapeMode === 'dome';
    const isImmersive = document.body.classList.contains('sph-immersive-tab');
    const showCE = state.showCE !== false;
    const showPoleAxis = state.showPoleAxis !== false;
    const showMeridianZenith = state.showMeridianZenith !== false;
    const showSunMoon = state.showSunMoon !== false;
    const showHorizonDisc = state.showHorizonDisc !== false;
    const cx = w * 0.5;
    let cy = h * 0.50;
    let R;
    if (isImmersive) {
      const isLandscapeRescue = window.innerHeight <= 540 && window.innerWidth >= 560;
      const chipsHidden = window.innerWidth <= 960 || window.innerHeight <= 580;
      const topSafe = isLandscapeRescue ? 74 : (chipsHidden ? 92 : (w < 768 ? 136 : 128));
      const botSafe = isLandscapeRescue ? (isInside ? 92 : 52) : (window.innerWidth < 1100 ? (isInside ? 176 : 138) : (isInside ? 118 : 74));
      const availH = Math.max(180, h - topSafe - botSafe);
      cy = topSafe + availH * (isDome && !isInside ? 0.60 : 0.50);
      const baseRadiusFactor = isDome && !isInside ? (w <= 480 ? 0.49 : 0.48) : (w <= 480 ? 0.44 : 0.43);
      R = Math.min(w * 0.94, availH) * baseRadiusFactor * state.camZoom;
    } else {
      const baseRadiusFactor = w <= 480 ? 0.43 : 0.40;
      R = Math.min(w, h) * baseRadiusFactor * state.camZoom;
    }
    curInsideFocal = Math.min(w, h) * 0.45 * state.camZoom;
    curInsideMaxJump = Math.max(w, h) * 2.2;

    const stepsCircle = isInside ? 144 : 96;
    const horizPts = [];
    for (let i = 0; i <= stepsCircle; i++) {
      const ang = (i / stepsCircle) * Math.PI * 2;
      horizPts.push({ x: Math.cos(ang), y: Math.sin(ang), z: 0 });
    }

    const meridianPts = [];
    for (let i = 0; i <= stepsCircle; i++) {
      const ang = (i / stepsCircle) * Math.PI * 2;
      meridianPts.push({ x: Math.cos(ang), y: 0, z: Math.sin(ang) });
    }

    const mode = getVisualMode();
    const isLight = mode === 'light';
    const isNv = mode === 'night-vision';

    if (isInside) {
      // 1 & 2 (Inside View): Full-dome sky gradient, batched ground hemisphere & subtle Alt/Az grid
      const domeGrad = ctx.createRadialGradient(cx, cy, 10, cx, cy, Math.hypot(w, h) * 0.65);
      if (isNv) {
        domeGrad.addColorStop(0, '#120000');
        domeGrad.addColorStop(0.65, '#090000');
        domeGrad.addColorStop(1, '#040000');
      } else if (isLight) {
        domeGrad.addColorStop(0, '#f8fafc');
        domeGrad.addColorStop(0.65, '#eef2f6');
        domeGrad.addColorStop(1, '#e2e8f0');
      } else {
        domeGrad.addColorStop(0, '#0f172a');
        domeGrad.addColorStop(0.65, '#090e1a');
        domeGrad.addColorStop(1, '#04060b');
      }
      ctx.fillStyle = domeGrad;
      ctx.fillRect(0, 0, w, h);

      // Subtle translucent ground hemisphere below horizon (Alt 0° -> -90°) drawn in 1 batched fill()
      const altBands = [0, -22.5, -45, -67.5, -90];
      const azSegs = 36;
      ctx.beginPath();
      for (let bi = 0; bi < altBands.length - 1; bi++) {
        const a0 = altBands[bi] * DEG2RAD;
        const a1 = altBands[bi + 1] * DEG2RAD;
        const c0 = Math.cos(a0), s0 = Math.sin(a0);
        const c1 = Math.cos(a1), s1 = Math.sin(a1);
        for (let ai = 0; ai < azSegs; ai++) {
          const az0 = (ai / azSegs) * Math.PI * 2;
          const az1 = ((ai + 1) / azSegs) * Math.PI * 2;
          const p00 = project3D({ x: c0 * Math.cos(az0), y: -c0 * Math.sin(az0), z: s0 }, cx, cy, R);
          const p01 = project3D({ x: c0 * Math.cos(az1), y: -c0 * Math.sin(az1), z: s0 }, cx, cy, R);
          const p11 = project3D({ x: c1 * Math.cos(az1), y: -c1 * Math.sin(az1), z: s1 }, cx, cy, R);
          const p10 = project3D({ x: c1 * Math.cos(az0), y: -c1 * Math.sin(az0), z: s1 }, cx, cy, R);
          if (!p00.visible || !p01.visible || !p11.visible || !p10.visible) continue;
          if (Math.min(p00.depth, p01.depth, p11.depth, p10.depth) < -0.52) continue;
          if (Math.max(
            Math.hypot(p01.px - p00.px, p01.py - p00.py),
            Math.hypot(p10.px - p00.px, p10.py - p00.py),
            Math.hypot(p11.px - p10.px, p11.py - p10.py)
          ) > curInsideMaxJump) continue;
          ctx.moveTo(p00.px, p00.py);
          ctx.lineTo(p01.px, p01.py);
          ctx.lineTo(p11.px, p11.py);
          ctx.lineTo(p10.px, p10.py);
          ctx.closePath();
        }
      }
      if (showHorizonDisc || isDome) {
        ctx.fillStyle = isDome
          ? (isNv ? '#180303' : (isLight ? 'rgba(16, 185, 129, 0.22)' : '#061918'))
          : (isNv ? 'rgba(60, 8, 8, 0.58)' : (isLight ? 'rgba(16, 185, 129, 0.20)' : 'rgba(6, 42, 34, 0.56)'));
        ctx.fill();
      }

      // Faint sky Alt/Az reference grid (+30°, +60°, and 45° azimuth verticals)
      const gridColor = isNv
        ? 'rgba(220, 38, 38, 0.18)'
        : (isLight ? 'rgba(15, 23, 42, 0.14)' : 'rgba(148, 163, 184, 0.14)');
      [30, 60].forEach((altDeg) => {
        const ar = altDeg * DEG2RAD;
        const ca = Math.cos(ar), sa = Math.sin(ar);
        const ring = [];
        for (let i = 0; i <= 96; i++) {
          const azr = (i / 96) * Math.PI * 2;
          ring.push({ x: ca * Math.cos(azr), y: -ca * Math.sin(azr), z: sa });
        }
        drawSampledCurve(ctx, ring, cx, cy, R, gridColor, gridColor, 1, []);
      });
      for (let azDeg = 0; azDeg < 360; azDeg += 45) {
        const azr = azDeg * DEG2RAD;
        const arc = [];
        for (let i = 0; i <= 24; i++) {
          const ar = (i / 24) * Math.PI * 0.5;
          arc.push({ x: Math.cos(ar) * Math.cos(azr), y: -Math.cos(ar) * Math.sin(azr), z: Math.sin(ar) });
        }
        drawSampledCurve(ctx, arc, cx, cy, R, gridColor, gridColor, 1, []);
      }

      if (showMeridianZenith) {
        drawSampledCurve(ctx, meridianPts, cx, cy, R, isLight ? 'rgba(51, 65, 85, 0.55)' : 'rgba(203, 213, 225, 0.45)', isLight ? 'rgba(71, 85, 105, 0.28)' : 'rgba(148, 163, 184, 0.25)', 1.3, [4, 4]);
      }
      drawSampledCurve(ctx, horizPts, cx, cy, R, '#10b981', '#10b981', 2.2, []);
    } else {
      // 1. Outside Sphere / Upper Horizon Dome Silhouette
      const sphereGrad = ctx.createRadialGradient(cx - R * 0.25, cy - R * 0.25, R * 0.1, cx, cy, R * 1.04);
      if (isNv) {
        sphereGrad.addColorStop(0, 'rgba(185, 28, 28, 0.12)');
        sphereGrad.addColorStop(0.8, 'rgba(127, 29, 29, 0.14)');
        sphereGrad.addColorStop(1, 'rgba(220, 38, 38, 0.26)');
      } else if (isLight) {
        sphereGrad.addColorStop(0, 'rgba(255, 255, 255, 0.92)');
        sphereGrad.addColorStop(0.8, 'rgba(226, 232, 240, 0.55)');
        sphereGrad.addColorStop(1, 'rgba(148, 163, 184, 0.42)');
      } else {
        sphereGrad.addColorStop(0, 'rgba(56, 189, 248, 0.08)');
        sphereGrad.addColorStop(0.8, 'rgba(30, 58, 138, 0.12)');
        sphereGrad.addColorStop(1, 'rgba(148, 163, 184, 0.22)');
      }
      ctx.beginPath();
      if (isDome) {
        // Upper hemisphere dome silhouette (horizon ellipse + upper dome ribs)
        const cosA = Math.cos(state.camAz), sinA = Math.sin(state.camAz);
        const sinE = Math.sin(state.camEl), cosE = Math.cos(state.camEl);
        const domeRim = [];
        for (let i = 0; i <= 72; i++) {
          const ang = (i / 72) * Math.PI * 2;
          const vx = Math.cos(ang), vy = Math.sin(ang);
          domeRim.push(project3D({ x: vx, y: vy, z: 0 }, cx, cy, R));
        }
        // Trace silhouette arcs in sky dome at 8 azimuths to create crisp dome shell
        ctx.arc(cx, cy, R * 1.005, Math.PI, 0, false);
        ctx.strokeStyle = isNv ? 'rgba(220, 38, 38, 0.24)' : (isLight ? 'rgba(51, 65, 85, 0.24)' : 'rgba(148, 163, 184, 0.24)');
        ctx.lineWidth = 1.1;
        ctx.fillStyle = sphereGrad;
        ctx.fill();
        ctx.stroke();
        // Suppress unused warnings
        void cosA; void sinA; void sinE; void cosE; void domeRim;
      } else {
        ctx.arc(cx, cy, R * 1.005, 0, Math.PI * 2);
        ctx.fillStyle = sphereGrad;
        ctx.fill();
        ctx.lineWidth = 1.2;
        ctx.strokeStyle = isNv
          ? 'rgba(220, 38, 38, 0.36)'
          : (isLight ? 'rgba(51, 65, 85, 0.34)' : 'rgba(148, 163, 184, 0.34)');
        ctx.stroke();
      }

      // 2. Horizon Disc & Meridian
      if (showHorizonDisc) {
        ctx.beginPath();
        horizPts.forEach((pt, idx) => {
          const p = project3D(pt, cx, cy, R);
          if (idx === 0) ctx.moveTo(p.px, p.py);
          else ctx.lineTo(p.px, p.py);
        });
        ctx.closePath();
        const pOriginDisc = project3D({ x: 0, y: 0, z: 0 }, cx, cy, R);
        const discGrad = ctx.createRadialGradient(pOriginDisc.px, pOriginDisc.py, R * 0.04, pOriginDisc.px, pOriginDisc.py, R);
        if (isNv) {
          discGrad.addColorStop(0, 'rgba(185, 28, 28, 0.24)');
          discGrad.addColorStop(1, 'rgba(127, 29, 29, 0.14)');
        } else if (isLight) {
          discGrad.addColorStop(0, 'rgba(16, 185, 129, 0.24)');
          discGrad.addColorStop(0.65, 'rgba(2, 132, 199, 0.14)');
          discGrad.addColorStop(1, 'rgba(16, 185, 129, 0.08)');
        } else {
          discGrad.addColorStop(0, 'rgba(16, 185, 129, 0.24)');
          discGrad.addColorStop(0.65, 'rgba(14, 116, 144, 0.18)');
          discGrad.addColorStop(1, 'rgba(15, 23, 42, 0.12)');
        }
        ctx.fillStyle = discGrad;
        ctx.fill();
      }

      drawSampledCurve(ctx, [{ x: -1, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }], cx, cy, R, isLight ? 'rgba(4, 120, 87, 0.55)' : 'rgba(16, 185, 129, 0.50)', isLight ? 'rgba(4, 120, 87, 0.28)' : 'rgba(16, 185, 129, 0.25)', 1, [4, 4]);
      drawSampledCurve(ctx, [{ x: 0, y: -1, z: 0 }, { x: 0, y: 1, z: 0 }], cx, cy, R, isLight ? 'rgba(4, 120, 87, 0.55)' : 'rgba(16, 185, 129, 0.50)', isLight ? 'rgba(4, 120, 87, 0.28)' : 'rgba(16, 185, 129, 0.25)', 1, [4, 4]);
      if (showMeridianZenith) {
        drawSampledCurve(ctx, [{ x: 0, y: 0, z: isDome ? 0 : -1 }, { x: 0, y: 0, z: 1 }], cx, cy, R, isLight ? 'rgba(71, 85, 105, 0.5)' : 'rgba(148, 163, 184, 0.5)', isLight ? 'rgba(71, 85, 105, 0.25)' : 'rgba(148, 163, 184, 0.25)', 1, [3, 4]);
        drawSampledCurve(ctx, meridianPts, cx, cy, R, isLight ? 'rgba(51, 65, 85, 0.55)' : 'rgba(203, 213, 225, 0.48)', isLight ? 'rgba(71, 85, 105, 0.22)' : 'rgba(148, 163, 184, 0.18)', 1.2, [4, 4]);
      }
      drawSampledCurve(ctx, horizPts, cx, cy, R, '#10b981', isLight ? 'rgba(4, 120, 87, 0.42)' : 'rgba(16, 185, 129, 0.42)', 2.3, [5, 4]);
    }

    // 3. Celestial Equator & Poles
    const lat = state.latDeg * DEG2RAD;
    const ncp = { x: Math.cos(lat), y: 0, z: Math.sin(lat) };
    const scp = { x: -Math.cos(lat), y: 0, z: -Math.sin(lat) };

    if (showPoleAxis) {
      drawSampledCurve(ctx, [scp, ncp], cx, cy, R, 'rgba(56, 189, 248, 0.72)', 'rgba(56, 189, 248, 0.35)', 1.4, [4, 4]);
    }

    if (showCE) {
      const eqPts = [];
      for (let i = 0; i <= stepsCircle; i++) {
        const H = (i / stepsCircle) * Math.PI * 2;
        eqPts.push({
          x: -Math.sin(lat) * Math.cos(H),
          y: Math.sin(H),
          z: Math.cos(lat) * Math.cos(H)
        });
      }
      drawSampledCurve(ctx, eqPts, cx, cy, R, '#38bdf8', 'rgba(56, 189, 248, 0.3)', 1.9, [5, 4]);
    }

    // 4. Diurnal Path
    if (state.showDiurnal && !state.targetHidden) {
      const decR = state.effDecDeg * DEG2RAD;
      const diurnalPts = [];
      for (let i = 0; i <= stepsCircle; i++) {
        const H = (i / stepsCircle) * Math.PI * 2;
        diurnalPts.push({
          x: Math.sin(decR) * Math.cos(lat) - Math.cos(decR) * Math.sin(lat) * Math.cos(H),
          y: Math.cos(decR) * Math.sin(H),
          z: Math.sin(decR) * Math.sin(lat) + Math.cos(decR) * Math.cos(lat) * Math.cos(H)
        });
      }
      drawSampledCurve(ctx, diurnalPts, cx, cy, R, 'rgba(253, 224, 71, 0.52)', 'rgba(253, 224, 71, 0.18)', 1.3, [3, 4]);
    }

    // 4b. Ecliptic Circle (cached for static time/location during camera orbit)
    if (state.showEcliptic) {
      const eKey = `${stepsCircle}|${state.lstDeg.toFixed(4)}|${state.latDeg.toFixed(4)}|${state.obliquityDeg.toFixed(4)}`;
      if (eKey !== eclCacheKey || !eclCachePts) {
        const pts = [];
        for (let i = 0; i <= stepsCircle; i++) {
          const lamDeg = (i / stepsCircle) * 360;
          const eq = eclipticToEq(lamDeg, 0, state.obliquityDeg);
          const hv = eqToHorizVector(eq.raDeg, eq.decDeg, state.lstDeg, state.latDeg);
          pts.push({ x: hv.x, y: hv.y, z: hv.z });
        }
        eclCacheKey = eKey;
        eclCachePts = pts;
      }
      drawSampledCurve(ctx, eclCachePts, cx, cy, R, '#fb923c', 'rgba(251, 146, 60, 0.30)', 1.9, [5, 4]);
    }

    // 4c. Solar Analemma Figure-8 on 3D Sphere
    if (state.showAnalemma) {
      const anaPts = computeAnalemma3DPoints();
      drawSampledCurve(ctx, anaPts, cx, cy, R, '#f97316', 'rgba(249, 115, 22, 0.32)', 2.2, [2, 3]);
    }

    // 4d. Visibility Zones (Circumpolar & Never-Rise Declination Circles)
    if (state.showVisZones) {
      const absLat = Math.abs(state.latDeg);
      if (absLat > 0.5 && absLat < 89.5) {
        const decCirc = (state.latDeg >= 0 ? (90 - absLat) : -(90 - absLat)) * DEG2RAD;
        const decNever = -decCirc;
        const circPts = [];
        const neverPts = [];
        for (let i = 0; i <= stepsCircle; i++) {
          const H = (i / stepsCircle) * Math.PI * 2;
          circPts.push({
            x: Math.sin(decCirc) * Math.cos(lat) - Math.cos(decCirc) * Math.sin(lat) * Math.cos(H),
            y: Math.cos(decCirc) * Math.sin(H),
            z: Math.sin(decCirc) * Math.sin(lat) + Math.cos(decCirc) * Math.cos(lat) * Math.cos(H)
          });
          neverPts.push({
            x: Math.sin(decNever) * Math.cos(lat) - Math.cos(decNever) * Math.sin(lat) * Math.cos(H),
            y: Math.cos(decNever) * Math.sin(H),
            z: Math.sin(decNever) * Math.sin(lat) + Math.cos(decNever) * Math.cos(lat) * Math.cos(H)
          });
        }
        drawSampledCurve(ctx, circPts, cx, cy, R, '#34d399', 'rgba(52, 211, 153, 0.25)', 1.7, [4, 3]);
        drawSampledCurve(ctx, neverPts, cx, cy, R, '#fb7185', 'rgba(251, 113, 133, 0.25)', 1.6, [4, 3]);
        const cPt = circPts[Math.floor(circPts.length / 8)];
        const nPt = neverPts[Math.floor(neverPts.length * 3 / 8)];
        const pC = project3D(cPt, cx, cy, R);
        const pN = project3D(nPt, cx, cy, R);
        if ((!isDome || cPt.z >= 0) && isOnScreen(pC, w, h, 40)) {
          drawHaloLabel(ctx, `ขอบดาวค้างฟ้า (${(decCirc * RAD2DEG >= 0 ? '+' : '') + (decCirc * RAD2DEG).toFixed(1)}°)`, pC.px, pC.py - 8, '#6ee7b7', '600 10px "IBM Plex Sans Thai", sans-serif', 0.9);
        }
        if ((!isDome || nPt.z >= 0) && isOnScreen(pN, w, h, 40)) {
          drawHaloLabel(ctx, `ขอบดาวไม่ขึ้น (${(decNever * RAD2DEG >= 0 ? '+' : '') + (decNever * RAD2DEG).toFixed(1)}°)`, pN.px, pN.py + 8, '#fda4af', '600 10px "IBM Plex Sans Thai", sans-serif', 0.85);
        }
      }
    }

    // 4e. Galactic Plane (b = 0°), Galactic Center (GC) & North Galactic Pole (NGP) (cached during camera orbit)
    if (state.showGalactic) {
      const gKey = `${stepsCircle}|${state.lstDeg.toFixed(4)}|${state.latDeg.toFixed(4)}|${state.usePrecession}|${state.jd.toFixed(4)}`;
      if (gKey !== galCacheKey || !galCachePts) {
        const pts = [];
        for (let i = 0; i <= stepsCircle; i++) {
          const l = (i / stepsCircle) * 360;
          const eqJ = galacticToEqJ2000(l, 0);
          const eq = state.usePrecession ? precessJ2000ToDate(eqJ.raDeg, eqJ.decDeg, state.jd) : eqJ;
          const hv = eqToHorizVector(eq.raDeg, eq.decDeg, state.lstDeg, state.latDeg);
          pts.push({ x: hv.x, y: hv.y, z: hv.z });
        }
        const gcEqJ = galacticToEqJ2000(0, 0);
        const gcEq = state.usePrecession ? precessJ2000ToDate(gcEqJ.raDeg, gcEqJ.decDeg, state.jd) : gcEqJ;
        const gcHv = eqToHorizVector(gcEq.raDeg, gcEq.decDeg, state.lstDeg, state.latDeg);

        const ngpEq = state.usePrecession ? precessJ2000ToDate(NGP_RA_DEG, NGP_DEC_DEG, state.jd) : { raDeg: NGP_RA_DEG, decDeg: NGP_DEC_DEG };
        const ngpHv = eqToHorizVector(ngpEq.raDeg, ngpEq.decDeg, state.lstDeg, state.latDeg);

        galCacheKey = gKey;
        galCachePts = pts;
        galCacheGC = { x: gcHv.x, y: gcHv.y, z: gcHv.z };
        galCacheNGP = { x: ngpHv.x, y: ngpHv.y, z: ngpHv.z };
      }

      drawSampledCurve(ctx, galCachePts, cx, cy, R, '#c084fc', 'rgba(192, 132, 252, 0.28)', 1.7, [5, 4]);

      const pGC = project3D(galCacheGC, cx, cy, R);
      if ((!isDome || galCacheGC.z >= 0) && isOnScreen(pGC, w, h, 36)) {
        ctx.globalAlpha = (isInside || pGC.depth >= -0.05) ? 1.0 : 0.40;
        ctx.beginPath();
        ctx.arc(pGC.px, pGC.py, 4.0, 0, Math.PI * 2);
        ctx.fillStyle = '#e879f9';
        ctx.fill();
        ctx.globalAlpha = 1.0;
        drawHaloLabel(ctx, 'GC (ใจกลางดาราจักร)', pGC.px, pGC.py - 11, '#f0abfc', '600 10px "IBM Plex Sans Thai", sans-serif', (isInside || pGC.depth >= -0.05) ? 0.92 : 0.45);
      }

      const pNGP = project3D(galCacheNGP, cx, cy, R);
      if ((!isDome || galCacheNGP.z >= 0) && isOnScreen(pNGP, w, h, 36)) {
        ctx.globalAlpha = (isInside || pNGP.depth >= -0.05) ? 1.0 : 0.40;
        ctx.beginPath();
        ctx.arc(pNGP.px, pNGP.py, 3.4, 0, Math.PI * 2);
        ctx.fillStyle = '#c084fc';
        ctx.fill();
        ctx.globalAlpha = 1.0;
        drawHaloLabel(ctx, 'NGP', pNGP.px, pNGP.py - 11, '#d8b4fe', '700 10.5px "IBM Plex Sans Thai", sans-serif', (isInside || pNGP.depth >= -0.05) ? 0.92 : 0.45);
      }
    }

    // 4f. Angular Separation Great-Circle Arc (A -> B)
    if (state.showSepArc3D) {
      const objA = getObjectLiveCoords(state.sepObjA);
      const objB = getObjectLiveCoords(state.sepObjB);
      const sepPts = slerpPoints(objA.vec, objB.vec, 32);
      drawSampledCurve(ctx, sepPts, cx, cy, R, '#f472b6', 'rgba(244, 114, 182, 0.4)', 2.6, [3, 3]);
      const sepRes = computeAngularSeparation(objA.raDeg, objA.decDeg, objB.raDeg, objB.decDeg);
      const sepMidVec = sepPts[Math.floor(sepPts.length / 2)];
      const midPt = project3D(sepMidVec, cx, cy, R);
      if ((!isDome || sepMidVec.z >= 0) && isOnScreen(midPt, w, h, 36)) {
        drawLabelPill(ctx, `θ = ${sepRes.sepDeg.toFixed(1)}°`, midPt.px, midPt.py, '#fbcfe8', 0.86);
      }
    }

    // 5. Equatorial Arcs (HA / Dec)
    const star = state.starVec;
    if (state.showEqArcs && !state.targetHidden) {
      const Hrad = state.haDeg * DEG2RAD;
      const haSteps = Math.max(12, Math.round(state.haDeg / 4));
      const haPts = [];
      for (let i = 0; i <= haSteps; i++) {
        const hStep = (i / haSteps) * Hrad;
        haPts.push({
          x: -Math.sin(lat) * Math.cos(hStep),
          y: Math.sin(hStep),
          z: Math.cos(lat) * Math.cos(hStep)
        });
      }
      drawSampledCurve(ctx, haPts, cx, cy, R, '#c084fc', 'rgba(192, 132, 252, 0.45)', 2.5, [3, 3]);

      const decSteps = 24;
      const decPts = [];
      const decRad = state.effDecDeg * DEG2RAD;
      for (let i = 0; i <= decSteps; i++) {
        const dStep = (i / decSteps) * decRad;
        decPts.push({
          x: Math.sin(dStep) * Math.cos(lat) - Math.cos(dStep) * Math.sin(lat) * Math.cos(Hrad),
          y: Math.cos(dStep) * Math.sin(Hrad),
          z: Math.sin(dStep) * Math.sin(lat) + Math.cos(dStep) * Math.cos(lat) * Math.cos(Hrad)
        });
      }
      drawSampledCurve(ctx, decPts, cx, cy, R, '#e879f9', 'rgba(232, 121, 249, 0.45)', 2.5, [3, 3]);
    }

    if (state.showEqArcs || state.showEcliptic) {
      const lstRad = state.lstDeg * DEG2RAD;
      const ariesVec = {
        x: -Math.sin(lat) * Math.cos(lstRad),
        y: Math.sin(lstRad),
        z: Math.cos(lat) * Math.cos(lstRad)
      };
      const pAries = project3D(ariesVec, cx, cy, R);
      if ((!isDome || ariesVec.z >= 0) && isOnScreen(pAries, w, h, 30)) {
        ctx.beginPath();
        ctx.arc(pAries.px, pAries.py, 3.2, 0, Math.PI * 2);
        ctx.fillStyle = '#38bdf8';
        ctx.fill();
        if (isInside || pAries.depth >= -0.1) {
          drawHaloLabel(ctx, 'γ 0ʰ', pAries.px, pAries.py - 11, '#7dd3fc', '600 10px monospace', 0.9);
        }
      }
    }

    // 6. Horizontal Arcs (Az / Alt & Zenith Distance z = 90° - Alt up to Z)
    if (state.showHorizArcs && !state.targetHidden && (!isDome || star.z >= 0)) {
      const azRad = state.azDeg * DEG2RAD;
      const horizFoot = { x: Math.cos(azRad), y: -Math.sin(azRad), z: 0 };
      const azSteps = Math.max(12, Math.round(state.azDeg / 4));
      const azPts = [];
      for (let i = 0; i <= azSteps; i++) {
        const aStep = (i / azSteps) * azRad;
        azPts.push({ x: Math.cos(aStep), y: -Math.sin(aStep), z: 0 });
      }
      drawSampledCurve(ctx, azPts, cx, cy, R, '#f59e0b', 'rgba(245, 158, 11, 0.5)', 3.0, [3, 3]);

      const zdPts = sampleVerticalCircleToZenith(state.azDeg, state.altGeomDeg, 28);
      if (state.showSphTriangle) {
        drawSampledCurve(ctx, zdPts, cx, cy, R, 'rgba(167, 139, 250, 0.45)', 'rgba(167, 139, 250, 0.25)', 1.5, [3, 3]);
      } else {
        drawSampledCurve(ctx, zdPts, cx, cy, R, '#a78bfa', 'rgba(167, 139, 250, 0.45)', 2.4, [4, 4]);
      }

      const altPts = slerpPoints(horizFoot, star, 28);
      drawSampledCurve(ctx, altPts, cx, cy, R, '#fbbf24', 'rgba(251, 191, 36, 0.5)', 3.0, [3, 3]);

      const dispAlt = state.useRefraction ? state.altDeg : state.altGeomDeg;
      if ((!isDome || dispAlt >= 0) && Math.abs(dispAlt) >= 12) {
        const pAltMid = project3D(altPts[Math.floor(altPts.length / 2)], cx, cy, R);
        if (isOnScreen(pAltMid, w, h, 36)) {
          const altSign = dispAlt >= 0 ? '+' : '';
          drawHaloLabel(ctx, `Alt ${altSign}${dispAlt.toFixed(1)}°`, pAltMid.px, pAltMid.py, '#fde68a', '600 10px "IBM Plex Sans Thai", sans-serif', 0.9);
        }
      }

      const zDeg = 90 - dispAlt;
      if (!state.showSphTriangle && zDeg >= 12) {
        const labelVec = state.altGeomDeg >= 0
          ? zdPts[Math.floor(zdPts.length / 2)]
          : sampleVerticalCircleToZenith(state.azDeg, 0, 16)[8];
        const pZdMid = project3D(labelVec, cx, cy, R);
        if (isOnScreen(pZdMid, w, h, 36)) {
          const zPrefix = state.useRefraction ? 'z' : 'z₀';
          drawHaloLabel(ctx, `${zPrefix} ${zDeg.toFixed(1)}°`, pZdMid.px, pZdMid.py, '#c4b5fd', '600 10px "IBM Plex Sans Thai", sans-serif', 0.92);
        }
      }
    }

    // 6b. Dynamic Spherical Triangle (P-Z-X) & Hour Angle Wedge (Elevated Pole for N/S Hemispheres)
    if (state.showSphTriangle && !state.targetHidden) {
      const zenith = { x: 0, y: 0, z: 1 };
      const isSouthHem = state.latDeg < 0;
      const pole = isSouthHem ? scp : ncp;
      const absLat = Math.abs(state.latDeg);
      // Sample PZ directly along the local N-S meridian so lat = -90° never diverges East
      const arcPZ = [];
      for (let i = 0; i <= 28; i++) {
        const a = (absLat + (i / 28) * (90 - absLat)) * DEG2RAD;
        arcPZ.push({ x: (isSouthHem ? -1 : 1) * Math.cos(a), y: 0, z: Math.sin(a) });
      }
      const arcZX = slerpPoints(zenith, star, 28);
      const arcXP = slerpPoints(star, pole, 28);

      const poly3D = [...arcPZ, ...arcZX.slice(1), ...arcXP.slice(1)];
      const polyProj = poly3D.map((pt) => project3D(pt, cx, cy, R));
      if (polyProj.every((p) => p.visible)) {
        ctx.beginPath();
        polyProj.forEach((p, idx) => {
          if (idx === 0) ctx.moveTo(p.px, p.py);
          else ctx.lineTo(p.px, p.py);
        });
        ctx.closePath();
        ctx.fillStyle = 'rgba(45, 212, 191, 0.14)';
        ctx.fill();
      }

      drawSampledCurve(ctx, arcPZ, cx, cy, R, '#2dd4bf', 'rgba(45, 212, 191, 0.42)', 2.5, [4, 3]);
      drawSampledCurve(ctx, arcXP, cx, cy, R, '#e879f9', 'rgba(232, 121, 249, 0.42)', 2.5, [4, 3]);
      drawSampledCurve(ctx, arcZX, cx, cy, R, '#fde047', 'rgba(253, 224, 71, 0.45)', 2.9, [4, 3]);

      const sidePZDeg = 90 - absLat;
      const sidePXDeg = isSouthHem ? (90 + state.effDecDeg) : (90 - state.effDecDeg);
      const signedHaDeg = state.haDeg <= 180 ? state.haDeg : state.haDeg - 360;
      const haParts = degToHmsParts(state.haDeg);

      if (sidePZDeg > 5 && sidePXDeg > 5) {
        const rhoDeg = Math.min(18, Math.max(8, Math.min(sidePZDeg, sidePXDeg) * 0.3));
        const decWedge = (isSouthHem ? -(90 - rhoDeg) : (90 - rhoDeg)) * DEG2RAD;
        const wedgeSteps = Math.max(10, Math.round(Math.abs(signedHaDeg) / 5));
        const wedgePts = [];
        for (let i = 0; i <= wedgeSteps; i++) {
          const hStep = (i / wedgeSteps) * (signedHaDeg * DEG2RAD);
          wedgePts.push({
            x: Math.sin(decWedge) * Math.cos(lat) - Math.cos(decWedge) * Math.sin(lat) * Math.cos(hStep),
            y: Math.cos(decWedge) * Math.sin(hStep),
            z: Math.sin(decWedge) * Math.sin(lat) + Math.cos(decWedge) * Math.cos(lat) * Math.cos(hStep)
          });
        }

        const pPole = project3D(pole, cx, cy, R);
        const wedgeProj = wedgePts.map((pt) => project3D(pt, cx, cy, R));
        if (pPole.visible && wedgeProj.every((pw) => pw.visible)) {
          ctx.beginPath();
          ctx.moveTo(pPole.px, pPole.py);
          wedgeProj.forEach((pw) => ctx.lineTo(pw.px, pw.py));
          ctx.closePath();
          ctx.fillStyle = 'rgba(56, 189, 248, 0.25)';
          ctx.fill();
        }

        drawSampledCurve(ctx, wedgePts, cx, cy, R, '#38bdf8', 'rgba(56, 189, 248, 0.45)', 2.2, [2, 2]);

        const midH = 0.5 * (signedHaDeg * DEG2RAD);
        const rhoLbl = Math.min(26, rhoDeg * 1.45);
        const decLabel = (isSouthHem ? -(90 - rhoLbl) : (90 - rhoLbl)) * DEG2RAD;
        const haLabelVec = {
          x: Math.sin(decLabel) * Math.cos(lat) - Math.cos(decLabel) * Math.sin(lat) * Math.cos(midH),
          y: Math.cos(decLabel) * Math.sin(midH),
          z: Math.sin(decLabel) * Math.sin(lat) + Math.cos(decLabel) * Math.cos(lat) * Math.cos(midH)
        };
        const pHaLbl = project3D(haLabelVec, cx, cy, R);
        if (isOnScreen(pHaLbl, w, h, 40)) {
          drawLabelPill(ctx, `HA ${pad2(haParts.h)}ʰ ${pad2(haParts.m)}ᵐ (${state.haDeg.toFixed(0)}°)`, pHaLbl.px, pHaLbl.py, '#7dd3fc', 0.86);
        }
      }

      if (sidePZDeg > 8) {
        const mPZ = project3D(arcPZ[Math.floor(arcPZ.length / 2)], cx, cy, R);
        const pzTag = isSouthHem ? `PZ(SCP) ${sidePZDeg.toFixed(1)}°` : `PZ ${sidePZDeg.toFixed(1)}°`;
        if (isOnScreen(mPZ, w, h, 36)) drawLabelPill(ctx, pzTag, mPZ.px, mPZ.py, '#5eead4', 0.82);
      }
      if (sidePXDeg > 8) {
        const mPX = project3D(arcXP[Math.floor(arcXP.length / 2)], cx, cy, R);
        if (isOnScreen(mPX, w, h, 36)) drawLabelPill(ctx, `PX ${sidePXDeg.toFixed(1)}°`, mPX.px, mPX.py, '#f0abfc', 0.82);
      }
      const sideZXDeg = 90 - state.altGeomDeg;
      if (sideZXDeg > 8) {
        const mZX = project3D(arcZX[Math.floor(arcZX.length / 2)], cx, cy, R);
        if (isOnScreen(mZX, w, h, 36)) drawLabelPill(ctx, `ZX ${sideZXDeg.toFixed(1)}°`, mZX.px, mZX.py, '#fde047', 0.86);
      }
    }

    // 7. Observer Center & Cardinal Markers
    const pStar = project3D(star, cx, cy, R);
    if (!isInside) {
      const pOrigin = project3D({ x: 0, y: 0, z: 0 }, cx, cy, R);
      if (!state.targetHidden && (!isDome || star.z >= 0)) {
        ctx.beginPath();
        ctx.moveTo(pOrigin.px, pOrigin.py);
        ctx.lineTo(pStar.px, pStar.py);
        ctx.strokeStyle = state.altDeg >= 0 ? 'rgba(253, 224, 71, 0.8)' : 'rgba(248, 113, 113, 0.65)';
        ctx.lineWidth = 1.8;
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(pOrigin.px, pOrigin.py, 4, 0, Math.PI * 2);
      ctx.fillStyle = '#e2e8f0';
      ctx.fill();
    }

    const s45 = Math.SQRT1_2;
    const markers = isInside
      ? [
          { v: { x: 1, y: 0, z: 0 }, text: 'N', color: '#34d399', bold: true },
          { v: { x: s45, y: -s45, z: 0 }, text: 'NE', color: '#6ee7b7', bold: false },
          { v: { x: 0, y: -1, z: 0 }, text: 'E', color: '#6ee7b7', bold: true },
          { v: { x: -s45, y: -s45, z: 0 }, text: 'SE', color: '#6ee7b7', bold: false },
          { v: { x: -1, y: 0, z: 0 }, text: 'S', color: '#6ee7b7', bold: true },
          { v: { x: -s45, y: s45, z: 0 }, text: 'SW', color: '#6ee7b7', bold: false },
          { v: { x: 0, y: 1, z: 0 }, text: 'W', color: '#6ee7b7', bold: true },
          { v: { x: s45, y: s45, z: 0 }, text: 'NW', color: '#6ee7b7', bold: false },
          { v: { x: 0, y: 0, z: 1 }, text: 'Z', color: '#f8fafc', bold: true },
          { v: { x: 0, y: 0, z: -1 }, text: 'Na', color: '#94a3b8', bold: false },
          { v: ncp, text: 'NCP', color: '#38bdf8', bold: true },
          { v: scp, text: 'SCP', color: '#7dd3fc', bold: false }
        ]
      : [
          { v: { x: 1, y: 0, z: 0 }, text: 'N', color: '#34d399', bold: true },
          { v: { x: 0, y: -1, z: 0 }, text: 'E', color: '#6ee7b7', bold: false },
          { v: { x: -1, y: 0, z: 0 }, text: 'S', color: '#6ee7b7', bold: false },
          { v: { x: 0, y: 1, z: 0 }, text: 'W', color: '#6ee7b7', bold: false },
          { v: { x: 0, y: 0, z: 1 }, text: 'Z', color: '#f8fafc', bold: true },
          { v: { x: 0, y: 0, z: -1 }, text: 'Na', color: '#94a3b8', bold: false },
          { v: ncp, text: 'NCP', color: '#38bdf8', bold: true },
          { v: scp, text: 'SCP', color: '#7dd3fc', bold: false }
        ];

    markers.forEach((m) => {
      if (m.text === 'Z' || m.text === 'Na') {
        if (!showMeridianZenith) return;
      }
      if (m.text === 'NCP' || m.text === 'SCP') {
        if (!showPoleAxis) return;
      }
      if (isDome && m.v.z < 0) return;
      const p = project3D(m.v, cx, cy, R);
      if (!isOnScreen(p, w, h, 36)) return;
      const depthAlpha = isInside ? 1.0 : (p.depth >= -0.05 ? 1.0 : 0.40);
      ctx.globalAlpha = depthAlpha;
      ctx.beginPath();
      ctx.arc(p.px, p.py, 3.0, 0, Math.PI * 2);
      ctx.fillStyle = m.color;
      ctx.fill();
      ctx.globalAlpha = 1.0;
      const offsetY = m.v.z >= 0 ? -12 : 12;
      drawHaloLabel(
        ctx,
        m.text,
        p.px,
        p.py + offsetY,
        m.color,
        m.bold ? '700 12px "IBM Plex Sans Thai", sans-serif' : '600 10.5px "IBM Plex Sans Thai", sans-serif',
        isInside ? 0.96 : (p.depth >= -0.05 ? 0.96 : 0.45)
      );
    });

    // 7a. Featured 3D Constellations (cached vectors/arcs + deduplicated against showAllStars)
    const drawnConstBuiltinIds = new Set();
    if (state.show3DConstellations && state.selected3DConstellations && state.selected3DConstellations.size > 0 && CONSTELLATIONS.length > 0) {
      const selNames = Array.from(state.selected3DConstellations).sort();
      const cKey = `${state.lstDeg.toFixed(4)}|${state.latDeg.toFixed(4)}|${state.usePrecession}|${Math.floor(state.jd)}|${selNames.join(',')}`;
      if (cKey !== const3DCacheKey || !const3DCacheData) {
        const cachedList = [];
        CONSTELLATIONS.forEach((con) => {
          if (!state.selected3DConstellations.has(con.name)) return;
          const starVecMap = {};
          const keySet = new Set(con.stars || []);
          (con.lines || []).forEach(([k1, k2]) => { keySet.add(k1); keySet.add(k2); });

          let centX = 0, centY = 0, centZ = 0, centCount = 0;
          keySet.forEach((key) => {
            const st = SKY_STARS[key];
            if (!st) return;
            const eq = state.usePrecession ? precessJ2000ToDate(st.ra, st.dec, state.jd) : { raDeg: st.ra, decDeg: st.dec };
            const hv = eqToHorizVector(eq.raDeg, eq.decDeg, state.lstDeg, state.latDeg);
            const vec = { x: hv.x, y: hv.y, z: hv.z };
            starVecMap[key] = { key, st, vec, altDeg: hv.altDeg };
            centX += vec.x; centY += vec.y; centZ += vec.z; centCount++;
          });

          const lineArcs = [];
          (con.lines || []).forEach(([k1, k2]) => {
            const s1 = starVecMap[k1];
            const s2 = starVecMap[k2];
            if (!s1 || !s2) return;
            lineArcs.push({
              arc: slerpPoints(s1.vec, s2.vec, 6),
              bothAbove: s1.altDeg >= -1 && s2.altDeg >= -1,
              oneAbove: s1.altDeg >= -1 || s2.altDeg >= -1
            });
          });

          let centVec = null;
          if (centCount > 0) {
            const norm = Math.hypot(centX, centY, centZ) || 1;
            centVec = { x: centX / norm, y: centY / norm, z: centZ / norm };
          }
          cachedList.push({
            con,
            label: formatConstLabel(con.name),
            stars: Object.values(starVecMap),
            lineArcs,
            centVec
          });
        });
        const3DCacheKey = cKey;
        const3DCacheData = cachedList;
      }

      const activeTargetLower = (!state.targetHidden && state.convDir === 'eq2horiz') ? getTargetDisplayName().toLowerCase() : '';
      const activeBuiltinId = (!state.targetHidden && state.convDir === 'eq2horiz') ? state.selectedStarId : '';

      const3DCacheData.forEach((entry) => {
        if (state.show3DConstLines) {
          entry.lineArcs.forEach(({ arc, bothAbove, oneAbove }) => {
            if (bothAbove) {
              drawSampledCurve(ctx, arc, cx, cy, R, 'rgba(147, 197, 253, 0.85)', 'rgba(147, 197, 253, 0.28)', 1.5, [4, 4]);
            } else if (oneAbove) {
              drawSampledCurve(ctx, arc, cx, cy, R, 'rgba(147, 197, 253, 0.45)', 'rgba(148, 163, 184, 0.20)', 1.25, [3, 3]);
            } else {
              drawSampledCurve(ctx, arc, cx, cy, R, 'rgba(148, 163, 184, 0.26)', 'rgba(148, 163, 184, 0.14)', 1.05, [3, 3]);
            }
          });
        }

        entry.stars.forEach(({ key, st, vec, altDeg }) => {
          if (isDome && vec.z < 0) return;
          const mappedId = BUILTIN_BY_SKYKEY[key];
          if (mappedId) drawnConstBuiltinIds.add(mappedId);
          const proj = project3D(vec, cx, cy, R);
          if (!isOnScreen(proj, w, h, 24)) return;
          const above = altDeg >= 0;
          if (isInside || proj.depth >= -0.15) {
            last3DHitItems.push({ kind: 'skyStar', key, conName: entry.con.name, px: proj.px, py: proj.py });
          }
          const alpha = isInside ? (above ? 0.95 : 0.34) : (proj.depth >= -0.05 ? (above ? 0.94 : 0.38) : (above ? 0.34 : 0.15));
          const rad = clamp(3.6 - (st.mag ?? 2.5) * 0.42, 1.5, 4.0);
          ctx.beginPath();
          ctx.arc(proj.px, proj.py, rad, 0, Math.PI * 2);
          ctx.fillStyle = above ? `rgba(248, 250, 252, ${alpha})` : `rgba(148, 163, 184, ${alpha})`;
          ctx.fill();

          if (state.show3DConstStarNames && st.name && mappedId !== activeBuiltinId && (above || isInside) && (isInside || proj.depth >= 0.0)) {
            if (!activeTargetLower || !activeTargetLower.includes(st.name.toLowerCase())) {
              drawHaloLabel(ctx, st.name, proj.px, proj.py - (rad + 7), above ? '#e2e8f0' : '#94a3b8', '500 9.5px "IBM Plex Sans Thai", sans-serif', above ? 0.84 : 0.45);
            }
          }
        });

        if (state.show3DConstNames && entry.centVec && (!isDome || entry.centVec.z >= 0)) {
          const pCent = project3D(entry.centVec, cx, cy, R);
          if (isOnScreen(pCent, w, h, 48) && (isInside || pCent.depth >= -0.05)) {
            const centAbove = entry.centVec.z >= -0.05;
            drawHaloLabel(ctx, entry.label, pCent.px, pCent.py, centAbove ? '#93c5fd' : '#94a3b8', '700 10.5px "IBM Plex Sans Thai", sans-serif', centAbove ? 0.92 : 0.50);
          }
        }
      });
    }

    // 7b. Multi-Star Sky View (all 13 J2000 bright stars simultaneously)
    if (state.showAllStars) {
      state.allStarsPos.forEach((st) => {
        if (!state.targetHidden && state.convDir === 'eq2horiz' && st.id === state.selectedStarId) return;
        if (drawnConstBuiltinIds.has(st.id)) return;
        if (isDome && st.vec.z < 0) return;
        const ps = project3D(st.vec, cx, cy, R);
        if (!isOnScreen(ps, w, h, 28)) return;
        const above = st.altDeg >= 0;
        if (isInside || ps.depth >= -0.15) {
          last3DHitItems.push({ kind: 'preset', id: st.id, px: ps.px, py: ps.py });
        }
        const alpha = isInside ? (above ? 0.92 : 0.38) : (ps.depth >= -0.05 ? (above ? 0.9 : 0.4) : (above ? 0.35 : 0.16));
        ctx.beginPath();
        ctx.arc(ps.px, ps.py, above ? 2.8 : 2.0, 0, Math.PI * 2);
        ctx.fillStyle = above ? `rgba(224, 242, 254, ${alpha})` : `rgba(148, 163, 184, ${alpha})`;
        ctx.fill();
        if (above && (isInside || ps.depth >= 0.0)) {
          drawHaloLabel(ctx, st.shortName, ps.px, ps.py - 10, '#bae6fd', '500 10px "IBM Plex Sans Thai", sans-serif', Math.min(0.85, alpha));
        }
      });
    }

    // 7c. 5 Naked-Eye Planets along the Ecliptic
    if (state.showPlanets) {
      state.planets.forEach((pl) => {
        if (!state.targetHidden && state.convDir === 'eq2horiz' && pl.id === state.selectedStarId) return;
        if (isDome && pl.vec.z < 0) return;
        const pp = project3D(pl.vec, cx, cy, R);
        if (!isOnScreen(pp, w, h, 28)) return;
        const above = pl.altDeg >= 0;
        if (isInside || pp.depth >= -0.15) {
          last3DHitItems.push({ kind: 'preset', id: pl.id, px: pp.px, py: pp.py });
        }
        ctx.beginPath();
        ctx.arc(pp.px, pp.py, above ? 4.2 : 3.0, 0, Math.PI * 2);
        ctx.fillStyle = pl.color;
        ctx.globalAlpha = above ? 0.95 : 0.4;
        ctx.fill();
        ctx.lineWidth = 1.2;
        ctx.strokeStyle = '#0f172a';
        ctx.stroke();
        ctx.globalAlpha = 1.0;
        if (above && (isInside || pp.depth >= -0.1)) {
          drawHaloLabel(ctx, `${pl.sym} ${pl.shortName}`, pp.px, pp.py - 12, pl.color, '600 10.5px "IBM Plex Sans Thai", sans-serif', 0.92);
        }
      });
    }

    const isSunTarget = !state.targetHidden && state.convDir === 'eq2horiz' && state.selectedStarId === 'sun';
    const isMoonTarget = !state.targetHidden && state.convDir === 'eq2horiz' && state.selectedStarId === 'moon';

    // 8a. Moon Marker on Sphere
    const pMoon = project3D(state.moonVec, cx, cy, R);
    if (showSunMoon && (!isDome || state.moonVec.z >= 0) && isOnScreen(pMoon, w, h, 30)) {
      last3DHitItems.push({ kind: 'preset', id: 'moon', px: pMoon.px, py: pMoon.py });
      const moonDepthAlpha = (isInside || pMoon.depth >= -0.05) ? 1.0 : 0.40;
      ctx.globalAlpha = moonDepthAlpha;
      const moonGlow = ctx.createRadialGradient(pMoon.px, pMoon.py, 1, pMoon.px, pMoon.py, 13);
      moonGlow.addColorStop(0, '#f8fafc');
      moonGlow.addColorStop(0.5, 'rgba(196, 181, 253, 0.42)');
      moonGlow.addColorStop(1, 'rgba(196, 181, 253, 0)');
      ctx.beginPath();
      ctx.arc(pMoon.px, pMoon.py, 13, 0, Math.PI * 2);
      ctx.fillStyle = moonGlow;
      ctx.fill();

      ctx.beginPath();
      ctx.arc(pMoon.px, pMoon.py, 4.8, 0, Math.PI * 2);
      ctx.fillStyle = '#e2e8f0';
      ctx.fill();
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = '#a78bfa';
      ctx.stroke();
      ctx.globalAlpha = 1.0;

      if (!isMoonTarget) {
        drawHaloLabel(ctx, '☾', pMoon.px, pMoon.py + 13, '#ddd6fe', '600 11px sans-serif', (isInside || pMoon.depth >= -0.05) ? 0.9 : 0.42);
      }
    }

    // 8b. Sun Marker on Sphere
    const pSun = project3D(state.sunVec, cx, cy, R);
    if (showSunMoon && (!isDome || state.sunVec.z >= 0) && isOnScreen(pSun, w, h, 30)) {
      last3DHitItems.push({ kind: 'preset', id: 'sun', px: pSun.px, py: pSun.py });
      const sunDepthAlpha = (isInside || pSun.depth >= -0.05) ? 1.0 : 0.40;
      ctx.globalAlpha = sunDepthAlpha;
      const sunGlow = ctx.createRadialGradient(pSun.px, pSun.py, 1, pSun.px, pSun.py, 16);
      sunGlow.addColorStop(0, state.sunAltDeg >= 0 ? '#fef08a' : '#fdba74');
      sunGlow.addColorStop(0.45, state.sunAltDeg >= 0 ? 'rgba(251, 146, 60, 0.52)' : 'rgba(234, 88, 12, 0.32)');
      sunGlow.addColorStop(1, 'rgba(251, 146, 60, 0)');
      ctx.beginPath();
      ctx.arc(pSun.px, pSun.py, 16, 0, Math.PI * 2);
      ctx.fillStyle = sunGlow;
      ctx.fill();

      ctx.beginPath();
      ctx.arc(pSun.px, pSun.py, 5.8, 0, Math.PI * 2);
      ctx.fillStyle = state.sunAltDeg >= 0 ? '#fef08a' : '#fed7aa';
      ctx.fill();
      ctx.lineWidth = 2.0;
      ctx.strokeStyle = '#f97316';
      ctx.stroke();
      ctx.globalAlpha = 1.0;

      if (!isSunTarget) {
        drawHaloLabel(ctx, '☉', pSun.px, pSun.py + 14, '#fdba74', '600 11px sans-serif', (isInside || pSun.depth >= -0.05) ? 0.95 : 0.42);
      }
    }

    // 9. Target Object Marker & Label
    if (!state.targetHidden && (!isDome || star.z >= 0) && isOnScreen(pStar, w, h, 36)) {
      const starColor = state.altDeg >= 0 ? '#fde047' : '#f87171';
      if (!isSunTarget && !isMoonTarget) {
        const starGlow = ctx.createRadialGradient(pStar.px, pStar.py, 1, pStar.px, pStar.py, 16);
        starGlow.addColorStop(0, starColor);
        starGlow.addColorStop(0.45, state.altDeg >= 0 ? 'rgba(250, 204, 21, 0.45)' : 'rgba(248, 113, 113, 0.4)');
        starGlow.addColorStop(1, 'rgba(250, 204, 21, 0)');
        ctx.beginPath();
        ctx.arc(pStar.px, pStar.py, 16, 0, Math.PI * 2);
        ctx.fillStyle = starGlow;
        ctx.fill();

        ctx.beginPath();
        ctx.arc(pStar.px, pStar.py, 5.5, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = starColor;
        ctx.stroke();
      }

      const shortNameOnly = getTargetDisplayName();
      const targetSym = isSunTarget ? '☉' : (isMoonTarget ? '☾' : '★');
      if (state.coordPos === 'sphere') {
        drawLabelPill(
          ctx,
          `${targetSym} ${shortNameOnly} • Az ${state.azDeg.toFixed(1)}° | Alt ${state.altDeg >= 0 ? '+' : ''}${state.altDeg.toFixed(1)}°`,
          pStar.px,
          pStar.py - 21,
          starColor,
          0.88
        );
      } else {
        drawLabelPill(ctx, `${targetSym} ${shortNameOnly}`, pStar.px, pStar.py - 19, starColor, 0.82);
      }
    } else if (!state.targetHidden && isInside && (!isDome || star.z >= 0)) {
      // Off-screen target pointer chevron along viewport edge in Inside-Out View
      const cosAz = Math.cos(state.insideAz), sinAz = Math.sin(state.insideAz);
      const cosAlt = Math.cos(state.insideAlt), sinAlt = Math.sin(state.insideAlt);
      const dr = -sinAz * star.x - cosAz * star.y;
      const du = (-sinAlt * cosAz) * star.x + (sinAlt * sinAz) * star.y + cosAlt * star.z;
      const dirLen = Math.hypot(dr, du) || 1;
      const vx = dr / dirLen;
      const vy = -du / dirLen;
      const padX = Math.max(46, w * 0.5 - 64);
      const padY = Math.max(24, h * 0.5 - 24);
      const tEdge = Math.min(
        Math.abs(vx) > 1e-4 ? padX / Math.abs(vx) : 1e6,
        Math.abs(vy) > 1e-4 ? padY / Math.abs(vy) : 1e6
      );
      const ptrX = cx + vx * tEdge;
      const ptrY = cy + vy * tEdge;
      const angDeg = Math.atan2(vy, vx) * RAD2DEG;
      const arrow = (angDeg > -45 && angDeg <= 45) ? '→'
        : (angDeg > 45 && angDeg <= 135) ? '↓'
        : (angDeg > -135 && angDeg <= -45) ? '↑' : '←';
      const starColor = state.altDeg >= 0 ? '#fde047' : '#fca5a5';
      const sym = isSunTarget ? '☉' : (isMoonTarget ? '☾' : '★');
      drawLabelPill(ctx, `${arrow} ${sym} ${getTargetDisplayName()}`, ptrX, ptrY, starColor, 0.88);
    }

    // Final safety pass: in Night-Vision mode, force canvas output through red-only luminance
    ctx.restore();
    if (isNv && canvas.width > 0 && canvas.height > 0) {
      ctx.save();
      ctx.globalCompositeOperation = 'source-atop';
      // Ensure no stray non-red colors remain on any radial glow or star fill
      const prevFilter = ctx.filter;
      ctx.restore();
      const tmp = document.createElement('canvas');
      tmp.width = canvas.width;
      tmp.height = canvas.height;
      tmp.getContext('2d').drawImage(canvas, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.save();
      ctx.filter = 'url(#nightVisionFilter)';
      ctx.drawImage(tmp, 0, 0);
      ctx.restore();
      void prevFilter;
    }
  }


    return {
      drawCelestialSphere,
      computeAnalemma3DPoints,
      drawLabelPill,
      drawHaloLabel,
      getLast3DHitItems: () => last3DHitItems
    };
  }

  const api = { createRenderer };
  root.SphericalSphere3D = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
