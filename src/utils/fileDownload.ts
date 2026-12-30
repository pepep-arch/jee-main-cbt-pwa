export interface AndroidFileDownloaderBridge {
  saveBase64File?: (filename: string, mimeType: string, base64Data: string) => string;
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
  return typeof getAndroidDownloader()?.saveBase64File === 'function';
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

export async function downloadBlobFile(
  filename: string,
  blob: Blob
): Promise<'native' | 'downloaded'> {
  const safeName = sanitizeDownloadFilename(filename);
  const mimeType = blob.type || 'application/octet-stream';
  const bridge = getAndroidDownloader();

  if (typeof bridge?.saveBase64File === 'function') {
    const base64Data = await blobToBase64(blob);
    const result = bridge.saveBase64File(safeName, mimeType, base64Data);
    if (typeof result === 'string' && result.startsWith('error:')) {
      throw new Error(result.slice(6).trim() || 'Could not save file to Downloads.');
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
  fallbackMime = 'application/octet-stream'
): Promise<'native' | 'downloaded'> {
  const safeName = sanitizeDownloadFilename(filename);
  const bridge = getAndroidDownloader();

  if (typeof bridge?.saveBase64File === 'function') {
    const { mimeType, base64Data } = parseDataUrl(dataUrl, fallbackMime);
    const result = bridge.saveBase64File(safeName, mimeType, base64Data);
    if (typeof result === 'string' && result.startsWith('error:')) {
      throw new Error(result.slice(6).trim() || 'Could not save file to Downloads.');
    }
    return 'native';
  }

  triggerAnchorDownload(dataUrl, safeName);
  return 'downloaded';
}

export async function downloadJsonFile(
  filename: string,
  payload: unknown
): Promise<'native' | 'downloaded'> {
  const json = JSON.stringify(payload, null, 2);
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  return downloadBlobFile(filename, blob);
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
