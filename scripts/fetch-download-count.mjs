#!/usr/bin/env node
// @ts-check
/**
 * Reads the download total from the GitHub Releases API and writes
 * src/data/download-count.json for the build. The file is not committed:
 * CI runs this before every build, so the figure is fresh without a commit.
 *
 * Never fails a build or a deploy: on any error it warns and leaves the
 * previous file (if any) in place; without a file the site shows no figure.
 *
 * In GitHub Actions it also writes `floor=<n>` to $GITHUB_OUTPUT.
 *
 * Usage: node scripts/fetch-download-count.mjs
 * Env:   GITHUB_TOKEN (optional) raises the API rate limit.
 */
import { appendFile, mkdir, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { countDownloads, shownFloor } from '../src/lib/download-count.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'src/data/download-count.json');
const REPOSITORY = process.env.ANIMA_REPOSITORY ?? 'Alexandru2984/animaEngine';

async function fetchReleases() {
  /** @type {Record<string, string>} */
  const headers = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'animaengine-website-download-count',
  };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  /** @type {unknown[]} */
  const all = [];
  /** @type {string | null} */
  let url = `https://api.github.com/repos/${REPOSITORY}/releases?per_page=100`;
  for (let page = 0; url && page < 20; page++) {
    const response = await fetch(url, { headers, signal: AbortSignal.timeout(20_000) });
    if (!response.ok) throw new Error(`GitHub answered ${response.status} for ${url}`);
    const body = await response.json();
    if (!Array.isArray(body)) throw new Error('unexpected response: not a list');
    all.push(...body);
    const next = /<([^>]+)>;\s*rel="next"/.exec(response.headers.get('link') ?? '');
    url = next && next[1] ? next[1] : null;
  }
  return all;
}

async function main() {
  const total = countDownloads(await fetchReleases());
  const floor = shownFloor(total);
  const data = { total, floor, fetchedAt: new Date().toISOString() };
  await mkdir(path.dirname(OUT), { recursive: true });
  const tmp = `${OUT}.tmp-${process.pid}`;
  await writeFile(tmp, JSON.stringify(data, null, 2) + '\n', 'utf8');
  await rename(tmp, OUT);
  console.log(`Downloads: ${total} in total; shown as ${floor === null ? 'nothing (under 100)' : `over ${floor}`}.`);
  if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, `floor=${floor ?? 0}\n`);
}

main().catch((error) => {
  console.warn(`fetch-download-count: ${error instanceof Error ? error.message : error}. Keeping the previous figure, if any.`);
});
