import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyMarkdownFormat,
  markdownToSafeHtml,
  stripMarkdownPreview,
} from './studyNotes';

test('markdownToSafeHtml renders formatting, lists, quotes, code, and safe links', () => {
  const html = markdownToSafeHtml(
    [
      '## Key Formula',
      'Use **conservation** with *care* and `v = u + at`.',
      '- Check units',
      '- Watch sign error',
      '1. Draw FBD',
      '2. Write $\\sum F = ma$',
      '> Remember $g = 9.8$',
      'See [NCERT](https://ncert.nic.in/textbook) for derivation.',
    ].join('\n')
  );

  assert.match(html, /<h4[^>]*>Key Formula<\/h4>/);
  assert.match(html, /<strong[^>]*>conservation<\/strong>/);
  assert.match(html, /<em>care<\/em>/);
  assert.match(html, /<code[^>]*>v = u \+ at<\/code>/);
  assert.match(html, /<ul[^>]*>.*<li>Check units<\/li>.*<li>Watch sign error<\/li>.*<\/ul>/);
  assert.match(html, /<ol[^>]*>.*<li>Draw FBD<\/li>.*\$\\sum F = ma\$.*<\/ol>/);
  assert.match(html, /<blockquote[^>]*>Remember \$g = 9\.8\$<\/blockquote>/);
  assert.match(html, /<a href="https:\/\/ncert\.nic\.in\/textbook"/);
});

test('markdownToSafeHtml escapes raw HTML and blocks javascript: links', () => {
  const html = markdownToSafeHtml(
    '<script>alert(1)</script> [click](javascript:alert(2)) <img src=x onerror=alert(3)>'
  );
  assert.ok(!html.includes('<script>'));
  assert.ok(!html.includes('<img'));
  assert.ok(!html.includes('href="javascript:'));
  assert.ok(html.includes('&lt;script&gt;'));
});

test('applyMarkdownFormat wraps selected text and inserts placeholders cleanly', () => {
  const bold = applyMarkdownFormat('Remember energy', 9, 15, 'bold');
  assert.equal(bold.nextValue, 'Remember **energy**');

  const bullet = applyMarkdownFormat('First line', 10, 10, 'bullet');
  assert.equal(bullet.nextValue, 'First line\n- Point to remember');

  const math = applyMarkdownFormat('', 0, 0, 'math');
  assert.equal(math.nextValue, '$v = u + at$');
});

test('stripMarkdownPreview produces compact searchable plain text', () => {
  assert.equal(
    stripMarkdownPreview('## **Sign Error** in [Gauss Law](https://example.com)'),
    'Sign Error in Gauss Law'
  );
});
