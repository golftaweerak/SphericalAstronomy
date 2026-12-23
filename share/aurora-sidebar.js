/**
 * GGieSimulations — Shared Aurora Sidebar & Theme Sync Controller
 * Zero-Build ES Module
 */

const THEME_KEYS = ['selectedTheme', 'quiz_theme', 'gg_theme'];
const COLOR_MODE_KEYS = ['gg_color_mode', 'theme', 'color-theme'];

export function isNightVisionSupported() {
  const nvBtn = document.getElementById('nightVisionBtn');
  if (!nvBtn) return false;
  if (nvBtn.hidden || nvBtn.getAttribute('data-disable-night-vision') === 'true') return false;
  return true;
}

export function syncSharedThemeFromStorage() {
  const root = document.documentElement;

  // 1. เช็กโหมดฝังในเว็บคลังข้อสอบ (?embed=1)
  const params = new URLSearchParams(window.location.search);
  if (params.get('embed') === '1') {
    root.classList.add('gg-embed-mode');
  }

  // 2. หากหน้านั้นไม่รองรับ Night-Vision (เช่น แล็บที่ 2–3) ให้ปลดเฉพาะ attribute บน DOM โดยไม่ลบค่าใน localStorage ของ Planisphere
  if (!isNightVisionSupported() && root.getAttribute('data-theme') === 'night-vision') {
    root.removeAttribute('data-theme');
  }

  // 3. ซิงก์โหมดสว่าง/มืด (ไม่แตะต้องถ้าเปิดโหมดไฟฉายแดง night-vision อยู่บนหน้าที่รองรับ)
  if (root.getAttribute('data-theme') !== 'night-vision') {
    let savedMode = null;
    for (const key of COLOR_MODE_KEYS) {
      const val = localStorage.getItem(key);
      if (val === 'light' || val === 'dark') {
        savedMode = val;
        break;
      }
    }
    root.setAttribute('data-color-mode', savedMode || 'dark');
  }

  // 4. ซิงก์เฉดสีแสง Aurora จากธีมร้านค้าเว็บคลัง (ถ้ามี)
  for (const key of THEME_KEYS) {
    const raw = localStorage.getItem(key);
    if (raw) {
      const clean = raw.replace(/^theme-/, '').toLowerCase();
      if (['sakura', 'forest', 'sunset'].includes(clean)) {
        root.setAttribute('data-gg-theme', clean);
        break;
      }
    }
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
  const next = root.getAttribute('data-color-mode') === 'light' ? 'dark' : 'light';
  root.setAttribute('data-color-mode', next);
  localStorage.setItem('gg_color_mode', next);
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
    // ถ้าย่อเก็บเมนูและโฟกัสยังค้างอยู่ในปุ่มข้างใน ให้ย้ายโฟกัสกลับไปที่ปุ่มเปิดเมนู (แก้คำเตือน Console!)
    if (!open && sidebar.contains(document.activeElement)) {
      toggleBtn?.focus();
    }
    // Force reflow ก่อนสลับคลาสเพื่อให้แอนิเมชันสไลด์ลื่นทุกครั้ง
    void sidebar.offsetWidth;
    sidebar.classList.toggle('is-open', open);
    sidebar.inert = !open;

    // บนมือถือโชว์ฉากหลังมืดเบลอ ส่วนบนคอมให้กดหมุนแผ่นดาวคู่กับเมนูได้เลยไม่ติดฉากกั้น
    const showBackdrop = open && !isDesktop();
    backdrop.classList.toggle('is-visible', showBackdrop);

    if (toggleBtn) {
      toggleBtn.setAttribute('aria-expanded', String(open));
    }
    document.body.classList.toggle('gg-sidebar-open', open);
  }

  const isOpen = () => sidebar.classList.contains('is-open');
  const toggle = () => setOpen(!isOpen());

  toggleBtn?.addEventListener('click', toggle);
  closeBtn?.addEventListener('click', () => setOpen(false));
  backdrop.addEventListener('click', () => setOpen(false));

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && isOpen() && !isDesktop()) {
      setOpen(false);
    }
  });

  // Edge-Only Gesture Guard: ปัดขวาเปิดเฉพาะขอบซ้ายสุด 0–24px (ไม่แย่งนิ้วหมุนดาว!)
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
      // ยกเว้นเวลาลากแถบ slider (<input type="range">) ในเมนู ไม่ให้กลายเป็นปัดปิดเมนู!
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

  // ตั้งค่าเริ่มต้น: บนคอมเปิดกางไว้ (ยกเว้นโหมด ?embed=1), บนมือถือพับเก็บให้เห็นแผ่นดาวเต็มจอ
  const isEmbed = document.documentElement.classList.contains('gg-embed-mode');
  setOpen(isDesktop() && defaultOpenDesktop && !isEmbed);

  // เติม Lab Switcher ด้านล่าง Sidebar อัตโนมัติ (ถ้ามีกล่อง #ggLabSwitcherSlot)
  const switcherSlot = document.getElementById('ggLabSwitcherSlot');
  if (switcherSlot) {
    renderLabSwitcher(switcherSlot, currentLab, sidebar);
  }

  // ป้องกันลิงก์ชื่อเว็บ/โลโก้ในโหมด Standalone ชี้เข้า Hub ที่ยังไม่เปิด
  const isHubContext = isHubMode();
  const hubEntry = LAB_SWITCHER_CONFIG.find((lab) => lab.id === 'hub');
  if (!isHubContext && hubEntry && !hubEntry.standaloneReady) {
    const brandLink = document.querySelector('.gg-brand-title[href]');
    if (brandLink) {
      const rawHref = brandLink.getAttribute('href') || '';
      if (/GGieSimulations/i.test(rawHref) || rawHref === '../index.html' || rawHref === '../') {
        brandLink.setAttribute('href', './');
        brandLink.removeAttribute('title');
      }
    }
  }

  return { setOpen, toggle, isOpen };
}

const LAB_SWITCHER_CONFIG = [
  {
    id: 'hub',
    label: 'รวมแล็บ',
    iconSvg: '<svg class="gg-svg-icon gg-anim-star" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1.5"></rect><rect x="14" y="3" width="7" height="7" rx="1.5"></rect><rect x="3" y="14" width="7" height="7" rx="1.5"></rect><rect x="14" y="14" width="7" height="7" rx="1.5"></rect></svg>',
    hubHref: '../',
    standaloneHref: 'https://golftaweerak.github.io/GGieSimulations/',
    standaloneReady: false
  },
  {
    id: 'planisphere',
    label: 'แผนที่ดาว',
    iconSvg: '<svg class="gg-svg-icon gg-anim-globe" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"></circle><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"></polygon></svg>',
    hubHref: '../planisphere/',
    standaloneHref: 'https://golftaweerak.github.io/planisphere/',
    standaloneReady: true
  },
  {
    id: 'spherical',
    label: 'ทรงกลมฟ้า',
    iconSvg: '<svg class="gg-svg-icon gg-anim-globe" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"></circle><ellipse cx="12" cy="12" rx="9" ry="3.8" transform="rotate(-24 12 12)"></ellipse><path d="M12 3v18"></path></svg>',
    hubHref: '../spherical-astronomy/',
    standaloneHref: 'https://golftaweerak.github.io/SphericalAstronomy/',
    standaloneReady: true
  },
  {
    id: 'stellar',
    label: 'ดาวฤกษ์',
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

  const visibleLabs = isHubContext
    ? LAB_SWITCHER_CONFIG.map((lab) => ({ ...lab, href: lab.hubHref }))
    : LAB_SWITCHER_CONFIG
        .filter((lab) => lab.standaloneReady === true)
        .map((lab) => ({
          ...lab,
          href: lab.id === currentLab ? './' : lab.standaloneHref
        }));

  if (!isHubContext && visibleLabs.length < 2) {
    container.innerHTML = '';
    container.hidden = true;
    if (sidebarBody) {
      sidebarBody.style.paddingBottom = '1.35rem';
    }
    return;
  }

  container.hidden = false;
  if (sidebarBody) {
    sidebarBody.style.paddingBottom = '';
  }

  container.innerHTML = `
    <nav class="gg-lab-switcher" aria-label="สลับห้องทดลองเสมือน">
      ${visibleLabs.map((lab) => `
        <a class="gg-lab-link" href="${lab.href}" ${lab.id === currentLab ? 'aria-current="page"' : ''}>
          ${lab.iconSvg}
          <span>${lab.label}</span>
        </a>
      `).join('')}
    </nav>
  `;
}
