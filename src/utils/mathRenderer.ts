import katex from 'katex';
import DOMPurify from 'dompurify';

function renderLatexSegment(expr: string, displayMode: boolean): string {
  try {
    return katex.renderToString(expr.trim(), {
      displayMode,
      throwOnError: false,
      strict: false,
      trust: false,
    });
  } catch {
    return displayMode ? `$$${expr}$$` : `$${expr}$`;
  }
}

function isEscaped(str: string, index: number): boolean {
  let backslashes = 0;
  for (let i = index - 1; i >= 0 && str[i] === '\\'; i -= 1) {
    backslashes += 1;
  }
  return backslashes % 2 === 1;
}

function findUnescapedDelimiter(
  str: string,
  delimiter: string,
  fromIndex: number,
  allowNewline: boolean
): number {
  let i = fromIndex;
  while (i < str.length) {
    const ch = str[i];
    if (!allowNewline && ch === '\n') {
      return -1;
    }
    if (str.startsWith(delimiter, i) && !isEscaped(str, i)) {
      return i;
    }
    i += 1;
  }
  return -1;
}

const SVG_BLOCK_RE =
  /^<svg(?:\s+(?:"[^"]*"|'[^']*'|[^>"'])*)?\s*(?:\/>|>[\s\S]*?<\/svg\s*>)/i;
const HTML_COMMENT_RE = /^<!--[\s\S]*?-->/;
const HTML_TAG_RE =
  /^<\/?[a-zA-Z][a-zA-Z0-9:-]*(?:\s+(?:"[^"]*"|'[^']*'|[^>"'])*)?\s*\/?>/;

const TRAILING_INLINE_PUNCT_RE = /^([,.;:?!)\]]+)/;
const TRAILING_DISPLAY_PUNCT_RE = /^[ \t]*([,.;:?!])/;

function hasUnescapedPercent(expr: string): boolean {
  for (let idx = 0; idx < expr.length; idx += 1) {
    if (expr[idx] === '%' && !isEscaped(expr, idx)) return true;
  }
  return false;
}

function renderDisplayWithTrailingPunct(
  expr: string,
  rawHtml: string,
  afterIdx: number
): { html: string; nextIdx: number } {
  const punctMatch = TRAILING_DISPLAY_PUNCT_RE.exec(rawHtml.slice(afterIdx));
  if (punctMatch) {
    const trimmed = expr.trimEnd();
    if (trimmed && !trimmed.endsWith('\\\\') && !hasUnescapedPercent(trimmed)) {
      return {
        html: renderLatexSegment(`${trimmed}\\text{${punctMatch[1]}}`, true),
        nextIdx: afterIdx + punctMatch[0].length,
      };
    }
  }
  return {
    html: renderLatexSegment(expr, true),
    nextIdx: afterIdx,
  };
}

function renderInlineWithTrailingPunct(
  expr: string,
  rawHtml: string,
  afterIdx: number
): { html: string; nextIdx: number } {
  const punctMatch = TRAILING_INLINE_PUNCT_RE.exec(rawHtml.slice(afterIdx));
  if (!punctMatch) {
    return { html: renderLatexSegment(expr, false), nextIdx: afterIdx };
  }
  const punct = punctMatch[1];
  const trimmed = expr.trimEnd();
  if (
    /^[.,;:?!]$/.test(punct) &&
    trimmed &&
    !trimmed.endsWith('\\\\') &&
    !hasUnescapedPercent(trimmed)
  ) {
    return {
      html: renderLatexSegment(`${trimmed}\\text{${punct}}`, false),
      nextIdx: afterIdx + punct.length,
    };
  }
  const katexHtml = renderLatexSegment(expr, false);
  return {
    html: `<span class="math-punct-group" style="white-space:nowrap">${katexHtml}${punct}</span>`,
    nextIdx: afterIdx + punct.length,
  };
}

/**
 * Single-pass left-to-right scanner that preserves real HTML, SVG, and <img> tags
 * while rendering math delimiters ($$...$$, \[...\], $...$, \(...\)) before any
 * `<` or `>` inside math expressions can be mistaken for an HTML tag.
 */
export function renderLatexOutsideTags(rawHtml: string): string {
  if (!rawHtml) return '';

  let out = '';
  let i = 0;
  let codeDepth = 0;
  const len = rawHtml.length;

  while (i < len) {
    const ch = rawHtml[i];

    // 1. Real SVG blocks, HTML comments, and HTML tags (outside math delimiters)
    if (ch === '<') {
      const rest = rawHtml.slice(i);
      const svgMatch = SVG_BLOCK_RE.exec(rest);
      if (svgMatch) {
        out += svgMatch[0];
        i += svgMatch[0].length;
        continue;
      }

      const commentMatch = HTML_COMMENT_RE.exec(rest);
      if (commentMatch) {
        out += commentMatch[0];
        i += commentMatch[0].length;
        continue;
      }

      const tagMatch = HTML_TAG_RE.exec(rest);
      if (tagMatch) {
        const tagText = tagMatch[0];
        const tagNameMatch = /^<(\/?)(code|pre)\b/i.exec(tagText);
        if (tagNameMatch && !tagText.endsWith('/>')) {
          if (tagNameMatch[1] === '/') {
            codeDepth = Math.max(0, codeDepth - 1);
          } else {
            codeDepth += 1;
          }
        }
        out += tagText;
        i += tagText.length;
        continue;
      }

      out += ch;
      i += 1;
      continue;
    }

    if (codeDepth > 0) {
      out += ch;
      i += 1;
      continue;
    }

    // 2. Backslash-prefixed math delimiters: \[...\], \(...\), and escaped \$
    if (ch === '\\') {
      if (rawHtml[i + 1] === '$' && !isEscaped(rawHtml, i)) {
        out += '\\$';
        i += 2;
        continue;
      }

      if (rawHtml[i + 1] === '[' && !isEscaped(rawHtml, i)) {
        const closeIdx = findUnescapedDelimiter(rawHtml, '\\]', i + 2, true);
        if (closeIdx > i + 2) {
          const res = renderDisplayWithTrailingPunct(
            rawHtml.slice(i + 2, closeIdx),
            rawHtml,
            closeIdx + 2
          );
          out += res.html;
          i = res.nextIdx;
          continue;
        }
        out += '\\[';
        i += 2;
        continue;
      }

      if (rawHtml[i + 1] === '(' && !isEscaped(rawHtml, i)) {
        const closeIdx = findUnescapedDelimiter(rawHtml, '\\)', i + 2, true);
        if (closeIdx > i + 2) {
          const res = renderInlineWithTrailingPunct(
            rawHtml.slice(i + 2, closeIdx),
            rawHtml,
            closeIdx + 2
          );
          out += res.html;
          i = res.nextIdx;
          continue;
        }
        out += '\\(';
        i += 2;
        continue;
      }

      out += ch;
      i += 1;
      continue;
    }

    // 3. Dollar-prefixed math delimiters: $$...$$ (display) and $...$ (inline)
    if (ch === '$' && !isEscaped(rawHtml, i)) {
      if (rawHtml[i + 1] === '$') {
        const closeIdx = findUnescapedDelimiter(rawHtml, '$$', i + 2, true);
        if (closeIdx > i + 2) {
          const res = renderDisplayWithTrailingPunct(
            rawHtml.slice(i + 2, closeIdx),
            rawHtml,
            closeIdx + 2
          );
          out += res.html;
          i = res.nextIdx;
          continue;
        }
        out += '$$';
        i += 2;
        continue;
      }

      const closeIdx = findUnescapedDelimiter(rawHtml, '$', i + 1, false);
      if (closeIdx > i + 1) {
        const res = renderInlineWithTrailingPunct(
          rawHtml.slice(i + 1, closeIdx),
          rawHtml,
          closeIdx + 1
        );
        out += res.html;
        i = res.nextIdx;
        continue;
      }

      out += '$';
      i += 1;
      continue;
    }

    // 4. Plain text run up to next special character
    let nextSpecial = i + 1;
    while (
      nextSpecial < len &&
      rawHtml[nextSpecial] !== '<' &&
      rawHtml[nextSpecial] !== '$' &&
      rawHtml[nextSpecial] !== '\\'
    ) {
      nextSpecial += 1;
    }
    out += rawHtml.slice(i, nextSpecial);
    i = nextSpecial;
  }

  return out;
}

const DANGEROUS_STYLE_PROP_RE =
  /^\s*(?:position|top|right|bottom|left|inset|inset-block|inset-inline|z-index|transform-origin|pointer-events)\s*$/i;
const DANGEROUS_CLASS_TOKEN_RE =
  /^(?:fixed|sticky|inset-|top-|right-|bottom-|left-|z-|h-screen|w-screen|min-h-screen|max-h-screen|min-w-screen|pointer-events-)/i;

export function stripDangerousInlineStyle(styleValue: string): string {
  return styleValue
    .split(';')
    .map((decl) => decl.trim())
    .filter(Boolean)
    .filter((decl) => {
      const colonIdx = decl.indexOf(':');
      if (colonIdx <= 0) return false;
      const prop = decl.slice(0, colonIdx).trim();
      const val = decl.slice(colonIdx + 1).trim();
      if (DANGEROUS_STYLE_PROP_RE.test(prop)) return false;
      if (/url\s*\(|expression\s*\(/i.test(val)) return false;
      return true;
    })
    .join('; ');
}

export function stripDangerousClassTokens(classValue: string): string {
  return classValue
    .split(/\s+/)
    .map((tok) => tok.trim())
    .filter(Boolean)
    .filter((tok) => !DANGEROUS_CLASS_TOKEN_RE.test(tok.replace(/^[a-z0-9-]+:/i, '')))
    .join(' ');
}

let purifyHooksRegistered = false;
const MATH_HTML_CACHE_LIMIT = 600;
const mathHtmlCache = new Map<string, string>();

function ensurePurifyOverlayHooks(): void {
  if (purifyHooksRegistered || typeof DOMPurify?.addHook !== 'function') return;
  purifyHooksRegistered = true;
  DOMPurify.addHook('uponSanitizeAttribute', (node, data) => {
    const attrName = data.attrName;
    if (attrName !== 'style' && attrName !== 'class') return;
    if (typeof data.attrValue !== 'string') return;
    const isKatexNode =
      node instanceof Element &&
      Boolean(node.closest('.katex, .katex-display, math'));
    if (isKatexNode) return;
    if (attrName === 'style') {
      data.attrValue = stripDangerousInlineStyle(data.attrValue);
    } else {
      data.attrValue = stripDangerousClassTokens(data.attrValue);
    }
  });
}

/**
 * Renders inline ($...$, \(...\)) and display ($$...$$, \[...\]) LaTeX expressions
 * while preserving embedded HTML, <svg> diagrams, and base64 <img> tags, then
 * sanitizes the final HTML with DOMPurify to block XSS and UI-overlay vectors.
 * Results are cached in a bounded LRU map to eliminate repeat KaTeX/DOMPurify work.
 */
export function renderMathHtml(rawHtml: string): string {
  if (!rawHtml) return '';
  const cached = mathHtmlCache.get(rawHtml);
  if (cached !== undefined) {
    // Refresh recency for simple LRU eviction
    mathHtmlCache.delete(rawHtml);
    mathHtmlCache.set(rawHtml, cached);
    return cached;
  }
  ensurePurifyOverlayHooks();
  const processed = renderLatexOutsideTags(rawHtml);

  // Strict DOMPurify sanitization supporting KaTeX MathML/HTML, inline SVG diagrams, and base64 data images
  const sanitized = DOMPurify.sanitize(processed, {
    USE_PROFILES: { html: true, svg: true, svgFilters: true, mathMl: true },
    ADD_TAGS: ['semantics', 'annotation', 'mrow', 'mi', 'mo', 'mn', 'msup', 'msub', 'mfrac', 'msqrt', 'mtable', 'mtr', 'mtd', 'mtext'],
    ADD_ATTR: ['style', 'class', 'xmlns', 'viewBox', 'preserveAspectRatio', 'marker-end', 'marker-start', 'stroke-dasharray', 'dominant-baseline', 'text-anchor', 'colspan', 'rowspan'],
    FORBID_TAGS: ['script', 'style', 'iframe', 'object', 'embed', 'form', 'foreignObject'],
    FORBID_ATTR: ['onerror', 'onload', 'onclick', 'onmouseover', 'onfocus', 'onblur'],
    ALLOWED_URI_REGEXP: /^(?:(?:https?:)|data:image\/(?:png|jpeg|jpg|gif|webp|svg\+xml);base64,|[^a-z]|[a-z+.\-]+(?:[^a-z+.\-:]|$))/i,
  });

  const result = sanitized.replace(
    /<table\b[^>]*>[\s\S]*?<\/table>/gi,
    (tableHtml) => `<div class="math-table-scroll">${tableHtml}</div>`
  );
  if (mathHtmlCache.size >= MATH_HTML_CACHE_LIMIT) {
    const oldestKey = mathHtmlCache.keys().next().value;
    if (oldestKey !== undefined) mathHtmlCache.delete(oldestKey);
  }
  mathHtmlCache.set(rawHtml, result);
  return result;
}
