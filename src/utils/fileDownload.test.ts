import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ANDROID_SUBFOLDER_EXPORTS_OTHERS,
  ANDROID_SUBFOLDER_EXPORTS_TEST_RESULTS,
  inferExportSubfolder,
  parseDataUrl,
  sanitizeDownloadFilename,
} from './fileDownload.ts';

describe('fileDownload helpers', () => {
  it('sanitizes unsafe path and control characters while keeping extensions', () => {
    assert.equal(sanitizeDownloadFilename('../bad:name?.json'), '_bad_name_.json');
    assert.equal(sanitizeDownloadFilename('Sample Test_01.json'), 'Sample Test_01.json');
    assert.equal(sanitizeDownloadFilename('   '), 'jee-cbt-file');
  });

  it('routes test results, scorecards, and PDFs to exports/test results and others to exports/others', () => {
    assert.equal(
      inferExportSubfolder('Result_mock-1_2026.json', 'application/json'),
      ANDROID_SUBFOLDER_EXPORTS_TEST_RESULTS
    );
    assert.equal(
      inferExportSubfolder('JEE_Scorecard_mock-1.png', 'image/png'),
      ANDROID_SUBFOLDER_EXPORTS_TEST_RESULTS
    );
    assert.equal(
      inferExportSubfolder('UnsavedAttempt_123.json', 'application/json'),
      ANDROID_SUBFOLDER_EXPORTS_TEST_RESULTS
    );
    assert.equal(
      inferExportSubfolder('mock-report.pdf', 'application/pdf'),
      ANDROID_SUBFOLDER_EXPORTS_TEST_RESULTS
    );
    assert.equal(
      inferExportSubfolder('JEE_Main_CBT_Backup_2026.json', 'application/json'),
      ANDROID_SUBFOLDER_EXPORTS_OTHERS
    );
    assert.equal(
      inferExportSubfolder('Sample Test_01.json', 'application/json'),
      ANDROID_SUBFOLDER_EXPORTS_OTHERS
    );
    assert.equal(
      inferExportSubfolder('BugReport_123.json', 'application/json'),
      ANDROID_SUBFOLDER_EXPORTS_OTHERS
    );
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
