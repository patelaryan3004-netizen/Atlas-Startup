// What a visitor is shown, worked out from the stored news. Reading only: nothing here fetches anything.
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { readArticles, readState, readRegister, byNewest } from './newsData.js';
import { TOPICS } from './classify.js';
import { offsetInfo } from '../http/paging.js';
import { publicPhoto, registerMap } from './photos.js';

export const RECENT_DAYS = 14;
// The lead story rule (also in docs/news.md): the newest story published in the last 3 days that has a classified topic and is not marked as subscriber content.
// It is the newest such story and says so: nothing claims it is the most important.
export const LEAD_HOURS = 72;
// Two checks a day; "overdue" is when three in a row have been missed.
export const STALE_AFTER_HOURS = 36;

const DAY = 86400000;
const labelOf = Object.fromEntries(TOPICS.map((t) => [t.id, t.label]));

// An amount is shown only when the headline itself states it, exactly as the publisher wrote it (the currency sign as written: "$62m" is not turned into A$ or US$).
const AMOUNT = /(?:A\$|AU\$|AUD\s?|US\$|USD\s?|NZ\$|NZD\s?|€|£|\$)\s?\d[\d,]*(?:\.\d+)?(?:\s?(?:k|m|b|bn|million|billion|thousand))?\b/i;
export const amountOf = (title) => (AMOUNT.exec(String(title ?? ''))?.[0] ?? null);

// `image` only when the source's registry row permits it (the refresh stores nothing otherwise). The picture is the publisher's own address; alt text is the publisher's caption
// when the feed gave one, and empty otherwise (the headline beside the picture already says what the story is, and a picture is not described by guessing).
export const publicArticle = (a, photos = new Map()) => ({
  id: a.id, title: a.title, publisher: a.publisher, url: a.url, published_at: a.published_at, modified_at: a.modified_at ?? null,
  topic: a.topic ?? null, topic_label: a.topic ? labelOf[a.topic] ?? null : null, company: a.company ?? null, paywall: a.paywall ?? null, excerpt: a.excerpt ?? null,
  image: a.image?.url ? { url: a.image.url, alt: a.image.caption ?? '' } : null,
  amount: a.topic === 'funding' ? amountOf(a.title) : null,
  // An approved licensed photograph (photos.js), chosen once when the story was stored: used where the publisher's own picture is not allowed or not given.
  photo: a.photo_id ? publicPhoto(photos.get(a.photo_id)) : null,
});

// Stored news, re-read only when a file changed (a deploy brings new files; the process keeps nothing else).
export function createNewsStore(dir) {
  let cache = { key: null, value: null };
  return async function load() {
    const files = ['news_articles.json', 'news_state.json', 'news_images.json'].map((f) => path.join(dir, f));
    const stamps = await Promise.all(files.map((f) => stat(f).then((s) => `${s.mtimeMs}:${s.size}`, () => 'none')));
    const key = stamps.join('|');
    if (cache.key !== key) cache = { key, value: { articles: (await readArticles(dir)).sort(byNewest), state: await readState(dir), photos: registerMap(await readRegister(dir)) } };
    return cache.value;
  };
}

const tokens = (q) => String(q ?? '').toLowerCase().split(/\s+/).filter(Boolean);

export function freshness(state, now) {
  const last = state.last_success_at ?? null;
  const hours = last ? (now - Date.parse(last)) / 3600000 : null;
  const stale = last === null || hours > STALE_AFTER_HOURS;
  // "Checked twice daily" is said only once the schedule itself (not a person pressing a button) has run a refresh that worked, and not while the news is overdue.
  const scheduled = Boolean(state.last_scheduled_success_at) && !stale;
  return { last_checked_at: last, stale, stale_after_hours: STALE_AFTER_HOURS, checked_twice_daily: scheduled };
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

// The top of the page: the lead, then up to two supporting stories (docs/news.md). Supporting stories are the next newest stories of the last 7 days that have a topic and are not
// subscriber content, from a publisher not already in the grid when there is one. Fewer than two exist: fewer are shown. Newest first is the only ranking: nothing is
// "important" or "trending".
export const GRID_DAYS = 7;
export function gridOf(recent, now) {
  const lead = leadOf(recent, now);
  if (!lead) return { lead: null, supporting: [] };
  const since = new Date(now - GRID_DAYS * DAY).toISOString();
  const pool = recent.filter((a) => a.id !== lead.id && a.published_at >= since && a.topic && !a.paywall);
  const supporting = [];
  const used = new Set([lead.publisher]);
  for (const a of pool) { if (supporting.length < 2 && !used.has(a.publisher)) { supporting.push(a); used.add(a.publisher); } }
  for (const a of pool) { if (supporting.length < 2 && !supporting.includes(a)) supporting.push(a); }
  supporting.sort(byNewest);
  return { lead, supporting };
}

// "Funding this week": up to five funding stories from the last 7 days, newest first, not already in the grid.
export const FUNDING_LIMIT = 5;
export function fundingWeek(recent, now, exclude = new Set()) {
  const since = new Date(now - 7 * DAY).toISOString();
  return recent.filter((a) => a.topic === 'funding' && a.published_at >= since && !exclude.has(a.id)).slice(0, FUNDING_LIMIT);
}

// window 'recent' (the last 14 days) or 'older'; topic and q narrow it; the lead only comes with the plain first page of the recent news.
export function queryFeed({ articles, state, registry = [], photos = new Map() }, { window = 'recent', topic = null, q = '', offset = 0, limit = 20, now = Date.now() } = {}) {
  const cut = new Date(now - RECENT_DAYS * DAY).toISOString();
  const inWindow = [...articles].sort(byNewest).filter((a) => (window === 'older' ? a.published_at < cut : a.published_at >= cut));
  const words = tokens(q);
  const matches = (a) => words.every((w) => `${a.title} ${a.company?.name ?? ''}`.toLowerCase().includes(w));
  const searched = words.length ? inWindow.filter(matches) : inWindow;
  const counts = Object.fromEntries(TOPICS.map((t) => [t.id, searched.filter((a) => a.topic === t.id).length]));
  const filtered = topic ? searched.filter((a) => a.topic === topic) : searched;
  const plain = window === 'recent' && !topic && !words.length;
  const recentAll = window === 'recent' ? inWindow : [...articles].sort(byNewest).filter((a) => a.published_at >= cut);
  const grid = gridOf(recentAll, now);
  const gridIds = new Set([grid.lead, ...grid.supporting].filter(Boolean).map((a) => a.id));
  // The grid is not one of the page's own rows (it is shown above them on the first page and is not repeated in the list); paging counts the rows that follow it.
  const rest = plain ? filtered.filter((a) => !gridIds.has(a.id)) : filtered;
  const page = rest.slice(offset, offset + limit);
  const funding = window === 'recent' ? fundingWeek(recentAll, now, gridIds) : [];
  const pub = (a) => publicArticle(a, photos);
  const top = plain && offset === 0 && grid.lead;
  const leadOut = top ? pub(grid.lead) : null;
  const supportingOut = plain && offset === 0 ? grid.supporting.map(pub) : [];
  const resultsOut = page.map(pub);
  const fundingOut = funding.map(pub);
  // Licensed photographs are drawn only for the four stories at the top of the page (the lead and the three under it), and the same photograph is not shown twice among them: the
  // later story is drawn as typography instead. A story's stored choice is never changed by this; the rest carry no photograph.
  const drawn = [leadOut, ...supportingOut, ...resultsOut].filter(Boolean).slice(0, top ? 4 : 0);
  const seenPhotos = new Set();
  for (const s of drawn) if (!s.image && s.photo) { if (seenPhotos.has(s.photo.id)) s.photo = null; else seenPhotos.add(s.photo.id); }
  for (const s of [leadOut, ...supportingOut, ...resultsOut, ...fundingOut]) if (s && !drawn.includes(s)) s.photo = null;
  return {
    window,
    lead: leadOut,
    supporting: supportingOut,
    funding_week: fundingOut,
    results: resultsOut,
    count: filtered.length,
    older_count: window === 'recent' ? articles.length - articles.filter((a) => a.published_at >= cut).length : null,
    topics: counts,
    ...offsetInfo({ offset, limit, shown: page.length, total: rest.length }),
    ...freshness(state, now),
    sources: sourcesRead(registry, state),
  };
}
