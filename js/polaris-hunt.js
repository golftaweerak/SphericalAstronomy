(function (root) {
  'use strict';

  const DEG2RAD = Math.PI / 180;
  const RAD2DEG = 180 / Math.PI;

  const BIG_DIPPER_KEYS = ['merak', 'dubhe', 'megrez', 'phecda', 'alioth', 'mizar', 'alkaid'];
  const BIG_DIPPER_EDGES = [
    ['dubhe', 'merak'],
    ['merak', 'phecda'],
    ['phecda', 'megrez'],
    ['megrez', 'dubhe'],
    ['megrez', 'alioth'],
    ['alioth', 'mizar'],
    ['mizar', 'alkaid']
  ];

  const CASSIOPEIA_KEYS = ['caph', 'schedar', 'navi', 'ruchbah', 'segin'];
  const CASSIOPEIA_EDGES = [
    ['caph', 'schedar'],
    ['schedar', 'navi'],
    ['navi', 'ruchbah'],
    ['ruchbah', 'segin']
  ];

  const URSA_MINOR_KEYS = ['polaris', 'yildun', 'eumi', 'zumi', 'etaumi', 'pherkad', 'kochab'];
  const URSA_MINOR_EDGES = [
    ['polaris', 'yildun'],
    ['yildun', 'eumi'],
    ['eumi', 'zumi'],
    ['zumi', 'etaumi'],
    ['etaumi', 'pherkad'],
    ['pherkad', 'kochab'],
    ['kochab', 'zumi']
  ];

  function clamp(v, lo, hi) {
    if (!Number.isFinite(v)) return lo;
    return v < lo ? lo : (v > hi ? hi : v);
  }

  function mod360(deg) {
    const r = deg % 360;
    return r < 0 ? r + 360 : r;
  }

  function signedAzDeg(azDeg) {
    const m = mod360(azDeg);
    return m > 180 ? m - 360 : m;
  }

  function vecDot(a, b) {
    return a.x * b.x + a.y * b.y + a.z * b.z;
  }

  function vecCross(a, b) {
    return {
      x: a.y * b.z - a.z * b.y,
      y: a.z * b.x - a.x * b.z,
      z: a.x * b.y - a.y * b.x
    };
  }

  function vecNorm(v) {
    const len = Math.hypot(v.x, v.y, v.z);
    if (len < 1e-12) return { x: 0, y: 0, z: 1 };
    return { x: v.x / len, y: v.y / len, z: v.z / len };
  }

  function nwuToAzAlt(v) {
    const u = vecNorm(v);
    const altDeg = Math.asin(clamp(u.z, -1, 1)) * RAD2DEG;
    const azDeg = mod360(Math.atan2(-u.y, u.x) * RAD2DEG);
    return { azDeg, altDeg, x: u.x, y: u.y, z: u.z };
  }

  function angularDistanceRad(a, b) {
    return Math.acos(clamp(vecDot(vecNorm(a), vecNorm(b)), -1, 1));
  }

  function getProjectionMetrics(width, height, latDeg) {
    const w = Math.max(120, Number(width) || 800);
    const h = Math.max(120, Number(height) || 520);
    const lat = clamp(Number(latDeg), -90, 90);
    const altCenter = clamp(lat * 0.55 + 10, 14, 42);
    const altMin = -6;
    const altMax = Math.max(58, Math.min(86, lat + 34));
    const altSpan = altMax - altMin;
    const azSpanDeg = 104;
    const padTop = Math.max(18, h * 0.05);
    const padBot = Math.max(28, h * 0.075);
    const padSide = Math.max(18, w * 0.035);
    const usableH = Math.max(80, h - padTop - padBot);
    const usableW = Math.max(120, w - padSide * 2);
    const pxPerDeg = Math.min(usableH / altSpan, usableW / azSpanDeg);
    const midY = (padTop + (h - padBot)) * 0.5;
    const cx = w * 0.5;
    const cy = midY + (altCenter - (altMin + altMax) * 0.5) * pxPerDeg;
    return { w, h, lat, altCenter, altMin, altMax, altSpan, pxPerDeg, cx, cy };
  }

  function computePxPerDeg(width, height, latDeg) {
    return getProjectionMetrics(width, height, latDeg).pxPerDeg;
  }

  function scaleBarLengthPx(deg, pxPerDeg) {
    return Number(deg) * Number(pxPerDeg);
  }

  function unprojectDeltaDeg(dxPx, dyPx, pxPerDeg) {
    const s = Number(pxPerDeg);
    if (!Number.isFinite(s) || s <= 1e-9) {
      return { dAzDeg: 0, dAltDeg: 0 };
    }
    return {
      dAzDeg: Number(dxPx) / s,
      dAltDeg: -Number(dyPx) / s
    };
  }

  /**
   * Isotropic Azimuthal-Equidistant projection centered at (Az = 0°, Alt = altCenter).
   * Along the North meridian (Az = 0°), |y(alt2) - y(alt1)| === |alt2 - alt1| * pxPerDeg exactly.
   */
  function projectNorthernSky(azDeg, altDeg, opts) {
    const m = getProjectionMetrics(opts?.width, opts?.height, opts?.latDeg);
    const dAzRad = signedAzDeg(azDeg) * DEG2RAD;
    const alt0 = m.altCenter * DEG2RAD;
    const alt = clamp(Number(altDeg), -90, 90) * DEG2RAD;
    const sinAlt0 = Math.sin(alt0);
    const cosAlt0 = Math.cos(alt0);
    const sinAlt = Math.sin(alt);
    const cosAlt = Math.cos(alt);
    const cosAz = Math.cos(dAzRad);
    const sinAz = Math.sin(dAzRad);

    const cosC = clamp(sinAlt0 * sinAlt + cosAlt0 * cosAlt * cosAz, -1, 1);
    const c = Math.acos(cosC);
    const sinC = Math.sin(c);
    const k = c < 1e-9 ? 1 : (sinC < 1e-9 ? 0 : c / sinC);

    const xRad = k * cosAlt * sinAz;
    const yRad = k * (cosAlt0 * sinAlt - sinAlt0 * cosAlt * cosAz);

    // Along Az = 0°, eliminate any tiny floating-point trig drift
    const isNorthMeridian = Math.abs(dAzRad) < 1e-12;
    const xDeg = isNorthMeridian ? 0 : xRad * RAD2DEG;
    const yDeg = isNorthMeridian ? (clamp(Number(altDeg), -90, 90) - m.altCenter) : yRad * RAD2DEG;

    const x = m.cx + xDeg * m.pxPerDeg;
    const y = m.cy - yDeg * m.pxPerDeg;
    const visible = c < Math.PI * 0.92 && x >= -160 && x <= m.w + 160 && y >= -160 && y <= m.h + 160;

    return {
      x,
      y,
      visible,
      angularDistDeg: c * RAD2DEG,
      pxPerDeg: m.pxPerDeg,
      altCenter: m.altCenter
    };
  }

  function resolveStarEntry(starsDb, key) {
    if (!starsDb) return null;
    const s = starsDb[key];
    if (!s) return null;
    const ra = Number.isFinite(s.ra) ? s.ra : s.raDeg;
    const dec = Number.isFinite(s.dec) ? s.dec : s.decDeg;
    if (!Number.isFinite(ra) || !Number.isFinite(dec)) return null;
    return {
      key,
      name: s.name || key,
      ra,
      dec,
      mag: Number.isFinite(s.mag) ? s.mag : 2.5
    };
  }

  function computeStarHoppingGeometry(opts) {
    const latDeg = Number(opts?.latDeg ?? 15);
    const lstDeg = mod360(Number(opts?.lstDeg ?? 105));
    const astro = opts?.astro || root.SphericalAstronomy;
    const starsDb = opts?.starsDb || (root.SphericalCatalogs && root.SphericalCatalogs.SKY_STARS) || {};

    if (!astro || typeof astro.eqToHorizVector !== 'function') {
      throw new Error('PolarisHunt.computeStarHoppingGeometry requires astro.eqToHorizVector');
    }

    const toHoriz = (key) => {
      const entry = resolveStarEntry(starsDb, key);
      if (!entry) return null;
      const hv = astro.eqToHorizVector(entry.ra, entry.dec, lstDeg, latDeg);
      return {
        key: entry.key,
        name: entry.name,
        ra: entry.ra,
        dec: entry.dec,
        mag: entry.mag,
        azDeg: hv.azDeg,
        altDeg: hv.altDeg,
        x: hv.x,
        y: hv.y,
        z: hv.z
      };
    };

    const stars = {};
    for (const k of [...BIG_DIPPER_KEYS, ...CASSIOPEIA_KEYS, ...URSA_MINOR_KEYS]) {
      const h = toHoriz(k);
      if (h) stars[k] = h;
    }

    const merak = stars.merak;
    const dubhe = stars.dubhe;
    const polaris = stars.polaris;
    const schedar = stars.schedar;
    const navi = stars.navi;
    const ruchbah = stars.ruchbah;

    if (!merak || !dubhe || !polaris || !schedar || !navi || !ruchbah) {
      throw new Error('Missing required J2000 stars in starsDb');
    }

    const vM = vecNorm(merak);
    const vD = vecNorm(dubhe);
    const vP = vecNorm(polaris);

    const sepRaw = astro.computeAngularSeparation(merak.ra, merak.dec, dubhe.ra, dubhe.dec);
    const merakDubheSepDeg = typeof sepRaw === 'number' ? sepRaw : sepRaw.sepDeg;

    // Exact great-circle extrapolation from Merak through Dubhe (k = 1..5 past Dubhe)
    const dotMD = clamp(vecDot(vM, vD), -1, 1);
    const stepRad = Math.acos(dotMD);
    const uT = vecNorm({
      x: vD.x - dotMD * vM.x,
      y: vD.y - dotMD * vM.y,
      z: vD.z - dotMD * vM.z
    });

    const pointerTicks = [];
    for (let k = 0; k <= 5; k++) {
      const theta = (1 + k) * stepRad;
      const pt = vecNorm({
        x: Math.cos(theta) * vM.x + Math.sin(theta) * uT.x,
        y: Math.cos(theta) * vM.y + Math.sin(theta) * uT.y,
        z: Math.cos(theta) * vM.z + Math.sin(theta) * uT.z
      });
      const horiz = nwuToAzAlt(pt);
      pointerTicks.push({
        k,
        azDeg: horiz.azDeg,
        altDeg: horiz.altDeg,
        x: horiz.x,
        y: horiz.y,
        z: horiz.z
      });
    }

    // Smooth curve samples from Merak -> Dubhe -> 5x tick
    const pointerCurvePts = [];
    const totalSamples = 40;
    for (let i = 0; i <= totalSamples; i++) {
      const theta = (i / totalSamples) * (6 * stepRad);
      const pt = vecNorm({
        x: Math.cos(theta) * vM.x + Math.sin(theta) * uT.x,
        y: Math.cos(theta) * vM.y + Math.sin(theta) * uT.y,
        z: Math.cos(theta) * vM.z + Math.sin(theta) * uT.z
      });
      pointerCurvePts.push(nwuToAzAlt(pt));
    }

    const fiveStepPt = pointerTicks[5];
    const fiveStepMissDeg = angularDistanceRad(fiveStepPt, vP) * RAD2DEG;
    const gcNormal = vecNorm(vecCross(vM, vD));
    const closestApproachDeg = Math.asin(clamp(Math.abs(vecDot(gcNormal, vP)), 0, 1)) * RAD2DEG;

    // Cassiopeia spherical angle bisector at Navi between Schedar and Ruchbah
    const vN = vecNorm(navi);
    const vS = vecNorm(schedar);
    const vR = vecNorm(ruchbah);
    const dotNS = vecDot(vN, vS);
    const dotNR = vecDot(vN, vR);
    const tS = vecNorm({ x: vS.x - dotNS * vN.x, y: vS.y - dotNS * vN.y, z: vS.z - dotNS * vN.z });
    const tR = vecNorm({ x: vR.x - dotNR * vN.x, y: vR.y - dotNR * vN.y, z: vR.z - dotNR * vN.z });
    let bis = vecNorm({ x: tS.x + tR.x, y: tS.y + tR.y, z: tS.z + tR.z });
    const dotNP = vecDot(vN, vP);
    const toP = { x: vP.x - dotNP * vN.x, y: vP.y - dotNP * vN.y, z: vP.z - dotNP * vN.z };
    if (vecDot(bis, toP) < 0) {
      bis = { x: -bis.x, y: -bis.y, z: -bis.z };
    }
    const naviToPolRad = angularDistanceRad(vN, vP);
    const cassBisectorPts = [];
    const cassSteps = 24;
    for (let i = 0; i <= cassSteps; i++) {
      const th = (i / cassSteps) * naviToPolRad;
      const pt = vecNorm({
        x: Math.cos(th) * vN.x + Math.sin(th) * bis.x,
        y: Math.cos(th) * vN.y + Math.sin(th) * bis.y,
        z: Math.cos(th) * vN.z + Math.sin(th) * bis.z
      });
      cassBisectorPts.push(nwuToAzAlt(pt));
    }
    const cassNormal = vecNorm(vecCross(vN, bis));
    const cassMissDeg = Math.asin(clamp(Math.abs(vecDot(cassNormal, vP)), 0, 1)) * RAD2DEG;

    // Horizon N & vertical altitude drop-line from Polaris down to (Az = 0°, Alt = 0°)
    const polarisHoriz = {
      azDeg: polaris.azDeg,
      altDeg: polaris.altDeg,
      x: polaris.x,
      y: polaris.y,
      z: polaris.z
    };
    const horizonNorth = { azDeg: 0, altDeg: 0 };
    const altDropPts = [];
    const dropSteps = 20;
    const polAzSigned = signedAzDeg(polarisHoriz.azDeg);
    for (let i = 0; i <= dropSteps; i++) {
      const t = i / dropSteps;
      altDropPts.push({
        azDeg: mod360(polAzSigned * (1 - t)),
        altDeg: polarisHoriz.altDeg * (1 - t)
      });
    }
    const latErrorDeg = Math.abs(polarisHoriz.altDeg - latDeg);

    return {
      latDeg,
      lstDeg,
      stars,
      merakDubheSepDeg,
      pointerTicks,
      pointerCurvePts,
      fiveStepMissDeg,
      closestApproachDeg,
      cassBisectorPts,
      cassMissDeg,
      polarisHoriz,
      horizonNorth,
      altDropPts,
      latErrorDeg
    };
  }

  function createPolarisHuntController(opts) {
    const canvas = opts?.canvas;
    const getState = typeof opts?.getState === 'function' ? opts.getState : () => ({});
    const onRulerChange = typeof opts?.onRulerChange === 'function' ? opts.onRulerChange : () => {};
    const astro = opts?.astro || root.SphericalAstronomy;
    const catalogs = opts?.catalogs || root.SphericalCatalogs;

    const ruler = {
      active: false,
      x: null,
      y: null,
      angleRad: -Math.PI / 2,
      stacks: 2
    };

    let lastMetrics = null;
    let dragMode = null; // 'move' | 'rotate' | null
    let dragOffset = { x: 0, y: 0 };
    let activePointerId = null;

    function isLightMode() {
      const docEl = root.document && root.document.documentElement;
      return Boolean(docEl && docEl.getAttribute('data-color-mode') === 'light');
    }

    function drawHaloText(ctx, text, x, y, fill, halo, optsText) {
      ctx.save();
      ctx.font = (optsText && optsText.font) || "600 12px 'Sarabun', 'Kanit', sans-serif";
      ctx.textAlign = (optsText && optsText.align) || 'left';
      ctx.textBaseline = (optsText && optsText.baseline) || 'middle';
      ctx.lineJoin = 'round';
      ctx.miterLimit = 2;
      ctx.lineWidth = (optsText && optsText.haloWidth) || 3.6;
      ctx.strokeStyle = halo;
      ctx.strokeText(text, x, y);
      ctx.fillStyle = fill;
      ctx.fillText(text, x, y);
      ctx.restore();
    }

    function ensureRulerPosition(metrics) {
      if (ruler.x === null || ruler.y === null || !Number.isFinite(ruler.x) || !Number.isFinite(ruler.y)) {
        const pN = projectNorthernSky(0, 0, { width: metrics.w, height: metrics.h, latDeg: metrics.lat });
        ruler.x = Math.min(metrics.w - 60, Math.max(60, pN.x + 28));
        ruler.y = Math.min(metrics.h - 32, Math.max(40, pN.y));
      }
    }

    function getRulerHandlePos(metrics) {
      const lenPx = scaleBarLengthPx(ruler.stacks * 10, metrics.pxPerDeg);
      const handleOffset = lenPx + 18;
      return {
        x: ruler.x + Math.cos(ruler.angleRad) * handleOffset,
        y: ruler.y + Math.sin(ruler.angleRad) * handleOffset,
        tipX: ruler.x + Math.cos(ruler.angleRad) * lenPx,
        tipY: ruler.y + Math.sin(ruler.angleRad) * lenPx,
        lenPx
      };
    }

    function drawConstellationEdges(ctx, keysEdges, geomStars, projOpts, stroke, width, dash) {
      ctx.save();
      ctx.strokeStyle = stroke;
      ctx.lineWidth = width;
      ctx.setLineDash(dash || []);
      ctx.lineCap = 'round';
      for (const [aKey, bKey] of keysEdges) {
        const a = geomStars[aKey];
        const b = geomStars[bKey];
        if (!a || !b) continue;
        const pa = projectNorthernSky(a.azDeg, a.altDeg, projOpts);
        const pb = projectNorthernSky(b.azDeg, b.altDeg, projOpts);
        if (!pa.visible && !pb.visible) continue;
        if (Math.hypot(pa.x - pb.x, pa.y - pb.y) > projOpts.width * 0.9) continue;
        ctx.beginPath();
        ctx.moveTo(pa.x, pa.y);
        ctx.lineTo(pb.x, pb.y);
        ctx.stroke();
      }
      ctx.restore();
    }

    function drawScaleBar(ctx, metrics, palette) {
      const barLen = scaleBarLengthPx(10, metrics.pxPerDeg);
      const marginRight = Math.max(22, metrics.w * 0.035);
      const marginBottom = Math.max(22, metrics.h * 0.045);
      const ox = metrics.w - marginRight - barLen;
      const oy = metrics.h - marginBottom;

      ctx.save();
      // L-shaped frame backing line for crisp contrast
      ctx.lineCap = 'square';
      ctx.strokeStyle = palette.halo;
      ctx.lineWidth = 4.6;
      ctx.beginPath();
      ctx.moveTo(ox, oy);
      ctx.lineTo(ox + barLen, oy);
      ctx.moveTo(ox + barLen, oy);
      ctx.lineTo(ox + barLen, oy - barLen);
      ctx.stroke();

      ctx.strokeStyle = palette.scaleBar;
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.moveTo(ox, oy);
      ctx.lineTo(ox + barLen, oy);
      ctx.moveTo(ox + barLen, oy);
      ctx.lineTo(ox + barLen, oy - barLen);
      ctx.stroke();

      // 1° minor ticks and 5° mid ticks along horizontal & vertical arms
      for (let d = 0; d <= 10; d++) {
        const px = d * metrics.pxPerDeg;
        const tickLen = (d === 0 || d === 10) ? 7 : (d === 5 ? 5.5 : 3);
        ctx.beginPath();
        ctx.moveTo(ox + px, oy);
        ctx.lineTo(ox + px, oy - tickLen);
        ctx.moveTo(ox + barLen, oy - px);
        ctx.lineTo(ox + barLen - tickLen, oy - px);
        ctx.stroke();
      }

      drawHaloText(
        ctx,
        'สเกล 10°',
        ox + barLen * 0.5,
        oy - 13,
        palette.scaleBarText,
        palette.halo,
        { font: "700 11.5px 'Sarabun', 'Kanit', sans-serif", align: 'center', baseline: 'bottom' }
      );
      drawHaloText(
        ctx,
        '10°',
        ox + barLen - 11,
        oy - barLen * 0.5,
        palette.scaleBarText,
        palette.halo,
        { font: "700 11px 'Sarabun', 'Kanit', sans-serif", align: 'right', baseline: 'middle' }
      );
      ctx.restore();
    }

    function drawRuler(ctx, metrics, palette) {
      if (!ruler.active) return;
      ensureRulerPosition(metrics);
      const totalDeg = ruler.stacks * 10;
      const lenPx = scaleBarLengthPx(totalDeg, metrics.pxPerDeg);
      const handle = getRulerHandlePos(metrics);

      ctx.save();
      ctx.translate(ruler.x, ruler.y);
      ctx.rotate(ruler.angleRad);

      const halfW = 11;
      // Translucent ruler body using crisp fillRect / strokeRect
      ctx.fillStyle = palette.rulerBg;
      ctx.fillRect(0, -halfW, lenPx, halfW * 2);
      ctx.strokeStyle = palette.rulerBorder;
      ctx.lineWidth = 1.6;
      ctx.strokeRect(0, -halfW, lenPx, halfW * 2);

      // Center axis line
      ctx.strokeStyle = palette.rulerTickMajor;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(lenPx, 0);
      ctx.stroke();

      // 1° minor, 5° mid, 10° major ticks
      for (let d = 0; d <= totalDeg; d++) {
        const px = d * metrics.pxPerDeg;
        const isMajor = d % 10 === 0;
        const isMid = !isMajor && d % 5 === 0;
        const tLen = isMajor ? halfW : (isMid ? halfW * 0.65 : halfW * 0.36);
        ctx.strokeStyle = isMajor ? palette.rulerTickMajor : palette.rulerTickMinor;
        ctx.lineWidth = isMajor ? 1.7 : (isMid ? 1.2 : 0.9);
        ctx.beginPath();
        ctx.moveTo(px, -tLen);
        ctx.lineTo(px, tLen);
        ctx.stroke();
      }

      // Base anchor dot
      ctx.fillStyle = palette.rulerAccent;
      ctx.beginPath();
      ctx.arc(0, 0, 4.5, 0, Math.PI * 2);
      ctx.fill();

      // Connector + rotation handle at top tip
      ctx.strokeStyle = palette.rulerAccent;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(lenPx, 0);
      ctx.lineTo(lenPx + 18, 0);
      ctx.stroke();

      ctx.fillStyle = palette.rulerHandleBg;
      ctx.beginPath();
      ctx.arc(lenPx + 18, 0, 7.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = palette.rulerAccent;
      ctx.lineWidth = 1.8;
      ctx.stroke();

      ctx.restore();

      // Halo labels outside rotated context so Thai text stays upright
      const angleDeg = mod360((ruler.angleRad + Math.PI / 2) * RAD2DEG);
      const dispTilt = angleDeg > 180 ? angleDeg - 360 : angleDeg;
      const tipAltApprox = (lastMetrics ? (lastMetrics.pNorthY - handle.tipY) / metrics.pxPerDeg : 0);
      const labelLines = Math.abs(dispTilt) < 6
        ? `${totalDeg}° (${ruler.stacks}×10°) • ปลาย≈${tipAltApprox.toFixed(1)}°`
        : `${totalDeg}° (${ruler.stacks}×10°) • เอียง ${Math.abs(dispTilt).toFixed(0)}°`;
      const midX = (ruler.x + handle.tipX) * 0.5;
      const midY = (ruler.y + handle.tipY) * 0.5;
      const nx = -Math.sin(ruler.angleRad);
      const ny = Math.cos(ruler.angleRad);
      const lx = midX + nx * 24;
      const ly = midY + ny * 24;

      drawHaloText(
        ctx,
        labelLines,
        lx,
        ly,
        palette.rulerText,
        palette.halo,
        { font: "700 11.5px 'Sarabun', 'Kanit', sans-serif", align: 'center', baseline: 'middle' }
      );
    }

    function render() {
      if (!canvas || !astro || !catalogs) return;
      const rect = canvas.getBoundingClientRect();
      const width = Math.max(240, Math.round(rect.width || canvas.clientWidth || 720));
      const height = Math.max(220, Math.round(rect.height || canvas.clientHeight || 460));
      const dpr = Math.min(root.devicePixelRatio || 1, 2.5);
      const targetW = Math.round(width * dpr);
      const targetH = Math.round(height * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.save();
      ctx.scale(dpr, dpr);

      const st = getState();
      const latDeg = clamp(Number(st.latDeg ?? 15), 5, 60);
      const lstHours = ((Number(st.lstHours ?? 7) % 24) + 24) % 24;
      const lstDeg = mod360(lstHours * 15);
      const showConst = Boolean(st.showConstellations);
      const showHop = Boolean(st.showHopping);
      const showAlt = Boolean(st.showAltitude);

      const light = isLightMode();
      const palette = light
        ? {
            skyTop: '#dbeafe',
            skyMid: '#eff6ff',
            skyBot: '#f8fafc',
            groundTop: '#cbd5e1',
            groundBot: '#94a3b8',
            horizonLine: '#0f172a',
            grid: 'rgba(15, 23, 42, 0.14)',
            gridLabel: '#334155',
            halo: '#f8fafce6',
            starCore: '#0f172a',
            starHalo: 'rgba(15, 23, 42, 0.16)',
            constLine: 'rgba(3, 105, 161, 0.72)',
            constLabel: '#0c4a6e',
            hopLine: '#b45309',
            cassLine: '#0f766e',
            altLine: '#b91c1c',
            polarisGlow: 'rgba(180, 83, 9, 0.32)',
            scaleBar: '#0f172a',
            scaleBarText: '#0f172a',
            rulerBg: 'rgba(255, 255, 255, 0.80)',
            rulerBorder: '#0369a1',
            rulerTickMajor: '#0c4a6e',
            rulerTickMinor: 'rgba(12, 74, 110, 0.55)',
            rulerAccent: '#0369a1',
            rulerHandleBg: '#e0f2fe',
            rulerText: '#0c4a6e',
            cardinalText: '#0f172a'
          }
        : {
            skyTop: '#020617',
            skyMid: '#071326',
            skyBot: '#0f213d',
            groundTop: '#0b1220',
            groundBot: '#050911',
            horizonLine: '#64748b',
            grid: 'rgba(148, 163, 184, 0.15)',
            gridLabel: '#94a3b8',
            halo: '#060b19d9',
            starCore: '#f8fafc',
            starHalo: 'rgba(186, 230, 253, 0.28)',
            constLine: 'rgba(56, 189, 248, 0.75)',
            constLabel: '#7dd3fc',
            hopLine: '#fbbf24',
            cassLine: '#2dd4bf',
            altLine: '#fb7185',
            polarisGlow: 'rgba(253, 224, 71, 0.42)',
            scaleBar: '#e2e8f0',
            scaleBarText: '#f1f5f9',
            rulerBg: 'rgba(15, 23, 42, 0.72)',
            rulerBorder: '#38bdf8',
            rulerTickMajor: '#7dd3fc',
            rulerTickMinor: 'rgba(125, 211, 252, 0.55)',
            rulerAccent: '#38bdf8',
            rulerHandleBg: '#0c4a6e',
            rulerText: '#e0f2fe',
            cardinalText: '#e2e8f0'
          };

      const metrics = getProjectionMetrics(width, height, latDeg);
      const projOpts = { width, height, latDeg };
      const pNorth = projectNorthernSky(0, 0, projOpts);
      lastMetrics = { ...metrics, pNorthX: pNorth.x, pNorthY: pNorth.y };

      // Sky gradient backdrop
      const skyGrad = ctx.createLinearGradient(0, 0, 0, height);
      skyGrad.addColorStop(0, palette.skyTop);
      skyGrad.addColorStop(0.68, palette.skyMid);
      skyGrad.addColorStop(1, palette.skyBot);
      ctx.fillStyle = skyGrad;
      ctx.fillRect(0, 0, width, height);

      // Subtle altitude grid arcs (10°, 20°, ..., 80°) & azimuth lines every 15°
      ctx.save();
      ctx.strokeStyle = palette.grid;
      ctx.lineWidth = 1;
      for (let alt = 10; alt <= 80; alt += 10) {
        if (alt > metrics.altMax + 6) break;
        ctx.beginPath();
        let started = false;
        for (let az = -60; az <= 60; az += 3) {
          const p = projectNorthernSky(az, alt, projOpts);
          if (!p.visible) { started = false; continue; }
          if (!started) { ctx.moveTo(p.x, p.y); started = true; }
          else ctx.lineTo(p.x, p.y);
        }
        ctx.stroke();
      }
      for (let az = -45; az <= 45; az += 15) {
        ctx.beginPath();
        let started = false;
        for (let alt = 0; alt <= metrics.altMax + 4; alt += 4) {
          const p = projectNorthernSky(az, alt, projOpts);
          if (!p.visible) { started = false; continue; }
          if (!started) { ctx.moveTo(p.x, p.y); started = true; }
          else ctx.lineTo(p.x, p.y);
        }
        ctx.stroke();
      }
      ctx.restore();

      // Background Hipparcos mag6 stars (crisp circular cores + subtle halos, zero fillRect)
      const mag6 = root.SphericalStarsMag6;
      if (mag6 && mag6.data && mag6.count) {
        const data = mag6.data;
        const n = mag6.count;
        ctx.save();
        for (let i = 0; i < n; i++) {
          const mag = data[i * 4 + 2] * 0.01;
          if (mag > 4.9) continue;
          const ra = data[i * 4] * 0.01;
          const dec = data[i * 4 + 1] * 0.01;
          if (dec < 5) continue;
          const hv = astro.eqToHorizVector(ra, dec, lstDeg, latDeg);
          if (hv.altDeg < -1) continue;
          const azS = signedAzDeg(hv.azDeg);
          if (Math.abs(azS) > 62) continue;
          const p = projectNorthernSky(hv.azDeg, hv.altDeg, projOpts);
          if (!p.visible) continue;
          const r = clamp(2.3 - mag * 0.36, 0.55, 2.35);
          const alpha = clamp(1.05 - mag * 0.17, 0.2, 0.92);
          ctx.globalAlpha = alpha;
          ctx.fillStyle = palette.starCore;
          ctx.beginPath();
          ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      // Compute exact star-hopping geometry
      const geom = computeStarHoppingGeometry({
        latDeg,
        lstDeg,
        astro,
        starsDb: catalogs.SKY_STARS
      });

      // Layer 1: Constellation outlines & labels (Practice-First: default false)
      if (showConst) {
        drawConstellationEdges(ctx, BIG_DIPPER_EDGES, geom.stars, projOpts, palette.constLine, 1.8);
        drawConstellationEdges(ctx, CASSIOPEIA_EDGES, geom.stars, projOpts, palette.cassLine, 1.8);
        drawConstellationEdges(ctx, URSA_MINOR_EDGES, geom.stars, projOpts, palette.constLine, 1.15, [4, 4]);

        if (geom.stars.alioth && geom.stars.alioth.altDeg > -4) {
          const pA = projectNorthernSky(geom.stars.alioth.azDeg, geom.stars.alioth.altDeg, projOpts);
          drawHaloText(ctx, 'กลุ่มดาวหมีใหญ่ (จระเข้)', pA.x, pA.y - 16, palette.constLabel, palette.halo, {
            font: "700 12px 'Sarabun', 'Kanit', sans-serif",
            align: 'center'
          });
        }
        if (geom.stars.navi && geom.stars.navi.altDeg > -4) {
          const pC = projectNorthernSky(geom.stars.navi.azDeg, geom.stars.navi.altDeg, projOpts);
          drawHaloText(ctx, 'กลุ่มดาวค้างคาว (Cassiopeia)', pC.x, pC.y - 16, palette.cassLine, palette.halo, {
            font: "700 12px 'Sarabun', 'Kanit', sans-serif",
            align: 'center'
          });
        }
      }

      // Layer 2: Star-hopping guides (Merak -> Dubhe 5x + Cassiopeia bisector)
      if (showHop) {
        ctx.save();
        ctx.strokeStyle = palette.hopLine;
        ctx.lineWidth = 1.9;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        let started = false;
        for (const pt of geom.pointerCurvePts) {
          const p = projectNorthernSky(pt.azDeg, pt.altDeg, projOpts);
          if (!p.visible) { started = false; continue; }
          if (!started) { ctx.moveTo(p.x, p.y); started = true; }
          else ctx.lineTo(p.x, p.y);
        }
        ctx.stroke();
        ctx.setLineDash([]);

        for (const tk of geom.pointerTicks) {
          if (tk.k === 0) continue;
          const p = projectNorthernSky(tk.azDeg, tk.altDeg, projOpts);
          if (!p.visible) continue;
          ctx.fillStyle = palette.hopLine;
          ctx.beginPath();
          ctx.arc(p.x, p.y, tk.k === 5 ? 4.2 : 2.8, 0, Math.PI * 2);
          ctx.fill();
          drawHaloText(ctx, `${tk.k}×`, p.x + 8, p.y, palette.hopLine, palette.halo, {
            font: "700 10.5px 'Sarabun', 'Kanit', sans-serif",
            align: 'left'
          });
        }

        // Cassiopeia angle bisector
        ctx.strokeStyle = palette.cassLine;
        ctx.lineWidth = 1.7;
        ctx.setLineDash([5, 5]);
        ctx.beginPath();
        started = false;
        for (const pt of geom.cassBisectorPts) {
          const p = projectNorthernSky(pt.azDeg, pt.altDeg, projOpts);
          if (!p.visible) { started = false; continue; }
          if (!started) { ctx.moveTo(p.x, p.y); started = true; }
          else ctx.lineTo(p.x, p.y);
        }
        ctx.stroke();
        ctx.restore();
      }

      // Layer 3: Vertical Altitude drop-line from Polaris to Horizon N (Alt ≈ φ)
      if (showAlt) {
        const pPol = projectNorthernSky(geom.polarisHoriz.azDeg, geom.polarisHoriz.altDeg, projOpts);
        ctx.save();
        ctx.strokeStyle = palette.altLine;
        ctx.lineWidth = 2.0;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        geom.altDropPts.forEach((pt, idx) => {
          const p = projectNorthernSky(pt.azDeg, pt.altDeg, projOpts);
          if (idx === 0) ctx.moveTo(p.x, p.y);
          else ctx.lineTo(p.x, p.y);
        });
        ctx.stroke();
        ctx.setLineDash([]);

        // Right-angle square marker at horizon N
        ctx.strokeRect(pNorth.x, pNorth.y - 9, 9, 9);
        ctx.restore();

        const midY = (pPol.y + pNorth.y) * 0.5;
        drawHaloText(
          ctx,
          `Alt ≈ ${geom.polarisHoriz.altDeg.toFixed(1)}° (φ = ${latDeg.toFixed(1)}°)`,
          pPol.x + 12,
          midY,
          palette.altLine,
          palette.halo,
          { font: "700 12px 'Sarabun', 'Kanit', sans-serif", align: 'left' }
        );
      }

      // Draw key constellation stars clearly with soft radial halos
      const drawKeyStar = (star, isPolaris) => {
        if (!star || star.altDeg < -2) return;
        const p = projectNorthernSky(star.azDeg, star.altDeg, projOpts);
        if (!p.visible) return;
        const r = clamp(3.8 - star.mag * 0.48, 2.0, 4.2);
        const haloR = isPolaris && (showHop || showAlt) ? r * 4.2 : r * 2.8;
        const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, haloR);
        g.addColorStop(0, isPolaris && (showHop || showAlt) ? palette.polarisGlow : palette.starHalo);
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(p.x, p.y, haloR, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = palette.starCore;
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        ctx.fill();
      };

      for (const k of [...BIG_DIPPER_KEYS, ...CASSIOPEIA_KEYS, ...URSA_MINOR_KEYS]) {
        drawKeyStar(geom.stars[k], k === 'polaris');
      }

      // Highlight Polaris label when guides or altitude drop-line are shown
      if (showHop || showAlt || showConst) {
        const pPol = projectNorthernSky(geom.polarisHoriz.azDeg, geom.polarisHoriz.altDeg, projOpts);
        drawHaloText(
          ctx,
          'ดาวเหนือ (Polaris)',
          pPol.x,
          pPol.y - 16,
          showHop ? palette.hopLine : palette.constLabel,
          palette.halo,
          { font: "700 12px 'Sarabun', 'Kanit', sans-serif", align: 'center' }
        );
      }

      // Horizon ground fill along Alt = 0°
      ctx.save();
      ctx.beginPath();
      let hStarted = false;
      for (let az = -70; az <= 70; az += 2) {
        const p = projectNorthernSky(az, 0, projOpts);
        if (!hStarted) { ctx.moveTo(p.x, p.y); hStarted = true; }
        else ctx.lineTo(p.x, p.y);
      }
      ctx.lineTo(width + 20, height + 20);
      ctx.lineTo(-20, height + 20);
      ctx.closePath();
      const gGrad = ctx.createLinearGradient(0, pNorth.y, 0, height);
      gGrad.addColorStop(0, palette.groundTop);
      gGrad.addColorStop(1, palette.groundBot);
      ctx.fillStyle = gGrad;
      ctx.fill();

      // Horizon line stroke
      ctx.strokeStyle = palette.horizonLine;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      hStarted = false;
      for (let az = -70; az <= 70; az += 2) {
        const p = projectNorthernSky(az, 0, projOpts);
        if (!hStarted) { ctx.moveTo(p.x, p.y); hStarted = true; }
        else ctx.lineTo(p.x, p.y);
      }
      ctx.stroke();
      ctx.restore();

      // Horizon cardinal marker N (Az = 0°) and minor azimuth ticks
      const compassMarks = [
        { az: -45, label: 'NW' },
        { az: -30, label: '330°' },
        { az: -15, label: '345°' },
        { az: 0, label: 'N (0°)' },
        { az: 15, label: '15°' },
        { az: 30, label: '30°' },
        { az: 45, label: 'NE' }
      ];
      for (const mk of compassMarks) {
        const p = projectNorthernSky(mk.az, 0, projOpts);
        if (!p.visible) continue;
        ctx.strokeStyle = palette.horizonLine;
        ctx.lineWidth = mk.az === 0 ? 2.2 : 1.1;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y - (mk.az === 0 ? 5 : 3));
        ctx.lineTo(p.x, p.y + (mk.az === 0 ? 5 : 3));
        ctx.stroke();
        drawHaloText(
          ctx,
          mk.label,
          p.x,
          p.y + 15,
          mk.az === 0 ? palette.cardinalText : palette.gridLabel,
          palette.halo,
          {
            font: mk.az === 0
              ? "700 12px 'Sarabun', 'Kanit', sans-serif"
              : "500 10.5px 'Sarabun', 'Kanit', sans-serif",
            align: 'center'
          }
        );
      }

      // Altitude labels along left meridian edge
      for (let alt = 10; alt <= 80; alt += 10) {
        if (alt > metrics.altMax) break;
        const p = projectNorthernSky(-45, alt, projOpts);
        if (!p.visible || p.x < 14 || p.y < 14 || p.y > height - 28) continue;
        drawHaloText(
          ctx,
          `${alt}°`,
          p.x - 6,
          p.y,
          palette.gridLabel,
          palette.halo,
          { font: "500 10px 'Sarabun', 'Kanit', sans-serif", align: 'right' }
        );
      }

      // Fixed 10° reference scale bar (bottom-right)
      drawScaleBar(ctx, metrics, palette);

      // Interactive draggable/stackable/rotatable 10° ruler tool
      drawRuler(ctx, metrics, palette);

      ctx.restore();
      return { geom, metrics };
    }

    function pointToSegmentDist(px, py, x1, y1, x2, y2) {
      const dx = x2 - x1;
      const dy = y2 - y1;
      const lenSq = dx * dx + dy * dy;
      if (lenSq < 1e-6) return Math.hypot(px - x1, py - y1);
      const t = clamp(((px - x1) * dx + (py - y1) * dy) / lenSq, 0, 1);
      return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
    }

    function getCanvasPoint(e) {
      const rect = canvas.getBoundingClientRect();
      return {
        x: e.clientX - rect.left,
        y: e.clientY - rect.top
      };
    }

    function onPointerDown(e) {
      if (!ruler.active || !lastMetrics) return;
      ensureRulerPosition(lastMetrics);
      const pt = getCanvasPoint(e);
      const handle = getRulerHandlePos(lastMetrics);

      if (Math.hypot(pt.x - handle.x, pt.y - handle.y) <= 18) {
        dragMode = 'rotate';
        activePointerId = e.pointerId;
        canvas.setPointerCapture?.(e.pointerId);
        e.preventDefault();
        return;
      }

      const distBody = pointToSegmentDist(pt.x, pt.y, ruler.x, ruler.y, handle.tipX, handle.tipY);
      if (distBody <= 18) {
        dragMode = 'move';
        dragOffset = { x: pt.x - ruler.x, y: pt.y - ruler.y };
        activePointerId = e.pointerId;
        canvas.setPointerCapture?.(e.pointerId);
        e.preventDefault();
      }
    }

    function onPointerMove(e) {
      if (!dragMode || e.pointerId !== activePointerId || !lastMetrics) return;
      const pt = getCanvasPoint(e);
      if (dragMode === 'rotate') {
        const dx = pt.x - ruler.x;
        const dy = pt.y - ruler.y;
        if (Math.hypot(dx, dy) > 8) {
          ruler.angleRad = Math.atan2(dy, dx);
        }
      } else if (dragMode === 'move') {
        let nx = clamp(pt.x - dragOffset.x, 12, lastMetrics.w - 12);
        let ny = clamp(pt.y - dragOffset.y, 12, lastMetrics.h - 12);
        // Gentle magnetic snap to horizon at N (Az = 0°, Alt = 0°)
        if (Math.abs(ny - lastMetrics.pNorthY) < 14 && Math.abs(nx - lastMetrics.pNorthX) < 36) {
          ny = lastMetrics.pNorthY;
        }
        ruler.x = nx;
        ruler.y = ny;
      }
      render();
      onRulerChange({ ...ruler });
    }

    function onPointerUp(e) {
      if (e.pointerId !== activePointerId) return;
      dragMode = null;
      activePointerId = null;
      try { canvas.releasePointerCapture?.(e.pointerId); } catch (_err) { /* ignore */ }
    }

    if (canvas) {
      canvas.addEventListener('pointerdown', onPointerDown);
      canvas.addEventListener('pointermove', onPointerMove);
      canvas.addEventListener('pointerup', onPointerUp);
      canvas.addEventListener('pointercancel', onPointerUp);
    }

    return {
      render,
      getRulerState: () => ({ ...ruler }),
      setRulerActive(active) {
        ruler.active = Boolean(active);
        if (ruler.active && lastMetrics) ensureRulerPosition(lastMetrics);
        render();
        onRulerChange({ ...ruler });
      },
      stackRuler() {
        ruler.active = true;
        ruler.stacks = ruler.stacks >= 6 ? 1 : ruler.stacks + 1;
        if (lastMetrics) ensureRulerPosition(lastMetrics);
        render();
        onRulerChange({ ...ruler });
      },
      resetRuler() {
        ruler.angleRad = -Math.PI / 2;
        ruler.stacks = 2;
        ruler.x = null;
        ruler.y = null;
        if (lastMetrics) ensureRulerPosition(lastMetrics);
        render();
        onRulerChange({ ...ruler });
      },
      dispose() {
        if (!canvas) return;
        canvas.removeEventListener('pointerdown', onPointerDown);
        canvas.removeEventListener('pointermove', onPointerMove);
        canvas.removeEventListener('pointerup', onPointerUp);
        canvas.removeEventListener('pointercancel', onPointerUp);
      }
    };
  }

  const api = {
    BIG_DIPPER_KEYS,
    CASSIOPEIA_KEYS,
    URSA_MINOR_KEYS,
    computePxPerDeg,
    scaleBarLengthPx,
    projectNorthernSky,
    unprojectDeltaDeg,
    computeStarHoppingGeometry,
    createPolarisHuntController
  };

  root.PolarisHunt = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
