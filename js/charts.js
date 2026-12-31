(function (root) {
  'use strict';

  function createChartsRenderer(deps) {
    const {
      state,
      el,
      astro,
      catalogs,
      drawLabelPill,
      setConversionDirection,
      updateStarMetaUI,
      renderOutputs
    } = deps;

    const {
      DEG2RAD,
      clamp,
      utcMsFromParts,
      mod360,
      pad2,
      formatHms,
      compassShort,
      eclipticToEq,
      eqToHorizVector,
      galacticToEqJ2000,
      gmstFromJd,
      precessJ2000ToDate,
      solarCoordsAtJd
    } = astro;

    const {
      SKY_STARS,
      CONSTELLATIONS
    } = catalogs;

    let last2DHitItems = [];
    let allSkyBuffer = null;
    let analemmaChartCacheYear = null;
    let analemmaChartCachePts = null;
    const constVertexKeys = new Set();
    CONSTELLATIONS.forEach((con) => {
      (con.stars || []).forEach((k) => constVertexKeys.add(k));
      (con.lines || []).forEach(([k1, k2]) => { constVertexKeys.add(k1); constVertexKeys.add(k2); });
    });

    // One-time precomputed Hipparcos mag <= 6.0 Float32Array for 2D All-Sky Chart
    const bvToRgbCss2D = (bv) => {
      if (bv < -0.1) return '#bfd8ff';
      if (bv < 0.15) return '#ddeaff';
      if (bv < 0.40) return '#f2f6ff';
      if (bv < 0.65) return '#fff7e8';
      if (bv < 0.95) return '#ffe8c4';
      if (bv < 1.30) return '#ffd29e';
      return '#ffb47d';
    };
    const mag6Raw2D = root.SphericalStarsMag6;
    let mag6Buf2D = null;
    let mag6Colors2D = null;
    if (mag6Raw2D && Array.isArray(mag6Raw2D.data) && mag6Raw2D.count > 0) {
      const cnt = mag6Raw2D.count;
      mag6Buf2D = new Float32Array(cnt * 5);
      mag6Colors2D = new Array(cnt);
      const d = mag6Raw2D.data;
      for (let i = 0; i < cnt; i++) {
        const raR = (d[i * 4] * 0.01) * DEG2RAD;
        const decR = (d[i * 4 + 1] * 0.01) * DEG2RAD;
        const cd = Math.cos(decR);
        mag6Buf2D[i * 5] = cd * Math.cos(raR);
        mag6Buf2D[i * 5 + 1] = cd * Math.sin(raR);
        mag6Buf2D[i * 5 + 2] = Math.sin(decR);
        mag6Buf2D[i * 5 + 3] = d[i * 4 + 2] * 0.01;
        mag6Buf2D[i * 5 + 4] = d[i * 4 + 3] * 0.01;
        mag6Colors2D[i] = bvToRgbCss2D(mag6Buf2D[i * 5 + 4]);
      }
    }

    const buildEqToHorizMatrix2D = (lstDeg, latDeg, usePrec, jd) => {
      const lstR = lstDeg * DEG2RAD;
      const latR = latDeg * DEG2RAD;
      const cL = Math.cos(lstR), sL = Math.sin(lstR);
      const cP = Math.cos(latR), sP = Math.sin(latR);
      const h00 = -sP * cL, h01 = -sP * sL, h02 = cP;
      const h10 = sL,       h11 = -cL,      h12 = 0;
      const h20 = cP * cL,  h21 = cP * sL,  h22 = sP;
      if (!usePrec) return [h00, h01, h02, h10, h11, h12, h20, h21, h22];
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

  function getChartMode() {
    if (typeof document !== 'undefined' && document.documentElement) {
      if (document.documentElement.getAttribute('data-theme') === 'night-vision') return 'night-vision';
      if (document.documentElement.getAttribute('data-color-mode') === 'light') return 'light';
    }
    if (state && (state.theme === 'night-vision' || state.theme === 'light')) return state.theme;
    return 'dark';
  }

  function applyNightVisionCanvasFilter(ctx, canvas) {
    if (!canvas || canvas.width === 0 || canvas.height === 0) return;
    const tmp = document.createElement('canvas');
    tmp.width = canvas.width;
    tmp.height = canvas.height;
    tmp.getContext('2d').drawImage(canvas, 0, 0);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.filter = 'url(#nightVisionFilter)';
    ctx.drawImage(tmp, 0, 0);
    ctx.restore();
  }

  function renderAllSkyToCanvas(canvas, size, dpr, opts = {}) {
    const exportMode = Boolean(opts.exportMode);
    const recordHits = opts.recordHits !== false && !exportMode;
    const bsize = Math.round(size * dpr);
    if (canvas.width !== bsize || canvas.height !== bsize) {
      canvas.width = bsize;
      canvas.height = bsize;
    }

    const ctx = canvas.getContext('2d');
    ctx.save();
    ctx.scale(bsize / size, bsize / size);
    ctx.clearRect(0, 0, size, size);
    if (recordHits) last2DHitItems = [];

    const chartMode = getChartMode();
    const isNv = chartMode === 'night-vision';
    const isWhite = !isNv && state.skyColorMode === 'white';
    const cx = size * 0.5;
    const cy = size * 0.5;
    const showCardinals = Boolean(state.skyShowCardinals);
    const R_outer = size * 0.484;
    const R = (exportMode && !showCardinals) ? R_outer : size * 0.436;

    // Never fill outer rectangle in export mode (keep transparent outside circle!)
    if (!exportMode && !document.body.classList.contains('sph-immersive-tab')) {
      ctx.fillStyle = isWhite ? '#ffffff' : '#07090e';
      ctx.fillRect(0, 0, size, size);
    }

    // Minimalist Graduated Azimuth Ring Bezel (only when cardinals shown or live view)
    if (!exportMode || showCardinals) {
      ctx.beginPath();
      ctx.arc(cx, cy, R_outer, 0, Math.PI * 2);
      ctx.fillStyle = isWhite ? '#fafaf9' : '#0b0e16';
      ctx.fill();
      ctx.lineWidth = 1.0;
      ctx.strokeStyle = isWhite ? '#d4d4d8' : '#272c3a';
      ctx.stroke();
    }

    // Sky dome disc inside R
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    if (isWhite) {
      ctx.fillStyle = '#ffffff';
    } else {
      const domeGrad = ctx.createRadialGradient(cx, cy, R * 0.04, cx, cy, R);
      domeGrad.addColorStop(0, '#0d1220');
      domeGrad.addColorStop(0.82, '#080b13');
      domeGrad.addColorStop(1, '#05070c');
      ctx.fillStyle = domeGrad;
    }
    ctx.fill();

    // Conformal Stereographic Overhead Projection (matches Heavens-Above):
    // Preserves true constellation shapes & angles everywhere, even near the horizon!
    // Looking UP at sky: North (Az=0°) = Top, East (Az=90°) = LEFT, South (Az=180°) = Bottom, West (Az=270°) = RIGHT
    function projAllSky(azDeg, altDeg) {
      const zRad = ((90 - clamp(altDeg, -45, 90)) / 2) * DEG2RAD;
      const r = R * Math.tan(zRad);
      const azR = azDeg * DEG2RAD;
      return {
        px: cx - r * Math.sin(azR),
        py: cy - r * Math.cos(azR)
      };
    }

    // Minimal collision tracker for clean, non-overlapping 2D chart labels
    const placedBoxes = [];
    function tryReserveBox(x, y, w, h, pad) {
      const p = pad || 2;
      const x1 = x - p, y1 = y - p, x2 = x + w + p, y2 = y + h + p;
      for (let i = 0; i < placedBoxes.length; i++) {
        const b = placedBoxes[i];
        if (x1 < b.x2 && x2 > b.x1 && y1 < b.y2 && y2 > b.y1) return false;
      }
      placedBoxes.push({ x1, y1, x2, y2 });
      return true;
    }

    // Draw refined 1°, 5°, and 10° tick marks & optional cardinal/degree numbers around bezel
    if (!exportMode || showCardinals) for (let deg = 0; deg < 360; deg += 1) {
      const azR = deg * DEG2RAD;
      const isCardinal = deg % 90 === 0;
      const isTen = deg % 10 === 0;
      const isFive = deg % 5 === 0;
      const tickLen = isCardinal ? 5.5 : (isTen ? 5 : (isFive ? 3.2 : 1.8));

      const x1 = cx - R * Math.sin(azR);
      const y1 = cy - R * Math.cos(azR);
      const x2 = cx - (R + tickLen) * Math.sin(azR);
      const y2 = cy - (R + tickLen) * Math.cos(azR);

      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.strokeStyle = isWhite
        ? (isTen ? '#27272a' : 'rgba(39, 39, 42, 0.35)')
        : (isTen ? '#64748b' : 'rgba(100, 116, 139, 0.32)');
      ctx.lineWidth = isTen ? 0.95 : 0.55;
      ctx.stroke();

      if (isTen && state.skyShowCardinals) {
        const labelR = (R + R_outer) * 0.5 + 1.2;
        const lx = cx - labelR * Math.sin(azR);
        const ly = cy - labelR * Math.cos(azR);
        ctx.save();
        ctx.translate(lx, ly);
        ctx.rotate(-azR);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        if (isCardinal) {
          const cMap = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' };
          ctx.font = `700 ${Math.max(11, Math.round(size * 0.022))}px "IBM Plex Sans Thai", "Sarabun", "Kanit", sans-serif`;
          ctx.fillStyle = isWhite ? '#09090b' : '#f4f4f5';
          ctx.fillText(cMap[deg], 0, 0);
        } else {
          ctx.font = `500 ${Math.max(8, Math.round(size * 0.0145))}px "IBM Plex Mono", "Sarabun", "Kanit", monospace, sans-serif`;
          ctx.fillStyle = isWhite ? '#71717a' : '#64748b';
          ctx.fillText(String(deg), 0, 0);
        }
        ctx.restore();
      }
    }

    // Clip celestial layers inside Horizon circle R
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.clip();

    // 1. Optional Horizon Alt/Az Grid (whisper-thin hairline circles)
    if (state.skyShowGrid) {
      [30, 60].forEach((alt) => {
        const rRing = R * Math.tan(((90 - alt) / 2) * DEG2RAD);
        ctx.beginPath();
        ctx.arc(cx, cy, rRing, 0, Math.PI * 2);
        ctx.strokeStyle = isWhite ? 'rgba(24, 24, 27, 0.09)' : 'rgba(148, 163, 184, 0.13)';
        ctx.lineWidth = 0.7;
        ctx.setLineDash([2, 4]);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = isWhite ? 'rgba(113, 113, 122, 0.6)' : 'rgba(148, 163, 184, 0.42)';
        ctx.font = '500 8.5px "IBM Plex Mono", "Sarabun", "Kanit", monospace, sans-serif';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'bottom';
        ctx.fillText(`${alt}°`, cx + 4, cy - rRing - 2);
      });

      ctx.strokeStyle = isWhite ? 'rgba(24, 24, 27, 0.07)' : 'rgba(148, 163, 184, 0.10)';
      ctx.lineWidth = 0.65;
      for (let a = 0; a < 180; a += 45) {
        if (a === 0 && state.skyShowMeridian) continue;
        const ar = a * DEG2RAD;
        ctx.beginPath();
        ctx.moveTo(cx - R * Math.sin(ar), cy - R * Math.cos(ar));
        ctx.lineTo(cx + R * Math.sin(ar), cy + R * Math.cos(ar));
        ctx.stroke();
      }

      // Subtle Zenith '+'
      ctx.strokeStyle = isWhite ? 'rgba(24, 24, 27, 0.35)' : 'rgba(226, 232, 240, 0.35)';
      ctx.lineWidth = 0.85;
      ctx.beginPath();
      ctx.moveTo(cx - 4, cy); ctx.lineTo(cx + 4, cy);
      ctx.moveTo(cx, cy - 4); ctx.lineTo(cx, cy + 4);
      ctx.stroke();
    }

    // 1b. Optional Local Meridian Line (North -> Zenith -> South)
    if (state.skyShowMeridian) {
      ctx.beginPath();
      ctx.moveTo(cx, cy - R);
      ctx.lineTo(cx, cy + R);
      ctx.strokeStyle = isWhite ? 'rgba(24, 24, 27, 0.36)' : 'rgba(226, 232, 240, 0.28)';
      ctx.lineWidth = 0.95;
      ctx.setLineDash([5, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // 2. Optional Celestial Equator
    if (state.skyShowEq) {
      ctx.beginPath();
      let started = false;
      for (let i = 0; i <= 180; i++) {
        const ra = (i / 180) * 360;
        const hv = eqToHorizVector(ra, 0, state.lstDeg, state.latDeg);
        if (hv.altDeg >= 0) {
          const p = projAllSky(hv.azDeg, hv.altDeg);
          if (!started) { ctx.moveTo(p.px, p.py); started = true; }
          else ctx.lineTo(p.px, p.py);
        } else {
          started = false;
        }
      }
      ctx.strokeStyle = isWhite ? 'rgba(3, 105, 161, 0.45)' : 'rgba(56, 189, 248, 0.38)';
      ctx.lineWidth = 1.0;
      ctx.stroke();
    }

    // 3. Optional Ecliptic
    if (state.skyShowEcl) {
      ctx.beginPath();
      let started = false;
      for (let i = 0; i <= 180; i++) {
        const lam = (i / 180) * 360;
        const eq = eclipticToEq(lam, 0, state.obliquityDeg);
        const hv = eqToHorizVector(eq.raDeg, eq.decDeg, state.lstDeg, state.latDeg);
        if (hv.altDeg >= 0) {
          const p = projAllSky(hv.azDeg, hv.altDeg);
          if (!started) { ctx.moveTo(p.px, p.py); started = true; }
          else ctx.lineTo(p.px, p.py);
        } else {
          started = false;
        }
      }
      ctx.strokeStyle = isWhite ? 'rgba(180, 83, 9, 0.50)' : 'rgba(251, 146, 60, 0.48)';
      ctx.lineWidth = 1.05;
      ctx.setLineDash([4, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Project only needed stars in SKY_STARS (within mag limit or constellation vertex)
    const projectedStars = {};
    const needLines = state.skyShowConstLines;
    Object.keys(SKY_STARS).forEach((key) => {
      const st = SKY_STARS[key];
      const isConstVertex = needLines && constVertexKeys.has(key);
      if (st.mag > state.skyMagLimit && !isConstVertex) return;
      const c = state.usePrecession ? precessJ2000ToDate(st.ra, st.dec, state.jd) : { raDeg: st.ra, decDeg: st.dec };
      const hv = eqToHorizVector(c.raDeg, c.decDeg, state.lstDeg, state.latDeg);
      const p = projAllSky(hv.azDeg, hv.altDeg);
      projectedStars[key] = { ...st, key, azDeg: hv.azDeg, altDeg: hv.altDeg, px: p.px, py: p.py };
    });

    // 4. Optional Constellation Stick Figures (crisp sky-blue hairline strokes + highlighted constellation)
    if (state.skyShowConstLines) {
      CONSTELLATIONS.forEach((con) => {
        const isHi = state.highlightedConstName && con.name === state.highlightedConstName;
        ctx.strokeStyle = isHi
          ? (isWhite ? '#0284c7' : '#38bdf8')
          : (isWhite ? 'rgba(15, 23, 42, 0.28)' : 'rgba(125, 211, 252, 0.40)');
        ctx.lineWidth = isHi ? 1.75 : 0.95;
        con.lines.forEach(([k1, k2]) => {
          const s1 = projectedStars[k1];
          const s2 = projectedStars[k2];
          if (!s1 || !s2) return;
          if (s1.altDeg < -5 && s2.altDeg < -5) return;
          ctx.beginPath();
          ctx.moveTo(s1.px, s1.py);
          ctx.lineTo(s2.px, s2.py);
          ctx.stroke();
        });
      });
    }

    // 5. Plot All ~5,044 Real Hipparcos Stars (strong magnitude contrast: quiet faint sky + glowing bright stars!)
    const sK = clamp(size / 680, 0.78, 1.15);
    const starDotRadius2D = (mag) => {
      if (mag <= 0.0) return clamp((3.15 - mag * 0.24) * sK, 2.7, 3.6);
      if (mag <= 2.5) return clamp((2.65 - mag * 0.42) * sK, 1.55, 2.65);
      if (mag <= 4.2) return clamp((1.22 - (mag - 2.5) * 0.30) * sK, 0.72, 1.22);
      return clamp((0.60 - (mag - 4.2) * 0.11) * sK, 0.36, 0.60);
    };

    if (mag6Buf2D) {
      const m = buildEqToHorizMatrix2D(state.lstDeg, state.latDeg, state.usePrecession, state.jd);
      const cnt = mag6Colors2D.length;
      const magLim = state.skyMagLimit;
      ctx.save();
      for (let i = 0; i < cnt; i++) {
        const o = i * 5;
        const mag = mag6Buf2D[o + 3];
        if (mag > magLim) continue;
        const ex = mag6Buf2D[o], ey = mag6Buf2D[o + 1], ez = mag6Buf2D[o + 2];
        const zh = m[6] * ex + m[7] * ey + m[8] * ez;
        if (zh < 0) continue;
        const xh = m[0] * ex + m[1] * ey + m[2] * ez;
        const yh = m[3] * ex + m[4] * ey + m[5] * ez;
        // Stereographic radial projection from NWU (+X=N, +Y=W, +Z=Zenith)
        // North = top (py -), East = LEFT (px -), West = RIGHT (px +)
        const inv = R / (1 + zh);
        const px = cx + yh * inv;
        const py = cy - xh * inv;
        const rDot = starDotRadius2D(mag);
        const sCol = isWhite ? '#0f172a' : mag6Colors2D[i];
        if (mag <= 1.65 && !isWhite && !isNv) {
          const gR = rDot * 3.0;
          const sg = ctx.createRadialGradient(px, py, 0, px, py, gR);
          sg.addColorStop(0, sCol);
          sg.addColorStop(0.32, 'rgba(226, 240, 255, 0.28)');
          sg.addColorStop(1, 'rgba(15, 23, 42, 0)');
          ctx.globalAlpha = 0.65;
          ctx.fillStyle = sg;
          ctx.beginPath();
          ctx.arc(px, py, gR, 0, Math.PI * 2);
          ctx.fill();
        }
        const al = mag <= 2.5
          ? (isWhite ? 0.98 : 0.98)
          : (mag <= 4.2
            ? clamp(isWhite ? (0.80 - (mag - 2.5) * 0.14) : (0.82 - (mag - 2.5) * 0.15), 0.54, 0.82)
            : clamp(isWhite ? (0.24 - (mag - 4.2) * 0.065) : (0.26 - (mag - 4.2) * 0.065), 0.12, 0.26));
        ctx.globalAlpha = al;
        ctx.fillStyle = sCol;
        ctx.beginPath();
        ctx.arc(px, py, Math.max(0.6, rDot), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    const visibleStars = Object.keys(projectedStars)
      .map((k) => projectedStars[k])
      .filter((s) => s.altDeg >= 0 && s.mag <= state.skyMagLimit)
      .sort((a, b) => a.mag - b.mag);

    visibleStars.forEach((s) => {
      if (!mag6Buf2D) {
        const rDot = starDotRadius2D(s.mag);
        ctx.beginPath();
        ctx.arc(s.px, s.py, rDot, 0, Math.PI * 2);
        ctx.fillStyle = isWhite ? '#09090b' : '#f4f4f5';
        ctx.fill();
      }
      if (recordHits) last2DHitItems.push({ kind: 'skystar', key: s.key, px: s.px, py: s.py, azDeg: s.azDeg, altDeg: s.altDeg });
    });

    // 6. Optional Sun, Moon & 5 Naked-Eye Planets (prioritized labels)
    const haloStroke = isWhite ? 'rgba(255, 255, 255, 0.9)' : 'rgba(7, 9, 14, 0.9)';
    function drawCleanSkyText(text, x, y, color, fontSpec, align) {
      ctx.font = fontSpec;
      ctx.textAlign = align || 'left';
      ctx.textBaseline = 'middle';
      const tw = ctx.measureText(text).width;
      const th = 11;
      const bx = align === 'center' ? x - tw * 0.5 : x;
      const by = y - th * 0.5;
      if (!tryReserveBox(bx, by, tw, th, 2)) return;
      ctx.lineJoin = 'round';
      ctx.lineWidth = 2.6;
      ctx.strokeStyle = haloStroke;
      ctx.strokeText(text, x, y);
      ctx.fillStyle = color;
      ctx.fillText(text, x, y);
    }

    if (state.skyShowSolar) {
      state.planets.forEach((pl) => {
        if (pl.altDeg < 0) return;
        const p = projAllSky(pl.azDeg, pl.altDeg);
        if (recordHits) last2DHitItems.push({ kind: 'preset', id: pl.id, label: `${pl.sym} ${pl.name}`, px: p.px, py: p.py, azDeg: pl.azDeg, altDeg: pl.altDeg });
        ctx.beginPath();
        ctx.arc(p.px, p.py, 3.3, 0, Math.PI * 2);
        ctx.fillStyle = isWhite ? '#ffffff' : pl.color;
        ctx.fill();
        ctx.strokeStyle = isWhite ? '#09090b' : '#09090b';
        ctx.lineWidth = isWhite ? 1.4 : 1.0;
        ctx.stroke();
        if (state.skyShowStarNames) {
          drawCleanSkyText(`${pl.sym} ${pl.shortName}`, p.px + 5.5, p.py, isWhite ? '#9a3412' : pl.color, '600 9.5px "IBM Plex Sans Thai", "Sarabun", "Kanit", sans-serif', 'left');
        }
      });

      if (state.moonAltDeg >= 0) {
        const pm = projAllSky(state.moonAzDeg, state.moonAltDeg);
        if (recordHits) last2DHitItems.push({ kind: 'preset', id: 'moon', label: `ดวงจันทร์ (${(state.moonIllumFrac * 100).toFixed(0)}%)`, px: pm.px, py: pm.py, azDeg: state.moonAzDeg, altDeg: state.moonAltDeg });
        ctx.beginPath();
        ctx.arc(pm.px, pm.py, 5.4, 0, Math.PI * 2);
        ctx.fillStyle = isWhite ? '#d4d4d8' : '#e4e4e7';
        ctx.fill();
        ctx.strokeStyle = isWhite ? '#18181b' : '#a78bfa';
        ctx.lineWidth = 1.15;
        ctx.stroke();
        if (state.skyShowStarNames) {
          drawCleanSkyText(`Moon ${(state.moonIllumFrac * 100).toFixed(0)}%`, pm.px + 8.0, pm.py, isWhite ? '#3f3f46' : '#ddd6fe', '600 9.5px "IBM Plex Sans Thai", "Sarabun", "Kanit", sans-serif', 'left');
        }
      }

      if (state.sunAltDeg >= 0) {
        const ps = projAllSky(state.sunAzDeg, state.sunAltDeg);
        if (recordHits) last2DHitItems.push({ kind: 'preset', id: 'sun', label: 'ดวงอาทิตย์ (Sun)', px: ps.px, py: ps.py, azDeg: state.sunAzDeg, altDeg: state.sunAltDeg });
        ctx.beginPath();
        ctx.arc(ps.px, ps.py, 5.8, 0, Math.PI * 2);
        ctx.fillStyle = '#fde047';
        ctx.fill();
        ctx.strokeStyle = isWhite ? '#b45309' : '#f97316';
        ctx.lineWidth = 1.4;
        ctx.stroke();
        if (state.skyShowStarNames) {
          drawCleanSkyText('Sun', ps.px + 8.0, ps.py, isWhite ? '#b45309' : '#fdba74', '600 9.5px "IBM Plex Sans Thai", "Sarabun", "Kanit", sans-serif', 'left');
        }
      }
    }

    // 7. Smart Progressive Landmark Star Names (only top ~22 brightest stars + Polaris to avoid Latin clutter!)
    if (state.skyShowStarNames) {
      visibleStars.forEach((s) => {
        if (!s.name) return;
        if (s.mag > 1.65 && s.key !== 'polaris') return;
        const rDot = starDotRadius2D(s.mag);
        drawCleanSkyText(
          s.name,
          s.px + rDot + 4.0,
          s.py,
          isWhite ? '#0f172a' : 'rgba(241, 245, 249, 0.92)',
          '600 9.5px "IBM Plex Sans Thai", "Sarabun", "Kanit", sans-serif',
          'left'
        );
      });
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

    // 8. Smart Constellation Names (concise Thai names preferred for effortless classroom scanning)
    if (state.skyShowConstNames) {
      CONSTELLATIONS.forEach((con) => {
        let sumX = 0, sumY = 0, count = 0;
        con.stars.forEach((k) => {
          const s = projectedStars[k];
          if (s && s.altDeg >= 3) {
            sumX += s.px; sumY += s.py; count += 1;
          }
        });
        if (count >= 2) {
          const mTh = con.name.match(/\(([^)]+)\)/);
          const enKey = con.name.split(' (')[0].trim();
          const shortCon = mTh ? mTh[1].trim() : (EXTRA_CONST_THAI[enKey] || enKey);
          drawCleanSkyText(
            shortCon,
            sumX / count,
            (sumY / count) - 9,
            isWhite ? 'rgba(3, 105, 161, 0.78)' : 'rgba(125, 211, 252, 0.80)',
            '600 9px "IBM Plex Sans Thai", "Sarabun", "Kanit", sans-serif',
            'center'
          );
        }
      });
    }

    // 9. Highlighted Selected Target Reticle (if above horizon and not hidden)
    if (!state.targetHidden && state.altDeg >= 0) {
      const pt = projAllSky(state.azDeg, state.altDeg);
      ctx.beginPath();
      ctx.arc(pt.px, pt.py, 9.5, 0, Math.PI * 2);
      ctx.strokeStyle = isWhite ? '#b45309' : '#fde047';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    ctx.restore();

    // Crisp Horizon inner border ring
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.strokeStyle = isWhite ? '#18181b' : '#3f4758';
    ctx.lineWidth = exportMode ? 1.8 : 1.2;
    ctx.stroke();

    ctx.restore();
    if (isNv) {
      applyNightVisionCanvasFilter(ctx, canvas);
    }
  }

  function drawAllSkyChart() {
    const canvas = el.allSkyCanvas;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const pRect = canvas.parentElement.getBoundingClientRect();
    const rw = rect.width || pRect.width;
    const rh = rect.height || pRect.height;
    if (rw === 0 || rh === 0) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const size = Math.round(Math.min(rw, rh));
    const bsize = Math.round(size * dpr);
    if (typeof document !== 'undefined') {
      if (!allSkyBuffer) allSkyBuffer = document.createElement('canvas');
      const offCtx = allSkyBuffer.getContext && allSkyBuffer.getContext('2d');
      if (offCtx) {
        renderAllSkyToCanvas(allSkyBuffer, size, dpr, { exportMode: false, recordHits: true });
        if (canvas.width !== bsize || canvas.height !== bsize) {
          canvas.width = bsize;
          canvas.height = bsize;
        }
        const ctx = canvas.getContext('2d');
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(allSkyBuffer, 0, 0);
        ctx.restore();
        return;
      }
    }
    renderAllSkyToCanvas(canvas, size, dpr, { exportMode: false, recordHits: true });
  }

  function exportAllSkyPng(opts = {}) {
    const size = 1024;
    const dpr = 2;
    const off = document.createElement('canvas');
    renderAllSkyToCanvas(off, size, dpr, { exportMode: true, recordHits: false });
    const datePart = (state.dateStr || 'sky').replace(/[^0-9-]/g, '');
    const timePart = (state.timeStr || '0000').slice(0, 5).replace(':', '');
    const modePart = state.skyColorMode === 'white' ? 'white' : 'dark';
    const filename = `star-chart-${datePart}-${timePart}-${modePart}.png`;
    const dataUrl = off.toDataURL('image/png');
    if (opts.download !== false && typeof document !== 'undefined') {
      const trigger = (href, revoke) => {
        const a = document.createElement('a');
        a.href = href;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        if (revoke) setTimeout(() => URL.revokeObjectURL(href), 1500);
      };
      if (typeof off.toBlob === 'function' && typeof URL?.createObjectURL === 'function') {
        off.toBlob((blob) => {
          if (blob) trigger(URL.createObjectURL(blob), true);
          else trigger(dataUrl, false);
        }, 'image/png');
      } else {
        trigger(dataUrl, false);
      }
    }
    return {
      width: off.width,
      height: off.height,
      filename,
      hasCardinals: Boolean(state.skyShowCardinals),
      dataUrl
    };
  }

  function renderPlanetCards() {
    el.planetStatusGrid.replaceChildren();
    const chartMode = getChartMode();
    const isDark = chartMode === 'dark';
    const isNv = chartMode === 'night-vision';
    state.planets.forEach((pl) => {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'planet-mini-card';
      if (!state.targetHidden && state.convDir === 'eq2horiz' && state.selectedStarId === pl.id) {
        card.style.borderColor = 'var(--accent-cyan)';
      }
      const above = pl.altDeg >= 0;

      const head = document.createElement('div');
      head.className = 'planet-mini-head';
      const titleSpan = document.createElement('span');
      titleSpan.style.color = isNv ? '#fca5a5' : (isDark ? pl.color : (pl.lightColor || 'var(--ink)'));
      titleSpan.textContent = `${pl.sym} ${pl.name}`;

      const statusSpan = document.createElement('span');
      statusSpan.className = `status-pill ${above ? 'up' : 'down'}`;
      statusSpan.style.fontSize = '0.68rem';
      statusSpan.textContent = above ? 'เหนือขอบฟ้า' : 'ใต้ขอบฟ้า';
      head.append(titleSpan, statusSpan);

      const line1 = document.createElement('div');
      line1.style.fontFamily = 'var(--mono)';
      line1.style.fontSize = '0.76rem';
      line1.style.color = 'var(--ink-secondary)';
      line1.textContent = `Az ${pl.azDeg.toFixed(1)}° (${compassShort(pl.azDeg)}) • Alt ${pl.altDeg >= 0 ? '+' : ''}${pl.altDeg.toFixed(1)}°`;

      const line2 = document.createElement('div');
      line2.style.fontFamily = 'var(--mono)';
      line2.style.fontSize = '0.73rem';
      line2.style.color = 'var(--muted)';
      line2.style.marginTop = '2px';
      const line2Text = `α ${formatHms(pl.raDeg)} • δ ${pl.decDeg >= 0 ? '+' : ''}${pl.decDeg.toFixed(1)}° • ${pl.distAu.toFixed(2)} AU`;
      if (window.SphericalMath && typeof window.SphericalMath.setHmsRichText === 'function') {
        window.SphericalMath.setHmsRichText(line2, line2Text);
      } else {
        line2.textContent = line2Text;
      }

      card.append(head, line1, line2);
      card.addEventListener('click', () => {
        state.targetHidden = false;
        state.customInspectVmag = null;
        setConversionDirection('eq2horiz');
        state.selectedStarId = pl.id;
        el.starPresetSelect.value = pl.id;
        updateStarMetaUI();
        renderOutputs();
      });
      el.planetStatusGrid.appendChild(card);
    });
  }

  // ==========================================================
  // Tab 2 Charts: 24-Hour Altitude Curve & Solar Analemma
  // ==========================================================
  function drawDiurnalChart(rts) {
    const canvas = el.diurnalChartCanvas;
    const rect = canvas.parentElement.getBoundingClientRect();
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
    const chartMode = getChartMode();
    const isLight = chartMode === 'light';
    const isNv = chartMode === 'night-vision';

    ctx.save();
    ctx.scale(bw / w, bh / h);
    ctx.fillStyle = isNv ? '#060000' : (isLight ? '#ffffff' : '#090c12');
    ctx.fillRect(0, 0, w, h);

    const padL = 44, padR = 18, padT = 26, padB = 28;
    const pw = w - padL - padR;
    const ph = h - padT - padB;

    const xOfHr = (hr) => padL + (hr / 24) * pw;
    const yOfAlt = (alt) => padT + ((90 - alt) / 180) * ph;

    // Above-horizon sky tint
    const yZero = yOfAlt(0);
    ctx.fillStyle = isNv
      ? 'rgba(185, 28, 28, 0.14)'
      : (isLight ? 'rgba(16, 185, 129, 0.10)' : 'rgba(16, 185, 129, 0.08)');
    ctx.fillRect(padL, padT, pw, yZero - padT);

    // Grid lines
    ctx.strokeStyle = isNv
      ? 'rgba(220, 38, 38, 0.22)'
      : (isLight ? 'rgba(15, 23, 42, 0.12)' : 'rgba(148, 163, 184, 0.16)');
    ctx.lineWidth = 1;
    [-60, -30, 0, 30, 60].forEach((a) => {
      const y = yOfAlt(a);
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(padL + pw, y);
      ctx.stroke();
      ctx.fillStyle = a === 0
        ? (isNv ? '#ef4444' : (isLight ? '#047857' : '#34d399'))
        : (isNv ? '#dc2626' : (isLight ? '#475569' : '#94a3b8'));
      ctx.font = '600 11px monospace, "Sarabun", "Kanit", sans-serif';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${a > 0 ? '+' : ''}${a}°`, padL - 6, y);
    });

    // Horizon bold line
    ctx.strokeStyle = isNv ? '#ef4444' : (isLight ? '#047857' : '#10b981');
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(padL, yZero);
    ctx.lineTo(padL + pw, yZero);
    ctx.stroke();

    [0, 3, 6, 9, 12, 15, 18, 21, 24].forEach((hr) => {
      const x = xOfHr(hr);
      ctx.strokeStyle = isNv
        ? 'rgba(220, 38, 38, 0.16)'
        : (isLight ? 'rgba(15, 23, 42, 0.09)' : 'rgba(148, 163, 184, 0.12)');
      ctx.beginPath();
      ctx.moveTo(x, padT);
      ctx.lineTo(x, padT + ph);
      ctx.stroke();
      ctx.fillStyle = isNv ? '#dc2626' : (isLight ? '#475569' : '#94a3b8');
      ctx.font = '600 11px monospace, "Sarabun", "Kanit", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(`${pad2(hr === 24 ? 0 : hr)}:00`, x, padT + ph + 6);
    });

    // Altitude curve
    ctx.beginPath();
    rts.samples.forEach((pt, idx) => {
      const x = xOfHr(pt.hLocal);
      const y = yOfAlt(pt.altDisp);
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = isNv ? '#fca5a5' : (isLight ? '#0284c7' : '#38bdf8');
    ctx.lineWidth = 2.4;
    ctx.stroke();

    // Current clock time marker (synced even in Direct LST mode)
    let curHr;
    if (state.timeMode === 'lst' && rts && rts.lst0Deg !== undefined) {
      curHr = mod360(state.lstDeg - rts.lst0Deg) / (15 * 1.00273790935);
      if (curHr >= 24) curHr = curHr % 24;
    } else {
      const partsTime = (state.timeStr || '21:00:00').split(':').map(Number);
      curHr = (partsTime[0] || 0) + (partsTime[1] || 0) / 60 + (partsTime[2] || 0) / 3600;
    }
    const xNow = xOfHr(curHr);
    const yNow = yOfAlt(state.altDeg);

    ctx.strokeStyle = isNv
      ? 'rgba(239, 68, 68, 0.7)'
      : (isLight ? 'rgba(180, 83, 9, 0.65)' : 'rgba(253, 224, 71, 0.6)');
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(xNow, padT);
    ctx.lineTo(xNow, padT + ph);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.beginPath();
    ctx.arc(xNow, yNow, 5.5, 0, Math.PI * 2);
    ctx.fillStyle = isNv
      ? (state.altDeg >= 0 ? '#fca5a5' : '#991b1b')
      : (state.altDeg >= 0 ? (isLight ? '#d97706' : '#fde047') : '#dc2626');
    ctx.fill();
    ctx.strokeStyle = isNv ? '#050000' : (isLight ? '#0f172a' : '#ffffff');
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Color-matched inline series legend strip
    const dLeg = [
      { label: 'ความสูง Alt', color: isNv ? '#fca5a5' : (isLight ? '#0369a1' : '#38bdf8') },
      { label: 'ขอบฟ้า 0°', color: isNv ? '#ef4444' : (isLight ? '#047857' : '#34d399') },
      { label: 'เวลาปัจจุบัน', color: isNv ? '#fca5a5' : (isLight ? '#b45309' : '#fbbf24'), dot: true }
    ];
    ctx.font = '600 9.5px "Sarabun", "Kanit", sans-serif';
    ctx.textBaseline = 'middle';
    const dlW = dLeg.map((it) => 13 + ctx.measureText(it.label).width);
    const dlTotal = dlW.reduce((a, b) => a + b, 0) + 12 * (dLeg.length - 1);
    let dlX = padL + Math.max(0, (pw - dlTotal) * 0.5);
    dLeg.forEach((it, idx) => {
      if (it.dot) {
        ctx.beginPath(); ctx.arc(dlX + 4, 11, 3, 0, Math.PI * 2);
        ctx.fillStyle = it.color; ctx.fill();
      } else {
        ctx.strokeStyle = it.color; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(dlX, 11); ctx.lineTo(dlX + 9, 11); ctx.stroke();
      }
      ctx.fillStyle = it.color; ctx.textAlign = 'left';
      ctx.fillText(it.label, dlX + 13, 11);
      dlX += dlW[idx] + 12;
    });

    ctx.restore();
  }

  function drawAnalemmaChart() {
    const canvas = el.analemmaChartCanvas;
    const rect = canvas.parentElement.getBoundingClientRect();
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
    const chartMode = getChartMode();
    const isLight = chartMode === 'light';
    const isNv = chartMode === 'night-vision';

    ctx.save();
    ctx.scale(bw / w, bh / h);
    ctx.fillStyle = isNv ? '#060000' : (isLight ? '#ffffff' : '#090c12');
    ctx.fillRect(0, 0, w, h);

    const partsDate = (state.dateStr || '2025-01-15').split('-').map(Number);
    const Y = partsDate[0] || 2025;
    if (analemmaChartCacheYear !== Y || !analemmaChartCachePts) {
      const jan1UtcMs = utcMsFromParts(Y, 0, 1, 12, 0, 0);
      const jdJan1 = jan1UtcMs / 86400000 + 2440587.5;
      const cachedPts = [];
      for (let day = 0; day <= 365; day += 2) {
        const jd = jdJan1 + day;
        const sun = solarCoordsAtJd(jd);
        let diff = sun.meanLon - sun.raDeg;
        if (diff > 180) diff -= 360;
        if (diff < -180) diff += 360;
        const eot = diff * 4; // minutes
        cachedPts.push({ eot, dec: sun.decDeg, day });
      }
      analemmaChartCacheYear = Y;
      analemmaChartCachePts = cachedPts;
    }
    const pts = analemmaChartCachePts;

    // Standard vertical Analemma range
    const eotLo = -20;
    const eotHi = 20;
    const decLo = -26;
    const decHi = 26;

    const padL = 56, padR = 24, padT = 28, padB = 42;
    const pw = w - padL - padR;
    const ph = h - padT - padB;

    const xOfEot = (eot) => padL + ((eot - eotLo) / (eotHi - eotLo)) * pw;
    const yOfDec = (dec) => padT + ((decHi - dec) / (decHi - decLo)) * ph;

    // Horizontal declination grid lines
    ctx.strokeStyle = isNv
      ? 'rgba(220, 38, 38, 0.22)'
      : (isLight ? 'rgba(15, 23, 42, 0.12)' : 'rgba(148, 163, 184, 0.16)');
    ctx.lineWidth = 1;
    [-20, -10, 0, 10, 20].forEach((dVal) => {
      const y = yOfDec(dVal);
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(padL + pw, y);
      ctx.stroke();

      ctx.fillStyle = dVal === 0
        ? (isNv ? '#ef4444' : (isLight ? '#047857' : '#10b981'))
        : (isNv ? '#dc2626' : (isLight ? '#475569' : '#94a3b8'));
      ctx.font = '600 11px monospace, "Sarabun", "Kanit", sans-serif';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${dVal >= 0 ? '+' : ''}${dVal}°`, padL - 6, y);
    });

    // Celestial Equator (Declination = 0)
    const yZeroDec = yOfDec(0);
    ctx.strokeStyle = isNv
      ? 'rgba(239, 68, 68, 0.45)'
      : (isLight ? 'rgba(4, 120, 87, 0.42)' : 'rgba(16, 185, 129, 0.38)');
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(padL, yZeroDec);
    ctx.lineTo(padL + pw, yZeroDec);
    ctx.stroke();

    // Vertical Equation of Time grid lines
    [-15, -10, -5, 0, 5, 10, 15].forEach((eVal) => {
      const x = xOfEot(eVal);
      ctx.strokeStyle = eVal === 0
        ? (isNv ? 'rgba(239, 68, 68, 0.42)' : (isLight ? 'rgba(15, 23, 42, 0.28)' : 'rgba(148, 163, 184, 0.34)'))
        : (isNv ? 'rgba(220, 38, 38, 0.16)' : (isLight ? 'rgba(15, 23, 42, 0.09)' : 'rgba(148, 163, 184, 0.13)'));
      ctx.lineWidth = eVal === 0 ? 1.2 : 1;
      ctx.beginPath();
      ctx.moveTo(x, padT);
      ctx.lineTo(x, padT + ph);
      ctx.stroke();

      ctx.fillStyle = isNv ? '#dc2626' : (isLight ? '#475569' : '#94a3b8');
      ctx.font = '600 11px monospace, "Sarabun", "Kanit", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(`${eVal >= 0 ? '+' : ''}${eVal}m`, x, padT + ph + 5);
    });

    // Axis Titles
    ctx.fillStyle = isNv ? '#fca5a5' : (isLight ? '#1e293b' : '#cbd5e1');
    ctx.font = '600 11px "Sarabun", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText('Equation of Time (นาที • บวก = ดวงอาทิตย์เร็วกว่านาฬิกา)', padL + pw / 2, h - 4);

    ctx.save();
    ctx.translate(14, padT + ph / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('Declination δ (°)', 0, 0);
    ctx.restore();

    // Vertical Analemma figure-8 curve
    ctx.beginPath();
    pts.forEach((p, idx) => {
      const x = xOfEot(p.eot);
      const y = yOfDec(p.dec);
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = isNv ? '#ef4444' : (isLight ? '#c2410c' : '#fb923c');
    ctx.lineWidth = 2.4;
    ctx.stroke();

    // 4 Seasonal Milestones (Solstices & Equinoxes)
    const milestones = [
      { m: 2, d: 20, label: 'วสันตวิษุวัต (20 มี.ค.)', dx: -82, dy: -12, color: isLight ? '#047857' : '#6ee7b7' },
      { m: 5, d: 21, label: 'ครีษมายัน (21 มิ.ย.)', dx: 82, dy: -4, color: isLight ? '#b45309' : '#fdba74' },
      { m: 8, d: 23, label: 'ศารทวิษุวัต (23 ก.ย.)', dx: 80, dy: -12, color: isLight ? '#047857' : '#6ee7b7' },
      { m: 11, d: 21, label: 'เหมายัน (21 ธ.ค.)', dx: 82, dy: 4, color: isLight ? '#1d4ed8' : '#93c5fd' }
    ];

    const analemmaLabels = [];
    // Color-matched inline legend strip
    const aLeg = [
      { label: 'เส้น Analemma', color: isNv ? '#ef4444' : (isLight ? '#c2410c' : '#fb923c') },
      { label: 'จุดสำคัญ 4 ฤดู', color: isNv ? '#fca5a5' : (isLight ? '#047857' : '#6ee7b7'), dot: true },
      { label: 'ดวงอาทิตย์วันนี้', color: isNv ? '#fca5a5' : (isLight ? '#b45309' : '#fde047'), dot: true }
    ];
    ctx.font = '600 9.5px "Sarabun", "Kanit", sans-serif';
    ctx.textBaseline = 'middle';
    const alW = aLeg.map((it) => 13 + ctx.measureText(it.label).width);
    const alTotal = alW.reduce((a, b) => a + b, 0) + 12 * (aLeg.length - 1);
    let alX = padL + Math.max(0, (pw - alTotal) * 0.5);
    aLeg.forEach((it, idx) => {
      if (it.dot) {
        ctx.beginPath(); ctx.arc(alX + 4, 11, 3, 0, Math.PI * 2);
        ctx.fillStyle = it.color; ctx.fill();
      } else {
        ctx.strokeStyle = it.color; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(alX, 11); ctx.lineTo(alX + 9, 11); ctx.stroke();
      }
      ctx.fillStyle = it.color; ctx.textAlign = 'left';
      ctx.fillText(it.label, alX + 13, 11);
      alX += alW[idx] + 12;
    });

    milestones.forEach((ms) => {
      const msJd = utcMsFromParts(Y, ms.m, ms.d, 12, 0, 0) / 86400000 + 2440587.5;
      const msSun = solarCoordsAtJd(msJd);
      let dMs = msSun.meanLon - msSun.raDeg;
      if (dMs > 180) dMs -= 360;
      if (dMs < -180) dMs += 360;
      const mx = xOfEot(dMs * 4);
      const my = yOfDec(msSun.decDeg);

      ctx.beginPath();
      ctx.arc(mx, my, 3, 0, Math.PI * 2);
      ctx.fillStyle = ms.color;
      ctx.fill();

      ctx.save();
      ctx.font = '600 10px "Sarabun", "Kanit", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 3.6;
      ctx.strokeStyle = isNv ? 'rgba(5,0,0,0.95)' : (isLight ? 'rgba(255,255,255,0.96)' : 'rgba(6,11,25,0.92)');
      const lxMs = clamp(mx + ms.dx, padL + 62, w - padR - 62);
      const lyMs = clamp(my + ms.dy, padT + 14, padT + ph - 14);
      ctx.strokeText(ms.label, lxMs, lyMs);
      ctx.fillStyle = isNv ? '#fca5a5' : ms.color;
      ctx.fillText(ms.label, lxMs, lyMs);
      ctx.restore();
    });

    // Current Sun state on Analemma
    const curPartsDate = (state.dateStr || '2025-01-15').split('-').map(Number);
    const curY = curPartsDate[0] || 2025;
    const curM = (curPartsDate[1] || 1) - 1;
    const curD = curPartsDate[2] || 15;
    const curLocalMs = utcMsFromParts(curY, curM, curD, 12, 0, 0);
    const curJd = curLocalMs / 86400000 + 2440587.5;
    const curSun = solarCoordsAtJd(curJd);

    let diffCur = curSun.meanLon - curSun.raDeg;
    if (diffCur > 180) diffCur -= 360;
    if (diffCur < -180) diffCur += 360;
    const curEot = diffCur * 4;

    el.analemmaLiveBadge.textContent =
      `EoT: ${curEot >= 0 ? '+' : ''}${curEot.toFixed(1)} นาที • δ(Sun): ${curSun.decDeg >= 0 ? '+' : ''}${curSun.decDeg.toFixed(1)}°`;

    const sx = xOfEot(curEot);
    const sy = yOfDec(curSun.decDeg);

    ctx.beginPath();
    ctx.arc(sx, sy, 6.5, 0, Math.PI * 2);
    ctx.fillStyle = isNv ? '#fca5a5' : (isLight ? '#fbbf24' : '#fef08a');
    ctx.fill();
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = isNv ? '#dc2626' : (isLight ? '#b45309' : '#f97316');
    ctx.stroke();

    ctx.save();
    ctx.font = '700 10px "Sarabun", "Kanit", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3.6;
    ctx.strokeStyle = isNv ? 'rgba(5,0,0,0.95)' : (isLight ? 'rgba(255,255,255,0.96)' : 'rgba(6,11,25,0.92)');
    const tdTxt = `วันนี้ (${state.dateStr}) • EoT ${curEot >= 0 ? '+' : ''}${curEot.toFixed(1)}m`;
    const lxTd = clamp(sx, padL + 88, w - padR - 88);
    const lyTd = clamp(sy - 18, padT + 14, padT + ph - 14);
    ctx.strokeText(tdTxt, lxTd, lyTd);
    ctx.fillStyle = isNv ? '#fca5a5' : (isLight ? '#92400e' : '#fde047');
    ctx.fillText(tdTxt, lxTd, lyTd);
    ctx.restore();

    ctx.restore();
    if (isNv) {
      applyNightVisionCanvasFilter(ctx, canvas);
    }
  }


    return {
      drawAllSkyChart,
      exportAllSkyPng,
      renderPlanetCards,
      drawDiurnalChart,
      drawAnalemmaChart,
      getLast2DHitItems: () => last2DHitItems
    };
  }

  const api = { createChartsRenderer };
  root.SphericalCharts = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
