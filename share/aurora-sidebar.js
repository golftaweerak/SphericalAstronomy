/**
 * GGieSimulations — Shared Aurora Sidebar & Theme Sync Controller (v2)
 * Zero-Build ES Module — Synced with Physics-and-EarthScience-Quiz
 */

const THEME_KEYS = ['selectedTheme', 'quiz_theme', 'gg_theme'];
const COLOR_MODE_KEYS = ['theme', 'gg_color_mode', 'color-theme'];
const SHOP_THEMES = ['ocean', 'midnight', 'forest', 'sunset', 'berry', 'sakura'];
const QUIZ_HUB_URL = 'https://golftaweerak.github.io/Physics-and-EarthScience-Quiz/';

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
    collapseTab.title = 'พับเก็บแผงควบคุม (Esc)';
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
      if (e.target.closest('input[type="range"]')) return;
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
      if (/GGieSimulations/i.test(rawHref) || rawHref === '../index.html' || rawHref === '../') {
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

const LAB_SWITCHER_CONFIG = [
  {
    id: 'planisphere',
    label: 'แผนที่ดาวหมุน',
    iconSvg: '<svg class="gg-svg-icon gg-anim-globe" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"></circle><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"></polygon></svg>',
    hubHref: '../planisphere/',
    standaloneHref: 'https://golftaweerak.github.io/planisphere/',
    standaloneReady: true
  },
  {
    id: 'spherical',
    label: 'ทรงกลมท้องฟ้า 3 มิติ',
    iconSvg: '<svg class="gg-svg-icon gg-anim-globe" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"></circle><ellipse cx="12" cy="12" rx="9" ry="3.8" transform="rotate(-24 12 12)"></ellipse><path d="M12 3v18"></path></svg>',
    hubHref: '../spherical-astronomy/',
    standaloneHref: 'https://golftaweerak.github.io/SphericalAstronomy/',
    standaloneReady: true
  },
  {
    id: 'stellar',
    label: 'สมบัติของดาวฤกษ์',
    iconSvg: '<svg class="gg-svg-icon gg-anim-star" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4.5"></circle><path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.93 4.93l1.77 1.77M17.3 17.3l1.77 1.77M19.07 4.93l-1.77 1.77M6.7 17.3l-1.77 1.77"></path></svg>',
    hubHref: '../stellar-properties/',
    standaloneHref: 'https://golftaweerak.github.io/stellar-properties/',
    standaloneReady: true
  }
];

function isHubMode() {
  return /\/GGieSimulations(?:\/|$)/i.test(window.location.pathname);
}

function renderLabSwitcher(container, currentLab, sidebar) {
  const isHubContext = isHubMode();
  const sidebarBody = sidebar?.querySelector('.gg-sidebar-body');

  const visibleLabs = LAB_SWITCHER_CONFIG
    .filter((lab) => isHubContext || lab.standaloneReady === true)
    .map((lab) => ({
      ...lab,
      href: isHubContext ? lab.hubHref : (lab.id === currentLab ? './' : lab.standaloneHref)
    }));

  if (!isHubContext && visibleLabs.length < 2) {
    container.innerHTML = '';
    container.hidden = true;
    if (sidebarBody) sidebarBody.style.paddingBottom = '1.35rem';
    return;
  }

  container.hidden = false;
  if (sidebarBody) sidebarBody.style.paddingBottom = '';

  container.innerHTML = `
    <nav aria-label="สลับห้องทดลองเสมือน">
      <details class="gg-tree-category" open>
        <summary class="gg-tree-summary">
          <span class="gg-tree-summary-left">
            <svg class="gg-svg-icon gg-anim-star" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="9"></circle>
              <path d="M12 3a9 9 0 0 0 0 18"></path>
              <path d="M3 12h18"></path>
            </svg>
            <span>ดาราศาสตร์</span>
          </span>
          <span class="gg-tree-summary-right">
            <span class="gg-tree-badge">${visibleLabs.length}</span>
            <span class="gg-tree-chevron" aria-hidden="true">▸</span>
          </span>
        </summary>
        <div class="gg-tree-branch">
          ${visibleLabs.map((lab) => {
            const isActive = lab.id === currentLab;
            return `
              <a class="gg-tree-item${isActive ? ' gg-nav-active' : ''}" href="${lab.href}"${isActive ? ' aria-current="page"' : ''}>
                ${lab.iconSvg}
                <span>${lab.label}</span>
              </a>
            `;
          }).join('')}
        </div>
      </details>

      <a class="gg-quiz-shortcut" href="${QUIZ_HUB_URL}" target="_blank" rel="noopener noreferrer">
        <svg class="gg-svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"></path>
          <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"></path>
        </svg>
        <span>คลังข้อสอบฟิสิกส์ &amp; โลก-อวกาศ</span>
        <span class="gg-ext-arrow" aria-hidden="true">↗</span>
      </a>
    </nav>
  `;
}
