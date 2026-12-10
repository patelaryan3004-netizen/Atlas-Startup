// RSS 2.0 and Atom, read without a library: the fields a news list needs, as plain data. Nothing here fetches anything.
import { unwrap, plainText, decodeEntities } from './text.js';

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

// The picture a feed item carries, if it carries one: a media:content / media:thumbnail / enclosure that is an image, else the first <img> in the item's own markup. Only an https
// address is kept; the address is data, not a file: nothing is downloaded here. -> { url, caption } | null.
const NOT_A_PHOTO = /(?:pixel|spacer|1x1|tracking|avatar|gravatar|emoji|sprite|logo)/i;
function imageOf(block) {
  const candidates = [];
  for (const m of block.matchAll(/<media:(?:content|thumbnail)\b([^>]*)>/gi)) {
    const a = m[1];
    const url = /url=["']([^"']+)["']/i.exec(a)?.[1];
    const kind = /(?:medium|type)=["']([^"']+)["']/i.exec(a)?.[1] ?? '';
    if (url && (!kind || /image/i.test(kind) || /\.(?:jpe?g|png|webp|avif)(?:\?|$)/i.test(url))) candidates.push(url);
  }
  for (const m of block.matchAll(/<enclosure\b([^>]*)>/gi)) {
    const url = /url=["']([^"']+)["']/i.exec(m[1])?.[1];
    if (url && /type=["']image\//i.test(m[1])) candidates.push(url);
  }
  const markup = unwrap(first(block, ['content:encoded', 'content', 'description']) ?? '');
  for (const m of markup.matchAll(/<img\b[^>]*?\bsrc=["']([^"']+)["']/gi)) candidates.push(m[1]);
  const url = candidates.map((u) => decodeEntities(u).trim()).find((u) => /^https:\/\//i.test(u) && u.length <= 600 && !NOT_A_PHOTO.test(u));
  if (!url) return null;
  const caption = plainText(unwrap(first(block, ['media:description', 'media:title']) ?? '')).slice(0, 200) || null;
  return { url, caption };
}

// -> { format: 'rss' | 'atom', items: [{ title, link, guid, published, modified, categories, description, image }] }. Throws when the text is not a feed.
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
    return { title, link, guid, published, modified, categories, description: description ? plainText(unwrap(description)) : '', image: imageOf(block) };
  });
  return { format: isAtom ? 'atom' : 'rss', items };
}
