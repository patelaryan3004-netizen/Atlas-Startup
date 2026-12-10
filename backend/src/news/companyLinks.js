// Link a story to a company profile only when the headline reliably names it: the company's exact name, spelt the same, as a whole word ("Ex-Canva" and "Canva-backed" are not it), naming exactly one company. A name that is also
// an everyday word, or that two companies share, is never matched: a missing link is better than a wrong one.
const COMMON_WORDS = new Set(['Athena', 'Hatch', 'Fetch', 'Open', 'Cascade', 'Bare', 'Josef', 'Parachute', 'Vinyl', 'Trace', 'Forward', 'Index', 'Instant', 'Ignition', 'Alloy', 'Cape', 'Atrium',
  'Borne', 'Driven', 'June', 'July', 'Snug', 'Willow', 'Koala', 'Prophet', 'Scratch', 'Quarter', 'Derive', 'Coco', 'Bamboo', 'Eugene', 'Vero', 'Vouch', 'Alts', 'Adora', 'Chirp', 'Tablo',
  'Synchron', 'Switchboard', 'Guardhouse', 'Carma', 'Ideally', 'Nura']);

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// -> a function: title -> { slug, name } | null.
export function companyMatcher(companies) {
  const byName = new Map();
  for (const c of companies ?? []) {
    const name = String(c?.name ?? '').trim();
    const slug = c?.slug ?? c?.id;
    if (!name || !slug) continue;
    if (name.length < 4 || COMMON_WORDS.has(name)) continue;
    const list = byName.get(name) ?? [];
    list.push({ slug, name, startup: c.organisation_type !== 'company' });
    byName.set(name, list);
  }
  const unique = [...byName].filter(([, list]) => list.length === 1).map(([name, list]) => ({ name, hit: list[0], re: new RegExp(`(?<![\\p{L}\\p{N}-])${escape(name)}(?![\\p{L}\\p{N}-])`, 'u') }));
  return (title) => {
    const found = unique.filter((c) => c.re.test(String(title ?? '')));
    // Two companies in one headline, or one name inside a longer one, is not a reliable link to either.
    const outer = found.filter((a) => !found.some((b) => b !== a && b.name.length > a.name.length && b.name.includes(a.name)));
    return outer.length === 1 ? outer[0].hit : null;
  };
}
