import { describe, expect, it } from 'vitest';
import { fillReleaseTokens, hasReleaseTokens } from '../src/lib/release-tokens';
import type { Release } from '../src/lib/releases';

const asset = (name: string) => ({
  name,
  url: `https://github.com/Alexandru2984/animaEngine/releases/download/v1.7.0/${name}`,
  size: 1,
  contentType: null,
  sha256: 'a'.repeat(64),
});

const release: Release = {
  tag: 'v1.7.0',
  version: '1.7.0',
  name: 'animaEngine 1.7.0',
  publishedAt: '2026-12-25T22:47:35Z',
  prerelease: false,
  url: 'https://github.com/Alexandru2984/animaEngine/releases/tag/v1.7.0',
  checksumsUrl: null,
  assets: [
    asset('anima-engine_1.7.0-1_amd64.deb'),
    asset('animaEngine-1.7.0-x86_64.AppImage'),
    asset('animaEngine-1.7.0-windows-x86_64-setup.exe'),
    asset('SHA256SUMS-v1.7.0.txt'),
  ],
};

describe('fillReleaseTokens', () => {
  it('puts in the latest release’s file names', () => {
    const text = 'sha256sum -c LATEST_SUMS\nsudo apt install ./LATEST_DEB\n./LATEST_APPIMAGE';
    expect(fillReleaseTokens(text, release)).toBe(
      'sha256sum -c SHA256SUMS-v1.7.0.txt\nsudo apt install ./anima-engine_1.7.0-1_amd64.deb\n./animaEngine-1.7.0-x86_64.AppImage',
    );
  });

  it('leaves text without tokens alone, even with no release', () => {
    expect(hasReleaseTokens('LATEST_DEBIAN and MY_LATEST_DEB')).toBe(false);
    expect(fillReleaseTokens('no tokens here', null)).toBe('no tokens here');
  });

  it('fails rather than show a token or a made-up name', () => {
    expect(() => fillReleaseTokens('LATEST_DEB', null)).toThrow(/no stable release/);
    const noAppImage = { ...release, assets: release.assets.filter((a) => !a.name.endsWith('.AppImage')) };
    expect(() => fillReleaseTokens('./LATEST_APPIMAGE', noAppImage)).toThrow(/no file for LATEST_APPIMAGE/);
  });
});
