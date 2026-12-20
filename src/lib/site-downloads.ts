/** Download data for pages, computed once at build time from the manifest. */
import { buildDownloads, FORMAT_INFO, pickLatestStable, type DownloadOption, type DownloadsByOS, type PlatformOS } from './downloads';
import { getManifest, type Release } from './releases';
import { getAndroidPreview, type AndroidPreview } from './android-preview';
import { environments, STATUS_LABELS, type SupportStatus } from '../data/platforms';
import { androidApp } from '../data/android';

export interface OSInfo {
  name: string;
  status: SupportStatus;
  statusLabel: string;
  note: string;
}

const androidRow = environments.find((e) => e.id === 'android');
const androidStatus: SupportStatus = androidRow?.status ?? 'coming-soon';

/**
 * The warning shown before the Android download button, wherever it appears
 * (site-download.md, the preview's opening paragraph).
 */
export const ANDROID_PREVIEW_WARNING =
  'It is not on Google Play yet. It works, but it may have bugs, and things may change from one version to the next. Installing it takes your permission, and the floating characters ask for more.';

/** Per-OS status, shared with the client script through the JSON payload. */
export const OS_INFO: Record<PlatformOS, OSInfo> = {
  linux: {
    name: 'Linux',
    status: 'stable',
    statusLabel: STATUS_LABELS.stable,
    note: 'Packages for x86_64. On GNOME and KDE Wayland sessions the overlay runs through XWayland automatically.',
  },
  windows: {
    name: 'Windows',
    status: 'experimental',
    statusLabel: STATUS_LABELS.experimental,
    note:
      environments.find((e) => e.id === 'windows')?.notes ??
      'New in 1.5 and tested under Wine only so far. The files are not signed yet.',
  },
  android: {
    name: 'Android',
    status: androidStatus,
    statusLabel: STATUS_LABELS[androidStatus],
    note: androidRow?.notes ?? 'An Android version is coming soon.',
  },
  macos: {
    name: 'macOS',
    status: 'unsupported',
    statusLabel: STATUS_LABELS.unsupported,
    note: environments.find((e) => e.id === 'macos')?.notes ?? 'macOS is not supported.',
  },
};

export interface DownloadContext {
  latest: Release | null;
  downloads: DownloadsByOS;
  releasesUrl: string;
  repository: string;
  /** The Android preview APK, from the Android app's own repository. */
  android: AndroidPreview | null;
}

/** The Android preview as a download option, like the desktop's files. */
export function androidOption(preview: AndroidPreview): DownloadOption {
  return {
    os: 'android',
    arch: 'aarch64',
    format: 'apk',
    id: 'android-apk-aarch64',
    label: FORMAT_INFO.apk.label,
    summary: `For 64-bit phones with Android ${androidApp.minAndroid} or later.`,
    fileName: preview.fileName,
    url: preview.url,
    size: preview.size,
    sha256: preview.sha256,
  };
}

export function getDownloadContext(): DownloadContext {
  const manifest = getManifest();
  const latest = pickLatestStable(manifest.releases);
  const android = getAndroidPreview();
  return {
    latest,
    // Android files come from the Android app's repository only, never from
    // a desktop release.
    downloads: { ...buildDownloads(latest), android: android ? [androidOption(android)] : [] },
    releasesUrl: `https://github.com/${manifest.repository}/releases`,
    repository: manifest.repository,
    android,
  };
}

/** What the browser-side download picker receives (see src/scripts/downloads.ts). */
export interface PickerPayload {
  version: string | null;
  releaseUrl: string;
  releasesUrl: string;
  checksumsUrl: string | null;
  downloads: DownloadsByOS;
  os: Record<PlatformOS, OSInfo>;
  /** What the Android suggestion needs beyond the file itself. */
  android: { version: string; certificateSha256: string; warning: string } | null;
}

export function pickerPayload(ctx: DownloadContext): PickerPayload {
  return {
    version: ctx.latest?.version ?? null,
    releaseUrl: ctx.latest?.url ?? ctx.releasesUrl,
    releasesUrl: ctx.releasesUrl,
    checksumsUrl: ctx.latest?.checksumsUrl ?? null,
    downloads: ctx.downloads,
    os: OS_INFO,
    android: ctx.android
      ? { version: ctx.android.version, certificateSha256: ctx.android.certificateSha256, warning: ANDROID_PREVIEW_WARNING }
      : null,
  };
}

/** Serialises JSON for a non-executed <script type="application/json"> block. */
export function jsonForHtml(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');
}
