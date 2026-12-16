import { Router } from 'express';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { HttpError } from '../catalog/respond.js';
import { offsetParams } from '../http/paging.js';
import { loadRegistry } from '../news/registry.js';
import { TOPICS } from '../news/classify.js';
import { createNewsStore, queryFeed, freshness, RECENT_DAYS } from '../news/feed.js';

const DEFAULT_DIR = process.env.NEWS_DATA_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');
const CACHE = 'public, max-age=300, stale-while-revalidate=600';

// The news a visitor reads is whatever the last refresh stored (src/news/refresh.js, run twice a day by a workflow): a page load reads files and never goes out to a publisher.
//   GET /api/news                                         the latest stories, in the older shape the map's ticker and a company's panel read: { source, deals: [{ headline, meta, url }], last_checked_at, stale }
//   GET /api/news/feed?window=recent|older&topic=&q=&limit=&offset=
//        { lead, results, count, topics, hasMore, nextOffset, last_checked_at, stale, sources, ... }
// `now` is the clock (a test gives it a fixed one: the stories it stores are dated from a fixed day, and the page's windows run from "now").
export function createNewsRouter({ dir = DEFAULT_DIR, now = Date.now } = {}) {
  const router = Router();
  const load = createNewsStore(dir);
  const registry = async () => { try { return await loadRegistry(dir); } catch { return []; } };

  router.get('/', async (req, res, next) => {
    try {
      const data = await load();
      const at = now();
      const view = queryFeed({ ...data, registry: [] }, { limit: 20, now: at });
      const rows = [view.lead, ...view.results].filter(Boolean);
      const day = new Intl.DateTimeFormat('en-AU', { day: 'numeric', month: 'short', timeZone: 'Australia/Melbourne' });
      res.set('Cache-Control', CACHE).json({
        source: 'stored',
        deals: rows.map((a) => ({ headline: a.title, meta: `${a.publisher} · ${day.format(new Date(a.published_at))}`, url: a.url })),
        ...freshness(data.state, at),
      });
    } catch (err) { next(err); }
  });

  router.get('/feed', async (req, res, next) => {
    try {
      const q = req.query;
      const window = q.window === undefined ? 'recent' : String(q.window);
      if (!['recent', 'older'].includes(window)) throw new HttpError(400, 'window must be recent or older');
      const topic = q.topic === undefined || q.topic === '' || q.topic === 'all' ? null : String(q.topic);
      if (topic && !TOPICS.some((t) => t.id === topic)) throw new HttpError(400, `topic must be one of ${TOPICS.map((t) => t.id).join(', ')}`);
      const search = q.q === undefined ? '' : String(q.q).slice(0, 100);
      const { limit, offset } = offsetParams(q, { max: 50, fallback: 20 });
      const data = await load();
      res.set('Cache-Control', CACHE).json({ ...queryFeed({ ...data, registry: await registry() }, { window, topic, q: search, offset, limit, now: now() }), recent_days: RECENT_DAYS, topic_list: TOPICS });
    } catch (err) { next(err); }
  });

  return router;
}

export default createNewsRouter();
