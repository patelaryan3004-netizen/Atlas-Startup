// One refresh: read every enabled feed, keep the stories that are real, recent-enough and about startups, and save them with what happened to each source. Deterministic: no model is asked
// anything. A source that fails keeps its earlier stories and never stops the others; a refresh in which no source could be read does not move "last success".
import { createHash } from 'node:crypto';
import { createFetcher, FEED_TYPES, FetchPolicyError } from '../discovery/http.js';
import { parseFeed } from './parse.js';
import { canonicalUrl, looksLikeArticle } from './urls.js';
import { relevance, topicOf } from './classify.js';
import { companyMatcher } from './companyLinks.js';
import { excerptOf } from './text.js';
import { loadRegistry } from './registry.js';
import { readArticles, writeArticles, readState, writeState, readRegister, retain, byNewest, articlesText, MAX_AGE_DAYS } from './newsData.js';
import { assignPhotos, registerProblems } from './photos.js';

export const NEWS_USER_AGENT = 'AUStartupMapBot/1.0 (+https://stillearly-au.vercel.app/; news)';
export const FUTURE_SLACK_MS = 24 * 3600 * 1000; // a clock a day ahead is skew; further ahead is not a publication time
export const MAX_ITEMS_PER_FEED = 100;

export const newsFetcher = (options = {}) => createFetcher({ userAgent: NEWS_USER_AGENT, minDelayMs: 1500, timeoutMs: 20000, maxBytes: 2000000, ...options });

export const articleId = (key) => `n_${createHash('sha1').update(key).digest('hex').slice(0, 16)}`;

// "Headline - Publisher" -> "Headline", when the tail is the publisher: the publisher is already shown beside it.
export function cleanTitle(title, publisher) {
  let t = String(title ?? '').replace(/\s+/g, ' ').trim();
  const name = String(publisher ?? '').trim().toLowerCase();
  const m = /^(.*\S)\s+[-–—|]\s+([^-–—|]{2,60})$/.exec(t);
  if (m && name && (m[2].trim().toLowerCase() === name || name.startsWith(m[2].trim().toLowerCase()) || m[2].trim().toLowerCase().startsWith(name))) t = m[1].trim();
  return t.slice(0, 300);
}

// Feeds whose items all carry one time (a feed that stamps "now" on everything) do not say when anything was published.
export function unreliableDates(items) {
  const times = items.map((i) => i.published).filter(Boolean);
  if (times.length < 5) return false;
  const counts = new Map();
  for (const t of times) counts.set(t, (counts.get(t) ?? 0) + 1);
  return Math.max(...counts.values()) / times.length >= 0.9;
}

// One feed item -> { article } or { rejected: reason }. Nothing is invented: a field the feed did not give is null.
export function normaliseItem(item, source, { now, matcher, baseUrl }) {
  const link = canonicalUrl(item.link, baseUrl ?? source.homepage);
  if (!link || !looksLikeArticle(link.url)) return { rejected: 'bad_link' };
  if (!item.published) return { rejected: 'no_date' };
  const t = Date.parse(item.published);
  if (t > now + FUTURE_SLACK_MS) return { rejected: 'future_date' };
  if (t < now - MAX_AGE_DAYS * 86400000) return { rejected: 'too_old' };
  const title = cleanTitle(item.title, source.publisher);
  if (title.length < 8) return { rejected: 'no_title' };
  const company = matcher ? matcher(title) : null;
  const verdict = relevance({ title, categories: item.categories, description: item.description }, source.scope, Boolean(company?.startup));
  if (!verdict.keep) return { rejected: 'irrelevant', why: verdict.why };
  const article = {
    id: articleId(link.key),
    url: link.url,
    key: link.key,
    source_id: source.id,
    source_item_id: item.guid ? String(item.guid).slice(0, 300) : null,
    publisher: source.publisher,
    title,
    published_at: item.published,
    modified_at: item.modified && item.modified !== item.published ? item.modified : null,
    first_seen_at: new Date(now).toISOString(),
    topic: topicOf({ title, categories: item.categories }),
    company: company ? { slug: company.slug, name: company.name } : null,
    paywall: source.paywall === 'yes' || source.paywall === 'partial' ? source.paywall : null,
    // Only where the registry says the publisher permits it: a short excerpt, as the publisher wrote it.
    excerpt: source.excerpt_allowed && item.description ? excerptOf(item.description) || null : null,
    // Only where the registry says the publisher permits it: the address of the picture the publisher's own feed gave (never copied or stored by this site), and its caption if it gave one.
    image: source.image_allowed && item.image ? { url: item.image.url, caption: item.image.caption } : null,
  };
  return { article };
}

// Merge one accepted story into the stored ones. Returns 'new' | 'seen'. The publication time and first-seen time of a stored story never change, and a story seen again is
// left exactly as it was unless the publisher corrected it: when a source was last read is the source's own record (news_state.json), not a field on every story.
function merge(store, a) {
  const existing = store.byKey.get(a.key) ?? (a.source_item_id ? store.bySourceItem.get(`${a.source_id}\n${a.source_item_id}`) : undefined);
  if (!existing) {
    store.list.push(a); store.byKey.set(a.key, a);
    if (a.source_item_id) store.bySourceItem.set(`${a.source_id}\n${a.source_item_id}`, a);
    return 'new';
  }
  if (a.title && a.title !== existing.title) existing.title = a.title; // a corrected headline
  if (a.modified_at) existing.modified_at = a.modified_at;
  existing.topic = a.topic ?? existing.topic;
  existing.company = a.company ?? existing.company;
  existing.paywall = a.paywall ?? existing.paywall;
  if (a.excerpt) existing.excerpt = a.excerpt;
  if (a.image) existing.image = a.image;
  return 'seen';
}

const TRANSIENT = new Set(['timeout', 'network_error']);
const isTransient = (err) => err instanceof FetchPolicyError && (TRANSIENT.has(err.code) || (err.code === 'http_error' && /HTTP 5\d\d/.test(err.message)));

// Read one feed, with a small number of retries for a temporary failure. -> { status: 'ok' | 'not_modified' | 'error', ... }.
export async function readFeed(source, prior, { fetcher, retries = 2, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  const headers = {};
  if (prior?.etag) headers['If-None-Match'] = prior.etag;
  else if (prior?.last_modified) headers['If-Modified-Since'] = prior.last_modified;
  let last;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const res = await fetcher.get(source.feed_url, { accept: 'application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.8', allow: FEED_TYPES, headers });
      const validators = { etag: res.validators?.etag ?? null, last_modified: res.validators?.lastModified ?? null };
      if (res.status === 304) return { status: 'not_modified', attempts: attempt + 1, ...validators };
      const feed = parseFeed(res.text);
      return { status: 'ok', attempts: attempt + 1, items: feed.items.slice(0, MAX_ITEMS_PER_FEED), total_items: feed.items.length, ...validators };
    } catch (err) {
      last = err;
      if (attempt < retries && (isTransient(err))) { await sleep(1000 * (attempt + 1) ** 2); continue; }
      break;
    }
  }
  const code = last instanceof FetchPolicyError ? last.code : 'bad_feed';
  return { status: 'error', attempts: retries + 1, error: { code, message: String(last?.message ?? last).slice(0, 200) } };
}

async function pool(items, size, worker) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) { const i = next; next += 1; out[i] = await worker(items[i]); }
  }));
  return out;
}

// -> a summary of the run. `dryRun` reads and judges but writes nothing. `companies` is the directory (name, slug) for reliable company links.
export async function runRefresh({ dir, fetcher = newsFetcher(), now = Date.now, companies = [], concurrency = 3, retries = 2, only = null, dryRun = false, sleep, trigger = 'manual' } = {}) {
  const startedAt = now();
  const registry = await loadRegistry(dir);
  const state = await readState(dir);
  const stored = await readArticles(dir);
  const matcher = companyMatcher(companies);
  const store = { list: stored.map((a) => ({ ...a })), byKey: new Map(), bySourceItem: new Map() };
  for (const a of store.list) { store.byKey.set(a.key ?? a.url, a); if (a.source_item_id) store.bySourceItem.set(`${a.source_id}\n${a.source_item_id}`, a); }

  const due = registry.filter((s) => s.enabled && s.status === 'working' && s.feed_url && (!only || only.includes(s.id)));
  const results = await pool(due, concurrency, async (source) => {
    const prior = state.sources[source.id];
    const read = await readFeed(source, prior, { fetcher, retries, ...(sleep ? { sleep } : {}) });
    return { source, read };
  });

  const perSource = {};
  let ok = 0;
  for (const { source, read } of results) {
    const at = new Date(now()).toISOString();
    const prev = state.sources[source.id] ?? {};
    const row = { ...prev, last_checked_at: at, attempts: read.attempts };
    const counts = { items: 0, accepted: 0, new: 0, rejected: {} };
    if (read.status === 'error') {
      row.last_status = 'error';
      row.last_error = read.error;
      row.consecutive_failures = (prev.consecutive_failures ?? 0) + 1;
    } else {
      ok += 1;
      row.last_status = read.status;
      row.last_error = null;
      row.consecutive_failures = 0;
      row.last_success_at = at;
      row.etag = read.etag ?? null;
      row.last_modified = read.last_modified ?? null;
      if (read.status === 'ok') {
        const unreliable = unreliableDates(read.items);
        counts.items = read.items.length;
        for (const item of read.items) {
          const out = unreliable ? { rejected: 'unreliable_dates' } : normaliseItem(item, source, { now: now(), matcher, baseUrl: source.feed_url });
          if (out.rejected) { counts.rejected[out.rejected] = (counts.rejected[out.rejected] ?? 0) + 1; continue; }
          counts.accepted += 1;
          if (merge(store, out.article) === 'new') counts.new += 1;
        }
        const dates = read.items.map((i) => i.published).filter(Boolean).sort();
        row.newest_item_at = dates.at(-1) ?? null;
      }
    }
    row.last_counts = counts;
    perSource[source.id] = row;
  }

  // A photograph from the approved-image register for every story that has none: chosen once and stored with the story, never re-rolled. A register with a problem is not used at all.
  const register = await readRegister(dir);
  const registerBad = registerProblems(register);
  const photosGiven = registerBad.length === 0 ? assignPhotos(store.list, register, now()) : 0;
  const articles = retain(store.list, now());
  const changed = articlesText(articles) !== articlesText([...stored].sort(byNewest));
  const newStories = results.reduce((n, { source }) => n + (perSource[source.id].last_counts.new ?? 0), 0);
  const run = {
    at: new Date(startedAt).toISOString(),
    sources_read: due.length,
    sources_ok: ok,
    sources_failed: due.length - ok,
    trigger,
    new_stories: newStories,
    photos_assigned: photosGiven,
    photo_register_problems: registerBad.length,
    stored_stories: articles.length,
  };
  const next = {
    ...state,
    sources: { ...state.sources, ...perSource },
    last_run_at: run.at,
    // A refresh in which nothing could be read is not a success, and does not say the news is up to date.
    last_success_at: ok > 0 ? new Date(now()).toISOString() : state.last_success_at,
    // The last time the SCHEDULE (not a person) ran a refresh that read at least one source: the only thing that lets the page say the news is checked twice a day.
    last_scheduled_success_at: ok > 0 && trigger === 'schedule' ? new Date(now()).toISOString() : state.last_scheduled_success_at ?? null,
    last_run: run,
  };
  if (!dryRun) {
    if (changed) await writeArticles(dir, articles);
    await writeState(dir, next);
  }
  return { run, changed, articles, state: next, perSource, dryRun };
}
