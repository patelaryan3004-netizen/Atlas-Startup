// The one address an article has. Tracking parameters and fragments are not part of it, so the same article seen twice is one article.
const TRACKING = /^(utm_[a-z]+|fbclid|gclid|dclid|msclkid|mc_cid|mc_eid|igshid|ref|ref_src|source|cmpid|campaign|_hsenc|_hsmi|yclid|s_cid)$/i;

// -> { url, key } or null when it is not a usable article link. `url` is the address to link to (https, tracking and fragment removed, the host as the publisher wrote
// it, so the link still opens); `key` is the identity (no www, sorted query, no trailing slash), so the same article seen twice is one article.
export function canonicalUrl(raw, base = undefined) {
  let u;
  try { u = new URL(String(raw ?? '').trim(), base); } catch { return null; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  if (u.username || u.password) return null;
  if (!u.hostname.includes('.')) return null;
  u.hash = '';
  u.protocol = 'https:';
  u.hostname = u.hostname.toLowerCase();
  if (u.port === '443' || u.port === '80') u.port = '';
  for (const key of [...u.searchParams.keys()]) if (TRACKING.test(key)) u.searchParams.delete(key);
  u.searchParams.sort();
  const url = u.href;
  const k = new URL(url);
  k.hostname = k.hostname.replace(/^www\./, '');
  if (k.pathname.length > 1) k.pathname = k.pathname.replace(/\/+$/, '') || '/';
  return { url, key: k.href };
}

// A page that is a section, a homepage or a search, not one article: not a story link.
export function looksLikeArticle(url) {
  try { return new URL(url).pathname.length > 1; } catch { return false; }
}
