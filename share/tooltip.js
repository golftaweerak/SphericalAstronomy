(function (root) {
  'use strict';

  function initTooltips() {
    const tooltipEl = document.getElementById('appTooltip');
    const textEl = document.getElementById('appTooltipText');
    const kbdEl = document.getElementById('appTooltipKbd');
    if (!tooltipEl || !textEl) {
      return null;
    }

    const supportsPopover =
      typeof tooltipEl.showPopover === 'function' && typeof tooltipEl.hidePopover === 'function';
    const reduceMotionQuery =
      typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;

    // Fallback when popover="hint" falls back to manual in older engines
    const probe = document.createElement('div');
    probe.popover = 'hint';
    if (probe.popover !== 'hint') {
      document.addEventListener(
        'beforetoggle',
        ({ target, newState }) => {
          if (
            newState === 'open' &&
            target.getAttribute('popover') === 'hint' &&
            target.id &&
            document.querySelector(`[popovertarget="${CSS.escape(target.id)}"]`)
          ) {
            target.popover = 'auto';
          }
        },
        true
      );
    }

    let activeTrigger = null;
    let showTimer = null;
    let hideTimer = null;
    let closePopoverTimer = null;
    let lastClosedAt = 0;
    let addedDescribedBy = false;
    let lastInteractionWasPointer = false;

    function clearTimers() {
      if (showTimer) {
        window.clearTimeout(showTimer);
        showTimer = null;
      }
      if (hideTimer) {
        window.clearTimeout(hideTimer);
        hideTimer = null;
      }
      if (closePopoverTimer) {
        window.clearTimeout(closePopoverTimer);
        closePopoverTimer = null;
      }
    }

    function normalizeText(value) {
      return String(value || '').replace(/\s+/g, ' ').trim();
    }

    function getAccessibleName(trigger) {
      const ariaLabel = trigger.getAttribute('aria-label');
      if (ariaLabel) {
        return normalizeText(ariaLabel);
      }
      return normalizeText(trigger.textContent);
    }

    function restoreAria(trigger) {
      if (trigger && addedDescribedBy) {
        if (trigger.getAttribute('aria-describedby') === 'appTooltip') {
          trigger.removeAttribute('aria-describedby');
        }
        addedDescribedBy = false;
      }
    }

    function closePopoverImmediate() {
      if (supportsPopover) {
        try {
          if (tooltipEl.matches(':popover-open')) {
            tooltipEl.hidePopover();
          }
        } catch (_err) {}
      }
      tooltipEl.classList.remove('is-open');
    }

    function hideImmediate() {
      clearTimers();
      const prevTrigger = activeTrigger;
      activeTrigger = null;
      restoreAria(prevTrigger);

      if (tooltipEl.classList.contains('is-visible')) {
        lastClosedAt = Date.now();
      }
      tooltipEl.classList.remove('is-visible');
      closePopoverImmediate();
    }

    function hideTooltip() {
      if (showTimer) {
        window.clearTimeout(showTimer);
        showTimer = null;
      }
      if (!activeTrigger && !tooltipEl.classList.contains('is-visible')) {
        return;
      }

      const prevTrigger = activeTrigger;
      activeTrigger = null;
      restoreAria(prevTrigger);
      lastClosedAt = Date.now();
      tooltipEl.classList.remove('is-visible');

      const delay = reduceMotionQuery && reduceMotionQuery.matches ? 0 : 150;
      if (closePopoverTimer) {
        window.clearTimeout(closePopoverTimer);
      }
      closePopoverTimer = window.setTimeout(() => {
        closePopoverTimer = null;
        if (!activeTrigger && !tooltipEl.classList.contains('is-visible')) {
          closePopoverImmediate();
        }
      }, delay);
    }

    function scheduleHide(delayMs) {
      if (hideTimer) {
        window.clearTimeout(hideTimer);
      }
      hideTimer = window.setTimeout(() => {
        hideTimer = null;
        hideTooltip();
      }, delayMs);
    }

    function positionTooltip(trigger) {
      const margin = 10;
      const gap = 10;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const triggerRect = trigger.getBoundingClientRect();
      const tipRect = tooltipEl.getBoundingClientRect();

      let placement = trigger.dataset.tooltipPos === 'bottom' ? 'bottom' : 'top';
      let top =
        placement === 'bottom'
          ? triggerRect.bottom + gap
          : triggerRect.top - tipRect.height - gap;

      if (placement === 'top' && top < 8) {
        if (vh - triggerRect.bottom > triggerRect.top) {
          placement = 'bottom';
          top = triggerRect.bottom + gap;
        }
      } else if (placement === 'bottom' && top + tipRect.height > vh - 8) {
        if (triggerRect.top > vh - triggerRect.bottom) {
          placement = 'top';
          top = triggerRect.top - tipRect.height - gap;
        }
      }

      top = Math.max(margin, Math.min(vh - tipRect.height - margin, top));

      const triggerCenterX = triggerRect.left + triggerRect.width / 2;
      const rawLeft = triggerCenterX - tipRect.width / 2;
      let minLeft = margin;
      const sidebar = document.querySelector('.gg-aurora-sidebar');
      if (sidebar && !sidebar.contains(trigger)) {
        const sbRect = sidebar.getBoundingClientRect();
        if (sbRect.width > 40 && sbRect.right > 40 && sbRect.left < vw * 0.5 && sbRect.right < vw * 0.7) {
          minLeft = Math.max(minLeft, Math.ceil(sbRect.right) + 8);
        }
      }
      const maxLeft = Math.max(minLeft, vw - tipRect.width - margin);
      const left = Math.max(minLeft, Math.min(maxLeft, rawLeft));

      const minArrowX = 14;
      const maxArrowX = Math.max(minArrowX, tipRect.width - 14);
      const arrowX = Math.max(minArrowX, Math.min(maxArrowX, triggerCenterX - left));

      tooltipEl.dataset.placement = placement;
      tooltipEl.style.left = `${Math.round(left)}px`;
      tooltipEl.style.top = `${Math.round(top)}px`;
      tooltipEl.style.setProperty('--arrow-x', `${Math.round(arrowX)}px`);
    }

    function showTooltip(trigger) {
      if (!trigger || !trigger.isConnected) {
        return;
      }
      const text = normalizeText(trigger.getAttribute('data-tooltip'));
      if (!text) {
        return;
      }

      if (hideTimer) {
        window.clearTimeout(hideTimer);
        hideTimer = null;
      }
      if (closePopoverTimer) {
        window.clearTimeout(closePopoverTimer);
        closePopoverTimer = null;
      }

      if (activeTrigger && activeTrigger !== trigger) {
        restoreAria(activeTrigger);
      }

      activeTrigger = trigger;
      textEl.textContent = text;

      if (kbdEl) {
        const kbdText = normalizeText(trigger.getAttribute('data-tooltip-kbd'));
        if (kbdText) {
          kbdEl.textContent = kbdText;
          kbdEl.hidden = false;
        } else {
          kbdEl.textContent = '';
          kbdEl.hidden = true;
        }
      }

      const accessibleName = getAccessibleName(trigger);
      if (accessibleName !== text && !trigger.hasAttribute('aria-describedby')) {
        trigger.setAttribute('aria-describedby', 'appTooltip');
        addedDescribedBy = true;
      } else {
        addedDescribedBy = false;
      }

      if (supportsPopover) {
        try {
          if (!tooltipEl.matches(':popover-open')) {
            tooltipEl.showPopover();
          }
        } catch (_err) {
          tooltipEl.classList.add('is-open');
        }
      } else {
        tooltipEl.classList.add('is-open');
      }

      positionTooltip(trigger);
      tooltipEl.classList.add('is-visible');
    }

    function findTrigger(node) {
      if (!node || typeof node.closest !== 'function') {
        return null;
      }
      return node.closest('[data-tooltip]');
    }

    document.addEventListener('pointerover', (e) => {
      if (e.pointerType === 'touch') {
        return;
      }
      if (e.target === tooltipEl || tooltipEl.contains(e.target)) {
        if (hideTimer) {
          window.clearTimeout(hideTimer);
          hideTimer = null;
        }
        return;
      }

      const trigger = findTrigger(e.target);
      if (!trigger || trigger.disabled) {
        return;
      }
      if (activeTrigger === trigger && tooltipEl.classList.contains('is-visible')) {
        if (hideTimer) {
          window.clearTimeout(hideTimer);
          hideTimer = null;
        }
        return;
      }

      if (showTimer) {
        window.clearTimeout(showTimer);
        showTimer = null;
      }

      const warm =
        tooltipEl.classList.contains('is-visible') || Date.now() - lastClosedAt < 450;
      const delay = warm ? 0 : 160;
      showTimer = window.setTimeout(() => {
        showTimer = null;
        showTooltip(trigger);
      }, delay);
    });

    document.addEventListener('pointerout', (e) => {
      if (e.pointerType === 'touch') {
        return;
      }
      const leavingTooltip = e.target === tooltipEl || tooltipEl.contains(e.target);
      const trigger = findTrigger(e.target);
      if (!leavingTooltip && !trigger) {
        return;
      }

      const related = e.relatedTarget;
      if (related) {
        if (related === tooltipEl || tooltipEl.contains(related)) {
          return;
        }
        if (activeTrigger && activeTrigger.contains(related)) {
          return;
        }
      }

      if (showTimer) {
        window.clearTimeout(showTimer);
        showTimer = null;
      }
      if (activeTrigger) {
        scheduleHide(110);
      }
    });

    document.addEventListener(
      'pointerdown',
      (e) => {
        lastInteractionWasPointer = true;
        if (e.target === tooltipEl || tooltipEl.contains(e.target)) {
          return;
        }
        hideImmediate();
      },
      true
    );

    document.addEventListener(
      'keydown',
      (e) => {
        lastInteractionWasPointer = false;
        if (e.key === 'Escape' && (activeTrigger || tooltipEl.classList.contains('is-visible'))) {
          hideImmediate();
        }
      },
      true
    );

    document.addEventListener('focusin', (e) => {
      const trigger = findTrigger(e.target);
      if (!trigger || trigger.disabled) {
        return;
      }
      let isFocusVisible = false;
      try {
        isFocusVisible = trigger.matches(':focus-visible');
      } catch (_err) {
        isFocusVisible = !lastInteractionWasPointer;
      }
      if (isFocusVisible) {
        if (showTimer) {
          window.clearTimeout(showTimer);
          showTimer = null;
        }
        showTooltip(trigger);
      }
    });

    document.addEventListener('focusout', (e) => {
      if (!activeTrigger) {
        return;
      }
      const related = e.relatedTarget;
      if (related && (related === tooltipEl || tooltipEl.contains(related))) {
        return;
      }
      hideTooltip();
    });

    document.addEventListener(
      'scroll',
      () => {
        if (activeTrigger || tooltipEl.classList.contains('is-visible')) {
          hideImmediate();
        }
      },
      true
    );

    window.addEventListener('resize', hideImmediate);
    window.addEventListener('blur', hideImmediate);
    document.addEventListener(
      'pointerdown',
      () => {
        if (showTimer) {
          window.clearTimeout(showTimer);
          showTimer = null;
        }
        if (activeTrigger || tooltipEl.classList.contains('is-visible')) {
          hideImmediate();
        }
      },
      true
    );
    document.addEventListener(
      'click',
      (e) => {
        if (showTimer) {
          window.clearTimeout(showTimer);
          showTimer = null;
        }
        const t = e.target && e.target.closest ? e.target.closest('[role="tab"], button') : null;
        if (t && (activeTrigger || tooltipEl.classList.contains('is-visible'))) {
          hideImmediate();
        }
      },
      true
    );

    return {
      hide: hideImmediate,
      refreshPosition: () => {
        if (activeTrigger) {
          positionTooltip(activeTrigger);
        }
      }
    };
  }

  let controller = null;
  function ensureInit() {
    if (!controller) {
      controller = initTooltips();
    }
    return controller;
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', ensureInit);
    } else {
      ensureInit();
    }
  }

  const api = { initTooltips: ensureInit };
  root.GGTooltip = api;
  root.PlanisphereTooltip = api;
  root.SphericalTooltip = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
