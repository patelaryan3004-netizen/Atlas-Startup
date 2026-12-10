import { describe, it, expect } from 'vitest';
import { dayLabel, groupByDay, publishedLabel, checkedLabel, safeHref } from '../src/newsFormat.js';

const NOW = Date.parse('2026-12-10T03:00:00Z'); // 2:00 pm Thursday 10 Dec, Melbourne

describe('news dates, on Melbourne\'s clock', () => {
  it('labels a day Today, Yesterday, or by date, with the year only when it is not this year', () => {
    expect(dayLabel('2026-12-10T00:30:00Z', NOW)).toBe('Today');
    expect(dayLabel('2026-12-09T05:00:00Z', NOW)).toBe('Yesterday');
    expect(dayLabel('2026-12-04T05:00:00Z', NOW)).toMatch(/Fri.*4 Dec/);
    expect(dayLabel('2025-12-04T05:00:00Z', NOW)).toMatch(/4 Dec 2025/);
    expect(dayLabel('nonsense', NOW)).toBeNull();
  });
  it('puts a story after midnight Melbourne time under its Melbourne day, not the UTC one', () => {
    expect(dayLabel('2026-12-09T14:00:00Z', NOW)).toBe('Today'); // 1:00 am on the 10th in Melbourne
  });
  it('groups consecutive stories under one heading each, and drops one with no usable date', () => {
    const groups = groupByDay([{ published_at: '2026-12-10T01:00:00Z' }, { published_at: '2026-12-10T00:30:00Z' }, { published_at: '2026-12-09T05:00:00Z' }, { published_at: 'x' }], NOW);
    expect(groups.map((g) => [g.label, g.items.length])).toEqual([['Today', 2], ['Yesterday', 1]]);
  });
  it('words a publication date and the last check without inventing a time', () => {
    expect(publishedLabel('2026-12-09T05:00:00Z', NOW)).toBe('9 Dec');
    expect(publishedLabel(null, NOW)).toBeNull();
    expect(checkedLabel('2026-12-10T00:10:00Z')).toMatch(/10 Dec.*11:10 am/);
    expect(checkedLabel(null)).toBeNull();
  });
  it('only treats http(s) addresses as links', () => {
    expect(safeHref('https://a.example/x')).toBe('https://a.example/x');
    for (const bad of ['javascript:alert(1)', 'data:text/html,hi', 'ftp://a', '', null, 'not a url']) expect(safeHref(bad), String(bad)).toBeNull();
  });
});
