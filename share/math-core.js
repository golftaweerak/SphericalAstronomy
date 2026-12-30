/**
 * GGieSimulations — Shared KaTeX LaTeX & Canvas Math Typography Core
 * Pure ES Module — safe to import in Node.js unit tests (DOM optional).
 * Graceful plain-text fallback when offline or before KaTeX loads.
 */

export function escapeHtml(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Splits mixed Thai/prose text containing inline $...$ LaTeX segments.
 * Escaped `\$` becomes literal `$`, and unmatched `$` stays plain text.
 */
export function parseMathSegments(text) {
  const src = String(text == null ? '' : text);
  const segments = [];
  let buf = '';
  let i = 0;

  const flush = () => {
    if (buf.length > 0) {
      segments.push({ type: 'text', value: buf });
      buf = '';
    }
  };

  while (i < src.length) {
    const ch = src[i];
    if (ch === '\\' && i + 1 < src.length && src[i + 1] === '$') {
      buf += '$';
      i += 2;
      continue;
    }
    if (ch === '$') {
      let j = i + 1;
      let closeIdx = -1;
      while (j < src.length) {
        if (src[j] === '\\' && j + 1 < src.length) {
          j += 2;
          continue;
        }
        if (src[j] === '$') {
          closeIdx = j;
          break;
        }
        j += 1;
      }
      if (closeIdx > i + 1) {
        flush();
        segments.push({ type: 'math', value: src.slice(i + 1, closeIdx) });
        i = closeIdx + 1;
        continue;
      }
    }
    buf += ch;
    i += 1;
  }

  flush();
  return segments;
}

export function isKaTeXReady() {
  return typeof window !== 'undefined'
    && Boolean(window.katex && typeof window.katex.renderToString === 'function');
}

export function plainFallbackFromTex(tex) {
  let s = String(tex == null ? '' : tex)
    .replace(/\^\\circ|\^\{\\circ\}/g, '°')
    .replace(/\\%/g, '%')
    .replace(/\\left|\\right/g, '');
  // Balanced-brace \frac{num}{den} replacement (supports arbitrary nesting)
  for (let pass = 0; pass < 6 && s.includes('\\frac{'); pass += 1) {
    const idx = s.indexOf('\\frac{');
    const num = readBraced(s, idx + 5);
    if (!num) break;
    let denStart = num.end;
    while (s[denStart] === ' ') denStart += 1;
    const den = readBraced(s, denStart);
    if (!den) break;
    s = s.slice(0, idx) + `(${num.content})/(${den.content})` + s.slice(den.end);
  }
  return s
    .replace(/\\(?:mathrm|text|mathbf|mathit|operatorname)\{([^}]*)\}/g, '$1')
    .replace(/\\bar\{([^}]*)\}/g, '$1̄')
    .replace(/\\sqrt\{([^}]*)\}/g, '√($1)')
    .replace(/\\ge/g, '≥')
    .replace(/\\le/g, '≤')
    .replace(/\\approx/g, '≈')
    .replace(/\\propto/g, '∝')
    .replace(/\\implies/g, '⇒')
    .replace(/\\iff/g, '⇔')
    .replace(/\\times/g, '×')
    .replace(/\\cdot/g, '·')
    .replace(/\\pm/g, '±')
    .replace(/\\prod/g, '∏')
    .replace(/\\sum/g, 'Σ')
    .replace(/\\arcsin/g, 'arcsin')
    .replace(/\\arccos/g, 'arccos')
    .replace(/\\arctan/g, 'arctan')
    .replace(/\\sec/g, 'sec')
    .replace(/\\csc/g, 'csc')
    .replace(/\\cot/g, 'cot')
    .replace(/\\cos/g, 'cos')
    .replace(/\\sin/g, 'sin')
    .replace(/\\tan/g, 'tan')
    .replace(/\\Delta/g, 'Δ')
    .replace(/\\Sigma/g, 'Σ')
    .replace(/\\sigma/g, 'σ')
    .replace(/\\rho/g, 'ρ')
    .replace(/\\tau/g, 'τ')
    .replace(/\\varepsilon/g, 'ε')
    .replace(/\\varphi/g, 'φ')
    .replace(/\\omega/g, 'ω')
    .replace(/\\gamma/g, 'γ')
    .replace(/\\kappa/g, 'κ')
    .replace(/\\eta/g, 'η')
    .replace(/\\mu/g, 'μ')
    .replace(/\\psi/g, 'ψ')
    .replace(/\\phi/g, 'φ')
    .replace(/\\Omega/g, 'Ω')
    .replace(/\\beta/g, 'β')
    .replace(/\\theta/g, 'θ')
    .replace(/\\delta/g, 'δ')
    .replace(/\\alpha/g, 'α')
    .replace(/\\pi/g, 'π')
    .replace(/\\lambda/g, 'λ')
    .replace(/\\odot/g, '⊙')
    .replace(/\\oplus/g, '⊕')
    .replace(/\\star/g, '★')
    .replace(/\\prime/g, '′')
    .replace(/\\circ/g, '°')
    .replace(/\\infty/g, '∞')
    .replace(/\\to/g, '→')
    .replace(/\\Rightarrow/g, '⇒')
    .replace(/\\(?:qquad|quad)/g, ' ')
    .replace(/\\[,;:! ]/g, ' ')
    .replace(/[{}]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function texToHtml(tex, displayMode = false, fallbackText = undefined) {
  const texStr = String(tex == null ? '' : tex);
  if (isKaTeXReady()) {
    try {
      return window.katex.renderToString(texStr, {
        displayMode: Boolean(displayMode),
        throwOnError: false,
        strict: 'ignore',
        output: 'htmlAndMathml'
      });
    } catch {
      // fall through to offline textbook HTML renderer
    }
  }
  return renderOfflineTexToHtml(texStr, displayMode);
}

export function renderMixedHtml(text) {
  const segments = parseMathSegments(text);
  return segments
    .map((seg) => (seg.type === 'math' ? texToHtml(seg.value, false, plainFallbackFromTex(seg.value)) : escapeHtml(seg.value)))
    .join('');
}

export function renderStaticMath(root = (typeof document !== 'undefined' ? document : null)) {
  if (!root || typeof root.querySelectorAll !== 'function') return 0;
  const ready = isKaTeXReady();
  let count = 0;

  root.querySelectorAll('[data-latex]').forEach((el) => {
    const tex = el.getAttribute('data-latex') || '';
    if (!tex) return;
    const displayMode = el.getAttribute('data-latex-display') === 'true';
    if (el.dataset && el.dataset.fallbackText === undefined) {
      el.dataset.fallbackText = el.textContent;
    }
    const fallback = el.dataset?.fallbackText ?? el.textContent;
    if (ready) {
      el.innerHTML = texToHtml(tex, displayMode, fallback);
      el.classList.add('has-latex');
      count += 1;
    } else {
      el.innerHTML = renderOfflineTexToHtml(tex, displayMode);
      el.classList.add('has-offline-math');
      count += 1;
    }
  });

  return count;
}

export function getMathTokenFont(kind, basePx = 11, baseWeight = '600', baseFamily = "'Sarabun', 'Kanit', 'Noto Sans Thai', 'Leelawadee UI', sans-serif") {
  if (kind === 'var') {
    return `italic 600 ${basePx}px "Times New Roman", "Cambria Math", "Sarabun", "Kanit", "Noto Sans Thai", "Leelawadee UI", serif`;
  }
  if (kind === 'sub') {
    const subPx = Math.max(7.5, Math.round(basePx * 0.72 * 10) / 10);
    return `600 ${subPx}px "Times New Roman", "Cambria Math", "Sarabun", "Kanit", "Noto Sans Thai", "Leelawadee UI", serif`;
  }
  return `${baseWeight} ${basePx}px ${baseFamily}`;
}

export function measureMathTokens(ctx, tokens, basePx = 11, baseWeight = '600', baseFamily = "'Sarabun', 'Kanit', 'Noto Sans Thai', 'Leelawadee UI', sans-serif") {
  let width = 0;
  for (const tok of tokens) {
    ctx.font = getMathTokenFont(tok.kind, basePx, baseWeight, baseFamily);
    width += ctx.measureText(tok.value).width;
  }
  return width;
}

/**
 * Draws tokenized italic-var/subscript math text on Canvas.
 * Supports both signatures:
 *   drawMathTokens(ctx, tokens, cx, cy, color, basePx, baseWeight, baseFamily, align, haloOpts)
 *   drawMathTokens(ctx, tokens, cx, cy, color, basePx, baseWeight, baseFamily, haloOpts)
 */
export function drawMathTokens(
  ctx,
  tokens,
  cx,
  cy,
  color,
  basePx = 11,
  baseWeight = '600',
  baseFamily = "'Sarabun', 'Kanit', 'Noto Sans Thai', 'Leelawadee UI', sans-serif",
  alignOrHalo = 'center',
  haloOptsArg = null
) {
  let align = 'center';
  let haloOpts = haloOptsArg;
  if (alignOrHalo && typeof alignOrHalo === 'object') {
    haloOpts = alignOrHalo;
  } else if (typeof alignOrHalo === 'string') {
    align = alignOrHalo;
  }

  ctx.save();
  const totalW = measureMathTokens(ctx, tokens, basePx, baseWeight, baseFamily);
  const startX = align === 'left' ? cx : (align === 'right' ? cx - totalW : cx - totalW / 2);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';

  // Pass 1: optional clean halo outline behind text (skipped when noHalo: true or width <= 0)
  const wantHalo = haloOpts && !haloOpts.noHalo && haloOpts.color && (haloOpts.width ?? 3.2) > 0;
  if (wantHalo && typeof ctx.strokeText === 'function') {
    ctx.lineJoin = 'round';
    ctx.miterLimit = 2;
    ctx.lineWidth = haloOpts.width ?? 3.2;
    ctx.strokeStyle = haloOpts.color;
    let x = startX;
    for (const tok of tokens) {
      ctx.font = getMathTokenFont(tok.kind, basePx, baseWeight, baseFamily);
      const dy = tok.kind === 'sub' ? basePx * 0.28 : 0;
      ctx.strokeText(tok.value, x, cy + dy);
      x += ctx.measureText(tok.value).width;
    }
  }

  // Pass 2: crisp foreground glyph fill
  ctx.fillStyle = color;
  let x = startX;
  for (const tok of tokens) {
    ctx.font = getMathTokenFont(tok.kind, basePx, baseWeight, baseFamily);
    const dy = tok.kind === 'sub' ? basePx * 0.28 : 0;
    ctx.fillText(tok.value, x, cy + dy);
    x += ctx.measureText(tok.value).width;
  }
  ctx.restore();
}

// =========================================================================
// 100% OFFLINE TEXTBOOK LATEX HTML ENGINE (LINING NUMERALS, ZERO CDNs)
// =========================================================================
function readBraced(str, startIdx) {
  if (str[startIdx] !== '{') return null;
  let depth = 0;
  for (let i = startIdx; i < str.length; i += 1) {
    if (str[i] === '{') depth += 1;
    else if (str[i] === '}') {
      depth -= 1;
      if (depth === 0) return { content: str.slice(startIdx + 1, i), end: i + 1 };
    }
  }
  return null;
}

const OFFLINE_GREEK_VARS = {
  theta: 'θ', alpha: 'α', beta: 'β', gamma: 'γ', lambda: 'λ',
  sigma: 'σ', mu: 'μ', eta: 'η', rho: 'ρ', phi: 'φ', varphi: 'φ', psi: 'ψ', omega: 'ω', delta: 'δ', tau: 'τ', kappa: 'κ', varepsilon: 'ε'
};
const OFFLINE_TRIG_OPS = new Set([
  'sin', 'cos', 'tan', 'arcsin', 'arccos', 'arctan',
  'sec', 'csc', 'cot', 'sinh', 'cosh', 'tanh',
  'log', 'ln', 'exp'
]);
const OFFLINE_SYM_MAP = {
  Delta: 'Δ', Sigma: 'Σ', Omega: 'Ω', Gamma: 'Γ', pi: 'π', circ: '°', cdot: '·', times: '×',
  pm: '±', ge: '≥', le: '≤', approx: '≈', implies: '⇒', iff: '⇔', to: '→', rightarrow: '→', leftarrow: '←', rightleftarrows: '⇄', sum: '∑', prod: '∏',
  int: '∫', nabla: '∇', partial: '∂', perp: '⊥', propto: '∝', odot: '⊙', oplus: '⊕', star: '★', prime: '′', max: 'max', min: 'min', infty: '∞', quad: ' ', qquad: '  '
};

function parseOfflineTexNodes(src, p) {
  let out = '';
  let i = 0;
  const s = String(src == null ? '' : src)
    .replace(/\\begin\{aligned\}/g, '')
    .replace(/\\end\{aligned\}/g, '')
    .replace(/\{,\}/g, ',')
    .replace(/\\\\/g, '\n')
    .replace(/&/g, ' ');

  while (i < s.length) {
    const ch = s[i];
    if (ch === '\n') { out += '<br>'; i += 1; continue; }
    if (s.startsWith('\\left', i)) { i += 5; continue; }
    if (s.startsWith('\\right', i)) { i += 6; continue; }

    if (s.startsWith('\\int', i)) {
      i += 4;
      let lower = '';
      let upper = '';
      while (i < s.length && (s[i] === '_' || s[i] === '^')) {
        const isSub = s[i] === '_';
        i += 1;
        let val = '';
        if (s[i] === '{') {
          const b = readBraced(s, i);
          if (b) { val = parseOfflineTexNodes(b.content, p); i = b.end; }
        } else if (i < s.length) {
          val = escapeHtml(s[i]);
          i += 1;
        }
        if (isSub) lower = val; else upper = val;
      }
      out += (lower || upper)
        ? `<span class="${p}-int"><span class="${p}-int-sym">∫</span><span class="${p}-limits"><span class="${p}-lim-hi">${upper}</span><span class="${p}-lim-lo">${lower}</span></span></span>`
        : `<span class="${p}-int-sym">∫</span>`;
      continue;
    }

    if (s.startsWith('\\frac', i)) {
      i += 5;
      while (s[i] === ' ') i += 1;
      const num = readBraced(s, i);
      if (num) {
        i = num.end;
        while (s[i] === ' ') i += 1;
        const den = readBraced(s, i);
        if (den) {
          i = den.end;
          out += `<span class="${p}-frac"><span class="${p}-num">${parseOfflineTexNodes(num.content, p)}</span><span class="${p}-den">${parseOfflineTexNodes(den.content, p)}</span></span>`;
          continue;
        }
      }
    }

    if (s.startsWith('\\sqrt', i)) {
      i += 5;
      while (s[i] === ' ') i += 1;
      const rad = readBraced(s, i);
      if (rad) {
        i = rad.end;
        out += `<span class="${p}-sqrt"><span class="${p}-rad">√</span><span class="${p}-radicand">${parseOfflineTexNodes(rad.content, p)}</span></span>`;
        continue;
      }
    }

    if (s.startsWith('\\vec', i)) {
      i += 4;
      while (s[i] === ' ') i += 1;
      const v = readBraced(s, i);
      if (v) {
        i = v.end;
        out += `<span class="${p}-vec">${parseOfflineTexNodes(v.content, p)}</span>`;
        continue;
      }
    }

    if (s.startsWith('\\overline', i)) {
      i += 9;
      while (s[i] === ' ') i += 1;
      const ov = readBraced(s, i);
      if (ov) {
        i = ov.end;
        out += `<span class="${p}-overline">${parseOfflineTexNodes(ov.content, p)}</span>`;
        continue;
      }
    }

    if (s.startsWith('\\bar', i) && !/^\\bar[A-Za-z]/.test(s.slice(i))) {
      i += 4;
      while (s[i] === ' ') i += 1;
      const bv = readBraced(s, i);
      if (bv) {
        i = bv.end;
        out += `<span class="${p}-overline">${parseOfflineTexNodes(bv.content, p)}</span>`;
        continue;
      }
    }

    const textCmd = s.slice(i).match(/^\\(text|mathrm|mathbf|operatorname)\{/);
    if (textCmd) {
      const b = readBraced(s, i + textCmd[0].length - 1);
      if (b) {
        i = b.end;
        const inner = b.content
          .replace(/\\cdot/g, '·')
          .replace(/\\times/g, '×')
          .replace(/\\circ/g, '°')
          .replace(/\\pm/g, '±')
          .replace(/\\,/g, ' ')
          .replace(/\\;/g, ' ')
          .replace(/\\ /g, ' ');
        out += `<span class="${p}-rm">${escapeHtml(inner)}</span>`;
        continue;
      }
    }

    if (ch === '\\' && i + 1 < s.length && ',;:! '.includes(s[i + 1])) {
      out += s[i + 1] === '!' ? '' : ' ';
      i += 2;
      continue;
    }

    if (ch === '\\') {
      const m = s.slice(i + 1).match(/^[A-Za-z]+/);
      if (m) {
        const cmd = m[0];
        i += 1 + cmd.length;
        if (Object.prototype.hasOwnProperty.call(OFFLINE_GREEK_VARS, cmd)) {
          out += `<var>${OFFLINE_GREEK_VARS[cmd]}</var>`;
        } else if (OFFLINE_TRIG_OPS.has(cmd)) {
          out += `<span class="${p}-rm ${p}-op">${cmd}</span>`;
        } else if (Object.prototype.hasOwnProperty.call(OFFLINE_SYM_MAP, cmd)) {
          const glyph = OFFLINE_SYM_MAP[cmd];
          out += /^[a-z]+$/.test(cmd) && glyph.length > 1 ? `<span class="${p}-rm">${glyph}</span>` : glyph;
        } else {
          out += `<span class="${p}-rm">${escapeHtml(cmd)}</span>`;
        }
        continue;
      }
      if (i + 1 < s.length) {
        out += escapeHtml(s[i + 1]);
        i += 2;
        continue;
      }
    }

    if (ch === '_' || ch === '^') {
      const tag = ch === '_' ? 'sub' : 'sup';
      i += 1;
      let inner = '';
      if (s[i] === '{') {
        const b = readBraced(s, i);
        if (b) {
          if (tag === 'sup' && b.content.trim() === '\\circ') {
            out += '°';
            i = b.end;
            continue;
          }
          inner = parseOfflineTexNodes(b.content, p);
          i = b.end;
        }
      } else if (s[i] === '\\') {
        const m = s.slice(i + 1).match(/^[A-Za-z]+/);
        if (m) {
          const cmd = m[0];
          i += 1 + cmd.length;
          if (cmd === 'circ' && tag === 'sup') { out += '°'; continue; }
          inner = Object.prototype.hasOwnProperty.call(OFFLINE_GREEK_VARS, cmd)
            ? `<var>${OFFLINE_GREEK_VARS[cmd]}</var>`
            : (Object.prototype.hasOwnProperty.call(OFFLINE_SYM_MAP, cmd) ? OFFLINE_SYM_MAP[cmd] : escapeHtml(cmd));
        } else {
          i += 1;
        }
      } else if (i < s.length) {
        inner = parseOfflineTexNodes(s[i], p);
        i += 1;
      }
      out += `<${tag}>${inner}</${tag}>`;
      continue;
    }

    if (ch === '{') {
      const b = readBraced(s, i);
      if (b) {
        i = b.end;
        out += parseOfflineTexNodes(b.content, p);
        continue;
      }
    }

    if (ch === '-') { out += '−'; i += 1; continue; }
    if (/[A-Za-z]/.test(ch)) { out += `<var>${ch}</var>`; i += 1; continue; }
    out += escapeHtml(ch);
    i += 1;
  }
  return out;
}

export function renderOfflineTexToHtml(tex, displayMode = false, opts = {}) {
  const p = opts.classPrefix || 'gg';
  const inner = parseOfflineTexNodes(String(tex == null ? '' : tex), p);
  return displayMode
    ? `<span class="${p}-math ${p}-math-display">${inner}</span>`
    : `<span class="${p}-math">${inner}</span>`;
}

export function renderOfflineMixedHtml(text, opts = {}) {
  return parseMathSegments(text)
    .map((seg) => (seg.type === 'math' ? renderOfflineTexToHtml(seg.value, false, opts) : escapeHtml(seg.value)))
    .join('');
}

export function renderOfflineStaticMath(root = (typeof document !== 'undefined' ? document : null), opts = {}) {
  if (!root || typeof root.querySelectorAll !== 'function') return 0;
  let count = 0;
  root.querySelectorAll('[data-latex]').forEach((el) => {
    const tex = el.getAttribute('data-latex') || '';
    if (!tex) return;
    const displayMode = el.getAttribute('data-latex-display') === 'true';
    el.innerHTML = renderOfflineTexToHtml(tex, displayMode, opts);
    el.classList.add('has-offline-math');
    count += 1;
  });
  return count;
}

// =========================================================================
// CANVAS MATH TOKENIZER FACTORY WITH SI UNIT GUARD & NO-HALO SUPPORT
// =========================================================================
export const DEFAULT_SI_UNITS = Object.freeze([
  'm/s²', 'm/s', 'N/m', 'kN·s', 'N·s', 'kg·m/s', 'N·m',
  'kN', 'kW', 'kJ', 'kPa', 'MeV', 'eV', 'hp', 'kg', 'cm', 'mm', 'km',
  'Hz', 'mol', 'rad', 'deg', 'N', 'J', 'W', 'm', 's', 'g', 'Ω', 'V', 'A', 'T', 'Pa', 'K'
]);

function escapeRe(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function createCanvasMathTokenizer({ subMap = {}, unitTokens = DEFAULT_SI_UNITS, singleVars = 'NTWFvumgkRPsxhtpLVebM' } = {}) {
  const unitsAlt = [...unitTokens].sort((a, b) => b.length - a.length).map(escapeRe).join('|');
  const subKeys = Object.keys(subMap).sort((a, b) => b.length - a.length).map(escapeRe);
  const subAlt = subKeys.length ? `(?:${subKeys.join('|')}|m1g|m2g|mg|dx|dt)` : '(?:m1g|m2g|mg|dx|dt)';
  const re = new RegExp(
    `((?<=\\d[ \\u2009\\u00a0]*)(?:${unitsAlt})(?![A-Za-z])|(?<=\\()(?:${unitsAlt})(?=\\))|\\b(?:sin|cos|tan|log|ln)\\b)` +
    `|((?<![A-Za-z])${subAlt}(?![A-Za-z]))` +
    `|([θαμφηψωδ])` +
    `|((?<![A-Za-z·/])([${singleVars}])(?=\\s*[=·(+\\-−×→]|$|\\s)(?!\\s*(?:\\/s|\\/m)))`,
    'g'
  );

  return function tokenizeCanvasMath(input) {
    const src = String(input == null ? '' : input);
    const tokens = [];
    let lastIdx = 0;

    for (const m of src.matchAll(re)) {
      const idx = m.index ?? 0;
      if (idx > lastIdx) tokens.push({ kind: 'text', value: src.slice(lastIdx, idx) });
      if (m[1]) {
        tokens.push({ kind: 'text', value: m[1] });
      } else if (m[2]) {
        const sym = m[2];
        if (sym === 'm1g' || sym === 'm2g') {
          tokens.push({ kind: 'var', value: 'm' }, { kind: 'sub', value: sym[1] }, { kind: 'var', value: 'g' });
        } else if (sym === 'mg') {
          tokens.push({ kind: 'var', value: 'm' }, { kind: 'var', value: 'g' });
        } else if (sym === 'dx' || sym === 'dt') {
          tokens.push({ kind: 'text', value: 'd' }, { kind: 'var', value: sym[1] });
        } else if (Object.prototype.hasOwnProperty.call(subMap, sym)) {
          const [base, sub] = subMap[sym];
          tokens.push({ kind: 'var', value: base }, { kind: 'sub', value: sub });
        } else {
          tokens.push({ kind: 'text', value: sym });
        }
      } else if (m[3]) {
        tokens.push({ kind: 'var', value: m[3] });
      } else if (m[5]) {
        tokens.push({ kind: 'var', value: m[5] });
      }
      lastIdx = idx + m[0].length;
    }
    if (lastIdx < src.length) tokens.push({ kind: 'text', value: src.slice(lastIdx) });
    return tokens;
  };
}

export function makeCanvasMathOpts(tokenizeFn, extra = {}) {
  const noHalo = Boolean(extra.noHalo || extra.haloWidth === 0);
  return {
    ...extra,
    measureTextWidth(ctx, text, fontSize, weight, family) {
      const tokens = tokenizeFn(text);
      return measureMathTokens(ctx, tokens, fontSize, weight, family);
    },
    drawText(ctx, text, cx, cy, { fillColor, haloColor, haloWidth, fontSize, weight, family, align }) {
      const tokens = tokenizeFn(text);
      const effHalo = !noHalo && haloColor && haloWidth > 0 ? { color: haloColor, width: haloWidth } : null;
      drawMathTokens(ctx, tokens, cx, cy, fillColor, fontSize, weight, family, align, effHalo);
    }
  };
}
