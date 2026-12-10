// How the news page words a date. A story's day is Melbourne's (the site's own clock, and the one the twice-daily refresh keeps), so a story is under the same heading for every visitor.
const ZONE = 'Australia/Melbourne';
const dayKey = (ms) => new Intl.DateTimeFormat('en-CA', { timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(ms);
const parse = (iso) => { const t = Date.parse(iso); return Number.isFinite(t) ? t : null; };

// "Today", "Yesterday", "Wed 9 Dec", and with the year when it is not this year: the heading over a day's stories. null for a date that is not one.
export function dayLabel(iso, now = Date.now()) {
  const t = parse(iso);
  if (t === null) return null;
  const key = dayKey(t);
  if (key === dayKey(now)) return 'Today';
  if (key === dayKey(now - 86400000)) return 'Yesterday';
  const sameYear = key.slice(0, 4) === dayKey(now).slice(0, 4);
  return new Intl.DateTimeFormat('en-AU', { timeZone: ZONE, weekday: sameYear ? 'short' : undefined, day: 'numeric', month: 'short', year: sameYear ? undefined : 'numeric' }).format(t);
}

export const dayOf = (iso) => { const t = parse(iso); return t === null ? null : dayKey(t); };

// "9 Dec, 3:31 pm" in Melbourne time: the publication time shown with a story.
export function publishedLabel(iso, now = Date.now()) {
  const t = parse(iso);
  if (t === null) return null;
  const sameYear = dayKey(t).slice(0, 4) === dayKey(now).slice(0, 4);
  return new Intl.DateTimeFormat('en-AU', { timeZone: ZONE, day: 'numeric', month: 'short', year: sameYear ? undefined : 'numeric' }).format(t);
}

// "10 Dec, 11:10 am AEDT": when the news was last checked, in Melbourne time, with the zone said. null when it never was.
export function checkedLabel(iso) {
  const t = parse(iso);
  if (t === null) return null;
  return new Intl.DateTimeFormat('en-AU', { timeZone: ZONE, day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true, timeZoneName: 'short' }).format(t).replace(/\bam\b/i, 'am').replace(/\bpm\b/i, 'pm');
}

// Consecutive stories under one heading each: [{ key, label, items }].
export function groupByDay(stories, now = Date.now()) {
  const groups = [];
  for (const s of stories) {
    const key = dayOf(s.published_at);
    if (!key) continue;
    const last = groups.at(-1);
    if (last && last.key === key) last.items.push(s);
    else groups.push({ key, label: dayLabel(s.published_at, now), items: [s] });
  }
  return groups;
}

// An article link is opened only when it is an http(s) address: anything else (javascript:, data:) is not a link.
export function safeHref(url) {
  try { const u = new URL(url); return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null; } catch { return null; }
}
