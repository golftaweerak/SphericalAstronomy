/**
 * GGieSimulations — Shared Aurora Sidebar & Theme Sync Controller (v2)
 * Zero-Build ES Module — Synced with Physics-and-EarthScience-Quiz
 */

import { QUIZ_HUB_URL, SIM_HUB_URL, resolveSimHubUrl, SIM_CATEGORIES, SIM_CATALOG, findSimByKey, getCategoryById } from './sims-catalog.js?v=13';

const THEME_KEYS = ['selectedTheme', 'quiz_theme', 'gg_theme'];
const COLOR_MODE_KEYS = ['theme', 'gg_color_mode', 'color-theme'];
const SHOP_THEMES = ['ocean', 'midnight', 'forest', 'sunset', 'berry', 'sakura'];

export function isNightVisionSupported() {
  const nvBtn = document.getElementById('nightVisionBtn');
  if (!nvBtn) return false;
  if (nvBtn.hidden || nvBtn.getAttribute('data-disable-night-vision') === 'true') return false;
  return true;
}

function readStoredShopTheme() {
  for (const key of THEME_KEYS) {
    try {
      const raw = localStorage.getItem(key);
      if (raw) {
        const clean = raw.replace(/^theme-/, '').toLowerCase();
        if (SHOP_THEMES.includes(clean)) return clean;
      }
    } catch {
      // ignore storage errors
    }
  }
  for (const stateKey of ['app_gamification_data', 'gamificationState', 'quiz_gamification_state']) {
    try {
      const raw = localStorage.getItem(stateKey);
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      const selected = parsed?.selectedTheme;
      if (typeof selected === 'string') {
        const clean = selected.replace(/^theme-/, '').toLowerCase();
        if (SHOP_THEMES.includes(clean)) return clean;
      }
    } catch {
      // ignore malformed JSON
    }
  }
  return null;
}

function applyColorModeClass(mode) {
  const root = document.documentElement;
  const isDark = mode === 'dark';
  root.setAttribute('data-color-mode', mode);
  root.classList.toggle('dark', isDark);
  if (document.body) {
    document.body.classList.toggle('dark', isDark);
  }
}

export function withInstantThemeSwitch(mutateFn) {
  const root = document.documentElement;
  if (!root) {
    if (typeof mutateFn === 'function') mutateFn();
    return;
  }
  root.classList.add('gg-theme-switching');
  try {
    if (typeof mutateFn === 'function') mutateFn();
  } finally {
    void root.offsetHeight;
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => root.classList.remove('gg-theme-switching'));
      });
    } else {
      root.classList.remove('gg-theme-switching');
    }
  }
}

export function applyExternalThemeSync({ colorMode = null, shopTheme = null } = {}) {
  const root = document.documentElement;
  withInstantThemeSwitch(() => {
    if ((colorMode === 'light' || colorMode === 'dark') && root.getAttribute('data-theme') !== 'night-vision') {
      applyColorModeClass(colorMode);
    }
    if (shopTheme !== null && shopTheme !== undefined) {
      const clean = String(shopTheme).replace(/^theme-/, '').toLowerCase();
      SHOP_THEMES.forEach((t) => root.classList.remove(`theme-${t}`));
      if (SHOP_THEMES.includes(clean)) {
        root.classList.add(`theme-${clean}`);
        root.setAttribute('data-gg-theme', clean);
      } else {
        root.removeAttribute('data-gg-theme');
      }
    }
  });
}

let thaiFontsPreloadStarted = false;
export function preloadThaiCanvasFonts() {
  if (thaiFontsPreloadStarted) return;
  if (typeof document === 'undefined' || !document.fonts?.load) return;
  thaiFontsPreloadStarted = true;
  const specs = [
    '400 12px Sarabun',
    '500 12px Sarabun',
    '600 12px Sarabun',
    '700 12px Sarabun',
    '500 12px Kanit',
    '600 12px Kanit',
    '700 12px Kanit'
  ];
  const loads = specs.map((spec) => document.fonts.load(spec, 'กข').catch(() => null));
  Promise.allSettled([...loads, document.fonts.ready]).then(() => {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('gg-fonts-ready'));
    }
  });
}

export function syncSharedThemeFromStorage() {
  const root = document.documentElement;

  // 1. Check embed mode (?embed=1) & URL theme overrides
  const params = new URLSearchParams(window.location.search);
  const isEmbed = params.get('embed') === '1';
  if (isEmbed) {
    root.classList.add('gg-embed-mode');
  }
  const urlTheme = params.get('theme');
  const urlShop = params.get('shop');

  // 2. If Night-Vision is not supported on this lab, strip only DOM attribute (preserve localStorage for Planisphere)
  if (!isNightVisionSupported() && root.getAttribute('data-theme') === 'night-vision') {
    root.removeAttribute('data-theme');
  }

  // 3. Sync dark/light mode with Physics-and-EarthScience-Quiz ('theme' key primary; URL override wins without mutating storage)
  if (root.getAttribute('data-theme') !== 'night-vision') {
    if (urlTheme === 'light' || urlTheme === 'dark') {
      applyColorModeClass(urlTheme);
    } else {
      let savedMode = null;
      try {
        for (const key of COLOR_MODE_KEYS) {
          const val = localStorage.getItem(key);
          if (val === 'light' || val === 'dark') {
            savedMode = val;
            break;
          }
        }
      } catch {
        // ignore storage errors
      }
      applyColorModeClass(savedMode || 'dark');
    }
  }

  // 4. Sync Quiz shop theme classes (ocean, midnight, forest, sunset, berry, sakura)
  const cleanUrlShop = urlShop ? urlShop.replace(/^theme-/, '').toLowerCase() : null;
  const shopTheme = (cleanUrlShop && SHOP_THEMES.includes(cleanUrlShop)) ? cleanUrlShop : readStoredShopTheme();
  SHOP_THEMES.forEach((t) => root.classList.remove(`theme-${t}`));
  if (shopTheme) {
    root.classList.add(`theme-${shopTheme}`);
    root.setAttribute('data-gg-theme', shopTheme);
  } else {
    root.removeAttribute('data-gg-theme');
  }
}

export function toggleColorMode() {
  const root = document.documentElement;
  let next = 'dark';
  withInstantThemeSwitch(() => {
    if (root.getAttribute('data-theme') === 'night-vision') {
      const nvBtn = document.getElementById('nightVisionBtn');
      if (nvBtn && nvBtn.getAttribute('aria-pressed') === 'true') {
        nvBtn.click();
      } else {
        root.removeAttribute('data-theme');
      }
    }
    const currentlyLight = root.getAttribute('data-color-mode') === 'light' && !root.classList.contains('dark');
    next = currentlyLight ? 'dark' : 'light';
    applyColorModeClass(next);
    try {
      localStorage.setItem('theme', next);
      localStorage.setItem('gg_color_mode', next);
    } catch {
      // ignore storage errors
    }
  });
  return next;
}

let swUpdateGuardBound = false;
export function showSwUpdateToast() {
  if (typeof document === 'undefined' || !document.body) return null;
  let toast = document.getElementById('ggSwUpdateToast');
  if (!toast) {
    toast = document.createElement('div');
    toast.id = 'ggSwUpdateToast';
    toast.className = 'gg-sw-update-toast';
    toast.setAttribute('role', 'status');
    toast.setAttribute('aria-live', 'polite');
    toast.innerHTML =
      '<span class="gg-sw-update-text">มีอัปเดตเวอร์ชันใหม่ • แตะเพื่อรีเฟรช</span>' +
      '<button type="button" id="ggSwReloadBtn" class="gg-sw-reload-btn">รีเฟรช</button>' +
      '<button type="button" id="ggSwDismissBtn" class="gg-sw-dismiss-btn" aria-label="ปิดการแจ้งเตือนอัปเดต">' +
      '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<path d="M18 6 6 18M6 6l12 12"></path></svg></button>';
    document.body.appendChild(toast);
    toast.querySelector('#ggSwReloadBtn')?.addEventListener('click', () => {
      try {
        sessionStorage.setItem(`gg_sw_reloaded:${window.location.pathname}`, String(Date.now()));
      } catch { /* ignore */ }
      window.location.reload();
    });
    toast.querySelector('#ggSwDismissBtn')?.addEventListener('click', () => {
      toast.hidden = true;
    });
  }
  toast.hidden = false;
  return toast;
}

export function initServiceWorkerUpdateGuard() {
  if (swUpdateGuardBound) return;
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  swUpdateGuardBound = true;

  const bootTs = Date.now();
  const hadControllerAtBoot = Boolean(navigator.serviceWorker.controller);
  let userInteracted = false;
  const markInteracted = () => { userInteracted = true; };

  window.addEventListener('pointerdown', markInteracted, { passive: true, once: true });
  window.addEventListener('input', markInteracted, { passive: true, once: true });
  window.addEventListener('keydown', markInteracted, { passive: true, once: true });

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadControllerAtBoot) return;
    const guardKey = `gg_sw_reloaded:${window.location.pathname}`;
    let recentlyReloaded = false;
    try {
      const prevTs = Number(sessionStorage.getItem(guardKey) || 0);
      recentlyReloaded = prevTs > 0 && (Date.now() - prevTs) < 15000;
    } catch { /* ignore */ }

    if ((Date.now() - bootTs) < 3000 && !userInteracted && !recentlyReloaded) {
      try { sessionStorage.setItem(guardKey, String(Date.now())); } catch { /* ignore */ }
      window.location.reload();
    } else {
      showSwUpdateToast();
    }
  });
}

export function initAuroraSidebar({
  sidebarId = 'controlPanel',
  toggleBtnId = 'ggSidebarToggleBtn',
  closeBtnId = 'ggSidebarCloseBtn',
  backdropId = 'ggSidebarBackdrop',
  defaultOpenDesktop = true,
  edgeSwipePx = 24,
  currentLab = ''
} = {}) {
  syncSharedThemeFromStorage();
  preloadThaiCanvasFonts();
  initServiceWorkerUpdateGuard();

  const sidebar = document.getElementById(sidebarId);
  if (!sidebar) return null;

  let backdrop = document.getElementById(backdropId);
  if (!backdrop) {
    backdrop = document.createElement('div');
    backdrop.id = backdropId;
    backdrop.className = 'gg-sidebar-backdrop';
    document.body.appendChild(backdrop);
  }

  const toggleBtn = document.getElementById(toggleBtnId);
  const closeBtn = document.getElementById(closeBtnId);
  const desktopMq = window.matchMedia('(min-width: 1100px) and (min-height: 600px)');
  const isDesktop = () => desktopMq.matches;
  desktopMq.addEventListener?.('change', (e) => {
    if (!e.matches && isOpen()) {
      setOpen(false);
    } else if (e.matches && isOpen()) {
      backdrop.classList.remove('is-visible');
    }
  });

  function setOpen(open, { instant = false } = {}) {
    if (!open && sidebar.contains(document.activeElement)) {
      toggleBtn?.focus();
    }
    if (instant) {
      sidebar.classList.add('gg-no-transition');
    }
    void sidebar.offsetWidth;
    sidebar.classList.toggle('is-open', open);
    sidebar.inert = !open;

    const showBackdrop = open && !isDesktop();
    backdrop.classList.toggle('is-visible', showBackdrop);

    if (toggleBtn) {
      toggleBtn.setAttribute('aria-expanded', String(open));
    }
    document.body.classList.toggle('gg-sidebar-open', open);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('gg-sidebar-change', { detail: { open } }));
      requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
      if (!instant) {
        let settled = false;
        const fireSettle = () => {
          if (settled) return;
          settled = true;
          window.dispatchEvent(new Event('resize'));
        };
        const target = document.querySelector('.gg-workspace-main') || document.querySelector('main') || sidebar;
        target?.addEventListener?.('transitionend', fireSettle, { once: true });
        window.setTimeout(fireSettle, 340);
      }
    }
    if (instant) {
      void sidebar.offsetWidth;
      requestAnimationFrame(() => sidebar.classList.remove('gg-no-transition'));
    }
  }

  // Coalesced ResizeObserver on main workspace prevents CanvasSquish during sidebar slide (Zero-Idle-GPU)
  if (typeof ResizeObserver !== 'undefined') {
    const mainHost = document.querySelector('.gg-workspace-main') || document.querySelector('main');
    if (mainHost) {
      let lastW = Math.round(mainHost.getBoundingClientRect().width);
      let lastH = Math.round(mainHost.getBoundingClientRect().height);
      let roRaf = 0;
      const wsRo = new ResizeObserver((entries) => {
        const cr = entries[0]?.contentRect;
        if (!cr) return;
        const nw = Math.round(cr.width);
        const nh = Math.round(cr.height);
        if (Math.abs(nw - lastW) < 1 && Math.abs(nh - lastH) < 1) return;
        lastW = nw;
        lastH = nh;
        if (roRaf) return;
        roRaf = requestAnimationFrame(() => {
          roRaf = 0;
          window.dispatchEvent(new Event('resize'));
        });
      });
      wsRo.observe(mainHost);
      window.addEventListener('pagehide', () => {
        if (roRaf) { cancelAnimationFrame(roRaf); roRaf = 0; }
        wsRo.disconnect();
      }, { once: true });
    }
  }

  const isOpen = () => sidebar.classList.contains('is-open');
  const toggle = () => setOpen(!isOpen());

  // Inject right-edge circular collapse handle (.gg-collapse-tab) matching Quiz site
  let collapseTab = sidebar.querySelector('.gg-collapse-tab');
  if (!collapseTab) {
    collapseTab = document.createElement('button');
    collapseTab.type = 'button';
    collapseTab.className = 'gg-collapse-tab';
    collapseTab.setAttribute('aria-label', 'พับเก็บแผงควบคุม');
    collapseTab.setAttribute('data-tooltip', 'พับเก็บแผงควบคุม');
    collapseTab.setAttribute('data-tooltip-pos', 'bottom');
    collapseTab.innerHTML = '<span aria-hidden="true">‹</span>';
    sidebar.insertBefore(collapseTab, sidebar.firstChild);
  }
  collapseTab.addEventListener('click', () => setOpen(false));

  toggleBtn?.addEventListener('click', toggle);
  closeBtn?.addEventListener('click', () => setOpen(false));
  backdrop.addEventListener('click', () => setOpen(false));

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && isOpen() && !isDesktop()) {
      setOpen(false);
    }
  });

  // Edge-Only Gesture Guard: swipe open only from left edge 0–24px
  let touchStartX = null;
  let touchStartY = null;
  let trackingMode = null;

  window.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse') return;
    if (!isOpen() && e.clientX <= edgeSwipePx) {
      touchStartX = e.clientX;
      touchStartY = e.clientY;
      trackingMode = 'open';
    } else if (isOpen() && sidebar.contains(e.target)) {
      if (e.target instanceof Element && e.target.closest('input[type="range"]')) return;
      touchStartX = e.clientX;
      touchStartY = e.clientY;
      trackingMode = 'close';
    }
  }, { passive: true });

  window.addEventListener('pointerup', (e) => {
    if (!trackingMode || touchStartX === null) return;
    const dx = e.clientX - touchStartX;
    const dy = Math.abs(e.clientY - touchStartY);

    if (dy < 60) {
      if (trackingMode === 'open' && dx > 48) setOpen(true);
      if (trackingMode === 'close' && dx < -56) setOpen(false);
    }
    touchStartX = null;
    trackingMode = null;
  }, { passive: true });

  // Initial state: open on desktop (unless ?embed=1), closed on mobile (instant to avoid frame-0 left-edge slide clipping)
  const isEmbed = document.documentElement.classList.contains('gg-embed-mode');
  setOpen(isDesktop() && defaultOpenDesktop && !isEmbed, { instant: true });

  // Render Tree-Branch Lab Switcher inside #ggLabSwitcherSlot
  const switcherSlot = document.getElementById('ggLabSwitcherSlot');
  if (switcherSlot) {
    renderLabSwitcher(switcherSlot, currentLab, sidebar);
  }

  // Enable Smart Hybrid Lab-Switch Transition Loader (progress bar + delayed Aurora card)
  initLabTransitionLoader();

  // Central idempotent Fullscreen button (#ggFullscreenBtn) + optional F shortcut
  const fsBtn = document.getElementById('ggFullscreenBtn');
  if (fsBtn && !fsBtn.dataset.ggFsBound) {
    fsBtn.dataset.ggFsBound = '1';
    if (isEmbed || !document.fullscreenEnabled) {
      fsBtn.hidden = true;
    } else {
      const syncFs = () => {
        const active = Boolean(document.fullscreenElement);
        fsBtn.setAttribute('aria-pressed', String(active));
        fsBtn.classList.toggle('is-active', active);
        fsBtn.setAttribute('aria-label', active ? 'ออกจากเต็มจอ' : 'ขยายเต็มจอ');
        fsBtn.title = active ? 'ออกจากเต็มจอ (F)' : 'ขยายเต็มจอ (F)';
      };
      const toggleFs = async () => {
        if (isEmbed || !document.fullscreenEnabled) return;
        try {
          if (document.fullscreenElement) await document.exitFullscreen();
          else await document.documentElement.requestFullscreen();
        } catch { /* ignore rejection */ }
      };
      fsBtn.addEventListener('click', toggleFs);
      document.addEventListener('fullscreenchange', syncFs);
      if (fsBtn.dataset.noKeyF !== 'true') {
        document.addEventListener('keydown', (e) => {
          if (isEmbed || e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.key.toLowerCase() !== 'f') return;
          const tag = e.target?.tagName;
          if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable) return;
          toggleFs();
        });
      }
      syncFs();
    }
  }

  // Update standalone brand return link to Quiz simulations hub (skip when embedded)
  const isHubContext = isHubMode();
  if (!isHubContext && !isEmbed) {
    const hubReturnUrl = resolveSimHubUrl({ isHubContext: false }) || SIM_HUB_URL;
    const brandLinks = document.querySelectorAll('.gg-brand-title[href], .gg-brand-link[href]');
    brandLinks.forEach((brandLink) => {
      const rawHref = (brandLink.getAttribute('href') || '').trim();
      if (
        !rawHref ||
        rawHref === './' ||
        rawHref === '../../index.html' ||
        rawHref === '../index.html' ||
        rawHref === '../' ||
        /GGieSimulations/i.test(rawHref)
      ) {
        brandLink.setAttribute('href', hubReturnUrl);
      }
      if (brandLink.hasAttribute('title')) {
        brandLink.setAttribute('title', 'กลับหน้ารวมห้องปฏิบัติการ');
      }
      if (brandLink.hasAttribute('data-tooltip')) {
        brandLink.setAttribute('data-tooltip', 'กลับหน้ารวมห้องปฏิบัติการ');
      }
    });
  }

  return { setOpen, toggle, isOpen };
}

function isHubMode() {
  const shellLink = document.querySelector('link[href*="aurora-shell.css"]');
  const href = shellLink?.getAttribute('href') || '';
  if (href.startsWith('../')) return true;
  return /\/GGieSimulations(?:\/|$)/i.test(window.location.pathname);
}

function renderLabSwitcher(container, currentLab, sidebar) {
  if (document.documentElement.classList.contains('gg-embed-mode')) {
    container.innerHTML = '';
    container.hidden = true;
    return;
  }

  const isHubContext = isHubMode();
  const hubReturnUrl = resolveSimHubUrl({ isHubContext });
  const sidebarBody = sidebar?.querySelector('.gg-sidebar-body');
  const activeSim = findSimByKey(currentLab);
  const activeCategoryId = activeSim?.category || 'astronomy';

  const categoriesToRender = SIM_CATEGORIES.map((category) => {
    const sims = SIM_CATALOG
      .filter((sim) => sim.category === category.id)
      .filter((sim) => isHubContext || (sim.status === 'live' && Boolean(sim.standaloneUrl)))
      .map((sim) => ({
        ...sim,
        isActive: activeSim ? sim.id === activeSim.id : sim.id === currentLab,
        href: isHubContext
          ? `../../${sim.hubPath}`
          : (sim.id === activeSim?.id || sim.id === currentLab ? './' : sim.standaloneUrl)
      }));
    return { category, sims };
  }).filter((entry) => isHubContext || entry.sims.length > 0);

  const totalVisibleSims = categoriesToRender.reduce((sum, entry) => sum + entry.sims.length, 0);
  if (!isHubContext && totalVisibleSims < 2) {
    container.innerHTML = '';
    container.hidden = true;
    if (sidebarBody) sidebarBody.style.paddingBottom = '1.35rem';
    return;
  }

  container.hidden = false;
  if (sidebarBody) sidebarBody.style.paddingBottom = '';

  const treeHtml = categoriesToRender
    .map(({ category, sims }) => {
      const shouldOpen = category.id === activeCategoryId;
      const itemsHtml = sims.length > 0
        ? sims.map((sim) => `
              <a class="gg-tree-item${sim.isActive ? ' gg-nav-active' : ''}" href="${sim.href}" data-sim-id="${sim.id}" data-sim-category="${sim.category}"${sim.isActive ? ' aria-current="page"' : ''}>
                ${sim.iconSvg}
                <span>${sim.shortTitleTh || sim.titleTh}</span>
              </a>`).join('')
        : `<span class="gg-tree-item gg-tree-item-soon" aria-disabled="true">กำลังพัฒนา • เร็วๆ นี้</span>`;

      return `
        <details class="gg-tree-category"${shouldOpen ? ' open' : ''}>
          <summary class="gg-tree-summary">
            <span class="gg-tree-summary-left">
              ${category.iconSvg}
              <span>${category.nameTh}</span>
            </span>
            <span class="gg-tree-summary-right">
              <span class="gg-tree-badge">${sims.length}</span>
              <span class="gg-tree-chevron" aria-hidden="true">▸</span>
            </span>
          </summary>
          <div class="gg-tree-branch">
            ${itemsHtml}
          </div>
        </details>
      `;
    })
    .join('');

  container.innerHTML = `
    <nav aria-label="สลับห้องทดลองเสมือน">
      ${treeHtml}

      <a class="gg-quiz-shortcut gg-hub-shortcut" href="${hubReturnUrl}">
        ${HUB_GRID_ICON_SVG}
        <span>หน้ารวมห้องปฏิบัติการ</span>
      </a>

      <a class="gg-quiz-shortcut" href="${QUIZ_HUB_URL}" target="_blank" rel="noopener noreferrer">
        <svg class="gg-svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"></path>
          <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"></path>
        </svg>
        <span>คลังข้อสอบฟิสิกส์ &amp; วิทย์โลก</span>
        <svg class="gg-svg-icon gg-ext-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>
      </a>
    </nav>
  `;
}

// ==========================================================================
// Smart Hybrid Lab-Switch Transition Loader (Top Progress Bar + 120ms Overlay)
// ==========================================================================
const HUB_GRID_ICON_SVG =
  '<svg class="gg-svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1.5"></rect><rect x="14" y="3" width="7" height="7" rx="1.5"></rect><rect x="3" y="14" width="7" height="7" rx="1.5"></rect><rect x="14" y="14" width="7" height="7" rx="1.5"></rect></svg>';

let navLoaderInitialized = false;
let navOverlayTimer = 0;
let navSafetyTimer = 0;
let navProgressEl = null;
let navOverlayEl = null;

function ensureNavLoaderDom() {
  if (!navProgressEl) {
    navProgressEl = document.getElementById('ggNavProgress');
    if (!navProgressEl) {
      navProgressEl = document.createElement('div');
      navProgressEl.id = 'ggNavProgress';
      navProgressEl.className = 'gg-nav-progress';
      navProgressEl.setAttribute('aria-hidden', 'true');
      navProgressEl.innerHTML = '<div class="gg-nav-progress-bar"></div>';
      document.body.appendChild(navProgressEl);
    }
  }
  if (!navOverlayEl) {
    navOverlayEl = document.getElementById('ggNavOverlay');
    if (!navOverlayEl) {
      navOverlayEl = document.createElement('div');
      navOverlayEl.id = 'ggNavOverlay';
      navOverlayEl.className = 'gg-nav-overlay';
      navOverlayEl.setAttribute('role', 'status');
      navOverlayEl.setAttribute('aria-live', 'polite');
      navOverlayEl.setAttribute('aria-atomic', 'true');
      navOverlayEl.innerHTML = `
        <div class="gg-nav-card">
          <div class="gg-nav-spinner-wrap" aria-hidden="true">
            <span class="gg-nav-spinner-ring"></span>
            <span class="gg-nav-icon"></span>
          </div>
          <div class="gg-nav-title"></div>
          <div class="gg-nav-sub"></div>
        </div>
      `;
      document.body.appendChild(navOverlayEl);
    }
  }
}

export function hideLabTransitionLoader() {
  clearTimeout(navOverlayTimer);
  clearTimeout(navSafetyTimer);
  navOverlayTimer = 0;
  navSafetyTimer = 0;
  if (navProgressEl) {
    navProgressEl.classList.remove('is-active');
  }
  if (navOverlayEl) {
    navOverlayEl.classList.remove('is-visible');
  }
}

function resolveNavTargetMeta(link, destUrl) {
  const simId = link.getAttribute('data-sim-id');
  let sim = simId ? findSimByKey(simId) : null;
  if (!sim) {
    sim = SIM_CATALOG.find((entry) => {
      if (entry.hubPath && destUrl.pathname.toLowerCase().includes(entry.hubPath.toLowerCase())) {
        return true;
      }
      if (entry.standaloneUrl) {
        try {
          const sUrl = new URL(entry.standaloneUrl);
          return sUrl.origin === destUrl.origin && destUrl.pathname.startsWith(sUrl.pathname);
        } catch {
          return false;
        }
      }
      return false;
    }) || null;
  }

  const root = document.documentElement;
  const isDark = root.classList.contains('dark') || root.getAttribute('data-color-mode') === 'dark';

  if (sim) {
    const cat = getCategoryById(sim.category);
    const accent = cat ? (isDark ? cat.accentDark : cat.accentLight) : '';
    return {
      accent,
      iconSvg: sim.iconSvg || HUB_GRID_ICON_SVG,
      title: `กำลังเปิด ${sim.shortTitleTh || sim.titleTh}`,
      sub: cat ? `หมวด${cat.nameTh}` : 'ห้องทดลองวิทยาศาสตร์เสมือน'
    };
  }

  return {
    accent: '',
    iconSvg: HUB_GRID_ICON_SVG,
    title: 'กำลังกลับหน้าหลัก',
    sub: 'คลังห้องทดลองวิทยาศาสตร์เสมือน'
  };
}

export function safeStartViewTransition(updateCb) {
  if (typeof document === 'undefined' || typeof document.startViewTransition !== 'function') {
    if (typeof updateCb === 'function') updateCb();
    return null;
  }
  try {
    const vt = document.startViewTransition(() => {
      if (typeof updateCb === 'function') updateCb();
    });
    vt?.ready?.catch?.(() => {});
    vt?.finished?.catch?.(() => {});
    vt?.updateCallbackDone?.catch?.(() => {});
    return vt;
  } catch {
    if (typeof updateCb === 'function') updateCb();
    return null;
  }
}

function silenceViewTransitionEvent(e) {
  const vt = e?.viewTransition;
  if (!vt) return;
  try {
    vt.ready?.catch?.(() => {});
    vt.finished?.catch?.(() => {});
    vt.updateCallbackDone?.catch?.(() => {});
  } catch {
    // ignore invalid state
  }
}

export function initLabTransitionLoader() {
  if (navLoaderInitialized) return;
  navLoaderInitialized = true;

  // Guard Cross-Document (@view-transition) aborted transition promises (Chromium/Edge)
  window.addEventListener('pageswap', silenceViewTransitionEvent);
  window.addEventListener('pagereveal', silenceViewTransitionEvent);
  window.addEventListener('unhandledrejection', (e) => {
    const reason = e?.reason;
    if (
      reason &&
      reason.name === 'InvalidStateError' &&
      /Transition was aborted|view.?transition/i.test(String(reason.message || ''))
    ) {
      e.preventDefault();
    }
  });

  document.addEventListener('click', (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    if (!(e.target instanceof Element)) return;
    const link = e.target.closest('a.gg-tree-item[href], a.lab-card[href], a.gg-brand-link[href]');
    if (!link) return;
    if (link.target === '_blank' || link.hasAttribute('download') || link.getAttribute('aria-current') === 'page') return;

    let destUrl;
    try {
      destUrl = new URL(link.href, window.location.href);
    } catch {
      return;
    }
    if (destUrl.href === window.location.href) return;

    ensureNavLoaderDom();
    hideLabTransitionLoader();

    const meta = resolveNavTargetMeta(link, destUrl);
    if (meta.accent) {
      navProgressEl.style.setProperty('--gg-nav-accent', meta.accent);
      navOverlayEl.style.setProperty('--gg-nav-accent', meta.accent);
    } else {
      navProgressEl.style.removeProperty('--gg-nav-accent');
      navOverlayEl.style.removeProperty('--gg-nav-accent');
    }

    const iconSlot = navOverlayEl.querySelector('.gg-nav-icon');
    const titleSlot = navOverlayEl.querySelector('.gg-nav-title');
    const subSlot = navOverlayEl.querySelector('.gg-nav-sub');
    if (iconSlot) iconSlot.innerHTML = meta.iconSvg;
    if (titleSlot) titleSlot.textContent = meta.title;
    if (subSlot) subSlot.textContent = meta.sub;

    // Stage 1 (0ms): instant category-accent top progress bar
    void navProgressEl.offsetWidth;
    navProgressEl.classList.add('is-active');

    // Stage 2 (120ms smart delay): Aurora glass card only if navigation isn't instant
    navOverlayTimer = setTimeout(() => {
      navOverlayEl?.classList.add('is-visible');
    }, 120);

    // Safety fallback if navigation is aborted/cancelled
    navSafetyTimer = setTimeout(() => {
      hideLabTransitionLoader();
    }, 10000);
  });

  window.addEventListener('pageshow', () => {
    hideLabTransitionLoader();
  });
  window.addEventListener('pagehide', () => {
    clearTimeout(navOverlayTimer);
    clearTimeout(navSafetyTimer);
    navOverlayTimer = 0;
    navSafetyTimer = 0;
  });
}

// ==========================================================================
// Universal Zero-rAF Range Slider Progress Fill (--gg-slider-pct)
// ==========================================================================
function syncOneRangeFill(el) {
  if (!el || el.tagName !== 'INPUT' || el.type !== 'range') return;
  const min = Number(el.min === '' ? 0 : el.min);
  const max = Number(el.max === '' ? 100 : el.max);
  const val = Number(el.value === '' ? min : el.value);
  const pct = Number.isFinite(min) && Number.isFinite(max) && Number.isFinite(val) && max > min
    ? Math.max(0, Math.min(100, ((val - min) / (max - min)) * 100))
    : 0;
  el.style.setProperty('--gg-slider-pct', `${pct.toFixed(1)}%`);
}

let rangeFillHookInstalled = false;
export function syncRangeSliderFills(root = typeof document !== 'undefined' ? document : null) {
  if (!root || typeof root.querySelectorAll !== 'function') return;
  if (typeof document !== 'undefined' && !rangeFillHookInstalled) {
    rangeFillHookInstalled = true;
    const onEv = (e) => {
      if (e.target && e.target.tagName === 'INPUT' && e.target.type === 'range') {
        syncOneRangeFill(e.target);
      }
    };
    document.addEventListener('input', onEv, true);
    document.addEventListener('change', onEv, true);
    // Sync programmatic slider.value = ... updates without rAF polling
    const hookKey = Symbol.for('ggRangeFillHook');
    if (typeof HTMLInputElement !== 'undefined' && !HTMLInputElement.prototype[hookKey]) {
      const desc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
      if (desc && desc.get && desc.set) {
        Object.defineProperty(HTMLInputElement.prototype, hookKey, { value: true, configurable: false });
        Object.defineProperty(HTMLInputElement.prototype, 'value', {
          configurable: true,
          enumerable: desc.enumerable,
          get() { return desc.get.call(this); },
          set(v) {
            desc.set.call(this, v);
            if (this.type === 'range') syncOneRangeFill(this);
          }
        });
      }
    }
  }
  root.querySelectorAll('input[type="range"]').forEach(syncOneRangeFill);
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => syncRangeSliderFills(document), { once: true });
  } else {
    syncRangeSliderFills(document);
  }
}
