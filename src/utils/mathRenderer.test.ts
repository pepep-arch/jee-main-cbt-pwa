import test from 'node:test';
import assert from 'node:assert/strict';
import { renderLatexOutsideTags } from './mathRenderer';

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

test('renderLatexOutsideTags preserves real HTML tags, base64 images, and inline SVGs', () => {
  const input =
    '<p>Given $a < 5$:</p><img src="data:image/png;base64,iVBORw0KGgo=" alt="diag" /><svg width="100" height="40" viewBox="0 0 100 40"><line x1="0" y1="20" x2="100" y2="20" /></svg>';
  const output = renderLatexOutsideTags(input);

  assert.match(output, /<p>Given /);
  assert.match(output, /<img src="data:image\/png;base64,iVBORw0KGgo=" alt="diag" \/>/);
  assert.match(output, /<svg width="100" height="40" viewBox="0 0 100 40"><line x1="0" y1="20" x2="100" y2="20" \/><\/svg>/);
  assert.match(output, /class="katex"/);
  assert.equal(output.includes('$a < 5$'), false);
});
