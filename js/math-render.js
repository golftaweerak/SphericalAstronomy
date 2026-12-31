(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (root && typeof root === 'object') {
    root.SphericalMath = api;
  }
}(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function () {
  'use strict';

  /**
   * Splits a mixed string into plain text and inline $...$ LaTeX segments.
   * Escaped `\$` becomes literal `$`, and unmatched `$` stays plain text.
   * @param {string} text
   * @returns {Array<{type: 'text' | 'math', value: string}>}
   */
  function parseMathSegments(text) {
    const src = String(text == null ? '' : text);
    const segments = [];
    let textBuf = '';
    let i = 0;

    function flushText() {
      if (textBuf.length > 0) {
        segments.push({ type: 'text', value: textBuf });
        textBuf = '';
      }
    }

    while (i < src.length) {
      const ch = src[i];
      if (ch === '\\' && i + 1 < src.length && src[i + 1] === '$') {
        textBuf += '$';
        i += 2;
        continue;
      }
      if (ch === '$') {
        let j = i + 1;
        let foundClose = -1;
        while (j < src.length) {
          if (src[j] === '\\' && j + 1 < src.length) {
            j += 2;
            continue;
          }
          if (src[j] === '$') {
            foundClose = j;
            break;
          }
          j += 1;
        }
        if (foundClose > i + 1) {
          flushText();
          segments.push({ type: 'math', value: src.slice(i + 1, foundClose) });
          i = foundClose + 1;
          continue;
        }
      }
      textBuf += ch;
      i += 1;
    }

    flushText();
    return segments;
  }

  /**
   * Checks whether KaTeX is loaded in the browser global scope.
   * @returns {boolean}
   */
  function isKaTeXReady() {
    return typeof window !== 'undefined' && Boolean(window.katex && typeof window.katex.render === 'function');
  }

  function plainFallbackFromTex(tex) {
    let s = String(tex == null ? '' : tex);
    s = s.replace(/\\\$/g, '$').replace(/\$/g, '');
    s = s.replace(/\\begin\{aligned\}|\\end\{aligned\}/g, ' ');
    s = s.replace(/\\dfrac\{([^{}]*)\}\{([^{}]*)\}/g, '($1)/($2)');
    s = s.replace(/\\(?:mathrm|text|operatorname)\{([^{}]*)\}/g, '$1');
    s = s.replace(/\^\\circ/g, '°');
    s = s.replace(/\^\{\\mathrm\{h\}\}/g, 'ʰ');
    s = s.replace(/\^h\b/g, 'ʰ');
    s = s.replace(/\\implies/g, '⇒');
    s = s.replace(/\\rightarrow|\\to/g, '→');
    s = s.replace(/\\leftrightarrow/g, '\u2194');
    s = s.replace(/\\pm\b/g, '±').replace(/\\in\b/g, '∈');
    s = s.replace(/\\Delta\b/g, 'Δ');
    s = s.replace(/\\arcsin\b/g, 'arcsin').replace(/\\arccos\b/g, 'arccos');
    s = s.replace(/\\sin\b/g, 'sin').replace(/\\cos\b/g, 'cos').replace(/\\sec\b/g, 'sec');
    s = s.replace(/\\varphi/g, 'φ').replace(/\\phi/g, 'φ');
    s = s.replace(/\\alpha/g, 'α').replace(/\\delta/g, 'δ').replace(/\\gamma/g, 'γ');
    s = s.replace(/\\lambda/g, 'λ').replace(/\\beta/g, 'β').replace(/\\theta/g, 'θ');
    s = s.replace(/\\varepsilon/g, 'ε').replace(/\\odot/g, '⊙').replace(/\\circ/g, '°');
    s = s.replace(/\\ge\b|\\geq\b/g, '≥').replace(/\\le\b|\\leq\b/g, '≤');
    s = s.replace(/\\times/g, '×').replace(/\\bmod/g, 'mod').replace(/\\approx/g, '≈');
    s = s.replace(/\\big\|/g, '|').replace(/\\qquad|\\quad|\\;|\\,|\\!/g, ' ');
    s = s.replace(/\\max/g, 'max').replace(/\\min/g, 'min');
    s = s.replace(/\\left|\\right/g, '');
    s = s.replace(/[{}]/g, '');
    s = s.replace(/\\\\/g, ' ');
    s = s.replace(/\s+/g, ' ').trim();
    return s;
  }

  /**
   * Renders a pure LaTeX string into a target DOM element with caching and offline fallback.
   * @param {HTMLElement|null} el
   * @param {string} tex
   * @param {{displayMode?: boolean, fallbackText?: string}} [options]
   * @returns {boolean} true if rendered with KaTeX, false if fallback text used
   */
  function normalizeForOfflineCore(tex) {
    return String(tex == null ? '' : tex)
      .replace(/\\dfrac\{/g, '\\frac{')
      .replace(/\\geq\b/g, '\\ge')
      .replace(/\\leq\b/g, '\\le')
      .replace(/\\bmod\b/g, '\\mathrm{mod}')
      .replace(/\\big\|/g, '|')
      .replace(/\\!/g, '');
  }

  function getOfflineMathCore() {
    return (typeof window !== 'undefined' && window.GGieMathCore) ? window.GGieMathCore : null;
  }

  function renderTex(el, tex, options) {
    if (!el) return false;
    const opts = options || {};
    const displayMode = Boolean(opts.displayMode);
    const texStr = String(tex == null ? '' : tex);
    const fallbackText = opts.fallbackText !== undefined ? String(opts.fallbackText) : texStr;
    const dispFlag = displayMode ? '1' : '0';

    if (
      el.dataset &&
      el.dataset.lastTex === texStr &&
      el.dataset.katexDone === '1' &&
      el.dataset.katexDisplay === dispFlag
    ) {
      return true;
    }

    if (isKaTeXReady()) {
      window.katex.render(texStr, el, {
        displayMode,
        throwOnError: false,
        strict: 'ignore',
        output: 'htmlAndMathml'
      });
      if (el.dataset) {
        el.dataset.lastTex = texStr;
        el.dataset.katexDone = '1';
        el.dataset.katexDisplay = dispFlag;
      }
      if (el.classList) {
        el.classList.add('has-latex');
        el.classList.toggle('is-latex-display', displayMode);
      }
      return true;
    }

    const core = getOfflineMathCore();
    if (core && typeof core.renderOfflineTexToHtml === 'function' && typeof el.innerHTML === 'string') {
      el.innerHTML = core.renderOfflineTexToHtml(normalizeForOfflineCore(texStr), displayMode);
      if (el.dataset) {
        el.dataset.lastTex = texStr;
        el.dataset.katexDone = '1';
        el.dataset.katexDisplay = dispFlag;
      }
      if (el.classList) {
        el.classList.add('has-offline-math');
        el.classList.toggle('is-latex-display', displayMode);
      }
      return true;
    }

    el.textContent = plainFallbackFromTex(fallbackText);
    if (el.dataset) {
      el.dataset.lastTex = texStr;
      el.dataset.katexDone = '0';
      el.dataset.katexDisplay = dispFlag;
    }
    if (el.classList) {
      el.classList.remove('has-latex', 'is-latex-display');
    }
    return false;
  }

  /**
   * Renders Thai/prose mixed with inline $...$ LaTeX segments safely without innerHTML.
   * @param {HTMLElement|null} el
   * @param {string} texMixedText
   * @param {string} [fallbackPlainText]
   * @returns {boolean}
   */
  function renderInlineMathText(el, texMixedText, fallbackPlainText) {
    if (!el) return false;
    const mixed = String(texMixedText == null ? '' : texMixedText);
    const fallback = fallbackPlainText !== undefined
      ? String(fallbackPlainText)
      : mixed.replace(/\\\$/g, '$').replace(/\$/g, '');
    const ready = isKaTeXReady();

    if (
      el.dataset &&
      el.dataset.lastMixed === mixed &&
      el.dataset.katexDone === (ready ? '1' : '0')
    ) {
      return ready;
    }

    if (!ready) {
      const core = getOfflineMathCore();
      if (core && typeof core.renderOfflineMixedHtml === 'function' && typeof el.innerHTML === 'string') {
        el.innerHTML = core.renderOfflineMixedHtml(normalizeForOfflineCore(mixed));
        if (el.dataset) {
          el.dataset.lastMixed = mixed;
          el.dataset.katexDone = '1';
        }
        if (el.classList) {
          el.classList.add('has-offline-math');
        }
        return true;
      }
      el.textContent = plainFallbackFromTex(fallback);
      if (el.dataset) {
        el.dataset.lastMixed = mixed;
        el.dataset.katexDone = '0';
      }
      if (el.classList) {
        el.classList.remove('has-latex');
      }
      return false;
    }

    const segments = parseMathSegments(mixed);
    el.replaceChildren();
    for (let i = 0; i < segments.length; i += 1) {
      const seg = segments[i];
      if (seg.type === 'text') {
        el.appendChild(document.createTextNode(seg.value));
      } else {
        const span = document.createElement('span');
        span.className = 'math-inline';
        window.katex.render(seg.value, span, {
          displayMode: false,
          throwOnError: false,
          strict: 'ignore',
          output: 'htmlAndMathml'
        });
        el.appendChild(span);
      }
    }

    if (el.dataset) {
      el.dataset.lastMixed = mixed;
      el.dataset.katexDone = '1';
    }
    if (el.classList) {
      el.classList.add('has-latex');
    }
    return true;
  }

  /**
   * Renders all static [data-latex] elements inside a DOM root, keeping their original text as fallback.
   * @param {Document|HTMLElement} [root]
   * @returns {number} count of rendered elements
   */
  function renderStaticMath(root) {
    const scope = root || (typeof document !== 'undefined' ? document : null);
    if (!scope || typeof scope.querySelectorAll !== 'function') return 0;
    const nodes = scope.querySelectorAll('[data-latex]');
    let count = 0;
    nodes.forEach((node) => {
      const tex = node.getAttribute('data-latex') || '';
      if (!tex) return;
      const displayMode = node.getAttribute('data-latex-display') === 'true';
      if (node.dataset && node.dataset.fallbackText === undefined) {
        node.dataset.fallbackText = node.textContent;
      }
      const fallbackText = node.dataset && node.dataset.fallbackText !== undefined
        ? node.dataset.fallbackText
        : node.textContent;
      if (renderTex(node, tex, { displayMode, fallbackText })) {
        count += 1;
      }
    });
    return count;
  }

  /**
   * Splits a string into plain text and HMS time/coordinate tokens (e.g. "05h 55m 10.3s", "10h 29m").
   * @param {string} text
   * @returns {Array<{type: 'text', value: string} | {type: 'hms', h: string, m: string, s: string|null}>}
   */
  function parseHmsSegments(text) {
    const src = String(text == null ? '' : text);
    const re = /\b(\d{1,2})h\s*(\d{2})m(?:\s*(\d{1,2}(?:\.\d+)?)s)?\b/g;
    const segments = [];
    let lastIndex = 0;
    let match;
    while ((match = re.exec(src)) !== null) {
      if (match.index > lastIndex) {
        segments.push({ type: 'text', value: src.slice(lastIndex, match.index) });
      }
      segments.push({
        type: 'hms',
        h: match[1],
        m: match[2],
        s: match[3] !== undefined ? match[3] : null
      });
      lastIndex = re.lastIndex;
    }
    if (lastIndex < src.length) {
      segments.push({ type: 'text', value: src.slice(lastIndex) });
    }
    return segments;
  }

  /**
   * Safely renders HMS units (h, m, s) as crisp superscripts inside an element with 60 FPS change caching.
   * @param {HTMLElement|null} el
   * @param {string} rawText
   * @returns {boolean} true if HMS superscript nodes were rendered
   */
  function setHmsRichText(el, rawText) {
    if (!el) return false;
    const str = String(rawText == null ? '' : rawText);
    if (el.dataset && el.dataset.lastHmsRaw === str) {
      return true;
    }
    if (typeof document === 'undefined') {
      el.textContent = str;
      return false;
    }

    const segments = parseHmsSegments(str);
    const hasHms = segments.some((seg) => seg.type === 'hms');
    if (!hasHms) {
      el.textContent = str;
      if (el.dataset) el.dataset.lastHmsRaw = str;
      return false;
    }

    function appendUnit(parent, valStr, unitChar) {
      parent.appendChild(document.createTextNode(valStr));
      const sup = document.createElement('sup');
      sup.className = 'hms-sup';
      sup.textContent = unitChar;
      parent.appendChild(sup);
    }

    el.replaceChildren();
    for (let i = 0; i < segments.length; i += 1) {
      const seg = segments[i];
      if (seg.type === 'text') {
        el.appendChild(document.createTextNode(seg.value));
      } else {
        const grp = document.createElement('span');
        grp.className = 'hms-group';
        appendUnit(grp, seg.h, 'h');
        grp.appendChild(document.createTextNode('\u2009'));
        appendUnit(grp, seg.m, 'm');
        if (seg.s !== null) {
          grp.appendChild(document.createTextNode('\u2009'));
          appendUnit(grp, seg.s, 's');
        }
        el.appendChild(grp);
      }
    }

    if (el.dataset) el.dataset.lastHmsRaw = str;
    return true;
  }

  return {
    parseMathSegments,
    plainFallbackFromTex,
    isKaTeXReady,
    renderTex,
    renderInlineMathText,
    renderStaticMath,
    parseHmsSegments,
    setHmsRichText
  };
}));
