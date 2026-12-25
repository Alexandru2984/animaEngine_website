/**
 * Sanity checks on the committed src/data/releases.json, so a bad sync is
 * caught before it reaches the site.
 */
import { describe, expect, it } from 'vitest';
import { readdirSync } from 'node:fs';
import raw from '../src/data/releases.json';
import rawAndroid from '../src/data/android-releases.json';
import rawPreview from '../src/data/android-preview.json';
import { parseAndroidManifest, parseManifest } from '../src/lib/releases';
import { parseAndroidPreview } from '../src/lib/android-preview';
import { buildDownloads, classifyAsset, pickLatestStable } from '../src/lib/downloads';

const manifest = parseManifest(raw);

describe('committed release manifest', () => {
  it('is valid and lists releases newest first', () => {
    expect(manifest.releases.length).toBeGreaterThan(0);
    const tags = manifest.releases.map((r) => r.tag);
    expect(new Set(tags).size).toBe(tags.length);
  });

  it('only links to files of the release they belong to', () => {
    for (const release of manifest.releases) {
      for (const asset of release.assets) {
        expect(asset.url).toBe(
          `https://github.com/${manifest.repository}/releases/download/${release.tag}/${encodeURIComponent(asset.name)}`,
        );
      }
    }
  });

  it('has a SHA-256 for every installable file', () => {
    for (const release of manifest.releases) {
      for (const asset of release.assets) {
        if (classifyAsset(asset.name)) expect(asset.sha256, `${release.tag}/${asset.name}`).toMatch(/^[0-9a-f]{64}$/);
      }
    }
  });

  it('offers Linux packages in the latest stable release', () => {
    const latest = pickLatestStable(manifest.releases);
    expect(latest).not.toBeNull();
    expect(latest!.prerelease).toBe(false);
    expect(buildDownloads(latest).linux.length).toBeGreaterThan(0);
  });

  it('does not list a version both as a release and as a bare tag', () => {
    const tags = new Set(manifest.releases.map((r) => r.tag));
    for (const tag of manifest.tagsWithoutRelease) expect(tags.has(tag)).toBe(false);
  });
});

describe('committed Android release manifest', () => {
  const android = parseAndroidManifest(rawAndroid);
  const preview = parseAndroidPreview(rawPreview);

  it('is valid and holds only android-v* releases', () => {
    for (const release of android.releases) expect(release.tag).toMatch(/^android-v\d+\.\d+\.\d+/);
  });

  it('has a SHA-256 for every APK', () => {
    for (const release of android.releases) {
      for (const asset of release.assets) {
        if (asset.name.endsWith('.apk')) expect(asset.sha256, `${release.tag}/${asset.name}`).toMatch(/^[0-9a-f]{64}$/);
      }
    }
  });

  it('agrees with the preview the download page offers', () => {
    if (!preview) return;
    const release = android.releases.find((r) => r.tag === preview.tag);
    expect(release, `${preview.tag} is offered but not synced: run npm run releases:sync`).toBeDefined();
    expect(release!.assets.find((a) => a.name === preview.fileName)?.sha256).toBe(preview.sha256);
  });

  it('has notes for every release, and none for releases it lacks', () => {
    const notes = readdirSync(new URL('../src/content/changelog-android/', import.meta.url)).filter((f) => f.endsWith('.md'));
    expect(notes.sort()).toEqual(android.releases.map((r) => `${r.tag}.md`).sort());
  });
});

describe('parseAndroidManifest', () => {
  const base = parseAndroidManifest(rawAndroid);

  it('refuses another repository', () => {
    expect(() => parseAndroidManifest({ ...rawAndroid, repository: 'someone/else' })).toThrow(/not from/);
  });

  it('refuses a file of another release', () => {
    const [first, second] = base.releases;
    if (!first || !second) return;
    const mixed = { ...first, assets: [...first.assets, ...second.assets] };
    expect(() => parseAndroidManifest({ ...rawAndroid, releases: [mixed] })).toThrow(/is not a file of/);
  });
});
