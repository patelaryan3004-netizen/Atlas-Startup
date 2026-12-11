import { describe, it, expect, afterEach } from 'vitest';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { registerProblems, choosePhoto, assignPhotos, publicPhoto, tagsOf, isSensitive, aboutPeople, registerMap, MAX_RECENT_USES, LICENCES } from '../src/news/photos.js';
import { queryFeed, publicArticle } from '../src/news/feed.js';
import { runRefresh } from '../src/news/refresh.js';
import { readArticles } from '../src/news/newsData.js';
import { NOW, source, tempData, cleanup, rssItem, rss, fakeFetcher } from './helpers/news.js';
import { writeFile } from 'node:fs/promises';

const here = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.join(here, '..', 'src', 'data');
const publicDir = path.join(here, '..', '..', 'frontend', 'public');
const realRegister = JSON.parse(await readFile(path.join(dataDir, 'news_images.json'), 'utf-8'));

const entry = (id, over = {}) => ({
  id, kind: 'illustrative', subject: null, tags: ['wind'], people: false, alt: 'A line of wind turbines on a dry hillside above a reservoir', note: null, photo_date: '2020-01-21',
  source: { site: 'Wikimedia Commons', page_url: 'https://commons.wikimedia.org/wiki/File:X.jpg', download_url: 'https://commons.wikimedia.org/wiki/Special:FilePath/X.jpg?width=1920' },
  credit: { name: 'A Creator', text: 'Photo: A Creator', url: 'https://commons.wikimedia.org/wiki/File:X.jpg' },
  license: { name: 'CC BY 2.0', url: 'https://creativecommons.org/licenses/by/2.0/', share_alike: false, permission_evidence: 'Licence stated on the Commons file page and read through the API, checked 2026-12-11', restrictions: null },
  checked_on: '2026-12-11', approved: true, edits: 'Resized and converted; not cropped.', attribution: 'Required', focal: { x: 50, y: 50 },
  asset: { base: `/img/news/${id}`, widths: [640, 1280], formats: ['avif', 'webp'], width: 1920, height: 1080, sha256: 'a' }, ...over,
});
const story = (id, title, over = {}) => ({ id, title, publisher: 'Daily', url: `https://x.example/${id}`, key: `https://x.example/${id}`, source_id: 's', published_at: new Date(NOW - 3600000).toISOString(), topic: null, company: null, paywall: null, excerpt: null, image: null, ...over });

describe('the approved-image register that ships', () => {
  it('is sound: 12 to 30 photographs, each from a stated source under a usable licence, credited, checked, with every file present', async () => {
    expect(registerProblems(realRegister)).toEqual([]);
    expect(realRegister.length).toBeGreaterThanOrEqual(12);
    expect(realRegister.length).toBeLessThanOrEqual(30);
    for (const r of realRegister) {
      expect(LICENCES, r.id).toContain(r.license.name);
      expect(r.credit.text, r.id).toMatch(/^Photo: /);
      expect(r.checked_on, r.id).toBe('2026-12-11');
      expect(['Wikimedia Commons', 'Unsplash', 'Pexels']).toContain(r.source.site);
      for (const w of r.asset.widths) for (const f of r.asset.formats) await stat(path.join(publicDir, `${r.asset.base}-${w}.${f}`)); // throws when a file is missing
      expect(r.asset.sha256, r.id).toMatch(/^[0-9a-f]{64}$/);
      if (/-SA/.test(r.license.name)) expect(r.license.share_alike, `${r.id} is share-alike`).toBe(true);
    }
  });
  it('uses no non-commercial or no-derivatives licence, and no Unsplash+ photograph', () => {
    expect(JSON.stringify(realRegister)).not.toMatch(/-NC|-ND/);
    for (const r of realRegister) expect(r.license.restrictions ?? '', r.id).not.toMatch(/^Unsplash\+/);
  });
  it('names a company in the directory for each subject photograph, and says what it is, never passing stock off as a subject', async () => {
    const directory = JSON.parse(await readFile(path.join(dataDir, 'startups.json'), 'utf-8'));
    const subjects = realRegister.filter((r) => r.kind === 'subject');
    expect(subjects.length).toBeGreaterThan(0);
    for (const r of subjects) expect(directory.some((c) => c.slug === r.subject.slug && c.name === r.subject.name), r.id).toBe(true);
    for (const r of realRegister.filter((x) => x.kind === 'illustrative')) expect(r.subject, r.id).toBeNull();
  });
});

describe('what a headline is about, for the news the page really carries', () => {
  const tags = (t) => [...tagsOf(story('x', t))].sort();
  it('tags government and policy stories by a political or budget word, and not an accelerator program or a grant to a company', () => {
    expect(tags('Labor axes the Industry Growth Program in MYEFO update to save $89 million')).toContain('gov');
    expect(tags('Chalmers axes Industry Growth Program in MYEFO update, leaving grant applicants in limbo')).toContain('gov');
    expect(tags('Parliament inquiry into startup tax reform reports')).toContain('gov');
    expect(tags('Startmate opens applications for its accelerator program')).not.toContain('gov');
    expect(tags('Perth startup wins a $50,000 grant')).not.toContain('gov');
  });
  it('tags a weekly funding roundup, and New Zealand', () => {
    expect(tags('Four Aussie startups that raised $14.3 million this week')).toContain('roundup');
    expect(tags('November Funding & Investment Wrap')).toContain('roundup');
    expect(tags('Aura Ventures closes its third fund')).not.toContain('roundup');
    expect(tags('Icehouse Ventures tops NZ$255m for New Zealand\u2019s biggest VC fund')).toEqual(expect.arrayContaining(['newzealand']));
  });
  it('gives each of them a photograph from the register that fits: Canberra for policy, a skyline for a roundup, Auckland for New Zealand', () => {
    const reg = realRegister.filter((r) => r.approved);
    const idOf = (t) => choosePhoto(story('s', t), reg);
    expect(idOf('Labor axes the Industry Growth Program in MYEFO update to save $89 million')).toMatch(/^parliament-house-canberra/);
    expect(idOf('Four Aussie startups that raised $14.3 million this week')).toMatch(/skyline|yarra|harbour/);
    expect(idOf('Icehouse Ventures tops NZ$255m for New Zealand\u2019s biggest VC fund')).toBe('auckland-skyline-2012');
    expect(idOf('A fund closes its second round')).toBeNull();
  });
});

describe('what the register refuses', () => {
  it('rejects an unapproved photograph, a non-commercial licence, a missing credit or evidence, an http address, and an Unsplash+ photograph', () => {
    const bad = (over) => registerProblems([entry('a', over)]).join(' | ');
    expect(bad({ approved: false })).toMatch(/approved/);
    expect(bad({ license: { ...entry('a').license, name: 'CC BY-NC 4.0' } })).toMatch(/licence must be one of/);
    expect(bad({ license: { ...entry('a').license, permission_evidence: '' } })).toMatch(/permission_evidence/);
    expect(bad({ credit: { name: '', text: '', url: 'http://x' } })).toMatch(/credit/);
    expect(bad({ source: { ...entry('a').source, download_url: 'http://x.example/a.jpg' } })).toMatch(/https/);
    expect(bad({ alt: 'photo' })).toMatch(/alt/);
    expect(bad({ license: { name: 'Unsplash License', url: 'https://unsplash.com/license', share_alike: false, permission_evidence: 'Read on the photo page, checked by hand 2026-12-11', restrictions: 'Unsplash+ only' } })).toMatch(/Unsplash\+/);
    expect(bad({ kind: 'subject', subject: null })).toMatch(/names what it shows/);
    expect(bad({ asset: { ...entry('a').asset, base: '/img/other/a' } })).toMatch(/asset\.base/);
    expect(bad({ source: { ...entry('a').source, site: 'Company press kit' } })).toMatch(/press-kit/);
  });
});

describe('choosing a photograph', () => {
  const reg = [
    entry('gilmour', { kind: 'subject', subject: { type: 'company', name: 'Gilmour Space Technologies', slug: 'gilmour-space-technologies' }, tags: ['space'] }),
    entry('wind-a', { tags: ['wind', 'energy'] }), entry('wind-b', { tags: ['wind', 'energy'] }), entry('wind-c', { tags: ['wind', 'energy'] }),
    entry('lab', { tags: ['lab'], people: true }), entry('code', { tags: ['software', 'data'] }),
  ];

  it('prefers a photograph of the actual subject, then a relevant illustration, and otherwise none', () => {
    expect(choosePhoto(story('1', 'Gilmour Space Technologies targets a new launch', { company: { slug: 'gilmour-space-technologies', name: 'Gilmour Space Technologies' } }), reg)).toBe('gilmour');
    expect(choosePhoto(story('2', 'Gilmour Space Technologies raises $50m'), reg)).toBe('gilmour'); // named in the headline
    expect(choosePhoto(story('3', 'Wind farm startup raises $5m'), reg)).toMatch(/^wind-/);
    expect(choosePhoto(story('4', 'A fund closes its second round'), reg)).toBeNull();
    expect(tagsOf(story('x', 'Hydrogen electrolyser maker lands a grant'))).toEqual(new Set(['hydrogen']));
  });

  it('is the same every time: the choice is deterministic, and a stored choice is never re-rolled', () => {
    const s = story('abc', 'Wind power startup raises $5m');
    expect(choosePhoto(s, reg)).toBe(choosePhoto(s, reg));
    const stories = [story('s1', 'Wind power startup raises $5m'), story('s2', 'Wind farm developer secures funding')];
    assignPhotos(stories, reg, NOW);
    const first = stories.map((a) => a.photo_id);
    assignPhotos(stories, reg, NOW + 86400000);
    assignPhotos(stories, reg, NOW + 2 * 86400000);
    expect(stories.map((a) => a.photo_id)).toEqual(first);
    expect(stories.every((a) => a.photo_assigned_at)).toBe(true);
  });

  it('keeps repetition low: it prefers the least-used relevant photograph, and stops at the cap rather than repeat', () => {
    const stories = Array.from({ length: 8 }, (_, i) => story(`w${i}`, `Wind farm startup number ${i} raises $5m`, { published_at: new Date(NOW - (i + 1) * 3600000).toISOString() }));
    assignPhotos(stories, reg, NOW);
    const used = stories.map((a) => a.photo_id).filter(Boolean);
    const counts = Object.values(used.reduce((m, id) => ({ ...m, [id]: (m[id] ?? 0) + 1 }), {}));
    expect(Math.max(...counts)).toBeLessThanOrEqual(MAX_RECENT_USES);
    expect(used).toHaveLength(3 * MAX_RECENT_USES); // three wind photographs, two uses each; the other stories are typography
    expect(stories.filter((a) => !a.photo_id)).toHaveLength(8 - 3 * MAX_RECENT_USES);
    // the newest stories get the first pick
    expect(stories.slice(0, 3 * MAX_RECENT_USES).every((a) => a.photo_id)).toBe(true);
  });

  it('never puts a stock photograph with a person on a failure, layoffs or allegation story, or a story about named people', () => {
    expect(isSensitive(story('x', 'Startup lays off staff in lab restructure'))).toBe(true);
    expect(aboutPeople(story('x', 'Founder of lab startup steps down'))).toBe(true);
    expect(choosePhoto(story('1', 'Biotech lab startup enters administration'), reg)).toBeNull(); // only the people photograph fits
    expect(choosePhoto(story('2', 'Founder of a lab startup raises $5m'), reg)).toBeNull();
    expect(choosePhoto(story('3', 'Biotech lab startup raises $5m'), reg)).toBe('lab');
    expect(choosePhoto(story('4', 'Wind farm startup enters administration'), reg)).toMatch(/^wind-/); // a photograph with no people may still illustrate it
  });

  it('gives a story a new photograph only when its stored one has left the register', () => {
    const s = story('s', 'Wind power startup raises $5m', { photo_id: 'gone' });
    assignPhotos([s], reg, NOW);
    expect(s.photo_id).toMatch(/^wind-/);
    const kept = story('k', 'Wind power startup raises $5m', { photo_id: 'wind-c' });
    assignPhotos([kept], reg, NOW);
    expect(kept.photo_id).toBe('wind-c');
  });
});

describe('how a photograph is labelled and credited', () => {
  const now = Date.parse('2026-12-11T00:00:00Z');
  it('labels stock "Illustrative image", and credits the creator and the licence with their addresses', () => {
    const p = publicPhoto(entry('a'), now);
    expect(p).toMatchObject({ kind: 'illustrative', label: 'Illustrative image', alt: expect.stringMatching(/wind turbines/), credit: { text: 'Photo: A Creator', url: 'https://commons.wikimedia.org/wiki/File:X.jpg', license: 'CC BY 2.0', license_url: 'https://creativecommons.org/licenses/by/2.0/' }, base: '/img/news/a' });
  });
  it('captions an older photograph of the actual subject as a file photograph with its date, and a recent one plainly', () => {
    const subject = (date) => entry('g', { kind: 'subject', subject: { type: 'company', name: 'Gilmour Space Technologies', slug: 'g' }, photo_date: date });
    expect(publicPhoto(subject('2017-06-02'), now).label).toBe('File photo, 2 June 2017');
    expect(publicPhoto(subject('1999'), now).label).toBe('File photo, 1999');
    expect(publicPhoto(subject('2026-12-01'), now).label).toBe('Photo');
  });
  it('says nothing for a photograph that is not there', () => { expect(publicPhoto(undefined)).toBeNull(); });
});

describe('what the page is sent', () => {
  const photos = registerMap([entry('wind-a'), entry('wind-b'), entry('off', { approved: false })]);
  const art = (id, h, over = {}) => ({ id, url: `https://x.example/${id}`, key: `https://x.example/${id}`, source_id: 's', publisher: `P${id}`, title: `Story ${id}`, published_at: new Date(NOW - h * 3600000).toISOString(), modified_at: null, first_seen_at: null, topic: 'funding', company: null, paywall: null, excerpt: null, image: null, ...over });
  const state = { last_success_at: new Date(NOW - 3600000).toISOString(), sources: {} };

  it('shows a licensed photograph when the publisher\'s own picture is not allowed or not given, and never an unapproved one', () => {
    const pub = publicArticle(art('a', 2, { photo_id: 'wind-a' }), photos);
    expect(pub.image).toBeNull(); // the publisher's flag governs the publisher's picture only
    expect(pub.photo).toMatchObject({ id: 'wind-a', label: 'Illustrative image' });
    expect(publicArticle(art('b', 2, { photo_id: 'off' }), photos).photo).toBeNull(); // not approved
    expect(publicArticle(art('c', 2, { photo_id: 'missing' }), photos).photo).toBeNull(); // not in the register
    expect(publicArticle(art('d', 2), photos).photo).toBeNull();
  });
  it('keeps a publisher\'s own picture as it is when one is permitted, beside any licensed choice', () => {
    const pub = publicArticle(art('a', 2, { image: { url: 'https://img.example/p.jpg', caption: 'cap' }, photo_id: 'wind-a' }), photos);
    expect(pub.image).toEqual({ url: 'https://img.example/p.jpg', alt: 'cap' });
  });
  it('draws photographs only for the four stories at the top, and never the same one twice among them', () => {
    const list = [art('l', 1, { photo_id: 'wind-a' }), art('s1', 2, { photo_id: 'wind-a' }), art('s2', 3, { photo_id: 'wind-b' }), art('r1', 4, { photo_id: 'wind-a' }), art('r2', 5, { photo_id: 'wind-b' })];
    const v = queryFeed({ articles: list, state, photos }, { now: NOW });
    expect(v.lead.photo.id).toBe('wind-a');
    expect(v.supporting.map((s) => s.photo?.id ?? null)).toEqual([null, 'wind-b']); // the repeat of wind-a is drawn as typography
    const rest = v.results.map((r) => r.photo?.id ?? null);
    expect(rest.slice(1).every((x) => x === null)).toBe(true); // only the first result can be the fourth drawn story
    expect(queryFeed({ articles: list, state, photos }, { now: NOW, topic: 'funding' }).results.every((r) => r.photo === null)).toBe(true); // no grid, no photographs
  });
});

describe('the refresh', () => {
  const dirs = [];
  afterEach(async () => { await Promise.all(dirs.splice(0).map(cleanup)); });
  it('gives new stories a photograph once, stores it, and leaves the publisher flag and the publisher\'s picture alone', async () => {
    const dir = await tempData([source({ image_allowed: false })]); dirs.push(dir);
    await writeFile(path.join(dir, 'news_images.json'), JSON.stringify([entry('wind-a', { tags: ['wind', 'energy'] })]));
    const feed = rss([rssItem({ title: 'Wind farm startup raises $5m in seed round', link: 'https://daily.example/w1' }), rssItem({ title: 'Unrelated fund closes its round', link: 'https://daily.example/w2', date: 'Tue, 08 Dec 2026 00:00:00 +0000' })]);
    const run = () => runRefresh({ dir, fetcher: fakeFetcher({ 'https://daily.example/feed/': feed }), now: () => NOW, sleep: async () => {} });
    const r1 = await run();
    expect(r1.run.photos_assigned).toBe(1);
    const stored = await readArticles(dir);
    const w1 = stored.find((a) => a.url.endsWith('/w1'));
    expect(w1).toMatchObject({ photo_id: 'wind-a', image: null });
    expect(stored.find((a) => a.url.endsWith('/w2')).photo_id ?? null).toBeNull();
    const again = await runRefresh({ dir, fetcher: fakeFetcher({ 'https://daily.example/feed/': feed }), now: () => NOW + 12 * 3600000, sleep: async () => {} });
    expect(again.changed).toBe(false); // nothing re-rolled, nothing rewritten
    expect((await readArticles(dir)).find((a) => a.url.endsWith('/w1')).photo_id).toBe('wind-a');
  });
  it('does not use a register that has a problem', async () => {
    const dir = await tempData([source()]); dirs.push(dir);
    await writeFile(path.join(dir, 'news_images.json'), JSON.stringify([entry('wind-a', { approved: false, tags: ['wind'] })]));
    const r = await runRefresh({ dir, fetcher: fakeFetcher({ 'https://daily.example/feed/': rss([rssItem({ title: 'Wind farm startup raises $5m seed round' })]) }), now: () => NOW, sleep: async () => {} });
    expect(r.run).toMatchObject({ photos_assigned: 0, photo_register_problems: expect.any(Number) });
    expect(r.run.photo_register_problems).toBeGreaterThan(0);
  });
});
