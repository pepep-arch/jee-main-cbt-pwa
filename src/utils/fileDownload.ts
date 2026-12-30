export type AndroidExportSubfolder =
  | 'backup'
  | 'exports/test results'
  | 'exports/others';

export const ANDROID_STORAGE_ROOT = 'Internal storage/jee cbt';
export const ANDROID_SUBFOLDER_BACKUP: AndroidExportSubfolder = 'backup';
export const ANDROID_SUBFOLDER_EXPORTS_TEST_RESULTS: AndroidExportSubfolder =
  'exports/test results';
export const ANDROID_SUBFOLDER_EXPORTS_OTHERS: AndroidExportSubfolder = 'exports/others';
export const DAILY_AUTO_BACKUP_FILENAME = 'jee-main-cbt-backup.json';

export interface AndroidFileDownloaderBridge {
  saveBase64File?: (filename: string, mimeType: string, base64Data: string) => string;
  saveBase64FileToFolder?: (
    filename: string,
    mimeType: string,
    base64Data: string,
    subfolder: string,
    overwrite: boolean
  ) => string;
  hasAllFilesAccess?: () => boolean;
  requestAllFilesAccess?: () => void;
  getStoragePaths?: () => string;
  openExternalUrl?: (url: string) => void;
}

declare global {
  interface Window {
    JeeCbtAndroidDownloader?: AndroidFileDownloaderBridge;
  }
}

export function sanitizeDownloadFilename(filename: string, fallback = 'jee-cbt-file'): string {
  const cleaned = filename
    .trim()
    .replace(/[<>:"/\\|?*\u0000-\u001f]+/g, '_')
    .replace(/^\.+/, '')
    .slice(0, 140);
  return cleaned || fallback;
}

export function inferExportSubfolder(
  filename: string,
  mimeType = ''
): AndroidExportSubfolder {
  const lowerName = filename.trim().toLowerCase();
  const lowerMime = mimeType.trim().toLowerCase();
  if (
    lowerName.startsWith('result_') ||
    lowerName.startsWith('jee_scorecard_') ||
    lowerName.startsWith('unsavedattempt_') ||
    lowerMime.includes('pdf') ||
    lowerName.endsWith('.pdf')
  ) {
    return ANDROID_SUBFOLDER_EXPORTS_TEST_RESULTS;
  }
  return ANDROID_SUBFOLDER_EXPORTS_OTHERS;
}

export function parseDataUrl(
  dataUrl: string,
  fallbackMime = 'application/octet-stream'
): { mimeType: string; base64Data: string } {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) {
    return { mimeType: fallbackMime, base64Data: dataUrl.trim() };
  }
  const header = dataUrl.slice(0, commaIdx);
  const body = dataUrl.slice(commaIdx + 1).trim();
  const mimeMatch = header.match(/^data:([^;,]+)/i);
  const mimeType = mimeMatch?.[1]?.trim() || fallbackMime;
  if (/;base64$/i.test(header)) {
    return { mimeType, base64Data: body };
  }
  // Non-base64 data URL fallback
  let decoded = body;
  try {
    decoded = decodeURIComponent(body);
  } catch {
    decoded = body;
  }
  const bytes = new TextEncoder().encode(decoded);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return { mimeType, base64Data: btoa(binary) };
}

export function getAndroidDownloader(): AndroidFileDownloaderBridge | null {
  if (typeof window === 'undefined') return null;
  const bridge = window.JeeCbtAndroidDownloader;
  return bridge && typeof bridge === 'object' ? bridge : null;
}

export function hasNativeAndroidDownloader(): boolean {
  const bridge = getAndroidDownloader();
  return (
    typeof bridge?.saveBase64FileToFolder === 'function' ||
    typeof bridge?.saveBase64File === 'function'
  );
}

export function hasNativeBackupFolderSupport(): boolean {
  return typeof getAndroidDownloader()?.saveBase64FileToFolder === 'function';
}

export function hasNativeAllFilesAccess(): boolean | null {
  const bridge = getAndroidDownloader();
  if (typeof bridge?.hasAllFilesAccess !== 'function') return null;
  try {
    return Boolean(bridge.hasAllFilesAccess());
  } catch {
    return false;
  }
}

export function requestNativeAllFilesAccess(): boolean {
  const bridge = getAndroidDownloader();
  if (typeof bridge?.requestAllFilesAccess !== 'function') return false;
  bridge.requestAllFilesAccess();
  return true;
}

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result !== 'string') {
        reject(new Error('Could not read file data for download.'));
        return;
      }
      resolve(parseDataUrl(reader.result, blob.type || 'application/octet-stream').base64Data);
    };
    reader.onerror = () => reject(new Error('Could not read file data for download.'));
    reader.readAsDataURL(blob);
  });
}

function triggerAnchorDownload(href: string, filename: string, revokeAfterMs?: number): void {
  const link = document.createElement('a');
  link.href = href;
  link.download = filename;
  link.rel = 'noopener';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  if (revokeAfterMs && revokeAfterMs > 0) {
    window.setTimeout(() => URL.revokeObjectURL(href), revokeAfterMs);
  }
}

function saveViaAndroidBridge(
  bridge: AndroidFileDownloaderBridge,
  safeName: string,
  mimeType: string,
  base64Data: string,
  subfolder: AndroidExportSubfolder,
  overwrite: boolean
): string {
  if (typeof bridge.saveBase64FileToFolder === 'function') {
    return bridge.saveBase64FileToFolder(safeName, mimeType, base64Data, subfolder, overwrite);
  }
  if (typeof bridge.saveBase64File === 'function') {
    return bridge.saveBase64File(safeName, mimeType, base64Data);
  }
  return 'error:Native file bridge unavailable.';
}

export async function downloadBlobFile(
  filename: string,
  blob: Blob,
  subfolder?: AndroidExportSubfolder
): Promise<'native' | 'downloaded'> {
  const safeName = sanitizeDownloadFilename(filename);
  const mimeType = blob.type || 'application/octet-stream';
  const targetSubfolder = subfolder ?? inferExportSubfolder(safeName, mimeType);
  const bridge = getAndroidDownloader();

  if (
    typeof bridge?.saveBase64FileToFolder === 'function' ||
    typeof bridge?.saveBase64File === 'function'
  ) {
    const base64Data = await blobToBase64(blob);
    const result = saveViaAndroidBridge(
      bridge,
      safeName,
      mimeType,
      base64Data,
      targetSubfolder,
      false
    );
    if (typeof result === 'string' && result.startsWith('error:')) {
      throw new Error(result.slice(6).trim() || 'Could not save file on device.');
    }
    return 'native';
  }

  const url = URL.createObjectURL(blob);
  triggerAnchorDownload(url, safeName, 15_000);
  return 'downloaded';
}

export async function downloadDataUrlFile(
  filename: string,
  dataUrl: string,
  fallbackMime = 'application/octet-stream',
  subfolder?: AndroidExportSubfolder
): Promise<'native' | 'downloaded'> {
  const safeName = sanitizeDownloadFilename(filename);
  const bridge = getAndroidDownloader();

  if (
    typeof bridge?.saveBase64FileToFolder === 'function' ||
    typeof bridge?.saveBase64File === 'function'
  ) {
    const { mimeType, base64Data } = parseDataUrl(dataUrl, fallbackMime);
    const targetSubfolder = subfolder ?? inferExportSubfolder(safeName, mimeType);
    const result = saveViaAndroidBridge(
      bridge,
      safeName,
      mimeType,
      base64Data,
      targetSubfolder,
      false
    );
    if (typeof result === 'string' && result.startsWith('error:')) {
      throw new Error(result.slice(6).trim() || 'Could not save file on device.');
    }
    return 'native';
  }

  triggerAnchorDownload(dataUrl, safeName);
  return 'downloaded';
}

export async function downloadJsonFile(
  filename: string,
  payload: unknown,
  subfolder?: AndroidExportSubfolder
): Promise<'native' | 'downloaded'> {
  const json = JSON.stringify(payload, null, 2);
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  return downloadBlobFile(filename, blob, subfolder);
}

export async function saveAutoBackupJsonToDevice(
  payload: unknown,
  filename: string = DAILY_AUTO_BACKUP_FILENAME
): Promise<{ status: 'ok' | 'needs_permission' | 'unsupported' | 'error'; detail: string }> {
  const bridge = getAndroidDownloader();
  if (typeof bridge?.saveBase64FileToFolder !== 'function') {
    return {
      status: 'unsupported',
      detail: 'Direct device folder backup is available in the Android APK.',
    };
  }
  const safeName = sanitizeDownloadFilename(filename, DAILY_AUTO_BACKUP_FILENAME);
  const json = JSON.stringify(payload, null, 2);
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  const base64Data = await blobToBase64(blob);
  const result = bridge.saveBase64FileToFolder(
    safeName,
    'application/json',
    base64Data,
    ANDROID_SUBFOLDER_BACKUP,
    true
  );
  if (typeof result === 'string' && result.startsWith('needs_permission:')) {
    return {
      status: 'needs_permission',
      detail: result.slice('needs_permission:'.length).trim(),
    };
  }
  if (typeof result === 'string' && result.startsWith('error:')) {
    return {
      status: 'error',
      detail: result.slice('error:'.length).trim() || 'Could not update daily backup file.',
    };
  }
  return {
    status: 'ok',
    detail:
      typeof result === 'string' && result.startsWith('ok:')
        ? result.slice(3).trim()
        : `${ANDROID_STORAGE_ROOT}/${ANDROID_SUBFOLDER_BACKUP}/${safeName}`,
  };
}

export function openExternalDownloadUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!/^https?:\/\//i.test(trimmed)) return false;
  const bridge = getAndroidDownloader();
  if (typeof bridge?.openExternalUrl === 'function') {
    bridge.openExternalUrl(trimmed);
    return true;
  }
  return false;
}
