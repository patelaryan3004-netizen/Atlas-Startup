// The approved-image register (news_images.json): free, properly licensed photographs a story may show even when its publisher does not permit its own pictures.
// A story's photograph is chosen ONCE, when the story is first stored, and stored with it (photo_id); it is never re-rolled by a visit or a refresh. The publisher's `image_allowed` flag
// governs the publisher's own pictures only: nothing here reads it, and nothing here accepts an arbitrary remote address, only an entry of the register that a person approved.
import { createHash } from 'node:crypto';

export const KINDS = ['subject', 'illustrative'];
export const SITES = ['Wikimedia Commons', 'Unsplash', 'Pexels', 'Company press kit'];
// The licences a photograph may be under. Share-alike (CC BY-SA) is allowed with its terms noted; non-commercial and no-derivatives licences are not.
export const LICENCES = ['CC0 1.0', 'Public domain', 'CC BY 2.0', 'CC BY 3.0', 'CC BY 4.0', 'CC BY-SA 3.0', 'CC BY-SA 4.0', 'Unsplash License', 'Pexels License', 'Press kit permission'];
const NEEDS_URL = new Set(LICENCES.filter((l) => l !== 'Public domain'));
export const FILE_PHOTO_AFTER_DAYS = 60;
// One photograph is shown on at most this many of the recent stories (a subject photograph of the actual company is exempt): when every relevant photograph is used up, the story gets the typographic layout.
export const MAX_RECENT_USES = 2;

// -> a list of problems with the register (empty when it is sound).
export function registerProblems(rows) {
  if (!Array.isArray(rows)) return ['the register must be a list'];
  const bad = [];
  const seen = new Set();
  const https = (u) => typeof u === 'string' && /^https:\/\//.test(u);
  for (const r of rows) {
    const id = r?.id ?? '(no id)';
    const need = (ok, why) => { if (!ok) bad.push(`${id}: ${why}`); };
    need(/^[a-z0-9][a-z0-9-]*$/.test(r?.id ?? ''), 'id must be lower-case letters, digits and hyphens');
    need(!seen.has(r?.id), 'duplicate id'); seen.add(r?.id);
    need(KINDS.includes(r?.kind), `kind must be one of ${KINDS.join(', ')}`);
    if (r?.kind === 'subject') need(r.subject?.name && ['company', 'product', 'person'].includes(r.subject?.type), 'a subject photograph names what it shows (subject.type and subject.name)');
    need(Array.isArray(r?.tags) && r.tags.length > 0 && r.tags.every((t) => typeof t === 'string'), 'tags are needed');
    need(typeof r?.people === 'boolean', 'people must say whether an identifiable person is visible');
    need(typeof r?.alt === 'string' && r.alt.trim().length >= 20, 'alt text describes what the photograph shows');
    need(SITES.includes(r?.source?.site), `source.site must be one of ${SITES.join(', ')}`);
    need(https(r?.source?.page_url) && https(r?.source?.download_url), 'source.page_url and source.download_url must be https addresses');
    need(typeof r?.credit?.name === 'string' && r.credit.name.trim() && https(r.credit.url) && r.credit.text, 'credit needs a name, the credit text and the photo-page address');
    need(LICENCES.includes(r?.license?.name), `licence must be one of ${LICENCES.join(', ')}`);
    if (NEEDS_URL.has(r?.license?.name)) need(https(r?.license?.url), 'the licence needs its address');
    need(typeof r?.license?.permission_evidence === 'string' && r.license.permission_evidence.length >= 40, 'permission_evidence must say where the licence was read');
    if (r?.source?.site === 'Company press kit') need(r.license?.name === 'Press kit permission' && /use|reuse|editorial|media/i.test(r.license?.permission_evidence ?? ''), 'a press-kit photograph needs a stated permission that covers our use');
    need(/^\d{4}-\d{2}-\d{2}$/.test(r?.checked_on ?? ''), 'checked_on must be a date (YYYY-MM-DD)');
    need(r?.approved === true, 'only approved photographs belong in the register');
    need(typeof r?.edits === 'string' && r.edits.trim(), 'edits must say what was done to the file (or that nothing was)');
    need(r?.photo_date == null || /^\d{4}(-\d{2}-\d{2})?$/.test(r.photo_date), 'photo_date is a year or a date, or null');
    need(Number.isFinite(r?.focal?.x) && Number.isFinite(r?.focal?.y) && r.focal.x >= 0 && r.focal.x <= 100 && r.focal.y >= 0 && r.focal.y <= 100, 'focal x and y are percentages');
    need(r?.asset?.base === `/img/news/${r?.id}`, 'asset.base is /img/news/<id>');
    need(Array.isArray(r?.asset?.widths) && r.asset.widths.length > 0 && Array.isArray(r?.asset?.formats) && r.asset.formats.every((f) => ['avif', 'webp'].includes(f)), 'asset widths and formats are needed');
    if (/Unsplash\+/.test(r?.license?.restrictions ?? '')) need(/Not Unsplash\+/.test(r.license.restrictions), 'Unsplash+ photographs are not free to use');
  }
  return bad;
}

// ---------- what a story is about, for choosing a photograph (rules on the headline; nothing is guessed) ----------
const TAG_RULES = [
  // Only the words that say what a story is about; a loose match would put an unrelated photograph on it, and then the page draws typography instead.
  ['software', /\b(ai|a\.i\.|software|saas|platform|app|apps|cyber|cybersecurity|code|coding|developer|llm|agent|agents|chatgpt|cloud|data|analytics|insurtech|fintech|digital)\b/i],
  ['data', /\b(ai|data|cloud|llm|analytics|chatgpt|agent|agents|datacentre|datacenter)\b/i],
  ['energy', /\b(energy storage|renewable|renewables|clean energy|green energy|net zero|emissions|grid|climate tech|decarboni[sz]\w*)\b/i],
  ['solar', /\b(solar|photovoltaic)\b/i], ['wind', /\b(wind farm|wind farms|wind power|wind energy|turbine|turbines)\b/i],
  ['hydrogen', /\b(hydrogen|electroly[sz]er)\b/i], ['battery', /\b(batter(y|ies)|energy storage)\b/i],
  ['ev', /\b(ev|evs|electric vehicle|electric vehicles|charging|charger|chargers)\b/i],
  ['space', /\b(satellite|satellites|rocket|rockets|orbit|launch vehicle|spaceport|space (?:tech|technology|company|startup|industry))\b/i],
  ['robotics', /\b(robot|robots|robotics|autonomous)\b/i],
  ['manufacturing', /\b(manufactur\w*|factory|factories|hardware|industrial|3d[- ]print\w*|prototype|prototypes)\b/i],
  ['lab', /\b(lab|labs|laboratory|clinical|diagnostic\w*|biotech|pharma\w*|therapeutic\w*|microscop\w*)\b/i],
  ['health', /\b(medtech|healthtech|medical|hearing|cochlear|patients?|disease|cancer|clinics?|clinical|hospital|surgery|surgical)\b/i],
  ['agtech', /\b(agri\w*|agtech|farm|farms|farming|crop|crops|drone|drones)\b/i],
  // Government and policy (a political or budget word: "program" or "grant" alone could be an accelerator or a company), a week's funding roundup, and New Zealand.
  ['gov', /\b(parliament|government|governments|minister|ministers|treasurer|budget|myefo|federal|senate|legislation|regulat\w*|policy|policies|tax reform|tax changes|labor|chalmers|albanese|canberra)\b/i],
  ['canberra', /\bcanberra\b/i],
  ['roundup', /\b(startups? that raised|this week|weekly wrap|funding wrap|investment wrap|funding & investment)\b/i],
  ['newzealand', /\b(new zealand|nz|kiwi|auckland|wellington|aotearoa)\b/i], ['auckland', /\bauckland\b/i],
  ['sydney', /\bsydney\b/i], ['melbourne', /\bmelbourne\b/i], ['brisbane', /\bbrisbane\b/i], ['perth', /\bperth\b/i], ['adelaide', /\badelaide\b/i],
];
// Stories a stock photograph of people must never accompany: failure, cuts, allegations and the like; and stories about named people, where a stock model could be taken for them.
const SENSITIVE = /\b(layoffs?|laid off|redundanc\w*|retrench\w*|job cuts?|cuts? (?:\d+%|staff|jobs|workforce)|workforce|restructur\w*|lawsuit|sued|allegation\w*|alleged\w*|fraud\w*|scam\w*|collapse\w*|administration|liquidat\w*|insolven\w*|shuts? down|shut down|closes? (?:its|down)|breach\w*|hack\w*|fined?|probe|investigation|resign\w*|sacked|scandal|criminal|charged|court|bankrupt\w*|wind(?:s|ing)? up)\b/i;
const ABOUT_PEOPLE = /\b(founders?|co-?founders?|ceo|chief executive|chair|chairman|executive|executives|appoints?|names?|hires?|trio|duo|pair|exec)\b/i;

export const tagsOf = (article) => new Set(TAG_RULES.filter(([, re]) => re.test(article.title ?? '')).map(([t]) => t));
export const isSensitive = (article) => SENSITIVE.test(article.title ?? '');
export const aboutPeople = (article) => ABOUT_PEOPLE.test(article.title ?? '');

const hash = (s) => createHash('sha1').update(s).digest('hex');
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// -> the id of the photograph for a story, or null. `usage` counts how often each photograph is already used among the stories shown (so repetition is kept low).
//   a. a photograph of the actual subject (the story's company matched to the directory, or named in the headline), whatever the story;
//   b. a relevant illustrative photograph: the headline's tags must overlap its tags; a stock photograph with a person in it is never used for a sensitive story or a story about named people;
//   c. null: the page's typographic layout.
export function choosePhoto(article, register, usage = new Map()) {
  const entries = register.filter((r) => r.approved);
  const sensitive = isSensitive(article);
  const people = aboutPeople(article);
  const subject = entries.filter((r) => r.kind === 'subject' && r.subject && (
    (article.company?.slug && r.subject.slug === article.company.slug) || new RegExp(`(?<![\\p{L}\\p{N}-])${escape(r.subject.name)}(?![\\p{L}\\p{N}-])`, 'u').test(article.title ?? '')));
  const pool = subject.length ? subject : (() => {
    const tags = tagsOf(article);
    return entries.filter((r) => r.kind === 'illustrative' && !(r.people && (sensitive || people)) && r.tags.some((t) => tags.has(t)) && (usage.get(r.id) ?? 0) < MAX_RECENT_USES)
      .map((r) => ({ r, score: r.tags.filter((t) => tags.has(t)).length }));
  })();
  if (!pool.length) return null;
  const rank = (e) => { const r = e.r ?? e; return [-(e.score ?? 1) * 2 + (usage.get(r.id) ?? 0) * 2, hash(`${article.id}:${r.id}`)]; };
  const best = [...pool].sort((a, b) => { const [x, y] = [rank(a), rank(b)]; return x[0] - y[0] || (x[1] < y[1] ? -1 : 1); })[0];
  return (best.r ?? best).id;
}

// Gives every story that has no (valid) photograph one, newest first so the stories at the top of the page get the first pick. A story that already has one keeps it. -> the number given.
export function assignPhotos(articles, register, now, recentDays = 14) {
  const byId = new Map(register.map((r) => [r.id, r]));
  const since = new Date(now - recentDays * 86400000).toISOString();
  const usage = new Map();
  for (const a of articles) if (a.photo_id && byId.has(a.photo_id) && a.published_at >= since) usage.set(a.photo_id, (usage.get(a.photo_id) ?? 0) + 1);
  let given = 0;
  for (const a of [...articles].sort((x, y) => (x.published_at < y.published_at ? 1 : -1))) {
    if (a.photo_id && byId.has(a.photo_id)) continue;
    const id = choosePhoto(a, register, usage);
    if (!id) { if (a.photo_id) { a.photo_id = null; a.photo_assigned_at = null; } continue; }
    a.photo_id = id; a.photo_assigned_at = new Date(now).toISOString(); given += 1;
    if (a.published_at >= since) usage.set(id, (usage.get(id) ?? 0) + 1);
  }
  return given;
}

const dateWords = (d) => {
  if (!d) return null;
  if (/^\d{4}$/.test(d)) return d;
  const t = Date.parse(`${d}T00:00:00Z`);
  return Number.isNaN(t) ? null : new Intl.DateTimeFormat('en-AU', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' }).format(t);
};

// What the page needs to draw a photograph and to credit it. The label is "Illustrative image" for stock; a photograph of the actual subject is a "File photo, <its date>" once it is old.
export function publicPhoto(entry, now = Date.now()) {
  if (!entry) return null;
  const when = entry.photo_date ? Date.parse(/^\d{4}$/.test(entry.photo_date) ? `${entry.photo_date}-07-01T00:00:00Z` : `${entry.photo_date}T00:00:00Z`) : null;
  const old = when != null && now - when > FILE_PHOTO_AFTER_DAYS * 86400000;
  const label = entry.kind === 'illustrative' ? 'Illustrative image' : old ? `File photo, ${dateWords(entry.photo_date)}` : 'Photo';
  return {
    id: entry.id, kind: entry.kind, label, alt: entry.alt, focal: entry.focal,
    base: entry.asset.base, widths: entry.asset.widths, formats: entry.asset.formats, width: entry.asset.width ?? null, height: entry.asset.height ?? null,
    credit: { text: entry.credit.text, url: entry.credit.url, license: entry.license.name, license_url: entry.license.url ?? null },
  };
}

export const registerMap = (register) => new Map((register ?? []).filter((r) => r.approved).map((r) => [r.id, r]));
