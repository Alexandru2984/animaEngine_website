/**
 * Short extracts of release notes, for the "What's new" section of /download/,
 * and which Android notes the site shows. Plain text only: Astro escapes it,
 * and the full notes, with their formatting, are on /changelog/.
 */
import { compareVersions } from './release-manifest.js';

/** Inline Markdown to plain text: links keep their text, emphasis and code lose their marks. */
export function markdownToText(markdown: string): string {
  return markdown
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\[[^\]]*\]/g, '$1')
    .replace(/<(https?:\/\/[^>\s]+)>/g, '$1')
    .replace(/<\/?[a-z][^>]*>/gi, '')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/(\*\*|__)(?=\S)(.+?)(?<=\S)\1/g, '$2')
    .replace(/(^|[^\w*])\*(?=\S)(.+?)(?<=\S)\*(?!\w)/g, '$1$2')
    .replace(/(^|[^\w])_(?=\S)(.+?)(?<=\S)_(?!\w)/g, '$1$2')
    .replace(/\\([\\`*_{}[\]()#+\-.!>])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The notes as blocks of lines, split at blank lines; fenced code is left out. */
function blocks(markdown: string): string[][] {
  const out: string[][] = [];
  let current: string[] = [];
  let fence = '';
  const flush = () => {
    if (current.length > 0) out.push(current);
    current = [];
  };
  for (const line of markdown.replace(/\r\n?/g, '\n').split('\n')) {
    const marker = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
    if (marker) {
      if (!fence) {
        flush();
        fence = marker;
      } else if (marker[0] === fence[0] && marker.length >= fence.length) fence = '';
      continue;
    }
    if (fence) continue;
    if (line.trim() === '') flush();
    else current.push(line);
  }
  flush();
  return out;
}

const LIST_ITEM = /^[-*+]\s+|^\d+[.)]\s+/;
const NOT_PROSE = /^\s*(?:#{1,6}\s|>|\||<|[-*+]\s|\d+[.)]\s|-{3,}\s*$|\*{3,}\s*$)/;

/**
 * The first paragraph, as plain text, without closing sentences that point
 * at the rest of the notes ("…apart from the few changes below."), which an
 * extract no longer has. Null if the notes start with no paragraph.
 */
export function leadParagraph(markdown: string): string | null {
  const first = blocks(markdown).find((block) => !NOT_PROSE.test(block[0] ?? ''));
  if (!first) return null;
  const sentences = markdownToText(first.join(' ')).split(/(?<=[.!?])\s+(?=[A-Z“"(])/);
  while (sentences.length > 0 && /\b(?:below|above|following)\b/i.test(sentences[sentences.length - 1] ?? '')) {
    sentences.pop();
  }
  const text = sentences.join(' ').trim();
  return text === '' ? null : text;
}

/** The top-level items of the first list, as plain text. */
export function firstListItems(markdown: string): string[] {
  for (const block of blocks(markdown)) {
    if (!LIST_ITEM.test(block[0] ?? '')) continue;
    const items: string[] = [];
    for (const line of block) {
      if (LIST_ITEM.test(line)) items.push(line.replace(LIST_ITEM, ''));
      else if (items.length > 0 && /^\s+[-*+]\s|^\s+\d+[.)]\s/.test(line)) continue; // a nested list
      else if (items.length > 0) items[items.length - 1] += ` ${line.trim()}`;
    }
    return items.map(markdownToText).filter((item) => item !== '');
  }
  return [];
}

/**
 * The Android notes the site shows: those of the preview the download page
 * offers and older. A newer release reaches the site with its APK, when
 * scripts/android-preview.mjs is run for it; with no preview offered, none.
 */
export function upToOffered<T extends { version: string }>(entries: readonly T[], offered: string | null): T[] {
  if (offered === null) return [];
  return entries.filter((entry) => compareVersions(entry.version, offered) <= 0);
}
