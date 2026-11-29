/**
 * The download figure for pages, read at build time from
 * src/data/download-count.json (written by scripts/fetch-download-count.mjs,
 * not committed). Missing or invalid data means no figure, never a failed
 * build.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { formatFloor, parseDownloadData } from './download-count.js';

export interface DownloadFigure {
  floor: number;
  /** "1,100" */
  text: string;
}

let cached: DownloadFigure | null | undefined;

export function getDownloadFigure(): DownloadFigure | null {
  if (cached !== undefined) return cached;
  try {
    const raw = readFileSync(path.join(process.cwd(), 'src/data/download-count.json'), 'utf8');
    const data = parseDownloadData(JSON.parse(raw));
    cached = data ? { floor: data.floor, text: formatFloor(data.floor) } : null;
  } catch {
    cached = null;
  }
  return cached;
}
