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

export function renderLatexOutsideTags(rawHtml: string): string {
  if (!rawHtml) return '';

  // Protect SVG and real HTML tags (opening/closing tags starting with a letter)
  // so math inequalities like `$x^2 < 25$ and $y > 3$` are never mistaken for HTML tags.
  const tagPlaceholders: string[] = [];
  const withoutTags = rawHtml.replace(/<(svg)[\s\S]*?<\/\1>|<\/?[a-zA-Z][^>]*>/gi, (match) => {
    const idx = tagPlaceholders.length;
    tagPlaceholders.push(match);
    return `@@HTML_TAG_${idx}@@`;
  });

  // 1. Display math: $$...$$ and \[...\]
  let processed = withoutTags.replace(/\$\$([\s\S]+?)\$\$/g, (_m, expr: string) =>
    renderLatexSegment(expr, true)
  );
  processed = processed.replace(/\\\[([\s\S]+?)\\\]/g, (_m, expr: string) =>
    renderLatexSegment(expr, true)
  );

  // 2. Inline math: $...$ (avoid matching empty $$ or escaped \$) and \(...\)
  processed = processed.replace(/(?<!\\)\$([^$\n]+?)(?<!\\)\$/g, (_m, expr: string) =>
    renderLatexSegment(expr, false)
  );
  processed = processed.replace(/\\\(([\s\S]+?)\\\)/g, (_m, expr: string) =>
    renderLatexSegment(expr, false)
  );

  // Restore original HTML/SVG tags
  processed = processed.replace(/@@HTML_TAG_(\d+)@@/g, (_m, idxStr: string) => {
    const idx = Number(idxStr);
    return tagPlaceholders[idx] ?? '';
  });

  return processed;
}

/**
 * Renders inline ($...$, \(...\)) and display ($$...$$, \[...\]) LaTeX expressions
 * while preserving embedded HTML, <svg> diagrams, and base64 <img> tags, then
 * sanitizes the final HTML with DOMPurify to block XSS vectors.
 */
export function renderMathHtml(rawHtml: string): string {
  if (!rawHtml) return '';
  const processed = renderLatexOutsideTags(rawHtml);

  // Strict DOMPurify sanitization supporting KaTeX MathML/HTML, inline SVG diagrams, and base64 data images
  const sanitized = DOMPurify.sanitize(processed, {
    USE_PROFILES: { html: true, svg: true, svgFilters: true, mathMl: true },
    ADD_TAGS: ['semantics', 'annotation', 'mrow', 'mi', 'mo', 'mn', 'msup', 'msub', 'mfrac', 'msqrt', 'mtable', 'mtr', 'mtd', 'mtext'],
    ADD_ATTR: ['style', 'class', 'xmlns', 'viewBox', 'preserveAspectRatio', 'marker-end', 'marker-start', 'stroke-dasharray', 'dominant-baseline', 'text-anchor'],
    FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form', 'foreignObject'],
    FORBID_ATTR: ['onerror', 'onload', 'onclick', 'onmouseover', 'onfocus', 'onblur'],
    ALLOWED_URI_REGEXP: /^(?:(?:https?:)|data:image\/(?:png|jpeg|jpg|gif|webp|svg\+xml);base64,|[^a-z]|[a-z+.\-]+(?:[^a-z+.\-:]|$))/i,
  });

  return sanitized;
}
