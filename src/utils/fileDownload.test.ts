import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseDataUrl, sanitizeDownloadFilename } from './fileDownload.ts';

describe('fileDownload helpers', () => {
  it('sanitizes unsafe path and control characters while keeping extensions', () => {
    assert.equal(sanitizeDownloadFilename('../bad:name?.json'), '_bad_name_.json');
    assert.equal(sanitizeDownloadFilename('Sample Test_01.json'), 'Sample Test_01.json');
    assert.equal(sanitizeDownloadFilename('   '), 'jee-cbt-file');
  });

  it('parses base64 and plain data URLs', () => {
    assert.deepEqual(parseDataUrl('data:image/png;base64,iVBORw0KGgo='), {
      mimeType: 'image/png',
      base64Data: 'iVBORw0KGgo=',
    });
    assert.deepEqual(parseDataUrl('data:application/json,{"ok":true}'), {
      mimeType: 'application/json',
      base64Data: btoa('{"ok":true}'),
    });
  });

  it('falls back to raw body when non-base64 data URL contains unescaped percent', () => {
    assert.deepEqual(parseDataUrl('data:text/plain,Score 95%'), {
      mimeType: 'text/plain',
      base64Data: btoa('Score 95%'),
    });
  });
});
