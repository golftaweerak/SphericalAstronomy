/**
 * Aurora Real-World Engine v3 — High-Density TypedArray Flow Streamlines Engine
 * Windy / earth.nullschool-style tapered fluid filaments using pure Float32Array pools
 * and midpoint RK2 integration. Zero per-frame object allocations, Zero roundRect, Zero Emoji.
 */

function halton(index, base = 2) {
  let f = 1;
  let r = 0;
  let i = index;
  while (i > 0) {
    f /= base;
    r += f * (i % base);
    i = Math.floor(i / base);
  }
  return r;
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

export class StreamlineField2D {
  constructor(count = 1600, trailLen = 5) {
    this.count = Math.max(32, count);
    this.trailLen = Math.max(3, trailLen);
    // [x, y, age, maxAge] per particle in normalized [0..1]^2 domain
    this.state = new Float32Array(this.count * 4);
    // Trail history in normalized [0..1]^2: trailLen points per particle
    this.trailX = new Float32Array(this.count * this.trailLen);
    this.trailY = new Float32Array(this.count * this.trailLen);
    this.seedCounter = 1;
    this.initialized = false;
    this.lastKey = '';
  }

  _respawn(i, spreadInitial = false) {
    const k = (this.seedCounter++) % 9973 + 1;
    const u = halton(k, 2);
    const v = halton(k, 3);
    const maxAge = 0.72 + halton(k + 17, 5) * 0.95;
    const age = spreadInitial ? halton(k + 41, 7) * maxAge * 0.85 : 0;
    const base = i * 4;
    this.state[base] = u;
    this.state[base + 1] = v;
    this.state[base + 2] = age;
    this.state[base + 3] = maxAge;
    const tb = i * this.trailLen;
    for (let s = 0; s < this.trailLen; s += 1) {
      this.trailX[tb + s] = u;
      this.trailY[tb + s] = v;
    }
  }

  reset(sampleFn, preSteps = 4) {
    this.seedCounter = 1;
    for (let i = 0; i < this.count; i += 1) {
      this._respawn(i, true);
    }
    if (sampleFn && preSteps > 0) {
      for (let step = 0; step < preSteps; step += 1) {
        this.advect(sampleFn, 0.032, false);
      }
    }
    this.initialized = true;
  }

  /**
   * Midpoint RK2 advection in normalized [0..1]^2 domain.
   * sampleFn(u, v) returns { vx, vy, speed?, tag? } where vx,vy are normalized units/sec.
   */
  advect(sampleFn, dtSec, allowRespawn = true) {
    const dt = clamp(dtSec, 0, 0.08);
    if (dt <= 0) return;
    const tl = this.trailLen;
    for (let i = 0; i < this.count; i += 1) {
      const base = i * 4;
      let u = this.state[base];
      let v = this.state[base + 1];
      let age = this.state[base + 2] + dt;
      const maxAge = this.state[base + 3];

      const v1 = sampleFn(u, v);
      if (!v1 || !Number.isFinite(v1.vx) || !Number.isFinite(v1.vy) || (v1.skip === true)) {
        if (allowRespawn) this._respawn(i, false);
        continue;
      }
      const s1 = Math.hypot(v1.vx, v1.vy);
      if (s1 < 1e-4) {
        if (allowRespawn) this._respawn(i, false);
        continue;
      }

      const mu = u + v1.vx * dt * 0.5;
      const mv = v + v1.vy * dt * 0.5;
      const v2 = sampleFn(mu, mv) || v1;
      let nu = u + v2.vx * dt;
      let nv = v + v2.vy * dt;

      // Respawn if outside domain, wrapped across edge, or expired
      const out = nu < -0.02 || nu > 1.02 || nv < -0.02 || nv > 1.02 || !Number.isFinite(nu) || !Number.isFinite(nv);
      const jump = Math.abs(nu - u) > 0.25 || Math.abs(nv - v) > 0.25;
      if ((allowRespawn && age >= maxAge) || out || jump) {
        if (allowRespawn) this._respawn(i, false);
        continue;
      }

      this.state[base] = nu;
      this.state[base + 1] = nv;
      this.state[base + 2] = age;

      const tb = i * tl;
      for (let s = 0; s < tl - 1; s += 1) {
        this.trailX[tb + s] = this.trailX[tb + s + 1];
        this.trailY[tb + s] = this.trailY[tb + s + 1];
      }
      this.trailX[tb + tl - 1] = nu;
      this.trailY[tb + tl - 1] = nv;
    }
  }

  /**
   * Renders tapered streamlines inside rect using custom toScreen(u, v) and colorFn(sample, speed, alpha).
   */
  render(ctx, rect, sampleFn, dtSec = 0, opts = {}) {
    const key = opts.cacheKey || '';
    if (!this.initialized || (key && key !== this.lastKey)) {
      this.reset(sampleFn, opts.preSteps ?? 4);
      this.lastKey = key;
    } else if (dtSec > 0) {
      this.advect(sampleFn, dtSec * (opts.speedMult ?? 1.0), true);
    }

    const tl = this.trailLen;
    const toScreen = opts.toScreen || ((u, v) => ({ x: rect.x + u * rect.w, y: rect.y + v * rect.h, valid: true }));
    const lineWidth = opts.lineWidth ?? 1.15;
    const baseAlpha = opts.alpha ?? 0.72;
    const arrowStride = opts.arrowStride ?? 0; // e.g., 40 draws subtle arrowhead on every 40th filament
    const maxStrokeDist = Math.max(rect.w, rect.h) * 0.16;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = lineWidth;

    const headCol = opts.colorFn || ((_s, spd, a) => `rgba(125, 211, 252, ${(a * clamp(0.3 + spd * 0.7, 0.25, 1)).toFixed(3)})`);

    for (let i = 0; i < this.count; i += 1) {
      const base = i * 4;
      const age = this.state[base + 2];
      const maxAge = this.state[base + 3] || 1;
      const life = clamp(age / maxAge, 0, 1);
      const fade = Math.sin(life * Math.PI);
      if (fade < 0.06 && dtSec > 0) continue;

      const uHead = this.state[base];
      const vHead = this.state[base + 1];
      const smp = sampleFn(uHead, vHead);
      if (!smp || smp.skip === true) continue;
      const spd = Number.isFinite(smp.speed) ? smp.speed : Math.hypot(smp.vx, smp.vy);
      if (spd < 0.005) continue;

      const tb = i * tl;
      const p0 = toScreen(this.trailX[tb], this.trailY[tb]);
      const pLast = toScreen(this.trailX[tb + tl - 1], this.trailY[tb + tl - 1]);
      if (!p0.valid || !pLast.valid) continue;
      const segSpan = Math.hypot(pLast.x - p0.x, pLast.y - p0.y);
      if (segSpan < 1.2 || segSpan > maxStrokeDist) continue;

      const effA = baseAlpha * (dtSec > 0 ? Math.max(0.28, fade) : 0.90);
      ctx.strokeStyle = headCol(smp, spd, effA);
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      for (let s = 1; s < tl; s += 1) {
        const ps = toScreen(this.trailX[tb + s], this.trailY[tb + s]);
        if (!ps.valid) break;
        ctx.lineTo(ps.x, ps.y);
      }
      ctx.stroke();

      // Tiny crisp arrowhead on sparse subset (especially clear when paused)
      if (arrowStride > 0 && i % arrowStride === 0) {
        const pPrev = toScreen(this.trailX[tb + tl - 2], this.trailY[tb + tl - 2]);
        if (pPrev.valid) {
          const dx = pLast.x - pPrev.x;
          const dy = pLast.y - pPrev.y;
          const dl = Math.hypot(dx, dy);
          if (dl > 0.8) {
            const ux = dx / dl;
            const uy = dy / dl;
            const hl = 4.6;
            const hw = 2.2;
            ctx.fillStyle = headCol(smp, spd, Math.min(1, effA * 1.22));
            ctx.beginPath();
            ctx.moveTo(pLast.x + ux * 1.5, pLast.y + uy * 1.5);
            ctx.lineTo(pLast.x - ux * hl - uy * hw, pLast.y - uy * hl + ux * hw);
            ctx.lineTo(pLast.x - ux * hl + uy * hw, pLast.y - uy * hl - ux * hw);
            ctx.closePath();
            ctx.fill();
          }
        }
      }
    }
    ctx.restore();
  }
}

/**
 * Draws curved tapered 3D wind streamlines directly onto the projected sphere surface (Mode 3A).
 * buf layout: [latDeg, lonDeg, life] per particle (length = count * 3).
 * Enforces anti-zigzag guards and convergence-zone respawning so streamlines terminate cleanly
 * along the ITCZ, Horse Latitudes, and Polar Front instead of oscillating across them.
 */
let _sphereRespawnSeq = 1;

export function drawSphericalFlowStreamlines(ctx, count, buf, sampleLatLonVel, projectLatLon, rMult, dtSec, opts = {}) {
  const segs = opts.segments ?? 8;
  const stepDeg = opts.stepDeg ?? 1.75;
  const minMag = opts.minMag ?? 0.16;
  const lw = opts.lineWidth ?? 1.45;
  const alpha = opts.alpha ?? 0.82;
  const colorFn = opts.colorFn || ((_vel, a) => `rgba(110, 231, 183, ${a.toFixed(3)})`);
  const respawnParticle = (idx) => {
    const k = (_sphereRespawnSeq++) % 9973 + 1;
    buf[idx] = -80 + halton(k + 13, 2) * 160;
    buf[idx + 1] = -180 + halton(k + 29, 3) * 360;
    buf[idx + 2] = 0;
  };

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (let i = 0; i < count; i += 1) {
    const idx = i * 3;
    let lat = buf[idx];
    let lon = buf[idx + 1];
    let life = buf[idx + 2];

    if (dtSec > 0) {
      const v0 = sampleLatLonVel(lat, lon);
      let crossedConv = false;
      let magAfter = 0;
      if (v0) {
        const speedScale = opts.advectDegPerSec ?? 12.0;
        const mag = Math.hypot(v0.u, v0.v);
        if (mag > 0.01) {
          lat += v0.v * dtSec * speedScale;
          const cosL = Math.max(0.28, Math.cos(lat * Math.PI / 180));
          lon += (v0.u / cosL) * dtSec * speedScale;
        }
        const vAfter = sampleLatLonVel(lat, lon);
        magAfter = vAfter ? Math.hypot(vAfter.u, vAfter.v) : 0;
        crossedConv = Boolean(vAfter && v0.v * vAfter.v < -0.02);
      }
      life += dtSec * (opts.lifeRate ?? 0.24);
      if (
        life >= 1 ||
        Math.abs(lat) > 84 ||
        magAfter < minMag ||
        crossedConv ||
        !Number.isFinite(lat) ||
        !Number.isFinite(lon)
      ) {
        respawnParticle(idx);
        lat = buf[idx];
        lon = buf[idx + 1];
        life = buf[idx + 2];
      } else {
        if (lon > 180) lon -= 360;
        if (lon < -180) lon += 360;
        buf[idx] = lat;
        buf[idx + 1] = lon;
        buf[idx + 2] = life;
      }
    }

    const pStart = projectLatLon(lat, lon, rMult);
    if (!pStart.visible) continue;
    const vInit = sampleLatLonVel(lat, lon);
    if (!vInit) continue;
    const mInit = Math.hypot(vInit.u, vInit.v);
    if (mInit < minMag) continue;

    // Integrate smooth velocity-scaled RK2 filament hugging sphere curvature
    let cLat = lat;
    let cLon = lon;
    let prevUx = vInit.u / mInit;
    let prevUy = vInit.v / mInit;
    let prev = pStart;
    let last = pStart;
    let totalPx = 0;
    const fade = dtSec > 0 ? Math.sin(clamp(life, 0, 1) * Math.PI) : 0.9;
    const effA = alpha * Math.max(0.24, fade);

    ctx.strokeStyle = colorFn(vInit, effA);
    ctx.lineWidth = lw * clamp(0.85 + mInit * 0.25, 0.85, 1.35);
    ctx.beginPath();
    ctx.moveTo(pStart.sx, pStart.sy);
    let drawn = 0;

    for (let s = 0; s < segs; s += 1) {
      const v1 = sampleLatLonVel(cLat, cLon);
      if (!v1) break;
      const m1 = Math.hypot(v1.u, v1.v);
      if (m1 < minMag) break;
      const effStep = stepDeg * clamp(m1, 0.25, 1.15);
      const cos1 = Math.max(0.32, Math.cos(cLat * Math.PI / 180));
      const dLat = (v1.v / m1) * effStep;
      const dLon = ((v1.u / m1) * effStep) / cos1;
      const midV = sampleLatLonVel(clamp(cLat + dLat * 0.5, -86, 86), cLon + dLon * 0.5);
      if (!midV) break;
      const mm = Math.hypot(midV.u, midV.v);
      if (mm < minMag) break;
      const curUx = midV.u / mm;
      const curUy = midV.v / mm;

      // Strict anti-zigzag guard: stop cleanly before crossing a convergence line
      if (curUx * prevUx + curUy * prevUy < 0.45 || v1.v * midV.v < -0.02) break;

      const nextLat = clamp(cLat + curUy * effStep, -86, 86);
      const nextLon = cLon + (curUx * effStep) / cos1;
      const vEnd = sampleLatLonVel(nextLat, nextLon);
      if (!vEnd) break;
      const mEnd = Math.hypot(vEnd.u, vEnd.v);
      if (mEnd < minMag * 0.85) break;
      if ((vEnd.u / mEnd) * curUx + (vEnd.v / mEnd) * curUy < 0.35) break;

      const next = projectLatLon(nextLat, nextLon, rMult);
      if (!next.visible) break;
      const segPx = Math.hypot(next.sx - last.sx, next.sy - last.sy);
      if (segPx > 36) break;

      cLat = nextLat;
      cLon = nextLon;
      prevUx = curUx;
      prevUy = curUy;
      prev = last;
      last = next;
      totalPx += segPx;
      ctx.lineTo(next.sx, next.sy);
      drawn += 1;
    }

    if (drawn >= 2 && totalPx >= 4.5) {
      ctx.stroke();
      const dx = last.sx - prev.sx;
      const dy = last.sy - prev.sy;
      const dl = Math.hypot(dx, dy);
      if (dl > 1.0) {
        const ux = dx / dl;
        const uy = dy / dl;
        const hl = 5.4;
        const hw = 2.6;
        ctx.fillStyle = colorFn(vInit, Math.min(1, effA * 1.15));
        ctx.beginPath();
        ctx.moveTo(last.sx + ux * 1.8, last.sy + uy * 1.8);
        ctx.lineTo(last.sx - ux * hl - uy * hw, last.sy - uy * hl + ux * hw);
        ctx.lineTo(last.sx - ux * hl + uy * hw, last.sy - uy * hl - ux * hw);
        ctx.closePath();
        ctx.fill();
      }
    }
  }
  ctx.restore();
}
