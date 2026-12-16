import { describe, it, expect, afterEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { queryFeed, leadOf, gridOf, fundingWeek, amountOf, freshness, STALE_AFTER_HOURS } from '../src/news/feed.js';
import { createNewsRouter } from '../src/routes/news.js';
import { HttpError } from '../src/catalog/respond.js';
import { validateRegistry, loadRegistry } from '../src/news/registry.js';
import { decide } from '../src/news/verdict.js';
import { slotAt } from '../src/jobsync/slot.js';
import { topicOf, relevance } from '../src/news/classify.js';
import { NOW, source, tempData, cleanup } from './helpers/news.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const hoursAgo = (h) => new Date(NOW - h * 3600000).toISOString();
const art = (id, h, over = {}) => ({ id, url: `https://x.example/${id}`, key: `https://x.example/${id}`, source_id: 's', publisher: 'Daily', title: `Story ${id}`, published_at: hoursAgo(h), modified_at: null, first_seen_at: hoursAgo(h), topic: null, company: null, paywall: null, excerpt: null, ...over });
const state = (h = 2) => ({ last_success_at: hoursAgo(h), sources: {} });

describe('the feed', () => {
  const articles = [art('a', 2, { topic: 'funding' }), art('b', 30, { topic: 'launches' }), art('c', 24 * 10, { topic: 'funding', company: { slug: 'canva', name: 'Canva' } }), art('d', 24 * 20, { topic: 'acquisitions' }), art('e', 24 * 40)];

  it('lists the last 14 days newest first, with older coverage reached separately', () => {
    const recent = queryFeed({ articles, state: state() }, { now: NOW });
    expect([recent.lead.id, ...recent.supporting.map((r) => r.id), ...recent.results.map((r) => r.id)]).toEqual(['a', 'b', 'c']);
    expect(recent.older_count).toBe(2);
    const older = queryFeed({ articles, state: state() }, { window: 'older', now: NOW });
    expect(older.results.map((r) => r.id)).toEqual(['d', 'e']);
    expect(older.lead).toBeNull();
  });

  it('sorts by publication time whatever order the stories were stored in', () => {
    const shuffled = [art('old', 100), art('new', 1), art('mid', 50)];
    const v = queryFeed({ articles: shuffled.sort((x, y) => (x.id < y.id ? -1 : 1)), state: state() }, { now: NOW, topic: null });
    // the lead needs a topic, so there is none here and the list is the whole order
    expect(v.lead).toBeNull();
    expect(v.results.map((r) => r.id)).toEqual(['new', 'mid', 'old']);
  });

  it('filters by topic and searches headline or company, and keeps counts for the chips', () => {
    expect(queryFeed({ articles, state: state() }, { now: NOW, topic: 'funding' }).results.map((r) => r.id)).toEqual(['a', 'c']);
    expect(queryFeed({ articles, state: state() }, { now: NOW, q: 'canva' }).results.map((r) => r.id)).toEqual(['c']);
    expect(queryFeed({ articles, state: state() }, { now: NOW, q: 'story B' }).results.map((r) => r.id)).toEqual(['b']);
    expect(queryFeed({ articles, state: state() }, { now: NOW }).topics).toMatchObject({ funding: 2, launches: 1, acquisitions: 0 });
  });

  it('pages the rest after the lead', () => {
    const many = Array.from({ length: 30 }, (_, i) => art(`m${i}`, 1 + i, { topic: 'funding' }));
    const first = queryFeed({ articles: many, state: state() }, { now: NOW, limit: 10 });
    expect(first.lead.id).toBe('m0');
    expect(first.supporting.map((s) => s.id)).toEqual(['m1', 'm2']);
    expect(first.results[0].id).toBe('m3'); // the grid is not repeated in the list
    expect(first.results).toHaveLength(10);
    expect(first).toMatchObject({ hasMore: true, nextOffset: 10 });
    const next = queryFeed({ articles: many, state: state() }, { now: NOW, limit: 10, offset: 10 });
    expect(next.lead).toBeNull();
    expect(next.results[0].id).toBe('m13');
  });
});

describe('the lead story rule', () => {
  it('is the newest story from the last 3 days that has a topic and is not subscriber content, and is omitted when there is none', () => {
    const list = [art('x', 1, { topic: null }), art('y', 2, { topic: 'funding', paywall: 'partial' }), art('z', 5, { topic: 'launches' }), art('w', 80, { topic: 'funding' })];
    expect(leadOf(list, NOW).id).toBe('z');
    expect(leadOf([art('w', 80, { topic: 'funding' })], NOW)).toBeNull();
    expect(leadOf([], NOW)).toBeNull();
  });
  it('only comes with the plain first page of the recent news', () => {
    const list = [art('z', 5, { topic: 'launches' })];
    expect(queryFeed({ articles: list, state: state() }, { now: NOW, q: 'story' }).lead).toBeNull();
    expect(queryFeed({ articles: list, state: state() }, { now: NOW, topic: 'launches' }).lead).toBeNull();
  });
});

describe('freshness and the stale notice', () => {
  it('is stale only when the last successful refresh is overdue, or there has never been one', () => {
    expect(freshness({ last_success_at: hoursAgo(11) }, NOW).stale).toBe(false);
    expect(freshness({ last_success_at: hoursAgo(STALE_AFTER_HOURS + 1) }, NOW).stale).toBe(true);
    expect(freshness({ last_success_at: null }, NOW)).toMatchObject({ stale: true, last_checked_at: null });
  });
});

describe('GET /api/news and /api/news/feed', () => {
  const dirs = [];
  afterEach(async () => { await Promise.all(dirs.splice(0).map(cleanup)); });
  const app = async (articles, sources = [source()]) => {
    const dir = await tempData(sources, articles);
    dirs.push(dir);
    const a = express();
    a.use('/api/news', createNewsRouter({ dir, now: () => NOW })); // (the stories are dated from NOW, so the page's windows must run from it too)
    a.use((err, req, res, next) => (err instanceof HttpError ? res.status(err.status).json({ error: err.message }) : next(err))); // eslint-disable-line no-unused-vars
    return a;
  };
  const recent = () => [art('r1', 1, { topic: 'funding' }), art('r2', 3)];

  it('keeps the older shape the ticker and the company panel read', async () => {
    const res = await request(await app(recent())).get('/api/news');
    expect(res.status).toBe(200);
    expect(res.body.source).toBe('stored');
    expect(res.body.deals[0]).toMatchObject({ headline: 'Story r1', url: 'https://x.example/r1' });
    expect(res.body.deals[0].meta).toMatch(/^Daily · \d/);
    expect(res.body).toHaveProperty('stale');
  });

  it('serves a page from the stored news, without going out to any publisher', async () => {
    const fetched = [];
    const real = globalThis.fetch;
    globalThis.fetch = (...a) => { fetched.push(a[0]); return real(...a); };
    try {
      const res = await request(await app(recent())).get('/api/news/feed?refresh=1&force=true');
      expect(res.status).toBe(200);
      expect(res.body.lead.id).toBe('r1');
      expect(fetched).toEqual([]);
    } finally { globalThis.fetch = real; }
  });

  it('answers a bad question with 400 and an empty store with an empty, stale page', async () => {
    const a = await app([]);
    for (const bad of ['window=future', 'topic=gossip', 'limit=0', 'limit=500', 'offset=-1']) expect((await request(a).get(`/api/news/feed?${bad}`)).status, bad).toBe(400);
    const empty = await request(a).get('/api/news/feed');
    expect(empty.body).toMatchObject({ lead: null, results: [], count: 0, stale: true });
  });

  it('lists only the publications whose last read worked, and never a failing one as covered', async () => {
    const sources = [source({ id: 'good', publisher: 'Good Daily' }), source({ id: 'bad', publisher: 'Bad Daily' }), source({ id: 'idle', publisher: 'Idle', status: 'awaiting_review', enabled: false, feed_url: null, confirmed_on: null })];
    const { sources: listed } = queryFeed({ articles: [], state: { last_success_at: hoursAgo(1), sources: { good: { last_status: 'ok' }, bad: { last_status: 'error' } } }, registry: sources }, { now: NOW });
    expect(listed.map((s) => s.name)).toEqual(['Good Daily']);
  });
});

describe('the registry', () => {
  it('ships valid: every source has notes, only working sources with a confirmed feed are read, none is invented', async () => {
    const rows = await loadRegistry(path.join(here, '..', 'src', 'data'));
    expect(validateRegistry(rows)).toEqual([]);
    for (const s of rows) {
      if (s.enabled) expect(s.status === 'working' && s.feed_url).toBeTruthy();
      if (s.status !== 'working') expect(s.enabled).toBe(false);
    }
    const names = rows.map((s) => s.id);
    for (const wanted of ['startup-daily', 'smartcompany-startupsmart', 'startup-news-wa', 'innovationaus', 'business-news-australia', 'overnight-success', 'capital-brief', 'innovation-bay', 'blackbird', 'airtree', 'square-peg', 'main-sequence', 'investible', 'black-nova', 'startmate', 'antler-insights', 'google-news']) expect(names).toContain(wanted);
    // Google News is no longer the news system: it is not read.
    expect(rows.find((s) => s.id === 'google-news').enabled).toBe(false);
  });
  it('refuses to enable a source with no confirmed feed', () => {
    const base = source();
    expect(validateRegistry([{ ...base, feed_url: null }]).join()).toMatch(/enabled/);
    expect(validateRegistry([{ ...base, status: 'awaiting_review' }]).join()).toMatch(/only a working source/);
    expect(validateRegistry([{ ...base }, { ...base }]).join()).toMatch(/duplicate/);
  });
  it('ships stored news that is sound: each story has a publisher address and a real, past publication time from a registered source, with no duplicate', async () => {
    const dir = path.join(here, '..', 'src', 'data');
    const rows = await loadRegistry(dir);
    const { articles } = JSON.parse(await readFile(path.join(dir, 'news_articles.json'), 'utf-8'));
    const state = JSON.parse(await readFile(path.join(dir, 'news_state.json'), 'utf-8'));
    const ids = new Set(rows.map((s) => s.id));
    const seen = new Set();
    for (const a of articles) {
      expect(ids.has(a.source_id), `${a.url}: source ${a.source_id} is not in the registry`).toBe(true);
      expect(a.url, a.id).toMatch(/^https:\/\//);
      expect(Number.isNaN(Date.parse(a.published_at)), `${a.url}: published_at`).toBe(false);
      expect(Date.parse(a.published_at), `${a.url}: published in the future`).toBeLessThanOrEqual(Date.parse(state.last_run_at ?? new Date().toISOString()) + 86400000);
      expect(a.first_seen_at >= a.published_at || a.modified_at !== undefined, a.id).toBe(true);
      expect(seen.has(a.key), `${a.url}: duplicate`).toBe(false);
      seen.add(a.key);
    }
    if (articles.length) expect(state.last_success_at, 'stories without a recorded successful read').toBeTruthy();
    expect(articles.map((a) => a.published_at)).toEqual([...articles.map((a) => a.published_at)].sort().reverse());
  });
});

describe('what a headline is about', () => {
  it('classifies by rule and leaves a topic empty when none clearly applies', () => {
    const t = (title) => topicOf({ title });
    expect(t('Canva acquires a design startup')).toBe('acquisitions');
    expect(t('Munters snaps up Melbourne AI firm')).toBe('acquisitions');
    expect(t('Aura Ventures closes Fund III with $60m')).toBe('venture-capital');
    expect(t('Startup X raises $5m in seed round')).toBe('funding');
    expect(t('Startup X launches new AI agent')).toBe('launches');
    expect(t('WA opens startup grant applications')).toBe('ecosystem');
    expect(t('Closes the deal on Friday')).toBeNull();
    expect(t('Has Canva found its AI moat?')).toBeNull();
  });
  it('drops promotion and job ads', () => {
    expect(relevance({ title: 'Sponsored: Win a trip' }, 'startup').keep).toBe(false);
    expect(relevance({ title: 'We\'re hiring: apply now' }, 'startup').keep).toBe(false);
    expect(relevance({ title: 'Startup X raises $5m' }, 'startup').keep).toBe(true);
    // a startup publication also prints general news: kept only when about startups, Australia or a company in the directory, or when a rule gives it a topic
    expect(relevance({ title: 'Nvidia CEO saw no red flags in alleged spy affair' }, 'startup').keep).toBe(false);
    expect(relevance({ title: 'Woolies shuts site after a second breach' }, 'startup').keep).toBe(false);
    expect(relevance({ title: 'Does ChatGPT Ads have a product-market fit problem?' }, 'startup').keep).toBe(true);
    expect(relevance({ title: '7 ways to use the new assistant' }, 'startup', true).keep).toBe(true);
    expect(relevance({ title: 'WA opens startup grant applications' }, 'startup').keep).toBe(true);
    expect(relevance({ title: 'Global startup raises $5m' }, 'global').keep).toBe(false);
    expect(relevance({ title: 'Sydney startup raises $5m' }, 'global').keep).toBe(true);
  });
});

describe('twice a day, Melbourne time', () => {
  // The workflow schedule is cron '10 8,20 * * *' with timezone Australia/Melbourne, so GitHub fires at 8:10 local whatever the offset.
  it('8:10 am and pm in Melbourne are different UTC times either side of the daylight-saving change, and the same slot', () => {
    expect(slotAt(Date.parse('2026-10-02T22:10:00Z'))?.id).toBe('2026-10-03 AM'); // before the change: UTC+10
    expect(slotAt(Date.parse('2026-10-04T21:10:00Z'))?.id).toBe('2026-10-05 AM'); // after: UTC+11
    expect(slotAt(Date.parse('2026-12-10T09:10:00Z'))?.id).toBe('2026-12-10 PM'); // 20:10 AEDT
    expect(slotAt(Date.parse('2026-12-10T00:10:00Z'))?.id).toBe('2026-12-10 AM');
    expect(slotAt(Date.parse('2026-12-10T05:00:00Z'))).toBeNull(); // 16:00: outside both windows
  });
});

describe('what a refresh commits and deploys', () => {
  it('commits when stories changed or a source was read; deploys on a story change or the morning check; nothing when no source could be read', () => {
    expect(decide({ articlesChanged: true, successAdvanced: true, slot: '2026-12-10 PM' })).toMatchObject({ commit: true, deploy: true });
    expect(decide({ articlesChanged: false, successAdvanced: true, slot: '2026-12-10 AM' })).toMatchObject({ commit: true, deploy: true });
    expect(decide({ articlesChanged: false, successAdvanced: true, slot: '2026-12-10 PM' })).toMatchObject({ commit: true, deploy: false });
    expect(decide({ articlesChanged: false, successAdvanced: false, slot: '2026-12-10 AM' })).toMatchObject({ commit: false, deploy: false });
  });
});

describe('the top of the page: a lead and two supporting stories', () => {
  const from = (id, h, publisher, over = {}) => art(id, h, { publisher, topic: 'funding', ...over });

  it('is the lead, then the next two newest topic stories of the week, from other publishers when there are some', () => {
    const list = [from('a', 2, 'Daily'), from('b', 3, 'Daily'), from('c', 5, 'Weekly'), from('d', 6, 'Monthly'), from('e', 7, 'Daily')];
    const { lead, supporting } = gridOf(list, NOW);
    expect(lead.id).toBe('a');
    expect(supporting.map((s) => s.id)).toEqual(['c', 'd']); // b is also Daily: other publishers first
  });

  it('adapts when there are fewer than three: two stories, one, or none; and never uses subscriber content, an unclassified story or one older than a week', () => {
    expect(gridOf([from('a', 2, 'Daily'), from('b', 3, 'Weekly')], NOW).supporting.map((s) => s.id)).toEqual(['b']);
    expect(gridOf([from('a', 2, 'Daily')], NOW).supporting).toEqual([]);
    expect(gridOf([from('a', 2, 'Daily', { paywall: 'partial' }), from('b', 3, 'W', { topic: null })], NOW)).toEqual({ lead: null, supporting: [] });
    expect(gridOf([from('a', 2, 'Daily'), from('old', 24 * 9, 'Weekly')], NOW).supporting).toEqual([]);
  });

  it('is only sent with the plain first page; a topic or a search shows no grid, and the later pages are the list', () => {
    const list = [from('a', 2, 'Daily'), from('b', 3, 'Weekly'), from('c', 5, 'Monthly')];
    expect(queryFeed({ articles: list, state: state() }, { now: NOW }).supporting).toHaveLength(2);
    expect(queryFeed({ articles: list, state: state() }, { now: NOW, topic: 'funding' }).supporting).toEqual([]);
    expect(queryFeed({ articles: list, state: state() }, { now: NOW, offset: 1 }).supporting).toEqual([]);
  });
});

describe('Funding this week', () => {
  it('lists up to five funding stories of the last 7 days, newest first, not the ones in the grid, and nothing when there are none', () => {
    const list = [art('a', 2, { topic: 'funding' }), art('b', 3, { topic: 'funding' }), art('c', 5, { topic: 'funding' }), ...Array.from({ length: 6 }, (_, i) => art(`f${i}`, 10 + i, { topic: 'funding' })), art('l', 4, { topic: 'launches' }), art('old', 24 * 9, { topic: 'funding' })];
    const view = queryFeed({ articles: list, state: state() }, { now: NOW });
    const grid = new Set([view.lead.id, ...view.supporting.map((s) => s.id)]);
    expect(view.funding_week).toHaveLength(5);
    expect(view.funding_week.every((f) => !grid.has(f.id) && f.topic === 'funding')).toBe(true);
    expect(view.funding_week.map((f) => f.id)).toEqual(['c', 'f0', 'f1', 'f2', 'f3']); // the grid took a, b and the launch l
    expect(queryFeed({ articles: [art('x', 3, { topic: 'launches' })], state: state() }, { now: NOW }).funding_week).toEqual([]);
    expect(fundingWeek([], NOW)).toEqual([]);
  });

  it('shows an amount only when the headline states it, as written, and none otherwise', () => {
    expect(amountOf('Hercules raises $62m in Series A')).toBe('$62m');
    expect(amountOf('Startup lands A$2.9 million seed round')).toBe('A$2.9 million');
    expect(amountOf('Firm closes US$20m round')).toBe('US$20m');
    expect(amountOf('Elita gets a capital raise and a new product')).toBeNull();
    const v = queryFeed({ articles: [art('a', 2, { topic: 'funding', title: 'Hercules raises $62m' }), art('b', 3, { topic: 'launches', title: 'Launch with $5m fanfare' })], state: state() }, { now: NOW });
    expect(v.lead.amount).toBe('$62m');
    expect(v.supporting[0].amount).toBeNull(); // only a funding story carries an amount
  });
});

describe('pictures and "checked twice daily"', () => {
  it('serves a picture only when the stored story has one, with the publisher\'s caption as its alt text or an empty alt', () => {
    const v = queryFeed({ articles: [art('a', 2, { topic: 'funding', image: { url: 'https://img.example/a.jpg', caption: 'Founders in an office' } }), art('b', 3, { topic: 'launches', image: { url: 'https://img.example/b.jpg', caption: null } }), art('c', 5, { topic: 'funding' })], state: state() }, { now: NOW });
    expect(v.lead.image).toEqual({ url: 'https://img.example/a.jpg', alt: 'Founders in an office' });
    expect(v.supporting[0].image).toEqual({ url: 'https://img.example/b.jpg', alt: '' });
    expect(v.supporting[1].image).toBeNull();
  });
  it('says twice daily only after the schedule itself has run a refresh that worked, and not while the news is overdue', () => {
    expect(freshness({ last_success_at: hoursAgo(2) }, NOW).checked_twice_daily).toBe(false);
    expect(freshness({ last_success_at: hoursAgo(2), last_scheduled_success_at: hoursAgo(2) }, NOW).checked_twice_daily).toBe(true);
    expect(freshness({ last_success_at: hoursAgo(80), last_scheduled_success_at: hoursAgo(80) }, NOW).checked_twice_daily).toBe(false);
  });
});
