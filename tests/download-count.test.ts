import { describe, expect, it } from 'vitest';
import { countDownloads, formatFloor, parseDownloadData, shownFloor } from '../src/lib/download-count.js';

const release = (assets: Array<[string, number]>, draft = false) => ({
  draft,
  assets: assets.map(([name, download_count]) => ({ name, download_count })),
});

describe('countDownloads', () => {
  it('adds up installable files and leaves out checksum lists and drafts', () => {
    const releases = [
      release([
        ['anima-engine_1.5.2-1_amd64.deb', 32],
        ['animaEngine-1.5.2-windows-x86_64-setup.exe', 95],
        ['SHA256SUMS-v1.5.2.txt', 40],
      ]),
      release([['animaEngine-1.2.0-x86_64.AppImage', 300]]),
      release([['animaEngine-1.6.0-x86_64.AppImage', 9]], true),
    ];
    expect(countDownloads(releases)).toBe(427);
  });

  it('copes with missing or odd data', () => {
    expect(countDownloads(null)).toBe(0);
    expect(countDownloads([{ assets: 'nope' }, null, release([['a.deb', Number.NaN]])])).toBe(0);
    expect(countDownloads([{ assets: [{ name: 'a.deb', download_count: -5 }, { download_count: 3 }] }])).toBe(0);
  });
});

describe('shownFloor', () => {
  it('rounds down to the hundred and hides small numbers', () => {
    expect(shownFloor(1161)).toBe(1100);
    expect(shownFloor(1100)).toBe(1100);
    expect(shownFloor(1099)).toBe(1000);
    expect(shownFloor(100)).toBe(100);
    expect(shownFloor(99)).toBeNull();
    expect(shownFloor(Number.NaN)).toBeNull();
  });

  it('formats the figure for English pages', () => {
    expect(formatFloor(1100)).toBe('1,100');
    expect(formatFloor(25000)).toBe('25,000');
  });
});

describe('parseDownloadData', () => {
  const ok = { total: 1161, floor: 1100, fetchedAt: '2026-11-29T12:58:43.643Z' };

  it('accepts what the fetch script writes', () => {
    expect(parseDownloadData(ok)).toEqual(ok);
    expect(parseDownloadData({ total: 40, floor: null, fetchedAt: ok.fetchedAt })).toBeNull();
  });

  it('rejects a floor that does not match the total, and malformed data', () => {
    expect(parseDownloadData({ ...ok, floor: 1200 })).toBeNull();
    expect(parseDownloadData({ ...ok, total: '1161' })).toBeNull();
    expect(parseDownloadData({ ...ok, fetchedAt: 'yesterday' })).toBeNull();
    expect(parseDownloadData(null)).toBeNull();
  });
});
