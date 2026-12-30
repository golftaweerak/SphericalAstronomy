/**
 * GGieSimulations — Shared Sim-Quiz Bridge & Embed Contract
 * Pure/Browser-safe ES Module (URL parsing & serialization work in Node.js unit tests).
 *
 * Locked Standards:
 *   - Standalone default: g = 9.8 m/s^2, viewMode = '3d'
 *   - Embed (?embed=1) defaults when unspecified: g = 10 m/s^2, viewMode = 'diagram', mech = false
 *   - Explicit URL params (?g=, ?view=, ?mode=, ?sub=, ?fbd=, ...) always win
 */

import { G_DEFAULT, G_EMBED_DEFAULT, clampNum, resolveGravity } from './realworld/physics-solvers.js?v=12';

export const BRIDGE_ALLOWED_ORIGINS = Object.freeze([
  'https://golftaweerak.github.io'
]);

const VALID_VIEWS = new Set(['3d', 'diagram', 'compare']);
const VALID_SPEEDS = [0.1, 0.25, 0.5, 1, 2];
const SHOP_THEMES = new Set(['ocean', 'midnight', 'forest', 'sunset', 'berry', 'sakura']);

export function isAllowedBridgeOrigin(origin) {
  if (!origin || typeof origin !== 'string') return false;
  if (BRIDGE_ALLOWED_ORIGINS.includes(origin)) return true;
  return /^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/i.test(origin);
}

/**
 * Parses URL query string into a sanitized state patch + metadata.
 * schema: {
 *   subMap: { '1A': { mode: 'mode1', subKey: 'mode1SubView' }, ... },
 *   fields: [ { key: 'm', stateKey: 'massKg', type: 'number', min: 0.5, max: 50 }, ... ]
 * }
 */
export function parseSimBridgeParams(search = '', schema = {}) {
  const params = new URLSearchParams(String(search || '').replace(/^\?/, ''));
  const isEmbed = params.get('embed') === '1';
  const patch = {};

  const rawMode = params.get('mode');
  const rawSub = params.get('sub') ? params.get('sub').toUpperCase() : null;
  const validModes = Array.isArray(schema.validModes) ? new Set(schema.validModes) : null;
  if (rawMode && (/^(?:mode[1-4]|charts)$/.test(rawMode) || validModes?.has(rawMode))) {
    patch.activeMode = rawMode;
  }
  let activeSub = null;
  if (rawSub && (schema.subMap?.[rawSub] || /^[1-4][AB]$/.test(rawSub))) {
    activeSub = rawSub;
    const subEntry = schema.subMap?.[rawSub];
    const inferredMode = subEntry?.mode || (/^[1-4][AB]$/.test(rawSub) ? `mode${rawSub[0]}` : null);
    if (!patch.activeMode && inferredMode) patch.activeMode = inferredMode;
    if (subEntry?.subKey) patch[subEntry.subKey] = rawSub;
    else if (/^[1-4][AB]$/.test(rawSub)) patch[`mode${rawSub[0]}SubView`] = rawSub;
  } else if (patch.activeMode && /^mode[1-4]$/.test(patch.activeMode)) {
    activeSub = `${patch.activeMode[4]}A`;
  } else {
    activeSub = schema.defaultSub || '1A';
  }

  const rawView = params.get('view') ? params.get('view').toLowerCase() : null;
  const explicitView = Boolean(rawView && VALID_VIEWS.has(rawView));
  if (explicitView) {
    patch.viewMode = rawView;
  } else if (isEmbed) {
    patch.viewMode = 'diagram';
  }

  const rawFbd = params.get('fbd');
  if (rawFbd === '1' || rawFbd === 'true') patch.showFBD = true;
  else if (rawFbd === '0' || rawFbd === 'false') patch.showFBD = false;

  const rawG = params.get('g');
  const explicitG = rawG !== null && rawG !== '' && Number.isFinite(Number(rawG));
  patch.g = resolveGravity({
    g: explicitG ? Number(rawG) : undefined,
    urlSearch: search,
    isEmbed
  });

  const rawPlay = params.get('play');
  if (rawPlay === '1' || rawPlay === 'true') patch.playing = true;
  else if (rawPlay === '0' || rawPlay === 'false') patch.playing = false;

  const rawSpeed = params.get('speed');
  if (rawSpeed !== null && Number.isFinite(Number(rawSpeed))) {
    const sp = Number(rawSpeed);
    const speeds = Array.isArray(schema.speeds) && schema.speeds.length ? schema.speeds : VALID_SPEEDS;
    let bestIdx = 0;
    let bestDiff = Infinity;
    speeds.forEach((v, idx) => {
      const d = Math.abs(v - sp);
      if (d < bestDiff) { bestDiff = d; bestIdx = idx; }
    });
    patch.speedIdx = bestIdx;
  }

  const rawMech = params.get('mech');
  let mechOverride = null;
  if (rawMech === '1' || rawMech === 'true') mechOverride = true;
  else if (rawMech === '0' || rawMech === 'false') mechOverride = false;
  else if (isEmbed) mechOverride = false;

  const fields = Array.isArray(schema.fields) ? schema.fields : [];
  for (const f of fields) {
    if (Array.isArray(f.subs) && !f.subs.includes(activeSub)) continue;
    const raw = params.get(f.key);
    if (raw === null || raw === '') continue;
    if (f.type === 'number') {
      const num = Number(raw);
      if (!Number.isFinite(num)) continue;
      patch[f.stateKey] = clampNum(num, f.min ?? -1e9, f.max ?? 1e9, num);
    } else if (f.type === 'enum') {
      if (Array.isArray(f.allowed) && f.allowed.includes(raw)) {
        patch[f.stateKey] = raw;
      }
    } else if (f.type === 'bool') {
      if (raw === '1' || raw === 'true') patch[f.stateKey] = true;
      else if (raw === '0' || raw === 'false') patch[f.stateKey] = false;
    } else if (f.type === 'string') {
      patch[f.stateKey] = String(raw).slice(0, f.maxLen ?? 240);
    }
  }

  const rawTheme = params.get('theme');
  const theme = rawTheme === 'light' || rawTheme === 'dark' ? rawTheme : null;
  const rawShop = params.get('shop') ? params.get('shop').toLowerCase() : null;
  const shop = rawShop && SHOP_THEMES.has(rawShop) ? rawShop : null;
  const lock = params.get('lock') === '1';
  const preset = params.get('preset') || null;
  const showChart = params.get('chart') === '1';

  return {
    isEmbed,
    patch,
    meta: {
      preset,
      theme,
      shop,
      lock,
      showChart,
      mechOverride,
      explicitView,
      explicitG,
      defaultG: isEmbed ? G_EMBED_DEFAULT : G_DEFAULT
    }
  };
}

export function serializeModeParams(state = {}, activeSub = '1A', schema = {}) {
  const out = {};
  const fields = Array.isArray(schema.fields) ? schema.fields : [];
  for (const f of fields) {
    if (Array.isArray(f.subs) && !f.subs.includes(activeSub)) continue;
    const val = state[f.stateKey];
    if (val === undefined || val === null || val === '') continue;
    if (f.type === 'number') {
      const n = Number(val);
      if (!Number.isFinite(n)) continue;
      out[f.key] = Math.round(clampNum(n, f.min ?? -1e9, f.max ?? 1e9, n) * 1000) / 1000;
    } else if (f.type === 'bool') {
      out[f.key] = val ? '1' : '0';
    } else {
      out[f.key] = String(val);
    }
  }
  return out;
}

function fmtParamVal(val) {
  if (typeof val === 'number') {
    const rounded = Math.round(val * 1000) / 1000;
    return String(rounded);
  }
  return String(val);
}

/**
 * Builds a clean deep-link URL for embedding in Quiz explanations.
 */
export function buildQuizEmbedUrl({
  standaloneUrl = '',
  locationLike = (typeof window !== 'undefined' ? window.location : null),
  sub = '',
  view = 'diagram',
  fbd = false,
  g = G_DEFAULT,
  modeParams = {},
  includeEmbed = true
} = {}) {
  const isLocal = Boolean(locationLike && /^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/i.test(locationLike.origin || ''));
  const base = (!isLocal && standaloneUrl)
    ? standaloneUrl
    : (locationLike ? `${locationLike.origin || ''}${locationLike.pathname || ''}` : standaloneUrl);

  const q = new URLSearchParams();
  if (sub) q.set('sub', sub);
  if (view && VALID_VIEWS.has(view)) q.set('view', view);
  if (fbd) q.set('fbd', '1');
  if (Number.isFinite(Number(g))) q.set('g', fmtParamVal(Number(g)));
  for (const [k, v] of Object.entries(modeParams || {})) {
    if (v === undefined || v === null || v === '') continue;
    q.set(k, fmtParamVal(v));
  }
  if (includeEmbed) q.set('embed', '1');
  return `${base}?${q.toString()}`;
}

export function buildQuizSnippet({ labSlug = '', url = '', caption = '' } = {}) {
  const qIdx = url.indexOf('?');
  const query = qIdx >= 0 ? url.slice(qIdx + 1) : '';
  const safeCap = String(caption || '').replace(/'/g, "\\'");
  return `sim: { lab: '${labSlug}', query: '${query}', caption: '${safeCap}' }`;
}

export function stripEmbedParam(href = (typeof window !== 'undefined' ? window.location.href : '')) {
  try {
    const u = new URL(href);
    u.searchParams.delete('embed');
    return u.toString();
  } catch {
    return href;
  }
}

export async function copyTextToClipboard(text) {
  if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch { /* fallback below */ }
  }
  if (typeof document !== 'undefined') {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return Boolean(ok);
    } catch {
      return false;
    }
  }
  return false;
}

/**
 * Origin-verified parent <-> iframe postMessage bridge.
 */
export function initBridgeMessenger({ labSlug = '', onTheme = null, onPause = null, getPreferredHeight = null } = {}) {
  if (typeof window === 'undefined') {
    return { notifyReady() {}, notifyResize() {}, dispose() {} };
  }
  const postToParent = (payload) => {
    if (window.parent && window.parent !== window) {
      try { window.parent.postMessage(payload, '*'); } catch { /* ignore */ }
    }
  };
  const onMessage = (e) => {
    if (!isAllowedBridgeOrigin(e.origin)) return;
    const data = e.data;
    if (!data || typeof data !== 'object') return;
    if (data.type === 'gg:quiz:theme' && typeof onTheme === 'function') {
      onTheme({
        colorMode: data.colorMode === 'light' || data.colorMode === 'dark' ? data.colorMode : null,
        shopTheme: typeof data.shopTheme === 'string' ? data.shopTheme : null
      });
    } else if (data.type === 'gg:quiz:pause' && typeof onPause === 'function') {
      onPause();
    }
  };
  window.addEventListener('message', onMessage);

  return {
    notifyReady(sub = '') {
      const h = typeof getPreferredHeight === 'function' ? getPreferredHeight() : (window.innerWidth <= 480 ? 360 : 440);
      postToParent({ type: 'gg:sim:ready', lab: labSlug, sub, preferredHeight: h });
    },
    notifyResize(height) {
      postToParent({ type: 'gg:sim:resize', lab: labSlug, height: Math.max(240, Math.round(height || 420)) });
    },
    dispose() {
      window.removeEventListener('message', onMessage);
    }
  };
}
