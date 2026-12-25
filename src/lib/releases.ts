import { z } from 'astro/zod';
import rawManifest from '../data/releases.json';
import rawAndroidManifest from '../data/android-releases.json';
import { compareVersions } from './release-manifest.js';
import { ANDROID_REPOSITORY } from '../data/android';

const assetSchema = z.object({
  name: z.string().min(1),
  url: z.url().startsWith('https://github.com/'),
  size: z.number().int().nonnegative(),
  contentType: z.string().nullable(),
  sha256: z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .nullable(),
});

const releaseSchema = z.object({
  tag: z.string().min(1),
  version: z.string().min(1),
  name: z.string().min(1),
  publishedAt: z.iso.datetime(),
  prerelease: z.boolean(),
  url: z.url().startsWith('https://github.com/'),
  checksumsUrl: z.url().nullable(),
  assets: z.array(assetSchema),
});

export const manifestSchema = z.object({
  repository: z.string().regex(/^[\w.-]+\/[\w.-]+$/),
  updatedAt: z.iso.datetime(),
  releases: z.array(releaseSchema),
  tagsWithoutRelease: z.array(z.string()),
});

export type ReleaseAsset = z.infer<typeof assetSchema>;
export type Release = z.infer<typeof releaseSchema>;
export type ReleaseManifest = z.infer<typeof manifestSchema>;

/**
 * Validates manifest data. An invalid manifest fails the build rather than
 * publishing broken download links.
 */
export function parseManifest(data: unknown, file = 'src/data/releases.json'): ReleaseManifest {
  const result = manifestSchema.safeParse(data);
  if (!result.success) {
    throw new Error(`${file} is invalid: ${result.error.message}`);
  }
  return {
    ...result.data,
    releases: [...result.data.releases].sort((a, b) => compareVersions(b.version, a.version)),
  };
}

let cached: ReleaseManifest | undefined;

/** The committed manifest, validated once per build. */
export function getManifest(): ReleaseManifest {
  cached ??= parseManifest(rawManifest);
  return cached;
}

/**
 * The Android app's android-v* releases (src/data/android-releases.json), for
 * the files listed on /changelog/android/. Every link must be a file of its
 * own release in the Android repository.
 */
export function parseAndroidManifest(data: unknown): ReleaseManifest {
  const file = 'src/data/android-releases.json';
  const manifest = parseManifest(data, file);
  if (manifest.repository !== ANDROID_REPOSITORY) throw new Error(`${file} is not from ${ANDROID_REPOSITORY}`);
  const repo = `https://github.com/${ANDROID_REPOSITORY}/releases`;
  for (const release of manifest.releases) {
    if (!/^android-v\d/.test(release.tag) || release.url !== `${repo}/tag/${release.tag}`) {
      throw new Error(`${file}: ${release.tag} is not an Android release`);
    }
    for (const asset of release.assets) {
      if (!asset.url.startsWith(`${repo}/download/${release.tag}/`)) {
        throw new Error(`${file}: ${asset.name} is not a file of ${release.tag}`);
      }
    }
  }
  return manifest;
}

let cachedAndroid: ReleaseManifest | undefined;

/** The committed Android manifest, validated once per build. */
export function getAndroidManifest(): ReleaseManifest {
  cachedAndroid ??= parseAndroidManifest(rawAndroidManifest);
  return cachedAndroid;
}
