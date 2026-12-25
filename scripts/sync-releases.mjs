#!/usr/bin/env node
// @ts-check
/**
 * Refreshes the site's release data from the public GitHub Releases API.
 * From the desktop app's repository (Windows and Linux):
 *
 *   src/data/releases.json                downloads, sizes, SHA-256 digests
 *   src/content/changelog/*.md            release notes for /changelog/
 *
 * and from the Android app's repository, its android-v* releases:
 *
 *   src/data/android-releases.json        their files, for /changelog/android/
 *   src/content/changelog-android/*.md    their notes
 *
 * Android notes are only shown up to the preview the download page offers
 * (src/data/android-preview.json, written by scripts/android-preview.mjs), so
 * a new Android release reaches the site when someone decides it should.
 *
 * The site never calls GitHub at runtime; run this after publishing a release,
 * then rebuild and deploy. Both repositories are read before anything is
 * written: on any error the existing files are left untouched.
 *
 * Usage: node scripts/sync-releases.mjs [--allow-empty] [--dry-run]
 * Env:   GITHUB_TOKEN (optional) raises the API rate limit from 60 to 5000/h.
 *        ANIMA_REPOSITORY (optional) defaults to Alexandru2984/animaEngine.
 */
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  absolutizeLinks,
  changelogEntry,
  isChecksumsAsset,
  normalizeRelease,
  parseSha256Sums,
  prepareReleaseNotes,
  sortReleases,
} from '../src/lib/release-manifest.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const API = 'https://api.github.com';

/**
 * @typedef {object} Source
 * @property {string} label
 * @property {string} repository     "owner/name"
 * @property {string} manifest       Path of the JSON manifest.
 * @property {string} changelogDir   Folder of the generated notes.
 * @property {string} notesDir       Where relative links in the notes start, at the tag.
 * @property {(tag: string) => boolean} takes  Which tags belong to the site.
 * @property {boolean} required      Whether an empty release list is an error.
 */

/** @type {Source[]} */
const SOURCES = [
  {
    label: 'desktop',
    repository: process.env.ANIMA_REPOSITORY ?? 'Alexandru2984/animaEngine',
    manifest: path.join(ROOT, 'src/data/releases.json'),
    changelogDir: path.join(ROOT, 'src/content/changelog'),
    notesDir: 'docs/release-notes/',
    takes: () => true,
    required: true,
  },
  {
    label: 'Android',
    // "anime", not "anima"; the same as ANDROID_REPOSITORY in src/data/android.ts.
    repository: 'Alexandru2984/animeEngine_android',
    manifest: path.join(ROOT, 'src/data/android-releases.json'),
    changelogDir: path.join(ROOT, 'src/content/changelog-android'),
    notesDir: '',
    takes: (tag) => /^android-v\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?$/.test(tag),
    required: false,
  },
];
const args = new Set(process.argv.slice(2));
const TIMEOUT_MS = 20_000;

class SyncError extends Error {}

/** @returns {Record<string, string>} */
function apiHeaders() {
  /** @type {Record<string, string>} */
  const headers = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'animaengine-website-release-sync',
  };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  return headers;
}

/**
 * @param {string} url
 * @param {Record<string, string>} headers
 */
async function request(url, headers) {
  try {
    return await fetch(url, { headers, redirect: 'follow', signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new SyncError(`Network error while fetching ${url}: ${reason}`);
  }
}

/**
 * @param {Response} response
 * @param {string} repository
 */
function describeFailure(response, repository) {
  const remaining = response.headers.get('x-ratelimit-remaining');
  const reset = response.headers.get('x-ratelimit-reset');
  if ((response.status === 403 || response.status === 429) && remaining === '0') {
    const when = reset ? new Date(Number(reset) * 1000).toISOString() : 'later';
    return `GitHub API rate limit reached; it resets at ${when}. Set GITHUB_TOKEN to raise the limit.`;
  }
  if (response.status === 404) return `Repository ${repository} not found, or it has no public releases.`;
  return `GitHub answered ${response.status} ${response.statusText} for ${response.url}`;
}

/**
 * Follows `Link: <…>; rel="next"` pagination.
 * @param {string} firstUrl
 * @param {string} repository
 * @returns {Promise<unknown[]>}
 */
async function fetchAllPages(firstUrl, repository) {
  /** @type {unknown[]} */
  const items = [];
  /** @type {string | null} */
  let url = firstUrl;
  for (let page = 0; url && page < 20; page++) {
    const response = await request(url, apiHeaders());
    if (!response.ok) throw new SyncError(describeFailure(response, repository));
    const body = await response.json();
    if (!Array.isArray(body)) throw new SyncError(`Unexpected response from ${url}: not a list`);
    items.push(...body);
    const next = /<([^>]+)>;\s*rel="next"/.exec(response.headers.get('link') ?? '');
    url = next && next[1] ? next[1] : null;
  }
  return items;
}

/**
 * @param {unknown} raw
 * @returns {Promise<Map<string, string> | undefined>}
 */
async function fetchChecksums(raw) {
  if (typeof raw !== 'object' || raw === null || !('assets' in raw) || !Array.isArray(raw.assets)) return undefined;
  const list = raw.assets.find((a) => typeof a?.name === 'string' && isChecksumsAsset(a.name));
  if (!list || typeof list.browser_download_url !== 'string') return undefined;
  const response = await request(list.browser_download_url, { 'User-Agent': 'animaengine-website-release-sync' });
  if (!response.ok) throw new SyncError(`Could not download ${list.name}: ${response.status}`);
  return parseSha256Sums(await response.text());
}

/**
 * Writes atomically: a crash mid-write never leaves a half-written file.
 * @param {string} file
 * @param {string} content
 */
async function writeAtomic(file, content) {
  const tmp = `${file}.tmp-${process.pid}`;
  await writeFile(tmp, content, 'utf8');
  await rename(tmp, file);
}

/**
 * Writes only when the content differs, so unchanged files keep their state.
 * @param {string} file
 * @param {string} content
 */
async function writeIfChanged(file, content) {
  try {
    if ((await readFile(file, 'utf8')) === content) return;
  } catch {
    // missing: write it
  }
  await writeAtomic(file, content);
}

/**
 * @param {string} file
 * @returns {Promise<{ data: unknown, updatedAt: string } | null>}
 */
async function readPrevious(file) {
  try {
    const old = JSON.parse(await readFile(file, 'utf8'));
    const updatedAt = typeof old.updatedAt === 'string' ? old.updatedAt : typeof old.syncedAt === 'string' ? old.syncedAt : '';
    return {
      data: { repository: old.repository, releases: old.releases, tagsWithoutRelease: old.tagsWithoutRelease },
      updatedAt,
    };
  } catch {
    return null;
  }
}

/** @param {unknown} raw */
const tagOf = (raw) => (typeof raw === 'object' && raw !== null && 'tag_name' in raw && typeof raw.tag_name === 'string' ? raw.tag_name : '');

/**
 * Reads one repository's releases and works out its files. Writes nothing.
 * @param {Source} source
 */
async function fetchSource(source) {
  const { repository } = source;
  console.log(`Fetching releases of ${repository} from the GitHub API…`);
  const rawReleases = (await fetchAllPages(`${API}/repos/${repository}/releases?per_page=100`, repository)).filter((raw) =>
    source.takes(tagOf(raw)),
  );
  const rawTags = await fetchAllPages(`${API}/repos/${repository}/tags?per_page=100`, repository);

  const releases = [];
  for (const raw of rawReleases) {
    if (typeof raw === 'object' && raw !== null && 'draft' in raw && raw.draft === true) continue;
    const checksums = await fetchChecksums(raw);
    const release = normalizeRelease(raw, checksums);
    if (release) releases.push(release);
  }
  const sorted = sortReleases(releases);

  if (sorted.length === 0 && source.required && !args.has('--allow-empty')) {
    throw new SyncError(
      `GitHub returned no published releases of ${repository}. Refusing to overwrite the manifest; pass --allow-empty if that is really the case.`,
    );
  }

  const released = new Set(sorted.map((r) => r.tag));
  const tagsWithoutRelease = rawTags
    .map((t) => (typeof t === 'object' && t !== null && 'name' in t && typeof t.name === 'string' ? t.name : ''))
    .filter((name) => name !== '' && source.takes(name) && !released.has(name));

  // `updatedAt` only moves when the release data itself changes, so a sync
  // that finds nothing new leaves the files byte-for-byte unchanged (and an
  // automated run has nothing to commit).
  const data = { repository, releases: sorted, tagsWithoutRelease };
  const previous = await readPrevious(source.manifest);
  const changed = previous === null || JSON.stringify(data) !== JSON.stringify(previous.data);
  const manifest = {
    $comment: 'Generated by scripts/sync-releases.mjs from the GitHub Releases API. Do not edit by hand.',
    repository,
    updatedAt: changed || !previous ? new Date().toISOString() : previous.updatedAt,
    releases: sorted,
    tagsWithoutRelease,
  };

  for (const r of sorted) {
    const withSum = r.assets.filter((a) => a.sha256).length;
    console.log(`  ${r.tag.padEnd(12)} ${r.prerelease ? 'pre-release' : 'release    '} ${r.assets.length} assets, ${withSum} with SHA-256`);
  }
  console.log(`  ${tagsWithoutRelease.length} tags without a GitHub release`);
  console.log(changed ? `${source.label} release data changed.` : `${source.label} release data unchanged.`);

  return { source, rawReleases, sorted, manifest };
}

/** @param {Awaited<ReturnType<typeof fetchSource>>} fetched */
async function writeSource({ source, rawReleases, sorted, manifest }) {
  await mkdir(path.dirname(source.manifest), { recursive: true });
  await mkdir(source.changelogDir, { recursive: true });

  /** @type {Set<string>} */
  const written = new Set();
  for (const raw of rawReleases) {
    const release = sorted.find((r) => tagOf(raw) === r.tag);
    if (!release) continue;
    const body = typeof raw === 'object' && raw !== null && 'body' in raw && typeof raw.body === 'string' ? raw.body : '';
    const file = `${release.tag}.md`;
    const notes = absolutizeLinks(prepareReleaseNotes(body), source.repository, release.tag, source.notesDir);
    await writeIfChanged(path.join(source.changelogDir, file), changelogEntry(release, notes));
    written.add(file);
  }
  // Remove entries for releases that no longer exist (only files this script made).
  for (const file of await readdir(source.changelogDir)) {
    if (!file.endsWith('.md') || written.has(file)) continue;
    const content = await readFile(path.join(source.changelogDir, file), 'utf8');
    if (content.includes('Generated by scripts/sync-releases.mjs')) await rm(path.join(source.changelogDir, file));
  }

  await writeIfChanged(source.manifest, JSON.stringify(manifest, null, 2) + '\n');
  console.log(`Checked ${path.relative(ROOT, source.manifest)} and ${written.size} changelog entries.`);
}

async function main() {
  const fetched = [];
  for (const source of SOURCES) fetched.push(await fetchSource(source));

  if (args.has('--dry-run')) {
    console.log('Dry run: nothing written.');
    return;
  }
  for (const one of fetched) await writeSource(one);
}

main().catch((error) => {
  console.error(error instanceof SyncError ? `sync-releases: ${error.message}` : error);
  console.error('Nothing was changed.');
  process.exit(1);
});
