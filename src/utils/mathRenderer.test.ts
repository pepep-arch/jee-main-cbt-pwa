import test from 'node:test';
import assert from 'node:assert/strict';
import {
  renderLatexOutsideTags,
  stripDangerousClassTokens,
  stripDangerousInlineStyle,
} from './mathRenderer';

test('renderLatexOutsideTags renders math inequalities with < and > without mistaking them for HTML tags', () => {
  const input = 'If $x^2 < 25$ and $y > 3$, find the range of $0 < x + y < 10$.';
  const output = renderLatexOutsideTags(input);

  // All three inline LaTeX blocks should be rendered by KaTeX with no raw $ delimiters left behind
  assert.equal(output.includes('$x^2'), false);
  assert.equal(output.includes('$y'), false);
  assert.equal(output.includes('$0'), false);
  assert.equal(output.includes('@@HTML_TAG_'), false);
  assert.match(output, /class="katex"/);
  assert.match(output, /25/);
});

test('renderLatexOutsideTags handles adjacent < and > across math delimiters without treating them as HTML tags', () => {
  const cases = [
    { input: '$a<b$ and $c>d$', expectedCount: 2 },
    { input: '$0<x$ and $y>1$', expectedCount: 2 },
    { input: '$a<b and c>d$', expectedCount: 1 },
  ];

  for (const { input, expectedCount } of cases) {
    const output = renderLatexOutsideTags(input);
    const katexMatches = output.match(/class="katex"/g) ?? [];
    assert.equal(
      katexMatches.length,
      expectedCount,
      `Expected ${expectedCount} KaTeX blocks for ${input}, got ${katexMatches.length}: ${output}`
    );
    assert.equal(output.includes('$'), false, `Raw $ remained for ${input}`);
    assert.match(output, /&lt;/, `Expected < rendered inside KaTeX for ${input}`);
    assert.match(output, /&gt;/, `Expected > rendered inside KaTeX for ${input}`);
  }
});

test('renderLatexOutsideTags supports < and > inside all math delimiters ($, $$, \\( \\), \\[ \\])', () => {
  const displayDollar = renderLatexOutsideTags('$$a<b \\text{ and } c>d$$');
  assert.match(displayDollar, /class="katex-display"/);
  assert.match(displayDollar, /&lt;/);
  assert.match(displayDollar, /&gt;/);
  assert.equal(displayDollar.includes('$$'), false);

  const inlineParen = renderLatexOutsideTags('\\(a<b\\) and \\(c>d\\)');
  assert.equal((inlineParen.match(/class="katex"/g) ?? []).length, 2);
  assert.equal(inlineParen.includes('\\('), false);
  assert.equal(inlineParen.includes('\\)'), false);

  const displayBracket = renderLatexOutsideTags('\\[0<x \\text{ and } y>1\\]');
  assert.match(displayBracket, /class="katex-display"/);
  assert.match(displayBracket, /&lt;/);
  assert.match(displayBracket, /&gt;/);
  assert.equal(displayBracket.includes('\\['), false);
  assert.equal(displayBracket.includes('\\]'), false);
});

test('renderLatexOutsideTags preserves real HTML tags, base64 images, and inline SVGs', () => {
  assert.equal(renderLatexOutsideTags('<b>bold</b>'), '<b>bold</b>');

  const mixed = renderLatexOutsideTags('<b>$a<b$</b> and <i>$c>d$</i>');
  assert.match(mixed, /^<b>/);
  assert.match(mixed, /<\/b> and <i>/);
  assert.match(mixed, /<\/i>$/);
  assert.equal((mixed.match(/class="katex"/g) ?? []).length, 2);

  const input =
    '<p>Given $a<b$ and $c>d$:</p><img src="data:image/png;base64,iVBORw0KGgo=" alt="$a<b$" /><svg width="100" height="40" viewBox="0 0 100 40"><line x1="0" y1="20" x2="100" y2="20" /><text x="10" y="15">$5</text></svg>';
  const output = renderLatexOutsideTags(input);

  assert.match(output, /<p>Given /);
  assert.match(output, /<img src="data:image\/png;base64,iVBORw0KGgo=" alt="\$a<b\$" \/>/);
  assert.match(
    output,
    /<svg width="100" height="40" viewBox="0 0 100 40"><line x1="0" y1="20" x2="100" y2="20" \/><text x="10" y="15">\$5<\/text><\/svg>/
  );
  assert.equal((output.match(/class="katex"/g) ?? []).length, 2);
  assert.equal(output.includes('$a<b$ and'), false);
});

test('stripDangerousInlineStyle and stripDangerousClassTokens block full-page overlay styles', () => {
  assert.equal(
    stripDangerousInlineStyle('position: fixed; inset: 0; z-index: 9999; color: red; font-weight: bold'),
    'color: red; font-weight: bold'
  );
  assert.equal(
    stripDangerousInlineStyle('background: url(https://evil.test/x.png); text-align: center'),
    'text-align: center'
  );
  assert.equal(
    stripDangerousClassTokens('fixed sm:fixed inset-0 z-50 my-3 flex justify-center h-screen'),
    'my-3 flex justify-center'
  );
});
