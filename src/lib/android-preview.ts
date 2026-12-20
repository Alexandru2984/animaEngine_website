/**
 * The Android preview APK the site offers, if any: src/data/android-preview.json,
 * written by scripts/android-preview.mjs from a release of the Android app's
 * own repository. `preview: null` means none is published, and the site says
 * Android is coming soon.
 */
import { z } from 'astro/zod';
import rawEntry from '../data/android-preview.json';
import { ANDROID_REPOSITORY } from '../data/android';

const REPO_URL = `https://github.com/${ANDROID_REPOSITORY}`;
const sha256 = z.string().regex(/^[0-9a-f]{64}$/);

const previewSchema = z
  .object({
    tag: z.string().regex(/^android-v\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?$/),
    version: z.string().min(1),
    publishedAt: z.iso.datetime(),
    prerelease: z.boolean(),
    releaseUrl: z.url().startsWith(`${REPO_URL}/releases/tag/`),
    fileName: z.string().regex(/^[\w.-]+-arm64-v8a\.apk$/),
    url: z.url().startsWith(`${REPO_URL}/releases/download/`),
    checksumUrl: z.url().startsWith(`${REPO_URL}/releases/download/`),
    size: z.number().int().positive(),
    sha256,
    certificateSha256: sha256,
  })
  .refine((p) => p.tag === `android-v${p.version}`, { message: 'version does not match the tag' })
  .refine((p) => p.url === `${REPO_URL}/releases/download/${p.tag}/${p.fileName}`, {
    message: 'url is not the file in the tag’s release',
  })
  .refine((p) => p.checksumUrl === `${p.url}.sha256`, { message: 'checksumUrl is not the file’s .sha256' });

const entrySchema = z.object({
  repository: z.literal(ANDROID_REPOSITORY),
  preview: previewSchema.nullable(),
});

export type AndroidPreview = z.infer<typeof previewSchema>;

/** Validates the entry; an invalid one fails the build rather than publish a broken link. */
export function parseAndroidPreview(data: unknown): AndroidPreview | null {
  const result = entrySchema.safeParse(data);
  if (!result.success) {
    throw new Error(`src/data/android-preview.json is invalid: ${result.error.message}`);
  }
  return result.data.preview;
}

let cached: { value: AndroidPreview | null } | undefined;

/** The committed entry, validated once per build. */
export function getAndroidPreview(): AndroidPreview | null {
  cached ??= { value: parseAndroidPreview(rawEntry) };
  return cached.value;
}
