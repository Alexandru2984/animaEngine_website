#!/usr/bin/env node
// @ts-check
/**
 * Writes src/data/android-preview.json: the Android preview APK the download
 * page offers, from a GitHub release of the Android app's own repository.
 *
 *   node scripts/android-preview.mjs <tag> [--dry-run]   e.g. android-v0.1.0-alpha.1
 *   node scripts/android-preview.mjs --check             re-check the committed entry
 *   node scripts/android-preview.mjs --clear             offer no APK: "coming soon"
 *
 * Nothing is taken on trust. The release must hold one *-arm64-v8a.apk and
 * its .sha256; the script downloads both and the APK's SHA-256 must match the
 * .sha256 file and GitHub's own digest of the upload. The signing
 * certificate's SHA-256 is read from the APK's own signature (v2/v3), so it
 * is always the certificate of the file people download. Its subject (a name
 * and a place) is never read.
 *
 * On any error nothing is written. Env: GITHUB_TOKEN (optional) raises the
 * API rate limit.
 */
import { createHash } from 'node:crypto';
import { readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { digestToSha256, parseSha256Sums } from '../src/lib/release-manifest.js';
import { apkSigningCertificates } from '../src/lib/apk-signing.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ENTRY = path.join(ROOT, 'src/data/android-preview.json');
const REPOSITORY = 'Alexandru2984/animeEngine_android';
const API = 'https://api.github.com';
const USER_AGENT = 'animaengine-website-android-preview';
const COMMENT = "Written by scripts/android-preview.mjs from the Android app's GitHub release. Do not edit by hand.";
const TAG = /^android-v(\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?)$/;

class PreviewError extends Error {}

/** @returns {Record<string, string>} */
function apiHeaders() {
  /** @type {Record<string, string>} */
  const headers = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': USER_AGENT };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  return headers;
}

/**
 * @param {string} url
 * @param {Record<string, string>} headers
 * @param {number} timeout
 */
async function get(url, headers, timeout = 20_000) {
  let response;
  try {
    response = await fetch(url, { headers, redirect: 'follow', signal: AbortSignal.timeout(timeout) });
  } catch (error) {
    throw new PreviewError(`Network error while fetching ${url}: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!response.ok) {
    const hint = response.status === 404 ? ' (no such release, or it is still a draft)' : '';
    throw new PreviewError(`GitHub answered ${response.status} ${response.statusText} for ${url}${hint}`);
  }
  return response;
}

/** @param {Uint8Array} bytes */
const sha256Of = (bytes) => createHash('sha256').update(bytes).digest('hex');

/**
 * Reads one release and checks its APK from end to end.
 * @param {string} tag
 */
async function readRelease(tag) {
  const match = TAG.exec(tag);
  if (!match || !match[1]) throw new PreviewError(`"${tag}" is not an Android tag (android-vMAJOR.MINOR.PATCH[-pre]).`);
  const version = match[1];

  console.log(`Reading the ${tag} release of ${REPOSITORY}…`);
  const release = await (await get(`${API}/repos/${REPOSITORY}/releases/tags/${encodeURIComponent(tag)}`, apiHeaders())).json();
  if (release.draft) throw new PreviewError(`${tag} is a draft: publish it first.`);

  /** @type {Array<Record<string, any>>} */
  const all = Array.isArray(release.assets) ? release.assets : [];
  const assets = all.filter((a) => a?.state === 'uploaded');
  const apks = assets.filter((a) => typeof a.name === 'string' && a.name.endsWith('.apk'));
  if (apks.length !== 1) {
    throw new PreviewError(`${tag} must hold exactly one .apk; it holds ${apks.map((a) => a.name).join(', ') || 'none'}.`);
  }
  const apk = /** @type {Record<string, any>} */ (apks[0]);
  if (!/^[\w.-]+-arm64-v8a\.apk$/.test(apk.name)) {
    throw new PreviewError(`${apk.name}: the site's text is for the arm64-v8a APK (scripts/android-site-apk.sh).`);
  }
  if (!apk.name.includes(`-${version}-`)) throw new PreviewError(`${apk.name} does not carry the version ${version}.`);
  const list = assets.find((a) => a.name === `${apk.name}.sha256`);
  if (!list) throw new PreviewError(`${tag} has no ${apk.name}.sha256 beside the APK.`);

  const fromGitHub = digestToSha256(apk.digest);
  if (!fromGitHub) throw new PreviewError(`GitHub reports no SHA-256 digest for ${apk.name}.`);

  const sums = parseSha256Sums(await (await get(list.browser_download_url, { 'User-Agent': USER_AGENT })).text());
  const fromList = sums.get(apk.name);
  if (!fromList) throw new PreviewError(`${list.name} has no line for ${apk.name}.`);

  console.log(`Downloading ${apk.name} (${apk.size} bytes)…`);
  const bytes = new Uint8Array(await (await get(apk.browser_download_url, { 'User-Agent': USER_AGENT }, 180_000)).arrayBuffer());
  const computed = sha256Of(bytes);
  if (bytes.length !== apk.size) throw new PreviewError(`${apk.name}: GitHub says ${apk.size} bytes, the download has ${bytes.length}.`);
  if (computed !== fromGitHub || computed !== fromList) {
    throw new PreviewError(
      `Checksum mismatch for ${apk.name}: the file ${computed}, GitHub ${fromGitHub}, ${list.name} ${fromList}.`,
    );
  }

  const certs = apkSigningCertificates(bytes);
  const digests = new Set([...certs.v2, ...certs.v3].map(sha256Of));
  if (digests.size !== 1) {
    throw new PreviewError(`${apk.name} names ${digests.size} signing certificates; the page can show only one.`);
  }
  const [certificateSha256] = digests;

  return {
    tag,
    version,
    publishedAt: String(release.published_at),
    prerelease: release.prerelease === true,
    releaseUrl: String(release.html_url),
    fileName: String(apk.name),
    url: String(apk.browser_download_url),
    checksumUrl: String(list.browser_download_url),
    size: bytes.length,
    sha256: computed,
    certificateSha256: /** @type {string} */ (certificateSha256),
  };
}

/** @param {unknown} preview */
async function write(preview) {
  const content = `${JSON.stringify({ $comment: COMMENT, repository: REPOSITORY, preview }, null, 2)}\n`;
  const tmp = `${ENTRY}.tmp-${process.pid}`;
  await writeFile(tmp, content, 'utf8');
  await rename(tmp, ENTRY);
}

/** @param {Record<string, unknown>} preview */
function show(preview) {
  for (const [key, value] of Object.entries(preview)) console.log(`  ${key.padEnd(18)} ${value}`);
}

async function main() {
  const args = process.argv.slice(2);
  const flags = new Set(args.filter((a) => a.startsWith('--')));
  const [tag] = args.filter((a) => !a.startsWith('--'));

  if (flags.has('--clear')) {
    await write(null);
    console.log('No Android APK offered: the site says Android is coming soon.');
    return;
  }

  if (flags.has('--check')) {
    const committed = JSON.parse(await readFile(ENTRY, 'utf8')).preview;
    if (!committed) {
      console.log('No Android preview in the entry: nothing to check.');
      return;
    }
    const live = await readRelease(committed.tag);
    const differs = Object.keys(live).filter(
      (key) => JSON.stringify(live[/** @type {keyof typeof live} */ (key)]) !== JSON.stringify(committed[key]),
    );
    if (differs.length > 0) throw new PreviewError(`The entry no longer matches ${committed.tag} on GitHub: ${differs.join(', ')}.`);
    console.log(`The entry matches ${committed.tag} on GitHub.`);
    return;
  }

  if (!tag) throw new PreviewError('Usage: node scripts/android-preview.mjs <android-v… tag> [--dry-run] | --check | --clear');
  const preview = await readRelease(tag);
  show(preview);
  if (flags.has('--dry-run')) {
    console.log('Dry run: nothing written.');
    return;
  }
  await write(preview);
  console.log(`Wrote ${path.relative(ROOT, ENTRY)}.`);
}

main().catch((error) => {
  console.error(error instanceof PreviewError ? error.message : error);
  process.exitCode = 1;
});
