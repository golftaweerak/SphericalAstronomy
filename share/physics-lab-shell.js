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

import { getDefaultPhysicsLayers, releasePhysicsWebGL } from './realworld/physics-lab-core.js?v=10';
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

  const offCtxChange = onWebGLContextChange(() => {
    drawCurrent?.();
  });

  exportPngBtn?.addEventListener('click', () => {
    const sv = getActiveSubView?.(state) || '1A';
    const prefix = labSlug === 'momentum-collisions' ? 'momentum' : 'work-energy';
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

  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  return {
    isCoarsePointer,
    isTouchOrbitAllowed: () => touchOrbitActive,
    applyTouchPolicyToCanvas,
    notifyReady: (sub) => messenger?.notifyReady?.(sub),
    notifyResize: (h) => messenger?.notifyResize?.(h),
    dispose: () => {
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
    document.querySelectorAll('[data-view-mode]').forEach((btn) => {
      const active = btn.getAttribute('data-view-mode') === state.viewMode;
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
    if (res?.fellBackToDiagram && isEmbed) {
      syncTouchScrollPolicy();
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

  // Wire viewMode / FBD / g toggle
  document.querySelectorAll('[data-view-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.getAttribute('data-view-mode') || '3d';
      state.viewMode = next;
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
