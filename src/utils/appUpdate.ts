export const APP_ANDROID_REPO = 'pepep-arch/jee-main-cbt-android';
export const APP_RELEASES_API = `https://api.github.com/repos/${APP_ANDROID_REPO}/releases/latest`;
export const APP_RELEASES_PAGE = `https://github.com/${APP_ANDROID_REPO}/releases/latest`;

export interface ApkUpdateInfo {
  status: 'available' | 'error';
  latestVersion?: string;
  downloadUrl?: string;
  releaseUrl: string;
  message: string;
}

export async function fetchLatestApkRelease(): Promise<ApkUpdateInfo> {
  try {
    const res = await fetch(APP_RELEASES_API, {
      headers: { Accept: 'application/vnd.github+json' },
    });
    if (!res.ok) {
      return {
        status: 'error',
        message: 'No published APK release found yet. Use the latest build link below.',
        releaseUrl: `https://github.com/${APP_ANDROID_REPO}/actions`,
      };
    }
    const data = (await res.json()) as {
      tag_name?: string;
      name?: string;
      html_url?: string;
      assets?: Array<{ name?: string; browser_download_url?: string }>;
    };
    const apkAsset = Array.isArray(data.assets)
      ? data.assets.find(
          (a) =>
            typeof a.name === 'string' &&
            a.name.toLowerCase().endsWith('.apk') &&
            typeof a.browser_download_url === 'string'
        )
      : undefined;
    const latestVersion = data.tag_name || data.name || 'Latest Build';
    return {
      status: 'available',
      latestVersion,
      downloadUrl: apkAsset?.browser_download_url || data.html_url || APP_RELEASES_PAGE,
      releaseUrl: data.html_url || APP_RELEASES_PAGE,
      message: apkAsset
        ? `Direct APK ready (${latestVersion})`
        : `Latest release found (${latestVersion})`,
    };
  } catch {
    return {
      status: 'error',
      message: 'Could not reach update server. Check your internet connection.',
      releaseUrl: APP_RELEASES_PAGE,
    };
  }
}
