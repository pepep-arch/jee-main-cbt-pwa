export type NoteFormatAction =
  | 'bold'
  | 'italic'
  | 'code'
  | 'bullet'
  | 'numbered'
  | 'heading'
  | 'quote'
  | 'math';

/**
 * Escapes HTML special characters so raw markup inside study notes cannot execute or break layout.
 */
function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isSafeLinkUrl(url: string): boolean {
  const trimmed = url.trim();
  return /^https?:\/\/[^\s<>]+$/i.test(trimmed) || /^mailto:[^\s<>@]+@[^\s<>@]+$/i.test(trimmed);
}

/**
 * Converts inline markdown syntax (code, bold, italic, strikethrough, safe links)
 * while preserving inline LaTeX ($...$ and $$...$$) untouched for KaTeX rendering.
 */
function formatInlineMarkdown(escapedLine: string): string {
  const placeholders: string[] = [];
  const stash = (html: string): string => {
    const token = `\u0000SN${placeholders.length}\u0000`;
    placeholders.push(html);
    return token;
  };

  // 1. Protect inline code spans first so asterisks/dollars inside code stay literal
  let s = escapedLine.replace(/`([^`\n]+)`/g, (_m, code: string) =>
    stash(
      `<code class="rounded bg-slate-200/80 px-1 py-0.5 font-mono text-[0.9em] text-slate-900">${code}</code>`
    )
  );

  // 2. Protect display/inline math spans ($$...$$, \[...\], \(...\), unescaped $...$)
  //    and restore raw <, >, & for KaTeX (DOMPurify sanitizes final HTML)
  const unescapeForLatex = (raw: string) =>
    raw
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&amp;/g, '&');
  const isEscapedAt = (src: string, idx: number): boolean => {
    let backslashes = 0;
    for (let j = idx - 1; j >= 0 && src[j] === '\\'; j -= 1) {
      backslashes += 1;
    }
    return backslashes % 2 === 1;
  };
  s = s.replace(/\$\$([\s\S]+?)\$\$/g, (m, _inner: string, offset: number, src: string) =>
    isEscapedAt(src, offset) ? m : stash(unescapeForLatex(m))
  );
  s = s.replace(/\\\[([\s\S]+?)\\\]/g, (m, _inner: string, offset: number, src: string) =>
    isEscapedAt(src, offset) ? m : stash(unescapeForLatex(m))
  );
  s = s.replace(/\\\(([\s\S]+?)\\\)/g, (m, _inner: string, offset: number, src: string) =>
    isEscapedAt(src, offset) ? m : stash(unescapeForLatex(m))
  );
  // Match unescaped single $...$ spans without treating escaped \$ as a math delimiter
  {
    let out = '';
    let idx = 0;
    while (idx < s.length) {
      if (s[idx] === '$' && !isEscapedAt(s, idx) && s[idx + 1] !== '$') {
        let close = idx + 1;
        let found = -1;
        while (close < s.length && s[close] !== '\n') {
          if (s[close] === '$' && !isEscapedAt(s, close)) {
            found = close;
            break;
          }
          close += 1;
        }
        if (found > idx + 1) {
          out += stash(unescapeForLatex(s.slice(idx, found + 1)));
          idx = found + 1;
          continue;
        }
      }
      out += s[idx];
      idx += 1;
    }
    s = out;
  }

  // 3. Safe Markdown links: [label](https://example.com)
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, label: string, rawUrl: string) => {
    const unescapedUrl = rawUrl.replace(/&amp;/g, '&');
    if (!isSafeLinkUrl(unescapedUrl)) return `${label} (${rawUrl})`;
    return stash(
      `<a href="${escapeHtml(unescapedUrl)}" target="_blank" rel="noopener noreferrer" class="font-medium text-[#2563EB] underline underline-offset-2 hover:text-[#1E3A8A]">${label}</a>`
    );
  });

  // 4. Bold + Italic, Bold, Italic, Strikethrough
  s = s.replace(/\*\*\*([^*]+)\*\*\*/g, '<strong><em>$1</em></strong>');
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong class="font-semibold text-slate-900">$1</strong>');
  s = s.replace(/__([^_]+)__/g, '<strong class="font-semibold text-slate-900">$1</strong>');
  s = s.replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,!?:;]|$)/g, '$1<em>$2</em>');
  s = s.replace(/~~([^~]+)~~/g, '<del class="line-through opacity-75">$1</del>');

  // 5. Restore stashed spans
  return s.replace(/\u0000SN(\d+)\u0000/g, (_m, idx: string) => placeholders[Number(idx)] ?? '');
}

/**
 * Pure, DOM-free converter from private Markdown study notes to safe, styled HTML.
 * Escapes all raw HTML first, restricts links to http/https/mailto, and preserves LaTeX
 * delimiters for downstream KaTeX + DOMPurify rendering in the browser.
 */
export function markdownToSafeHtml(markdown: string): string {
  const normalized = (markdown ?? '').replace(/\r\n?/g, '\n').trim();
  if (!normalized) return '';

  const lines = normalized.split('\n');
  const blocks: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Fenced code block
    if (trimmed.startsWith('```')) {
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(escapeHtml(lines[i]));
        i += 1;
      }
      if (i < lines.length) i += 1;
      blocks.push(
        `<pre class="my-1.5 overflow-x-auto rounded-lg bg-slate-900/90 px-3 py-2 font-mono text-[11px] leading-relaxed text-slate-100"><code>${codeLines.join('\n')}</code></pre>`
      );
      continue;
    }

    // Headings (#, ##, ###)
    const headingMatch = /^(#{1,3})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const content = formatInlineMarkdown(escapeHtml(headingMatch[2]));
      const cls =
        level === 1
          ? 'text-sm font-bold text-slate-900'
          : level === 2
            ? 'text-[13px] font-bold text-slate-900'
            : 'text-xs font-bold text-slate-800';
      blocks.push(`<h${level + 2} class="${cls}">${content}</h${level + 2}>`);
      i += 1;
      continue;
    }

    // Blockquote
    if (/^>\s?/.test(trimmed)) {
      const quoteLines: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i].trim())) {
        quoteLines.push(formatInlineMarkdown(escapeHtml(lines[i].trim().replace(/^>\s?/, ''))));
        i += 1;
      }
      blocks.push(
        `<blockquote class="border-l-2 border-amber-400 pl-2.5 italic text-slate-700">${quoteLines.join('<br />')}</blockquote>`
      );
      continue;
    }

    // Unordered list (- or *)
    if (/^[-*]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*]\s+/.test(lines[i].trim())) {
        items.push(`<li>${formatInlineMarkdown(escapeHtml(lines[i].trim().replace(/^[-*]\s+/, '')))}</li>`);
        i += 1;
      }
      blocks.push(`<ul class="list-disc space-y-0.5 pl-4">${items.join('')}</ul>`);
      continue;
    }

    // Ordered list (1. 2. ...)
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(`<li>${formatInlineMarkdown(escapeHtml(lines[i].trim().replace(/^\d+\.\s+/, '')))}</li>`);
        i += 1;
      }
      blocks.push(`<ol class="list-decimal space-y-0.5 pl-4">${items.join('')}</ol>`);
      continue;
    }

    // Paragraph (join contiguous plain lines with <br />)
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !lines[i].trim().startsWith('```') &&
      !/^(#{1,3})\s+/.test(lines[i].trim()) &&
      !/^>\s?/.test(lines[i].trim()) &&
      !/^[-*]\s+/.test(lines[i].trim()) &&
      !/^\d+\.\s+/.test(lines[i].trim())
    ) {
      paraLines.push(formatInlineMarkdown(escapeHtml(lines[i].trim())));
      i += 1;
    }
    blocks.push(`<p>${paraLines.join('<br />')}</p>`);
  }

  return blocks.join('\n');
}

/**
 * Applies a markdown toolbar formatting snippet around the current textarea selection.
 */
export function applyMarkdownFormat(
  value: string,
  selectionStart: number,
  selectionEnd: number,
  action: NoteFormatAction
): { nextValue: string; nextStart: number; nextEnd: number } {
  const start = Math.max(0, Math.min(value.length, selectionStart));
  const end = Math.max(start, Math.min(value.length, selectionEnd));
  const selected = value.slice(start, end);
  const before = value.slice(0, start);
  const after = value.slice(end);

  const wrap = (prefix: string, suffix: string, placeholder: string) => {
    const content = selected || placeholder;
    const nextValue = `${before}${prefix}${content}${suffix}${after}`;
    return {
      nextValue,
      nextStart: start + prefix.length,
      nextEnd: start + prefix.length + content.length,
    };
  };

  const prefixLines = (prefix: string, placeholder: string) => {
    const needsLeadingNewline = before.length > 0 && !before.endsWith('\n');
    const lead = needsLeadingNewline ? '\n' : '';
    const content = selected || placeholder;
    const transformed = content
      .split('\n')
      .map((line, idx) =>
        prefix === '1. ' ? `${idx + 1}. ${line}` : `${prefix}${line}`
      )
      .join('\n');
    const nextValue = `${before}${lead}${transformed}${after}`;
    const insertStart = before.length + lead.length;
    return {
      nextValue,
      nextStart: insertStart,
      nextEnd: insertStart + transformed.length,
    };
  };

  switch (action) {
    case 'bold':
      return wrap('**', '**', 'key formula');
    case 'italic':
      return wrap('*', '*', 'note');
    case 'code':
      return wrap('`', '`', 'F = ma');
    case 'math':
      return wrap('$', '$', 'v = u + at');
    case 'bullet':
      return prefixLines('- ', 'Point to remember');
    case 'numbered':
      return prefixLines('1. ', 'Step');
    case 'heading':
      return prefixLines('### ', 'Key Concept');
    case 'quote':
      return prefixLines('> ', 'Watch out for sign error');
  }
}

/**
 * Strips basic markdown syntax for compact single-line previews and search indexing.
 */
export function stripMarkdownPreview(markdown: string): string {
  return (markdown ?? '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[#>*_`~]+/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}
