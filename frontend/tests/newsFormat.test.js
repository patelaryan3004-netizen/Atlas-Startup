import { describe, it, expect } from 'vitest';
import { publishedLabel, checkedLabel, dayHeading, dayOf, safeHref } from '../src/newsFormat.js';

const NOW = Date.parse('2026-12-10T03:00:00Z'); // 2:00 pm Thursday 10 Dec, Melbourne

describe('news dates, on Melbourne\'s clock', () => {
  it('words a publication date with the year only when it is not this year, and says nothing for a date that is not one', () => {
    expect(publishedLabel('2026-12-09T05:00:00Z', NOW)).toBe('9 Dec');
    expect(publishedLabel('2025-12-09T05:00:00Z', NOW)).toBe('9 Dec 2025');
    expect(publishedLabel(null, NOW)).toBeNull();
    expect(publishedLabel('nonsense', NOW)).toBeNull();
  });
  it('puts a story published after midnight Melbourne time on its Melbourne date, not the UTC one', () => {
    expect(publishedLabel('2026-12-09T14:00:00Z', NOW)).toBe('10 Dec'); // 1:00 am on the 10th in Melbourne
  });
  it('heads a day by Melbourne\'s calendar: a story just after midnight there is on the new day', () => {
    expect(dayHeading('2026-12-09T14:00:00Z')).toMatch(/Thu.*10 Dec/);
    expect(dayOf('2026-12-09T14:00:00Z')).toBe(dayOf('2026-12-10T05:00:00Z'));
    expect(dayOf('2026-12-09T05:00:00Z')).not.toBe(dayOf('2026-12-10T05:00:00Z'));
    expect(dayHeading('nonsense')).toBeNull();
  });
  it('words the last check with its time and zone, and never invents one', () => {
    expect(checkedLabel('2026-12-10T00:10:00Z')).toMatch(/10 Dec.*11:10 am/);
    expect(checkedLabel(null)).toBeNull();
  });
  it('only treats http(s) addresses as links', () => {
    expect(safeHref('https://a.example/x')).toBe('https://a.example/x');
    for (const bad of ['javascript:alert(1)', 'data:text/html,hi', 'ftp://a', '', null, 'not a url']) expect(safeHref(bad), String(bad)).toBeNull();
  });
});
