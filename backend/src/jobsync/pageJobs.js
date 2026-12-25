// Reading the jobs a company lists on its OWN careers page (or on a hosted board that has no feed reader), for companies with no job-board feed we read.
//
// Accuracy before quantity. A link becomes a role only when the page behind it says it is one: either it carries schema.org JobPosting data, or it is headed by a role title AND
// offers a way to apply. A link that is only named like a role is not stored. Nothing is invented: a place, a date, a salary or a kind of employment the page does not state is
// left unstated.
//
// A read is complete or it throws: a job page that does not answer (other than "it is not there") makes the whole read incomplete, so nothing is closed on the back of a failure.
// A role we hold that the listing no longer links to is asked for once more at its own address before it is let go.
import { links, jsonLd, typesOf, stripTags, decodeEntities, metaContent, titleOf } from '../discovery/html.js';
import { FetchPolicyError } from '../discovery/http.js';
import { redactContacts } from '../models/contact.js';
import { canonicalUrl } from './canonical.js';
import { earlyCareerSignals } from './signals.js';
import { isGenericListing } from '../network/jobs.js';
import { slugify } from '../models/company.js';

export const MAX_JOB_PAGES = 60;
export const MAX_LISTING_PAGES = 5;
export const EXCERPT_CHARS = 600;

const ROLE_WORDS = /\b(?:engineer|developer|manager|analyst|designer|scientist|consultant|specialist|co-?ordinator|director|lead|head of|officer|associate|assistant|intern(?:ship)?|graduate|executive|representative|accountant|advis[eo]r|architect|technician|recruiter|marketer|administrator|operator|strategist|researcher|counsel|lawyer|solicitor|nurse|doctor|clinician|therapist|pharmacist|physiotherapist|geologist|electrician|fitter|mechanic|driver|chef|barista|writer|editor|producer|controller|president|partnerships?|account exec(?:utive)?|bdr|sdr|tester|devops|programmer|planner|buyer|supervisor|apprentice|trainee|teacher|tutor|coach|installer|welder|labourer|estimator|surveyor|bookkeeper|paralegal|receptionist|underwriter|broker|trader|chemist|biologist|physicist|metallurgist|drafter|machinist|technologist|sales|marketing|operations|cfo|cto|coo)\b/i;
const NOT_A_ROLE = /^(?:our|meet|why|how|what|about|the team|join|life at|view|see|read|learn|explore|all|back|apply|careers?|jobs?|open|current|contact|privacy|terms|home|blog|news|log ?in|sign)\b|\?$|\b(?:case study|webinar|whitepaper|report|podcast|story|stories|solutions|services|platform|software for|for (?:business|teams|engineers|developers|managers|sales|marketing))\b/i;
// A department's name on its own heads a section, not a role.
const DEPARTMENT_ONLY = /^(?:sales|marketing|operations|partnerships?|engineering|design|product|finance|people|support|growth)(?: (?:&|and) \w+)?$/i;
export function looksLikeRoleTitle(text) {
  const t = String(text ?? '').trim();
  return t.length >= 4 && t.length <= 110 && !DEPARTMENT_ONLY.test(t) && !/\bcareers at\b/i.test(t) && ROLE_WORDS.test(t) && !NOT_A_ROLE.test(t) && t.split(/\s+/).length <= 14;
}

// Paths that are a role's own page, and ones that never are.
const JOB_PATH = /\/(?:careers?|jobs?|job-openings?|positions?|openings?|open-roles?|roles?|vacanc(?:y|ies)|opportunit(?:y|ies)|join(?:-us)?|work-with-us|apply|o|p|j)\/[^/]+/i;
const NEVER = /\/(?:blog|news|insights|articles?|resources|case-stud|customers?|products?|solutions?|pricing|events?|podcast|tag|category|author)s?\//i;
// A role's page named for it: /job-video-editor, /careers-senior-designer.
const JOB_SLUG = /\/(?:job|role|vacancy|position|hiring)-[a-z0-9-]{4,}\/?$/i;
// Hosted job boards a careers page hands applications to: a role's page may be on one of these as well as on the company's own site.
export const BOARD_HOSTS = ['workable.com', 'lever.co', 'greenhouse.io', 'ashbyhq.com', 'applytojob.com', 'bamboohr.com', 'teamtailor.com', 'recruitee.com', 'livehire.com', 'jobadder.com', 'elmotalent.com.au', 'employmenthero.com', 'zohorecruit.com', 'zohorecruit.com.au', 'personio.com', 'personio.de', 'breezy.hr', 'myworkdayjobs.com', 'hirehive.com', 'jobvite.com', 'icims.com', 'successfactors.com', 'pinpointhq.com'];
const FILE = /\.(?:png|jpe?g|gif|svg|webp|zip|mp4|css|js|ico|docx?|xlsx?)(?:$|\?)/i;

export const CLOSED_TEXT = /\b(?:(?:this )?(?:position|role|job|vacancy) (?:has been|is now|is) (?:filled|closed)|no longer (?:accepting applications|available|open|hiring)|applications? (?:for this (?:role|position) )?(?:are |is |have |has )?(?:now )?closed)\b/i;
export const NO_OPENINGS = /\b(?:(?:no|there (?:are|is) no|we (?:do not|don['’]?t) have (?:any )?|not? have any|aren['’]?t any)\s*(?:current(?:ly)?\s+)?(?:open\s+|available\s+|active\s+)?(?:roles?|positions?|vacanc(?:y|ies)|openings?|opportunities|jobs?)(?:\s+(?:available|open|at the moment|right now|at this time|currently))?|(?:we(?:['’]re| are) not|not (?:currently|actively)) (?:hiring|recruiting)(?: at (?:the|this) (?:moment|time)| right now)?)\b(?! (?:through|via|agencies))/i;
const APPLY_SIGNAL = /\bapply (?:now|today|here|online|for (?:this|the) (?:role|position|job))\b|>\s*apply\s*<|\b(?:submit|send|email|forward)\s+(?:us\s+|in\s+|through\s+)?(?:your\s+|an?\s+)?(?:application|cv|resume|résumé|cover letter)|href\s*=\s*["']mailto:[^"']*(?:career|job|talent|recruit|hiring|people@|hr@)|<input[^>]+type\s*=\s*["']file["']|\bhow to apply\b|\bapplying for (?:this|the) (?:role|position|job)\b/i;

const AU_PLACES = /\b(Sydney|Melbourne|Brisbane|Perth|Adelaide|Canberra|Hobart|Darwin|Gold Coast|Newcastle|Wollongong|Geelong|Sunshine Coast|Townsville|Cairns|Ballarat|Bendigo|Toowoomba|Launceston|New South Wales|Queensland|Western Australia|South Australia|Tasmania|Australia)\b/g;
const OTHER_PLACES = /\b(San Francisco|New York|London|Singapore|Auckland|Wellington|Manila|Bangalore|Bengaluru|Toronto|Berlin|Austin|Los Angeles|Boston|Chicago|Seattle|Hong Kong|Tokyo|Dubai|United States|United Kingdom|New Zealand|India|Philippines|Vietnam|Europe)\b/g;

const ABROAD_IN_TITLE = /\b(?:Northern Ireland|Belfast|Ireland|United Kingdom|London|United States|North America|Canada|New Zealand|Auckland|NZ|Singapore|India|Philippines|Manila|Vietnam|Europe|Germany|Japan)\b/;
const clean = (v, max = 200) => (typeof v === 'string' && v.trim() ? decodeEntities(stripTags(v)).replace(/\s+/g, ' ').trim().slice(0, max) : null);
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, '').toLowerCase(); } catch (e) { return ''; } };
const within = (url, hosts) => { const h = hostOf(url); return hosts.some((a) => h === a || h.endsWith(`.${a}`)); };

export function excerptOf(text) {
  const t = redactContacts(String(text ?? '').replace(/\s+/g, ' ').trim());
  if (t.length < 40) return null;
  if (t.length <= EXCERPT_CHARS) return t;
  const cut = t.slice(0, EXCERPT_CHARS);
  return `${cut.slice(0, cut.lastIndexOf(' ') > 300 ? cut.lastIndexOf(' ') : EXCERPT_CHARS).replace(/[\s,;:.]+$/, '')}…`;
}

const EMPLOYMENT = { FULL_TIME: 'Full-time', PART_TIME: 'Part-time', CONTRACTOR: 'Contract', TEMPORARY: null, INTERN: 'Internship', VOLUNTEER: null, PER_DIEM: 'Casual', OTHER: null };
const employmentIn = (text) => {
  const m = /\b(full[- ]time|part[- ]time|fixed[- ]term|internship|casual|contract (?:role|position)|\d+[- ]month contract)\b/i.exec(text);
  if (!m) return null;
  const v = m[1].toLowerCase();
  return /full/.test(v) ? 'Full-time' : /part/.test(v) ? 'Part-time' : /fixed/.test(v) ? 'Fixed term' : /intern/.test(v) ? 'Internship' : /casual/.test(v) ? 'Casual' : 'Contract';
};
const salaryText = (text) => /(?:AUD|A\$|\$)\s?\d{2,3}(?:,\d{3}|\s?[kK])(?:\s*(?:-|–|—|to)\s*(?:AUD|A\$|\$)?\s?\d{2,3}(?:,\d{3}|\s?[kK]))?(?:\s*(?:\+|plus)\s*super(?:annuation)?)?/.exec(text)?.[0] ?? null;

// The places a job page states. A "Location:" line is believed over a mention in running text; otherwise the places named near the top of the page.
function placesIn(text) {
  const stated = /\b(?:location|based in|based|office)\s*[:\-–]\s*([^|•\n]{3,80})/i.exec(text)?.[1] ?? '';
  const scope = stated.match(AU_PLACES) || stated.match(OTHER_PLACES) ? stated : text.slice(0, 700);
  // In running text a bare "Australia" is usually about the company ("Australia's leading ..."), so only a stated location line makes it the role's place.
  const au = [...new Set(scope.match(AU_PLACES) ?? [])].filter((p) => scope === stated || p !== 'Australia');
  const other = [...new Set(scope.match(OTHER_PLACES) ?? [])];
  const labels = au.filter((p) => p !== 'Australia').map((p) => `${p}, Australia`);
  if (!labels.length && au.includes('Australia')) labels.push('Australia');
  return [...labels, ...other].slice(0, 4);
}
const arrangementIn = (text) => { const head = text.slice(0, 900); return /\bfully[- ]remote\b|\bremote[- ](?:first|role|position)\b|\blocation\s*[:\-–]\s*remote\b/i.test(head) ? 'remote' : /\bhybrid\b/i.test(head) ? 'hybrid' : /\bon[- ]?site\b/i.test(head) ? 'on-site' : null; };

function placeOfLd(loc) {
  return [].concat(loc ?? []).map((l) => {
    const a = l?.address;
    if (typeof a === 'string') return clean(a, 120);
    if (!a) return clean(l?.name, 120);
    const country = typeof a.addressCountry === 'object' ? a.addressCountry?.name : a.addressCountry;
    return clean([a.addressLocality, a.addressRegion, country === 'AU' ? 'Australia' : country].filter(Boolean).join(', '), 120);
  }).filter(Boolean);
}

const isoOrNull = (v, now) => { const d = new Date(String(v ?? '')); return v && Number.isFinite(d.valueOf()) && d.valueOf() <= now + 86400000 && d.getUTCFullYear() >= 2000 ? d.toISOString() : null; };

// Every JobPosting a page states in its structured data, expired ones left out.
export function jobPostingsFromLd(html, pageUrl, now = Date.now()) {
  const out = [];
  for (const n of jsonLd(html)) {
    if (!typesOf(n).includes('JobPosting')) continue;
    const title = clean(n.title ?? n.name);
    if (!title) continue;
    const until = Date.parse(n.validThrough);
    if (Number.isFinite(until) && until < now - 86400000) continue;
    let url = null;
    try { if (typeof n.url === 'string') url = new URL(n.url, pageUrl).href; } catch (e) { /* a broken address is no address */ }
    const text = clean(n.description, 20000) ?? '';
    const pay = n.baseSalary?.value;
    const labels = placeOfLd(n.jobLocation);
    const remote = String(n.jobLocationType ?? '').toUpperCase() === 'TELECOMMUTE';
    if (remote && !labels.length) for (const r of [].concat(n.applicantLocationRequirements ?? [])) if (r?.name) labels.push(`Remote, ${r.name}`);
    out.push({
      title, url, hiring: clean(n.hiringOrganization?.name ?? (typeof n.hiringOrganization === 'string' ? n.hiringOrganization : null)), labels, workplaceType: remote ? 'remote' : arrangementIn(text),
      employment: [].concat(n.employmentType ?? []).map((e) => EMPLOYMENT[String(e).toUpperCase()]).find(Boolean) ?? employmentIn(text),
      posted_at: isoOrNull(n.datePosted, now), team: clean(n.occupationalCategory ?? n.industry, 80),
      salary: pay && (pay.minValue || pay.maxValue || pay.value) ? { min: Number(pay.minValue ?? pay.value) || null, max: Number(pay.maxValue ?? pay.value) || null, currency: n.baseSalary.currency ?? null, period: /year/i.test(pay.unitText) ? 'year' : /hour/i.test(pay.unitText) ? 'hour' : /month/i.test(pay.unitText) ? 'month' : null, text: null } : null,
      description: text,
    });
  }
  return out;
}

const mainOf = (html) => {
  const stripped = String(html).replace(/<(nav|header|footer)\b[\s\S]*?<\/\1>/gi, ' ');
  return /<main\b[\s\S]*?<\/main>/i.exec(stripped)?.[0] ?? /<article\b[\s\S]*?<\/article>/i.exec(stripped)?.[0] ?? stripped;
};

// One job page: is it an open role, and what does it say? `anchor` is the words of the link that led to it.
export function readJobPage(html, url, { anchor = '', now = Date.now() } = {}) {
  const visible = stripTags(mainOf(html));
  if (CLOSED_TEXT.test(visible)) return null;
  const ld = jobPostingsFromLd(html, url, now);
  if (ld.length === 1) return { ...ld[0], url };
  if (ld.length > 1) return null; // a listing, not one job
  const h1 = clean(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(html)?.[1]);
  const meta = clean(metaContent(html, 'og:title') ?? titleOf(html))?.split(/\s+[|–—-]\s+/)[0];
  const linked = clean(anchor)?.split(/\s{2,}|\s+[|•·]\s+/)[0];
  const h2 = clean(/<h2\b[^>]*>([\s\S]*?)<\/h2>/i.exec(mainOf(html))?.[1])?.split(/\s*\|\s*/)[0];
  const title = [h1, meta, linked, h2].find(looksLikeRoleTitle);
  if (!title || !APPLY_SIGNAL.test(html)) return null;
  const start = visible.indexOf(title);
  const body = start >= 0 ? visible.slice(start + title.length) : visible;
  return {
    title, url, labels: placesIn(body), workplaceType: arrangementIn(body), employment: employmentIn(body.slice(0, 1200)), posted_at: null, team: null,
    salary: salaryText(body) ? { min: null, max: null, currency: null, period: null, text: salaryText(body) } : null, description: body,
  };
}

// Some companies write their openings out on the careers page itself: a heading per role, and under it what the role is. A heading is a role only when its title reads as one AND what
// follows it talks like a job ad AND the page says how to apply. A team page's "Jane Doe, Engineer" has no such text under it.
const AD_WORDS = /\b(?:responsibilit|requirements?|about the role|the role|what you['’]?ll|you will|we['’]re looking|we are looking|experience (?:in|with)|full[- ]time|part[- ]time|apply|location)\b/i;
export function inlineRoles(html) {
  if (!APPLY_SIGNAL.test(html)) return [];
  const main = mainOf(html);
  const heads = [...main.matchAll(/<(h[2-4])\b[^>]*>([\s\S]*?)<\/\1>/gi)];
  const out = [];
  heads.forEach((m, i) => {
    const title = clean(m[2]);
    if (!title || !looksLikeRoleTitle(title) || title.split(/\s+/).length > 9 || /[.!,]$|\b(?:we|our|you|your)\b/i.test(title)) return;
    const from = m.index + m[0].length;
    const next = heads.slice(i + 1).find((h) => looksLikeRoleTitle(clean(h[2]) ?? ''));
    const body = stripTags(main.slice(from, Math.min(next?.index ?? main.length, from + 8000)));
    if (body.length < 150 || !AD_WORDS.test(body) || CLOSED_TEXT.test(body.slice(0, 300))) return;
    out.push({ title, labels: placesIn(`${title} | ${body.slice(0, 400)}`), workplaceType: arrangementIn(body), employment: employmentIn(body.slice(0, 600)), posted_at: null, team: null, salary: salaryText(body) ? { min: null, max: null, currency: null, period: null, text: salaryText(body) } : null, description: body });
  });
  return out.length > 40 ? [] : out; // a page with that many role-like headings is not a list of openings
}

// The links of a listing page that may each be a role: its wording reads as a role, or its address is a role's page under the listing.
export function jobLinks(html, listingUrl, hosts) {
  const here = canonicalUrl(listingUrl);
  const out = new Map();
  for (const l of links(html, listingUrl)) {
    const key = canonicalUrl(l.href);
    if (!key || key === here || !within(l.href, [...hosts, ...BOARD_HOSTS]) || FILE.test(l.href)) continue;
    const path = new URL(l.href).pathname;
    if (NEVER.test(path)) continue;
    const byText = looksLikeRoleTitle(l.text.split(/\s{2,}|\s+[|•·]\s+/)[0]) || (ROLE_WORDS.test(l.text) && JOB_PATH.test(path));
    const byPath = (JOB_PATH.test(path) || JOB_SLUG.test(path)) && ROLE_WORDS.test(decodeURIComponent(path).replace(/[-_]/g, ' '));
    if (!byText && !byPath) continue;
    if (!out.has(key)) out.set(key, { href: l.href, text: l.text });
  }
  return [...out.values()];
}

const nextPages = (html, url, hosts) => links(html, url).filter((l) => within(l.href, hosts) && (/^(?:next|older|more jobs|load more|›|»|→)/i.test(l.text) || /[?&]page=\d+|\/page\/\d+/.test(l.href))).map((l) => l.href);

const posting = (job, id, canonical) => ({
  external_id: id, title: job.title, apply_url: job.url.replace(/^http:/i, 'https:'), canonical_url: canonical, labels: job.labels, workplaceType: job.workplaceType ?? null,
  employment: job.employment ?? null, team: job.team ?? null, posted_at: job.posted_at ?? null, salary: job.salary ?? null, experience: null,
  signals: earlyCareerSignals(job.description ?? ''), excerpt: excerptOf(job.description),
});

const idOf = (canonical) => { let h = 2166136261; for (const ch of canonical) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619) >>> 0; } return `p${h.toString(36)}${canonical.length.toString(36)}`; };

const GONE = (err) => err instanceof FetchPolicyError && err.code === 'http_error' && /HTTP (?:404|410)/.test(err.message);
const SKIP = (err) => err instanceof FetchPolicyError && ['robots_disallow', 'access_controlled', 'unsupported_content', 'blocked_host', 'too_large', 'too_many_redirects'].includes(err.code);

// The whole listing and each role on it. `home` is the company's own website (its host and the listing's are where a role's page may be). `known` are the addresses of the roles
// we hold from this page. Throws FetchPolicyError when the read is not whole; returns { postings, seen, skipped, pages, noOpenings, found }.
export async function readListing(listingUrl, { fetcher, now = Date.now(), home = '', employer = '', known = [], maxJobs = MAX_JOB_PAGES, first = null }) {
  // A posting that names somebody else as the hiring organisation is not this company's role (a job marketplace, a recruiter's board).
  const key3 = (v) => String(v ?? '').toLowerCase().replace(/\b(pty|ltd|limited|inc|group|australia)\b/g, '').replace(/[^a-z0-9]/g, '');
  const theirs = (job) => { const a = key3(job.hiring); const b = key3(employer); return !a || !b || a.includes(b) || b.includes(a); };
  const start = first ?? await fetcher.get(listingUrl, { maxBytes: 6000000 });
  const hosts = [...new Set([hostOf(start.finalUrl), hostOf(listingUrl), hostOf(home)].filter(Boolean))];
  const listings = [start];
  const queue = nextPages(start.text, start.finalUrl, hosts);
  const visited = new Set([canonicalUrl(start.finalUrl), canonicalUrl(listingUrl)]);
  while (queue.length && listings.length < MAX_LISTING_PAGES) {
    const url = queue.shift();
    if (visited.has(canonicalUrl(url))) continue;
    visited.add(canonicalUrl(url));
    try { const res = await fetcher.get(url, { maxBytes: 6000000 }); listings.push(res); queue.push(...nextPages(res.text, res.finalUrl, hosts)); } catch (err) { if (!GONE(err) && !SKIP(err)) throw err; }
  }

  const postings = [];
  const seen = new Set();
  const skipped = [];
  const add = (job, canonical) => {
    if (!canonical || !theirs(job) || isGenericListing(job.title) || /\bcareers at\b/i.test(job.title)) return;
    // A title that names a place outside Australia is believed over a label that puts the role in Australia.
    const abroad = job.title.match(ABROAD_IN_TITLE);
    if (abroad && !job.title.match(AU_PLACES)) job = { ...job, labels: [abroad[0]], workplaceType: null };
    const id = idOf(canonical);
    if (seen.has(id)) return;
    seen.add(id);
    postings.push(posting(job, id, canonical));
  };

  const candidates = new Map();
  for (const page of listings) {
    // Structured data on the listing itself is the company's own complete statement of each role.
    for (const job of jobPostingsFromLd(page.text, page.finalUrl, now)) {
      const own = job.url && within(job.url, hosts) ? job.url : null;
      const url = own ?? page.finalUrl;
      add({ ...job, url }, own ? canonicalUrl(own) : `${canonicalUrl(page.finalUrl)}#${slugify(job.title)}`);
    }
    for (const l of jobLinks(page.text, page.finalUrl, hosts)) if (!visited.has(canonicalUrl(l.href))) candidates.set(canonicalUrl(l.href), l);
  }
  for (const url of known) { const key = canonicalUrl(url); if (key && !candidates.has(key) && !String(url).includes('#') && !visited.has(key)) candidates.set(key, { href: url, text: '' }); }
  for (const key of [...candidates.keys()]) if (seen.has(idOf(key))) candidates.delete(key);
  if (candidates.size > maxJobs) throw new FetchPolicyError('too_many_jobs', `the page links ${candidates.size} possible roles, more than the ${maxJobs} read in one go`, listingUrl);

  let pages = listings.length;
  for (const [key, l] of candidates) {
    let res;
    try { res = await fetcher.get(l.href, { maxBytes: 3000000 }); } catch (err) {
      if (GONE(err) || SKIP(err)) { skipped.push({ id: idOf(key), reason: err.code }); continue; }
      throw err;
    }
    pages += 1;
    const job = readJobPage(res.text, res.finalUrl, { anchor: l.text, now });
    if (job && within(res.finalUrl, [...hosts, ...BOARD_HOSTS])) add({ ...job, url: l.href }, key);
    else skipped.push({ id: idOf(key), reason: 'not a role page' });
  }
  // Roles written out on the listing itself, only where no role of this company has its own page.
  if (!postings.length) for (const page of listings) for (const job of inlineRoles(page.text)) add({ ...job, url: page.finalUrl }, `${canonicalUrl(page.finalUrl)}#${slugify(job.title)}`);
  const noOpenings = !postings.length && listings.some((p) => NO_OPENINGS.test(stripTags(mainOf(p.text))));
  return { complete: true, postings, seen, skipped, pages, noOpenings, found: candidates.size };
}
