(function (root) {
  'use strict';

  const DEG2RAD = Math.PI / 180;
  const RAD2DEG = 180 / Math.PI;
  const J2000_JD = 2451545.0;
  const J2000_OBLIQUITY_DEG = 23.4392911;

  // IAU 1958 Galactic Coordinate System in J2000.0 frame
  const NGP_RA_DEG = 192.85948;
  const NGP_DEC_DEG = 27.12825;
  const L_NCP_DEG = 122.93192;

  function clamp(v, min, max) {
    if (typeof v !== 'number' || Number.isNaN(v)) return min;
    if (v === Infinity) return max;
    if (v === -Infinity) return min;
    return Math.min(max, Math.max(min, v));
  }

  function utcMsFromParts(year, monthIdx, day, hh = 0, mm = 0, ss = 0) {
    const d = new Date(Date.UTC(2000, monthIdx, day, hh, mm, ss));
    d.setUTCFullYear(year);
    return d.getTime();
  }

  function mod360(deg) {
    return ((deg % 360) + 360) % 360;
  }

  function pad2(n) {
    return String(Math.floor(Math.abs(n))).padStart(2, '0');
  }

  function degToHmsParts(deg) {
    const totalHours = mod360(deg) / 15;
    let h = Math.floor(totalHours);
    let remM = (totalHours - h) * 60;
    let m = Math.floor(remM);
    let s = (remM - m) * 60;
    if (s >= 59.95) { s = 0; m += 1; }
    if (m >= 60) { m = 0; h = (h + 1) % 24; }
    return { h, m, s };
  }

  function formatHms(deg) {
    const { h, m, s } = degToHmsParts(deg);
    return `${pad2(h)}h ${pad2(m)}m ${s.toFixed(1).padStart(4, '0')}s`;
  }

  function formatHmsTex(deg) {
    const { h, m, s } = degToHmsParts(deg);
    return `${pad2(h)}^{\\mathrm{h}}\\,${pad2(m)}^{\\mathrm{m}}\\,${s.toFixed(1).padStart(4, '0')}^{\\mathrm{s}}`;
  }

  function degToDmsParts(deg) {
    const sign = deg < 0 ? -1 : 1;
    const abs = Math.abs(deg);
    let d = Math.floor(abs);
    let remM = (abs - d) * 60;
    let m = Math.floor(remM);
    let s = (remM - m) * 60;
    if (s >= 59.95) { s = 0; m += 1; }
    if (m >= 60) { m = 0; d += 1; }
    return { sign, d, m, s };
  }

  function formatSignedDms(deg) {
    const { sign, d, m, s } = degToDmsParts(deg);
    const prefix = sign < 0 ? '-' : '+';
    return `${prefix}${pad2(d)}° ${pad2(m)}' ${s.toFixed(1).padStart(4, '0')}"`;
  }

  function formatAzDms(deg) {
    const { d, m, s } = degToDmsParts(mod360(deg));
    return `${String(d).padStart(3, '0')}° ${pad2(m)}' ${s.toFixed(0).padStart(2, '0')}"`;
  }

  function formatHoursToClock(hr) {
    const clamped = ((hr % 24) + 24) % 24;
    let hh = Math.floor(clamped);
    let mm = Math.round((clamped - hh) * 60);
    if (mm >= 60) { mm = 0; hh = (hh + 1) % 24; }
    return `${pad2(hh)}:${pad2(mm)}`;
  }

  function compassLabel(az) {
    const dirs = [
      'เหนือ (N)', 'ตะวันออกเฉียงเหนือค่อนเหนือ (NNE)', 'ตะวันออกเฉียงเหนือ (NE)', 'ตะวันออกเฉียงเหนือค่อนตะวันออก (ENE)',
      'ตะวันออก (E)', 'ตะวันออกเฉียงใต้ค่อนตะวันออก (ESE)', 'ตะวันออกเฉียงใต้ (SE)', 'ตะวันออกเฉียงใต้ค่อนใต้ (SSE)',
      'ใต้ (S)', 'ตะวันตกเฉียงใต้ค่อนใต้ (SSW)', 'ตะวันตกเฉียงใต้ (SW)', 'ตะวันตกเฉียงใต้ค่อนตะวันตก (WSW)',
      'ตะวันตก (W)', 'ตะวันตกเฉียงเหนือค่อนตะวันตก (WNW)', 'ตะวันตกเฉียงเหนือ (NW)', 'ตะวันตกเฉียงเหนือค่อนเหนือ (NNW)'
    ];
    const idx = Math.round(mod360(az) / 22.5) % 16;
    return dirs[idx];
  }

  function compassShort(az) {
    const dirs = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
    return dirs[Math.round(mod360(az) / 22.5) % 16];
  }

  // Sæmundsson (1986) / Meeus Eq. 16.4: Geometric altitude -> Apparent refraction (deg), cutoff below -1°
  function computeRefractionDeg(altGeomDeg) {
    if (altGeomDeg < -1.0 || altGeomDeg >= 89.9) return 0;
    const hEff = Math.max(altGeomDeg, -0.7);
    const angleDeg = hEff + 10.3 / (hEff + 5.11);
    const rArcmin = 1.02 / Math.tan(angleDeg * DEG2RAD);
    const baseDeg = Math.max(0, rArcmin / 60);
    if (altGeomDeg < -0.7) {
      const t = (altGeomDeg - (-1.0)) / (-0.7 - (-1.0));
      return baseDeg * clamp(t, 0, 1);
    }
    return baseDeg;
  }

  // Bennett (1982) / Meeus Eq. 16.3: Apparent altitude -> Refraction (deg) for Horiz -> Eq inverse, cutoff below -1°
  function computeApparentRefractionDeg(altAppDeg) {
    if (altAppDeg < -1.0 || altAppDeg >= 89.9) return 0;
    const hEff = Math.max(altAppDeg, -0.3);
    const angleDeg = hEff + 7.31 / (hEff + 4.4);
    const rArcmin = 1.0 / Math.tan(angleDeg * DEG2RAD);
    const baseDeg = Math.max(0, rArcmin / 60);
    if (altAppDeg < -0.3) {
      const t = (altAppDeg - (-1.0)) / (-0.3 - (-1.0));
      return baseDeg * clamp(t, 0, 1);
    }
    return baseDeg;
  }

  function gmstFromJd(jd) {
    const d = jd - J2000_JD;
    const T = d / 36525.0;
    return mod360(
      280.46061837 +
      360.98564736629 * d +
      0.000387933 * T * T -
      (T * T * T) / 38710000.0
    );
  }

  function eclipticToEq(lambdaDeg, betaDeg, epsDeg) {
    const lam = lambdaDeg * DEG2RAD;
    const bet = betaDeg * DEG2RAD;
    const eps = epsDeg * DEG2RAD;
    const x = Math.cos(bet) * Math.cos(lam);
    const y = Math.cos(eps) * Math.cos(bet) * Math.sin(lam) - Math.sin(eps) * Math.sin(bet);
    const z = Math.sin(eps) * Math.cos(bet) * Math.sin(lam) + Math.cos(eps) * Math.sin(bet);
    const raDeg = mod360(Math.atan2(y, x) * RAD2DEG);
    const decDeg = Math.asin(clamp(z, -1, 1)) * RAD2DEG;
    return { raDeg, decDeg };
  }

  // Pole-safe Equatorial -> Ecliptic (avoids tan(±90°))
  function eqToEcliptic(raDeg, decDeg, epsDeg) {
    const ra = raDeg * DEG2RAD;
    const dec = decDeg * DEG2RAD;
    const eps = epsDeg * DEG2RAD;
    const sinBeta = Math.sin(dec) * Math.cos(eps) - Math.cos(dec) * Math.sin(eps) * Math.sin(ra);
    const betaDeg = Math.asin(clamp(sinBeta, -1, 1)) * RAD2DEG;
    const y = Math.cos(dec) * Math.sin(ra) * Math.cos(eps) + Math.sin(dec) * Math.sin(eps);
    const x = Math.cos(dec) * Math.cos(ra);
    const lambdaDeg = (Math.abs(x) < 1e-15 && Math.abs(y) < 1e-15)
      ? 0
      : mod360(Math.atan2(y, x) * RAD2DEG);
    return { lambdaDeg, betaDeg };
  }

  function eqToGalacticJ2000(raJ2000Deg, decJ2000Deg) {
    const a = raJ2000Deg * DEG2RAD;
    const d = decJ2000Deg * DEG2RAD;
    const aG = NGP_RA_DEG * DEG2RAD;
    const dG = NGP_DEC_DEG * DEG2RAD;

    const sinB = Math.sin(d) * Math.sin(dG) + Math.cos(d) * Math.cos(dG) * Math.cos(a - aG);
    const bDeg = Math.asin(clamp(sinB, -1, 1)) * RAD2DEG;
    const y = Math.cos(d) * Math.sin(a - aG);
    const x = Math.sin(d) * Math.cos(dG) - Math.cos(d) * Math.sin(dG) * Math.cos(a - aG);
    const lDeg = mod360(L_NCP_DEG - Math.atan2(y, x) * RAD2DEG);
    return { lDeg, bDeg };
  }

  function galacticToEqJ2000(lDeg, bDeg) {
    const l = lDeg * DEG2RAD;
    const b = bDeg * DEG2RAD;
    const dG = NGP_DEC_DEG * DEG2RAD;
    const dl = (L_NCP_DEG * DEG2RAD) - l;

    const sinD = Math.sin(b) * Math.sin(dG) + Math.cos(b) * Math.cos(dG) * Math.cos(dl);
    const decDeg = Math.asin(clamp(sinD, -1, 1)) * RAD2DEG;
    const y = Math.cos(b) * Math.sin(dl);
    const x = Math.sin(b) * Math.cos(dG) - Math.cos(b) * Math.sin(dG) * Math.cos(dl);
    const raDeg = mod360(NGP_RA_DEG + Math.atan2(y, x) * RAD2DEG);
    return { raDeg, decDeg };
  }

  function computeAirmass(altAppDeg) {
    if (altAppDeg < 0) return null;
    const denom = Math.sin(altAppDeg * DEG2RAD) + 0.50572 * Math.pow(altAppDeg + 6.07995, -1.6364);
    return denom > 0 ? 1 / denom : null;
  }

  // Pole-safe Parallactic Angle (avoids tan(±90°))
  function computeParallacticSigned(haDeg, decDeg, latDeg) {
    const H = haDeg * DEG2RAD;
    const d = decDeg * DEG2RAD;
    const p = latDeg * DEG2RAD;
    const y = Math.cos(p) * Math.sin(H);
    const x = Math.sin(p) * Math.cos(d) - Math.cos(p) * Math.sin(d) * Math.cos(H);
    if (Math.abs(x) < 1e-12 && Math.abs(y) < 1e-12) return 0;
    return Math.atan2(y, x) * RAD2DEG;
  }

  // Pole-safe Angular Separation & Position Angle (avoids tan(±90°))
  function computeAngularSeparation(ra1Deg, dec1Deg, ra2Deg, dec2Deg) {
    const a1 = ra1Deg * DEG2RAD;
    const d1 = dec1Deg * DEG2RAD;
    const a2 = ra2Deg * DEG2RAD;
    const d2 = dec2Deg * DEG2RAD;
    const da = a2 - a1;
    const num = Math.hypot(
      Math.cos(d2) * Math.sin(da),
      Math.cos(d1) * Math.sin(d2) - Math.sin(d1) * Math.cos(d2) * Math.cos(da)
    );
    const den = Math.sin(d1) * Math.sin(d2) + Math.cos(d1) * Math.cos(d2) * Math.cos(da);
    const sepDeg = Math.atan2(num, den) * RAD2DEG;
    const paY = Math.cos(d2) * Math.sin(da);
    const paX = Math.cos(d1) * Math.sin(d2) - Math.sin(d1) * Math.cos(d2) * Math.cos(da);
    const paDeg = (Math.abs(paX) < 1e-15 && Math.abs(paY) < 1e-15)
      ? 0
      : mod360(Math.atan2(paY, paX) * RAD2DEG);
    return { sepDeg, paDeg };
  }

  function solarCoordsAtJd(jd) {
    const d = jd - J2000_JD;
    const T = d / 36525.0;
    const epsDeg = 23.439291 - 0.0130042 * T;
    const meanLon = mod360(280.460 + 0.9856474 * d);
    const meanAnomRad = mod360(357.528 + 0.9856003 * d) * DEG2RAD;
    const lambdaDeg = mod360(meanLon + 1.915 * Math.sin(meanAnomRad) + 0.020 * Math.sin(2 * meanAnomRad));
    const eq = eclipticToEq(lambdaDeg, 0, epsDeg);
    return { epsDeg, lambdaDeg, raDeg: eq.raDeg, decDeg: eq.decDeg, meanLon };
  }

  // Meeus Ch. 47 Principal Lunar Periodic Terms
  function lunarCoordsAtJd(jd, sunLambdaDeg, epsDeg) {
    const d = jd - J2000_JD;
    const T = d / 36525.0;
    const Lp = mod360(218.3164477 + 481267.88123421 * T);
    const D  = mod360(297.8501921 + 445267.1114034 * T) * DEG2RAD;
    const M  = mod360(357.5291092 + 35999.0502909 * T) * DEG2RAD;
    const Mp = mod360(134.9633964 + 477198.8675055 * T) * DEG2RAD;
    const F  = mod360(93.2720950  + 483202.0175233 * T) * DEG2RAD;

    const lambdaDeg = mod360(
      Lp +
      6.288774 * Math.sin(Mp) +
      1.274027 * Math.sin(2 * D - Mp) +
      0.658314 * Math.sin(2 * D) +
      0.213618 * Math.sin(2 * Mp) -
      0.185116 * Math.sin(M) -
      0.114332 * Math.sin(2 * F)
    );

    const betaDeg =
      5.128122 * Math.sin(F) +
      0.280602 * Math.sin(Mp + F) +
      0.277693 * Math.sin(Mp - F) +
      0.173237 * Math.sin(2 * D - F);

    const eq = eclipticToEq(lambdaDeg, betaDeg, epsDeg);

    const phaseAngle360 = mod360(lambdaDeg - sunLambdaDeg);
    const cosPsi = clamp(
      Math.cos(betaDeg * DEG2RAD) * Math.cos((lambdaDeg - sunLambdaDeg) * DEG2RAD),
      -1, 1
    );
    const elongDeg = Math.acos(cosPsi) * RAD2DEG;
    const illumFrac = (1 - cosPsi) * 0.5;
    const ageDays = (phaseAngle360 / 360) * 29.530589;

    let phaseName = '';
    if (phaseAngle360 < 12 || phaseAngle360 >= 348) phaseName = 'จันทร์ดับ (New Moon)';
    else if (phaseAngle360 < 78) phaseName = 'ข้างขึ้นเสี้ยว (Waxing Crescent)';
    else if (phaseAngle360 < 102) phaseName = 'ขึ้นครึ่งดวง (First Quarter)';
    else if (phaseAngle360 < 168) phaseName = 'ข้างขึ้นค่อนดวง (Waxing Gibbous)';
    else if (phaseAngle360 < 192) phaseName = 'จันทร์เพ็ญ (Full Moon)';
    else if (phaseAngle360 < 258) phaseName = 'ข้างแรมค่อนดวง (Waning Gibbous)';
    else if (phaseAngle360 < 282) phaseName = 'แรมครึ่งดวง (Last Quarter)';
    else phaseName = 'ข้างแรมเสี้ยว (Waning Crescent)';

    return {
      lambdaDeg,
      betaDeg,
      raDeg: eq.raDeg,
      decDeg: eq.decDeg,
      phaseAngle360,
      elongDeg,
      illumFrac,
      ageDays,
      phaseName
    };
  }

  // Right-handed NWU Horizon Frame: +x = North, +y = West, +z = Zenith (+x × +y = +z)
  // Azimuth convention: N = 0°, E = 90°, S = 180°, W = 270°
  function eqToHorizVector(raDeg, decDeg, lstDeg, latDeg) {
    const haDeg = mod360(lstDeg - raDeg);
    const H = haDeg * DEG2RAD;
    const dec = decDeg * DEG2RAD;
    const lat = latDeg * DEG2RAD;

    const z = Math.sin(dec) * Math.sin(lat) + Math.cos(dec) * Math.cos(lat) * Math.cos(H);
    const x = Math.sin(dec) * Math.cos(lat) - Math.cos(dec) * Math.sin(lat) * Math.cos(H);
    const y = Math.cos(dec) * Math.sin(H);

    const altDeg = Math.asin(clamp(z, -1, 1)) * RAD2DEG;
    const azDeg = mod360(Math.atan2(-y, x) * RAD2DEG);

    return { x, y, z, haDeg, altDeg, azDeg };
  }

  function horizToVector(azDeg, altDeg) {
    const az = azDeg * DEG2RAD;
    const alt = altDeg * DEG2RAD;
    return {
      x: Math.cos(alt) * Math.cos(az),
      y: -Math.cos(alt) * Math.sin(az),
      z: Math.sin(alt)
    };
  }

  function horizToEq(azDeg, altDeg, lstDeg, latDeg) {
    const A = azDeg * DEG2RAD;
    const a = altDeg * DEG2RAD;
    const phi = latDeg * DEG2RAD;

    const sinDec = Math.sin(a) * Math.sin(phi) + Math.cos(a) * Math.cos(phi) * Math.cos(A);
    const decDeg = Math.asin(clamp(sinDec, -1, 1)) * RAD2DEG;

    const sinH = -Math.cos(a) * Math.sin(A);
    const cosH = Math.sin(a) * Math.cos(phi) - Math.cos(a) * Math.sin(phi) * Math.cos(A);
    const haDeg = mod360(Math.atan2(sinH, cosH) * RAD2DEG);
    const raDeg = mod360(lstDeg - haDeg);
    return { raDeg, decDeg, haDeg };
  }

  // IAU / Meeus Ch. 21 Equatorial Precession from J2000.0 to Epoch of Date (JD)
  function precessJ2000ToDate(raDeg, decDeg, jd) {
    const T = (jd - J2000_JD) / 36525.0;
    const zeta = ((2306.2181 * T + 0.30188 * T * T + 0.017998 * T * T * T) / 3600) * DEG2RAD;
    const z = ((2306.2181 * T + 1.09468 * T * T + 0.018203 * T * T * T) / 3600) * DEG2RAD;
    const theta = ((2004.3109 * T - 0.42665 * T * T - 0.041833 * T * T * T) / 3600) * DEG2RAD;

    const ra0 = raDeg * DEG2RAD;
    const dec0 = decDeg * DEG2RAD;
    const A = Math.cos(dec0) * Math.sin(ra0 + zeta);
    const B = Math.cos(theta) * Math.cos(dec0) * Math.cos(ra0 + zeta) - Math.sin(theta) * Math.sin(dec0);
    const C = Math.sin(theta) * Math.cos(dec0) * Math.cos(ra0 + zeta) + Math.cos(theta) * Math.sin(dec0);

    return {
      raDeg: mod360((Math.atan2(A, B) + z) * RAD2DEG),
      decDeg: Math.asin(clamp(C, -1, 1)) * RAD2DEG
    };
  }

  // Exact transpose of IAU / Meeus Ch. 21 Equatorial Precession from Epoch of Date (JD) back to J2000.0
  function precessDateToJ2000(raDeg, decDeg, jd) {
    const T = (jd - J2000_JD) / 36525.0;
    const zeta = ((2306.2181 * T + 0.30188 * T * T + 0.017998 * T * T * T) / 3600) * DEG2RAD;
    const z = ((2306.2181 * T + 1.09468 * T * T + 0.018203 * T * T * T) / 3600) * DEG2RAD;
    const theta = ((2004.3109 * T - 0.42665 * T * T - 0.041833 * T * T * T) / 3600) * DEG2RAD;

    const a1 = raDeg * DEG2RAD - z;
    const dec = decDeg * DEG2RAD;
    const A = Math.cos(dec) * Math.sin(a1);
    const B = Math.cos(theta) * Math.cos(dec) * Math.cos(a1) + Math.sin(theta) * Math.sin(dec);
    const C = -Math.sin(theta) * Math.cos(dec) * Math.cos(a1) + Math.cos(theta) * Math.sin(dec);

    return {
      raDeg: mod360((Math.atan2(A, B) - zeta) * RAD2DEG),
      decDeg: Math.asin(clamp(C, -1, 1)) * RAD2DEG
    };
  }

  function keplerHeliocentricEcliptic(elem, T) {
    const a = elem.a + elem.da * T;
    const e = elem.e + elem.de * T;
    const I = (elem.I + elem.dI * T) * DEG2RAD;
    const L = mod360(elem.L + elem.dL * T);
    const wBar = elem.wBar + elem.dwBar * T;
    const O = (elem.O + elem.dO * T) * DEG2RAD;
    const w = (wBar - (elem.O + elem.dO * T)) * DEG2RAD;

    let Mdeg = mod360(L - wBar);
    if (Mdeg > 180) Mdeg -= 360;
    const M = Mdeg * DEG2RAD;

    let E = M + e * Math.sin(M);
    for (let i = 0; i < 6; i++) {
      const dE = (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
      E -= dE;
      if (Math.abs(dE) < 1e-8) break;
    }

    const xp = a * (Math.cos(E) - e);
    const yp = a * Math.sqrt(Math.max(0, 1 - e * e)) * Math.sin(E);

    const cosO = Math.cos(O), sinO = Math.sin(O);
    const cosW = Math.cos(w), sinW = Math.sin(w);
    const cosI = Math.cos(I), sinI = Math.sin(I);

    const x = (cosW * cosO - sinW * sinO * cosI) * xp + (-sinW * cosO - cosW * sinO * cosI) * yp;
    const y = (cosW * sinO + sinW * cosO * cosI) * xp + (-sinW * sinO + cosW * cosO * cosI) * yp;
    const z = (sinW * sinI) * xp + (cosW * sinI) * yp;
    return { x, y, z };
  }

  // Standish J2000 heliocentric elements -> J2000 equatorial -> Precessed Epoch-of-Date equatorial
  function planetEqAtJd(planetElem, jd, _epsDeg, earthElemArg) {
    const earthElem = earthElemArg || (root.SphericalCatalogs && root.SphericalCatalogs.EARTH_ELEMENTS);
    const T = (jd - J2000_JD) / 36525.0;
    const earth = keplerHeliocentricEcliptic(earthElem, T);
    const pl = keplerHeliocentricEcliptic(planetElem, T);

    const gx = pl.x - earth.x;
    const gy = pl.y - earth.y;
    const gz = pl.z - earth.z;
    const distAu = Math.hypot(gx, gy, gz);

    const epsJ2000 = J2000_OBLIQUITY_DEG * DEG2RAD;
    const xEq = gx;
    const yEq = gy * Math.cos(epsJ2000) - gz * Math.sin(epsJ2000);
    const zEq = gy * Math.sin(epsJ2000) + gz * Math.cos(epsJ2000);

    const raJ2000 = mod360(Math.atan2(yEq, xEq) * RAD2DEG);
    const decJ2000 = Math.asin(clamp(zEq / Math.max(1e-9, distAu), -1, 1)) * RAD2DEG;
    const precessed = precessJ2000ToDate(raJ2000, decJ2000, jd);
    return {
      raDeg: precessed.raDeg,
      decDeg: precessed.decDeg,
      raJ2000Deg: raJ2000,
      decJ2000Deg: decJ2000,
      distAu
    };
  }

  // Antipodal-safe Spherical Linear Interpolation on unit sphere
  function slerpPoints(u, v, steps) {
    const dot = clamp(u.x * v.x + u.y * v.y + u.z * v.z, -1, 1);
    const omega = Math.acos(dot);
    const pts = [];
    if (omega < 1e-4) {
      pts.push(u, v);
      return pts;
    }
    const sinO = Math.sin(omega);
    if (Math.abs(sinO) < 1e-6) {
      const ref = Math.abs(u.z) < 0.9 ? { x: 0, y: 0, z: 1 } : { x: 1, y: 0, z: 0 };
      let ox = u.y * ref.z - u.z * ref.y;
      let oy = u.z * ref.x - u.x * ref.z;
      let oz = u.x * ref.y - u.y * ref.x;
      const oLen = Math.hypot(ox, oy, oz) || 1;
      ox /= oLen;
      oy /= oLen;
      oz /= oLen;
      for (let i = 0; i <= steps; i++) {
        const ang = (i / steps) * Math.PI;
        const c = Math.cos(ang);
        const s = Math.sin(ang);
        pts.push({
          x: c * u.x + s * ox,
          y: c * u.y + s * oy,
          z: c * u.z + s * oz
        });
      }
      return pts;
    }
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const a = Math.sin((1 - t) * omega) / sinO;
      const b = Math.sin(t * omega) / sinO;
      pts.push({
        x: a * u.x + b * v.x,
        y: a * u.y + b * v.y,
        z: a * u.z + b * v.z
      });
    }
    return pts;
  }

  function parseSkyParams(searchStr) {
    const raw = typeof searchStr === 'string' ? searchStr : '';
    const params = new URLSearchParams(raw.startsWith('?') ? raw.slice(1) : raw);
    const res = {};

    const numParam = (key, min, max) => {
      if (!params.has(key)) return null;
      const val = Number(params.get(key));
      if (!Number.isFinite(val)) return null;
      return clamp(val, min, max);
    };

    const lat = numParam('lat', -90, 90);
    if (lat !== null) res.latDeg = lat;

    const lon = numParam('lon', -180, 180);
    if (lon !== null) res.lonDeg = lon;

    const tz = numParam('tz', -12, 14);
    if (tz !== null) res.tzOffset = tz;

    const dateVal = params.get('date');
    if (dateVal && /^\d{4}-\d{2}-\d{2}$/.test(dateVal)) {
      const [y, m, d] = dateVal.split('-').map(Number);
      const dt = new Date(Date.UTC(y, m - 1, d));
      if (
        y >= 100 &&
        y <= 9999 &&
        dt.getUTCFullYear() === y &&
        dt.getUTCMonth() + 1 === m &&
        dt.getUTCDate() === d
      ) {
        res.dateStr = dateVal;
      }
    }

    const timeVal = params.get('time');
    if (timeVal && /^\d{2}:\d{2}(?::\d{2})?$/.test(timeVal)) {
      const tParts = timeVal.split(':').map(Number);
      const hh = tParts[0], mm = tParts[1], ss = tParts[2] || 0;
      if (hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59 && ss >= 0 && ss <= 59) {
        res.timeStr = `${pad2(hh)}:${pad2(mm)}:${pad2(ss)}`;
      }
    }

    const mode = params.get('mode');
    if (mode === 'eq2horiz' || mode === 'horiz2eq') {
      res.convDir = mode;
    } else if (mode === 'polarishunt') {
      res.activeTab = 'allsky';
      res.allSkySubMode = 'polarishunt';
    }

    const star = params.get('star');
    if (star && /^[a-z0-9_]+$/i.test(star)) {
      res.selectedStarId = star;
    }

    const ra = numParam('ra', 0, 360);
    if (ra !== null) res.raDeg = mod360(ra);

    const dec = numParam('dec', -90, 90);
    if (dec !== null) res.decDeg = dec;

    const az = numParam('az', 0, 360);
    if (az !== null) res.azInDeg = mod360(az);

    const alt = numParam('alt', -90, 90);
    if (alt !== null) res.altInDeg = alt;

    const tab = params.get('tab');
    if (tab === 'gui' || tab === 'allsky' || tab === 'analysis' || tab === 'lessons' || tab === 'practice' || tab === 'quiz') {
      res.activeTab = tab === 'quiz' ? 'practice' : tab;
    } else if (tab === 'polarishunt') {
      res.activeTab = 'allsky';
      res.allSkySubMode = 'polarishunt';
    }

    const rulerParam = params.get('ruler');
    if (rulerParam === '0' || rulerParam === '1') {
      res.polarisRuler = rulerParam === '1';
    }

    const guidesParam = params.get('guides');
    if (guidesParam === '0' || guidesParam === '1') {
      res.polarisGuides = guidesParam === '1';
    }

    if (params.get('embed') === '1') {
      res.isEmbed = true;
    }

    const preset = params.get('preset');
    if (preset && /^[a-z0-9_-]+$/i.test(preset)) {
      res.preset = preset;
    }

    const ref = params.get('ref');
    if (ref === '0' || ref === '1') {
      res.useRefraction = ref === '1';
    }

    const prec = params.get('prec');
    if (prec === '0' || prec === '1') {
      res.usePrecession = prec === '1';
    }

    const view = params.get('view');
    if (view === 'inside' || view === 'outside') {
      res.sphereViewMode = view;
    }

    const iaz = numParam('iaz', 0, 360);
    if (iaz !== null) res.insideAzDeg = mod360(iaz);

    const ialt = numParam('ialt', -82, 85);
    if (ialt !== null) res.insideAltDeg = ialt;

    const c3d = params.get('c3d');
    if (c3d === '0' || c3d === '1') {
      res.show3DConstellations = c3d === '1';
    }

    const tmode = params.get('tmode');
    if (tmode === 'clock' || tmode === 'lst') {
      res.timeMode = tmode;
    }

    if (res.allSkySubMode === 'polarishunt') {
      const lstHr = numParam('lst', 0, 24);
      if (lstHr !== null) {
        res.polarisLstHours = lstHr;
        res.directLstDeg = mod360(lstHr * 15);
      }
    } else {
      const lst = numParam('lst', 0, 360);
      if (lst !== null) res.directLstDeg = mod360(lst);
    }

    return res;
  }

  function serializeSkyParams(stateObj) {
    const params = new URLSearchParams();
    if (stateObj.convDir === 'horiz2eq') {
      params.set('mode', 'horiz2eq');
      const azVal = stateObj.revAzDeg ?? stateObj.azInDeg ?? 0;
      const altVal = stateObj.revAltDeg ?? stateObj.altInDeg ?? 0;
      params.set('az', Number(azVal).toFixed(2));
      params.set('alt', Number(altVal).toFixed(2));
    } else {
      params.set('mode', 'eq2horiz');
      if (stateObj.selectedStarId) params.set('star', stateObj.selectedStarId);
      params.set('ra', Number(stateObj.raDeg || 0).toFixed(4));
      params.set('dec', Number(stateObj.decDeg || 0).toFixed(4));
    }
    params.set('lat', Number(stateObj.latDeg || 0).toFixed(4));
    params.set('lon', Number(stateObj.lonDeg || 0).toFixed(4));
    params.set('tz', String(stateObj.tzOffset ?? 7));
    if (stateObj.dateStr) params.set('date', stateObj.dateStr);
    if (stateObj.timeStr) params.set('time', stateObj.timeStr);
    if (stateObj.timeMode === 'lst' || stateObj.timeMode === 'direct') {
      params.set('tmode', 'lst');
      const lstVal = Number.isFinite(Number(stateObj.directLstDeg)) ? Number(stateObj.directLstDeg) : Number(stateObj.lstDeg || 0);
      params.set('lst', mod360(lstVal).toFixed(2));
    }
    params.set('ref', stateObj.useRefraction ? '1' : '0');
    params.set('prec', stateObj.usePrecession ? '1' : '0');
    if (stateObj.sphereViewMode === 'inside') {
      params.set('view', 'inside');
      params.set('iaz', mod360((stateObj.insideAz || 0) * RAD2DEG).toFixed(1));
      params.set('ialt', clamp((stateObj.insideAlt || 0) * RAD2DEG, -82, 85).toFixed(1));
    }
    if (stateObj.show3DConstellations) params.set('c3d', '1');
    if (stateObj.activeTab && stateObj.activeTab !== 'gui') params.set('tab', stateObj.activeTab);
    return `?${params.toString()}`;
  }

  function computeMoonLitAngleDeg(moonVec, sunVec) {
    const m = moonVec || { x: 0, y: 0, z: 1 };
    const s = sunVec || { x: 0, y: 1, z: 0 };

    let ux = -m.z * m.x;
    let uy = -m.z * m.y;
    let uz = 1 - m.z * m.z;
    const uLen = Math.hypot(ux, uy, uz);
    if (uLen > 1e-6) {
      ux /= uLen; uy /= uLen; uz /= uLen;
    } else {
      ux = 1; uy = 0; uz = 0;
    }

    // Right-handed NWU (+x=N, +y=W, +z=Z): sky right vector = m x u
    const rxVec = m.y * uz - m.z * uy;
    const ryVec = m.z * ux - m.x * uz;
    const rzVec = m.x * uy - m.y * ux;

    const smDot = s.x * m.x + s.y * m.y + s.z * m.z;
    const dx = s.x - smDot * m.x;
    const dy = s.y - smDot * m.y;
    const dz = s.z - smDot * m.z;

    const dRight = dx * rxVec + dy * ryVec + dz * rzVec;
    const dUp = dx * ux + dy * uy + dz * uz;
    return Math.atan2(-dUp, dRight) * RAD2DEG;
  }

  function projectObserverInside(v, lookAzRad, lookAltRad, cx, cy, focal) {
    const cosAz = Math.cos(lookAzRad);
    const sinAz = Math.sin(lookAzRad);
    const cosAlt = Math.cos(lookAltRad);
    const sinAlt = Math.sin(lookAltRad);

    // Right-handed NWU observer basis (+x=N, +y=W, +z=Z): forward, right, up
    const fx = cosAlt * cosAz;
    const fy = -cosAlt * sinAz;
    const fz = sinAlt;

    const rx = -sinAz;
    const ry = -cosAz;
    const rz = 0;

    const ux = -sinAlt * cosAz;
    const uy = sinAlt * sinAz;
    const uz = cosAlt;

    const f = v.x * fx + v.y * fy + v.z * fz;
    const r = v.x * rx + v.y * ry + v.z * rz;
    const u = v.x * ux + v.y * uy + v.z * uz;

    if (f <= -0.60) {
      return { px: NaN, py: NaN, depth: f, visible: false };
    }
    const s = 2 / (1 + f);
    return {
      px: cx + r * s * focal,
      py: cy - u * s * focal,
      depth: f,
      visible: true
    };
  }

  function sampleVerticalCircleToZenith(azDeg, altDeg, steps) {
    const n = Math.max(2, steps || 28);
    const azRad = azDeg * DEG2RAD;
    const altRad = clamp(altDeg, -90, 90) * DEG2RAD;
    const cosAz = Math.cos(azRad);
    const sinAz = Math.sin(azRad);
    const pts = [];
    for (let i = 0; i <= n; i++) {
      const a = altRad + (i / n) * (Math.PI * 0.5 - altRad);
      const ca = Math.cos(a);
      pts.push({
        x: ca * cosAz,
        y: -ca * sinAz,
        z: Math.sin(a)
      });
    }
    return pts;
  }

  const api = {
    DEG2RAD,
    RAD2DEG,
    J2000_JD,
    J2000_OBLIQUITY_DEG,
    NGP_RA_DEG,
    NGP_DEC_DEG,
    L_NCP_DEG,
    clamp,
    utcMsFromParts,
    mod360,
    pad2,
    degToHmsParts,
    formatHms,
    formatHmsTex,
    degToDmsParts,
    formatSignedDms,
    formatAzDms,
    formatHoursToClock,
    compassLabel,
    compassShort,
    computeRefractionDeg,
    computeApparentRefractionDeg,
    gmstFromJd,
    eclipticToEq,
    eqToEcliptic,
    eqToGalacticJ2000,
    galacticToEqJ2000,
    computeAirmass,
    computeParallacticSigned,
    computeAngularSeparation,
    solarCoordsAtJd,
    lunarCoordsAtJd,
    eqToHorizVector,
    horizToVector,
    horizToEq,
    precessJ2000ToDate,
    precessDateToJ2000,
    keplerHeliocentricEcliptic,
    planetEqAtJd,
    slerpPoints,
    projectObserverInside,
    sampleVerticalCircleToZenith,
    computeMoonLitAngleDeg,
    parseSkyParams,
    serializeSkyParams
  };

  root.SphericalAstronomy = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
