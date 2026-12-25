// Opportunities → Jobs: individual open roles, each one read from a company's own careers page, with the company, where it is, what the page says about the
// role, why it is listed and when it was last read. Applications go to the employer: the apply link is the employer's own.
//
// What is NOT here is as plain as what is: no salary (no page we read states one in a form we keep), no years-of-experience requirement (the level is only
// what the TITLE says, and is called that), and no working arrangement unless the listing says so. A missing fact is left out, never guessed.
//
// Where a role is comes from the words the EMPLOYER used for it (jobsync/locations.js), never from where the company has its head office. The three dates are kept apart:
// posted (what the employer says), first seen (our first whole read of the board that listed it) and last confirmed (our last whole read that listed it).
import { cleanText, httpsUrl, oneOf, bad } from './validate.js';
import { workPlaces, CITIES } from '../jobsync/locations.js';
import { careerStageOf, levelMatches, levelsOf } from './career.js';

export const EMPLOYMENT_TYPES = ['full_time', 'part_time', 'contract', 'internship', 'fixed_term'];
export const EMPLOYMENT_LABELS = { full_time: 'Full-time', part_time: 'Part-time', contract: 'Contract', internship: 'Internship', fixed_term: 'Fixed term' };
export const LEVELS = ['intern', 'graduate', 'junior', 'mid', 'senior', 'lead', 'head'];
// (Graduate is every early-career role, and Junior the roles up to about two years of experience: career.js says which roles each holds.)
export const LEVEL_LABELS = { graduate: 'Graduate and early career', intern: 'Internship', junior: 'Junior or entry level', mid: 'Mid-level', senior: 'Senior', lead: 'Lead or principal', head: 'Head or director' };
export const STALE_DAYS = 14; // the site's own window for "hiring now" (backend/src/app.js HIRING_WINDOW_DAYS): a role not confirmed for this long leaves the default board
// A role the sync has confirmed within this long is "confirmed"; older, up to STALE_DAYS, it says it could not be rechecked (the sync is twice a day and the site is redeployed at least once a day: this allows a missed refresh).
export const CONFIRMED_HOURS = 48;

// What the listing's own words say about the kind of employment, into our few kinds. Anything else (an unknown word, a placeholder) is "not stated".
export function employmentOf(text) {
  const t = String(text ?? '').toLowerCase().replace(/[_-]+/g, ' ').trim();
  if (!t) return null;
  if (/\bintern/.test(t)) return 'internship';
  if (/\bfixed term/.test(t)) return 'fixed_term';
  if (/\bpart time/.test(t)) return 'part_time';
  if (/\bcontract|\bcasual/.test(t)) return 'contract';
  if (/\bfull time/.test(t)) return 'full_time';
  return null;
}

// The level the TITLE names. A title that names none gives none: this is not a judgement of the role.
export function levelOf(title) {
  const t = String(title ?? '').toLowerCase();
  if (/\bintern(ship)?\b/.test(t)) return 'intern';
  if (/\b(graduate|grad)\b/.test(t)) return 'graduate';
  if (/\b(junior|jr\.?|entry[- ]level|trainee|apprentice)\b/.test(t)) return 'junior';
  if (/\b(head of|director|vp|vice president|chief|cto|ceo|coo|cfo|cmo)\b/.test(t)) return 'head';
  if (/\b(principal|lead)\b/.test(t)) return 'lead'; // not "manager" or "staff": an Account Manager or a Staff Accountant is not named a level
  if (/\b(senior|sr\.?)\b/.test(t)) return 'senior';
  if (/\b(mid|intermediate|ii|iii)\b/.test(t)) return 'mid';
  return null;
}

// A row that is a page and not a role: a talent community, a general application, "Other careers in the US", "Acme Careers". Such a row is not listed.
const GENERIC = [
  /\btalent (community|pool|network)\b/i, /\bfuture (job )?(openings|opportunities|roles)\b/i, /\bother careers?\b/i, /\bgeneral application\b/i,
  /\bexpressions? of interest\b/i, /\bjoin (our|the) (talent|team|community|mailing)\b/i, /\bnothing (here|for you)\b/i, /\bcareers?$/i,
  /\b(all|open|current) (jobs|roles|positions|vacancies)\b/i,
];
export const isGenericListing = (title) => GENERIC.some((re) => re.test(String(title ?? '').trim()));

// Where a role is: Australia when the listing's place names it (the country, a state or a capital), elsewhere when it names a place that is not, and nothing
// when it names none. A listing with several places says "Australia" if any one of them is.
const AU = /\baustralia\b|\b(nsw|vic|qld|tas|act)\b|\b(sydney|melbourne|brisbane|perth|adelaide|canberra|hobart|darwin|gold coast|newcastle|geelong|wollongong)\b|\bnew south wales\b|\bvictoria,|\bqueensland\b|\bwestern australia\b|\bsouth australia\b/i;
export function regionOf(location) {
  const text = String(location ?? '').trim();
  if (!text) return null;
  if (AU.test(text)) return 'au';
  if (/^remote\b/i.test(text) && !/,/.test(text)) return null; // "Remote" alone: no place
  return 'other';
}

const BOARDS = [
  [/greenhouse\.io/, 'Greenhouse'], [/lever\.co/, 'Lever'], [/ashbyhq\.com/, 'Ashby'], [/workable\.com/, 'Workable'], [/recruitee\.com/, 'Recruitee'],
  [/smartrecruiters\.com/, 'SmartRecruiters'], [/bamboohr\.com/, 'BambooHR'], [/teamtailor\.com/, 'Teamtailor'], [/pinpointhq\.com/, 'Pinpoint'],
  [/rippling\.com/, 'Rippling'], [/breezy\.hr/, 'Breezy'], [/myworkdayjobs\.com/, 'Workday'],
];
const boardOf = (url) => { try { const host = new URL(url).hostname; return BOARDS.find(([re]) => re.test(host))?.[1] ?? null; } catch (e) { return null; } };
const hostOf = (url) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch (e) { return null; } };
const PROVIDER_NAMES = { greenhouse: 'Greenhouse', lever: 'Lever', workable: 'Workable', ashby: 'Ashby', recruitee: 'Recruitee', smartrecruiters: 'SmartRecruiters', breezy: 'Breezy', pinpoint: 'Pinpoint', bamboohr: 'BambooHR', teamtailor: 'Teamtailor', rippling: 'Rippling', workday: 'Workday', careerspage: 'Company careers page' };

const dayOf = (iso) => String(iso ?? '').slice(0, 10);
export const daysSince = (iso, now) => Math.floor((now - Date.parse(iso)) / 86400000);

// The sentence that says why a role is listed. It states facts, never praise.
function whyListed(company, apply, checked, kind = 'company', published = true) {
  const board = boardOf(apply);
  const where = board ? `${company}'s own careers page on ${board}` : `${company}'s own careers page (${hostOf(apply) ?? 'its website'})`;
  const note = kind === 'investor' ? (published ? ` ${company} is in the Still Early investor directory.` : '') : ` ${company} is in the Still Early directory.`;
  return `Listed on ${where}, last read ${checked}.${note}`;
}

// Is the role confirmed, in need of a recheck, or too old for the default board? From the last whole read that listed it, never from anything else.
export function confirmationOf(job, now) {
  const last = job.last_confirmed_at ?? job.retrieved_at;
  if (!last || Number.isNaN(Date.parse(last))) return 'stale';
  const hours = (now - Date.parse(last)) / 3600000;
  return hours <= CONFIRMED_HOURS ? 'confirmed' : hours <= STALE_DAYS * 24 ? 'recheck' : 'stale';
}

// Where a role can be worked, from the words the employer used for it.
const whereOf = (job) => workPlaces(Array.isArray(job.locations) && job.locations.length ? job.locations : [job.location].filter(Boolean), { workplaceType: job.workplace_type });
const regionFromWhere = (w) => (w.au || w.remoteAu ? 'au' : w.places.length ? 'other' : null);

// One role as a visitor sees it. `card` is the company's directory card (or null for a role someone suggested for a company the directory does not hold). `health` is the state row of
// the board the role came from (jobsync), when there is one.
export function presentJob(job, card, now = Date.now(), health = null) {
  const apply = job.apply_url;
  const lastConfirmed = job.last_confirmed_at ?? job.retrieved_at ?? null;
  const checked = dayOf(lastConfirmed);
  const company = card?.name ?? job.company_name ?? 'The employer';
  const age = checked ? daysSince(lastConfirmed, now) : null;
  const where = whereOf(job);
  return {
    id: job.id, title: job.title,
    company: { name: company, slug: card?.slug ?? null, city: card?.city ?? '', sector: card?.sector ?? '', sector_label: card?.sector_label ?? card?.sector ?? '', stage: card?.stage ?? '', website: card?.website ?? '', logo: card?.logo ?? null, kind: card?.kind ?? 'company' },
    // The venture firms the directory records as backers of the company (investments the directory holds, each with its source): never inferred from where a role was found.
    vc_firms: Array.isArray(card?.investors) ? card.investors.filter((n) => typeof n === 'string' && n.trim()).slice(0, 8) : [],
    location: job.location ?? '', region: regionFromWhere(where), remote: job.remote === true ? true : null,
    employment_type: employmentOf(job.employment_type), level: levelOf(job.title), salary: job.salary ?? null,
    // Whether the role is for someone starting out, how sure that is and why (career.js): the title is not the only evidence, and where it is not, the reason is shown.
    career: careerStageOf({ title: job.title, employment_type: employmentOf(job.employment_type), team: job.team, experience_level: job.experience_level, signals: job.signals }),
    // What the employer's own listing states about the experience wanted (SmartRecruiters-style "Mid-Senior Level", Recruitee's "mid level"): kept apart from `level`, which is only what the TITLE says.
    experience_level: typeof job.experience_level === 'string' && job.experience_level.trim() ? job.experience_level.trim() : null,
    why_listed: job.why ?? whyListed(company, apply, checked, card?.kind, card?.published !== false), apply_url: apply, source_kind: job.source ?? 'careers_page',
    last_checked_at: lastConfirmed, days_since_checked: age, stale: age != null ? age > STALE_DAYS : true,
    status: job.status, posted_at: job.posted_at ?? null,
    // What the hiring desk is built on: the work places the employer advertised, the three dates apart, and what the sync last said about the role's board.
    work: { places: where.places.map(({ label, au, city }) => ({ label, au, city })), cities: where.cities, remote_au: where.remoteAu, remote_evidence: where.evidence, arrangement: where.arrangement },
    team: job.team ?? null, excerpt: job.excerpt ?? null, first_seen_at: job.first_seen_at ?? null, last_confirmed_at: lastConfirmed, lifecycle: job.status,
    confirmation: job.status === 'open' ? confirmationOf(job, now) : null,
    provider: job.provider ?? null, provider_name: job.provider ? PROVIDER_NAMES[job.provider] ?? job.provider : null,
    source_health: health ? { last_success_at: health.last_success_at ?? null, last_attempt_at: health.last_attempt_at ?? null, failing: (health.consecutive_failures ?? 0) > 0, error: health.last_error?.code ?? null } : null,
  };
}

export const LIFECYCLE_STATES = ['open', 'hidden', 'archived', 'closed'];

// The roles to show: open ones, each at a company in the directory, in order of company then title (an order, not a ranking). A role not confirmed for STALE_DAYS leaves the default list
// unless `includeStale`. Closed roles are left out unless asked for, and then marked closed. `lifecycles` asks for more of the states a role can be in (a bookmark finds a role whatever
// became of it). `healthOf(job)` gives the state row of the job's board.
export function curatedJobs({ jobs, cardOf, extra = [], now = Date.now(), includeClosed = false, includeStale = false, lifecycles = null, healthOf = () => null }) {
  const wanted = new Set(lifecycles ?? (includeClosed ? ['open', 'closed'] : ['open']));
  const rows = [];
  for (const j of jobs) {
    if (!j.apply_url || !/^https:\/\//.test(j.apply_url) || !j.title || isGenericListing(j.title)) continue;
    if (!wanted.has(j.status)) continue;
    const card = cardOf(j.company_id);
    if (!card) continue; // a role at a company the directory does not hold is not listed
    if (j.status === 'open' && !includeStale && confirmationOf(j, now) === 'stale') continue; // not confirmed for two weeks: off the default board
    rows.push(presentJob(j, card, now, healthOf(j)));
  }
  for (const j of extra) rows.push(presentJob({ ...j, source: 'suggestion' }, null, now));
  return rows.sort((a, b) => a.company.name.localeCompare(b.company.name) || a.title.localeCompare(b.title));
}

export const REMOTE_AU = 'remote-au';
export const OTHER_AU = 'other-au';
const slug = (v) => String(v ?? '').trim().toLowerCase().replace(/\s+/g, '-');

// `place`: where the role can be worked: a capital ("Melbourne"), "remote-au" (the employer says someone in Australia can do it remotely), or "other-au" (somewhere in Australia that is
// not one of the ten capitals). `city` is the company's own city, as it always was.
export function inPlace(job, place) {
  if (!place) return true;
  const p = slug(place);
  if (p === REMOTE_AU) return job.work.remote_au === true;
  if (p === OTHER_AU) return job.region === 'au' && job.work.cities.length === 0 && !job.work.remote_au;
  return job.work.cities.some((c) => slug(c) === p);
}

export function filterJobs(list, { search = '', city = '', place = '', sector = '', stage = '', type = '', level = '', remote = '', company = '', where = '' } = {}) {
  const q = search.trim().toLowerCase();
  return list.filter((j) => (!q || [j.title, j.company.name, j.location].join(' ').toLowerCase().includes(q))
    && (!where || (where === 'au' ? j.region === 'au' : j.region === 'other'))
    && inPlace(j, place)
    && (!city || j.company.city.toLowerCase() === city.toLowerCase())
    && (!sector || j.company.sector === sector || j.company.sector_label === sector) && (!stage || j.company.stage === stage)
    && (!type || j.employment_type === type) && levelMatches(j, level)
    && (remote !== 'yes' || j.remote === true) && (!company || j.company.slug === company || j.company.name === company));
}

export function jobFacets(list) {
  const count = (pick) => { const m = new Map(); for (const j of list) { const v = pick(j); if (v) m.set(v, (m.get(v) ?? 0) + 1); } return [...m].map(([value, n]) => ({ value, count: n })).sort((a, b) => b.count - a.count || a.value.localeCompare(b.value)); };
  const au = list.filter((j) => j.region === 'au');
  return {
    cities: count((j) => j.company.city), sectors: count((j) => j.company.sector), stages: count((j) => j.company.stage),
    types: count((j) => j.employment_type).map((t) => ({ ...t, label: EMPLOYMENT_LABELS[t.value] })),
    levels: LEVELS.map((value) => ({ value, count: list.filter((j) => levelsOf(j).includes(value)).length, label: LEVEL_LABELS[value] })).filter((l) => l.count > 0),
    remote: list.filter((j) => j.remote === true).length,
    regions: { au: au.length, other: list.filter((j) => j.region === 'other').length },
    // Where the roles can be worked: a role open in two cities is in both, and once in the national count.
    places: CITIES.map((value) => ({ value, count: au.filter((j) => inPlace(j, value)).length })).filter((p) => p.count > 0),
    remote_au: au.filter((j) => j.work.remote_au).length, other_au: au.filter((j) => inPlace(j, OTHER_AU)).length, national: au.length,
    stale: list.filter((j) => j.stale).length,
    latest_checked_at: list.map((j) => j.last_checked_at).filter(Boolean).sort().at(-1) ?? null,
  };
}

// What a visitor may say about a role they would like listed.
export function jobSuggestion(input) {
  const o = input ?? {};
  return {
    title: cleanText(o.title, { name: 'Role title', min: 3, max: 120, required: true }),
    company: cleanText(o.company, { name: 'Company', min: 2, max: 100, required: true }),
    location: cleanText(o.location, { name: 'Location', max: 100 }),
    remote: o.remote === true ? true : null,
    employment_type: o.employment_type ? oneOf(o.employment_type, EMPLOYMENT_TYPES, 'Employment type') : '',
    apply_url: httpsUrl(o.apply_url, { name: 'Application link', required: true }),
    note: cleanText(o.note, { name: 'Note', max: 400, multiline: true }),
  };
}

export const SUGGESTED_JOB_REQUIRED = ['title', 'company_name', 'apply_url', 'retrieved_at', 'why'];
export function suggestedJobProblems(j) {
  const out = [];
  if (!j.title || j.title.length < 3) out.push('title');
  if (!j.company_name || j.company_name.length < 2) out.push('company_name');
  if (!/^https:\/\/\S+$/.test(j.apply_url ?? '')) out.push('apply_url: https');
  if (!/^\d{4}-\d{2}-\d{2}/.test(j.retrieved_at ?? '')) out.push('retrieved_at: the day the page was read');
  if (!j.why || j.why.trim().length < 10) out.push('why: why it is listed');
  return out;
}
export const assertJob = (j) => { const p = suggestedJobProblems(j); if (p.length) throw bad(`These need fixing: ${p.join('; ')}.`); };
