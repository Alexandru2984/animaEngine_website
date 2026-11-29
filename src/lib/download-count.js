// @ts-check
/**
 * The download figure shown on the site: how often the release files have
 * been downloaded from GitHub Releases (GitHub's own per-file counters),
 * rounded down. Plain JavaScript with JSDoc types so the Node script and the
 * Astro site can share it. No I/O here.
 *
 * GitHub's counters include automated and repeated downloads, which is why
 * the site shows a rounded-down figure ("over 1,100") and calls it downloads,
 * never users.
 */
import { isChecksumsAsset } from './release-manifest.js';

/** Below this the figure is not shown: a tiny number is no help to anyone. */
export const MIN_SHOWN = 100;
export const STEP = 100;

/**
 * Sums `download_count` over the installable files of every published
 * release (drafts and checksum lists excluded).
 *
 * @param {unknown} releases  The array from GET /repos/{owner}/{repo}/releases.
 * @returns {number}
 */
export function countDownloads(releases) {
  if (!Array.isArray(releases)) return 0;
  let total = 0;
  for (const release of releases) {
    if (typeof release !== 'object' || release === null || /** @type {any} */ (release).draft === true) continue;
    const assets = /** @type {any} */ (release).assets;
    if (!Array.isArray(assets)) continue;
    for (const asset of assets) {
      if (typeof asset !== 'object' || asset === null) continue;
      if (typeof asset.name !== 'string' || isChecksumsAsset(asset.name)) continue;
      const n = Number(asset.download_count);
      if (Number.isFinite(n) && n > 0) total += Math.floor(n);
    }
  }
  return total;
}

/**
 * The figure to show, rounded down to the step, or null when it is too small
 * to show.
 *
 * @param {number} total
 * @returns {number | null}
 */
export function shownFloor(total) {
  if (!Number.isFinite(total) || total < MIN_SHOWN) return null;
  return Math.floor(total / STEP) * STEP;
}

/**
 * Checks the contents of src/data/download-count.json.
 *
 * @param {unknown} data
 * @returns {{ total: number, floor: number, fetchedAt: string } | null}
 */
export function parseDownloadData(data) {
  if (typeof data !== 'object' || data === null) return null;
  const { total, floor, fetchedAt } = /** @type {Record<string, unknown>} */ (data);
  if (typeof total !== 'number' || !Number.isInteger(total) || total < 0) return null;
  if (typeof floor !== 'number' || floor !== shownFloor(total)) return null;
  if (typeof fetchedAt !== 'string' || Number.isNaN(Date.parse(fetchedAt))) return null;
  return { total, floor, fetchedAt };
}

/**
 * "1,100" for 1100, in the site's English locale.
 *
 * @param {number} floor
 * @returns {string}
 */
export function formatFloor(floor) {
  return floor.toLocaleString('en-GB');
}
