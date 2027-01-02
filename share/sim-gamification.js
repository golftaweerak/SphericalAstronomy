/**
 * GGieSimulations — Shared Offline Gamification Ledger & Embed Event Bridge
 * Pure Vanilla ES Module (zero-build, 100% offline, zero CDN/Firebase).
 *
 * Persists per-lab mission progress in localStorage (`ggie_sim_progress_v1`),
 * broadcasts updates across tabs via BroadcastChannel(`ggie_sim_channel`),
 * and posts `gg:sim:progress` / throttled `gg:sim:interact` messages when embedded.
 */

export const SIM_PROGRESS_STORAGE_KEY = 'ggie_sim_progress_v1';
export const SIM_BROADCAST_CHANNEL = 'ggie_sim_channel';
export const INTERACT_THROTTLE_MS = 2000;

export const CANONICAL_LAB_KEYS = Object.freeze([
  'simple-machines',
  'momentum-collisions',
  'work-and-energy',
  'mechanical-equilibrium',
  'planisphere',
  'spherical-astronomy',
  'stellar-properties',
  'lunar-phases',
  'planetary-motion',
  'celestial-mechanics',
  'galaxies-cosmology',
  'plate-tectonics',
  'rocks-and-minerals',
  'stratigraphy-geologic-time',
  'surface-processes-groundwater',
  'atmospheric-circulation',
  'climate-change-energy',
  'meteorological-info',
  'atmospheric-stability-clouds'
]);

const LAB_KEY_ALIASES = Object.freeze({
  spherical: 'spherical-astronomy',
  stellar: 'stellar-properties'
});

const CANONICAL_KEY_SET = new Set(CANONICAL_LAB_KEYS);

const assistedAttemptMap = new Map();
const lastInteractAtMap = new Map();
const boundRoots = new WeakMap();
let broadcastChannelInstance = null;

function nowMs() {
  return Date.now();
}

export function normalizeLabKey(labKey) {
  if (typeof labKey !== 'string') return null;
  const cleaned = labKey.trim().toLowerCase();
  if (!cleaned) return null;
  const resolved = LAB_KEY_ALIASES[cleaned] || cleaned;
  return CANONICAL_KEY_SET.has(resolved) ? resolved : null;
}

function getStorage() {
  try {
    if (typeof globalThis !== 'undefined' && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch {
    // ignore storage access errors
  }
  return null;
}

function emptyLedger() {
  return {
    version: 1,
    updatedAt: 0,
    labs: {}
  };
}

function sanitizeIdList(value) {
  if (!Array.isArray(value)) return [];
  const seen = new Set();
  const out = [];
  for (const item of value) {
    const id = String(item ?? '').trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

function sanitizeLabEntry(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const total = Number.isFinite(Number(src.totalMissions))
    ? Math.max(0, Math.floor(Number(src.totalMissions)))
    : 0;
  const selfCompletedIds = sanitizeIdList(src.selfCompletedIds);
  const selfSet = new Set(selfCompletedIds);
  const assistedIds = sanitizeIdList(src.assistedIds).filter((id) => !selfSet.has(id));
  const lastCompletedAt = Number.isFinite(Number(src.lastCompletedAt))
    ? Math.max(0, Math.floor(Number(src.lastCompletedAt)))
    : 0;
  return {
    totalMissions: total,
    selfCompletedIds,
    assistedIds,
    lastCompletedAt
  };
}

function cloneLabEntry(entry) {
  return {
    totalMissions: entry.totalMissions,
    selfCompletedIds: [...entry.selfCompletedIds],
    assistedIds: [...entry.assistedIds],
    lastCompletedAt: entry.lastCompletedAt
  };
}

function readLedger() {
  const storage = getStorage();
  if (!storage) return emptyLedger();
  try {
    const raw = storage.getItem(SIM_PROGRESS_STORAGE_KEY);
    if (!raw) return emptyLedger();
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return emptyLedger();
    const labs = {};
    if (parsed.labs && typeof parsed.labs === 'object') {
      for (const [k, v] of Object.entries(parsed.labs)) {
        const canonical = normalizeLabKey(k);
        if (!canonical) continue;
        labs[canonical] = sanitizeLabEntry(v);
      }
    }
    return {
      version: 1,
      updatedAt: Number.isFinite(Number(parsed.updatedAt)) ? Math.max(0, Math.floor(Number(parsed.updatedAt))) : 0,
      labs
    };
  } catch {
    return emptyLedger();
  }
}

function writeLedger(ledger) {
  const storage = getStorage();
  if (!storage) return false;
  try {
    storage.setItem(SIM_PROGRESS_STORAGE_KEY, JSON.stringify(ledger));
    return true;
  } catch {
    return false;
  }
}

function getBroadcastChannel() {
  if (typeof globalThis === 'undefined' || typeof globalThis.BroadcastChannel !== 'function') {
    return null;
  }
  if (!broadcastChannelInstance) {
    try {
      broadcastChannelInstance = new globalThis.BroadcastChannel(SIM_BROADCAST_CHANNEL);
    } catch {
      return null;
    }
  }
  return broadcastChannelInstance;
}

function postBroadcast(payload) {
  const ch = getBroadcastChannel();
  if (!ch) return false;
  try {
    ch.postMessage(payload);
    return true;
  } catch {
    return false;
  }
}

export function isEmbeddedContext() {
  if (typeof window === 'undefined') return false;
  try {
    if (window.parent && window.parent !== window) {
      return true;
    }
  } catch {
    // Cross-origin frame access throws SecurityError -> definitely embedded
    return true;
  }
  try {
    const params = new URLSearchParams(window.location?.search || '');
    return params.get('embed') === '1';
  } catch {
    return false;
  }
}

function postToParent(payload) {
  if (typeof window === 'undefined' || !isEmbeddedContext()) return false;
  try {
    if (window.parent && typeof window.parent.postMessage === 'function') {
      window.parent.postMessage(payload, '*');
      return true;
    }
  } catch {
    // ignore postMessage errors
  }
  return false;
}

function getAssistedSet(canonicalKey, create = false) {
  let set = assistedAttemptMap.get(canonicalKey);
  if (!set && create) {
    set = new Set();
    assistedAttemptMap.set(canonicalKey, set);
  }
  return set || null;
}

export function markMissionAssisted(labKey, missionId) {
  const key = normalizeLabKey(labKey);
  const id = String(missionId ?? '').trim();
  if (!key || !id) return false;
  getAssistedSet(key, true).add(id);
  return true;
}

export function clearMissionAssisted(labKey, missionId = null) {
  const key = normalizeLabKey(labKey);
  if (!key) return false;
  const set = getAssistedSet(key, false);
  if (!set) return false;
  if (missionId === null || missionId === undefined || missionId === '') {
    set.clear();
    return true;
  }
  return set.delete(String(missionId).trim());
}

export function isMissionAssisted(labKey, missionId) {
  const key = normalizeLabKey(labKey);
  const id = String(missionId ?? '').trim();
  if (!key || !id) return false;
  const set = getAssistedSet(key, false);
  return Boolean(set && set.has(id));
}

export function registerLabMissions(labKey, totalMissions) {
  const key = normalizeLabKey(labKey);
  if (!key) return null;
  const normalizedTotal = Number.isFinite(Number(totalMissions))
    ? Math.max(0, Math.floor(Number(totalMissions)))
    : 0;

  const ledger = readLedger();
  const existed = Boolean(ledger.labs[key]);
  const entry = existed ? sanitizeLabEntry(ledger.labs[key]) : sanitizeLabEntry({ totalMissions: normalizedTotal });
  const totalChanged = entry.totalMissions !== normalizedTotal;
  entry.totalMissions = normalizedTotal;
  ledger.labs[key] = entry;

  if (!existed || totalChanged) {
    const ts = nowMs();
    ledger.updatedAt = ts;
    writeLedger(ledger);
    postBroadcast({
      type: 'gg:sim:register',
      lab: key,
      totalMissions: entry.totalMissions,
      selfCompletedIds: [...entry.selfCompletedIds],
      assistedIds: [...entry.assistedIds],
      timestamp: ts
    });
  }

  return cloneLabEntry(entry);
}

export function recordMissionComplete(labKey, missionId, { solvedBySelf } = {}) {
  const key = normalizeLabKey(labKey);
  const id = String(missionId ?? '').trim();
  if (!key || !id) return null;

  const isSelf = typeof solvedBySelf === 'boolean' ? solvedBySelf : !isMissionAssisted(key, id);
  const ledger = readLedger();
  const entry = ledger.labs[key] ? sanitizeLabEntry(ledger.labs[key]) : sanitizeLabEntry({});
  const ts = nowMs();
  let changed = false;

  if (isSelf) {
    clearMissionAssisted(key, id);
    if (!entry.selfCompletedIds.includes(id)) {
      entry.selfCompletedIds.push(id);
      const assistIdx = entry.assistedIds.indexOf(id);
      if (assistIdx !== -1) {
        entry.assistedIds.splice(assistIdx, 1);
      }
      entry.lastCompletedAt = ts;
      ledger.updatedAt = ts;
      changed = true;
    }
  } else {
    markMissionAssisted(key, id);
    if (!entry.selfCompletedIds.includes(id) && !entry.assistedIds.includes(id)) {
      entry.assistedIds.push(id);
      ledger.updatedAt = ts;
      changed = true;
    }
  }

  ledger.labs[key] = entry;

  if (changed) {
    writeLedger(ledger);
    const payload = {
      type: 'gg:sim:progress',
      lab: key,
      missionId: id,
      solvedBySelf: isSelf,
      totalMissions: entry.totalMissions,
      selfCompletedIds: [...entry.selfCompletedIds],
      assistedIds: [...entry.assistedIds],
      timestamp: ts
    };
    postBroadcast(payload);
    postToParent({
      type: 'gg:sim:progress',
      lab: key,
      missionId: id,
      solvedBySelf: isSelf,
      totalMissions: entry.totalMissions,
      selfCompletedIds: [...entry.selfCompletedIds],
      timestamp: ts
    });
  }

  return cloneLabEntry(entry);
}

export function recordSimInteract(labKey, action = 'interact') {
  const key = normalizeLabKey(labKey);
  if (!key || !isEmbeddedContext()) return false;

  const ts = nowMs();
  const lastTs = lastInteractAtMap.get(key) || 0;
  if (lastTs > 0 && ts - lastTs < INTERACT_THROTTLE_MS) {
    return false;
  }

  lastInteractAtMap.set(key, ts);
  return postToParent({
    type: 'gg:sim:interact',
    lab: key,
    action: String(action || 'interact'),
    timestamp: ts
  });
}

const INTERACT_BUTTON_SELECTOR = 'button, [role="button"], [role="tab"]';
const INTERACT_RUN_RE = /(?:play|pause|run|reset|step|preset|scenario|mode|tab|start|stop|launch|fire|drop|replay|btn)/i;

export function bindSimInteractListeners(labKey, root = (typeof document !== 'undefined' ? document : null)) {
  const key = normalizeLabKey(labKey);
  if (!key || !root || typeof root.addEventListener !== 'function') {
    return () => {};
  }

  let rootMap = boundRoots.get(root);
  if (!rootMap) {
    rootMap = new Map();
    boundRoots.set(root, rootMap);
  }
  if (rootMap.has(key)) {
    return rootMap.get(key);
  }

  const onParam = (e) => {
    const target = e?.target;
    if (!target) return;
    const tag = String(target.tagName || '').toUpperCase();
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') {
      recordSimInteract(key, 'param');
    }
  };

  const onClick = (e) => {
    const target = e?.target;
    if (!target || typeof target.closest !== 'function') return;
    const btn = target.closest(INTERACT_BUTTON_SELECTOR);
    if (!btn) return;
    const token = `${btn.id || ''} ${btn.className || ''} ${btn.getAttribute?.('data-action') || ''} ${btn.getAttribute?.('role') || ''}`;
    if (INTERACT_RUN_RE.test(token)) {
      recordSimInteract(key, 'run');
    }
  };

  root.addEventListener('input', onParam, { passive: true });
  root.addEventListener('change', onParam, { passive: true });
  root.addEventListener('click', onClick, { passive: true });

  const unbind = () => {
    root.removeEventListener('input', onParam);
    root.removeEventListener('change', onParam);
    root.removeEventListener('click', onClick);
    rootMap.delete(key);
  };

  rootMap.set(key, unbind);
  return unbind;
}

export function getSimProgressLedger() {
  return readLedger();
}

export function getLabProgress(labKey) {
  const key = normalizeLabKey(labKey);
  if (!key) return null;
  const ledger = readLedger();
  return ledger.labs[key] ? cloneLabEntry(ledger.labs[key]) : null;
}

export function resetSimGamificationRuntime() {
  assistedAttemptMap.clear();
  lastInteractAtMap.clear();
  if (broadcastChannelInstance) {
    try {
      broadcastChannelInstance.close?.();
    } catch {
      // ignore close errors
    }
    broadcastChannelInstance = null;
  }
}
