// What a visitor is shown, worked out from the stored news. Reading only: nothing here fetches anything.
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { readArticles, readState, byNewest } from './newsData.js';
import { TOPICS } from './classify.js';
import { offsetInfo } from '../http/paging.js';

export const RECENT_DAYS = 14;
// The lead story rule (also in docs/news.md): the newest story published in the last 3 days that has a classified topic and is not marked as subscriber content.
// It is the newest such story and says so: nothing claims it is the most important.
export const LEAD_HOURS = 72;
// Two checks a day; "overdue" is when three in a row have been missed.
export const STALE_AFTER_HOURS = 36;

const DAY = 86400000;
const labelOf = Object.fromEntries(TOPICS.map((t) => [t.id, t.label]));

export const publicArticle = (a) => ({
  id: a.id, title: a.title, publisher: a.publisher, url: a.url, published_at: a.published_at, modified_at: a.modified_at ?? null,
  topic: a.topic ?? null, topic_label: a.topic ? labelOf[a.topic] ?? null : null, company: a.company ?? null, paywall: a.paywall ?? null, excerpt: a.excerpt ?? null,
});

// Stored news, re-read only when a file changed (a deploy brings new files; the process keeps nothing else).
export function createNewsStore(dir) {
  let cache = { key: null, value: null };
  return async function load() {
    const files = ['news_articles.json', 'news_state.json'].map((f) => path.join(dir, f));
    const stamps = await Promise.all(files.map((f) => stat(f).then((s) => `${s.mtimeMs}:${s.size}`, () => 'none')));
    const key = stamps.join('|');
    if (cache.key !== key) cache = { key, value: { articles: (await readArticles(dir)).sort(byNewest), state: await readState(dir) } };
    return cache.value;
  };
}

const tokens = (q) => String(q ?? '').toLowerCase().split(/\s+/).filter(Boolean);

export function freshness(state, now) {
  const last = state.last_success_at ?? null;
  const hours = last ? (now - Date.parse(last)) / 3600000 : null;
  return { last_checked_at: last, stale: last === null || hours > STALE_AFTER_HOURS, stale_after_hours: STALE_AFTER_HOURS };
}

// The publications read right now: those whose last read worked. Coverage is partial and the page says so; a source that is failing is not listed as if it were covered.
export function sourcesRead(registry, state) {
  const seen = new Set();
  return registry.filter((s) => s.enabled && ['ok', 'not_modified'].includes(state.sources[s.id]?.last_status))
    .filter((s) => !seen.has(s.publisher) && seen.add(s.publisher)).map((s) => ({ name: s.publisher, url: s.homepage }));
}

export function leadOf(recent, now) {
  const since = new Date(now - LEAD_HOURS * 3600000).toISOString();
  return recent.find((a) => a.published_at >= since && a.topic && !a.paywall) ?? null;
}

// window 'recent' (the last 14 days) or 'older'; topic and q narrow it; the lead only comes with the plain first page of the recent news.
export function queryFeed({ articles, state, registry = [] }, { window = 'recent', topic = null, q = '', offset = 0, limit = 20, now = Date.now() } = {}) {
  const cut = new Date(now - RECENT_DAYS * DAY).toISOString();
  const inWindow = [...articles].sort(byNewest).filter((a) => (window === 'older' ? a.published_at < cut : a.published_at >= cut));
  const words = tokens(q);
  const matches = (a) => words.every((w) => `${a.title} ${a.company?.name ?? ''}`.toLowerCase().includes(w));
  const searched = words.length ? inWindow.filter(matches) : inWindow;
  const counts = Object.fromEntries(TOPICS.map((t) => [t.id, searched.filter((a) => a.topic === t.id).length]));
  const filtered = topic ? searched.filter((a) => a.topic === topic) : searched;
  const plain = window === 'recent' && !topic && !words.length;
  const lead = plain ? leadOf(filtered, now) : null;
  const rest = lead ? filtered.filter((a) => a.id !== lead.id) : filtered;
  // The lead is not one of the page's own rows (it is shown above them on the first page and is not repeated on the later ones); paging counts the rows that follow it.
  const page = rest.slice(offset, offset + limit);
  return {
    window,
    lead: lead && offset === 0 ? publicArticle(lead) : null,
    results: page.map(publicArticle),
    count: filtered.length,
    older_count: window === 'recent' ? articles.length - articles.filter((a) => a.published_at >= cut).length : null,
    topics: counts,
    ...offsetInfo({ offset, limit, shown: page.length, total: rest.length }),
    ...freshness(state, now),
    sources: sourcesRead(registry, state),
  };
}
