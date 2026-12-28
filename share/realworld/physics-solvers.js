/**
 * GGieSimulations — Shared Pure Physics Solvers & Constants
 * Zero DOM / Canvas / Three.js dependencies (100% Node.js unit-test safe).
 *
 * Provides:
 *   - Configurable gravity presets (9.8 default standalone, 10.0 default embed, 9.81 supported)
 *   - Exact SI physical constants for M.4–M.6 physics
 *   - ODE integrators (RK4 with event detection, Velocity Verlet, Symplectic Euler, Boris pusher)
 *   - Root-finding (Bisection, Brent), TOI localization, Quadratic & Quadrature (Simpson, Trapezoid)
 *   - Curve arc-length & curvature tables
 *   - 2D/3D vectors, torque, static equilibrium, Coulomb friction (enforcing μs >= μk)
 *   - SI unit formatter & shared FBD anchor constants
 */

export const DEG2RAD = Math.PI / 180;
export const RAD2DEG = 180 / Math.PI;

export const G_PRESETS = Object.freeze({
  default: 9.8,
  standard: 9.81,
  exam: 10.0
});

export const G_DEFAULT = 9.8;
export const G_EMBED_DEFAULT = 10.0;
export const G_STORAGE_KEY = 'ggie:physics:g';

export const PHYS_CONST = Object.freeze({
  C: 299792458,
  K_E: 8.9875517923e9,
  EPS0: 8.8541878128e-12,
  MU0: 1.25663706212e-6,
  E_CHARGE: 1.602176634e-19,
  M_E: 9.1093837015e-31,
  M_P: 1.67262192369e-27,
  H: 6.62607015e-34,
  HBAR: 1.054571817e-34,
  K_B: 1.380649e-23,
  R_GAS: 8.314462618,
  N_A: 6.02214076e23,
  G_NEWTON: 6.67430e-11,
  WATTS_PER_HP: 745.7,
  ATM_PA: 101325,
  ZERO_C_K: 273.15
});

export const FBD_ANCHORS = Object.freeze({
  CM: 'cm',
  CONTACT: 'contact',
  ATTACH: 'attach',
  PIVOT: 'pivot'
});

export function clampNum(v, lo, hi, fallback = lo) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(lo, Math.min(hi, n));
}

function isValidNumInput(v) {
  if (v === undefined || v === null || typeof v === 'boolean') return false;
  if (typeof v === 'string' && v.trim() === '') return false;
  return Number.isFinite(Number(v));
}

/**
 * Resolves gravitational acceleration g (m/s^2).
 * Precedence: explicit `g` > URL `?g=` > (`isEmbed ? 10 : null`) > localStorage > `9.8`.
 */
export function resolveGravity({ g, urlSearch, isEmbed = false, storage } = {}) {
  if (isValidNumInput(g)) {
    return clampNum(g, 1.0, 25.0, G_DEFAULT);
  }
  const search = urlSearch !== undefined
    ? String(urlSearch)
    : (typeof window !== 'undefined' ? window.location.search : '');
  if (search) {
    try {
      const raw = new URLSearchParams(search).get('g');
      if (isValidNumInput(raw)) {
        return clampNum(raw, 1.0, 25.0, G_DEFAULT);
      }
    } catch { /* ignore invalid query string */ }
  }
  if (isEmbed) return G_EMBED_DEFAULT;
  const store = storage !== undefined
    ? storage
    : (typeof globalThis !== 'undefined' ? (() => { try { return globalThis.localStorage; } catch { return null; } })() : null);
  if (store && typeof store.getItem === 'function') {
    try {
      const saved = store.getItem(G_STORAGE_KEY);
      if (isValidNumInput(saved)) {
        return clampNum(saved, 1.0, 25.0, G_DEFAULT);
      }
    } catch { /* ignore storage restrictions */ }
  }
  return G_DEFAULT;
}

export function normalizeGravity(g, fallback = G_DEFAULT) {
  if (!isValidNumInput(g)) return fallback;
  return clampNum(g, 1.0, 25.0, fallback);
}

// =========================================================================
// ODE INTEGRATORS
// =========================================================================
export function stepRK4(y, t, dt, derivFn) {
  const n = y.length;
  const k1 = derivFn(y, t);
  const y2 = new Array(n);
  for (let i = 0; i < n; i += 1) y2[i] = y[i] + 0.5 * dt * k1[i];
  const k2 = derivFn(y2, t + 0.5 * dt);
  const y3 = new Array(n);
  for (let i = 0; i < n; i += 1) y3[i] = y[i] + 0.5 * dt * k2[i];
  const k3 = derivFn(y3, t + 0.5 * dt);
  const y4 = new Array(n);
  for (let i = 0; i < n; i += 1) y4[i] = y[i] + dt * k3[i];
  const k4 = derivFn(y4, t + dt);
  const out = new Array(n);
  for (let i = 0; i < n; i += 1) {
    out[i] = y[i] + (dt / 6) * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]);
  }
  return out;
}

export function integrateRK4({ y0, t0 = 0, tEnd = 1, dt = 0.01, derivFn, eventFn = null, maxSteps = 20000 }) {
  const ts = [t0];
  const ys = [y0.slice()];
  let t = t0;
  let y = y0.slice();
  let event = null;
  let prevEv = eventFn ? eventFn(y, t) : null;
  const step = Math.max(1e-6, Math.abs(dt)) * (tEnd >= t0 ? 1 : -1);

  for (let i = 0; i < maxSteps; i += 1) {
    const remaining = tEnd - t;
    if ((step > 0 && remaining <= 1e-12) || (step < 0 && remaining >= -1e-12)) break;
    const h = Math.abs(remaining) < Math.abs(step) ? remaining : step;
    const nextT = t + h;
    const nextY = stepRK4(y, t, h, derivFn);
    if (eventFn) {
      const nextEv = eventFn(nextY, nextT);
      const isInitialZero = i === 0 && Math.abs(prevEv) <= 1e-12;
      if (
        prevEv !== null &&
        Number.isFinite(prevEv) &&
        Number.isFinite(nextEv) &&
        !isInitialZero &&
        prevEv * nextEv <= 0 &&
        Math.abs(nextEv - prevEv) > 0
      ) {
        const rootDt = bisectRoot((tau) => eventFn(stepRK4(y, t, tau, derivFn), t + tau), 0, h, { tol: 1e-10, maxIter: 48 });
        const evT = t + rootDt;
        const evY = stepRK4(y, t, rootDt, derivFn);
        ts.push(evT);
        ys.push(evY);
        event = { t: evT, y: evY };
        break;
      }
      prevEv = nextEv;
    }
    t = nextT;
    y = nextY;
    ts.push(t);
    ys.push(y);
  }
  return { ts, ys, event };
}

export function stepSymplecticEuler(pos, vel, t, dt, accelFn) {
  const a = accelFn(pos, vel, t);
  const nextVel = vel.map((v, i) => v + a[i] * dt);
  const nextPos = pos.map((p, i) => p + nextVel[i] * dt);
  return { pos: nextPos, vel: nextVel };
}

export function stepVelocityVerlet(pos, vel, t, dt, accelFn) {
  const a0 = accelFn(pos, vel, t);
  const nextPos = pos.map((p, i) => p + vel[i] * dt + 0.5 * a0[i] * dt * dt);
  const a1 = accelFn(nextPos, vel, t + dt);
  const nextVel = vel.map((v, i) => v + 0.5 * (a0[i] + a1[i]) * dt);
  return { pos: nextPos, vel: nextVel };
}

/**
 * Energy/phase-space preserving Boris pusher for Lorentz force F = q(E + v x B).
 */
export function stepBoris(pos, vel, dt, qOverM, E, B) {
  const h = 0.5 * qOverM * dt;
  const vMinus = [vel[0] + h * E[0], vel[1] + h * E[1], vel[2] + h * E[2]];
  const tVec = [h * B[0], h * B[1], h * B[2]];
  const t2 = tVec[0] * tVec[0] + tVec[1] * tVec[1] + tVec[2] * tVec[2];
  const sVec = [(2 * tVec[0]) / (1 + t2), (2 * tVec[1]) / (1 + t2), (2 * tVec[2]) / (1 + t2)];
  const vPrime = v3.add(vMinus, v3.cross3(vMinus, tVec));
  const vPlus = v3.add(vMinus, v3.cross3(vPrime, sVec));
  const nextVel = [vPlus[0] + h * E[0], vPlus[1] + h * E[1], vPlus[2] + h * E[2]];
  const nextPos = [pos[0] + nextVel[0] * dt, pos[1] + nextVel[1] * dt, pos[2] + nextVel[2] * dt];
  return { pos: nextPos, vel: nextVel };
}

// =========================================================================
// ROOT-FINDING, TOI & QUADRATURE
// =========================================================================
export function bisectRoot(fn, lo, hi, { tol = 1e-10, maxIter = 64 } = {}) {
  let a = lo;
  let b = hi;
  let fa = fn(a);
  if (Math.abs(fa) <= tol) return a;
  let fb = fn(b);
  if (Math.abs(fb) <= tol) return b;
  if (fa * fb > 0) return (a + b) * 0.5;
  for (let i = 0; i < maxIter; i += 1) {
    const mid = (a + b) * 0.5;
    const fm = fn(mid);
    if (Math.abs(fm) <= tol || Math.abs(b - a) <= tol) return mid;
    if (fa * fm <= 0) {
      b = mid;
      fb = fm;
    } else {
      a = mid;
      fa = fm;
    }
  }
  return (a + b) * 0.5;
}

export function brentRoot(fn, lo, hi, { tol = 1e-10, maxIter = 64 } = {}) {
  let a = lo;
  let b = hi;
  let fa = fn(a);
  let fb = fn(b);
  if (Math.abs(fa) <= tol) return a;
  if (Math.abs(fb) <= tol) return b;
  if (fa * fb > 0) return bisectRoot(fn, lo, hi, { tol, maxIter });

  if (Math.abs(fa) < Math.abs(fb)) {
    [a, b] = [b, a];
    [fa, fb] = [fb, fa];
  }
  let c = a;
  let fc = fa;
  let d = b - a;
  let e = d;
  for (let i = 0; i < maxIter; i += 1) {
    if (Math.abs(fb) <= tol || Math.abs(b - a) <= tol) return b;
    if (fa !== fc && fb !== fc) {
      const s = (a * fb * fc) / ((fa - fb) * (fa - fc))
        + (b * fa * fc) / ((fb - fa) * (fb - fc))
        + (c * fa * fb) / ((fc - fa) * (fc - fb));
      const cond1 = (s < (3 * a + b) / 4 && s < b) || (s > (3 * a + b) / 4 && s > b);
      const cond2 = Math.abs(s - b) >= Math.abs(d) * 0.5;
      if (cond1 || cond2) {
        d = (a - b) * 0.5;
        e = d;
      } else {
        e = d;
        d = s - b;
      }
    } else {
      d = (a - b) * 0.5;
      e = d;
    }
    c = b;
    fc = fb;
    const minBr = Math.min(a, b);
    const maxBr = Math.max(a, b);
    const cand = Math.abs(d) > tol ? b + d : b + (a > b ? tol : -tol);
    if (!(cand > minBr && cand < maxBr)) {
      d = (a - b) * 0.5;
      e = d;
      b += d;
    } else {
      b = cand;
    }
    fb = fn(b);
    if ((fb > 0 && fa > 0) || (fb < 0 && fa < 0)) {
      a = c;
      fa = fc;
      d = b - a;
      e = d;
    }
    if (Math.abs(fa) < Math.abs(fb)) {
      [a, b] = [b, a];
      [fa, fb] = [fb, fa];
    }
    if (e === 0) break;
  }
  return b;
}

export function findEventTOI(s0, s1, t0, t1, eventFn, evalAtT, { tol = 1e-9 } = {}) {
  const f0 = eventFn(s0, t0);
  const f1 = eventFn(s1, t1);
  if (!Number.isFinite(f0) || !Number.isFinite(f1)) return null;
  if (Math.abs(f0) <= tol) return { t: t0, state: s0 };
  if (Math.abs(f1) <= tol) return { t: t1, state: s1 };
  if (f0 * f1 > 0) return null;
  const t = brentRoot((tau) => eventFn(evalAtT(tau), tau), t0, t1, { tol, maxIter: 56 });
  return { t, state: evalAtT(t) };
}

export function solveQuadraticReal(a, b, c) {
  if (Math.abs(a) < 1e-12) {
    return Math.abs(b) < 1e-12 ? [] : [-c / b];
  }
  const disc = b * b - 4 * a * c;
  if (disc < 0) return [];
  if (disc === 0) return [-b / (2 * a)];
  const sqrtD = Math.sqrt(disc);
  const q = -0.5 * (b + (b >= 0 ? sqrtD : -sqrtD));
  const r1 = q / a;
  const r2 = Math.abs(q) > 1e-12 ? c / q : -b / a;
  return r1 <= r2 ? [r1, r2] : [r2, r1];
}

export function integrateSimpson(fn, a, b, panels = 64) {
  const n = Math.max(2, panels % 2 === 0 ? panels : panels + 1);
  const h = (b - a) / n;
  let sum = fn(a) + fn(b);
  for (let i = 1; i < n; i += 1) {
    sum += (i % 2 === 0 ? 2 : 4) * fn(a + i * h);
  }
  return (sum * h) / 3;
}

export function integrateTrapezoid(xs, ys) {
  const n = Math.min(xs.length, ys.length);
  let area = 0;
  for (let i = 1; i < n; i += 1) {
    area += 0.5 * (ys[i - 1] + ys[i]) * (xs[i] - xs[i - 1]);
  }
  return area;
}

export function buildCurveTable(curveFn, u0 = 0, u1 = 1, steps = 128) {
  const n = Math.max(8, Math.round(steps));
  const du = (u1 - u0) / n;
  const eps = Math.max(1e-5, Math.abs(du) * 0.05);
  const rows = [];
  let s = 0;
  let prev = null;
  for (let i = 0; i <= n; i += 1) {
    const u = u0 + i * du;
    const p = curveFn(u);
    if (prev) s += Math.hypot(p.x - prev.x, p.y - prev.y);
    const pMinus = curveFn(u - eps);
    const pPlus = curveFn(u + eps);
    const dx = (pPlus.x - pMinus.x) / (2 * eps);
    const dy = (pPlus.y - pMinus.y) / (2 * eps);
    const ddx = (pPlus.x - 2 * p.x + pMinus.x) / (eps * eps);
    const ddy = (pPlus.y - 2 * p.y + pMinus.y) / (eps * eps);
    const speed = Math.hypot(dx, dy) || 1;
    const tx = dx / speed;
    const ty = dy / speed;
    const nx = -ty;
    const ny = tx;
    const kappa = (dx * ddy - dy * ddx) / (speed * speed * speed);
    rows.push({ u, s, x: p.x, y: p.y, tx, ty, nx, ny, kappa });
    prev = p;
  }
  return rows;
}

export function sampleTableAt(table, key, val) {
  if (!table || table.length === 0) return null;
  if (val <= table[0][key]) return table[0];
  const last = table[table.length - 1];
  if (val >= last[key]) return last;
  let lo = 0;
  let hi = table.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (table[mid][key] <= val) lo = mid;
    else hi = mid;
  }
  const a = table[lo];
  const b = table[hi];
  const span = b[key] - a[key] || 1e-12;
  const f = (val - a[key]) / span;
  const out = {};
  for (const k of Object.keys(a)) {
    out[k] = a[k] + (b[k] - a[k]) * f;
  }
  return out;
}

// =========================================================================
// 2D / 3D VECTORS, TORQUE, STATIC EQUILIBRIUM & COULOMB FRICTION
// =========================================================================
export const v2 = Object.freeze({
  add: (a, b) => [a[0] + b[0], a[1] + b[1]],
  sub: (a, b) => [a[0] - b[0], a[1] - b[1]],
  scale: (a, k) => [a[0] * k, a[1] * k],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1],
  mag: (a) => Math.hypot(a[0], a[1]),
  norm: (a) => {
    const m = Math.hypot(a[0], a[1]);
    return m > 1e-12 ? [a[0] / m, a[1] / m] : [0, 0];
  },
  cross2: (a, b) => a[0] * b[1] - a[1] * b[0],
  rot2: (a, rad) => {
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    return [a[0] * c - a[1] * s, a[0] * s + a[1] * c];
  },
  angleBetween: (a, b) => {
    const ma = Math.hypot(a[0], a[1]);
    const mb = Math.hypot(b[0], b[1]);
    if (ma < 1e-12 || mb < 1e-12) return 0;
    return Math.acos(clampNum((a[0] * b[0] + a[1] * b[1]) / (ma * mb), -1, 1, 0));
  }
});

export const v3 = Object.freeze({
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  scale: (a, k) => [a[0] * k, a[1] * k, a[2] * k],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  mag: (a) => Math.hypot(a[0], a[1], a[2]),
  norm: (a) => {
    const m = Math.hypot(a[0], a[1], a[2]);
    return m > 1e-12 ? [a[0] / m, a[1] / m, a[2] / m] : [0, 0, 0];
  },
  cross3: (a, b) => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0]
  ]
});

export function torque2D(r, F, pivot = [0, 0], { screenYDown = false } = {}) {
  const rx = r[0] - pivot[0];
  const ry = r[1] - pivot[1];
  const tau = rx * F[1] - ry * F[0];
  return screenYDown ? -tau : tau;
}

export function torque3D(r, F, pivot = [0, 0, 0]) {
  return v3.cross3(v3.sub(r, pivot), F);
}

export function solveStaticEquilibrium2D(forces = [], pivot = [0, 0], { tol = 1e-4 } = {}) {
  let sumFx = 0;
  let sumFy = 0;
  let sumTau = 0;
  for (const item of forces) {
    const F = item.F || [item.fx || 0, item.fy || 0];
    const r = item.r || [item.x || 0, item.y || 0];
    sumFx += F[0];
    sumFy += F[1];
    sumTau += torque2D(r, F, pivot);
  }
  const isEquilibrium = Math.abs(sumFx) <= tol && Math.abs(sumFy) <= tol && Math.abs(sumTau) <= tol;
  return {
    sumFx,
    sumFy,
    sumTau,
    isEquilibrium,
    reactionF: [-sumFx, -sumFy],
    copX: Math.abs(sumFy) > 1e-9 ? pivot[0] + sumTau / sumFy : null
  };
}

/**
 * Coulomb dry friction helper enforcing muS >= muK.
 * Returns { regime: 'lifted' | 'static' | 'slipping', fFriction, fNet, normalN, muS, muK }
 */
export function solveCoulombFriction({ fParallel = 0, normalN = 0, muS = 0.4, muK = 0.3, vParallel = 0, vEps = 1e-6 } = {}) {
  const effMuK = Math.max(0, Number(muK) || 0);
  const effMuS = Math.max(effMuK, Number(muS) || 0);
  const N = Number(normalN) || 0;
  if (N <= 0) {
    return { regime: 'lifted', fFriction: 0, fNet: fParallel, normalN: 0, muS: effMuS, muK: effMuK };
  }
  const fStaticMax = effMuS * N;
  const fKinetic = effMuK * N;
  if (Math.abs(vParallel) <= vEps) {
    if (Math.abs(fParallel) <= fStaticMax) {
      return { regime: 'static', fFriction: Math.abs(fParallel) <= 1e-15 ? 0 : -fParallel, fNet: 0, normalN: N, muS: effMuS, muK: effMuK };
    }
    const dir = fParallel >= 0 ? 1 : -1;
    const fFriction = -dir * fKinetic;
    return { regime: 'slipping', fFriction, fNet: fParallel + fFriction, normalN: N, muS: effMuS, muK: effMuK };
  }
  const dir = vParallel >= 0 ? 1 : -1;
  const fFriction = -dir * fKinetic;
  return { regime: 'slipping', fFriction, fNet: fParallel + fFriction, normalN: N, muS: effMuS, muK: effMuK };
}

// =========================================================================
// SI UNIT FORMATTER
// =========================================================================
const SI_PREFIXES = [
  { exp: 9, sym: 'G' },
  { exp: 6, sym: 'M' },
  { exp: 3, sym: 'k' },
  { exp: 0, sym: '' },
  { exp: -3, sym: 'm' },
  { exp: -6, sym: 'μ' },
  { exp: -9, sym: 'n' },
  { exp: -12, sym: 'p' },
  { exp: -15, sym: 'f' }
];

export function formatSI(value, unit = '', { digits = 2, autoPrefix = true, signed = false } = {}) {
  const num = Number(value);
  if (!Number.isFinite(num)) return unit ? `— ${unit}` : '—';
  const signStr = signed && num > 0 ? '+' : '';
  if (!autoPrefix || num === 0) {
    const out = num.toFixed(digits);
    return unit ? `${signStr}${out} ${unit}` : `${signStr}${out}`;
  }
  const abs = Math.abs(num);
  let chosenIdx = 3; // ''
  if (abs >= 1000 || abs < 0.01) {
    for (let i = 0; i < SI_PREFIXES.length; i += 1) {
      if (abs >= Math.pow(10, SI_PREFIXES[i].exp)) {
        chosenIdx = i;
        break;
      }
    }
    if (abs < 1e-12) chosenIdx = SI_PREFIXES.length - 1;
  }
  let chosen = SI_PREFIXES[chosenIdx];
  let scaled = num / Math.pow(10, chosen.exp);
  if (Math.abs(Number(scaled.toFixed(digits))) >= 1000 && chosenIdx > 0) {
    chosenIdx -= 1;
    chosen = SI_PREFIXES[chosenIdx];
    scaled = num / Math.pow(10, chosen.exp);
  }
  const out = scaled.toFixed(digits);
  return unit ? `${signStr}${out} ${chosen.sym}${unit}` : `${signStr}${out}${chosen.sym}`;
}

/**
 * Exact external common tangent between two coplanar circles c1, c2 ({ x, y, r }).
 * In 3D Y-up coordinates, side = +1 picks the upper tangent when c2.x > c1.x.
 * In 2D Canvas Y-down coordinates, side = -1 picks the upper tangent when c2.x > c1.x.
 */
export function computeExternalTangent2D(c1, c2, side = 1) {
  const dx = c2.x - c1.x;
  const dy = c2.y - c1.y;
  const d = Math.hypot(dx, dy);
  const safeD = Math.max(1e-6, d);
  const ux = dx / safeD;
  const uy = dy / safeD;
  const vx = -uy;
  const vy = ux;
  const cosB = clampNum((c1.r - c2.r) / safeD, -1, 1, 0);
  const sinB = Math.sqrt(Math.max(0, 1 - cosB * cosB));
  const nx = ux * cosB + side * vx * sinB;
  const ny = uy * cosB + side * vy * sinB;
  const p1 = { x: c1.x + c1.r * nx, y: c1.y + c1.r * ny };
  const p2 = { x: c2.x + c2.r * nx, y: c2.y + c2.r * ny };
  return {
    p1,
    p2,
    nx,
    ny,
    angle: Math.atan2(ny, nx),
    length: Math.hypot(p2.x - p1.x, p2.y - p1.y)
  };
}

// =========================================================================
// MECHANICAL RIG INVARIANT HELPERS (Collision, Clearance & Support Type)
// =========================================================================
function readPt2(pt) {
  return Array.isArray(pt) ? [Number(pt[0]) || 0, Number(pt[1]) || 0] : [Number(pt?.x) || 0, Number(pt?.y) || 0];
}

function readPt3(pt) {
  return Array.isArray(pt)
    ? [Number(pt[0]) || 0, Number(pt[1]) || 0, Number(pt[2]) || 0]
    : [Number(pt?.x) || 0, Number(pt?.y) || 0, Number(pt?.z) || 0];
}

/**
 * Exact 2D slab/Liang-Barsky intersection test between segment (p1, p2) and AABB.
 * Shrinks box by `pad` if negative or expands by `pad` if positive.
 */
export function segmentIntersectsAABB2D(p1, p2, box, pad = 0) {
  const [x1, y1] = readPt2(p1);
  const [x2, y2] = readPt2(p2);
  const minX = box.minX - pad;
  const maxX = box.maxX + pad;
  const minY = box.minY - pad;
  const maxY = box.maxY + pad;

  const dx = x2 - x1;
  const dy = y2 - y1;
  let t0 = 0;
  let t1 = 1;
  const checks = [
    [-dx, x1 - minX],
    [dx, maxX - x1],
    [-dy, y1 - minY],
    [dy, maxY - y1]
  ];
  for (const [p, q] of checks) {
    if (Math.abs(p) < 1e-12) {
      if (q < 0) return false;
    } else {
      const r = q / p;
      if (p < 0) {
        if (r > t1) return false;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return false;
        if (r < t1) t1 = r;
      }
    }
  }
  return t0 <= t1;
}

/**
 * Exact 3D slab intersection test between segment (p1, p2) and 3D AABB box.
 */
export function segmentIntersectsBox3D(p1, p2, box, pad = 0) {
  const [x1, y1, z1] = readPt3(p1);
  const [x2, y2, z2] = readPt3(p2);
  const minX = box.minX - pad;
  const maxX = box.maxX + pad;
  const minY = box.minY - pad;
  const maxY = box.maxY + pad;
  const minZ = box.minZ - pad;
  const maxZ = box.maxZ + pad;

  const dx = x2 - x1;
  const dy = y2 - y1;
  const dz = z2 - z1;
  let t0 = 0;
  let t1 = 1;
  const checks = [
    [-dx, x1 - minX],
    [dx, maxX - x1],
    [-dy, y1 - minY],
    [dy, maxY - y1],
    [-dz, z1 - minZ],
    [dz, maxZ - z1]
  ];
  for (const [p, q] of checks) {
    if (Math.abs(p) < 1e-12) {
      if (q < 0) return false;
    } else {
      const r = q / p;
      if (p < 0) {
        if (r > t1) return false;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return false;
        if (r < t1) t1 = r;
      }
    }
  }
  return t0 <= t1;
}

function boxGap(a, b) {
  const gx = Math.max(0, b.minX - a.maxX, a.minX - b.maxX);
  const gy = Math.max(0, b.minY - a.maxY, a.minY - b.maxY);
  const hasZ = (a.minZ !== undefined && b.minZ !== undefined);
  const gz = hasZ ? Math.max(0, b.minZ - a.maxZ, a.minZ - b.maxZ) : 0;
  // Overlapping on all axes -> negative penetration depth
  if (gx === 0 && gy === 0 && gz === 0) {
    const ox = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX);
    const oy = Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY);
    const oz = hasZ ? Math.min(a.maxZ, b.maxZ) - Math.max(a.minZ, b.minZ) : Infinity;
    return -Math.min(ox, oy, oz);
  }
  return Math.hypot(gx, gy, gz);
}

/**
 * Verifies every moving bounding box sampled across stroke extremes stays >= minGap
 * away from every static obstacle AABB.
 */
export function assertClearanceEnvelope(movingBoundsAtExtremes = [], staticObstacles = [], minGap = 0.05) {
  let minObservedGap = Infinity;
  const violations = [];
  for (let i = 0; i < movingBoundsAtExtremes.length; i += 1) {
    const m = movingBoundsAtExtremes[i];
    if (!m) continue;
    for (let j = 0; j < staticObstacles.length; j += 1) {
      const s = staticObstacles[j];
      if (!s) continue;
      const gap = boxGap(m, s);
      if (gap < minObservedGap) minObservedGap = gap;
      if (gap < minGap) {
        violations.push({
          moving: m.name || `moving[${i}]`,
          obstacle: s.name || `obstacle[${j}]`,
          gap
        });
      }
    }
  }
  return {
    ok: violations.length === 0,
    minObservedGap: Number.isFinite(minObservedGap) ? minObservedGap : Infinity,
    violations
  };
}

/**
 * Selects mechanically valid support hardware from pivot reaction force vector.
 * Whenever Ry <= tol (tension / pull-down), horizontal force is non-trivial, or leverClass is 2/3,
 * returns 'pinned-clevis' (never 'knife-edge').
 */
export function resolveSupportType(reactionForceVec = [0, 0], { leverClass = null, tol = 1e-6, horizontalTol = 1e-3 } = {}) {
  if (leverClass === 2 || leverClass === 3) return 'pinned-clevis';
  const rx = Array.isArray(reactionForceVec) ? (Number(reactionForceVec[0]) || 0) : (Number(reactionForceVec?.Rx ?? reactionForceVec?.x) || 0);
  const ry = Array.isArray(reactionForceVec) ? (Number(reactionForceVec[1]) || 0) : (Number(reactionForceVec?.Ry ?? reactionForceVec?.y) || 0);
  if (ry <= tol) return 'pinned-clevis';
  if (Math.abs(rx) > horizontalTol * Math.max(1, Math.abs(ry))) return 'pinned-clevis';
  return 'knife-edge';
}
