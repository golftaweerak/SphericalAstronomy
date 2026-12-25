/**
 * GGieSimulations — Shared Aurora Sidebar & Theme Sync Controller (v2)
 * Zero-Build ES Module — Synced with Physics-and-EarthScience-Quiz
 */

import { QUIZ_HUB_URL, SIM_CATEGORIES, SIM_CATALOG, findSimByKey } from './sims-catalog.js?v=9';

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
  for (const stateKey of ['gamificationState', 'quiz_gamification_state']) {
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

export function syncSharedThemeFromStorage() {
  const root = document.documentElement;

  // 1. Check embed mode (?embed=1)
  const params = new URLSearchParams(window.location.search);
  if (params.get('embed') === '1') {
    root.classList.add('gg-embed-mode');
  }

  // 2. If Night-Vision is not supported on this lab, strip only DOM attribute (preserve localStorage for Planisphere)
  if (!isNightVisionSupported() && root.getAttribute('data-theme') === 'night-vision') {
    root.removeAttribute('data-theme');
  }

  // 3. Sync dark/light mode with Physics-and-EarthScience-Quiz ('theme' key primary)
  if (root.getAttribute('data-theme') !== 'night-vision') {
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

  // 4. Sync Quiz shop theme classes (ocean, midnight, forest, sunset, berry, sakura)
  const shopTheme = readStoredShopTheme();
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
  if (root.getAttribute('data-theme') === 'night-vision') {
    const nvBtn = document.getElementById('nightVisionBtn');
    if (nvBtn && nvBtn.getAttribute('aria-pressed') === 'true') {
      nvBtn.click();
    } else {
      root.removeAttribute('data-theme');
    }
  }
  const currentlyLight = root.getAttribute('data-color-mode') === 'light' && !root.classList.contains('dark');
  const next = currentlyLight ? 'dark' : 'light';
  applyColorModeClass(next);
  try {
    localStorage.setItem('theme', next);
    localStorage.setItem('gg_color_mode', next);
  } catch {
    // ignore storage errors
  }
  return next;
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

  function setOpen(open) {
    if (!open && sidebar.contains(document.activeElement)) {
      toggleBtn?.focus();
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
    collapseTab.title = 'พับเก็บแผงควบคุม';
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

  // Initial state: open on desktop (unless ?embed=1), closed on mobile
  const isEmbed = document.documentElement.classList.contains('gg-embed-mode');
  setOpen(isDesktop() && defaultOpenDesktop && !isEmbed);

  // Render Tree-Branch Lab Switcher inside #ggLabSwitcherSlot
  const switcherSlot = document.getElementById('ggLabSwitcherSlot');
  if (switcherSlot) {
    renderLabSwitcher(switcherSlot, currentLab, sidebar);
  }

  // Prevent standalone brand link from pointing to Hub or showing misleading tooltip
  const isHubContext = isHubMode();
  if (!isHubContext) {
    const brandLink = document.querySelector('.gg-brand-title[href]');
    if (brandLink) {
      const rawHref = brandLink.getAttribute('href') || '';
      if (/GGieSimulations/i.test(rawHref) || rawHref === '../../index.html' || rawHref === '../index.html' || rawHref === '../') {
        brandLink.setAttribute('href', './');
      }
      const rawTitle = brandLink.getAttribute('title') || '';
      if (/กลับหน้ารวมห้องทดลอง/.test(rawTitle)) {
        brandLink.removeAttribute('title');
      }
    }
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
  const isHubContext = isHubMode();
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
              <a class="gg-tree-item${sim.isActive ? ' gg-nav-active' : ''}" href="${sim.href}"${sim.isActive ? ' aria-current="page"' : ''}>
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

      <a class="gg-quiz-shortcut" href="${QUIZ_HUB_URL}" target="_blank" rel="noopener noreferrer">
        <svg class="gg-svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"></path>
          <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"></path>
        </svg>
        <span>คลังข้อสอบฟิสิกส์ &amp; โลก-อวกาศ</span>
        <svg class="gg-svg-icon gg-ext-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>
      </a>
    </nav>
  `;
}
