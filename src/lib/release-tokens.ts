/**
 * File names of the latest release inside hand-written guides. A guide writes
 * LATEST_DEB, LATEST_APPIMAGE or LATEST_SUMS where a command names a file, and
 * the build puts in the file of the latest stable release (src/data/releases.json),
 * so the commands follow every release by themselves.
 */
import { buildDownloads } from './downloads';
import type { Release } from './releases';

const TOKEN = /\bLATEST_(?:DEB|APPIMAGE|SUMS)\b/g;

/** Whether a guide names any of the latest release's files. */
export function hasReleaseTokens(text: string): boolean {
  return new RegExp(TOKEN.source).test(text);
}

/**
 * Puts the latest release's file names in place of the tokens. Throws when a
 * token has no file to stand for, so a guide never shows a token or a
 * made-up name.
 */
export function fillReleaseTokens(text: string, release: Release | null): string {
  if (!hasReleaseTokens(text)) return text;
  if (!release) throw new Error('A guide names the latest release’s files, but there is no stable release.');
  const linux = buildDownloads(release).linux;
  const files: Record<string, string | undefined> = {
    LATEST_DEB: linux.find((o) => o.format === 'deb')?.fileName,
    LATEST_APPIMAGE: linux.find((o) => o.format === 'appimage')?.fileName,
    LATEST_SUMS: release.assets.find((a) => /^SHA256SUMS/i.test(a.name))?.name,
  };
  return text.replace(TOKEN, (token) => {
    const name = files[token];
    if (!name) throw new Error(`${release.tag} has no file for ${token}.`);
    return name;
  });
}
