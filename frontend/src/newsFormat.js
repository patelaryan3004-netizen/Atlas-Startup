// How the news page words a date, on Melbourne's clock (the site's own, and the one the twice-daily refresh keeps), so a story carries the same date for every visitor.
const ZONE = 'Australia/Melbourne';
const dayKey = (ms) => new Intl.DateTimeFormat('en-CA', { timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(ms);
const parse = (iso) => { const t = Date.parse(iso); return Number.isFinite(t) ? t : null; };

// "9 Dec, 3:31 pm" in Melbourne time: the publication time shown with a story.
export function publishedLabel(iso, now = Date.now()) {
  const t = parse(iso);
  if (t === null) return null;
  const sameYear = dayKey(t).slice(0, 4) === dayKey(now).slice(0, 4);
  return new Intl.DateTimeFormat('en-AU', { timeZone: ZONE, day: 'numeric', month: 'short', year: sameYear ? undefined : 'numeric' }).format(t);
}

// "Thu 10 Dec": the day heading over a day's stories; the key is that day on Melbourne's clock, so stories of one day sit under one heading. null for a date that is not one.
export function dayHeading(iso) {
  const t = parse(iso);
  return t === null ? null : new Intl.DateTimeFormat('en-AU', { timeZone: ZONE, weekday: 'short', day: 'numeric', month: 'short' }).format(t);
}
export const dayOf = (iso) => { const t = parse(iso); return t === null ? null : dayKey(t); };

// "10 Dec, 11:10 am AEDT": when the news was last checked, in Melbourne time, with the zone said. null when it never was.
export function checkedLabel(iso) {
  const t = parse(iso);
  if (t === null) return null;
  return new Intl.DateTimeFormat('en-AU', { timeZone: ZONE, day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true, timeZoneName: 'short' }).format(t).replace(/\bam\b/i, 'am').replace(/\bpm\b/i, 'pm');
}

// An article link is opened only when it is an http(s) address: anything else (javascript:, data:) is not a link.
export function safeHref(url) {
  try { const u = new URL(url); return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null; } catch { return null; }
}
