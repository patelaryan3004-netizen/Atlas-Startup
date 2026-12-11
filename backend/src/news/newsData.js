// The stored news: three small JSON files beside the other data files (the repository's backend/src/data, or the folder NEWS_DATA_DIR names). A page load only ever reads them.
//   news_articles.json  the accepted stories, newest first, one per line so a refresh changes only the lines that changed
//   news_state.json     when each source was last read, how it went, and when a refresh last succeeded
//   news_sources.json   the registry (registry.js)
import { readFile, writeFile, rename, mkdir } from 'node:fs/promises';
import path from 'node:path';

export const SCHEMA = 1;
export const MAX_AGE_DAYS = 365;
export const MAX_ARTICLES = 3000;

export const emptyState = () => ({ schema: SCHEMA, last_run_at: null, last_success_at: null, last_scheduled_success_at: null, last_run: null, sources: {} });

async function readJson(file, fallback) {
  try { return JSON.parse(await readFile(file, 'utf-8')); } catch (err) { if (err.code === 'ENOENT') return fallback; throw err; }
}

// Written to a temporary file and renamed, so a reader (or a crash) never sees half a file.
async function writeAtomic(file, text) {
  await mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  await writeFile(tmp, text, 'utf-8');
  await rename(tmp, file);
}

export async function readArticles(dir) {
  const doc = await readJson(path.join(dir, 'news_articles.json'), { schema: SCHEMA, articles: [] });
  return Array.isArray(doc.articles) ? doc.articles : [];
}

// The approved-image register (photos.js): empty when there is none, so the news works without it.
export async function readRegister(dir) {
  const rows = await readJson(path.join(dir, 'news_images.json'), []);
  return Array.isArray(rows) ? rows : [];
}

export const articlesText = (articles) => `{\n"schema": ${SCHEMA},\n"articles": [\n${articles.map((a) => JSON.stringify(a)).join(',\n')}\n]\n}\n`;

export async function writeArticles(dir, articles) {
  await writeAtomic(path.join(dir, 'news_articles.json'), articlesText(articles));
}

export async function readState(dir) {
  const doc = await readJson(path.join(dir, 'news_state.json'), null);
  return doc && typeof doc === 'object' ? { ...emptyState(), ...doc } : emptyState();
}

export async function writeState(dir, state) {
  await writeAtomic(path.join(dir, 'news_state.json'), `${JSON.stringify(state, null, 2)}\n`);
}

// Newest publication first; the same time falls back to the address so the order never wobbles.
export const byNewest = (a, b) => (a.published_at < b.published_at ? 1 : a.published_at > b.published_at ? -1 : a.url < b.url ? -1 : 1);

// Nothing older than a year, and never more than MAX_ARTICLES: the newest are kept.
export function retain(articles, now) {
  const oldest = new Date(now - MAX_AGE_DAYS * 86400000).toISOString();
  return articles.filter((a) => a.published_at >= oldest).sort(byNewest).slice(0, MAX_ARTICLES);
}
