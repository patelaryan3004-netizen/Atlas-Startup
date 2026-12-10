import { describe, it, expect, afterEach } from 'vitest';
import { runRefresh, cleanTitle, unreliableDates } from '../src/news/refresh.js';
import { readArticles, readState } from '../src/news/newsData.js';
import { createNewsStore, queryFeed } from '../src/news/feed.js';
import { NOW, source, tempData, cleanup, readJson, rssItem, rss, fakeFetcher, refusal } from './helpers/news.js';

const dirs = [];
const setup = async (sources, articles) => { const d = await tempData(sources, articles); dirs.push(d); return d; };
afterEach(async () => { await Promise.all(dirs.splice(0).map(cleanup)); });
const URL1 = 'https://daily.example/feed/';
const run = (dir, table, extra = {}) => runRefresh({ dir, fetcher: fakeFetcher(table), now: () => NOW, sleep: async () => {}, ...extra });

describe('dates', () => {
  it('keeps the publisher\'s publication time and never replaces it with the day it was found', async () => {
    const dir = await setup();
    await run(dir, { [URL1]: rss([rssItem({ date: 'Mon, 30 Nov 2026 01:00:00 +0000' })]) });
    const [a] = await readArticles(dir);
    expect(a.published_at).toBe('2026-11-30T01:00:00.000Z');
    expect(a.first_seen_at).toBe('2026-12-10T00:10:00.000Z');
    // seen again, much later: the publication time and first-seen time are not touched
    await runRefresh({ dir, fetcher: fakeFetcher({ [URL1]: rss([rssItem({ date: 'Mon, 30 Nov 2026 01:00:00 +0000' })]) }), now: () => NOW + 5 * 86400000 });
    const [b] = await readArticles(dir);
    expect(b.published_at).toBe(a.published_at);
    expect(b.first_seen_at).toBe(a.first_seen_at);
  });

  it('keeps the publisher\'s "modified" time apart from the publication time', async () => {
    const dir = await setup();
    const atom = `<feed><entry><id>1</id><title>Startup Y raises $3m seed round</title><link rel="alternate" href="https://daily.example/y"/><published>2026-12-08T01:00:00Z</published><updated>2026-12-09T05:00:00Z</updated></entry></feed>`;
    await run(dir, { [URL1]: atom });
    const [a] = await readArticles(dir);
    expect(a).toMatchObject({ published_at: '2026-12-08T01:00:00.000Z', modified_at: '2026-12-09T05:00:00.000Z' });
  });

  it('does not keep a story with no date, an invalid date, a date in the future or one over a year old', async () => {
    const dir = await setup();
    const r = await run(dir, { [URL1]: rss([
      rssItem({ link: 'https://daily.example/none', date: '' }),
      rssItem({ link: 'https://daily.example/bad', date: 'sometime soon' }),
      rssItem({ link: 'https://daily.example/future', date: 'Mon, 21 Dec 2026 00:00:00 +0000' }),
      rssItem({ link: 'https://daily.example/old', date: 'Mon, 01 Jan 2024 00:00:00 +0000' }),
      rssItem({ link: 'https://daily.example/ok', date: 'Wed, 09 Dec 2026 00:00:00 +0000' }),
    ]) });
    expect(r.perSource.daily.last_counts.rejected).toEqual({ no_date: 2, future_date: 1, too_old: 1 });
    expect((await readArticles(dir)).map((a) => a.url)).toEqual(['https://daily.example/ok']);
  });

  it('refuses a feed that stamps every item with one time, as unreliable', async () => {
    const items = Array.from({ length: 6 }, (_, i) => rssItem({ link: `https://daily.example/${i}`, date: 'Thu, 10 Dec 2026 00:00:00 +0000' }));
    expect(unreliableDates(items.map(() => ({ published: '2026-12-10T00:00:00.000Z' })))).toBe(true);
    const dir = await setup();
    const r = await run(dir, { [URL1]: rss(items) });
    expect(r.perSource.daily.last_counts.rejected).toEqual({ unreliable_dates: 6 });
    expect(await readArticles(dir)).toEqual([]);
  });
});

describe('duplicates', () => {
  it('a second run of the same feed creates nothing new and rewrites no story', async () => {
    const dir = await setup();
    const feed = rss([rssItem({ link: 'https://daily.example/a?utm_source=x' }), rssItem({ link: 'https://daily.example/b', title: 'Startup B secures $2m round' })]);
    const first = await run(dir, { [URL1]: feed });
    expect(first.run.new_stories).toBe(2);
    const before = await readJson(dir, 'news_articles.json');
    const second = await run(dir, { [URL1]: feed });
    expect(second.run.new_stories).toBe(0);
    expect(second.changed).toBe(false);
    expect(await readJson(dir, 'news_articles.json')).toEqual(before);
  });

  it('the same article in two feeds of one publisher is one story; different articles on one company are not merged', async () => {
    const dir = await setup([source({ id: 'a', feed_url: 'https://daily.example/a.xml' }), source({ id: 'b', feed_url: 'https://daily.example/b.xml' })]);
    await run(dir, {
      'https://daily.example/a.xml': rss([rssItem({ link: 'https://daily.example/s/1', title: 'Canva raises $50m in new round' })]),
      'https://daily.example/b.xml': rss([rssItem({ link: 'https://www.daily.example/s/1/?utm_medium=rss', title: 'Canva raises $50m in new round' }), rssItem({ link: 'https://daily.example/s/2', title: 'Canva unveils a new design tool' })]),
    });
    expect((await readArticles(dir)).map((a) => a.url).sort()).toEqual(['https://daily.example/s/1', 'https://daily.example/s/2']);
  });

  it('a story whose address changed but whose source id did not is still one story', async () => {
    const dir = await setup();
    await run(dir, { [URL1]: rss([rssItem({ link: 'https://daily.example/old-slug', guid: 'g-1' })]) });
    await run(dir, { [URL1]: rss([rssItem({ link: 'https://daily.example/new-slug', guid: 'g-1', title: 'Startup X raises $5m seed round (corrected)' })]) });
    const all = await readArticles(dir);
    expect(all).toHaveLength(1);
    expect(all[0].title).toContain('corrected');
  });
});

describe('what is kept, and what it says', () => {
  it('does not keep an unrelated headline from a general publication, and keeps a startup one', async () => {
    const dir = await setup([source({ scope: 'general' })]);
    const r = await run(dir, { [URL1]: rss([rssItem({ link: 'https://daily.example/p', title: 'Council approves new car park', desc: 'Parking.' }), rssItem({ link: 'https://daily.example/s', title: 'Startup Z closes Series A round' })]) });
    expect(r.perSource.daily.last_counts.rejected).toEqual({ irrelevant: 1 });
    expect((await readArticles(dir)).map((a) => a.url)).toEqual(['https://daily.example/s']);
  });

  it('invents nothing: an excerpt only where the registry allows it, the publisher\'s paywall label, a topic only when a rule applies', async () => {
    const dir = await setup([source({ paywall: 'partial' })]);
    await run(dir, { [URL1]: rss([rssItem({ title: 'Anything at all about startup founders today', desc: 'Some words from the publisher.' })]) });
    const [a] = await readArticles(dir);
    expect(a).toMatchObject({ excerpt: null, topic: null, company: null, paywall: 'partial' });
    const dir2 = await setup([source({ excerpt_allowed: true })]);
    await run(dir2, { [URL1]: rss([rssItem({ desc: 'Some words from the publisher.' })]) });
    expect((await readArticles(dir2))[0].excerpt).toBe('Some words from the publisher.');
  });

  it('links a company only when the headline reliably names exactly one', async () => {
    const companies = [{ name: 'Airwallex', slug: 'airwallex' }, { name: 'Canva', slug: 'canva' }, { name: 'Hatch', slug: 'hatch' }, { name: 'Pearler', slug: 'pearler' }, { name: 'Pearler', slug: 'pearler-2' }];
    const dir = await setup();
    await run(dir, { [URL1]: rss([
      rssItem({ link: 'https://daily.example/1', date: 'Tue, 01 Dec 2026 00:00:00 +0000', title: 'Airwallex raises $300m Series G' }),
      rssItem({ link: 'https://daily.example/2', date: 'Tue, 02 Dec 2026 00:00:00 +0000', title: 'Ex-Canva trio launches a new startup' }),
      rssItem({ link: 'https://daily.example/3', date: 'Tue, 03 Dec 2026 00:00:00 +0000', title: 'Airwallex and Canva back the same startup fund' }),
      rssItem({ link: 'https://daily.example/4', date: 'Tue, 04 Dec 2026 00:00:00 +0000', title: 'Hatch your startup plan this summer' }),
      rssItem({ link: 'https://daily.example/5', date: 'Tue, 05 Dec 2026 00:00:00 +0000', title: 'Pearler raises $20m startup round' }),
    ]) }, { companies });
    const by = Object.fromEntries((await readArticles(dir)).map((a) => [a.url.slice(-1), a.company?.slug ?? null]));
    expect(by).toEqual({ 1: 'airwallex', 2: null, 3: null, 4: null, 5: null });
  });

  it('puts the publisher once: a trailing "- Publisher" is dropped from the headline', () => {
    expect(cleanTitle('Startup raises $5m - Daily News', 'Daily News')).toBe('Startup raises $5m');
    expect(cleanTitle('Startup raises $5m | Daily News', 'Daily News')).toBe('Startup raises $5m');
    expect(cleanTitle('Startup raises $5m - a big week', 'Daily News')).toBe('Startup raises $5m - a big week');
  });

  it('never keeps a link that is not a web page of an article', async () => {
    const dir = await setup();
    const r = await run(dir, { [URL1]: rss([rssItem({ link: 'javascript:alert(1)' }), rssItem({ link: 'https://daily.example/' }), rssItem({ link: 'https://daily.example/ok-article' })]) });
    expect(r.perSource.daily.last_counts.rejected).toEqual({ bad_link: 2 });
  });
});

describe('failures', () => {
  const two = () => [source({ id: 'one', feed_url: 'https://one.example/f' }), source({ id: 'two', feed_url: 'https://two.example/f' })];

  it('a failed source keeps its earlier stories and does not stop the others', async () => {
    const dir = await setup(two());
    await run(dir, { 'https://one.example/f': rss([rssItem({ link: 'https://one.example/a' })]), 'https://two.example/f': rss([rssItem({ link: 'https://two.example/a' })]) });
    const r = await run(dir, { 'https://one.example/f': refusal('network_error'), 'https://two.example/f': rss([rssItem({ link: 'https://two.example/a' }), rssItem({ link: 'https://two.example/b', title: 'Startup Q raises $9m seed round' })]) });
    expect(r.perSource.one).toMatchObject({ last_status: 'error', consecutive_failures: 1 });
    expect(r.run).toMatchObject({ sources_ok: 1, sources_failed: 1, new_stories: 1 });
    expect((await readArticles(dir)).map((a) => a.url).sort()).toEqual(['https://one.example/a', 'https://two.example/a', 'https://two.example/b']);
    const state = await readState(dir);
    expect(state.sources.one.last_success_at).toBe('2026-12-10T00:10:00.000Z'); // its own last good read, from the first run
  });

  it('a refresh in which no source could be read changes no story and does not move "last success"', async () => {
    const dir = await setup(two());
    await run(dir, { 'https://one.example/f': rss([rssItem({ link: 'https://one.example/a' })]), 'https://two.example/f': rss([]) });
    const before = (await readState(dir)).last_success_at;
    const later = NOW + 12 * 3600000;
    const r = await runRefresh({ dir, fetcher: fakeFetcher({ 'https://one.example/f': refusal('timeout'), 'https://two.example/f': refusal('http_error', 'HTTP 500') }), now: () => later, sleep: async () => {} });
    expect(r.run.sources_ok).toBe(0);
    const state = await readState(dir);
    expect(state.last_success_at).toBe(before);
    expect(state.last_run_at).toBe(new Date(later).toISOString());
    expect(await readArticles(dir)).toHaveLength(1);
  });

  it('retries a temporary error a small number of times, and not a refusal', async () => {
    const dir = await setup();
    const ok = rss([rssItem()]);
    const f = fakeFetcher({ [URL1]: (n) => (n < 3 ? refusal('timeout') : ok) });
    const r = await runRefresh({ dir, fetcher: f, now: () => NOW, sleep: async () => {} });
    expect(f.calls).toHaveLength(3);
    expect(r.perSource.daily).toMatchObject({ last_status: 'ok', attempts: 3 });
    const f2 = fakeFetcher({ [URL1]: refusal('robots_disallow') });
    const r2 = await runRefresh({ dir, fetcher: f2, now: () => NOW, sleep: async () => {} });
    expect(f2.calls).toHaveLength(1);
    expect(r2.perSource.daily.last_error.code).toBe('robots_disallow');
  });

  it('a page that is not a feed is an error, not an empty success', async () => {
    const dir = await setup();
    const r = await run(dir, { [URL1]: '<html>login</html>' });
    expect(r.perSource.daily).toMatchObject({ last_status: 'error', last_error: { code: 'bad_feed' } });
  });

  it('asks again conditionally, and a "not modified" answer keeps everything and counts as a read', async () => {
    const dir = await setup();
    await run(dir, { [URL1]: rss([rssItem()]) });
    const f = fakeFetcher({ [URL1]: { status: 304 } });
    const r = await runRefresh({ dir, fetcher: f, now: () => NOW + 3600000, sleep: async () => {} });
    expect(f.calls[0].headers['If-None-Match']).toBe('"v1"');
    expect(r.perSource.daily.last_status).toBe('not_modified');
    expect(r.run.sources_ok).toBe(1);
    expect(await readArticles(dir)).toHaveLength(1);
  });

  it('does not read a source that is not working and enabled', async () => {
    const dir = await setup([source({ id: 'off', enabled: false }), source({ id: 'wait', status: 'awaiting_review', enabled: false, feed_url: null, confirmed_on: null })]);
    const f = fakeFetcher({});
    const r = await runRefresh({ dir, fetcher: f, now: () => NOW });
    expect(f.calls).toHaveLength(0);
    expect(r.run.sources_read).toBe(0);
  });
});

describe('storage', () => {
  it('survives a restart: a new process reads the stored stories, and the feed answers from them', async () => {
    const dir = await setup();
    await run(dir, { [URL1]: rss([rssItem({ link: 'https://daily.example/a' }), rssItem({ link: 'https://daily.example/b', title: 'Startup B secures $2m round', date: 'Tue, 08 Dec 2026 00:00:00 +0000' })]) });
    const reopened = createNewsStore(dir); // as if the server had restarted
    const data = await reopened();
    const view = queryFeed({ ...data, registry: [] }, { now: NOW });
    expect([view.lead?.url, ...view.supporting.map((r) => r.url), ...view.results.map((r) => r.url)].filter(Boolean).sort()).toEqual(['https://daily.example/a', 'https://daily.example/b']);
    expect(view.last_checked_at).toBe('2026-12-10T00:10:00.000Z');
  });

  it('a dry run reads and judges but writes nothing', async () => {
    const dir = await setup();
    const r = await run(dir, { [URL1]: rss([rssItem()]) }, { dryRun: true });
    expect(r.run.new_stories).toBe(1);
    expect(await readArticles(dir)).toEqual([]);
    expect((await readState(dir)).last_success_at).toBeNull();
  });
});

describe('the shared fetcher answers a conditional request', () => {
  it('returns the validators with a feed, and "not modified" with no body for a 304, and sends the validators it was given', async () => {
    const { createFetcher } = await import('../src/discovery/http.js');
    const seen = [];
    const fetchImpl = async (url, init) => {
      if (url.endsWith('/robots.txt')) return new Response('', { status: 404 });
      seen.push(init.headers);
      return seen.length === 1
        ? new Response('<rss><channel></channel></rss>', { status: 200, headers: { 'content-type': 'application/rss+xml', etag: '"abc"', 'last-modified': 'Wed, 09 Dec 2026 23:00:00 GMT' } })
        : new Response(null, { status: 304, headers: { etag: '"abc"' } });
    };
    const fetcher = createFetcher({ fetchImpl, resolveHost: async () => ['93.184.216.34'], sleep: async () => {}, minDelayMs: 0 });
    const first = await fetcher.get('https://feed.example/rss', { accept: 'application/rss+xml', allow: ['application/rss+xml'] });
    expect(first.validators).toEqual({ etag: '"abc"', lastModified: 'Wed, 09 Dec 2026 23:00:00 GMT' });
    const again = await fetcher.get('https://feed.example/rss', { accept: 'application/rss+xml', allow: ['application/rss+xml'], headers: { 'If-None-Match': '"abc"' } });
    expect(again).toMatchObject({ status: 304, text: '' });
    expect(seen[1]['If-None-Match']).toBe('"abc"');
  });
});

describe('pictures and the trigger', () => {
  const withPicture = (link) => `<item><title>Startup X raises $5m seed round</title><link>${link}</link><pubDate>Wed, 09 Dec 2026 23:00:00 +0000</pubDate><media:content url="https://img.example/p.jpg" medium="image"/><media:description>Two founders</media:description></item>`;
  const feedWith = (item) => `<?xml version="1.0"?><rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/"><channel>${item}</channel></rss>`;

  it('keeps a picture address only for a source whose registry row permits pictures, and never otherwise', async () => {
    const off = await setup([source({ image_allowed: false })]);
    await run(off, { [URL1]: feedWith(withPicture('https://daily.example/p1')) });
    expect((await readArticles(off))[0].image).toBeNull();
    const on = await setup([source({ image_allowed: true })]);
    await run(on, { [URL1]: feedWith(withPicture('https://daily.example/p1')) });
    expect((await readArticles(on))[0].image).toEqual({ url: 'https://img.example/p.jpg', caption: 'Two founders' });
  });

  it('reads a picture from the item\'s own markup when there is no media tag, and refuses tracking pixels, logos and non-https addresses', async () => {
    const { parseFeed } = await import('../src/news/parse.js');
    const html = (img) => `<rss><channel><item><title>T</title><link>https://a.example/x</link><description><![CDATA[<p>hi</p>${img}]]></description></item></channel></rss>`;
    expect(parseFeed(html('<img src="https://cdn.example/photo.jpg" alt="">')).items[0].image.url).toBe('https://cdn.example/photo.jpg');
    expect(parseFeed(html('<img src="https://cdn.example/tracking-pixel.gif">')).items[0].image).toBeNull();
    expect(parseFeed(html('<img src="https://cdn.example/site-logo.png">')).items[0].image).toBeNull();
    expect(parseFeed(html('<img src="http://cdn.example/photo.jpg">')).items[0].image).toBeNull();
  });

  it('records when the SCHEDULE last ran a refresh that worked, apart from a person\'s run', async () => {
    const dir = await setup();
    await run(dir, { [URL1]: rss([rssItem()]) }, { trigger: 'dispatch' });
    expect((await readState(dir)).last_scheduled_success_at).toBeNull();
    await run(dir, { [URL1]: rss([rssItem()]) }, { trigger: 'schedule' });
    expect((await readState(dir)).last_scheduled_success_at).toBe('2026-12-10T00:10:00.000Z');
    await run(dir, { [URL1]: refusal('timeout') }, { trigger: 'dispatch' });
    expect((await readState(dir)).last_scheduled_success_at).toBe('2026-12-10T00:10:00.000Z'); // a failed or manual run never changes it
  });
});
