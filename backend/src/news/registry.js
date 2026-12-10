// The source registry: who is read, from where, and what is known about it. news_sources.json is edited by people, after they have checked the feed and the publisher's terms; the refresh
// only reads it. What the refresh learns (when a feed was last read, what went wrong) goes to news_state.json, never into this file.
import { readFile } from 'node:fs/promises';
import path from 'node:path';

export const STATUSES = ['working', 'awaiting_review', 'unavailable'];
export const SCOPES = ['startup', 'general', 'global'];
export const SOURCE_TYPES = ['publisher', 'investor', 'ecosystem', 'government', 'company', 'aggregator'];
export const PAYWALLS = ['yes', 'partial', 'no', 'unknown'];

// -> a list of problems with one source row (empty when it is sound).
export function sourceProblems(s) {
  const bad = [];
  const need = (ok, why) => { if (!ok) bad.push(why); };
  need(/^[a-z0-9][a-z0-9-]*$/.test(s?.id ?? ''), 'id must be lower-case letters, digits and hyphens');
  need(typeof s?.publisher === 'string' && s.publisher.trim(), 'publisher is needed');
  need(/^https?:\/\//.test(s?.homepage ?? ''), 'homepage must be an http(s) address');
  need(SOURCE_TYPES.includes(s?.type), `type must be one of ${SOURCE_TYPES.join(', ')}`);
  need(STATUSES.includes(s?.status), `status must be one of ${STATUSES.join(', ')}`);
  need(SCOPES.includes(s?.scope), `scope must be one of ${SCOPES.join(', ')}`);
  need(PAYWALLS.includes(s?.paywall), `paywall must be one of ${PAYWALLS.join(', ')}`);
  need(typeof s?.enabled === 'boolean', 'enabled must be true or false');
  need(typeof s?.excerpt_allowed === 'boolean', 'excerpt_allowed must be true or false');
  need(typeof s?.image_allowed === 'boolean', 'image_allowed must be true or false');
  if (s?.feed_url != null) need(/^https?:\/\//.test(s.feed_url), 'feed_url must be an http(s) address or null');
  // A feed is never invented: a source that is read has a confirmed address, and one without is not read.
  if (s?.enabled) need(s.status === 'working' && typeof s.feed_url === 'string', 'only a working source with a confirmed feed_url may be enabled');
  if (s?.status === 'working') need(typeof s.feed_url === 'string' && typeof s.confirmed_on === 'string', 'a working source needs feed_url and confirmed_on (the date the feed was checked)');
  need(typeof s?.notes === 'string' && s.notes.trim(), 'notes must say what was checked or why the source is not read');
  return bad;
}

export function validateRegistry(rows) {
  if (!Array.isArray(rows)) return ['the registry must be a list'];
  const seen = new Set();
  const out = [];
  for (const s of rows) {
    for (const p of sourceProblems(s)) out.push(`${s?.id ?? '(no id)'}: ${p}`);
    if (seen.has(s?.id)) out.push(`${s?.id}: duplicate id`);
    seen.add(s?.id);
  }
  return out;
}

export async function loadRegistry(dir) {
  const rows = JSON.parse(await readFile(path.join(dir, 'news_sources.json'), 'utf-8'));
  const problems = validateRegistry(rows);
  if (problems.length) throw new Error(`news_sources.json is not sound:\n  ${problems.join('\n  ')}`);
  return rows;
}
