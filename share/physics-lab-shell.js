/**
 * GGieSimulations — Shared Physics Lab Shell (Clean Adapter)
 * Extracts ONLY true shared lab mechanics across all physics 3D labs:
 *   - Theme / Night-Vision hygiene + Aurora Sidebar + Quiz postMessage bridge
 *   - URL deep-link parsing (?embed=1, ?sub=, ?view=, ?fbd=, ?g=, ?lock=, ...)
 *   - Default g=9.8 standalone / g=10 embed + Display Popover g toggle
 *   - Default viewMode='diagram' in ?embed=1 (0 WebGL contexts on initial load)
 *   - 3D | Diagram | Compare compositor + pane-scoped orbit/wheel + WebGL Auto-Fallback
 *   - Mobile scroll-safe touch-action: pan-y in embedded diagram & coarse-pointer 3D gate
 *   - Strict On-Demand rAF + visibilitychange + pagehide disposal + pageshow bfcache redraw
 *   - Clean White 2x Diagram PNG Export + Teacher Copy Quiz Link (#btnCopyQuizLink)
 *   - Split 50:50 guard, Display popover + Escape, Guide dialog, Mini-Chart collapse, SW registration
 */

import { getDefaultPhysicsLayers, releasePhysicsWebGL, isPhysicsWebGLUnavailable } from './realworld/physics-lab-core.js?v=10';
import { isWebGLContextLost, onWebGLContextChange } from './realworld/diorama-core.js?v=10';
import { exportDiagramPng } from './realworld/tikz-diagram-core.js?v=10';
import { G_DEFAULT, G_STORAGE_KEY, clampNum } from './realworld/physics-solvers.js?v=10';
import {
  parseSimBridgeParams,
  serializeModeParams,
  buildQuizEmbedUrl,
  buildQuizSnippet,
  stripEmbedParam,
  copyTextToClipboard,
  initBridgeMessenger
} from './sim-bridge.js?v=10';
import { applyExternalThemeSync } from './aurora-sidebar.js?v=10';

export const WEBGL_FALLBACK_MESSAGE_TH = 'โหมด 2 มิติอัตโนมัติ (อุปกรณ์ไม่รองรับ WebGL)';
export const DIAGRAM_2D_HINT_TH = 'โหมด Diagram 2 มิติ • เปิด FBD เพื่อดูเวกเตอร์แรงและสมการ';

export function syncCameraHintTip({
  state,
  fellBack = false,
  doc = typeof document !== 'undefined' ? document : null
} = {}) {
  if (!doc) return;
  const spans = doc.querySelectorAll('.pl-first-tip > span');
  const is2D = Boolean(
    state?.viewMode === 'diagram'
    || fellBack
    || isPhysicsWebGLUnavailable()
    || doc.documentElement.classList.contains('gg-embed-mode')
  );
  doc.body?.classList?.toggle('is-2d-mode', is2D);
  doc.body?.setAttribute?.('data-view-mode', state?.viewMode || (is2D ? 'diagram' : '3d'));
  if (fellBack || isPhysicsWebGLUnavailable()) {
    doc.documentElement?.setAttribute?.('data-webgl-fallback', 'true');
  }
  (doc.querySelectorAll?.('[data-webgl-only], [id^="btnResetCam"]') || []).forEach((btn) => {
    btn.hidden = is2D;
  });
  spans.forEach((span) => {
    if (!span.dataset.tip3d) span.dataset.tip3d = span.textContent || '';
    if (is2D && span.dataset.tip3d.includes('3 มิติ')) {
      span.textContent = DIAGRAM_2D_HINT_TH;
    } else if (!is2D && span.dataset.tip3d) {
      span.textContent = span.dataset.tip3d;
    }
  });
}

/**
 * Syncs [data-view-mode] buttons and status banner when WebGL2 is unavailable or lost.
 * Forces viewMode='diagram', highlights Diagram, and disables '3d' & 'compare'.
 */
export function syncWebGLFallbackUi({
  state,
  fellBack = false,
  syncViewModeUi,
  onAutoSwitch,
  noticeHost = null,
  doc = typeof document !== 'undefined' ? document : null
} = {}) {
  const unavailable = Boolean(fellBack || isPhysicsWebGLUnavailable());
  if (!unavailable) return false;

  const changedMode = Boolean(state && state.viewMode !== 'diagram');
  if (state && state.viewMode !== 'diagram') {
    state.viewMode = 'diagram';
  }

  if (doc) {
    doc.documentElement?.setAttribute?.('data-webgl-fallback', 'true');
    doc.body?.setAttribute?.('data-view-mode', 'diagram');
    doc.querySelectorAll('[data-view-mode]').forEach((btn) => {
      const mode = btn.getAttribute('data-view-mode');
      if (mode === '3d' || mode === 'compare') {
        btn.disabled = true;
        btn.setAttribute('aria-disabled', 'true');
        btn.classList.remove('is-active');
        btn.setAttribute('aria-pressed', 'false');
      } else if (mode === 'diagram') {
        btn.disabled = false;
        btn.removeAttribute('aria-disabled');
        btn.classList.add('is-active');
        btn.setAttribute('aria-pressed', 'true');
      }
    });

    const host = noticeHost || doc.querySelector('.pl-stage-panel') || doc.body;
    if (host) {
      let notice = doc.getElementById('plWebglFallbackNotice');
      if (!notice) {
        notice = doc.createElement('div');
        notice.id = 'plWebglFallbackNotice';
        notice.className = 'pl-webgl-fallback-notice';
        notice.setAttribute('role', 'status');
        notice.setAttribute('aria-live', 'polite');
        host.appendChild(notice);
      }
      notice.textContent = WEBGL_FALLBACK_MESSAGE_TH;
      notice.hidden = false;
    }
  }

  if (changedMode) {
    syncViewModeUi?.();
    onAutoSwitch?.();
  }
  syncCameraHintTip({ state, fellBack: unavailable, doc });
  return true;
}

/**
 * Shared modular controller adopted by both work-and-energy & momentum-collisions.
 * Centralizes g toggle, Clean White PNG export, subview-aware Copy Quiz Link,
 * postMessage bridge (with bfcache re-bind), WebGL context-loss auto-redraw,
 * embed touch-orbit policy, rAF-coalesced resize, pagehide/pageshow, and SW registration.
 */
export function attachSharedLabControls({
  labSlug,
  standaloneUrl = '',
  state,
  bridgeSchema,
  isEmbed = false,
  ids = {},
  getActiveSubView,
  renderDiagram2D,
  setPlaying,
  syncViewModeUi,
  syncGravityUi,
  syncTouchPolicy,
  updateHud,
  drawCurrent,
  invalidateMetrics,
  onResize,
  syncThemeMetaFn = syncThemeMeta,
  dispose3D
}) {
  const isCoarsePointer = typeof window.matchMedia === 'function'
    && window.matchMedia('(pointer: coarse)').matches;
  let touchOrbitActive = !(isEmbed && isCoarsePointer);

  const exportPngBtn = document.getElementById(ids.exportPngBtn || 'btnExportDiagramPng');
  const copyQuizBtn = document.getElementById(ids.copyQuizBtn || 'btnCopyQuizLink');
  const embedOpenBtn = ids.embedOpenBtn ? document.getElementById(ids.embedOpenBtn) : null;
  const touchOrbitBtn = ids.touchOrbitBtn ? document.getElementById(ids.touchOrbitBtn) : null;
  const fullscreenBtn = document.getElementById(ids.fullscreenBtn || 'ggFullscreenBtn');

  if (embedOpenBtn) {
    embedOpenBtn.setAttribute('href', stripEmbedParam(window.location.href));
  }

  let messenger = null;
  const bindMessenger = () => {
    messenger?.dispose?.();
    messenger = initBridgeMessenger({
      labSlug,
      onTheme: ({ colorMode, shopTheme }) => {
        applyExternalThemeSync({ colorMode, shopTheme });
        syncThemeMetaFn();
        drawCurrent?.();
      },
      onPause: () => setPlaying?.(false),
      getPreferredHeight: () => (state.viewMode === 'compare' && window.innerWidth < 768 ? 500 : (window.innerWidth <= 480 ? 360 : 440))
    });
  };
  bindMessenger();

  const handleWebGLFallback = (fellBack = false) => syncWebGLFallbackUi({
    state,
    fellBack,
    syncViewModeUi
  });

  const offCtxChange = onWebGLContextChange((ev) => {
    if (ev === 'lost') handleWebGLFallback(true);
    drawCurrent?.();
  });

  exportPngBtn?.addEventListener('click', () => {
    const sv = getActiveSubView?.(state) || '1A';
    const prefix = labSlug === 'momentum-collisions' ? 'momentum' : (labSlug === 'work-and-energy' ? 'work-energy' : (labSlug || 'physics'));
    exportDiagramPng(renderDiagram2D, state, `${prefix}-diagram-${sv}.png`, {
      width: 800, height: 450, scale: 2, printWhite: true, hideHeader: true
    });
  });

  document.querySelectorAll('[data-gravity-opt]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const gVal = Number(btn.getAttribute('data-gravity-opt'));
      if (!Number.isFinite(gVal)) return;
      state.g = clampNum(gVal, 1, 25, G_DEFAULT);
      if (!isEmbed) {
        try { localStorage.setItem(G_STORAGE_KEY, String(state.g)); } catch { /* ignore */ }
      }
      syncGravityUi?.();
      updateHud?.();
      drawCurrent?.();
    });
  });

  touchOrbitBtn?.addEventListener('click', () => {
    touchOrbitActive = !touchOrbitActive;
    syncTouchPolicy?.();
  });

  copyQuizBtn?.addEventListener('click', async (e) => {
    const sv = getActiveSubView?.(state) || '1A';
    const modeParams = serializeModeParams(state, sv, bridgeSchema);
    const url = buildQuizEmbedUrl({
      standaloneUrl,
      locationLike: window.location,
      sub: sv,
      view: state.viewMode,
      fbd: Boolean(state.showFBD),
      g: state.g,
      modeParams,
      includeEmbed: true
    });
    const text = e.shiftKey ? buildQuizSnippet({ labSlug, url, caption: '' }) : url;
    const ok = await copyTextToClipboard(text);
    const orig = copyQuizBtn.dataset.origLabel || copyQuizBtn.textContent;
    copyQuizBtn.dataset.origLabel = orig;
    copyQuizBtn.textContent = ok
      ? (e.shiftKey ? 'คัดลอกโค้ดแล้ว' : 'คัดลอกลิงก์แล้ว')
      : 'คัดลอกไม่สำเร็จ';
    setTimeout(() => { copyQuizBtn.textContent = orig; }, 1800);
  });

  const applyTouchPolicyToCanvas = (canvas, activeDragMode = null) => {
    if (!canvas) return;
    const isScrubbing = activeDragMode === 'scrub' || activeDragMode === 'aim';
    const diagSafe = isEmbed && state.viewMode === 'diagram' && !isScrubbing;
    const orbitLocked = isEmbed && isCoarsePointer && state.viewMode !== 'diagram' && !touchOrbitActive && !isScrubbing;
    canvas.style.touchAction = (diagSafe || orbitLocked) ? 'pan-y' : 'none';
    document.documentElement.classList.toggle('is-touch-orbit-locked', Boolean(isEmbed && isCoarsePointer && state.viewMode !== 'diagram'));
    if (touchOrbitBtn) {
      touchOrbitBtn.textContent = touchOrbitActive ? 'ปลดล็อกเลื่อนหน้า' : 'แตะเพื่อหมุน 3 มิติ';
      touchOrbitBtn.setAttribute('aria-pressed', String(touchOrbitActive));
    }
  };

  let resizeRafId = 0;
  window.addEventListener('resize', () => {
    if (resizeRafId) return;
    resizeRafId = requestAnimationFrame(() => {
      resizeRafId = 0;
      invalidateMetrics?.();
      onResize?.();
      syncTouchPolicy?.();
      drawCurrent?.();
    });
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && state.playing) setPlaying?.(false);
  });

  window.addEventListener('pagehide', () => {
    setPlaying?.(false);
    messenger?.dispose?.();
    dispose3D?.();
    releasePhysicsWebGL();
  });

  window.addEventListener('pageshow', (e) => {
    if (e.persisted) {
      bindMessenger();
      invalidateMetrics?.();
      syncThemeMetaFn();
      drawCurrent?.();
    }
  });

  // Fullscreen toggle (button + keyboard shortcut F; hidden in embed mode)
  const syncFullscreenUi = () => {
    if (!fullscreenBtn) return;
    const active = Boolean(document.fullscreenElement);
    fullscreenBtn.setAttribute('aria-pressed', String(active));
    fullscreenBtn.classList.toggle('is-active', active);
    fullscreenBtn.setAttribute('aria-label', active ? 'ออกจากเต็มจอ' : 'ขยายเต็มจอ');
    fullscreenBtn.title = active ? 'ออกจากเต็มจอ (F)' : 'ขยายเต็มจอ (F)';
  };
  const toggleFullscreen = async () => {
    if (isEmbed || !document.fullscreenEnabled) return;
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch { /* ignore user/browser rejection */ }
  };
  const bindOwnFullscreen = Boolean(fullscreenBtn && !fullscreenBtn.dataset.ggFsBound);
  if (fullscreenBtn) {
    if (isEmbed || !document.fullscreenEnabled) {
      fullscreenBtn.hidden = true;
    } else if (bindOwnFullscreen) {
      fullscreenBtn.dataset.ggFsBound = '1';
      fullscreenBtn.addEventListener('click', toggleFullscreen);
      syncFullscreenUi();
    }
  }
  const onFullscreenChange = () => {
    syncFullscreenUi();
    invalidateMetrics?.();
    drawCurrent?.();
  };
  const onFullscreenKey = (e) => {
    if (isEmbed || e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.key.toLowerCase() !== 'f') return;
    const tag = e.target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable) return;
    toggleFullscreen();
  };
  document.addEventListener('fullscreenchange', onFullscreenChange);
  if (bindOwnFullscreen) document.addEventListener('keydown', onFullscreenKey);

  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  return {
    isCoarsePointer,
    isTouchOrbitAllowed: () => touchOrbitActive,
    applyTouchPolicyToCanvas,
    handleWebGLFallback,
    notifyReady: (sub) => messenger?.notifyReady?.(sub),
    notifyResize: (h) => messenger?.notifyResize?.(h),
    dispose: () => {
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      document.removeEventListener('keydown', onFullscreenKey);
      offCtxChange?.();
      messenger?.dispose?.();
    }
  };
}

export function isDarkMode() {
  const root = document.documentElement;
  return root.classList.contains('dark') || root.getAttribute('data-color-mode') === 'dark';
}

export function syncThemeMeta() {
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', isDarkMode() ? '#060b19' : '#eef2f9');
}

export function createPhysicsLabShell({
  labSlug,
  standaloneUrl = '',
  defaultState,
  defaultCams,
  speeds = [0.25, 0.5, 1, 2],
  tipKey,
  bridgeSchema,
  ids,
  selectors = {},
  initAuroraSidebar,
  toggleColorMode,
  hooks
}) {
  if (document.documentElement.getAttribute('data-theme') === 'night-vision') {
    document.documentElement.removeAttribute('data-theme');
  }

  const state = structuredClone(defaultState);
  Object.assign(state.layers, getDefaultPhysicsLayers(window.innerWidth, window.innerHeight, defaultState.layers || {}));

  const parsedBridge = parseSimBridgeParams(window.location.search, {
    ...bridgeSchema,
    speeds
  });
  const isEmbed = parsedBridge.isEmbed;
  if (parsedBridge.meta.preset && typeof hooks.applyPresetById === 'function') {
    hooks.applyPresetById(parsedBridge.meta.preset, state);
  }
  Object.assign(state, parsedBridge.patch);
  if (parsedBridge.meta.mechOverride !== null) {
    state.layers.showMechBar = parsedBridge.meta.mechOverride;
  }

  const cams = defaultCams();
  const isCoarsePointer = typeof window.matchMedia === 'function'
    && window.matchMedia('(pointer: coarse)').matches;
  let touchOrbitActive = !(isEmbed && isCoarsePointer);

  initAuroraSidebar?.({
    sidebarId: 'controlSidebar',
    toggleBtnId: 'ggSidebarToggleBtn',
    closeBtnId: 'ggSidebarCloseBtn',
    defaultOpenDesktop: !isEmbed,
    currentLab: labSlug
  });
  if (parsedBridge.meta.theme || parsedBridge.meta.shop) {
    applyExternalThemeSync({ colorMode: parsedBridge.meta.theme, shopTheme: parsedBridge.meta.shop });
  }
  syncThemeMeta();

  if (parsedBridge.meta.lock && ids.subViewBar) {
    const svb = document.getElementById(ids.subViewBar);
    if (svb) svb.hidden = true;
  }

  const canvas = document.getElementById(ids.canvas);
  const ctx = canvas?.getContext('2d');
  const displayPop = document.getElementById(ids.displayPopover);
  const displayBtn = document.getElementById(ids.displayBtn);
  const splitBtn = document.getElementById(ids.splitBtn);
  const playBtn = document.getElementById(ids.playBtn);
  const speedBtn = document.getElementById(ids.speedBtn);
  const fbdBtn = document.getElementById(ids.fbdBtn);
  const exportPngBtn = document.getElementById(ids.exportPngBtn || 'btnExportDiagramPng');
  const copyQuizBtn = document.getElementById(ids.copyQuizBtn || 'btnCopyQuizLink');
  const embedOpenBtn = document.getElementById(ids.embedOpenBtn);
  const touchOrbitBtn = document.getElementById(ids.touchOrbitBtn);
  const tipEl = ids.tip ? document.getElementById(ids.tip) : null;
  const miniCollapseBtn = ids.miniCollapseBtn ? document.getElementById(ids.miniCollapseBtn) : null;

  if (embedOpenBtn) {
    embedOpenBtn.setAttribute('href', stripEmbedParam(window.location.href));
  }

  let canvasMetrics = { w: 0, h: 0, dpr: 1, topSafe: 54, bottomSafe: 64 };
  let last3dPaneRect = null;
  let rafId = 0;
  let lastFrameTs = 0;
  let lastHudSyncTs = 0;
  let resizeRafId = 0;
  let dragMode = null;
  let lastX = 0;
  let lastY = 0;

  const invalidateMetrics = () => { canvasMetrics.w = 0; };
  const ensureMetrics = () => {
    if (!canvas || !ctx) return null;
    if (canvasMetrics.w > 0 && canvasMetrics.h > 0) return canvasMetrics;
    const r = canvas.getBoundingClientRect();
    const w = Math.max(240, Math.round(r.width || window.innerWidth));
    const h = Math.max(200, Math.round(r.height || window.innerHeight));
    const dprCap = isEmbed ? 1.5 : 2;
    const dpr = Math.max(1, Math.min(dprCap, window.devicePixelRatio || 1));
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const topEl = document.querySelector('.pl-stage-top');
    const topH = topEl ? Math.round(topEl.getBoundingClientRect().height + 14) : 54;
    const topSafe = Math.max(48, topH);
    const dockEl = ids.controlDock ? document.getElementById(ids.controlDock) : null;
    const panelStageEl = ids.panelStage ? document.getElementById(ids.panelStage) : null;
    const dockTop = dockEl ? dockEl.getBoundingClientRect().top : window.innerHeight - 58;
    const stageBot = panelStageEl ? panelStageEl.getBoundingClientRect().bottom : window.innerHeight;
    const bottomSafe = Math.max(58, Math.round(stageBot - dockTop) + 8);
    canvasMetrics = { w, h, dpr, topSafe, bottomSafe };
    return canvasMetrics;
  };

  const syncTouchScrollPolicy = () => {
    if (!canvas) return;
    const diagScrollSafe = isEmbed && state.viewMode === 'diagram' && dragMode !== 'scrub' && dragMode !== 'aim';
    const threeDLocked = isEmbed && isCoarsePointer && state.viewMode !== 'diagram' && !touchOrbitActive;
    canvas.style.touchAction = (diagScrollSafe || threeDLocked) ? 'pan-y' : 'none';
    document.documentElement.classList.toggle('is-touch-orbit-locked', Boolean(isEmbed && isCoarsePointer && state.viewMode !== 'diagram'));
    if (touchOrbitBtn) {
      touchOrbitBtn.textContent = touchOrbitActive ? 'ปลดล็อกเลื่อนหน้า' : 'แตะเพื่อหมุน 3 มิติ';
      touchOrbitBtn.setAttribute('aria-pressed', String(touchOrbitActive));
    }
  };

  const syncGravityUi = () => {
    const gVal = Number(state.g);
    document.querySelectorAll('[data-gravity-opt]').forEach((btn) => {
      const opt = Number(btn.getAttribute('data-gravity-opt'));
      const active = Math.abs(gVal - opt) < 0.02;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
  };

  const setGravity = (val, { persist = !isEmbed } = {}) => {
    state.g = clampNum(val, 1, 25, 9.8);
    if (persist) {
      try { localStorage.setItem(G_STORAGE_KEY, String(state.g)); } catch { /* ignore */ }
    }
    syncGravityUi();
    hooks.onGravityChange?.(state.g);
    hooks.updateHud?.(state);
    drawCurrent();
  };

  const syncViewModeUi = () => {
    const webglDown = isPhysicsWebGLUnavailable();
    document.querySelectorAll('[data-view-mode]').forEach((btn) => {
      const mode = btn.getAttribute('data-view-mode');
      const isDisabled = webglDown && (mode === '3d' || mode === 'compare');
      if (isDisabled) {
        btn.disabled = true;
        btn.setAttribute('aria-disabled', 'true');
      }
      const active = !isDisabled && mode === state.viewMode;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
    if (fbdBtn) {
      fbdBtn.classList.toggle('is-active', Boolean(state.showFBD));
      fbdBtn.setAttribute('aria-pressed', String(Boolean(state.showFBD)));
    }
    ['chkShowFbd', 'popShowFbd'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.checked = Boolean(state.showFBD);
    });
    if (exportPngBtn) exportPngBtn.hidden = state.viewMode === '3d';
    syncTouchScrollPolicy();
    syncCameraHintTip({ state });
  };

  const setPlaying = (val) => {
    state.playing = Boolean(val);
    if (playBtn) {
      playBtn.setAttribute('aria-pressed', String(state.playing));
      playBtn.setAttribute('aria-label', state.playing ? 'หยุดชั่วคราว' : 'เล่นการจำลอง');
      playBtn.classList.toggle('is-playing', state.playing);
    }
    if (state.playing) {
      lastFrameTs = 0;
      if (!rafId) rafId = requestAnimationFrame(tick);
    } else if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  };

  const messenger = initBridgeMessenger({
    labSlug,
    onTheme: ({ colorMode, shopTheme }) => {
      applyExternalThemeSync({ colorMode, shopTheme });
      syncThemeMeta();
      drawCurrent();
    },
    onPause: () => setPlaying(false),
    getPreferredHeight: () => (state.viewMode === 'compare' && window.innerWidth < 768 ? 500 : (window.innerWidth <= 480 ? 360 : 440))
  });

  const drawCurrent = () => {
    if (typeof hooks.onBeforeDraw === 'function' && hooks.onBeforeDraw(state, { isDark: isDarkMode() }) === false) {
      last3dPaneRect = null;
      return;
    }
    const m = ensureMetrics();
    if (!m || !ctx) return;
    ctx.setTransform(m.dpr, 0, 0, m.dpr, 0, 0);
    ctx.clearRect(0, 0, m.w, m.h);
    const cam = cams[state.activeMode] || cams.mode1;
    const isDark = isDarkMode();
    const res = hooks.renderStage(ctx, m, state, cam, {
      isDark,
      isEmbed,
      webglLost: isWebGLContextLost()
    });
    last3dPaneRect = res?.last3dPaneRect || null;
    if (res?.fellBackToDiagram || isPhysicsWebGLUnavailable()) {
      syncWebGLFallbackUi({ state, fellBack: Boolean(res?.fellBackToDiagram), syncViewModeUi });
      if (isEmbed) syncTouchScrollPolicy();
    }
    hooks.renderMiniChart?.(state, { isDark });
  };

  const tick = (ts) => {
    rafId = 0;
    if (!state.playing || document.hidden) return;
    if (!lastFrameTs) lastFrameTs = ts;
    const dtRaw = Math.min(0.05, Math.max(0.001, (ts - lastFrameTs) / 1000));
    lastFrameTs = ts;
    const speed = speeds[state.speedIdx] ?? 1;
    const keepPlaying = hooks.stepSimulation(state, dtRaw * speed, dtRaw, speed);
    if (keepPlaying === false) {
      setPlaying(false);
    }
    if (ts - lastHudSyncTs >= 80 || !state.playing) {
      lastHudSyncTs = ts;
      hooks.updateHud?.(state);
    }
    drawCurrent();
    if (state.playing) rafId = requestAnimationFrame(tick);
  };

  const setSplitMode = (active) => {
    const allowed = window.innerWidth >= 1100;
    state.splitActive = Boolean(active && allowed);
    const splitCls = selectors.splitActiveClass || 'pl-split-active';
    document.body.classList.toggle(splitCls, state.splitActive);
    document.body.classList.toggle('pl-split-active', state.splitActive);
    if (splitBtn) splitBtn.setAttribute('aria-pressed', String(state.splitActive));
    hooks.onSplitChange?.(state.splitActive);
    invalidateMetrics();
    drawCurrent();
  };

  syncCameraHintTip({ state });

  // Wire viewMode / FBD / g toggle
  document.querySelectorAll('[data-view-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (btn.disabled || btn.getAttribute('aria-disabled') === 'true') return;
      const next = btn.getAttribute('data-view-mode') || '3d';
      state.viewMode = next;
      syncCameraHintTip({ state });
      if (next === 'compare') {
        if (tipEl) tipEl.hidden = true;
        hooks.onEnterCompare?.(state);
      }
      syncViewModeUi();
      invalidateMetrics();
      drawCurrent();
      if (isEmbed) {
        messenger.notifyResize(next === 'compare' && window.innerWidth < 768 ? 500 : (window.innerWidth <= 480 ? 360 : 440));
      }
    });
  });

  const setFbd = (val) => {
    state.showFBD = Boolean(val);
    syncViewModeUi();
    drawCurrent();
  };
  fbdBtn?.addEventListener('click', () => setFbd(!state.showFBD));
  document.getElementById('chkShowFbd')?.addEventListener('change', (e) => setFbd(e.target.checked));
  document.getElementById('popShowFbd')?.addEventListener('change', (e) => setFbd(e.target.checked));

  document.querySelectorAll('[data-gravity-opt]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const gVal = Number(btn.getAttribute('data-gravity-opt'));
      if (Number.isFinite(gVal)) setGravity(gVal);
    });
  });

  touchOrbitBtn?.addEventListener('click', () => {
    touchOrbitActive = !touchOrbitActive;
    syncTouchScrollPolicy();
  });

  // Clean White 2x Exam Sheet PNG Export
  exportPngBtn?.addEventListener('click', () => {
    const filename = hooks.getExportFilename?.(state) || `${labSlug}-diagram.png`;
    exportDiagramPng(hooks.renderDiagram2D, state, filename, {
      width: 800,
      height: 450,
      scale: 2,
      printWhite: true,
      hideHeader: true
    });
  });

  // Teacher Copy Quiz Embed Link (Shift+Click copies ready-to-paste Quiz JS snippet)
  copyQuizBtn?.addEventListener('click', async (e) => {
    const sub = hooks.getActiveSubView?.(state) || '';
    const modeParams = hooks.getShareableParams?.(state) || {};
    const url = buildQuizEmbedUrl({
      standaloneUrl,
      locationLike: window.location,
      sub,
      view: state.viewMode,
      fbd: state.showFBD,
      g: state.g,
      modeParams,
      includeEmbed: true
    });
    const payload = e.shiftKey
      ? buildQuizSnippet({ labSlug, url, caption: hooks.getSnippetCaption?.(state) || '' })
      : url;
    const ok = await copyTextToClipboard(payload);
    const orig = copyQuizBtn.dataset.origLabel || copyQuizBtn.textContent;
    copyQuizBtn.dataset.origLabel = orig;
    copyQuizBtn.textContent = ok
      ? (e.shiftKey ? 'คัดลอกโค้ดแล้ว' : 'คัดลอกลิงก์แล้ว')
      : 'คัดลอกไม่สำเร็จ';
    setTimeout(() => {
      copyQuizBtn.textContent = orig;
    }, 1800);
  });

  // Play / Speed / Reset / Split / Display Popover / Theme / Guide Dialog
  playBtn?.addEventListener('click', () => setPlaying(!state.playing));
  speedBtn?.addEventListener('click', () => {
    state.speedIdx = (state.speedIdx + 1) % speeds.length;
    if (speedBtn) speedBtn.textContent = `${speeds[state.speedIdx]}×`;
  });
  splitBtn?.addEventListener('click', () => setSplitMode(!state.splitActive));
  if (typeof window.matchMedia === 'function') {
    const mqDesktop = window.matchMedia('(min-width: 1100px)');
    mqDesktop.addEventListener?.('change', (ev) => {
      if (!ev.matches && state.splitActive) setSplitMode(false);
    });
  }

  const setPopOpen = (open) => {
    if (!displayPop) return;
    displayPop.hidden = !open;
    displayBtn?.setAttribute('aria-expanded', String(open));
  };
  displayBtn?.addEventListener('click', () => setPopOpen(Boolean(displayPop?.hidden)));
  if (ids.displayCloseBtn) {
    document.getElementById(ids.displayCloseBtn)?.addEventListener('click', () => setPopOpen(false));
  }
  document.addEventListener('pointerdown', (e) => {
    if (displayPop && !displayPop.hidden && !displayPop.contains(e.target) && !displayBtn?.contains(e.target)) {
      setPopOpen(false);
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (displayPop && !displayPop.hidden) setPopOpen(false);
      else if (state.splitActive) setSplitMode(false);
    }
  });

  document.getElementById('ggColorModeBtn')?.addEventListener('click', () => {
    toggleColorMode?.();
    syncThemeMeta();
    drawCurrent();
  });

  const guideDialog = document.getElementById('guideDialog');
  document.getElementById('openGuideBtn')?.addEventListener('click', () => guideDialog?.showModal?.());
  document.getElementById('closeGuideBtn')?.addEventListener('click', () => guideDialog?.close?.());

  if (state.viewMode === 'compare') {
    if (tipEl) tipEl.hidden = true;
    hooks.onEnterCompare?.(state);
  }
  if (tipEl && tipKey) {
    try {
      if (!isEmbed && state.viewMode !== 'compare' && localStorage.getItem(tipKey) !== '1' && window.innerWidth >= 1100) {
        tipEl.hidden = false;
      }
    } catch { /* ignore */ }
    if (ids.tipCloseBtn) {
      document.getElementById(ids.tipCloseBtn)?.addEventListener('click', () => {
        tipEl.hidden = true;
        try { localStorage.setItem(tipKey, '1'); } catch { /* ignore */ }
      });
    }
  }

  miniCollapseBtn?.addEventListener('click', () => {
    hooks.onToggleMiniCollapse?.();
    drawCurrent();
  });

  // Pane-scoped 1:1 turntable orbit + optional custom drag hook (e.g. 1B scrubber / 3A aim)
  const inRect = (px, py, r) => Boolean(r && px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h);
  canvas?.addEventListener('pointerdown', (e) => {
    const r = canvas.getBoundingClientRect();
    const px = e.clientX - r.left;
    const py = e.clientY - r.top;
    const customHit = hooks.onPointerDown?.(px, py, state, { last3dPaneRect, setPlaying });
    if (customHit) {
      dragMode = customHit;
      syncTouchScrollPolicy();
      canvas.setPointerCapture?.(e.pointerId);
    } else if (touchOrbitActive && inRect(px, py, last3dPaneRect)) {
      dragMode = 'orbit';
      canvas.setPointerCapture?.(e.pointerId);
    } else {
      dragMode = null;
    }
    lastX = e.clientX;
    lastY = e.clientY;
  });
  canvas?.addEventListener('pointermove', (e) => {
    if (!dragMode) return;
    const dx = e.clientX - lastX;
    const dy = e.clientY - lastY;
    lastX = e.clientX;
    lastY = e.clientY;
    if (dragMode !== 'orbit') {
      const r = canvas.getBoundingClientRect();
      hooks.onPointerMove?.(dragMode, e.clientX - r.left, e.clientY - r.top, dx, dy, state);
      drawCurrent();
    } else {
      const cam = cams[state.activeMode] || cams.mode1;
      cam.yawDeg = ((cam.yawDeg - dx * 0.42 + 180) % 360) - 180;
      cam.pitchDeg = clampNum(cam.pitchDeg + dy * 0.34, 6, 78, 18);
      drawCurrent();
    }
  });
  const endDrag = () => {
    if (dragMode && dragMode !== 'orbit') hooks.onPointerUp?.(dragMode, state);
    dragMode = null;
    syncTouchScrollPolicy();
  };
  canvas?.addEventListener('pointerup', endDrag);
  canvas?.addEventListener('pointercancel', endDrag);
  canvas?.addEventListener('wheel', (e) => {
    if (!canvas || !last3dPaneRect || (isEmbed && !touchOrbitActive)) return;
    const r = canvas.getBoundingClientRect();
    if (!inRect(e.clientX - r.left, e.clientY - r.top, last3dPaneRect)) return;
    e.preventDefault();
    const cam = cams[state.activeMode] || cams.mode1;
    cam.zoom = clampNum(cam.zoom * (e.deltaY > 0 ? 0.92 : 1.08), 0.6, 2.0, 1.0);
    drawCurrent();
  }, { passive: false });

  // rAF-coalesced resize + visibilitychange + pagehide/pageshow bfcache
  window.addEventListener('resize', () => {
    if (resizeRafId) return;
    resizeRafId = requestAnimationFrame(() => {
      resizeRafId = 0;
      invalidateMetrics();
      syncTouchScrollPolicy();
      hooks.onResize?.(state);
      drawCurrent();
    });
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && state.playing) setPlaying(false);
  });
  window.addEventListener('pagehide', () => {
    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
    messenger.dispose();
    hooks.dispose3D?.();
    releasePhysicsWebGL();
  });
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) {
      invalidateMetrics();
      syncThemeMeta();
      drawCurrent();
    }
  });

  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  return {
    state,
    cams,
    isEmbed,
    bridgeMeta: parsedBridge.meta,
    canvas,
    ctx,
    ensureMetrics,
    invalidateMetrics,
    drawCurrent,
    setPlaying,
    setGravity,
    setFbd,
    setSplitMode,
    syncViewModeUi,
    syncGravityUi,
    syncTouchScrollPolicy,
    messenger,
    getLast3dPaneRect: () => last3dPaneRect
  };
}

export function canUnlockMissionSolve({ attempts = 0, hintViewed = false } = {}) {
  return Number(attempts) >= 1 || Boolean(hintViewed);
}

/**
 * Shared Golden UX v30 Parity Helper for Physics Labs:
 * - Progressive Disclosure (#chkShowAllParams + .pl-advanced-details badges & auto-expand)
 * - Offline clamped Glossary Tooltip Popover (hover, focus, click-pin, Escape)
 * - Mobile Portrait Half-Screen Bottom Sheet swipe-down-to-close + Charts Sheet trigger
 */
export function initPhysicsGoldenUx({
  storageKey = 'pl_show_all_params_v1',
  glossaryTerms = {},
  sidebarId = 'controlSidebar',
  popoverId,
  showAllId = 'chkShowAllParams',
  chartsSheetBtnId,
  onBeforeOpenSheet
} = {}) {
  const sidebar = document.getElementById(sidebarId);
  const showAllEl = document.getElementById(showAllId);
  const popoverEl = popoverId ? document.getElementById(popoverId) : null;
  const popTitleEl = popoverEl?.querySelector('.pl-term-popover-title') || null;
  const popBodyEl = popoverEl?.querySelector('.pl-term-popover-body') || null;
  const popCloseBtn = popoverEl?.querySelector('.pl-term-popover-close') || null;
  const chartsSheetBtn = chartsSheetBtnId ? document.getElementById(chartsSheetBtnId) : null;

  let showAll = false;
  try {
    showAll = localStorage.getItem(storageKey) === '1';
  } catch { /* ignore */ }

  const applyShowAll = (val) => {
    showAll = Boolean(val);
    if (showAllEl) showAllEl.checked = showAll;
    document.querySelectorAll('.pl-advanced-details').forEach((det) => {
      if (showAll) det.open = true;
      else if (det.dataset.autoExpanded !== '1') det.open = false;
    });
  };
  applyShowAll(showAll);

  showAllEl?.addEventListener('change', () => {
    const next = Boolean(showAllEl.checked);
    try { localStorage.setItem(storageKey, next ? '1' : '0'); } catch { /* ignore */ }
    if (!next) {
      document.querySelectorAll('.pl-advanced-details').forEach((det) => {
        delete det.dataset.autoExpanded;
      });
    }
    applyShowAll(next);
  });

  const syncAdvancedBadges = (countsByGroup = {}) => {
    document.querySelectorAll('.pl-advanced-details[data-adv-group]').forEach((det) => {
      const key = det.getAttribute('data-adv-group');
      const count = Number(countsByGroup[key] || 0);
      const badge = det.querySelector('.pl-adv-badge');
      if (!badge) return;
      if (count > 0) {
        badge.textContent = `• ปรับแล้ว ${count}`;
        badge.hidden = false;
      } else {
        badge.textContent = '';
        badge.hidden = true;
      }
    });
  };

  const expandAdvancedFor = (groupKey) => {
    if (!groupKey) return;
    const det = document.querySelector(`.pl-advanced-details[data-adv-group="${groupKey}"]`);
    if (det) {
      det.dataset.autoExpanded = '1';
      det.open = true;
    }
  };

  // Offline Clamped Term Popover (hover + focus + click-pin + Escape capture)
  let pinnedTerm = null;
  let activeTrigger = null;

  if (popoverEl && popTitleEl) {
    if (!popTitleEl.id) popTitleEl.id = `${popoverId}Title`;
    popoverEl.setAttribute('aria-labelledby', popTitleEl.id);
  }

  const syncAriaExpanded = (triggerEl) => {
    document.querySelectorAll('[data-term]').forEach((el) => {
      el.setAttribute('aria-expanded', String(Boolean(triggerEl && el === triggerEl && popoverEl && !popoverEl.hidden)));
      if (popoverId) el.setAttribute('aria-controls', popoverId);
    });
  };

  const setPinnedStyle = (triggerEl) => {
    document.querySelectorAll('[data-term].is-pinned').forEach((el) => el.classList.remove('is-pinned'));
    if (triggerEl && pinnedTerm) triggerEl.classList.add('is-pinned');
    syncAriaExpanded(triggerEl);
  };

  const closePopover = ({ restoreFocus = false } = {}) => {
    const prev = activeTrigger;
    pinnedTerm = null;
    activeTrigger = null;
    setPinnedStyle(null);
    if (popoverEl) popoverEl.hidden = true;
    syncAriaExpanded(null);
    if (restoreFocus && prev?.focus) prev.focus();
  };

  const positionPopover = (triggerEl) => {
    if (!popoverEl || !triggerEl) return;
    const rect = triggerEl.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const popW = Math.min(320, vw - 20);
    const popH = popoverEl.offsetHeight || 120;
    let left = rect.left;
    if (left + popW > vw - 10) left = vw - popW - 10;
    if (left < 10) left = 10;
    let top = rect.bottom + 8;
    if (top + popH > vh - 10) top = Math.max(10, rect.top - popH - 8);
    popoverEl.style.left = `${Math.round(left)}px`;
    popoverEl.style.top = `${Math.round(top)}px`;
  };

  const showPopoverFor = (triggerEl, { pin = false } = {}) => {
    if (!popoverEl || !triggerEl) return;
    const key = triggerEl.getAttribute('data-term');
    const entry = key ? glossaryTerms[key] : null;
    if (!entry) return;
    if (popTitleEl) popTitleEl.textContent = entry.title || key;
    if (popBodyEl) popBodyEl.textContent = entry.body || '';
    activeTrigger = triggerEl;
    if (pin) pinnedTerm = key;
    popoverEl.hidden = false;
    positionPopover(triggerEl);
    setPinnedStyle(triggerEl);
  };

  if (popoverEl) {
    popCloseBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      closePopover();
    });
    document.addEventListener('pointerover', (e) => {
      if (e.pointerType !== 'mouse' || pinnedTerm) return;
      const trig = e.target.closest?.('[data-term]');
      if (trig) showPopoverFor(trig, { pin: false });
    });
    document.addEventListener('pointerout', (e) => {
      if (e.pointerType !== 'mouse' || pinnedTerm) return;
      const trig = e.target.closest?.('[data-term]');
      if (trig && !popoverEl.contains(e.relatedTarget)) {
        popoverEl.hidden = true;
        activeTrigger = null;
      }
    });
    document.addEventListener('focusin', (e) => {
      if (pinnedTerm) return;
      const trig = e.target.closest?.('[data-term]');
      if (trig) showPopoverFor(trig, { pin: false });
    });
    document.addEventListener('focusout', (e) => {
      if (pinnedTerm) return;
      const trig = e.target.closest?.('[data-term]');
      if (trig && !popoverEl.contains(e.relatedTarget)) {
        popoverEl.hidden = true;
        activeTrigger = null;
      }
    });
    document.addEventListener('click', (e) => {
      const trig = e.target.closest?.('[data-term]');
      if (trig) {
        e.preventDefault();
        e.stopPropagation();
        const key = trig.getAttribute('data-term');
        if (pinnedTerm === key && activeTrigger === trig && !popoverEl.hidden) {
          closePopover();
        } else {
          showPopoverFor(trig, { pin: true });
        }
        return;
      }
      if (!popoverEl.hidden && !popoverEl.contains(e.target)) {
        closePopover();
      }
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !popoverEl.hidden) {
        e.preventDefault();
        e.stopImmediatePropagation();
        closePopover({ restoreFocus: true });
      }
    }, true);

    sidebar?.querySelector('.gg-aurora-surface')?.addEventListener('scroll', () => {
      if (!popoverEl.hidden) closePopover();
    }, { passive: true });
    sidebar?.querySelector('.gg-sidebar-body')?.addEventListener('scroll', () => {
      if (!popoverEl.hidden) closePopover();
    }, { passive: true });
  }

  // Toggle .is-scroll-end fade cue on overflowing mobile tab bar
  const navTabs = document.querySelector('nav.main-tabs.gg-main-tabs');
  if (navTabs) {
    const syncNavFade = () => {
      const atEnd = navTabs.scrollWidth <= navTabs.clientWidth + 4
        || (navTabs.scrollLeft + navTabs.clientWidth) >= (navTabs.scrollWidth - 4);
      navTabs.classList.toggle('is-scroll-end', atEnd);
    };
    navTabs.addEventListener('scroll', syncNavFade, { passive: true });
    window.addEventListener('resize', syncNavFade, { passive: true });
    syncNavFade();
  }

  // Mobile Portrait Bottom Sheet open helper + swipe-down-to-close on header
  const openBottomSheet = () => {
    onBeforeOpenSheet?.();
    if (!sidebar) return;
    if (!sidebar.classList.contains('is-open')) {
      const toggleBtn = document.getElementById('ggSidebarToggleBtn');
      if (toggleBtn) toggleBtn.click();
      else sidebar.classList.add('is-open');
    }
  };

  chartsSheetBtn?.addEventListener('click', () => openBottomSheet());

  const headerEl = sidebar?.querySelector('.gg-sidebar-header');
  if (sidebar && headerEl) {
    let dragging = false;
    let startY = 0;
    let startTs = 0;
    let lastDy = 0;
    const isPortraitSheet = () => window.innerWidth <= 1099 && window.innerHeight >= 541;
    headerEl.addEventListener('pointerdown', (e) => {
      if (!isPortraitSheet() || !sidebar.classList.contains('is-open')) return;
      if (e.target.closest?.('button, a, input, select')) return;
      dragging = true;
      startY = e.clientY;
      startTs = performance.now();
      lastDy = 0;
      sidebar.classList.add('is-dragging');
      headerEl.setPointerCapture?.(e.pointerId);
    });
    headerEl.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const dy = Math.max(0, e.clientY - startY);
      lastDy = dy;
      sidebar.style.setProperty('--pl-sheet-drag-y', `${dy}px`);
    });
    const finishSwipe = () => {
      if (!dragging) return;
      dragging = false;
      sidebar.classList.remove('is-dragging');
      const dt = Math.max(1, performance.now() - startTs);
      const velocity = lastDy / dt;
      sidebar.style.removeProperty('--pl-sheet-drag-y');
      if (lastDy > 64 || (lastDy > 28 && velocity > 0.45)) {
        const closeBtn = document.getElementById('ggSidebarCloseBtn');
        if (closeBtn) closeBtn.click();
        else sidebar.classList.remove('is-open');
      }
    };
    headerEl.addEventListener('pointerup', finishSwipe);
    headerEl.addEventListener('pointercancel', finishSwipe);
  }

  // Re-center 3D stage canvas cleanly when portrait mobile Bottom Sheet opens/closes
  if (sidebar && typeof MutationObserver === 'function') {
    let lastOpen = sidebar.classList.contains('is-open');
    const obs = new MutationObserver(() => {
      const nowOpen = sidebar.classList.contains('is-open');
      if (nowOpen === lastOpen) return;
      lastOpen = nowOpen;
      if (!nowOpen) closePopover();
      if (window.innerWidth <= 1099 && window.innerHeight >= 541) {
        requestAnimationFrame(() => requestAnimationFrame(() => {
          window.dispatchEvent(new Event('resize'));
        }));
      }
    });
    obs.observe(sidebar, { attributes: true, attributeFilter: ['class'] });
  }

  return {
    syncAdvancedBadges,
    expandAdvancedFor,
    openBottomSheet,
    closePopover,
    isShowAllEnabled: () => showAll
  };
}
