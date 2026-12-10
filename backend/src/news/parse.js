// RSS 2.0 and Atom, read without a library: the fields a news list needs, as plain data. Nothing here fetches anything.
import { unwrap, plainText } from './text.js';

const first = (block, tags) => {
  for (const tag of tags) {
    const m = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'i').exec(block);
    if (m && m[1].trim()) return m[1];
  }
  return null;
};

function atomLink(block) {
  const links = [...block.matchAll(/<link\b([^>]*)>/gi)].map((m) => m[1]);
  const pick = links.find((a) => /rel=["']alternate["']/i.test(a)) ?? links.find((a) => !/rel=/i.test(a)) ?? null;
  return pick ? (/href=["']([^"']+)["']/i.exec(pick)?.[1] ?? null) : null;
}

// A date that is real: a string a date parser accepts, as an ISO time (UTC) or null.
export function parseDate(raw) {
  if (raw == null) return null;
  const s = unwrap(raw).trim();
  if (!s) return null;
  const t = Date.parse(s);
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}

// -> { format: 'rss' | 'atom', items: [{ title, link, guid, published, modified, categories, description }] }. Throws when the text is not a feed.
export function parseFeed(xml) {
  const text = String(xml ?? '');
  const isAtom = /<feed[\s>]/i.test(text) && !/<rss[\s>]/i.test(text);
  const isRss = /<rss[\s>]|<rdf:RDF[\s>]|<channel[\s>]/i.test(text);
  if (!isAtom && !isRss) throw new Error('not an RSS or Atom feed');
  const blocks = [...text.matchAll(isAtom ? /<entry[\s>][\s\S]*?<\/entry>/gi : /<item[\s>][\s\S]*?<\/item>/gi)].map((m) => m[0]);
  const items = blocks.map((block) => {
    const title = plainText(unwrap(first(block, ['title']) ?? ''));
    const link = isAtom ? atomLink(block) : plainText(unwrap(first(block, ['link']) ?? ''));
    const guid = plainText(unwrap(first(block, isAtom ? ['id'] : ['guid']) ?? '')) || null;
    const published = parseDate(first(block, isAtom ? ['published', 'issued'] : ['pubDate', 'dc:date', 'published']));
    // The time the publisher says it changed the item, when it says: kept apart, and never used as the publication time.
    const modified = isAtom ? parseDate(first(block, ['updated', 'modified'])) : parseDate(first(block, ['atom:updated', 'dcterms:modified', 'updated']));
    const categories = [...block.matchAll(/<category\b[^>]*?(?:term=["']([^"']+)["'][^>]*\/>|>([\s\S]*?)<\/category>)/gi)]
      .map((m) => plainText(unwrap(m[1] ?? m[2] ?? ''))).filter(Boolean);
    const description = first(block, isAtom ? ['summary', 'content'] : ['description']) ?? null;
    return { title, link, guid, published, modified, categories, description: description ? plainText(unwrap(description)) : '' };
  });
  return { format: isAtom ? 'atom' : 'rss', items };
}
