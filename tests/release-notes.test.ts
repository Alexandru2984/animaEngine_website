import { describe, expect, it } from 'vitest';
import { firstListItems, leadParagraph, markdownToText, upToOffered } from '../src/lib/release-notes';

describe('markdownToText', () => {
  it('keeps the words and drops the marks', () => {
    expect(markdownToText('**Bold** and *soft*, `code`, [a link](https://rhai.rs) and <https://x.eu>')).toBe(
      'Bold and soft, code, a link and https://x.eu',
    );
  });

  it('leaves underscores inside words alone', () => {
    expect(markdownToText('snake_case_name and __strong__')).toBe('snake_case_name and strong');
  });
});

describe('leadParagraph', () => {
  it('takes the first paragraph and drops a closing sentence about what follows', () => {
    const md = [
      'A release about trust. Files from elsewhere can no longer crash it.',
      'What you use works as before, apart from the few changes below.',
      '',
      '### Safer',
      '',
      '- **One.**',
    ].join('\n');
    expect(leadParagraph(md)).toBe('A release about trust. Files from elsewhere can no longer crash it.');
  });

  it('skips headings, lists and code before the first paragraph', () => {
    expect(leadParagraph('### New\n\n```\ncode\n```\n\n- item\n\nThe text.')).toBe('The text.');
  });

  it('is null without a paragraph', () => {
    expect(leadParagraph('- only\n- a list')).toBeNull();
    expect(leadParagraph('See the notes below.')).toBeNull();
  });
});

describe('firstListItems', () => {
  it('reads the first list, joining wrapped lines and leaving nested lists out', () => {
    const md = ['Intro.', '', '- **First**, which', '  wraps.', '  - nested', '- Second', '', '- Another list'].join('\n');
    expect(firstListItems(md)).toEqual(['First, which wraps.', 'Second']);
  });

  it('is empty without a list', () => {
    expect(firstListItems('Only a paragraph.')).toEqual([]);
  });
});

describe('upToOffered', () => {
  const entries = ['0.1.0-alpha.1', '0.1.0-alpha.2', '0.1.0-alpha.3'].map((version) => ({ version }));

  it('keeps the offered version and older ones', () => {
    expect(upToOffered(entries, '0.1.0-alpha.2').map((e) => e.version)).toEqual(['0.1.0-alpha.1', '0.1.0-alpha.2']);
  });

  it('shows none when nothing is offered', () => {
    expect(upToOffered(entries, null)).toEqual([]);
  });
});
