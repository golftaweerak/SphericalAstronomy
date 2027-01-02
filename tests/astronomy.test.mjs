import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const astro = require('../js/astronomy.js');
const catalogs = require('../js/catalogs.js');
const mathRender = require('../js/math-render.js');

function assertNear(actual, expected, eps = 1e-6, msg = '') {
  assert.ok(
    Number.isFinite(actual) && Math.abs(actual - expected) <= eps,
    `${msg ? msg + ': ' : ''}Expected ${actual} to be within ${eps} of ${expected}`
  );
}

function angularDiffDeg(a, b) {
  const d = Math.abs(astro.mod360(a) - astro.mod360(b));
  return Math.min(d, 360 - d);
}

test('clamp handles finite numbers, +Infinity, -Infinity, and NaN safely', () => {
  assert.equal(astro.clamp(45, -90, 90), 45);
  assert.equal(astro.clamp(Infinity, -90, 90), 90);
  assert.equal(astro.clamp(-Infinity, -90, 90), -90);
  assert.equal(astro.clamp(Number.NaN, -90, 90), -90);
});

test('gmstFromJd matches Meeus Example 12.a (1987 Apr 10 0h UT)', () => {
  const jd = 2446895.5;
  const gmst = astro.gmstFromJd(jd);
  assertNear(gmst, 197.693195, 0.001, 'GMST Ex 12.a');
});

test('precessJ2000ToDate matches Meeus Example 21.b pure precession (Theta Persei, 2028 Nov 13.19)', () => {
  const raJ2000 = 41.04995;
  const decJ2000 = 49.2284667;
  const jd = 2462088.69;
  const p = astro.precessJ2000ToDate(raJ2000, decJ2000, jd);
  assertNear(p.raDeg, 41.543094, 0.0001, 'Precessed RA');
  assertNear(p.decDeg, 49.349207, 0.0001, 'Precessed Dec');
});

test('eqToGalacticJ2000 and galacticToEqJ2000 round-trip Galactic Center accurately', () => {
  const gcEq = astro.galacticToEqJ2000(0, 0);
  assertNear(gcEq.raDeg, 266.4050, 0.001, 'GC RA J2000');
  assertNear(gcEq.decDeg, -28.9362, 0.001, 'GC Dec J2000');
  const back = astro.eqToGalacticJ2000(gcEq.raDeg, gcEq.decDeg);
  assertNear(angularDiffDeg(back.lDeg, 0), 0, 1e-9, 'Galactic l round-trip');
  assertNear(back.bDeg, 0, 1e-9, 'Galactic b round-trip');
});

test('solarCoordsAtJd and lunarCoordsAtJd match EoT and Meeus Ex 47.a benchmarks', () => {
  const jdFeb12 = 2460718.5; // 2025-02-12 0h UT
  const sunFeb = astro.solarCoordsAtJd(jdFeb12);
  let diffFeb = sunFeb.meanLon - sunFeb.raDeg;
  if (diffFeb > 180) diffFeb -= 360;
  if (diffFeb < -180) diffFeb += 360;
  assertNear(diffFeb * 4, -14.19, 0.25, 'EoT Feb 12 (min)');

  const jdMoonEx = 2448724.5; // 1992 Apr 12 0h TD (Meeus Ex 47.a)
  const sunEx = astro.solarCoordsAtJd(jdMoonEx);
  const moonEx = astro.lunarCoordsAtJd(jdMoonEx, sunEx.lambdaDeg, sunEx.epsDeg);
  assertNear(moonEx.lambdaDeg, 133.167265, 0.15, 'Lunar lambda Ex 47.a');
  assertNear(moonEx.betaDeg, -3.229126, 0.15, 'Lunar beta Ex 47.a');
});

test('computeAirmass matches Kasten & Young (1989) values', () => {
  assertNear(astro.computeAirmass(90), 0.9997, 0.001);
  assertNear(astro.computeAirmass(30), 1.9943, 0.002);
  assertNear(astro.computeAirmass(0), 37.9196, 0.05);
  assert.equal(astro.computeAirmass(-1), null);
});

test('3D NWU coordinate basis is strictly right-handed (N × W = +Z) with clockwise top-down N-E-S-W', () => {
  const N = astro.horizToVector(0, 0);
  const E = astro.horizToVector(90, 0);
  const S = astro.horizToVector(180, 0);
  const W = astro.horizToVector(270, 0);
  const Z = astro.horizToVector(0, 90);

  // Cross product N × W must equal +Z
  const cx = N.y * W.z - N.z * W.y;
  const cy = N.z * W.x - N.x * W.z;
  const cz = N.x * W.y - N.y * W.x;
  assertNear(cx, Z.x, 1e-12);
  assertNear(cy, Z.y, 1e-12);
  assertNear(cz, Z.z, 1e-12);

  // Top-down camera (camAz=180°, camEl=90°) has sx = -y, sy = +x
  const projTop = (v) => ({ sx: -v.y, sy: v.x });
  const pN = projTop(N);
  const pE = projTop(E);
  const pS = projTop(S);
  const pW = projTop(W);
  assertNear(pN.sx, 0, 1e-12); assertNear(pN.sy, 1, 1e-12);
  assertNear(pE.sx, 1, 1e-12); assertNear(pE.sy, 0, 1e-12); // E on RIGHT
  assertNear(pS.sx, 0, 1e-12); assertNear(pS.sy, -1, 1e-12);
  assertNear(pW.sx, -1, 1e-12); assertNear(pW.sy, 0, 1e-12); // W on LEFT
  // 2D cross N × E < 0 means clockwise
  assert.ok(pN.sx * pE.sy - pN.sy * pE.sx < 0, 'N -> E -> S -> W must be clockwise from Zenith');

  // Diurnal motion from outside above NCP: East (H=-90°) -> Meridian (H=0°) -> West (H=+90°)
  const rising = astro.eqToHorizVector(0, 0, 270, 90); // H = 270 = -90 (East)
  const setting = astro.eqToHorizVector(0, 0, 90, 90); // H = 90 (West)
  assertNear(rising.azDeg, 90, 1e-9, 'Rising East azimuth');
  assertNear(setting.azDeg, 270, 1e-9, 'Setting West azimuth');
  assert.ok(projTop(rising).sx > 0 && projTop(setting).sx < 0, 'Diurnal motion goes East(right) -> Meridian -> West(left)');
});

test('eqToHorizVector and horizToEq round-trip across diverse latitudes and singularities', () => {
  const cases = [
    { lat: 13.7563, lst: 120, ra: 88.79, dec: 7.40 },     // Bangkok
    { lat: 0, lst: 45, ra: 210, dec: -35 },               // Equator
    { lat: -33.8688, lst: 300, ra: 15, dec: -60 },        // Sydney
    { lat: 90, lst: 75, ra: 120, dec: 25 },               // North Pole
    { lat: -90, lst: 200, ra: 50, dec: -40 },             // South Pole
    { lat: 13.7563, lst: 100, ra: 100, dec: 13.7563 },    // Zenith
    { lat: 13.7563, lst: 100, ra: 280, dec: -13.7563 }    // Nadir
  ];
  for (const c of cases) {
    const hv = astro.eqToHorizVector(c.ra, c.dec, c.lst, c.lat);
    const inv = astro.horizToEq(hv.azDeg, hv.altDeg, c.lst, c.lat);
    assertNear(inv.decDeg, c.dec, 1e-9, `Dec round-trip lat=${c.lat}`);
    if (Math.abs(Math.abs(c.dec) - 90) > 1e-6 && Math.abs(Math.abs(c.lat) - 90) > 1e-6) {
      assertNear(angularDiffDeg(inv.raDeg, c.ra), 0, 1e-9, `RA round-trip lat=${c.lat}`);
    }
  }
});

test('slerpPoints handles coincident (0°), orthogonal (90°), and antipodal (180°) vectors without NaN', () => {
  const u = { x: 0, y: 0, z: 1 };
  const same = astro.slerpPoints(u, u, 32);
  assert.equal(same.length, 2);
  assert.ok(Number.isFinite(same[Math.floor(same.length / 2)].x));

  const ortho = astro.slerpPoints({ x: 1, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }, 20);
  assert.equal(ortho.length, 21);
  assertNear(Math.hypot(ortho[10].x, ortho[10].y, ortho[10].z), 1, 1e-12);

  const anti = astro.slerpPoints({ x: 0, y: 0, z: 1 }, { x: 0, y: 0, z: -1 }, 28);
  assert.equal(anti.length, 29);
  for (const pt of anti) {
    assert.ok(Number.isFinite(pt.x) && Number.isFinite(pt.y) && Number.isFinite(pt.z));
    assertNear(Math.hypot(pt.x, pt.y, pt.z), 1, 1e-12);
  }
});

test('Sæmundsson forward and Bennett inverse refraction round-trip cleanly at horizon', () => {
  const altApp = 0;
  const rInv = astro.computeApparentRefractionDeg(altApp);
  const altGeom = altApp - rInv;
  const rFwd = astro.computeRefractionDeg(altGeom);
  const altAppRec = altGeom + rFwd;
  assertNear(altAppRec * 60, altApp * 60, 0.25, 'Horizon refraction round-trip (arcmin)');
});

test('Pole singularities (phi=±90, dec=±90) produce finite exact values without tan blow-up', () => {
  assertNear(astro.computeParallacticSigned(45, 90, 90), 0, 1e-12, 'Parallactic at pole');
  const eclP = astro.eqToEcliptic(90, 90, 23.44);
  assert.ok(Number.isFinite(eclP.lambdaDeg) && Number.isFinite(eclP.betaDeg));
  const sepP = astro.computeAngularSeparation(0, 90, 120, 90);
  assertNear(sepP.sepDeg, 0, 1e-12);
  assert.ok(Number.isFinite(sepP.paDeg));
});

test('planetEqAtJd precesses J2000 planetary elements to Epoch of Date', () => {
  const jd2025 = 2460690.5; // 2025-01-15 0h UT
  const sun = astro.solarCoordsAtJd(jd2025);
  const venusElem = catalogs.PLANET_CATALOG.find((p) => p.id === 'venus');
  const v = astro.planetEqAtJd(venusElem, jd2025, sun.epsDeg, catalogs.EARTH_ELEMENTS);
  const rePrecessed = astro.precessJ2000ToDate(v.raJ2000Deg, v.decJ2000Deg, jd2025);
  assertNear(v.raDeg, rePrecessed.raDeg, 1e-12);
  assertNear(v.decDeg, rePrecessed.decDeg, 1e-12);
  assert.ok(angularDiffDeg(v.raDeg, v.raJ2000Deg) > 0.2, 'Epoch-of-date RA should differ from J2000 in 2025');
});

test('parseSkyParams and serializeSkyParams round-trip and clamp unsafe inputs', () => {
  const query = astro.serializeSkyParams({
    convDir: 'eq2horiz',
    selectedStarId: 'vega',
    raDeg: 279.2341,
    decDeg: 38.7837,
    latDeg: 13.7563,
    lonDeg: 100.5018,
    tzOffset: 7,
    dateStr: '2025-11-20',
    timeStr: '20:30:00',
    useRefraction: true,
    usePrecession: true,
    activeTab: 'gui'
  });
  const parsed = astro.parseSkyParams(query);
  assertNear(parsed.latDeg, 13.7563, 1e-4);
  assertNear(parsed.lonDeg, 100.5018, 1e-4);
  assert.equal(parsed.selectedStarId, 'vega');
  assert.equal(parsed.dateStr, '2025-11-20');
  assert.equal(parsed.timeStr, '20:30:00');
  assert.equal(parsed.useRefraction, true);

  const clamped = astro.parseSkyParams('?lat=999&lon=-500&dec=-120&mode=<script>&tab=bad');
  assert.equal(clamped.latDeg, 90);
  assert.equal(clamped.lonDeg, -180);
  assert.equal(clamped.decDeg, -90);
  assert.equal(clamped.convDir, undefined);
  assert.equal(clamped.activeTab, undefined);
});

test('Catalog integrity: 88 constellations, valid star keys, reconciled J2000 & planet lightColor', () => {
  assert.equal(catalogs.CONSTELLATIONS.length, 88);
  for (const con of catalogs.CONSTELLATIONS) {
    for (const sk of con.stars) {
      assert.ok(catalogs.SKY_STARS[sk], `Missing SKY_STARS key ${sk} in ${con.name}`);
    }
    for (const [a, b] of con.lines) {
      assert.ok(catalogs.SKY_STARS[a] && catalogs.SKY_STARS[b], `Missing line star ${a}-${b} in ${con.name}`);
    }
  }
  for (const pl of catalogs.PLANET_CATALOG) {
    assert.ok(/^#[0-9a-f]{6}$/i.test(pl.color), `Missing color on ${pl.id}`);
    assert.ok(/^#[0-9a-f]{6}$/i.test(pl.lightColor), `Missing lightColor on ${pl.id}`);
  }
  const rigelB = catalogs.BUILTIN_STARS.find((s) => s.id === 'rigel');
  const rigelS = catalogs.SKY_STARS.rigel;
  assertNear(rigelB.decDeg, rigelS.dec, 1e-5, 'Rigel Dec reconciled');
});

test('precessJ2000ToDate and precessDateToJ2000 round-trip across epochs and high declination', () => {
  const epochs = [2451545.0, 2460690.5, 2469807.5]; // J2000, 2025, 2050
  const stars = [
    { ra: 88.7929, dec: 7.4071 },    // Betelgeuse
    { ra: 37.9545, dec: 89.2641 },   // Polaris
    { ra: 266.4050, dec: -28.9362 }  // Galactic Center
  ];
  for (const jd of epochs) {
    for (const st of stars) {
      const fwd = astro.precessJ2000ToDate(st.ra, st.dec, jd);
      const back = astro.precessDateToJ2000(fwd.raDeg, fwd.decDeg, jd);
      assertNear(angularDiffDeg(back.raDeg, st.ra), 0, 1e-9, `RA round-trip jd=${jd}`);
      assertNear(back.decDeg, st.dec, 1e-9, `Dec round-trip jd=${jd}`);
    }
  }
});

test('Galactic J2000 coordinates remain exact after precessing Epoch-of-Date target back to J2000', () => {
  const jd2050 = 2469807.5;
  const gcJ2000 = astro.galacticToEqJ2000(0, 0);
  const gc2050 = astro.precessJ2000ToDate(gcJ2000.raDeg, gcJ2000.decDeg, jd2050);
  const recoveredJ2000 = astro.precessDateToJ2000(gc2050.raDeg, gc2050.decDeg, jd2050);
  const gal = astro.eqToGalacticJ2000(recoveredJ2000.raDeg, recoveredJ2000.decDeg);
  assertNear(angularDiffDeg(gal.lDeg, 0), 0, 1e-9, 'Recovered Galactic l');
  assertNear(gal.bDeg, 0, 1e-9, 'Recovered Galactic b');
});

test('Forward Sæmundsson and inverse Bennett refraction round-trip across altitudes', () => {
  for (const altApp of [0, 5, 30, 85]) {
    const rInv = astro.computeApparentRefractionDeg(altApp);
    const altGeom = altApp - rInv;
    const rFwd = astro.computeRefractionDeg(altGeom);
    const altAppRec = altGeom + rFwd;
    assertNear(altAppRec * 60, altApp * 60, 0.25, `Refraction round-trip at ${altApp}°`);
  }
});

test('utcMsFromParts preserves pre-100 AD years without shifting to 1900s', () => {
  const ms = astro.utcMsFromParts(50, 0, 1, 0, 0, 0);
  const d = new Date(ms);
  assert.equal(d.getUTCFullYear(), 50);
  assert.equal(d.getUTCMonth(), 0);
  assert.equal(d.getUTCDate(), 1);
});

test('serializeSkyParams and parseSkyParams round-trip horiz2eq mode and tab', () => {
  const qs = astro.serializeSkyParams({
    convDir: 'horiz2eq',
    azInDeg: 225.5,
    altInDeg: 32.25,
    latDeg: 18.7883,
    lonDeg: 98.9853,
    tzOffset: 7,
    dateStr: '2025-12-15',
    timeStr: '21:15:00',
    useRefraction: false,
    usePrecession: true,
    activeTab: 'allsky'
  });
  const parsed = astro.parseSkyParams(qs);
  assert.equal(parsed.convDir, 'horiz2eq');
  assertNear(parsed.azInDeg, 225.5, 1e-2);
  assertNear(parsed.altInDeg, 32.25, 1e-2);
  assertNear(parsed.latDeg, 18.7883, 1e-4);
  assertNear(parsed.lonDeg, 98.9853, 1e-4);
  assert.equal(parsed.activeTab, 'allsky');
});

test('planetEqAtJd returns finite Epoch-of-Date coordinates and positive distAu for all 5 planets', () => {
  const jd = 2460690.5;
  const sun = astro.solarCoordsAtJd(jd);
  for (const pl of catalogs.PLANET_CATALOG) {
    const res = astro.planetEqAtJd(pl, jd, sun.epsDeg, catalogs.EARTH_ELEMENTS);
    assert.ok(Number.isFinite(res.raDeg) && res.raDeg >= 0 && res.raDeg < 360, `RA finite for ${pl.id}`);
    assert.ok(Number.isFinite(res.decDeg) && res.decDeg >= -90 && res.decDeg <= 90, `Dec finite for ${pl.id}`);
    assert.ok(Number.isFinite(res.distAu) && res.distAu > 0, `distAu > 0 for ${pl.id}`);
  }
});

test('Featured 12 & Default 5 3D constellations exist with valid SKY_STARS keys and Thai Cassiopeia', () => {
  assert.equal(catalogs.FEATURED_3D_CONSTELLATIONS.length, 12);
  assert.equal(catalogs.DEFAULT_3D_CONSTELLATIONS.length, 5);
  assert.ok(catalogs.FEATURED_3D_CONSTELLATIONS.includes('Cassiopeia (ค้างคาว)'));

  const byName = new Map(catalogs.CONSTELLATIONS.map((c) => [c.name, c]));
  for (const name of [...catalogs.FEATURED_3D_CONSTELLATIONS, ...catalogs.DEFAULT_3D_CONSTELLATIONS]) {
    const con = byName.get(name);
    assert.ok(con, `Constellation present: ${name}`);
    assert.ok(con.stars.length >= 4 && con.lines.length >= 2);
    for (const k of con.stars) {
      assert.ok(catalogs.SKY_STARS[k], `Missing SKY_STARS key ${k} in ${name}`);
    }
    for (const [a, b] of con.lines) {
      assert.ok(catalogs.SKY_STARS[a] && catalogs.SKY_STARS[b], `Missing line endpoint in ${name}`);
    }
  }
});

test('sampleVerticalCircleToZenith traces exact vertical circle up to Z without NaN', () => {
  for (const [az, alt] of [[120, 35], [245, -20], [45, -90]]) {
    const pts = astro.sampleVerticalCircleToZenith(az, alt, 28);
    assert.equal(pts.length, 29);
    const start = pts[0];
    const end = pts[pts.length - 1];
    assertNear(end.x, 0, 1e-12, `Z.x for (${az},${alt})`);
    assertNear(end.y, 0, 1e-12, `Z.y for (${az},${alt})`);
    assertNear(end.z, 1, 1e-12, `Z.z for (${az},${alt})`);
    assertNear(Math.asin(astro.clamp(start.z, -1, 1)) * astro.RAD2DEG, alt, 1e-9);
    for (const p of pts) {
      assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z));
      assertNear(Math.hypot(p.x, p.y, p.z), 1, 1e-12);
    }
  }
  // Sub-horizon vertical circle crosses horizon cleanly near expected fraction
  const sub = astro.sampleVerticalCircleToZenith(180, -30, 24);
  const crossIdx = 6; // -30 + 6/24 * 120 = 0 deg
  assertNear(sub[crossIdx].z, 0, 1e-12, 'Horizon crossing z=0');
  assertNear(sub[crossIdx].x, -1, 1e-12, 'South horizon x=-1');
});

test('projectObserverInside produces conformal non-mirrored sky and correct Orion layout', () => {
  const cx = 500, cy = 300, focal = 250;
  // Facing North (az=0, alt=0)
  const pN = astro.projectObserverInside({ x: 1, y: 0, z: 0 }, 0, 0, cx, cy, focal);
  const pE = astro.projectObserverInside({ x: 0, y: -1, z: 0 }, 0, 0, cx, cy, focal);
  const pW = astro.projectObserverInside({ x: 0, y: 1, z: 0 }, 0, 0, cx, cy, focal);
  const pZ = astro.projectObserverInside({ x: 0, y: 0, z: 1 }, 0, 0, cx, cy, focal);
  const pS = astro.projectObserverInside({ x: -1, y: 0, z: 0 }, 0, 0, cx, cy, focal);

  assert.ok(pN.visible && pE.visible && pW.visible && pZ.visible);
  assert.equal(pS.visible, false);
  assertNear(pN.px, cx, 1e-9);
  assertNear(pN.py, cy, 1e-9);
  assert.ok(pE.px > cx, 'East is to the right when facing North');
  assert.ok(pW.px < cx, 'West is to the left when facing North');
  assert.ok(pZ.py < cy, 'Zenith is upward');

  // Facing South (az=180, alt=70) at Orion transit (LST=84, Lat=13.75):
  // Betelgeuse = top-left shoulder, Bellatrix = top-right shoulder, Saiph = bottom-left foot, Rigel = bottom-right foot
  const azRad = 180 * astro.DEG2RAD, altRad = 70 * astro.DEG2RAD;
  const projStar = (key) => {
    const st = catalogs.SKY_STARS[key];
    const hv = astro.eqToHorizVector(st.ra, st.dec, 84, 13.75);
    return astro.projectObserverInside(hv, azRad, altRad, cx, cy, focal);
  };
  const bet = projStar('betelgeuse');
  const bel = projStar('bellatrix');
  const sai = projStar('saiph');
  const rig = projStar('rigel');
  assert.ok(bet.px < bel.px, 'Orion not mirrored horizontally (Betelgeuse left of Bellatrix)');
  assert.ok(sai.px < rig.px, 'Orion not mirrored horizontally (Saiph left of Rigel)');
  assert.ok(bet.py < sai.py && bel.py < rig.py, 'Orion upright (shoulders above feet)');
});

test('Reverse time stepping rolls back cleanly across midnight and month boundary', () => {
  const startMs = astro.utcMsFromParts(2025, 2, 1, 0, 15, 0); // 2025-03-01 00:15:00
  const backMs = startMs - 30 * 60 * 1000; // -30 min
  const d = new Date(backMs);
  assert.equal(d.getUTCFullYear(), 2025);
  assert.equal(d.getUTCMonth(), 1); // Feb
  assert.equal(d.getUTCDate(), 28);
  assert.equal(d.getUTCHours(), 23);
  assert.equal(d.getUTCMinutes(), 45);
});

test('computeMoonLitAngleDeg matches NWU right-handed limb orientation for waxing and waning phases', () => {
  const moonSouth = { x: -0.5, y: 0, z: Math.sqrt(3) / 2 };
  const sunWest = { x: 0, y: 1, z: 0 };   // Waxing Moon in South -> right limb lit (0°)
  const sunEast = { x: 0, y: -1, z: 0 };  // Waning Moon in South -> left limb lit (±180°)
  assertNear(astro.computeMoonLitAngleDeg(moonSouth, sunWest), 0, 1e-6, 'Waxing Moon right limb lit');
  assertNear(Math.abs(astro.computeMoonLitAngleDeg(moonSouth, sunEast)), 180, 1e-6, 'Waning Moon left limb lit');
});

test('serializeSkyParams and parseSkyParams round-trip revAzDeg/revAltDeg, inside view, c3d, lst, and tab=practice', () => {
  const qs = astro.serializeSkyParams({
    convDir: 'horiz2eq',
    revAzDeg: 135.25,
    revAltDeg: 42.5,
    latDeg: -33.8688,
    lonDeg: 151.2093,
    tzOffset: 10,
    dateStr: '2026-06-21',
    timeStr: '20:30:00',
    timeMode: 'direct',
    directLstDeg: 210.75,
    useRefraction: true,
    usePrecession: false,
    sphereViewMode: 'inside',
    insideAz: 200 * astro.DEG2RAD,
    insideAlt: 35 * astro.DEG2RAD,
    show3DConstellations: true,
    activeTab: 'practice'
  });
  const parsed = astro.parseSkyParams(qs);
  assert.equal(parsed.convDir, 'horiz2eq');
  assertNear(parsed.azInDeg, 135.25, 1e-2);
  assertNear(parsed.altInDeg, 42.5, 1e-2);
  assert.equal(parsed.tzOffset, 10);
  assert.equal(parsed.timeMode, 'lst');
  assertNear(parsed.directLstDeg, 210.75, 1e-2);
  assert.equal(parsed.sphereViewMode, 'inside');
  assertNear(parsed.insideAzDeg, 200, 1e-1);
  assertNear(parsed.insideAltDeg, 35, 1e-1);
  assert.equal(parsed.show3DConstellations, true);
  assert.equal(parsed.activeTab, 'practice');

  // Legacy ?tab=quiz alias maps cleanly to 'practice'
  const legacyParsed = astro.parseSkyParams('?tab=quiz');
  assert.equal(legacyParsed.activeTab, 'practice');
});

test('SphericalMath.parseMathSegments splits Thai prose and inline $...$ safely, with offline fallback in renderTex', () => {
  const segs = mathRender.parseMathSegments('ละติจูด $\\varphi = +15^\\circ$ มีราคา \\$100 และ $z = 90^\\circ - \\mathrm{Alt}$ (เหลือ $ ท้ายประโยค');
  assert.deepEqual(segs, [
    { type: 'text', value: 'ละติจูด ' },
    { type: 'math', value: '\\varphi = +15^\\circ' },
    { type: 'text', value: ' มีราคา $100 และ ' },
    { type: 'math', value: 'z = 90^\\circ - \\mathrm{Alt}' },
    { type: 'text', value: ' (เหลือ $ ท้ายประโยค' }
  ]);

  assert.equal(mathRender.isKaTeXReady(), false);
  const fakeEl = {
    textContent: '',
    dataset: {},
    classList: {
      classes: new Set(['has-latex']),
      add(c) { this.classes.add(c); },
      remove(...cs) { cs.forEach((c) => this.classes.delete(c)); },
      toggle(c, force) { if (force) this.classes.add(c); else this.classes.delete(c); }
    }
  };
  const rendered = mathRender.renderTex(fakeEl, '\\sin(\\mathrm{Alt}_0)', {
    displayMode: true,
    fallbackText: 'sin(Alt₀)'
  });
  assert.equal(rendered, false);
  assert.equal(fakeEl.textContent, 'sin(Alt₀)');
  assert.equal(fakeEl.dataset.katexDone, '0');
  assert.equal(fakeEl.classList.classes.has('has-latex'), false);
});

test('astro.formatHmsTex and mathRender.parseHmsSegments format HMS as LaTeX and superscript segments', () => {
  assert.equal(astro.formatHmsTex(88.7929), '05^{\\mathrm{h}}\\,55^{\\mathrm{m}}\\,10.3^{\\mathrm{s}}');

  assert.deepEqual(mathRender.parseHmsSegments('→ α: 05h 55m 10.3s • δ: +07°'), [
    { type: 'text', value: '→ α: ' },
    { type: 'hms', h: '05', m: '55', s: '10.3' },
    { type: 'text', value: ' • δ: +07°' }
  ]);

  assert.deepEqual(mathRender.parseHmsSegments('HA 10h 29m (157.4°)'), [
    { type: 'text', value: 'HA ' },
    { type: 'hms', h: '10', m: '29', s: null },
    { type: 'text', value: ' (157.4°)' }
  ]);
});

test('v29: drawLabelPill uses Clean Halo Text (zero roundRect pills), WebGL2 Earth, cache v34, and zero emoji', () => {
  const sw = fs.readFileSync(path.join(ROOT_DIR, 'sw.js'), 'utf8');
  const htmlEarly = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8');
  assert.ok(sw.includes("CACHE_NAME = 'spherical-astronomy-v91'"));
  assert.ok(sw.includes('./js/polaris-hunt.js'), 'polaris-hunt.js must be precached in sw.js');
  assert.ok(sw.includes('share/sim-bridge.js'), 'sim-bridge.js must be precached in sw.js');
  assert.ok(sw.includes('share/math-core.js'), 'math-core.js must be precached in sw.js');
  assert.ok(sw.includes('share/realworld/solar-system-atlas.js'), 'solar-system-atlas.js must be precached in sw.js');
  assert.ok(sw.includes('share/realworld/luminous-corona-kit.js'), 'luminous-corona-kit.js must be precached in sw.js');
  assert.ok(sw.includes('share/realworld/astro-canvas-2d.js'), 'astro-canvas-2d.js must be precached in sw.js');
  assert.ok(sw.includes('share/realworld/physics-solvers.js'), 'physics-solvers.js must be precached in sw.js');
  assert.ok(sw.includes('Response.error()'), 'sw.js must include Response.error() fallback');
  assert.ok(sw.includes('glossary.js'));
  assert.ok(htmlEarly.includes('id="latWarpPoleBtn"') && htmlEarly.includes('id="latWarpBkkBtn"') && htmlEarly.includes('id="latWarpEqBtn"'));
  assert.ok(htmlEarly.includes('id="sphMobileClearTargetBtn"') && htmlEarly.includes('id="sphDetailsClearTargetBtn"'));
  const cssEarly = fs.readFileSync(path.join(ROOT_DIR, 'styles', 'main.css'), 'utf8');
  assert.ok(cssEarly.includes('-webkit-tap-highlight-color: transparent'));
  assert.ok(htmlEarly.includes('sph-advanced-coords'));
  assert.ok(sw.includes('DEFERRED_IMAGE_URLS') && sw.includes("'./assets/milkyway-gaia.jpg'"), 'milkyway-gaia.jpg must be deferred warm-cached in sw.js');
  const precacheBlock = sw.match(/const\s+PRECACHE_URLS\s*=\s*\[[\s\S]*?\];/);
  assert.ok(precacheBlock && !precacheBlock[0].includes('milkyway-gaia.jpg'), 'milkyway-gaia.jpg must not block install PRECACHE_URLS');
  const mwStat = fs.statSync(path.join(ROOT_DIR, 'assets', 'milkyway-gaia.jpg'));
  assert.ok(mwStat.size > 30000, `milkyway-gaia.jpg too small (${mwStat.size} bytes)`);
  const andCon = catalogs.CONSTELLATIONS.find((c) => c.name === 'Andromeda');
  assert.ok(andCon && andCon.lines.length >= 10, `Andromeda should have full stick figure (>=10 lines), got ${andCon?.lines.length}`);
  const totalSegs = catalogs.CONSTELLATIONS.reduce((sum, c) => sum + c.lines.length, 0);
  assert.ok(totalSegs >= 650, `Expected >=650 total constellation segments across 88 constellations, got ${totalSegs}`);
  assert.ok(sw.includes('share/realworld/astro-bodies-3d.js'));
  assert.ok(sw.includes('share/geo/world-110m.topo.json'));

  const s3dSnow = fs.readFileSync(path.join(ROOT_DIR, 'js', 'sphere3d.js'), 'utf8');
  assert.equal(s3dSnow.includes("rgba(255, 255, 255, 0.92)"), false, 'sphere3d.js must not use pale white snowball sphere gradient in Light Mode');

  const html = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8');
  assert.equal(html.includes('?v=27'), false, 'Found stale ?v=27 query string');
  assert.ok(html.includes('./js/sphere3d.js?v=91'));
  assert.ok(html.includes('./js/polaris-hunt.js?v=91'));
  assert.ok(html.includes('id="allSkyExportPngBtn"'));
  assert.ok(html.includes('id="allSkyToggleHudBtn"'));
  assert.ok(html.includes('id="sphToggleHudBtn"'));
  assert.ok(html.includes('renderCelestialCenterEarth3D'));
  assert.ok(/\/share\/aurora-shell\.css\?v=13/.test(html));

  const s3d = fs.readFileSync(path.join(ROOT_DIR, 'js/sphere3d.js'), 'utf8');
  assert.equal(s3d.includes('roundRect'), false, 'sphere3d.js must not draw roundRect pill boxes');
  assert.ok(s3d.includes("ctx.lineJoin = 'round'"));
  assert.ok(s3d.includes('ctx.miterLimit = 2'));
  assert.ok(s3d.includes("'#060b19d9'"));
  assert.ok(s3d.includes("'#060b19d9'"));
  assert.ok(s3d.includes('ctx.strokeText('));
  assert.ok(s3d.includes('ctx.fillText('));
  assert.equal(s3d.includes('targetSym'), false, 'Target labels must drop leading Unicode prefix');

  const charts = fs.readFileSync(path.join(ROOT_DIR, 'js/charts.js'), 'utf8');
  assert.ok(charts.includes('const analemmaLabels = []'));
  assert.ok(charts.includes('cx + yh * inv'), '2D Hipparcos stars must use cx + yh * inv (no E-W mirror)');
  assert.equal(charts.includes('cx - yh * inv'), false, 'Found mirrored cx - yh * inv in charts.js');
  assert.ok(charts.includes('function exportAllSkyPng('), 'charts.js must provide exportAllSkyPng');
  assert.ok(s3d.includes('drawNcpConstellations'), 'sphere3d.js must render 3D constellations in ncp-earth mode');
  assert.ok(charts.includes('analemmaLabels'));

  const emojiRe = /\p{Extended_Pictographic}/gu;
  const exts = new Set(['.html', '.css', '.js', '.mjs', '.svg', '.webmanifest']);
  const hits = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (entry.name === 'share' || entry.name === '.git' || entry.name === '.github') continue;
        walk(path.join(dir, entry.name));
      } else if (exts.has(path.extname(entry.name).toLowerCase())) {
        const fp = path.join(dir, entry.name);
        const m = fs.readFileSync(fp, 'utf8').match(emojiRe);
        if (m) hits.push({ file: path.relative(ROOT_DIR, fp), matches: m });
      }
    }
  };
  walk(ROOT_DIR);
  assert.deepEqual(hits, [], `Found pictographic emojis: ${JSON.stringify(hits)}`);
});

test('v35: Hipparcos mag6 catalog has >= 4800 stars and accurate J2000 benchmarks', async () => {
  const mag6 = require('../js/stars-mag6.js');
  assert.ok(mag6.count >= 4800, 'Expected >= 4800 stars, got ' + mag6.count);
  assert.equal(mag6.data.length, mag6.count * 4);
  const benchmarks = [
    { name: 'Sirius', ra: 101.287, dec: -16.716, mag: -1.44 },
    { name: 'Canopus', ra: 95.988, dec: -52.696, mag: -0.62 },
    { name: 'Betelgeuse', ra: 88.793, dec: 7.407, mag: 0.45 },
    { name: 'Vega', ra: 279.235, dec: 38.784, mag: 0.03 },
    { name: 'Polaris', ra: 37.954, dec: 89.264, mag: 1.97 }
  ];
  for (const b of benchmarks) {
    let found = false;
    for (let i = 0; i < mag6.count; i++) {
      const ra = mag6.data[i * 4] * 0.01;
      const dec = mag6.data[i * 4 + 1] * 0.01;
      const mag = mag6.data[i * 4 + 2] * 0.01;
      const dRa = Math.min(Math.abs(ra - b.ra), 360 - Math.abs(ra - b.ra)) * Math.cos(b.dec * Math.PI / 180);
      const dDec = Math.abs(dec - b.dec);
      if (Math.hypot(dRa, dDec) < 0.05 && Math.abs(mag - b.mag) < 0.15) { found = true; break; }
    }
    assert.ok(found, 'Benchmark star missing or inaccurate: ' + b.name);
  }
});

test('plainFallbackFromTex strips raw LaTeX tokens across all lessons-quiz.js points', () => {
  const src = fs.readFileSync(path.join(ROOT_DIR, 'js/lessons-quiz.js'), 'utf8');
  const pointsBlockMatches = [...src.matchAll(/points:\s*\[([\s\S]*?)\]/g)];
  assert.ok(pointsBlockMatches.length >= 1, 'Expected lessons-quiz.js to contain lesson points arrays');
  let checkedCount = 0;
  for (const m of pointsBlockMatches) {
    const strMatches = [...m[1].matchAll(/'((?:\\.|[^'\\])*)'/g)];
    for (const sm of strMatches) {
      const rawPoint = sm[1].replace(/\\\\/g, '\\').replace(/\\'/g, "'");
      const segs = mathRender.parseMathSegments(rawPoint);
      for (const seg of segs) {
        if (seg.type !== 'math') continue;
        const out = mathRender.plainFallbackFromTex(seg.value);
        assert.equal(/\\[a-zA-Z]+/.test(out), false, `Raw LaTeX leaked in "${seg.value}" -> "${out}"`);
        checkedCount += 1;
      }
    }
  }
  assert.ok(checkedCount > 10, `Expected to check > 10 math segments in lesson points, got ${checkedCount}`);
});

test('Golden UX (v56): Progressive Disclosure, Practice Solve Lock & Glossary Terms', () => {
  const glossary = require('../js/glossary.js');
  const html = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8');
  assert.match(html, /id="chkShowAllParams"/);
  assert.match(html, /class="[^"]*\bsph-advanced-details\b/);
  assert.match(html, /id="ggFullscreenBtn"/);
  assert.match(html, /id="sphTermPopover"/);
  assert.match(html, /id="calcQuizSolveBtn"/);
  assert.equal(/ว30162|สสวท|สอวน|IPST|POSN/.test(html), false, 'index.html must not contain banned curriculum acronyms');

  assert.equal(glossary.canUnlockMissionSolve({ attempts: 0, hintViewed: false }), false);
  assert.equal(glossary.canUnlockMissionSolve({ attempts: 1, hintViewed: false }), true);
  assert.equal(glossary.canUnlockMissionSolve({ attempts: 0, hintViewed: true }), true);
  for (const key of ['RA', 'Dec', 'HourAngle', 'LST', 'CelestialEquator', 'Circumpolar']) {
    assert.ok(glossary.GLOSSARY_TERMS[key] && glossary.GLOSSARY_TERMS[key].bodyTh, `Missing glossary term ${key}`);
  }
});

test('v63: PolarisHunt Cassiopeia intersection, unproject round-trip, 10-deg scale calibration, URL params & zero roundRect/emoji', () => {
  const polarisHunt = require('../js/polaris-hunt.js');

  for (const lstDeg of [105, 90]) {
    const geom = polarisHunt.computeStarHoppingGeometry({
      latDeg: 15,
      lstDeg,
      astro,
      starsDb: catalogs.SKY_STARS
    });
    assert.ok(
      geom.merakDubheSepDeg >= 5.0 && geom.merakDubheSepDeg <= 5.8,
      `merakDubheSepDeg out of range: ${geom.merakDubheSepDeg}`
    );
    assert.ok(geom.fiveStepMissDeg < 3.0, `fiveStepMissDeg too large: ${geom.fiveStepMissDeg}`);
    assert.ok(geom.closestApproachDeg < 2.0, `closestApproachDeg too large: ${geom.closestApproachDeg}`);
    assert.ok(
      geom.cassMissDeg < 1.5,
      `cassMissDeg (outer-wing intersection -> Navi) too large: ${geom.cassMissDeg}`
    );
    assert.ok(Array.isArray(geom.cassWingExtCaph) && geom.cassWingExtCaph.length >= 2);
    assert.ok(Array.isArray(geom.cassWingExtSegin) && geom.cassWingExtSegin.length >= 2);
    assert.ok(geom.cassVertexHoriz && Number.isFinite(geom.cassVertexHoriz.altDeg));
    assert.ok(Array.isArray(geom.cassGuidePts) && geom.cassGuidePts.length >= 10);
    assert.equal(geom.horizonNorth.azDeg, 0);
    assert.ok(
      Math.abs(geom.polarisHoriz.altDeg - 15) < 1.0,
      `Polaris alt should be within 1 deg of lat 15, got ${geom.polarisHoriz.altDeg}`
    );
  }

  for (const latDeg of [10, 15, 25, 35, 50]) {
    const opts = { width: 900, height: 540, latDeg };
    const pxPerDeg = polarisHunt.computePxPerDeg(opts.width, opts.height, latDeg);
    const p0 = polarisHunt.projectNorthernSky(0, 0, opts);
    const p10 = polarisHunt.projectNorthernSky(0, 10, opts);
    const expected = polarisHunt.scaleBarLengthPx(10, pxPerDeg);
    assertNear(Math.abs(p10.y - p0.y), expected, 1e-6, `10-deg scale calibration lat=${latDeg}`);

    for (const [az, alt] of [[0, 0], [0, latDeg], [25, 30], [335, 18], [40, 55]]) {
      const p = polarisHunt.projectNorthernSky(az, alt, opts);
      const u = polarisHunt.unprojectNorthernSky(p.x, p.y, opts);
      const dAz = ((u.azDeg - az + 540) % 360) - 180;
      assertNear(dAz, 0, 1e-6, `unproject az round-trip lat=${latDeg} az=${az} alt=${alt}`);
      assertNear(u.altDeg, alt, 1e-6, `unproject alt round-trip lat=${latDeg} az=${az} alt=${alt}`);
    }
  }

  const phParams = astro.parseSkyParams('?mode=polarishunt&lat=15&lst=6&ruler=1&embed=1');
  assert.equal(phParams.activeTab, 'allsky');
  assert.equal(phParams.allSkySubMode, 'polarishunt');
  assert.equal(phParams.latDeg, 15);
  assert.equal(phParams.polarisLstHours, 6);
  assertNear(phParams.directLstDeg, 90, 1e-9);
  assert.equal(phParams.polarisRuler, true);
  assert.equal(phParams.isEmbed, true);

  const legacyParams = astro.parseSkyParams('?tmode=lst&lst=180');
  assert.equal(legacyParams.timeMode, 'lst');
  assert.equal(legacyParams.directLstDeg, 180);
  assert.equal(legacyParams.allSkySubMode, undefined);

  const phSrc = fs.readFileSync(path.join(ROOT_DIR, 'js/polaris-hunt.js'), 'utf8');
  assert.equal(phSrc.includes('roundRect'), false, 'polaris-hunt.js must not use ctx.roundRect');
  assert.equal(/\p{Extended_Pictographic}/u.test(phSrc), false, 'polaris-hunt.js must not contain emojis');
});

test('v64: serializeSkyParams lst mode, circular faint stars, no external preconnect, and NCP-Up ecliptic/low-Alt fixes', () => {
  const qs = astro.serializeSkyParams({ timeMode: 'lst', directLstDeg: 180 });
  const parsed = new URLSearchParams(qs);
  assert.equal(parsed.get('tmode'), 'lst');
  assert.equal(parsed.get('lst'), '180.00');

  const chartsSrc = fs.readFileSync(path.join(ROOT_DIR, 'js/charts.js'), 'utf8');
  assert.equal(chartsSrc.includes('ctx.fillRect(px - rDot'), false, 'charts.js must not draw square fillRect faint stars');

  const html = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8');
  assert.equal(/<(link|script)[^>]+https:\/\//i.test(html), false, 'index.html must not contain https:// link or script tags');

  const s3d = fs.readFileSync(path.join(ROOT_DIR, 'js/sphere3d.js'), 'utf8');
  assert.ok(s3d.includes('const lstR = state.lstDeg * DEG2RAD;'), 'NCP-Up ecliptic must rotate by lstDeg');
  assert.ok(s3d.includes('x: x0 * cLst + y0 * sLst'), 'NCP-Up ecliptic must use clockwise LST rotation');
  assert.ok(s3d.includes('(vStar.x * uZ.x + vStar.y * uZ.y + vStar.z * uZ.z) >= 0'), 'NCP-Up aboveLocal must test direction dot uZ');
});

test('v71: unified mobile Aurora Control Deck binds clock dayMinutesSlider, hides on non-stage tabs, removes pill-in-pill boxes, and clears #insideCompassBar', () => {
  const html = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8');
  assert.ok(html.includes("const dayMinSlider = document.getElementById('dayMinutesSlider');"), 'Quick Bar must bind #dayMinutesSlider for clock mode');
  assert.ok(html.includes('dayMinSlider.value = qLatSlider.value'), 'Quick Bar input must update #dayMinutesSlider');

  const css = fs.readFileSync(path.join(ROOT_DIR, 'styles/main.css'), 'utf8');
  assert.ok(css.includes('body:not(.sph-immersive-tab) .mobile-quick-bar'), 'Quick Bar must hide on non-stage tabs');
  assert.ok(css.includes('bottom: calc(152px + env(safe-area-inset-bottom)) !important;'), '#insideCompassBar must sit cleanly above unified control deck');
  assert.ok(css.includes('border-radius: 16px 16px 0 0 !important;'), 'Upper tier Quick Bar must fuse flush onto playback bar');
  assert.ok(css.includes('border-radius: 0 0 16px 16px !important;'), 'Lower tier playback bar must fuse flush under Quick Bar');
  assert.ok(css.includes('body.sph-immersive-tab #insideCompassBar .inside-heading-chip'), 'Compass heading chip must strip boxed border on mobile');
  assert.ok(css.includes('body.sph-immersive-tab #insideCompassBar .inside-dir-btn'), 'Compass direction buttons must be borderless ghost controls on mobile');
  assert.ok(css.includes('v73: Unified Mobile Top Aurora Toolbar'), 'Mobile top toolbar must strip Light-Mode outer white blob');
  assert.ok(css.includes('body.sph-immersive-tab .sphere-toolbar-actions .btn-compact:not(.sph-mobile-clear-btn)'), 'Mobile top Row 2 buttons must be borderless ghost controls');
});


test('v91: contextual data-param-subview scoping, [hidden] !important, deduplicated sidebar play buttons & IdleRAF guards', () => {
  const html = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(ROOT_DIR, 'styles', 'main.css'), 'utf8');
  const appSrc = fs.readFileSync(path.join(ROOT_DIR, 'js', 'app.js'), 'utf8');

  assert.match(css, /\[hidden\]\s*\{\s*display:\s*none\s*!important;\s*\}/, 'main.css must enforce [hidden] { display: none !important; }');
  assert.ok(html.includes('id="sphContextBanner"'), 'index.html must include #sphContextBanner');
  assert.ok(html.includes('data-param-subview="gui-inside"'), 'Milky Way slider must be scoped to gui-inside');
  assert.ok(html.includes('data-param-subview="polarishunt"'), 'Polaris Hunt context card must be scoped');
  assert.ok(html.includes('data-param-subview="lessons practice"'), 'Study context card must be scoped');
  assert.match(html, /id="playTimeBtn"[^>]*\bhidden\b/, '#playTimeBtn must be hidden by default to deduplicate play buttons');
  assert.match(html, /id="playLstBtn"[^>]*\bhidden\b/, '#playLstBtn must be hidden by default to deduplicate play buttons');
  assert.ok(appSrc.includes('function syncContextualControls()'), 'app.js must define syncContextualControls');
  assert.ok(appSrc.includes('function pauseIfStaticOrAnalysis()'), 'app.js must pause playback on static/non-Analemma views');
  assert.equal(/\?v=90\b/.test(html), false, 'index.html must not contain stale ?v=90 pins');
});
