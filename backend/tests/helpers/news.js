import { mkdtemp, writeFile, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { FetchPolicyError } from '../../src/discovery/http.js';

export const NOW = Date.parse('2026-12-10T00:10:00Z'); // 10:10 am Melbourne, a morning refresh

export const source = (over = {}) => ({
  id: 'daily', publisher: 'Daily News', homepage: 'https://daily.example/', type: 'publisher', feed_url: 'https://daily.example/feed/', status: 'working', enabled: true,
  scope: 'startup', paywall: 'unknown', excerpt_allowed: false, image_allowed: false, confirmed_on: '2026-12-10', notes: 'test source', ...over,
});

export async function tempData(sources = [source()], articles = []) {
  const dir = await mkdtemp(path.join(tmpdir(), 'news-'));
  await writeFile(path.join(dir, 'news_sources.json'), JSON.stringify(sources));
  await writeFile(path.join(dir, 'news_articles.json'), JSON.stringify({ schema: 1, articles }));
  return dir;
}
export const cleanup = (dir) => rm(dir, { recursive: true, force: true });
export const readJson = async (dir, f) => JSON.parse(await readFile(path.join(dir, f), 'utf-8'));

export const rssItem = ({ title = 'Startup X raises $5m seed round', link = 'https://daily.example/a1', date = 'Wed, 09 Dec 2026 23:00:00 +0000', guid, cats = [], desc = 'A short summary.' } = {}) =>
  `<item><title>${title}</title><link>${link}</link>${guid ? `<guid>${guid}</guid>` : ''}${date ? `<pubDate>${date}</pubDate>` : ''}${cats.map((c) => `<category>${c}</category>`).join('')}<description><![CDATA[<p>${desc}</p>]]></description></item>`;
export const rss = (items) => `<?xml version="1.0"?><rss version="2.0"><channel><title>t</title>${items.join('')}</channel></rss>`;

// A fetcher that answers each address from a table: a string (a 200 body), { status: 304 }, or an Error to throw. It records what it was asked.
export function fakeFetcher(table) {
  const calls = [];
  return {
    calls,
    log: { requests: [], refused: [] },
    async get(url, options = {}) {
      calls.push({ url, headers: options.headers ?? {} });
      let answer = table[url];
      if (typeof answer === 'function') answer = answer(calls.filter((c) => c.url === url).length);
      if (answer instanceof Error) throw answer;
      if (answer === undefined) throw new FetchPolicyError('http_error', 'HTTP 404', url);
      if (typeof answer === 'string') return { url, finalUrl: url, status: 200, contentType: 'application/rss+xml', text: answer, validators: { etag: '"v1"', lastModified: 'Wed, 09 Dec 2026 23:00:00 GMT' } };
      return { url, finalUrl: url, status: answer.status, contentType: '', text: '', validators: answer.validators ?? {} };
    },
  };
}
export const refusal = (code, message = code) => new FetchPolicyError(code, message, 'https://x');
