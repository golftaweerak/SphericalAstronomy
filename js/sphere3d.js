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
    let insideSkyCacheKey = '';
    let insideSkyCacheData = null;
    let curInsideFocal = 260;

    // One-time precomputed Hipparcos mag <= 6.0 Float32Array (stride 5: ex, ey, ez, mag, bv)
    const bvToRgbCss = (bv) => {
      if (bv < -0.1) return '#bcd6ff';
      if (bv < 0.15) return '#dbe9ff';
      if (bv < 0.40) return '#f2f6ff';
      if (bv < 0.65) return '#fff7e6';
      if (bv < 0.95) return '#ffe8c2';
      if (bv < 1.30) return '#ffd19c';
      return '#ffb27a';
    };
    const mag6Raw = root.SphericalStarsMag6;
    let mag6Buf = null;
    let mag6Colors = null;
    if (mag6Raw && Array.isArray(mag6Raw.data) && mag6Raw.count > 0) {
      const cnt = mag6Raw.count;
      mag6Buf = new Float32Array(cnt * 5);
      mag6Colors = new Array(cnt);
      const d = mag6Raw.data;
      for (let i = 0; i < cnt; i++) {
        const raR = (d[i * 4] * 0.01) * DEG2RAD;
        const decR = (d[i * 4 + 1] * 0.01) * DEG2RAD;
        const mag = d[i * 4 + 2] * 0.01;
        const bv = d[i * 4 + 3] * 0.01;
        const cd = Math.cos(decR);
        mag6Buf[i * 5] = cd * Math.cos(raR);
        mag6Buf[i * 5 + 1] = cd * Math.sin(raR);
        mag6Buf[i * 5 + 2] = Math.sin(decR);
        mag6Buf[i * 5 + 3] = mag;
        mag6Buf[i * 5 + 4] = bv;
        mag6Colors[i] = bvToRgbCss(bv);
      }
    }

    const buildEqToHorizMatrix = (lstDeg, latDeg, usePrec, jd) => {
      const lstR = lstDeg * DEG2RAD;
      const latR = latDeg * DEG2RAD;
      const cL = Math.cos(lstR), sL = Math.sin(lstR);
      const cP = Math.cos(latR), sP = Math.sin(latR);
      // Base J2000/Date eq -> horiz matrix (matches eqToHorizVector: +X=N, +Y=W, +Z=Z)
      const h00 = -sP * cL, h01 = -sP * sL, h02 = cP;
      const h10 = sL,       h11 = -cL,      h12 = 0;
      const h20 = cP * cL,  h21 = cP * sL,  h22 = sP;
      if (!usePrec) {
        return [h00, h01, h02, h10, h11, h12, h20, h21, h22];
      }
      // Build exact 3x3 precession matrix via 3 basis vectors
      const basis = (ra, dec) => {
        const eq = precessJ2000ToDate(ra, dec, jd);
        const r = eq.raDeg * DEG2RAD, dc = eq.decDeg * DEG2RAD;
        const c = Math.cos(dc);
        return [c * Math.cos(r), c * Math.sin(r), Math.sin(dc)];
      };
      const b0 = basis(0, 0), b1 = basis(90, 0), b2 = basis(0, 90);
      return [
        h00 * b0[0] + h01 * b0[1] + h02 * b0[2], h00 * b1[0] + h01 * b1[1] + h02 * b1[2], h00 * b2[0] + h01 * b2[1] + h02 * b2[2],
        h10 * b0[0] + h11 * b0[1] + h12 * b0[2], h10 * b1[0] + h11 * b1[1] + h12 * b1[2], h10 * b2[0] + h11 * b2[1] + h12 * b2[2],
        h20 * b0[0] + h21 * b0[1] + h22 * b0[2], h20 * b1[0] + h21 * b1[1] + h22 * b1[2], h20 * b2[0] + h21 * b2[1] + h22 * b2[2]
      ];
    };
    const eqVecFromDeg = (raDeg, decDeg) => {
      const r = raDeg * DEG2RAD, d = decDeg * DEG2RAD, c = Math.cos(d);
      return [c * Math.cos(r), c * Math.sin(r), Math.sin(d)];
    };
    const gcJ2000 = galacticToEqJ2000(0, 0);
    const gX = eqVecFromDeg(gcJ2000.raDeg, gcJ2000.decDeg);
    const gZ = eqVecFromDeg(NGP_RA_DEG, NGP_DEC_DEG);
    const gY = [
      gZ[1] * gX[2] - gZ[2] * gX[1],
      gZ[2] * gX[0] - gZ[0] * gX[2],
      gZ[0] * gX[1] - gZ[1] * gX[0]
    ];
    const eqToGalMat = [
      gX[0], gX[1], gX[2],
      gY[0], gY[1], gY[2],
      gZ[0], gZ[1], gZ[2]
    ];
    const buildHorizToGalMatrix = (lstDeg, latDeg, usePrec, jd) => {
      const m = buildEqToHorizMatrix(lstDeg, latDeg, usePrec, jd);
      return [
        eqToGalMat[0] * m[0] + eqToGalMat[1] * m[1] + eqToGalMat[2] * m[2],
        eqToGalMat[0] * m[3] + eqToGalMat[1] * m[4] + eqToGalMat[2] * m[5],
        eqToGalMat[0] * m[6] + eqToGalMat[1] * m[7] + eqToGalMat[2] * m[8],
        eqToGalMat[3] * m[0] + eqToGalMat[4] * m[1] + eqToGalMat[5] * m[2],
        eqToGalMat[3] * m[3] + eqToGalMat[4] * m[4] + eqToGalMat[5] * m[5],
        eqToGalMat[3] * m[6] + eqToGalMat[4] * m[7] + eqToGalMat[5] * m[8],
        eqToGalMat[6] * m[0] + eqToGalMat[7] * m[1] + eqToGalMat[8] * m[2],
        eqToGalMat[6] * m[3] + eqToGalMat[7] * m[4] + eqToGalMat[8] * m[5],
        eqToGalMat[6] * m[6] + eqToGalMat[7] * m[7] + eqToGalMat[8] * m[8]
      ];
    };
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

  const EXTRA_CONST_THAI = {
    'Andromeda': 'แอนดรอเมดา',
    'Corona Borealis': 'มงกุฎเหนือ',
    'Triangulum Australe': 'สามเหลี่ยมใต้',
    'Canes Venatici': 'สุนัขล่าเนื้อ',
    'Chamaeleon': 'กิ้งก่าคาเมเลียน',
    'Coma Berenices': 'ผมเบเรนิซ',
    'Corona Australis': 'มงกุฎใต้',
    'Dorado': 'ปลากระโทงทอง',
    'Microscopium': 'กล้องจุลทรรศน์',
    'Telescopium': 'กล้องโทรทรรศน์'
  };

  function formatConstLabel(rawName) {
    const s = String(rawName || '');
    const m = s.match(/^([^(]+)\(([^)]+)\)$/);
    if (m) return `${m[2].trim()} (${m[1].trim()})`;
    const th = EXTRA_CONST_THAI[s.trim()];
    return th ? `${th} (${s.trim()})` : s;
  }

  function drawSampledCurve(ctx, points3D, cx, cy, R, frontStyle, backStyle, lineWidth, backDash, passFilter = 'both') {
    if (!points3D || points3D.length < 2) return;
    const isInside = state.sphereViewMode === 'inside';
    const isDome = state.sphereShapeMode === 'dome' && state.sphereViewMode !== 'ncp-earth';
    let curFront = null;
    let pathOpen = false;
    const mode = getVisualMode();
    const isLight = false; // Deep-Space Observatory canvas in BOTH Dark & Light modes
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
      if ((passFilter === 'front' && !isFront) || (passFilter === 'back' && isFront)) {
        flush();
        curFront = null;
        return;
      }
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

  function drawLabelPill(ctx, text, px, py, color, bgAlpha, placedList) {
    const mode = getVisualMode();
    const list = Array.isArray(placedList) ? placedList : activePlacedLabels;
    ctx.save();
    ctx.font = '600 12px "Sarabun", sans-serif';
    const m = ctx.measureText(text);
    const w = m.width + 6;
    const h = 20;

    const minY = h / 2 + 16;
    let finalY = Math.max(minY, py);
    const overlaps = (yTest) => {
      const x1 = px - w / 2 - 2;
      const y1 = yTest - h / 2 - 1;
      const x2 = px + w / 2 + 2;
      const y2 = yTest + h / 2 + 1;
      for (let i = 0; i < list.length; i++) {
        const b = list[i];
        if (x1 < b.x2 && x2 > b.x1 && y1 < b.y2 && y2 > b.y1) return true;
      }
      return false;
    };

    if (overlaps(finalY)) {
      const offsets = [20, -20, 40, -40, 60, -60];
      for (let i = 0; i < offsets.length; i++) {
        const candidateY = Math.max(minY, py + offsets[i]);
        if (!overlaps(candidateY)) {
          finalY = candidateY;
          break;
        }
      }
    }
    finalY = Math.max(minY, finalY);
    list.push({
      x1: px - w / 2 - 2,
      y1: finalY - h / 2 - 1,
      x2: px + w / 2 + 2,
      y2: finalY + h / 2 + 1
    });

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.miterLimit = 2;
    ctx.lineWidth = 3.2;
    const effMode1 = mode === 'night-vision' ? 'night-vision' : 'dark';
    ctx.strokeStyle = effMode1 === 'night-vision' ? 'rgba(5, 0, 0, 0.95)' : '#060b19d9';
    if (typeof ctx.strokeText === 'function') {
      ctx.strokeText(text, px, finalY + 0.5);
    }
    ctx.fillStyle = themeColor(color, effMode1);
    ctx.fillText(text, px, finalY + 0.5);
    ctx.restore();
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
    ctx.miterLimit = 2;
    ctx.lineWidth = 3.2;
    const effMode2 = mode === 'night-vision' ? 'night-vision' : 'dark';
    ctx.strokeStyle = effMode2 === 'night-vision' ? 'rgba(5, 0, 0, 0.95)' : '#060b19d9';
    if (typeof ctx.strokeText === 'function') {
      ctx.strokeText(text, px, finalY);
    }
    ctx.fillStyle = themeColor(color, effMode2);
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

    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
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
    const isNcpEarth = state.sphereViewMode === 'ncp-earth';
    const isDome = state.sphereShapeMode === 'dome' && !isNcpEarth;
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
    curInsideFocal = Math.min(w, h) * 0.44 * state.camZoom;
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
    const isLight = false; // Deep-Space Observatory canvas in BOTH Dark & Light modes
    const isNv = mode === 'night-vision';
    if (!isNv && !isInside && root.GGieAstro3D?.drawDeepSpaceBackdrop2D) {
      root.GGieAstro3D.drawDeepSpaceBackdrop2D(ctx, w, h, { printWhite: false, starCount: 92, nebula: true });
    }

    if (isNcpEarth) {
      const ncpR = R * 0.90;
      const lat = state.latDeg * DEG2RAD;
      const cLat = Math.cos(lat);
      const sLat = Math.sin(lat);
      const rE = 0.25;
      const earthR = clamp(ncpR * rE, 30, 68);
      const rDome = 0.27;
      R = ncpR;

      // Precompute outer curves
      let eclPts = null;
      if (state.showEcliptic) {
        const obliq = (state.obliquityDeg || 23.44) * DEG2RAD;
        const lstR = state.lstDeg * DEG2RAD;
        const cLst = Math.cos(lstR);
        const sLst = Math.sin(lstR);
        eclPts = [];
        for (let i = 0; i <= 96; i++) {
          const lam = (i / 96) * Math.PI * 2;
          const x0 = Math.cos(lam);
          const y0 = Math.sin(lam) * Math.cos(obliq);
          const z0 = Math.sin(lam) * Math.sin(obliq);
          eclPts.push({
            x: x0 * cLst + y0 * sLst,
            y: -x0 * sLst + y0 * cLst,
            z: z0
          });
        }
      }
      const decR = state.effDecDeg * DEG2RAD;
      const haRad = state.haDeg * DEG2RAD;
      const vStar = { x: Math.cos(decR) * Math.cos(haRad), y: -Math.cos(decR) * Math.sin(haRad), z: Math.sin(decR) };
      let diurnalPts = null;
      if (state.showDiurnal && !state.targetHidden) {
        diurnalPts = [];
        for (let i = 0; i <= 96; i++) {
          const H = (i / 96) * Math.PI * 2;
          diurnalPts.push({ x: Math.cos(decR) * Math.cos(H), y: -Math.cos(decR) * Math.sin(H), z: Math.sin(decR) });
        }
      }

      // Observer tangent frame on Earth surface O = (rE cos φ, 0, rE sin φ)
      const O = { x: rE * cLat, y: 0, z: rE * sLat };
      const uZ = { x: cLat, y: 0, z: sLat };
      const uN = { x: -sLat, y: 0, z: cLat };
      const uE = { x: 0, y: 1, z: 0 };
      const uS = { x: -uN.x, y: 0, z: -uN.z };
      const uW = { x: 0, y: -1, z: 0 };
      const pO = project3D(O, cx, cy, R);
      const pOrigin = project3D({ x: 0, y: 0, z: 0 }, cx, cy, R);
      const pNcpDir = state.latDeg >= 0 ? { x: 0, y: 0, z: 1 } : { x: 0, y: 0, z: -1 };
      const poleTip = { x: O.x + pNcpDir.x * (rDome * 1.32), y: O.y, z: O.z + pNcpDir.z * (rDome * 1.32) };
      const eEqPts = horizPts.map((pt) => ({ x: pt.x * rE * 1.015, y: pt.y * rE * 1.015, z: 0 }));

      // Helper: Draw 3D Translucent Observer Hemisphere Dome sitting tangent on Earth surface
      const drawObserverHemisphereDome = (alphaScale = 1.0) => {
        ctx.save();
        ctx.globalAlpha = alphaScale;
        const basePts = [];
        for (let i = 0; i <= 48; i++) {
          const th = (i / 48) * Math.PI * 2;
          const ct = Math.cos(th), st = Math.sin(th);
          basePts.push({
            x: O.x + rDome * (ct * uN.x + st * uE.x),
            y: O.y + rDome * (ct * uN.y + st * uE.y),
            z: O.z + rDome * (ct * uN.z + st * uE.z)
          });
        }
        // 1. Base tangent horizon disc
        ctx.beginPath();
        basePts.forEach((pt, idx) => {
          const pr = project3D(pt, cx, cy, R);
          if (idx === 0) ctx.moveTo(pr.px, pr.py);
          else ctx.lineTo(pr.px, pr.py);
        });
        ctx.closePath();
        ctx.fillStyle = isNv ? 'rgba(185, 28, 28, 0.28)' : 'rgba(16, 185, 129, 0.24)';
        ctx.fill();

        // 2. 3D Translucent Hemisphere Canopy Shell (multi-band meridian ribs + soft glass dome fill)
        const domeApex = { x: O.x + rDome * uZ.x, y: O.y + rDome * uZ.y, z: O.z + rDome * uZ.z };
        const pApex = project3D(domeApex, cx, cy, R);
        const domeGrad = ctx.createRadialGradient(
          (pO.px + pApex.px) * 0.5, (pO.py + pApex.py) * 0.5, 2,
          pO.px, pO.py, Math.max(16, R * rDome * 1.12)
        );
        if (isNv) {
          domeGrad.addColorStop(0, 'rgba(239, 68, 68, 0.26)');
          domeGrad.addColorStop(1, 'rgba(127, 29, 29, 0.08)');
        } else if (isLight) {
          domeGrad.addColorStop(0, 'rgba(56, 189, 248, 0.24)');
          domeGrad.addColorStop(0.65, 'rgba(16, 185, 129, 0.14)');
          domeGrad.addColorStop(1, 'rgba(14, 116, 144, 0.06)');
        } else {
          domeGrad.addColorStop(0, 'rgba(125, 211, 252, 0.24)');
          domeGrad.addColorStop(0.65, 'rgba(16, 185, 129, 0.14)');
          domeGrad.addColorStop(1, 'rgba(15, 23, 42, 0.06)');
        }
        // Paint smooth 3D latitude-band strips from horizon (0°) to Zenith (90°)
        const elSteps = 8;
        const azSteps = 32;
        ctx.fillStyle = domeGrad;
        for (let ei = 0; ei < elSteps; ei++) {
          const e0 = (ei / elSteps) * Math.PI * 0.5;
          const e1 = ((ei + 1) / elSteps) * Math.PI * 0.5;
          const ce0 = Math.cos(e0), se0 = Math.sin(e0);
          const ce1 = Math.cos(e1), se1 = Math.sin(e1);
          for (let ai = 0; ai < azSteps; ai++) {
            const a0 = (ai / azSteps) * Math.PI * 2;
            const a1 = ((ai + 1) / azSteps) * Math.PI * 2;
            const p00 = project3D({ x: O.x + rDome * (ce0 * (Math.cos(a0) * uN.x + Math.sin(a0) * uE.x) + se0 * uZ.x), y: O.y + rDome * (ce0 * (Math.cos(a0) * uN.y + Math.sin(a0) * uE.y) + se0 * uZ.y), z: O.z + rDome * (ce0 * (Math.cos(a0) * uN.z + Math.sin(a0) * uE.z) + se0 * uZ.z) }, cx, cy, R);
            const p01 = project3D({ x: O.x + rDome * (ce0 * (Math.cos(a1) * uN.x + Math.sin(a1) * uE.x) + se0 * uZ.x), y: O.y + rDome * (ce0 * (Math.cos(a1) * uN.y + Math.sin(a1) * uE.y) + se0 * uZ.y), z: O.z + rDome * (ce0 * (Math.cos(a1) * uN.z + Math.sin(a1) * uE.z) + se0 * uZ.z) }, cx, cy, R);
            const p11 = project3D({ x: O.x + rDome * (ce1 * (Math.cos(a1) * uN.x + Math.sin(a1) * uE.x) + se1 * uZ.x), y: O.y + rDome * (ce1 * (Math.cos(a1) * uN.y + Math.sin(a1) * uE.y) + se1 * uZ.y), z: O.z + rDome * (ce1 * (Math.cos(a1) * uN.z + Math.sin(a1) * uE.z) + se1 * uZ.z) }, cx, cy, R);
            const p10 = project3D({ x: O.x + rDome * (ce1 * (Math.cos(a0) * uN.x + Math.sin(a0) * uE.x) + se1 * uZ.x), y: O.y + rDome * (ce1 * (Math.cos(a0) * uN.y + Math.sin(a0) * uE.y) + se1 * uZ.y), z: O.z + rDome * (ce1 * (Math.cos(a0) * uN.z + Math.sin(a0) * uE.z) + se1 * uZ.z) }, cx, cy, R);
            ctx.beginPath();
            ctx.moveTo(p00.px, p00.py);
            ctx.lineTo(p01.px, p01.py);
            ctx.lineTo(p11.px, p11.py);
            ctx.lineTo(p10.px, p10.py);
            ctx.closePath();
            ctx.fill();
          }
        }

        // 3. Base ring, Alt=45° ring, local meridian (N-Z-S) & prime vertical (E-Z-W) arcs
        ctx.strokeStyle = isNv ? '#f87171' : '#10b981';
        ctx.lineWidth = 1.9;
        ctx.setLineDash([]);
        ctx.beginPath();
        basePts.forEach((pt, idx) => {
          const pr = project3D(pt, cx, cy, R);
          if (idx === 0) ctx.moveTo(pr.px, pr.py);
          else ctx.lineTo(pr.px, pr.py);
        });
        ctx.closePath();
        ctx.stroke();

        const c45 = Math.SQRT1_2, s45 = Math.SQRT1_2;
        ctx.strokeStyle = isNv ? 'rgba(248, 113, 113, 0.35)' : (isLight ? 'rgba(14, 116, 144, 0.35)' : 'rgba(125, 211, 252, 0.32)');
        ctx.lineWidth = 0.9;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        for (let i = 0; i <= 36; i++) {
          const th = (i / 36) * Math.PI * 2;
          const ct = Math.cos(th), st = Math.sin(th);
          const pr = project3D({
            x: O.x + rDome * (c45 * (ct * uN.x + st * uE.x) + s45 * uZ.x),
            y: O.y + rDome * (c45 * (ct * uN.y + st * uE.y) + s45 * uZ.y),
            z: O.z + rDome * (c45 * (ct * uN.z + st * uE.z) + s45 * uZ.z)
          }, cx, cy, R);
          if (i === 0) ctx.moveTo(pr.px, pr.py);
          else ctx.lineTo(pr.px, pr.py);
        }
        ctx.stroke();
        ctx.setLineDash([]);

        const drawRawArc = (pts, color, width, dash) => {
          ctx.beginPath();
          pts.forEach((pt, idx) => {
            const pr = project3D(pt, cx, cy, R);
            if (idx === 0) ctx.moveTo(pr.px, pr.py);
            else ctx.lineTo(pr.px, pr.py);
          });
          ctx.strokeStyle = color;
          ctx.lineWidth = width;
          ctx.setLineDash(dash || []);
          ctx.stroke();
          ctx.setLineDash([]);
        };
        const mArc = [];
        const pvArc = [];
        for (let i = 0; i <= 24; i++) {
          const a = (i / 24) * Math.PI;
          const ca = Math.cos(a), sa = Math.sin(a);
          mArc.push({ x: O.x + rDome * (ca * uN.x + sa * uZ.x), y: O.y + rDome * (ca * uN.y + sa * uZ.y), z: O.z + rDome * (ca * uN.z + sa * uZ.z) });
          pvArc.push({ x: O.x + rDome * (ca * uE.x + sa * uZ.x), y: O.y + rDome * (ca * uE.y + sa * uZ.y), z: O.z + rDome * (ca * uE.z + sa * uZ.z) });
        }
        drawRawArc(mArc, isLight ? 'rgba(51, 65, 85, 0.78)' : 'rgba(226, 232, 240, 0.78)', 1.45, []);
        drawRawArc(pvArc, isLight ? 'rgba(51, 65, 85, 0.48)' : 'rgba(148, 163, 184, 0.50)', 1.05, [3, 3]);

        // 4. Radial Zenith line, latitude φ arc, parallel NCP/SCP proof line & Alt(NCP) = φ sector
        drawRawArc([O, uZ], '#10b981', 1.85, []);
        if (Math.abs(state.latDeg) >= 2) {
          const arcR = rE * 1.42;
          const latArc = [];
          for (let i = 0; i <= 18; i++) {
            const a = (i / 18) * lat;
            latArc.push({ x: arcR * Math.cos(a), y: 0, z: arcR * Math.sin(a) });
          }
          drawRawArc(latArc, '#f59e0b', 2.0, []);
        }
        drawRawArc([O, poleTip], '#38bdf8', 2.0, [4, 3]);
        const eqTip = { x: O.x + rDome * 0.92, y: O.y, z: O.z };
        drawRawArc([O, eqTip], 'rgba(56, 189, 248, 0.55)', 1.15, [2, 3]);
        if (Math.abs(state.latDeg) >= 3) {
          const horizBase = state.latDeg >= 0 ? uN : uS;
          const altArcR = rDome * 0.56;
          const altPts = [];
          for (let i = 0; i <= 16; i++) {
            const a = (i / 16) * Math.abs(lat);
            const ca = Math.cos(a), sa = Math.sin(a);
            altPts.push({
              x: O.x + altArcR * (ca * horizBase.x + sa * pNcpDir.x),
              y: O.y + altArcR * (ca * horizBase.y + sa * pNcpDir.y),
              z: O.z + altArcR * (ca * horizBase.z + sa * pNcpDir.z)
            });
          }
          drawRawArc(altPts, '#fbbf24', 2.2, []);
        }

        // Exact observer contact dot right at O on Earth surface
        ctx.beginPath();
        ctx.arc(pO.px, pO.py, 3.6, 0, Math.PI * 2);
        ctx.fillStyle = isNv ? '#fecaca' : '#34d399';
        ctx.fill();
        ctx.strokeStyle = isNv ? '#7f1d1d' : '#022c22';
        ctx.lineWidth = 1.2;
        ctx.stroke();
        ctx.restore();
      };

      // Helper: Draw 3D constellations on the celestial sphere in Equatorial Hour-Angle frame (behind/front of Earth)
      const drawNcpConstellations = (side) => {
        if (!state.show3DConstellations || !state.selected3DConstellations || state.selected3DConstellations.size === 0 || CONSTELLATIONS.length === 0) return;
        const eqToNcpVec = (raDeg, decDeg) => {
          const c = state.usePrecession ? precessJ2000ToDate(raDeg, decDeg, state.jd) : { raDeg, decDeg };
          const hR = (state.lstDeg - c.raDeg) * DEG2RAD;
          const dR = c.decDeg * DEG2RAD;
          return { x: Math.cos(dR) * Math.cos(hR), y: -Math.cos(dR) * Math.sin(hR), z: Math.sin(dR) };
        };
        const isFront = side === 'front';
        const lineCol = isFront
          ? (isNv ? 'rgba(248, 113, 113, 0.72)' : (isLight ? 'rgba(2, 132, 199, 0.72)' : 'rgba(125, 211, 252, 0.76)'))
          : (isNv ? 'rgba(185, 28, 28, 0.25)' : (isLight ? 'rgba(15, 23, 42, 0.16)' : 'rgba(125, 211, 252, 0.20)'));
        const starCol = isFront
          ? (isNv ? '#fecaca' : (isLight ? '#0f172a' : '#f8fafc'))
          : (isNv ? 'rgba(248, 113, 113, 0.45)' : (isLight ? 'rgba(15, 23, 42, 0.30)' : 'rgba(226, 232, 240, 0.35)'));

        CONSTELLATIONS.forEach((con) => {
          if (!state.selected3DConstellations.has(con.name)) return;
          const pts = {};
          const keys = new Set(con.stars || []);
          (con.lines || []).forEach(([k1, k2]) => { keys.add(k1); keys.add(k2); });
          keys.forEach((k) => {
            const st = SKY_STARS[k];
            if (!st) return;
            const v = eqToNcpVec(st.ra, st.dec);
            const p = project3D(v, cx, cy, R);
            pts[k] = { st, v, p };
          });

          if (state.show3DConstLines !== false) {
            ctx.save();
            ctx.strokeStyle = lineCol;
            ctx.lineWidth = isFront ? 1.35 : 0.85;
            (con.lines || []).forEach(([k1, k2]) => {
              const a = pts[k1], b = pts[k2];
              if (!a || !b) return;
              const midDepth = (a.p.depth + b.p.depth) * 0.5;
              if (isFront ? midDepth < 0 : midDepth >= 0) return;
              ctx.beginPath();
              ctx.moveTo(a.p.px, a.p.py);
              ctx.lineTo(b.p.px, b.p.py);
              ctx.stroke();
            });
            ctx.restore();
          }

          let sumX = 0, sumY = 0, nVis = 0;
          Object.keys(pts).forEach((k) => {
            const { st, p } = pts[k];
            if (isFront ? p.depth < 0 : p.depth >= 0) return;
            const rad = clamp((isFront ? 2.8 : 1.9) - (st.mag || 3) * 0.35, 1.0, 3.2);
            ctx.beginPath();
            ctx.arc(p.px, p.py, rad, 0, Math.PI * 2);
            ctx.fillStyle = starCol;
            ctx.fill();
            if (isFront) {
              last3DHitItems.push({ kind: 'skyStar', key: k, px: p.px, py: p.py });
              sumX += p.px; sumY += p.py; nVis += 1;
              if (state.show3DConstStarNames !== false && st.name && (st.mag || 4) <= 2.1) {
                drawHaloLabel(ctx, st.name, p.px + rad + 4, p.py, isLight ? '#0f172a' : 'rgba(241, 245, 249, 0.90)', '500 9px "IBM Plex Sans Thai", "Sarabun", "Kanit", sans-serif', 0.90);
              }
            }
          });

          if (isFront && state.show3DConstNames !== false && nVis >= 2) {
            const mTh = con.name.match(/\(([^)]+)\)/);
            const enKey = con.name.split(' (')[0].trim();
            const shortName = mTh ? mTh[1].trim() : (EXTRA_CONST_THAI[enKey] || enKey);
            drawHaloLabel(ctx, shortName, sumX / nVis, (sumY / nVis) - 10, isLight ? '#0369a1' : '#7dd3fc', '600 9.5px "IBM Plex Sans Thai", "Sarabun", "Kanit", sans-serif', 0.92);
          }
        });
      };

      // ================================================================
      // PASS 1: OUTER SPHERE BACKDROP & BACK HEMISPHERE (BEHIND EARTH)
      // ================================================================
      const sphereGrad = ctx.createRadialGradient(cx - R * 0.25, cy - R * 0.25, R * 0.12, cx, cy, R * 1.03);
      if (isNv) {
        sphereGrad.addColorStop(0, 'rgba(185, 28, 28, 0.08)');
        sphereGrad.addColorStop(1, 'rgba(220, 38, 38, 0.22)');
      } else if (isLight) {
        sphereGrad.addColorStop(0, 'rgba(56, 189, 248, 0.08)');
        sphereGrad.addColorStop(0.82, 'rgba(15, 23, 42, 0.20)');
        sphereGrad.addColorStop(1, 'rgba(148, 163, 184, 0.24)');
      } else {
        sphereGrad.addColorStop(0, 'rgba(56, 189, 248, 0.07)');
        sphereGrad.addColorStop(0.8, 'rgba(15, 23, 42, 0.16)');
        sphereGrad.addColorStop(1, 'rgba(148, 163, 184, 0.20)');
      }
      ctx.beginPath();
      ctx.arc(cx, cy, R * 1.005, 0, Math.PI * 2);
      ctx.fillStyle = sphereGrad;
      ctx.fill();
      ctx.lineWidth = 1.15;
      ctx.strokeStyle = isNv ? 'rgba(220, 38, 38, 0.32)' : (isLight ? 'rgba(51, 65, 85, 0.30)' : 'rgba(148, 163, 184, 0.28)');
      ctx.stroke();

      if (showCE) {
        drawSampledCurve(ctx, horizPts, cx, cy, R, '#38bdf8', isLight ? 'rgba(2, 132, 199, 0.34)' : 'rgba(56, 189, 248, 0.30)', 1.9, [5, 4], 'back');
      }
      if (eclPts) {
        drawSampledCurve(ctx, eclPts, cx, cy, R, '#fb923c', 'rgba(251, 146, 60, 0.30)', 1.6, [4, 4], 'back');
      }
      if (diurnalPts) {
        drawSampledCurve(ctx, diurnalPts, cx, cy, R, '#f59e0b', 'rgba(245, 158, 11, 0.30)', 1.5, [4, 4], 'back');
      }
      // Subtle internal radial lines behind/inside Earth
      drawSampledCurve(ctx, [{ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }], cx, cy, R, 'rgba(125, 211, 252, 0.38)', 'rgba(125, 211, 252, 0.20)', 1.0, [3, 3]);
      drawSampledCurve(ctx, [{ x: 0, y: 0, z: 0 }, O], cx, cy, R, 'rgba(16, 185, 129, 0.45)', 'rgba(16, 185, 129, 0.22)', 1.1, [3, 3]);
      drawSampledCurve(ctx, [{ x: -rE * cLat, y: 0, z: -rE * sLat }, { x: -cLat, y: 0, z: -sLat }], cx, cy, R, 'rgba(148, 163, 184, 0.42)', 'rgba(148, 163, 184, 0.20)', 1.1, [3, 4]);
      drawSampledCurve(ctx, eEqPts, cx, cy, R, 'rgba(56, 189, 248, 0.85)', 'rgba(56, 189, 248, 0.24)', 1.35, [], 'back');

      if (pO.depth < -0.02) {
        drawObserverHemisphereDome(0.55);
      }
      drawNcpConstellations('back');

      // ================================================================
      // PASS 2: CENTER 3D NASA BLUE-MARBLE EARTH (NCP STRAIGHT UP +Z)
      // ================================================================
      const ncpSunVec = { x: 0.72, y: -0.45, z: 0.28 };
      const earthDrawn3D = Boolean(
        !isNv &&
        root.GGieAstro3D?.renderCelestialCenterEarth3D?.(ctx, pOrigin.px, pOrigin.py, earthR, {
          ncpUp: true,
          latDeg: state.latDeg,
          lonDeg: state.lonDeg,
          camAz: state.camAz,
          camEl: state.camEl,
          sunVec: ncpSunVec,
          earthTextures: root.GGieAstro3D?.getBakedEarthTextures?.(),
          isDark: !isLight,
          dpr: (typeof window !== 'undefined' ? Math.min(2, window.devicePixelRatio || 1) : 1)
        })?.rendered
      );
      if (!earthDrawn3D && !isNv && root.GGieAstro3D?.drawTexturedPlanet2D) {
        root.GGieAstro3D.drawTexturedPlanet2D(ctx, { bodyId: 'earth', x: pOrigin.px, y: pOrigin.py, r: earthR, sunAngleRad: -0.5, showNightLights: true });
      } else if (!earthDrawn3D) {
        const eg = ctx.createRadialGradient(pOrigin.px - earthR * 0.28, pOrigin.py - earthR * 0.28, 3, pOrigin.px, pOrigin.py, earthR);
        if (isNv) {
          eg.addColorStop(0, '#991b1b'); eg.addColorStop(1, '#3b0707');
        } else {
          eg.addColorStop(0, '#38bdf8'); eg.addColorStop(0.65, '#0369a1'); eg.addColorStop(1, '#082f49');
        }
        ctx.beginPath();
        ctx.arc(pOrigin.px, pOrigin.py, earthR, 0, Math.PI * 2);
        ctx.fillStyle = eg;
        ctx.fill();
        ctx.strokeStyle = isNv ? '#f87171' : 'rgba(125, 211, 252, 0.75)';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
      // Earth's front equator ring drawn flush over front hemisphere
      drawSampledCurve(ctx, eEqPts, cx, cy, R, 'rgba(56, 189, 248, 0.85)', 'rgba(56, 189, 248, 0.24)', 1.35, [], 'front');

      // ================================================================
      // PASS 3: FRONT HEMISPHERE (ALWAYS IN FRONT OF EARTH!)
      // ================================================================
      // Outer NCP & SCP axis segments emerging cleanly from Earth's poles
      drawSampledCurve(ctx, [{ x: 0, y: 0, z: rE }, { x: 0, y: 0, z: 1 }], cx, cy, R, '#38bdf8', '#38bdf8', 1.85, []);
      drawSampledCurve(ctx, [{ x: 0, y: 0, z: -rE }, { x: 0, y: 0, z: -1 }], cx, cy, R, '#38bdf8', '#38bdf8', 1.85, []);

      if (pO.depth >= -0.02) {
        drawObserverHemisphereDome(1.0);
      }

      if (showCE) {
        drawSampledCurve(ctx, horizPts, cx, cy, R, '#38bdf8', 'rgba(56, 189, 248, 0.30)', 2.1, [5, 4], 'front');
      }
      if (eclPts) {
        drawSampledCurve(ctx, eclPts, cx, cy, R, '#fb923c', 'rgba(251, 146, 60, 0.30)', 1.85, [4, 4], 'front');
      }
      if (diurnalPts) {
        drawSampledCurve(ctx, diurnalPts, cx, cy, R, '#f59e0b', 'rgba(245, 158, 11, 0.30)', 1.65, [4, 4], 'front');
      }
      drawNcpConstellations('front');

      // Target star dot & sightline from O
      if (!state.targetHidden) {
        const pStarN = project3D(vStar, cx, cy, R);
        const aboveLocal = (vStar.x * uZ.x + vStar.y * uZ.y + vStar.z * uZ.z) >= 0;
        drawSampledCurve(ctx, [O, vStar], cx, cy, R, aboveLocal ? 'rgba(253, 224, 71, 0.78)' : 'rgba(248, 113, 113, 0.45)', 'rgba(253, 224, 71, 0.25)', 1.4, [3, 3]);
        ctx.beginPath();
        ctx.arc(pStarN.px, pStarN.py, 5.2, 0, Math.PI * 2);
        ctx.fillStyle = aboveLocal ? '#fde047' : '#f87171';
        ctx.fill();
        drawHaloLabel(ctx, getTargetDisplayName(), pStarN.px, pStarN.py - 12, aboveLocal ? '#fde047' : '#fca5a5', '600 10.5px "IBM Plex Sans Thai", "Sarabun", "Kanit", sans-serif', 0.96);
      }

      // Crisp angle & cardinal labels (zero pill badges)
      if (Math.abs(state.latDeg) >= 2) {
        const latMid = { x: rE * 1.48 * Math.cos(lat * 0.5), y: 0, z: rE * 1.48 * Math.sin(lat * 0.5) };
        const pLatMid = project3D(latMid, cx, cy, R);
        drawHaloLabel(ctx, `φ = ${state.latDeg >= 0 ? '+' : ''}${state.latDeg.toFixed(1)}°`, pLatMid.px + 20, pLatMid.py + 2, '#fbbf24', '600 10.5px "IBM Plex Sans Thai", "Sarabun", "Kanit", sans-serif', 0.96);
      }
      if (Math.abs(state.latDeg) >= 3) {
        const horizBase = state.latDeg >= 0 ? uN : uS;
        const aMid = Math.abs(lat) * 0.5;
        const altMid = {
          x: O.x + rDome * 0.62 * (Math.cos(aMid) * horizBase.x + Math.sin(aMid) * pNcpDir.x),
          y: O.y + rDome * 0.62 * (Math.cos(aMid) * horizBase.y + Math.sin(aMid) * pNcpDir.y),
          z: O.z + rDome * 0.62 * (Math.cos(aMid) * horizBase.z + Math.sin(aMid) * pNcpDir.z)
        };
        const pAltMid = project3D(altMid, cx, cy, R);
        const poleLbl = state.latDeg >= 0 ? 'Alt(NCP) = φ' : 'Alt(SCP) = |φ|';
        drawHaloLabel(ctx, `${poleLbl} (${Math.abs(state.latDeg).toFixed(1)}°)`, pAltMid.px + 12, pAltMid.py - 12, '#fde047', '700 10.5px "IBM Plex Sans Thai", "Sarabun", "Kanit", sans-serif', 0.96);
      }

      const ncpLabels = [
        { v: { x: 0, y: 0, z: 1 }, text: 'NCP (ขั้วฟ้าเหนือ)', color: '#38bdf8', dy: -12, bold: true },
        { v: { x: 0, y: 0, z: -1 }, text: 'SCP (ขั้วฟ้าใต้)', color: '#7dd3fc', dy: -12, bold: false },
        { v: uZ, text: 'Z (เหนือศีรษะ)', color: '#34d399', dy: -12, bold: true },
        { v: { x: -cLat, y: 0, z: -sLat }, text: 'Na', color: '#94a3b8', dy: 12, bold: false },
        { v: { x: O.x + rDome * uN.x, y: O.y + rDome * uN.y, z: O.z + rDome * uN.z }, text: 'N', color: '#34d399', dy: -8, bold: true },
        { v: { x: O.x + rDome * uS.x, y: O.y + rDome * uS.y, z: O.z + rDome * uS.z }, text: 'S', color: '#6ee7b7', dy: 10, bold: false },
        { v: { x: O.x + rDome * uE.x, y: O.y + rDome * uE.y, z: O.z + rDome * uE.z }, text: 'E', color: '#6ee7b7', dy: -8, bold: false },
        { v: { x: O.x + rDome * uW.x, y: O.y + rDome * uW.y, z: O.z + rDome * uW.z }, text: 'W', color: '#6ee7b7', dy: -8, bold: false },
        { v: poleTip, text: state.latDeg >= 0 ? 'ขนาน NCP' : 'ขนาน SCP', color: '#7dd3fc', dy: state.latDeg >= 0 ? -10 : 12, bold: false }
      ];
      ncpLabels.forEach((m) => {
        const p = project3D(m.v, cx, cy, R);
        if (!isOnScreen(p, w, h, 36)) return;
        drawHaloLabel(ctx, m.text, p.px, p.py + m.dy, m.color, m.bold ? '700 11px "IBM Plex Sans Thai", "Sarabun", "Kanit", sans-serif' : '600 10px "IBM Plex Sans Thai", "Sarabun", "Kanit", sans-serif', 0.96);
      });

      ctx.restore();
      if (isNv && canvas.width > 0 && canvas.height > 0) {
        const tmp = document.createElement('canvas');
        tmp.width = canvas.width; tmp.height = canvas.height;
        tmp.getContext('2d').drawImage(canvas, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.save(); ctx.filter = 'url(#nightVisionFilter)'; ctx.drawImage(tmp, 0, 0); ctx.restore();
      }
      return;
    }

    const lerpRgbArr = (a, b, t) => {
      const k = clamp(t, 0, 1);
      return [
        Math.round(a[0] + (b[0] - a[0]) * k),
        Math.round(a[1] + (b[1] - a[1]) * k),
        Math.round(a[2] + (b[2] - a[2]) * k)
      ];
    };
    const rgbStr = (c, a = 1) => (a >= 0.999 ? `rgb(${c[0]},${c[1]},${c[2]})` : `rgba(${c[0]},${c[1]},${c[2]},${a.toFixed(3)})`);
    const smooth = (e0, e1, x) => {
      const t = clamp((x - e0) / ((e1 - e0) || 1e-6), 0, 1);
      return t * t * (3 - 2 * t);
    };
    const ensureGalacticCache = (stepsNeeded) => {
      const steps = Math.max(96, stepsNeeded || 96);
      const gKey = `${steps}|${state.lstDeg.toFixed(3)}|${state.latDeg.toFixed(3)}|${state.usePrecession}|${state.jd.toFixed(3)}`;
      if (gKey !== galCacheKey || !galCachePts) {
        const pts = [];
        for (let i = 0; i <= steps; i++) {
          const l = (i / steps) * 360;
          const eqJ = galacticToEqJ2000(l, 0);
          const eq = state.usePrecession ? precessJ2000ToDate(eqJ.raDeg, eqJ.decDeg, state.jd) : eqJ;
          const hv = eqToHorizVector(eq.raDeg, eq.decDeg, state.lstDeg, state.latDeg);
          pts.push({ x: hv.x, y: hv.y, z: hv.z, l });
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
      return { pts: galCachePts, gc: galCacheGC, ngp: galCacheNGP };
    };
    const drawMilkyWayBand = (alphaScale) => {
      if (alphaScale <= 0.015 || isNv) return;
      const { pts } = ensureGalacticCache(stepsCircle);
      ctx.save();
      const step = isInside ? 2 : 3;
      for (let i = 0; i < pts.length; i += step) {
        const pt = pts[i];
        if (isDome && pt.z < -0.05) continue;
        const pr = project3D(pt, cx, cy, R);
        if (!isOnScreen(pr, w, h, 80)) continue;
        const depthW = isInside ? 1.0 : (pr.depth >= -0.05 ? 1.0 : 0.35);
        const lDeg = pt.l !== undefined ? pt.l : (i / pts.length) * 360;
        const gcBoost = Math.pow(Math.max(0, Math.cos(lDeg * DEG2RAD)), 2.2);
        const radPx = (isInside ? Math.min(w, h) * 0.16 : R * 0.22) * (0.85 + gcBoost * 0.55);
        const peak = (0.045 + gcBoost * 0.085) * alphaScale * depthW;
        const mg = ctx.createRadialGradient(pr.px, pr.py, 0, pr.px, pr.py, radPx);
        mg.addColorStop(0.0, `rgba(216, 200, 245, ${peak.toFixed(3)})`);
        mg.addColorStop(0.45, `rgba(148, 174, 232, ${(peak * 0.52).toFixed(3)})`);
        mg.addColorStop(1.0, 'rgba(15, 23, 42, 0)');
        ctx.fillStyle = mg;
        ctx.beginPath();
        ctx.arc(pr.px, pr.py, radPx, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    };

    if (isInside) {
      // 1 & 2 (Inside View): Physically-Based Rayleigh Day / 3-Stage Twilight / Deep Night + Milky Way
      const sunAlt = Number.isFinite(state.sunAltDeg) ? state.sunAltDeg : -25;
      const zNight = [3, 6, 15], hNight = [8, 16, 32];
      const zAstro = [4, 8, 22], hAstro = [30, 41, 79];
      const zNaut  = [10, 21, 53], hNaut  = [96, 48, 118];
      const zCivil = [22, 45, 104], hCivil = [242, 132, 62];
      const zDay   = [18, 72, 148], hDay   = [124, 196, 250];
      let zRgb = zNight, hRgb = hNight;
      if (sunAlt > 0) {
        const t = smooth(0, 14, sunAlt);
        zRgb = lerpRgbArr(zCivil, zDay, t);
        hRgb = lerpRgbArr(hCivil, hDay, t);
      } else if (sunAlt > -6) {
        const t = smooth(-6, 0, sunAlt);
        zRgb = lerpRgbArr(zNaut, zCivil, t);
        hRgb = lerpRgbArr(hNaut, hCivil, t);
      } else if (sunAlt > -12) {
        const t = smooth(-12, -6, sunAlt);
        zRgb = lerpRgbArr(zAstro, zNaut, t);
        hRgb = lerpRgbArr(hAstro, hNaut, t);
      } else if (sunAlt > -18) {
        const t = smooth(-18, -12, sunAlt);
        zRgb = lerpRgbArr(zNight, zAstro, t);
        hRgb = lerpRgbArr(hNight, hAstro, t);
      }

      // Project true Zenith -> Horizon vertical span so twilight follows camera pitch!
      const pZenGrad = project3D({ x: 0, y: 0, z: 1 }, cx, cy, R);
      const pHorGrad = project3D({ x: Math.cos(state.insideAz), y: -Math.sin(state.insideAz), z: 0 }, cx, cy, R);
      const gradTopY = pZenGrad.visible ? clamp(pZenGrad.py, -h * 0.5, h * 0.45) : 0;
      const gradBotY = pHorGrad.visible ? clamp(pHorGrad.py, Math.max(gradTopY + 40, h * 0.35), h * 1.35) : h;
      const skyLin = ctx.createLinearGradient(0, gradTopY, 0, gradBotY);
      if (isNv) {
        skyLin.addColorStop(0, '#040000');
        skyLin.addColorStop(0.65, '#0b0000');
        skyLin.addColorStop(1, '#180202');
      } else {
        // Smoothly blend Light Mode deep-night floor across sunAlt ∈ [-12°, -18°] (zero snap!)
        const lightFloorT = isLight ? (1.0 - smooth(-18, -12, sunAlt)) : 0;
        const zOut = lerpRgbArr(zRgb, [11, 18, 36], lightFloorT);
        const hOut = lerpRgbArr(hRgb, [38, 56, 88], lightFloorT);
        skyLin.addColorStop(0.0, rgbStr(zOut));
        skyLin.addColorStop(0.58, rgbStr(lerpRgbArr(zOut, hOut, 0.52)));
        skyLin.addColorStop(1.0, rgbStr(hOut));
      }
      ctx.fillStyle = skyLin;
      ctx.fillRect(0, 0, w, h);

      // Directional Rayleigh Twilight / Solar Aureole glow centered near Sun's horizon direction
      if (!isNv && sunAlt > -16 && state.sunVec) {
        const sunHor = { x: state.sunVec.x, y: state.sunVec.y, z: Math.max(-0.04, state.sunVec.z) };
        const pSunGlow = project3D(sunHor, cx, cy, R);
        if (isOnScreen(pSunGlow, w, h, Math.max(w, h) * 0.55)) {
          const glowR = Math.max(w, h) * 0.52;
          const twiW = sunAlt > 0 ? 0.34 : smooth(-16, -1, sunAlt) * 0.62;
          const sg = ctx.createRadialGradient(pSunGlow.px, pSunGlow.py, 8, pSunGlow.px, pSunGlow.py, glowR);
          if (sunAlt > 4) {
            sg.addColorStop(0, `rgba(255, 250, 224, ${(0.38 * twiW).toFixed(3)})`);
            sg.addColorStop(0.45, `rgba(147, 212, 255, ${(0.18 * twiW).toFixed(3)})`);
            sg.addColorStop(1, 'rgba(56, 189, 248, 0)');
          } else {
            sg.addColorStop(0, `rgba(251, 146, 60, ${(0.72 * twiW).toFixed(3)})`);
            sg.addColorStop(0.38, `rgba(217, 70, 120, ${(0.28 * twiW).toFixed(3)})`);
            sg.addColorStop(1, 'rgba(30, 41, 88, 0)');
          }
          ctx.fillStyle = sg;
          ctx.beginPath();
          ctx.arc(pSunGlow.px, pSunGlow.py, glowR, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Real photographic NASA/ESA Gaia DR2 all-sky Milky Way (WebGL2 exact inverse stereographic projection)
      const mwFade = 1.0 - smooth(-17, -4, sunAlt);
      const mwBrightness = clamp(state.milkyWayBrightness ?? 0.65, 0, 1);
      if (mwFade > 0.03 && mwBrightness > 0.005) {
        const mwImg = root.GGieAstro3D?.getMilkyWayImage?.();
        if (mwImg && root.GGieAstro3D?.renderMilkyWaySky3D) {
          const horizToGalMat3 = buildHorizToGalMatrix(state.lstDeg, state.latDeg, state.usePrecession, state.jd);
          root.GGieAstro3D.renderMilkyWaySky3D(ctx, w, h, {
            image: mwImg,
            cx,
            cy,
            focal: curInsideFocal,
            insideAz: state.insideAz,
            insideAlt: state.insideAlt,
            horizToGalMat3,
            brightness: mwBrightness,
            skyFade: mwFade,
            isNightVision: isNv,
            dpr: Math.max(1, Math.min(2, window.devicePixelRatio || 1))
          });
        }
      }

      // Exact J2000 Naked-Eye Deep-Sky Objects (M31 Andromeda Galaxy + 8 DSOs)
      const dsoVis = isNv ? 0.65 : (1.0 - smooth(-13, -2, sunAlt));
      if (dsoVis > 0.05) {
        const EXACT_DSO_CATALOG = [
          { id: 'M31', label: 'M31', ra: 10.6847, dec: 41.2687, majDeg: 3.1, minDeg: 1.0, paDeg: 35, kind: 'galaxy', warm: true },
          { id: 'M33', label: 'M33', ra: 23.4621, dec: 30.6599, majDeg: 1.1, minDeg: 0.7, paDeg: 23, kind: 'galaxy', warm: false },
          { id: 'M42', label: 'M42', ra: 83.8221, dec: -5.3911, majDeg: 1.1, minDeg: 0.9, paDeg: 0, kind: 'nebula' },
          { id: 'M45', label: 'M45', ra: 56.75, dec: 24.117, majDeg: 1.8, minDeg: 1.5, paDeg: 0, kind: 'cluster' },
          { id: 'NGC869', label: 'NGC 869', ra: 34.75, dec: 57.13, majDeg: 1.0, minDeg: 0.7, paDeg: 120, kind: 'cluster' },
          { id: 'M44', label: 'M44', ra: 130.10, dec: 19.67, majDeg: 1.4, minDeg: 1.4, paDeg: 0, kind: 'cluster' },
          { id: 'M8', label: 'M8', ra: 270.92, dec: -24.38, majDeg: 1.3, minDeg: 0.8, paDeg: 90, kind: 'nebula' },
          { id: 'wCen', label: 'ω Cen', ra: 201.697, dec: -47.479, majDeg: 0.9, minDeg: 0.9, paDeg: 0, kind: 'globular' },
          { id: '47Tuc', label: '47 Tuc', ra: 6.024, dec: -72.081, majDeg: 0.8, minDeg: 0.8, paDeg: 0, kind: 'globular' }
        ];
        const dsoScale = dsoVis * (0.35 + 0.65 * mwBrightness);
        const showDsoLabels = state.showInsideObjectLabels !== false;
        ctx.save();
        EXACT_DSO_CATALOG.forEach((dso) => {
          const eq0 = state.usePrecession ? precessJ2000ToDate(dso.ra, dso.dec, state.jd) : { raDeg: dso.ra, decDeg: dso.dec };
          const hv0 = eqToHorizVector(eq0.raDeg, eq0.decDeg, state.lstDeg, state.latDeg);
          if (hv0.z < 0.01) return;
          const p0 = project3D(hv0, cx, cy, R);
          if (!isOnScreen(p0, w, h, 48)) return;

          // Tangent-plane North & East vectors for exact FOV-scaled angular size & sky Position Angle
          const stepDeg = 0.5;
          const eqN = state.usePrecession ? precessJ2000ToDate(dso.ra, clamp(dso.dec + stepDeg, -89.9, 89.9), state.jd) : { raDeg: dso.ra, decDeg: clamp(dso.dec + stepDeg, -89.9, 89.9) };
          const hvN = eqToHorizVector(eqN.raDeg, eqN.decDeg, state.lstDeg, state.latDeg);
          const pN = project3D(hvN, cx, cy, R);
          const cosD = Math.max(0.15, Math.cos(dso.dec * DEG2RAD));
          const eqE = state.usePrecession ? precessJ2000ToDate(mod360(dso.ra + stepDeg / cosD), dso.dec, state.jd) : { raDeg: mod360(dso.ra + stepDeg / cosD), decDeg: dso.dec };
          const hvE = eqToHorizVector(eqE.raDeg, eqE.decDeg, state.lstDeg, state.latDeg);
          const pE = project3D(hvE, cx, cy, R);

          let pxPerDeg = 6;
          let rotRad = 0;
          if (pN.visible && pE.visible) {
            const nx = pN.px - p0.px, ny = pN.py - p0.py;
            const ex = pE.px - p0.px, ey = pE.py - p0.py;
            const nLen = Math.hypot(nx, ny);
            pxPerDeg = clamp(nLen / stepDeg, 2.5, 160);
            const paR = (dso.paDeg || 0) * DEG2RAD;
            // Major axis points along cos(PA)*N + sin(PA)*E
            const ax = nx * Math.cos(paR) + ex * Math.sin(paR);
            const ay = ny * Math.cos(paR) + ey * Math.sin(paR);
            rotRad = Math.atan2(ay, ax);
          }

          const majRx = Math.max(dso.id === 'M31' ? 11 : 6, dso.majDeg * 0.5 * pxPerDeg);
          const minRy = Math.max(dso.id === 'M31' ? 4.2 : 4.5, dso.minDeg * 0.5 * pxPerDeg);

          ctx.save();
          ctx.translate(p0.px, p0.py);
          ctx.rotate(rotRad);
          ctx.scale(1, minRy / Math.max(0.1, majRx));
          ctx.globalCompositeOperation = isNv ? 'source-over' : 'screen';
          const g = ctx.createRadialGradient(0, 0, 0, 0, 0, majRx);
          if (isNv) {
            g.addColorStop(0.0, `rgba(220, 38, 38, ${(0.38 * dsoScale).toFixed(3)})`);
            g.addColorStop(0.45, `rgba(185, 28, 28, ${(0.14 * dsoScale).toFixed(3)})`);
            g.addColorStop(1.0, 'rgba(127, 29, 29, 0)');
          } else if (dso.kind === 'galaxy') {
            if (dso.warm) {
              g.addColorStop(0.0, `rgba(255, 244, 224, ${(0.72 * dsoScale).toFixed(3)})`);
              g.addColorStop(0.18, `rgba(232, 218, 198, ${(0.42 * dsoScale).toFixed(3)})`);
              g.addColorStop(0.52, `rgba(162, 182, 224, ${(0.18 * dsoScale).toFixed(3)})`);
              g.addColorStop(1.0, 'rgba(30, 41, 88, 0)');
            } else {
              g.addColorStop(0.0, `rgba(218, 232, 255, ${(0.42 * dsoScale).toFixed(3)})`);
              g.addColorStop(0.5, `rgba(148, 178, 228, ${(0.14 * dsoScale).toFixed(3)})`);
              g.addColorStop(1.0, 'rgba(30, 41, 88, 0)');
            }
          } else if (dso.kind === 'nebula') {
            g.addColorStop(0.0, `rgba(244, 178, 206, ${(0.48 * dsoScale).toFixed(3)})`);
            g.addColorStop(0.45, `rgba(192, 132, 198, ${(0.20 * dsoScale).toFixed(3)})`);
            g.addColorStop(1.0, 'rgba(30, 41, 88, 0)');
          } else {
            g.addColorStop(0.0, `rgba(220, 236, 255, ${(0.38 * dsoScale).toFixed(3)})`);
            g.addColorStop(0.5, `rgba(148, 186, 240, ${(0.15 * dsoScale).toFixed(3)})`);
            g.addColorStop(1.0, 'rgba(30, 41, 88, 0)');
          }
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(0, 0, majRx, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();

          if (showDsoLabels && (dso.id === 'M31' || dso.id === 'M42' || dso.id === 'M45' || pxPerDeg >= 10)) {
            drawHaloLabel(ctx, dso.label, p0.px, p0.py - Math.max(10, minRy + 7), isNv ? '#fca5a5' : (dso.kind === 'galaxy' ? '#fde68a' : '#bae6fd'), '500 9px "IBM Plex Sans Thai", "Sarabun", "Kanit", sans-serif', 0.72 * dsoVis);
          }
        });
        ctx.restore();
      }

      // Layer 2: Subtle above-horizon astronomical reference lines ONLY (Alt >= 0°, thin & calm)
      const drawAboveHorizonArc = (pts, color, width = 1.0, dash = []) => {
        if (!pts || pts.length < 2) return;
        ctx.save();
        ctx.strokeStyle = isNv ? themeColor(color, mode) : color;
        ctx.lineWidth = width;
        ctx.setLineDash(dash);
        ctx.beginPath();
        let open = false;
        let prev = null;
        for (let i = 0; i < pts.length; i++) {
          const cur = pts[i];
          if (prev) {
            let a = prev;
            let b = cur;
            if (a.z >= 0 || b.z >= 0) {
              if (a.z < 0 && b.z >= 0) {
                const t = a.z / (a.z - b.z);
                a = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: 0 };
                open = false;
              } else if (a.z >= 0 && b.z < 0) {
                const t = a.z / (a.z - b.z);
                b = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: 0 };
              }
              const pa = project3D(a, cx, cy, R);
              const pb = project3D(b, cx, cy, R);
              if (pa.visible && pb.visible && Math.hypot(pb.px - pa.px, pb.py - pa.py) <= curInsideMaxJump) {
                if (!open) { ctx.moveTo(pa.px, pa.py); open = true; }
                ctx.lineTo(pb.px, pb.py);
              } else {
                open = false;
              }
              if (cur.z < 0) open = false;
            } else {
              open = false;
            }
          }
          prev = cur;
        }
        ctx.stroke();
        ctx.restore();
      };

      const latIn = state.latDeg * DEG2RAD;
      if (showCE) {
        const cePts = [];
        for (let i = 0; i <= 144; i++) {
          const H = (i / 144) * Math.PI * 2;
          cePts.push({ x: -Math.sin(latIn) * Math.cos(H), y: Math.sin(H), z: Math.cos(latIn) * Math.cos(H) });
        }
        drawAboveHorizonArc(cePts, 'rgba(56, 189, 248, 0.28)', 1.0, []);
      }
      if (state.showEcliptic) {
        const obliqIn = 23.44 * DEG2RAD;
        const eKeyIn = `${state.lstDeg.toFixed(3)}|${state.latDeg.toFixed(3)}|${state.usePrecession}|${Math.floor(state.jd)}`;
        if (eKeyIn !== eclCacheKey || !eclCachePts) {
          const ePts = [];
          for (let i = 0; i <= 144; i++) {
            const lam = (i / 144) * Math.PI * 2;
            const ra = Math.atan2(Math.sin(lam) * Math.cos(obliqIn), Math.cos(lam)) * RAD2DEG;
            const dec = Math.asin(Math.sin(lam) * Math.sin(obliqIn)) * RAD2DEG;
            const eq = state.usePrecession ? precessJ2000ToDate(ra, dec, state.jd) : { raDeg: ra, decDeg: dec };
            const hv = eqToHorizVector(eq.raDeg, eq.decDeg, state.lstDeg, state.latDeg);
            ePts.push({ x: hv.x, y: hv.y, z: hv.z });
          }
          eclCacheKey = eKeyIn;
          eclCachePts = ePts;
        }
        drawAboveHorizonArc(eclCachePts, 'rgba(251, 146, 60, 0.28)', 1.0, []);
      }
      if (showMeridianZenith) {
        drawAboveHorizonArc(meridianPts, 'rgba(203, 213, 225, 0.22)', 1.0, [4, 4]);
      }
      if (state.showDiurnal && !state.targetHidden) {
        const decRIn = state.effDecDeg * DEG2RAD;
        const diurPtsIn = [];
        for (let i = 0; i <= 144; i++) {
          const H = (i / 144) * Math.PI * 2;
          diurPtsIn.push({
            x: Math.sin(decRIn) * Math.cos(latIn) - Math.cos(decRIn) * Math.sin(latIn) * Math.cos(H),
            y: Math.cos(decRIn) * Math.sin(H),
            z: Math.sin(decRIn) * Math.sin(latIn) + Math.cos(decRIn) * Math.cos(latIn) * Math.cos(H)
          });
        }
        drawAboveHorizonArc(diurPtsIn, 'rgba(253, 224, 71, 0.36)', 1.15, [3, 4]);
      }
      if (state.showGalactic) {
        const { pts: gPtsIn, gc: gGcIn, ngp: gNgpIn } = ensureGalacticCache(144);
        drawAboveHorizonArc(gPtsIn, 'rgba(192, 132, 252, 0.42)', 1.25, [5, 4]);
        if (gGcIn && gGcIn.z >= 0) {
          const pGC = project3D(gGcIn, cx, cy, R);
          if (isOnScreen(pGC, w, h, 36)) {
            ctx.beginPath(); ctx.arc(pGC.px, pGC.py, 3.6, 0, Math.PI * 2);
            ctx.fillStyle = isNv ? '#f87171' : '#e879f9'; ctx.fill();
            drawHaloLabel(ctx, 'GC', pGC.px, pGC.py - 10, isNv ? '#fca5a5' : '#f0abfc', '600 9.5px "IBM Plex Sans Thai", "Sarabun", "Kanit", sans-serif', 0.9);
          }
        }
        if (gNgpIn && gNgpIn.z >= 0) {
          const pNGP = project3D(gNgpIn, cx, cy, R);
          if (isOnScreen(pNGP, w, h, 36)) {
            ctx.beginPath(); ctx.arc(pNGP.px, pNGP.py, 3.2, 0, Math.PI * 2);
            ctx.fillStyle = isNv ? '#f87171' : '#c084fc'; ctx.fill();
            drawHaloLabel(ctx, 'NGP', pNGP.px, pNGP.py - 10, isNv ? '#fca5a5' : '#d8b4fe', '600 9.5px "IBM Plex Sans Thai", "Sarabun", "Kanit", sans-serif', 0.88);
          }
        }
      }
      if (state.showVisZones) {
        const absLatIn = Math.abs(state.latDeg);
        if (absLatIn > 0.5 && absLatIn < 89.5) {
          const decCirc = (state.latDeg >= 0 ? (90 - absLatIn) : -(90 - absLatIn)) * DEG2RAD;
          const decNever = -decCirc;
          const circIn = []; const neverIn = [];
          for (let i = 0; i <= 144; i++) {
            const H = (i / 144) * Math.PI * 2;
            circIn.push({
              x: Math.sin(decCirc) * Math.cos(latIn) - Math.cos(decCirc) * Math.sin(latIn) * Math.cos(H),
              y: Math.cos(decCirc) * Math.sin(H),
              z: Math.sin(decCirc) * Math.sin(latIn) + Math.cos(decCirc) * Math.cos(latIn) * Math.cos(H)
            });
            neverIn.push({
              x: Math.sin(decNever) * Math.cos(latIn) - Math.cos(decNever) * Math.sin(latIn) * Math.cos(H),
              y: Math.cos(decNever) * Math.sin(H),
              z: Math.sin(decNever) * Math.sin(latIn) + Math.cos(decNever) * Math.cos(latIn) * Math.cos(H)
            });
          }
          drawAboveHorizonArc(circIn, 'rgba(52, 211, 153, 0.36)', 1.2, [4, 3]);
          drawAboveHorizonArc(neverIn, 'rgba(251, 113, 133, 0.36)', 1.2, [4, 3]);
        }
      }
      if (state.showAnalemma) {
        drawAboveHorizonArc(computeAnalemma3DPoints(), 'rgba(249, 115, 22, 0.58)', 1.6, [2, 3]);
      }
      if (state.showHorizArcs && !state.targetHidden && state.starVec) {
        const vertPts = sampleVerticalCircleToZenith(state.azDeg, Math.max(0, state.altGeomDeg), 28);
        drawAboveHorizonArc(vertPts, 'rgba(196, 181, 253, 0.45)', 1.3, [3, 3]);
        if (state.altGeomDeg > 0.2) {
          const azRIn = state.azDeg * DEG2RAD;
          const altArcIn = [];
          for (let i = 0; i <= 24; i++) {
            const a = (i / 24) * (state.altGeomDeg * DEG2RAD);
            altArcIn.push({ x: Math.cos(a) * Math.cos(azRIn), y: -Math.cos(a) * Math.sin(azRIn), z: Math.sin(a) });
          }
          drawAboveHorizonArc(altArcIn, 'rgba(253, 224, 71, 0.58)', 1.6, []);
        }
      }
      if (state.showEqArcs && !state.targetHidden && state.starVec) {
        const isSouthIn = state.latDeg < 0;
        const poleInEq = isSouthIn ? { x: -Math.cos(latIn), y: 0, z: -Math.sin(latIn) } : { x: Math.cos(latIn), y: 0, z: Math.sin(latIn) };
        const hArcIn = slerpPoints(poleInEq, state.starVec, 28);
        drawAboveHorizonArc(hArcIn, 'rgba(125, 211, 252, 0.45)', 1.3, [3, 3]);
      }
      // Astronomical Spherical Triangle (P-Z-X) directly on the real sky
      if (state.showSphTriangle && !state.targetHidden && state.starVec) {
        const isSouthIn = state.latDeg < 0;
        const absLatIn = Math.abs(state.latDeg);
        const zenithIn = { x: 0, y: 0, z: 1 };
        const poleIn = isSouthIn
          ? { x: -Math.cos(latIn), y: 0, z: -Math.sin(latIn) }
          : { x: Math.cos(latIn), y: 0, z: Math.sin(latIn) };
        const starIn = state.starVec;
        const arcPZ = [];
        for (let i = 0; i <= 28; i++) {
          const a = (absLatIn + (i / 28) * (90 - absLatIn)) * DEG2RAD;
          arcPZ.push({ x: (isSouthIn ? -1 : 1) * Math.cos(a), y: 0, z: Math.sin(a) });
        }
        const arcZX = slerpPoints(zenithIn, starIn, 32);
        const arcXP = slerpPoints(starIn, poleIn, 32);

        const poly3D = [...arcPZ, ...arcZX.slice(1), ...arcXP.slice(1)];
        const allAbove = poly3D.every((pt) => pt.z >= -0.02);
        if (allAbove) {
          const polyProj = poly3D.map((pt) => project3D(pt, cx, cy, R));
          let polyOk = polyProj.every((p) => p.visible);
          if (polyOk) {
            for (let i = 1; i < polyProj.length; i++) {
              if (Math.hypot(polyProj[i].px - polyProj[i - 1].px, polyProj[i].py - polyProj[i - 1].py) > curInsideMaxJump) {
                polyOk = false; break;
              }
            }
          }
          if (polyOk) {
            ctx.save();
            ctx.beginPath();
            polyProj.forEach((p, idx) => {
              if (idx === 0) ctx.moveTo(p.px, p.py);
              else ctx.lineTo(p.px, p.py);
            });
            ctx.closePath();
            ctx.fillStyle = isNv ? 'rgba(220, 38, 38, 0.14)' : 'rgba(45, 212, 191, 0.12)';
            ctx.fill();
            ctx.restore();
          }
        }

        drawAboveHorizonArc(arcPZ, '#2dd4bf', 2.2, []);
        drawAboveHorizonArc(arcXP, '#e879f9', 2.2, []);
        drawAboveHorizonArc(arcZX, '#fde047', 2.5, []);

        const sidePZDeg = 90 - absLatIn;
        const sidePXDeg = isSouthIn ? (90 + state.effDecDeg) : (90 - state.effDecDeg);
        const signedHaDeg = state.haDeg <= 180 ? state.haDeg : state.haDeg - 360;
        const haParts = degToHmsParts(state.haDeg);
        if (sidePZDeg > 5 && sidePXDeg > 5) {
          const rhoDeg = Math.min(18, Math.max(8, Math.min(sidePZDeg, sidePXDeg) * 0.3));
          const decWedge = (isSouthIn ? -(90 - rhoDeg) : (90 - rhoDeg)) * DEG2RAD;
          const wedgeSteps = Math.max(10, Math.round(Math.abs(signedHaDeg) / 5));
          const wedgePts = [];
          for (let i = 0; i <= wedgeSteps; i++) {
            const hStep = (i / wedgeSteps) * (signedHaDeg * DEG2RAD);
            wedgePts.push({
              x: Math.sin(decWedge) * Math.cos(latIn) - Math.cos(decWedge) * Math.sin(latIn) * Math.cos(hStep),
              y: Math.cos(decWedge) * Math.sin(hStep),
              z: Math.sin(decWedge) * Math.sin(latIn) + Math.cos(decWedge) * Math.cos(latIn) * Math.cos(hStep)
            });
          }
          drawAboveHorizonArc(wedgePts, '#38bdf8', 1.8, [2, 2]);
          const midH = 0.5 * (signedHaDeg * DEG2RAD);
          const rhoLbl = Math.min(26, rhoDeg * 1.45);
          const decLabel = (isSouthIn ? -(90 - rhoLbl) : (90 - rhoLbl)) * DEG2RAD;
          const haLabelVec = {
            x: Math.sin(decLabel) * Math.cos(latIn) - Math.cos(decLabel) * Math.sin(latIn) * Math.cos(midH),
            y: Math.cos(decLabel) * Math.sin(midH),
            z: Math.sin(decLabel) * Math.sin(latIn) + Math.cos(decLabel) * Math.cos(latIn) * Math.cos(midH)
          };
          if (haLabelVec.z >= 0) {
            const pHaLbl = project3D(haLabelVec, cx, cy, R);
            if (isOnScreen(pHaLbl, w, h, 40)) {
              drawHaloLabel(ctx, `HA ${pad2(haParts.h)}h ${pad2(haParts.m)}m`, pHaLbl.px, pHaLbl.py, isNv ? '#fca5a5' : '#7dd3fc', '600 10px "IBM Plex Sans Thai", "Sarabun", "Kanit", sans-serif', 0.90);
            }
          }
        }
        if (sidePZDeg > 8) {
          const pzVec = arcPZ[Math.floor(arcPZ.length / 2)];
          if (pzVec.z >= 0) {
            const mPZ = project3D(pzVec, cx, cy, R);
            const pzTag = isSouthIn ? `PZ(SCP) ${sidePZDeg.toFixed(1)}°` : `PZ ${sidePZDeg.toFixed(1)}°`;
            if (isOnScreen(mPZ, w, h, 36)) drawHaloLabel(ctx, pzTag, mPZ.px, mPZ.py - 8, isNv ? '#fca5a5' : '#5eead4', '600 10px "IBM Plex Sans Thai", "Sarabun", "Kanit", sans-serif', 0.92);
          }
        }
        if (sidePXDeg > 8) {
          const pxVec = arcXP[Math.floor(arcXP.length / 2)];
          if (pxVec.z >= 0) {
            const mPX = project3D(pxVec, cx, cy, R);
            if (isOnScreen(mPX, w, h, 36)) drawHaloLabel(ctx, `PX ${sidePXDeg.toFixed(1)}°`, mPX.px, mPX.py - 8, isNv ? '#fca5a5' : '#f0abfc', '600 10px "IBM Plex Sans Thai", "Sarabun", "Kanit", sans-serif', 0.92);
          }
        }
        const sideZXDeg = 90 - state.altGeomDeg;
        if (sideZXDeg > 8) {
          const zxVec = arcZX[Math.floor(arcZX.length / 2)];
          if (zxVec.z >= 0) {
            const mZX = project3D(zxVec, cx, cy, R);
            if (isOnScreen(mZX, w, h, 36)) drawHaloLabel(ctx, `ZX ${sideZXDeg.toFixed(1)}°`, mZX.px, mZX.py - 8, isNv ? '#fecaca' : '#fde047', '600 10px "IBM Plex Sans Thai", "Sarabun", "Kanit", sans-serif', 0.92);
          }
        }
      }

      // Layer 3: Stellarium-grade real starfield, constellations, Sun, Moon, planets & target
      const starVis = isNv ? 1.0 : (1.0 - smooth(-11, 2, sunAlt));
      const SPECTRAL_COL = {
        betelgeuse: '#ffb47a', antares: '#ff9e6d', aldebaran: '#ffba82', arcturus: '#ffc28f',
        capella: '#fff1c4', pollux: '#ffe5b8', polaris: '#fff2d0', procyon: '#fff7e0',
        rigel: '#bfdfff', bellatrix: '#c6e0ff', alnilam: '#bfdfff', alnitak: '#bfdfff',
        saiph: '#c6e0ff', mintaka: '#c6e0ff', spica: '#bcdbff', acrux: '#bfdfff',
        mimosa: '#bfdfff', sirius: '#e6f2ff', vega: '#e6f2ff', deneb: '#eaf4ff',
        altair: '#edf4ff', fomalhaut: '#eaf4ff', canopus: '#fff6e4', regulus: '#cde2ff'
      };

      const skyKey = `${state.lstDeg.toFixed(3)}|${state.latDeg.toFixed(3)}|${state.usePrecession}|${Math.floor(state.jd)}`;
      if (skyKey !== insideSkyCacheKey || !insideSkyCacheData) {
        const starMap = {};
        const starList = [];
        for (const [key, st] of Object.entries(SKY_STARS)) {
          const eq = state.usePrecession ? precessJ2000ToDate(st.ra, st.dec, state.jd) : { raDeg: st.ra, decDeg: st.dec };
          const hv = eqToHorizVector(eq.raDeg, eq.decDeg, state.lstDeg, state.latDeg);
          const item = { key, st, vec: { x: hv.x, y: hv.y, z: hv.z }, altDeg: hv.altDeg };
          starMap[key] = item;
          starList.push(item);
        }
        const conList = CONSTELLATIONS.map((con) => {
          let cxSum = 0, cySum = 0, czSum = 0, cnt = 0;
          const seen = new Set(con.stars || []);
          (con.lines || []).forEach(([k1, k2]) => { seen.add(k1); seen.add(k2); });
          seen.forEach((k) => {
            const sItem = starMap[k];
            if (sItem) { cxSum += sItem.vec.x; cySum += sItem.vec.y; czSum += sItem.vec.z; cnt++; }
          });
          const edges = (con.lines || [])
            .map(([k1, k2]) => [starMap[k1], starMap[k2]])
            .filter(([a, b]) => a && b);
          const norm = Math.hypot(cxSum, cySum, czSum) || 1;
          return {
            con,
            label: formatConstLabel(con.name),
            edges,
            centVec: cnt > 0 ? { x: cxSum / norm, y: cySum / norm, z: czSum / norm } : null
          };
        });
        insideSkyCacheKey = skyKey;
        insideSkyCacheData = { starMap, starList, conList };
      }

      const activeTargetLower = (!state.targetHidden && state.convDir === 'eq2horiz') ? getTargetDisplayName().toLowerCase() : '';
      const activeBuiltinId = (!state.targetHidden && state.convDir === 'eq2horiz') ? state.selectedStarId : '';
      const showConstLinesIn = state.show3DConstLines !== false;
      const showConstNamesIn = state.show3DConstNames !== false;
      const showStarNamesIn = state.show3DConstStarNames !== false;
      const showObjLabelsIn = state.showInsideObjectLabels !== false;

      if (starVis > 0.04) {
        // 3a. Soft Constellation stick lines (honors #chk3DConstLines)
        if (showConstLinesIn) {
          ctx.save();
          ctx.strokeStyle = isNv ? `rgba(220, 38, 38, ${(0.28 * starVis).toFixed(3)})` : `rgba(147, 197, 253, ${(0.28 * starVis).toFixed(3)})`;
          ctx.lineWidth = 0.9;
          ctx.setLineDash([]);
          ctx.beginPath();
          insideSkyCacheData.conList.forEach((entry) => {
            entry.edges.forEach(([s1, s2]) => {
              if (s1.altDeg < -1.5 && s2.altDeg < -1.5) return;
              const p1 = project3D(s1.vec, cx, cy, R);
              const p2 = project3D(s2.vec, cx, cy, R);
              if (!p1.visible || !p2.visible) return;
              if (Math.hypot(p2.px - p1.px, p2.py - p1.py) > curInsideMaxJump) return;
              ctx.moveTo(p1.px, p1.py);
              ctx.lineTo(p2.px, p2.py);
            });
          });
          ctx.stroke();
          ctx.restore();
        }

        // 3b-i. Real Hipparcos J2000 Starfield (~5,044 stars down to mag +6.0, 3x3 matrix)
        if (mag6Buf) {
          const m = buildEqToHorizMatrix(state.lstDeg, state.latDeg, state.usePrecession, state.jd);
          const faintVis = isNv ? 1.0 : (1.0 - smooth(-14, -4, sunAlt));
          const cnt = mag6Colors.length;
          ctx.save();
          for (let i = 0; i < cnt; i++) {
            const o = i * 5;
            const ex = mag6Buf[o], ey = mag6Buf[o + 1], ez = mag6Buf[o + 2];
            const mag = mag6Buf[o + 3];
            if (mag > 4.2 && faintVis < 0.05) continue;
            const zh = m[6] * ex + m[7] * ey + m[8] * ez;
            if (zh < -0.01) continue;
            const xh = m[0] * ex + m[1] * ey + m[2] * ez;
            const yh = m[3] * ex + m[4] * ey + m[5] * ez;
            const ps = project3D({ x: xh, y: yh, z: zh }, cx, cy, R);
            if (!isOnScreen(ps, w, h, 8)) continue;
            const sCol = isNv ? '#fca5a5' : mag6Colors[i];
            if (mag <= 1.5) {
              const rad = clamp(3.3 - mag * 0.48, 2.1, 3.8);
              const al = clamp(starVis * 0.96, 0.2, 0.98);
              if (!isNv) {
                const gR = rad * 3.8;
                const sg = ctx.createRadialGradient(ps.px, ps.py, 0, ps.px, ps.py, gR);
                sg.addColorStop(0, sCol);
                sg.addColorStop(0.28, `rgba(226, 240, 255, ${(0.34 * al).toFixed(3)})`);
                sg.addColorStop(1, 'rgba(15, 23, 42, 0)');
                ctx.globalAlpha = 0.62 * starVis;
                ctx.fillStyle = sg;
                ctx.beginPath();
                ctx.arc(ps.px, ps.py, gR, 0, Math.PI * 2);
                ctx.fill();
              }
              ctx.globalAlpha = al;
              ctx.fillStyle = sCol;
              ctx.beginPath();
              ctx.arc(ps.px, ps.py, rad, 0, Math.PI * 2);
              ctx.fill();
            } else if (mag <= 4.0) {
              const rad = clamp(2.15 - (mag - 1.5) * 0.36, 1.15, 2.15);
              ctx.globalAlpha = clamp(starVis * (0.90 - (mag - 1.5) * 0.14), 0.18, 0.92);
              ctx.fillStyle = sCol;
              ctx.beginPath();
              ctx.arc(ps.px, ps.py, rad, 0, Math.PI * 2);
              ctx.fill();
            } else {
              const rad = clamp(1.12 - (mag - 4.0) * 0.22, 0.55, 1.12);
              ctx.globalAlpha = clamp(faintVis * starVis * (0.58 - (mag - 4.0) * 0.16), 0.10, 0.58);
              ctx.fillStyle = sCol;
              ctx.beginPath();
              ctx.arc(ps.px, ps.py, rad, 0, Math.PI * 2);
              ctx.fill();
            }
          }
          ctx.restore();
        }

        // 3b-ii. Hit targets & labels from SKY_STARS (no duplicate bright blob if mag6Buf loaded)
        const labeledBright = [];
        insideSkyCacheData.starList.forEach(({ key, st, vec, altDeg }) => {
          if (altDeg < -0.5) return;
          const ps = project3D(vec, cx, cy, R);
          if (!isOnScreen(ps, w, h, 24)) return;
          last3DHitItems.push({ kind: 'skyStar', key, px: ps.px, py: ps.py });
          const mag = st.mag ?? 2.8;
          const rad = clamp(3.3 - mag * 0.45, 0.95, 3.8);
          const sCol = isNv ? '#fca5a5' : (SPECTRAL_COL[key] || '#eef4ff');
          if (!mag6Buf) {
            const alpha = clamp(starVis * (0.98 - Math.max(0, mag) * 0.08), 0.15, 0.98);
            ctx.save();
            ctx.globalAlpha = alpha;
            ctx.beginPath();
            ctx.arc(ps.px, ps.py, rad, 0, Math.PI * 2);
            ctx.fillStyle = sCol;
            ctx.fill();
            ctx.restore();
          }

          const mappedId = BUILTIN_BY_SKYKEY[key];
          if (showStarNamesIn && st.name && mag <= 1.5 && mappedId !== activeBuiltinId && (!activeTargetLower || !activeTargetLower.includes(st.name.toLowerCase()))) {
            labeledBright.push({ name: st.name, px: ps.px, py: ps.py - (rad + 8), col: sCol });
          }
        });

        // Subtle constellation labels & bright star labels (collision-guarded)
        if (showConstNamesIn) {
          insideSkyCacheData.conList.forEach((entry) => {
            if (!entry.centVec || entry.centVec.z < 0.08) return;
            const pCent = project3D(entry.centVec, cx, cy, R);
            if (isOnScreen(pCent, w, h, 40)) {
              drawHaloLabel(ctx, entry.label, pCent.px, pCent.py, isNv ? '#f87171' : '#7dd3fc', '600 9.5px "IBM Plex Sans Thai", "Sarabun", "Kanit", sans-serif', 0.62 * starVis);
            }
          });
        }
        if (showStarNamesIn) {
          labeledBright.forEach((lb) => {
            drawHaloLabel(ctx, lb.name, lb.px, lb.py, isNv ? '#fca5a5' : '#e2e8f0', '500 9.5px "IBM Plex Sans Thai", "Sarabun", "Kanit", sans-serif', 0.80 * starVis);
          });
        }
      }

      // 3c. Sun, Moon & 5 Naked-Eye Planets above horizon (honors showSunMoon & showPlanets)
      if (state.showSunMoon !== false && state.sunVec && state.sunAltDeg >= -1.5) {
        const pSun = project3D(state.sunVec, cx, cy, R);
        if (isOnScreen(pSun, w, h, 36)) {
          const sunR = 7.5;
          if (!isNv) {
            const sg = ctx.createRadialGradient(pSun.px, pSun.py, 2, pSun.px, pSun.py, 32);
            sg.addColorStop(0, 'rgba(255, 250, 210, 0.92)');
            sg.addColorStop(0.35, 'rgba(251, 191, 36, 0.42)');
            sg.addColorStop(1, 'rgba(251, 191, 36, 0)');
            ctx.fillStyle = sg;
            ctx.beginPath();
            ctx.arc(pSun.px, pSun.py, 32, 0, Math.PI * 2);
            ctx.fill();
          }
          if (!isNv && root.GGieAstro3D?.drawSun2D) {
            root.GGieAstro3D.drawSun2D(ctx, pSun.px, pSun.py, sunR, { printWhite: false });
          } else {
            ctx.beginPath();
            ctx.arc(pSun.px, pSun.py, sunR, 0, Math.PI * 2);
            ctx.fillStyle = isNv ? '#ef4444' : '#fef08a';
            ctx.fill();
          }
          if (showObjLabelsIn) {
            drawHaloLabel(ctx, 'ดวงอาทิตย์', pSun.px, pSun.py - 14, isNv ? '#fca5a5' : '#fde68a', '600 10px "IBM Plex Sans Thai", "Sarabun", "Kanit", sans-serif', 0.92);
          }
        }
      }
      if (state.showSunMoon !== false && state.moonVec && state.moonAltDeg >= -1.5) {
        const pMoon = project3D(state.moonVec, cx, cy, R);
        if (isOnScreen(pMoon, w, h, 36)) {
          ctx.beginPath();
          ctx.arc(pMoon.px, pMoon.py, 6.2, 0, Math.PI * 2);
          ctx.fillStyle = isNv ? '#b91c1c' : '#e2e8f0';
          ctx.fill();
          if (showObjLabelsIn) {
            drawHaloLabel(ctx, 'ดวงจันทร์', pMoon.px, pMoon.py - 13, isNv ? '#fca5a5' : '#e2e8f0', '600 10px "IBM Plex Sans Thai", "Sarabun", "Kanit", sans-serif', 0.88);
          }
        }
      }
      if (state.showPlanets !== false && Array.isArray(state.planets) && starVis > 0.08) {
        state.planets.forEach((pl) => {
          if (!state.targetHidden && state.convDir === 'eq2horiz' && pl.id === state.selectedStarId) return;
          if (pl.altDeg < -0.5) return;
          const pp = project3D(pl.vec, cx, cy, R);
          if (!isOnScreen(pp, w, h, 28)) return;
          last3DHitItems.push({ kind: 'preset', id: pl.id, px: pp.px, py: pp.py });
          ctx.beginPath();
          ctx.arc(pp.px, pp.py, 3.8, 0, Math.PI * 2);
          ctx.fillStyle = isNv ? '#f87171' : pl.color;
          ctx.fill();
          if (showObjLabelsIn) {
            drawHaloLabel(ctx, pl.shortName, pp.px, pp.py - 11, isNv ? '#fca5a5' : pl.color, '600 9.5px "IBM Plex Sans Thai", "Sarabun", "Kanit", sans-serif', 0.86 * starVis);
          }
        });
      }

      // 3d. Target star reticle & off-screen directional pointer (honors showInsideObjectLabels)
      const targetVec = state.starVec;
      if (!state.targetHidden && showObjLabelsIn && targetVec && targetVec.z >= -0.01) {
        const pTarget = project3D(targetVec, cx, cy, R);
        const rawTgt = getTargetDisplayName();
        const shortTgt = rawTgt.split(/[—•(]/)[0].trim() || rawTgt;
        if (isOnScreen(pTarget, w, h, 24)) {
          ctx.save();
          ctx.strokeStyle = isNv ? '#f87171' : '#fde047';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.arc(pTarget.px, pTarget.py, 10, 0, Math.PI * 2);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(pTarget.px, pTarget.py, 3.8, 0, Math.PI * 2);
          ctx.fillStyle = isNv ? '#fecaca' : '#fef08a';
          ctx.fill();
          ctx.restore();
          const altSign = state.altDeg >= 0 ? '+' : '';
          drawHaloLabel(ctx, `${shortTgt} • Alt ${altSign}${state.altDeg.toFixed(1)}°`, pTarget.px, pTarget.py - 17, isNv ? '#fecaca' : '#fde047', '700 11px "IBM Plex Sans Thai", "Sarabun", "Kanit", sans-serif', 0.96);
        } else {
          const cosAz = Math.cos(state.insideAz), sinAz = Math.sin(state.insideAz);
          const cosAlt = Math.cos(state.insideAlt), sinAlt = Math.sin(state.insideAlt);
          const dr = -sinAz * targetVec.x - cosAz * targetVec.y;
          const du = (-sinAlt * cosAz) * targetVec.x + (sinAlt * sinAz) * targetVec.y + cosAlt * targetVec.z;
          const dirLen = Math.hypot(dr, du) || 1;
          const vx = dr / dirLen, vy = -du / dirLen;
          const padX = Math.max(46, w * 0.5 - 64);
          const padY = Math.max(24, h * 0.5 - 120);
          const tEdge = Math.min(Math.abs(vx) > 1e-4 ? padX / Math.abs(vx) : 1e6, Math.abs(vy) > 1e-4 ? padY / Math.abs(vy) : 1e6);
          const angDeg = Math.atan2(vy, vx) * RAD2DEG;
          const arrow = (angDeg > -45 && angDeg <= 45) ? '→' : (angDeg > 45 && angDeg <= 135) ? '↓' : (angDeg > -135 && angDeg <= -45) ? '↑' : '←';
          drawHaloLabel(ctx, `${arrow} ${shortTgt}`, cx + vx * tEdge, cy + vy * tEdge, isNv ? '#fecaca' : '#fde047', '700 10.5px "IBM Plex Sans Thai", "Sarabun", "Kanit", sans-serif', 0.90);
        }
      }

      // Layer 4: 100% OPAQUE Ground & Natural Multi-Ridge Horizon Silhouette (occludes EVERYTHING Alt < 0°!)
      const ridgeH = (azr) => (
        0.45
        + 0.80 * Math.pow(0.5 + 0.5 * Math.sin(azr * 3.0 + 0.6), 1.8)
        + 0.52 * Math.pow(0.5 + 0.5 * Math.sin(azr * 7.0 - 1.1), 1.5)
        + 0.28 * (0.5 + 0.5 * Math.cos(azr * 13.0 + 2.3))
      );
      const ridgePts = [];
      for (let i = 0; i <= 144; i++) {
        const azr = (i / 144) * Math.PI * 2;
        const ar = ridgeH(azr) * DEG2RAD;
        ridgePts.push(project3D({ x: Math.cos(ar) * Math.cos(azr), y: -Math.cos(ar) * Math.sin(azr), z: Math.sin(ar) }, cx, cy, R));
      }

      const groundTopCol = isNv ? '#140202' : (sunAlt > -4 ? '#0f1c1b' : '#060d18');
      const groundBotCol = isNv ? '#080000' : (sunAlt > -4 ? '#060d0d' : '#02050b');
      const groundGrad = ctx.createLinearGradient(0, h * 0.65, 0, h);
      groundGrad.addColorStop(0, groundTopCol);
      groundGrad.addColorStop(1, groundBotCol);

      // Exact conformal stereographic horizon-loop polygon (ZERO stripes at any pitch/FOV!)
      const cosAzG = Math.cos(state.insideAz), sinAzG = Math.sin(state.insideAz);
      const cosAltG = Math.cos(state.insideAlt), sinAltG = Math.sin(state.insideAlt);
      const projectRidgeClamped = (v) => {
        const f = v.x * (cosAltG * cosAzG) + v.y * (-cosAltG * sinAzG) + v.z * sinAltG;
        const r = v.x * (-sinAzG) + v.y * (-cosAzG);
        const u = v.x * (-sinAltG * cosAzG) + v.y * (sinAltG * sinAzG) + v.z * cosAltG;
        const s = 2 / Math.max(0.008, 1 + f);
        return { px: cx + r * s * curInsideFocal, py: cy - u * s * curInsideFocal };
      };
      const ridgeLoop = [];
      const ridgeSteps = 180;
      for (let i = 0; i <= ridgeSteps; i++) {
        const azr = (i / ridgeSteps) * Math.PI * 2;
        const ar = ridgeH(azr) * DEG2RAD;
        ridgeLoop.push(projectRidgeClamped({ x: Math.cos(ar) * Math.cos(azr), y: -Math.cos(ar) * Math.sin(azr), z: Math.sin(ar) }));
      }

      ctx.save();
      ctx.fillStyle = groundGrad;
      const camAltDeg = state.insideAlt * RAD2DEG;
      if (camAltDeg > 1.8) {
        // Case A: Looking UP into sky — sky is inside closed horizon loop, ground is outside
        ctx.beginPath();
        ctx.rect(-40, -40, w + 80, h + 80);
        for (let i = 0; i <= ridgeSteps; i++) {
          const p = ridgeLoop[i];
          if (i === 0) ctx.moveTo(p.px, p.py);
          else ctx.lineTo(p.px, p.py);
        }
        ctx.closePath();
        ctx.fill('evenodd');
      } else if (camAltDeg < -1.8) {
        // Case B: Looking DOWN into ground — ground is inside closed horizon loop
        ctx.beginPath();
        for (let i = 0; i <= ridgeSteps; i++) {
          const p = ridgeLoop[i];
          if (i === 0) ctx.moveTo(p.px, p.py);
          else ctx.lineTo(p.px, p.py);
        }
        ctx.closePath();
        ctx.fill();
      } else {
        // Case C: Nearly horizontal — monotonic relative azimuth sweep left-to-right (avoids antipode!)
        const monoPts = [];
        for (let i = 0; i <= 120; i++) {
          const azr = state.insideAz + (-150 + (i / 120) * 300) * DEG2RAD;
          const ar = ridgeH(azr) * DEG2RAD;
          monoPts.push(projectRidgeClamped({ x: Math.cos(ar) * Math.cos(azr), y: -Math.cos(ar) * Math.sin(azr), z: Math.sin(ar) }));
        }
        ctx.beginPath();
        ctx.moveTo(monoPts[0].px - 60, h + 60);
        ctx.lineTo(monoPts[0].px - 60, monoPts[0].py);
        for (let i = 0; i < monoPts.length; i++) ctx.lineTo(monoPts[i].px, monoPts[i].py);
        ctx.lineTo(monoPts[monoPts.length - 1].px + 60, monoPts[monoPts.length - 1].py);
        ctx.lineTo(monoPts[monoPts.length - 1].px + 60, h + 60);
        ctx.closePath();
        ctx.fill();
      }

      // Soft mountain-ridge silhouette rim line
      ctx.beginPath();
      let pen = false;
      for (let i = 0; i < ridgePts.length - 1; i++) {
        const a = ridgePts[i], b = ridgePts[i + 1];
        if (!a.visible || !b.visible || Math.hypot(b.px - a.px, b.py - a.py) > curInsideMaxJump) {
          pen = false; continue;
        }
        if (!pen) { ctx.moveTo(a.px, a.py); pen = true; }
        ctx.lineTo(b.px, b.py);
      }
      ctx.strokeStyle = isNv
        ? 'rgba(185, 28, 28, 0.55)'
        : (showHorizonDisc ? 'rgba(52, 211, 153, 0.36)' : 'rgba(52, 211, 153, 0.14)');
      ctx.lineWidth = showHorizonDisc ? 1.35 : 0.9;
      ctx.stroke();
      ctx.restore();

      // Layer 5: Clean Horizon Compass Labels (N, NE, E, SE, S, SW, W, NW) & NCP / Z
      const s45In = Math.SQRT1_2;
      const inMarkers = [
        { v: { x: 1, y: 0, z: 0 }, text: 'N', color: '#34d399', bold: true, tick: true },
        { v: { x: s45In, y: -s45In, z: 0 }, text: 'NE', color: '#6ee7b7', bold: false, tick: true },
        { v: { x: 0, y: -1, z: 0 }, text: 'E', color: '#6ee7b7', bold: true, tick: true },
        { v: { x: -s45In, y: -s45In, z: 0 }, text: 'SE', color: '#6ee7b7', bold: false, tick: true },
        { v: { x: -1, y: 0, z: 0 }, text: 'S', color: '#6ee7b7', bold: true, tick: true },
        { v: { x: -s45In, y: s45In, z: 0 }, text: 'SW', color: '#6ee7b7', bold: false, tick: true },
        { v: { x: 0, y: 1, z: 0 }, text: 'W', color: '#6ee7b7', bold: true, tick: true },
        { v: { x: s45In, y: s45In, z: 0 }, text: 'NW', color: '#6ee7b7', bold: false, tick: true }
      ];
      inMarkers.forEach((m) => {
        const p = project3D(m.v, cx, cy, R);
        if (!isOnScreen(p, w, h, 36)) return;
        if (m.tick) {
          ctx.beginPath();
          ctx.moveTo(p.px, p.py - 3);
          ctx.lineTo(p.px, p.py + 5);
          ctx.strokeStyle = isNv ? 'rgba(248, 113, 113, 0.7)' : 'rgba(52, 211, 153, 0.55)';
          ctx.lineWidth = m.bold ? 1.5 : 1.0;
          ctx.stroke();
        }
        drawHaloLabel(ctx, m.text, p.px, p.py + 16, isNv ? '#fca5a5' : m.color, m.bold ? '700 12px "IBM Plex Sans Thai", "Sarabun", "Kanit", sans-serif' : '600 10px "IBM Plex Sans Thai", "Sarabun", "Kanit", sans-serif', 0.94);
      });
      if (showPoleAxis || state.showSphTriangle) {
        const ncpIn = { x: Math.cos(latIn), y: 0, z: Math.sin(latIn) };
        if (ncpIn.z > 0.02) {
          const pn = project3D(ncpIn, cx, cy, R);
          if (isOnScreen(pn, w, h, 36)) drawHaloLabel(ctx, 'NCP', pn.px, pn.py - 10, '#38bdf8', '700 10.5px "IBM Plex Sans Thai", "Sarabun", "Kanit", sans-serif', 0.85);
        } else if (latIn < 0) {
          const scpInLbl = { x: -Math.cos(latIn), y: 0, z: -Math.sin(latIn) };
          if (scpInLbl.z > 0.02) {
            const ps = project3D(scpInLbl, cx, cy, R);
            if (isOnScreen(ps, w, h, 36)) drawHaloLabel(ctx, 'SCP', ps.px, ps.py - 10, '#38bdf8', '700 10.5px "IBM Plex Sans Thai", "Sarabun", "Kanit", sans-serif', 0.85);
          }
        }
      }
      if (showMeridianZenith || state.showSphTriangle) {
        const pz = project3D({ x: 0, y: 0, z: 1 }, cx, cy, R);
        if (isOnScreen(pz, w, h, 36)) drawHaloLabel(ctx, 'Z', pz.px, pz.py + 14, '#e2e8f0', '700 11px "IBM Plex Sans Thai", "Sarabun", "Kanit", sans-serif', 0.85);
      }

      ctx.restore();
      if (isNv && canvas.width > 0 && canvas.height > 0) {
        const tmp = document.createElement('canvas');
        tmp.width = canvas.width; tmp.height = canvas.height;
        tmp.getContext('2d').drawImage(canvas, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.save(); ctx.filter = 'url(#nightVisionFilter)'; ctx.drawImage(tmp, 0, 0); ctx.restore();
      }
      return;
    } else {
      // 1. Outside Sphere / Upper Horizon Dome Silhouette
      const sphereGrad = ctx.createRadialGradient(cx - R * 0.25, cy - R * 0.25, R * 0.1, cx, cy, R * 1.04);
      if (isNv) {
        sphereGrad.addColorStop(0, 'rgba(185, 28, 28, 0.12)');
        sphereGrad.addColorStop(0.8, 'rgba(127, 29, 29, 0.14)');
        sphereGrad.addColorStop(1, 'rgba(220, 38, 38, 0.26)');
      } else if (isLight) {
        sphereGrad.addColorStop(0, 'rgba(56, 189, 248, 0.09)');
        sphereGrad.addColorStop(0.8, 'rgba(15, 23, 42, 0.22)');
        sphereGrad.addColorStop(1, 'rgba(148, 163, 184, 0.26)');
      } else {
        sphereGrad.addColorStop(0, 'rgba(56, 189, 248, 0.08)');
        sphereGrad.addColorStop(0.8, 'rgba(30, 58, 138, 0.12)');
        sphereGrad.addColorStop(1, 'rgba(148, 163, 184, 0.22)');
      }
      const kPersp = 0.14;
      const rLimb = R / Math.sqrt(1 - kPersp * kPersp);
      ctx.beginPath();
      if (isDome) {
        const domeEl = Math.max(0, state.camEl);
        const cosE = Math.cos(domeEl);
        const sinE = Math.sin(domeEl);
        const sinPhiJoin = kPersp / Math.max(1e-6, cosE);
        if (sinPhiJoin >= 0.9999) {
          horizPts.forEach((pt, idx) => {
            const p = project3D(pt, cx, cy, R);
            if (idx === 0) ctx.moveTo(p.px, p.py);
            else ctx.lineTo(p.px, p.py);
          });
        } else {
          const phiR = Math.asin(sinPhiJoin);
          const phiL = Math.PI - phiR;
          const sxR = Math.cos(phiR);
          const syJoin = -kPersp * Math.tan(domeEl);
          const invDen = 1 / (1 - kPersp * kPersp);
          const aRight = Math.atan2(-syJoin * invDen, sxR * invDen);
          const aLeft = Math.atan2(-syJoin * invDen, -sxR * invDen);
          ctx.arc(cx, cy, rLimb, aLeft, aRight, false);
          const steps = 48;
          for (let i = 0; i <= steps; i++) {
            const phi = phiR + (phiL - phiR) * (i / steps);
            const sx = Math.cos(phi);
            const horizDepth = Math.sin(phi);
            const sy = -horizDepth * sinE;
            const depth = horizDepth * cosE;
            const persp = 1 / (1 - depth * kPersp);
            ctx.lineTo(cx + sx * R * persp, cy - sy * R * persp);
          }
        }
        ctx.closePath();
        ctx.strokeStyle = isNv ? 'rgba(220, 38, 38, 0.24)' : (isLight ? 'rgba(51, 65, 85, 0.24)' : 'rgba(148, 163, 184, 0.24)');
        ctx.lineWidth = 1.1;
        ctx.fillStyle = sphereGrad;
        ctx.fill();
        ctx.stroke();
      } else {
        ctx.arc(cx, cy, rLimb, 0, Math.PI * 2);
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
          drawHaloLabel(ctx, `ขอบดาวค้างฟ้า (${(decCirc * RAD2DEG >= 0 ? '+' : '') + (decCirc * RAD2DEG).toFixed(1)}°)`, pC.px, pC.py - 8, '#6ee7b7', '600 10px "IBM Plex Sans Thai", "Sarabun", "Kanit", sans-serif', 0.9);
        }
        if ((!isDome || nPt.z >= 0) && isOnScreen(pN, w, h, 40)) {
          drawHaloLabel(ctx, `ขอบดาวไม่ขึ้น (${(decNever * RAD2DEG >= 0 ? '+' : '') + (decNever * RAD2DEG).toFixed(1)}°)`, pN.px, pN.py + 8, '#fda4af', '600 10px "IBM Plex Sans Thai", "Sarabun", "Kanit", sans-serif', 0.85);
        }
      }
    }

    // 4e. Galactic Plane (b = 0°), Galactic Center (GC) & North Galactic Pole (NGP) (shared cache!)
    if (state.showGalactic) {
      ensureGalacticCache(stepsCircle);

      drawSampledCurve(ctx, galCachePts, cx, cy, R, '#c084fc', 'rgba(192, 132, 252, 0.28)', 1.7, [5, 4]);

      const pGC = project3D(galCacheGC, cx, cy, R);
      if ((!isDome || galCacheGC.z >= 0) && isOnScreen(pGC, w, h, 36)) {
        ctx.globalAlpha = (isInside || pGC.depth >= -0.05) ? 1.0 : 0.40;
        ctx.beginPath();
        ctx.arc(pGC.px, pGC.py, 4.0, 0, Math.PI * 2);
        ctx.fillStyle = '#e879f9';
        ctx.fill();
        ctx.globalAlpha = 1.0;
        drawHaloLabel(ctx, 'GC (ใจกลางดาราจักร)', pGC.px, pGC.py - 11, '#f0abfc', '600 10px "IBM Plex Sans Thai", "Sarabun", "Kanit", sans-serif', (isInside || pGC.depth >= -0.05) ? 0.92 : 0.45);
      }

      const pNGP = project3D(galCacheNGP, cx, cy, R);
      if ((!isDome || galCacheNGP.z >= 0) && isOnScreen(pNGP, w, h, 36)) {
        ctx.globalAlpha = (isInside || pNGP.depth >= -0.05) ? 1.0 : 0.40;
        ctx.beginPath();
        ctx.arc(pNGP.px, pNGP.py, 3.4, 0, Math.PI * 2);
        ctx.fillStyle = '#c084fc';
        ctx.fill();
        ctx.globalAlpha = 1.0;
        drawHaloLabel(ctx, 'NGP', pNGP.px, pNGP.py - 11, '#d8b4fe', '700 10.5px "IBM Plex Sans Thai", "Sarabun", "Kanit", sans-serif', (isInside || pNGP.depth >= -0.05) ? 0.92 : 0.45);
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
          drawHaloLabel(ctx, 'γ 0ʰ', pAries.px, pAries.py - 11, '#7dd3fc', '600 10px "Sarabun", "Kanit", "Noto Sans Thai", monospace, sans-serif', 0.9);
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
          drawHaloLabel(ctx, `Alt ${altSign}${dispAlt.toFixed(1)}°`, pAltMid.px, pAltMid.py, '#fde68a', '600 10px "IBM Plex Sans Thai", "Sarabun", "Kanit", sans-serif', 0.9);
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
          drawHaloLabel(ctx, `${zPrefix} ${zDeg.toFixed(1)}°`, pZdMid.px, pZdMid.py, '#c4b5fd', '600 10px "IBM Plex Sans Thai", "Sarabun", "Kanit", sans-serif', 0.92);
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

    // 7. Observer Center — exact origin dot + compact flat compass ring at (0, 0, 0)
    // Every star vector, Alt, Az, and N-S/E-W/Z-Na intersection originates strictly at (0, 0, 0)!
    const pStar = project3D(star, cx, cy, R);
    if (!isInside) {
      const pOrigin = project3D({ x: 0, y: 0, z: 0 }, cx, cy, R);
      const discR = clamp(R * 0.068, 10, 16);
      const discFrac = discR / Math.max(1, R);
      const cPts = [];
      for (let i = 0; i <= 32; i++) {
        const a = (i / 32) * Math.PI * 2;
        cPts.push({ x: Math.cos(a) * discFrac, y: Math.sin(a) * discFrac, z: 0 });
      }
      ctx.beginPath();
      cPts.forEach((pt, idx) => {
        const pr = project3D(pt, cx, cy, R);
        if (idx === 0) ctx.moveTo(pr.px, pr.py);
        else ctx.lineTo(pr.px, pr.py);
      });
      ctx.closePath();
      ctx.fillStyle = isNv ? 'rgba(127, 29, 29, 0.45)' : (isLight ? 'rgba(16, 185, 129, 0.18)' : 'rgba(6, 78, 59, 0.45)');
      ctx.fill();
      ctx.strokeStyle = isNv ? '#f87171' : (isLight ? '#059669' : '#34d399');
      ctx.lineWidth = 1.2;
      ctx.stroke();

      const dirs = [
        { x: 1, y: 0, col: isNv ? '#fca5a5' : '#34d399' },
        { x: -1, y: 0, col: isNv ? '#ef4444' : 'rgba(148, 163, 184, 0.7)' },
        { x: 0, y: -1, col: isNv ? '#ef4444' : 'rgba(148, 163, 184, 0.7)' },
        { x: 0, y: 1, col: isNv ? '#ef4444' : 'rgba(148, 163, 184, 0.7)' }
      ];
      dirs.forEach((d) => {
        const p1 = project3D({ x: d.x * discFrac * 0.35, y: d.y * discFrac * 0.35, z: 0 }, cx, cy, R);
        const p2 = project3D({ x: d.x * discFrac * 0.96, y: d.y * discFrac * 0.96, z: 0 }, cx, cy, R);
        ctx.beginPath();
        ctx.moveTo(p1.px, p1.py);
        ctx.lineTo(p2.px, p2.py);
        ctx.strokeStyle = d.col;
        ctx.lineWidth = 1.25;
        ctx.stroke();
      });

      if (!state.targetHidden && (!isDome || star.z >= 0)) {
        ctx.beginPath();
        ctx.moveTo(pOrigin.px, pOrigin.py);
        ctx.lineTo(pStar.px, pStar.py);
        ctx.strokeStyle = state.altDeg >= 0 ? 'rgba(253, 224, 71, 0.80)' : 'rgba(248, 113, 113, 0.60)';
        ctx.lineWidth = 1.65;
        ctx.stroke();
      }

      // Centered reference dot right at (0, 0, 0)
      ctx.beginPath();
      ctx.arc(pOrigin.px, pOrigin.py, 3.2, 0, Math.PI * 2);
      ctx.fillStyle = isNv ? '#fecaca' : '#34d399';
      ctx.fill();
      ctx.strokeStyle = isNv ? '#7f1d1d' : (isLight ? '#064e3b' : '#022c22');
      ctx.lineWidth = 1.1;
      ctx.stroke();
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
        m.bold ? '700 12px "IBM Plex Sans Thai", "Sarabun", "Kanit", sans-serif' : '600 10.5px "IBM Plex Sans Thai", "Sarabun", "Kanit", sans-serif',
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
              drawHaloLabel(ctx, st.name, proj.px, proj.py - (rad + 7), above ? '#e2e8f0' : '#94a3b8', '500 9.5px "IBM Plex Sans Thai", "Sarabun", "Kanit", sans-serif', above ? 0.84 : 0.45);
            }
          }
        });

        if (state.show3DConstNames && entry.centVec && (!isDome || entry.centVec.z >= 0)) {
          const pCent = project3D(entry.centVec, cx, cy, R);
          if (isOnScreen(pCent, w, h, 48) && (isInside || pCent.depth >= -0.05)) {
            const centAbove = entry.centVec.z >= -0.05;
            drawHaloLabel(ctx, entry.label, pCent.px, pCent.py, centAbove ? '#93c5fd' : '#94a3b8', '700 10.5px "IBM Plex Sans Thai", "Sarabun", "Kanit", sans-serif', centAbove ? 0.92 : 0.50);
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
          drawHaloLabel(ctx, st.shortName, ps.px, ps.py - 10, '#bae6fd', '500 10px "IBM Plex Sans Thai", "Sarabun", "Kanit", sans-serif', Math.min(0.85, alpha));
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
          drawHaloLabel(ctx, `${pl.sym} ${pl.shortName}`, pp.px, pp.py - 12, pl.color, '600 10.5px "IBM Plex Sans Thai", "Sarabun", "Kanit", sans-serif', 0.92);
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
        drawHaloLabel(ctx, 'Moon', pMoon.px, pMoon.py + 13, '#ddd6fe', '600 10px "Sarabun", "Kanit", "Noto Sans Thai", sans-serif', (isInside || pMoon.depth >= -0.05) ? 0.9 : 0.42);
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
        drawHaloLabel(ctx, 'Sun', pSun.px, pSun.py + 14, '#fdba74', '600 10px "Sarabun", "Kanit", "Noto Sans Thai", sans-serif', (isInside || pSun.depth >= -0.05) ? 0.95 : 0.42);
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
      if (state.coordPos === 'sphere') {
        drawLabelPill(
          ctx,
          `${shortNameOnly} • Az ${state.azDeg.toFixed(1)}° | Alt ${state.altDeg >= 0 ? '+' : ''}${state.altDeg.toFixed(1)}°`,
          pStar.px,
          pStar.py - 21,
          starColor,
          0.88
        );
      } else {
        drawLabelPill(ctx, `${shortNameOnly}`, pStar.px, pStar.py - 19, starColor, 0.82);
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
      drawLabelPill(ctx, `${arrow} ${getTargetDisplayName()}`, ptrX, ptrY, starColor, 0.88);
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
