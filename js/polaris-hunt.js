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

  function sphericalSpanDeg(az1, alt1, az2, alt2) {
    const a1 = clamp(Number(alt1), -90, 90) * DEG2RAD;
    const a2 = clamp(Number(alt2), -90, 90) * DEG2RAD;
    const dz = (Number(az2) - Number(az1)) * DEG2RAD;
    const cosC = clamp(Math.sin(a1) * Math.sin(a2) + Math.cos(a1) * Math.cos(a2) * Math.cos(dz), -1, 1);
    return Math.acos(cosC) * RAD2DEG;
  }

  function sampleGreatCircle(vStart, vEnd, steps) {
    const a = vecNorm(vStart);
    const b = vecNorm(vEnd);
    const dotAB = clamp(vecDot(a, b), -1, 1);
    const ang = Math.acos(dotAB);
    const n = Math.max(2, steps || 12);
    if (ang < 1e-9) return [nwuToAzAlt(a), nwuToAzAlt(b)];
    const uT = vecNorm({
      x: b.x - dotAB * a.x,
      y: b.y - dotAB * a.y,
      z: b.z - dotAB * a.z
    });
    const pts = [];
    for (let i = 0; i <= n; i++) {
      const th = (i / n) * ang;
      const pt = vecNorm({
        x: Math.cos(th) * a.x + Math.sin(th) * uT.x,
        y: Math.cos(th) * a.y + Math.sin(th) * uT.y,
        z: Math.cos(th) * a.z + Math.sin(th) * uT.z
      });
      pts.push(nwuToAzAlt(pt));
    }
    return pts;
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

  /**
   * Exact inverse Azimuthal-Equidistant projection from canvas pixels (px, py) to spherical { azDeg, altDeg }.
   */
  function unprojectNorthernSky(px, py, opts) {
    const m = getProjectionMetrics(opts?.width, opts?.height, opts?.latDeg);
    const xDeg = (Number(px) - m.cx) / m.pxPerDeg;
    const yDeg = (m.cy - Number(py)) / m.pxPerDeg;
    const xRad = xDeg * DEG2RAD;
    const yRad = yDeg * DEG2RAD;
    const c = Math.hypot(xRad, yRad);
    if (c < 1e-12) {
      return { azDeg: 0, altDeg: m.altCenter };
    }
    const alt0 = m.altCenter * DEG2RAD;
    const sinAlt0 = Math.sin(alt0);
    const cosAlt0 = Math.cos(alt0);
    const sinC = Math.sin(c);
    const cosC = Math.cos(c);

    const sinAlt = clamp(cosC * sinAlt0 + (yRad * sinC * cosAlt0) / c, -1, 1);
    const altDeg = Math.asin(sinAlt) * RAD2DEG;
    const dAzRad = Math.atan2(xRad * sinC, c * cosAlt0 * cosC - yRad * sinAlt0 * sinC);
    const azDeg = Math.abs(xDeg) < 1e-12 ? (c * RAD2DEG <= 180 ? 0 : 180) : mod360(dAzRad * RAD2DEG);
    return { azDeg, altDeg };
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
    const caph = stars.caph;
    const schedar = stars.schedar;
    const navi = stars.navi;
    const ruchbah = stars.ruchbah;
    const segin = stars.segin;

    if (!merak || !dubhe || !polaris || !caph || !schedar || !navi || !ruchbah || !segin) {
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

    // Cassiopeia exact textbook outer-wing intersection:
    // Extend Caph -> Schedar and Segin -> Ruchbah great circles to meet at virtual vertex O (vInt),
    // then project along great circle O -> Navi outward to 5 * Dist(O, Navi).
    const vCaph = vecNorm(caph);
    const vSchedar = vecNorm(schedar);
    const vN = vecNorm(navi);
    const vRuchbah = vecNorm(ruchbah);
    const vSegin = vecNorm(segin);

    const n1 = vecNorm(vecCross(vCaph, vSchedar));
    const n2 = vecNorm(vecCross(vSegin, vRuchbah));
    let vInt = vecNorm(vecCross(n1, n2));
    if (vecDot(vInt, vN) < 0) {
      vInt = { x: -vInt.x, y: -vInt.y, z: -vInt.z };
    }
    const cassVertexHoriz = nwuToAzAlt(vInt);
    const cassWingExtCaph = sampleGreatCircle(vSchedar, vInt, 12);
    const cassWingExtSegin = sampleGreatCircle(vRuchbah, vInt, 12);

    const dotIN = clamp(vecDot(vInt, vN), -1, 1);
    const stepIN = Math.acos(dotIN);
    const uIN = vecNorm({
      x: vN.x - dotIN * vInt.x,
      y: vN.y - dotIN * vInt.y,
      z: vN.z - dotIN * vInt.z
    });
    const cassGuidePts = [];
    const cassSteps = 32;
    const cassTotalAngle = Math.min(Math.PI * 0.48, 5 * stepIN);
    for (let i = 0; i <= cassSteps; i++) {
      const th = (i / cassSteps) * cassTotalAngle;
      const pt = vecNorm({
        x: Math.cos(th) * vInt.x + Math.sin(th) * uIN.x,
        y: Math.cos(th) * vInt.y + Math.sin(th) * uIN.y,
        z: Math.cos(th) * vInt.z + Math.sin(th) * uIN.z
      });
      cassGuidePts.push(nwuToAzAlt(pt));
    }
    const cassNormal = vecNorm(vecCross(vInt, uIN));
    const cassMissDeg = Math.asin(clamp(Math.abs(vecDot(cassNormal, vP)), 0, 1)) * RAD2DEG;

    // Horizon N & vertical altitude drop-line from Polaris down along constant azimuth (polaris.azDeg, alt -> 0°)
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
    for (let i = 0; i <= dropSteps; i++) {
      const t = i / dropSteps;
      altDropPts.push({
        azDeg: polarisHoriz.azDeg,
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
      cassWingExtCaph,
      cassWingExtSegin,
      cassVertexHoriz,
      cassGuidePts,
      cassBisectorPts: cassGuidePts,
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

    // Ruler anchored in sky coordinates so changing φ or resizing keeps it cleanly attached
    const ruler = {
      active: false,
      baseAzDeg: 0,
      baseAltDeg: 0,
      angleRad: -Math.PI / 2,
      stacks: 2
    };

    let lastMetrics = null;
    let lastRulerScreen = null;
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

    function getRulerScreenGeom(metrics) {
      const projOpts = { width: metrics.w, height: metrics.h, latDeg: metrics.lat };
      const pBase = projectNorthernSky(ruler.baseAzDeg, ruler.baseAltDeg, projOpts);
      const bx = clamp(pBase.x, 14, metrics.w - 14);
      const by = clamp(pBase.y, 14, metrics.h - 14);
      const totalDeg = ruler.stacks * 10;
      const lenPx = scaleBarLengthPx(totalDeg, metrics.pxPerDeg);
      const tipX = bx + Math.cos(ruler.angleRad) * lenPx;
      const tipY = by + Math.sin(ruler.angleRad) * lenPx;
      const rawHx = bx + Math.cos(ruler.angleRad) * (lenPx + 18);
      const rawHy = by + Math.sin(ruler.angleRad) * (lenPx + 18);
      const hx = clamp(rawHx, 14, metrics.w - 14);
      const hy = clamp(rawHy, 14, metrics.h - 14);

      const baseSky = unprojectNorthernSky(bx, by, projOpts);
      const tipSky = unprojectNorthernSky(tipX, tipY, projOpts);
      const spanDeg = sphericalSpanDeg(baseSky.azDeg, baseSky.altDeg, tipSky.azDeg, tipSky.altDeg);

      return {
        bx,
        by,
        tipX,
        tipY,
        hx,
        hy,
        lenPx,
        totalDeg,
        baseSky,
        tipSky,
        spanDeg
      };
    }

    function buildRulerPayload(metrics) {
      const g = metrics ? getRulerScreenGeom(metrics) : null;
      return {
        ...ruler,
        baseAltDeg: g ? g.baseSky.altDeg : ruler.baseAltDeg,
        baseAzDeg: g ? g.baseSky.azDeg : ruler.baseAzDeg,
        tipAltDeg: g ? g.tipSky.altDeg : 0,
        tipAzDeg: g ? g.tipSky.azDeg : 0,
        spanDeg: g ? g.spanDeg : ruler.stacks * 10,
        totalDeg: ruler.stacks * 10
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
      const isCompact = metrics.w < 460 || metrics.h < 280 || barLen < 56;
      const marginRight = Math.max(isCompact ? 14 : 22, metrics.w * 0.035);
      const marginBottom = Math.max(isCompact ? 18 : 22, metrics.h * 0.045);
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

      if (isCompact) {
        drawHaloText(
          ctx,
          '10°',
          ox + barLen * 0.5,
          oy - barLen * 0.5 - 4,
          palette.scaleBarText,
          palette.halo,
          { font: "700 10.5px 'Sarabun', 'Kanit', sans-serif", align: 'center', baseline: 'middle' }
        );
      } else {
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
      }
      ctx.restore();
    }

    function drawRuler(ctx, metrics, palette) {
      if (!ruler.active) {
        lastRulerScreen = null;
        return;
      }
      const g = getRulerScreenGeom(metrics);
      lastRulerScreen = g;
      const totalDeg = g.totalDeg;
      const lenPx = g.lenPx;

      ctx.save();
      ctx.translate(g.bx, g.by);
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

      // Subtle grip dots along the ruler body to afford dragging
      ctx.fillStyle = palette.rulerTickMinor;
      const gripCenter = lenPx * 0.5;
      for (let i = -1; i <= 1; i++) {
        ctx.beginPath();
        ctx.arc(gripCenter + i * 6, -halfW * 0.45, 1.3, 0, Math.PI * 2);
        ctx.arc(gripCenter + i * 6, halfW * 0.45, 1.3, 0, Math.PI * 2);
        ctx.fill();
      }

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

      ctx.restore();

      // Connector + clamped rotation handle with rotate glyph outside rotated context
      ctx.save();
      ctx.strokeStyle = palette.rulerAccent;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(g.tipX, g.tipY);
      ctx.lineTo(g.hx, g.hy);
      ctx.stroke();

      ctx.fillStyle = palette.rulerHandleBg;
      ctx.beginPath();
      ctx.arc(g.hx, g.hy, 9.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = palette.rulerAccent;
      ctx.lineWidth = 1.8;
      ctx.stroke();

      // Vector circular rotate glyph (avoids Linux Unicode '↻' tofu)
      ctx.strokeStyle = palette.rulerAccent;
      ctx.lineWidth = 1.65;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(g.hx, g.hy, 4.4, -Math.PI * 0.25, Math.PI * 1.35, false);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(g.hx + 1.8, g.hy - 5.2);
      ctx.lineTo(g.hx + 3.4, g.hy - 3.0);
      ctx.lineTo(g.hx + 1.0, g.hy - 2.3);
      ctx.stroke();
      ctx.restore();

      // Halo labels outside rotated context so Thai text stays upright
      const angleDeg = mod360((ruler.angleRad + Math.PI / 2) * RAD2DEG);
      const dispTilt = angleDeg > 180 ? angleDeg - 360 : angleDeg;
      const labelLines = Math.abs(dispTilt) < 6
        ? `${g.spanDeg.toFixed(1)}° (${ruler.stacks}×10°) • ปลาย ${g.tipSky.altDeg.toFixed(1)}°`
        : `${g.spanDeg.toFixed(1)}° • ฐาน ${g.baseSky.altDeg.toFixed(1)}° → ปลาย ${g.tipSky.altDeg.toFixed(1)}°`;
      const midX = (g.bx + g.tipX) * 0.5;
      const midY = (g.by + g.tipY) * 0.5;
      const nx = -Math.sin(ruler.angleRad);
      const ny = Math.cos(ruler.angleRad);
      ctx.save();
      ctx.font = "700 11.5px 'Sarabun', 'Kanit', sans-serif";
      const tw = ctx.measureText(labelLines).width;
      ctx.restore();
      const labelHalfW = Math.min(metrics.w * 0.48, tw * 0.5 + 8);
      const lx = clamp(midX + nx * 24, labelHalfW, Math.max(labelHalfW, metrics.w - labelHalfW));
      const ly = clamp(midY + ny * 24, 18, metrics.h - 24);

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
      const height = Math.max(180, Math.round(rect.height || canvas.clientHeight || 460));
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
            cassExt: 'rgba(15, 118, 110, 0.52)',
            altLine: '#b91c1c',
            ncpColor: '#0c4a6e',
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
            cassExt: 'rgba(45, 212, 191, 0.52)',
            altLine: '#fb7185',
            ncpColor: '#e0f2fe',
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

        if (geom.stars.alioth && geom.stars.alioth.altDeg > 2) {
          const pA = projectNorthernSky(geom.stars.alioth.azDeg, geom.stars.alioth.altDeg, projOpts);
          drawHaloText(ctx, 'กลุ่มดาวหมีใหญ่ (จระเข้)', pA.x, pA.y - 16, palette.constLabel, palette.halo, {
            font: "700 12px 'Sarabun', 'Kanit', sans-serif",
            align: 'center'
          });
        }
        if (geom.stars.navi && geom.stars.navi.altDeg > 2) {
          const pC = projectNorthernSky(geom.stars.navi.azDeg, geom.stars.navi.altDeg, projOpts);
          drawHaloText(ctx, 'กลุ่มดาวค้างคาว (Cassiopeia)', pC.x, pC.y - 16, palette.cassLine, palette.halo, {
            font: "700 12px 'Sarabun', 'Kanit', sans-serif",
            align: 'center'
          });
        }
      }

      // Layer 2: Star-hopping guides (Merak -> Dubhe 5x + Cassiopeia outer-wing intersection O -> Navi)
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

        // Cassiopeia outer-wing dotted extensions: Caph->Schedar->O and Segin->Ruchbah->O
        ctx.strokeStyle = palette.cassExt;
        ctx.lineWidth = 1.3;
        ctx.setLineDash([2, 4]);
        for (const extPts of [geom.cassWingExtCaph, geom.cassWingExtSegin]) {
          ctx.beginPath();
          started = false;
          for (const pt of extPts) {
            const p = projectNorthernSky(pt.azDeg, pt.altDeg, projOpts);
            if (!p.visible) { started = false; continue; }
            if (!started) { ctx.moveTo(p.x, p.y); started = true; }
            else ctx.lineTo(p.x, p.y);
          }
          ctx.stroke();
        }

        // Virtual intersection marker O
        const pO = projectNorthernSky(geom.cassVertexHoriz.azDeg, geom.cassVertexHoriz.altDeg, projOpts);
        if (pO.visible) {
          ctx.setLineDash([]);
          ctx.strokeStyle = palette.cassLine;
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.arc(pO.x, pO.y, 3.2, 0, Math.PI * 2);
          ctx.stroke();
        }

        // Cassiopeia guide ray: O -> Navi -> Polaris
        ctx.strokeStyle = palette.cassLine;
        ctx.lineWidth = 1.75;
        ctx.setLineDash([5, 5]);
        ctx.beginPath();
        started = false;
        for (const pt of geom.cassGuidePts) {
          const p = projectNorthernSky(pt.azDeg, pt.altDeg, projOpts);
          if (!p.visible) { started = false; continue; }
          if (!started) { ctx.moveTo(p.x, p.y); started = true; }
          else ctx.lineTo(p.x, p.y);
        }
        ctx.stroke();
        ctx.restore();
      }

      // Layer 3: Perpendicular Altitude drop-line at constant Polaris azimuth + true NCP marker
      if (showAlt) {
        const pPol = projectNorthernSky(geom.polarisHoriz.azDeg, geom.polarisHoriz.altDeg, projOpts);
        const pPolBase = projectNorthernSky(geom.polarisHoriz.azDeg, 0, projOpts);
        const pNcp = projectNorthernSky(0, latDeg, projOpts);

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

        // Right-angle square marker at (polaris.azDeg, 0°)
        const sqDir = pPolBase.x >= pNorth.x ? -1 : 1;
        ctx.strokeRect(pPolBase.x, pPolBase.y - 9, 9 * sqDir, 9);

        // Subtle '+' marker at true NCP (Az = 0°, Alt = φ)
        if (pNcp.visible) {
          ctx.strokeStyle = palette.ncpColor;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(pNcp.x - 5, pNcp.y);
          ctx.lineTo(pNcp.x + 5, pNcp.y);
          ctx.moveTo(pNcp.x, pNcp.y - 5);
          ctx.lineTo(pNcp.x, pNcp.y + 5);
          ctx.stroke();
        }
        ctx.restore();

        const midY = (pPol.y + pPolBase.y) * 0.5;
        const altFont = "700 11.5px 'Sarabun', 'Kanit', sans-serif";
        const singleLine = `Alt = ${geom.polarisHoriz.altDeg.toFixed(1)}° (φ = ${latDeg.toFixed(1)}° • Polaris ห่าง NCP ~0.74°)`;
        ctx.save();
        ctx.font = altFont;
        const singleW = ctx.measureText(singleLine).width;
        if (width < 480 || singleW > width - 28) {
          const line1 = `Alt = ${geom.polarisHoriz.altDeg.toFixed(1)}° (φ = ${latDeg.toFixed(1)}°)`;
          const line2 = 'Polaris ห่าง NCP ~0.74°';
          const maxLineW = Math.max(ctx.measureText(line1).width, ctx.measureText(line2).width);
          ctx.restore();
          const maxLeft = Math.max(12, width - maxLineW - 12);
          const labelX = clamp(pPol.x + 12, 12, maxLeft);
          drawHaloText(ctx, line1, labelX, midY - 7, palette.altLine, palette.halo, { font: altFont, align: 'left' });
          drawHaloText(ctx, line2, labelX, midY + 8, palette.altLine, palette.halo, { font: altFont, align: 'left' });
        } else {
          ctx.restore();
          const maxLeft = Math.max(12, width - singleW - 12);
          const labelX = clamp(pPol.x + 12, 12, maxLeft);
          drawHaloText(ctx, singleLine, labelX, midY, palette.altLine, palette.halo, { font: altFont, align: 'left' });
        }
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

      if (canvas) {
        canvas.style.cursor = ruler.active ? (dragMode === 'rotate' ? 'grabbing' : (dragMode === 'move' ? 'move' : 'default')) : 'default';
      }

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

    function hitTestRuler(pt) {
      if (!ruler.active || !lastMetrics) return null;
      const g = lastRulerScreen || getRulerScreenGeom(lastMetrics);
      if (Math.hypot(pt.x - g.hx, pt.y - g.hy) <= 18) return 'rotate';
      const distBody = pointToSegmentDist(pt.x, pt.y, g.bx, g.by, g.tipX, g.tipY);
      if (distBody <= 18) return 'move';
      return null;
    }

    function onPointerDown(e) {
      if (!ruler.active || !lastMetrics) return;
      const g = lastRulerScreen || getRulerScreenGeom(lastMetrics);
      const pt = getCanvasPoint(e);
      const hit = hitTestRuler(pt);

      if (hit === 'rotate') {
        dragMode = 'rotate';
        activePointerId = e.pointerId;
        canvas.style.cursor = 'grabbing';
        canvas.setPointerCapture?.(e.pointerId);
        e.preventDefault();
      } else if (hit === 'move') {
        dragMode = 'move';
        dragOffset = { x: pt.x - g.bx, y: pt.y - g.by };
        activePointerId = e.pointerId;
        canvas.style.cursor = 'move';
        canvas.setPointerCapture?.(e.pointerId);
        e.preventDefault();
      }
    }

    function onPointerMove(e) {
      if (!lastMetrics) return;
      const pt = getCanvasPoint(e);
      if (!dragMode) {
        if (!ruler.active) {
          canvas.style.cursor = 'default';
          return;
        }
        const hit = hitTestRuler(pt);
        canvas.style.cursor = hit === 'rotate' ? 'grab' : (hit === 'move' ? 'move' : 'default');
        return;
      }
      if (e.pointerId !== activePointerId) return;
      const projOpts = { width: lastMetrics.w, height: lastMetrics.h, latDeg: lastMetrics.lat };
      if (dragMode === 'rotate') {
        const g = lastRulerScreen || getRulerScreenGeom(lastMetrics);
        const dx = pt.x - g.bx;
        const dy = pt.y - g.by;
        if (Math.hypot(dx, dy) > 8) {
          ruler.angleRad = Math.atan2(dy, dx);
        }
      } else if (dragMode === 'move') {
        const nx = clamp(pt.x - dragOffset.x, 14, lastMetrics.w - 14);
        const ny = clamp(pt.y - dragOffset.y, 14, lastMetrics.h - 14);
        const sky = unprojectNorthernSky(nx, ny, projOpts);
        let baseAz = sky.azDeg;
        let baseAlt = clamp(sky.altDeg, -5, 85);
        // Gentle magnetic snap to horizon at Alt = 0° (and N = 0° if near north meridian)
        if (Math.abs(ny - lastMetrics.pNorthY) < 14 && Math.abs(nx - lastMetrics.pNorthX) < 36) {
          baseAz = 0;
          baseAlt = 0;
        } else if (Math.abs(baseAlt) < 2.2) {
          baseAlt = 0;
        }
        ruler.baseAzDeg = baseAz;
        ruler.baseAltDeg = baseAlt;
      }
      render();
      onRulerChange(buildRulerPayload(lastMetrics));
    }

    function onPointerUp(e) {
      if (e.pointerId !== activePointerId) return;
      dragMode = null;
      activePointerId = null;
      try { canvas.releasePointerCapture?.(e.pointerId); } catch (_err) { /* ignore */ }
      if (lastMetrics) {
        const hit = hitTestRuler(getCanvasPoint(e));
        canvas.style.cursor = ruler.active ? (hit === 'rotate' ? 'grab' : (hit === 'move' ? 'move' : 'default')) : 'default';
      }
    }

    function onKeyDown(e) {
      if (!ruler.active || !lastMetrics) return;
      const stepDeg = e.shiftKey ? 5 : 1;
      const rotRad = (e.shiftKey ? 10 : 3) * DEG2RAD;
      let handled = true;
      if (e.key === 'ArrowLeft') {
        ruler.baseAzDeg = mod360(ruler.baseAzDeg - stepDeg);
      } else if (e.key === 'ArrowRight') {
        ruler.baseAzDeg = mod360(ruler.baseAzDeg + stepDeg);
      } else if (e.key === 'ArrowUp') {
        ruler.baseAltDeg = clamp(ruler.baseAltDeg + stepDeg, -5, 85);
      } else if (e.key === 'ArrowDown') {
        ruler.baseAltDeg = clamp(ruler.baseAltDeg - stepDeg, -5, 85);
      } else if (e.key === '[') {
        ruler.angleRad -= rotRad;
      } else if (e.key === ']') {
        ruler.angleRad += rotRad;
      } else {
        handled = false;
      }
      if (handled) {
        e.preventDefault();
        render();
        onRulerChange(buildRulerPayload(lastMetrics));
      }
    }

    if (canvas) {
      canvas.addEventListener('pointerdown', onPointerDown);
      canvas.addEventListener('pointermove', onPointerMove);
      canvas.addEventListener('pointerup', onPointerUp);
      canvas.addEventListener('pointercancel', onPointerUp);
      canvas.addEventListener('keydown', onKeyDown);
    }

    return {
      render,
      getRulerState: () => buildRulerPayload(lastMetrics),
      setRulerActive(active) {
        ruler.active = Boolean(active);
        render();
        onRulerChange(buildRulerPayload(lastMetrics));
      },
      stackRuler() {
        ruler.active = true;
        ruler.stacks = ruler.stacks >= 6 ? 1 : ruler.stacks + 1;
        render();
        onRulerChange(buildRulerPayload(lastMetrics));
      },
      resetRuler() {
        ruler.baseAzDeg = 0;
        ruler.baseAltDeg = 0;
        ruler.angleRad = -Math.PI / 2;
        ruler.stacks = 2;
        render();
        onRulerChange(buildRulerPayload(lastMetrics));
      },
      dispose() {
        if (!canvas) return;
        canvas.removeEventListener('pointerdown', onPointerDown);
        canvas.removeEventListener('pointermove', onPointerMove);
        canvas.removeEventListener('pointerup', onPointerUp);
        canvas.removeEventListener('pointercancel', onPointerUp);
        canvas.removeEventListener('keydown', onKeyDown);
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
    unprojectNorthernSky,
    unprojectDeltaDeg,
    sphericalSpanDeg,
    computeStarHoppingGeometry,
    createPolarisHuntController
  };

  root.PolarisHunt = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
