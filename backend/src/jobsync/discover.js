// Finding the job board of every company in the directory, from the company's OWN website.
//
// This is the same reader the hiring job has always used (enrichment/boards.js: the careers page, or a careers link on the homepage, that points at a Greenhouse, Lever, Workable,
// Ashby, Recruitee or SmartRecruiters board), run over the whole directory instead of the few companies the slower job happened to reach, and with its result written down for EVERY
// company, found or not:
//
//   board                 the company's own page links to a board the sync can read, and the board's feed answered with a whole list. Approved: a sources.json row and a job_sources row.
//   board_unreadable      its page links to a board we can read, but the feed would not answer (gone, refused, malformed). Review.
//   unsupported_provider  its page links to a hosted job board the sync does not read (SmartRecruiters: robots.txt forbids it; BambooHR, Teamtailor, Rippling ...). Review.
//   careers_page_only     it has a careers page but no link to any job board we recognise in what a plain page read shows (a board drawn by script is not visible to us). Review.
//   no_careers_found      no careers page or link found. Review.
//   unreadable            the website would not answer or refuses robots. Review (tried again later).
//   no_website            the record has no website. Nothing to read.
//
// Nothing here guesses: a board is approved only when the company's own page links to it; a token is never invented or tried; a board that is only named elsewhere (a venture firm's
// board, a suggestion) is a `review` row of job_sources.json until the company's own page confirms it.
import { readSite, pickPages } from '../discovery/enrich.js';
import { FetchPolicyError } from '../discovery/http.js';
import { links } from '../discovery/html.js';
import { PROVIDERS as STOCK, detectBoards } from '../enrichment/boards.js';
import { readSource, SyncError } from './adapters.js';
import { SUPPORTED, UNSUPPORTED_REASONS } from './providers.js';
import { REVIEW_OUTCOMES } from '../models/jobDiscovery.js';
import { readListing } from './pageJobs.js';
import { employerMap, isVcEmployer } from './employers.js';

// EVERY company (and venture firm) without a job board we read is looked at in every refresh. Most looks are light (its careers page, or its homepage, only); the whole walk of the site is
// repeated after FULL_SCAN_DAYS, or at once when a light look finds something new. A company with a board is read by the boards step instead, and its site only if the board keeps failing.
// (rotationBucket is what the job network's own slicing of its company list uses.)
export const FULL_SCAN_DAYS = 7;
// Addresses a careers page is conventionally at, asked only when the site links to none.
const USUAL_PATHS = ['/careers', '/jobs'];
export const ROTATION_BLOCKS = 14;
export const BLOCK_MS = 12 * 3600000;
export const rotationBucket = (id) => { let h = 2166136261; for (const ch of String(id)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619) >>> 0; } return h % ROTATION_BLOCKS; };
export const blockOf = (ms) => Math.floor(ms / BLOCK_MS);

// Providers the sync reads that the stock careers-page reader (enrichment/boards.js) does not know: how their boards are recognised in a page. A token is only ever one a page names.
const TOKEN = /^[A-Za-z0-9][A-Za-z0-9_.-]{1,60}$/;
const NOT_A_TENANT = /^(?:www|app|api|help|support|docs|documentation|careers|career|blog|status|login|go|my|admin|static|cdn|marketing|resources|learn|info|partners|developers|developer|community|trust|security)$/i;
export const EXTRA_PROVIDERS = [
  { id: 'breezy', name: 'Breezy', detect: [/([a-z0-9-]+)\.breezy\.hr/g], page: (t) => `https://${t}.breezy.hr/` },
  { id: 'pinpoint', name: 'Pinpoint', detect: [/([a-z0-9-]+)\.pinpointhq\.com/g], page: (t) => `https://${t}.pinpointhq.com/` },
  { id: 'bamboohr', name: 'BambooHR', detect: [/([a-z0-9-]+)\.bamboohr\.com/g], page: (t) => `https://${t}.bamboohr.com/careers` },
  { id: 'teamtailor', name: 'Teamtailor', detect: [/([a-z0-9-]+)\.teamtailor\.com/g], page: (t) => `https://${t}.teamtailor.com/jobs` },
  { id: 'workday', name: 'Workday', detect: [/([a-z0-9-]+)\.(wd\d+)\.myworkdayjobs\.com\/(?:[a-z]{2}-[A-Z]{2}\/)?(?!wday\b)([A-Za-z0-9_-]+)/g], page: (t) => { const [a, b, ...c] = t.split('.'); return `https://${a}.${b}.myworkdayjobs.com/${c.join('.')}`; } },
  // Widgets that load a board by script name it in the script's address or an attribute, not in a link.
  { id: 'greenhouse', name: 'Greenhouse', detect: [/greenhouse\.io\/embed\/job_board(?:\/js)?\?(?:[^"'\s]*&)?for=([A-Za-z0-9_-]+)/g], page: (t) => `https://boards.greenhouse.io/${t}` },
  { id: 'workable', name: 'Workable', detect: [/data-workable=["'](\d{3,9})["']/g, /whr_embed\(\s*(\d{3,9})/g], page: (t) => `https://apply.workable.com/${t}/` },
  { id: 'rippling', name: 'Rippling', detect: [/ats\.rippling\.com\/(?:embed\/)?(?:[a-z]{2}-[A-Za-z]{2}\/)?([A-Za-z0-9_-]+)/g], page: (t) => `https://ats.rippling.com/${t}/jobs` },
];
const ALL_PROVIDERS = [...STOCK, ...EXTRA_PROVIDERS];

// What a set of pages names, as { provider, token }: a page reached by a careers link is searched whole, any other page only in the links that look like careers links (the same rule as
// detectBoards). At most three boards.
export function detectExtra(pages) {
  const found = [];
  for (const page of pages) {
    const sources = page.careers === true ? [page.html] : links(page.html, page.finalUrl).filter((l) => CAREERS_TEXT.test(l.text) || CAREERS_PATH.test(pathOf(l.href))).map((l) => l.href);
    for (const provider of EXTRA_PROVIDERS) {
      for (const re of provider.detect) {
        // A widget's script or attribute is only in the page itself.
        for (const m of String(/greenhouse|workable/.test(provider.id) ? page.html : sources.join('\n')).matchAll(re)) {
          const token = m.slice(1).join('.');
          if (!TOKEN.test(token) || NOT_A_TENANT.test(token) || ['jobs', 'job', 'embed', 'static', 'assets', '_next'].includes(token.toLowerCase())) continue;
          if (!found.some((f) => f.provider.id === provider.id && f.token.toLowerCase() === token.toLowerCase())) found.push({ provider, token });
        }
      }
    }
  }
  return found;
}

// Hosted job boards the sync does not read, recognised only so the coverage report can say which companies are waiting on which provider. Not feeds; never fetched.
const OTHER_BOARDS = [
  [/(^|\.)bamboohr\.com$/i, null], [/(^|\.)teamtailor\.com$/i, null], [/(^|\.)pinpointhq\.com$/i, null], [/(^|\.)personio\.(?:de|com)$/i, 'Personio'],
  [/(^|\.)rippling\.com$/i, null], [/(^|\.)breezy\.hr$/i, null], [/(^|\.)applytojob\.com$/i, 'JazzHR'], [/(^|\.)hirehive\.com$/i, 'HireHive'], [/(^|\.)comeet\.com$/i, 'Comeet'],
  [/(^|\.)jobvite\.com$/i, 'Jobvite'], [/(^|\.)icims\.com$/i, 'iCIMS'], [/(^|\.)successfactors\.(?:com|eu)$/i, 'SuccessFactors'],
  [/(^|\.)livehire\.com$/i, 'LiveHire'], [/(^|\.)jobadder\.com$/i, 'JobAdder'], [/(^|\.)elmotalent\.com\.au$/i, 'ELMO'], [/(^|\.)employmenthero\.com$/i, 'Employment Hero'],
  [/(^|\.)workable\.com$/i, null], // Workable boards are read (boards.js), and a workable.com link that is not a board is nothing
  [/(^|\.)notion\.site$/i, 'a Notion page'], [/(^|\.)zohorecruit\.(?:com|com\.au)$/i, 'Zoho Recruit'], [/(^|\.)recruiterbox\.com$/i, 'Recruiterbox'], [/(^|\.)hrmdirect\.com$/i, 'HRMDirect'],
  [/(^|\.)smartrecruiters\.com$/i, null], // read as a board by boards.js, said unsupported there
];
// Every hosted job-board host, read or not: a link to one is a board, never a careers page to follow.
export const OTHER_BOARDS_FOR_VC = new RegExp([...OTHER_BOARDS.map(([re]) => re.source), '(^|\\.)myworkdayjobs\\.com$', '(^|\\.)(?:greenhouse\\.io|lever\\.co|ashbyhq\\.com|workable\\.com|recruitee\\.com|smartrecruiters\\.com)$'].join('|'), 'i');
const CAREERS_PATH = /careers?|jobs|join|work-?with|vacanc|opportunit|hiring|openings/i;
const CAREERS_TEXT = /careers?|jobs?|join (?:us|our|the)|work (?:with|at|for) us|we.?re hiring|open (?:roles|positions)|vacanc/i;
const hostOf = (href) => { try { return new URL(href).hostname; } catch (e) { return ''; } };
const pathOf = (href) => { try { return new URL(href).pathname; } catch (e) { return ''; } };

// The page (of those read) that linked to this board, for the record of why it is trusted.
function evidencePage(pages, provider, token) {
  for (const page of pages) {
    for (const re of provider.detect) {
      for (const m of String(page.html).matchAll(re)) if (m.slice(1).join('.').toLowerCase() === token.toLowerCase()) return page.finalUrl;
    }
  }
  return pages[0]?.finalUrl ?? null;
}

// The pages that can name a board, read in a bounded way (6 at most, the fetcher's own pacing and robots.txt): the homepage; the careers links it carries (the company's own domain, its
// careers./jobs. subdomain, or one separate careers domain it links to by name, e.g. a 'See careers' link); the jobs page those link to; and one job page, because an apply button is
// often the only place a board is named. A page is marked careers: true when it was reached by a careers link: it is then searched whole for a board (enrichment/boards.js).
const DEEPER = /(?:^|\/)(?:jobs?|positions?|openings?|open-roles?|roles|vacanc\w*|opportunit\w*|current-\w+|join-us|work-with-us)(?:\/|$)/i;
const NOT_JOBS = /blog|verify|scam|fraud|privacy|terms|policy|news|press|events?|about|culture|benefits|diversity/i;
export async function readCareersSite(website, { fetcher, now }) {
  const site = await readSite(website, { fetcher, now, maxPages: 1 });
  if (site.pages.length === 0) return site;
  // The company's own hosts: the one on record, and the one the homepage actually answered from (a record that says .vc and a site that has moved to .health).
  const owns = [...new Set([site.domain?.host, hostOf(site.pages[0].finalUrl)].filter(Boolean).map((h) => h.replace(/^www\./, '')))];
  const same = (href) => { const h = hostOf(href).replace(/^www\./, ''); return owns.some((own) => h === own || h.endsWith(`.${own}`) || own.endsWith(`.${h}`)); };
  const seen = new Set(site.pages.map((p) => p.finalUrl.replace(/\/$/, '')));
  const read = async (url, careers) => {
    const key = url.replace(/\/$/, '');
    if (seen.has(key) || site.pages.length >= 6) return null;
    seen.add(key);
    try {
      const res = await fetcher.get(url);
      const page = { url: res.url, finalUrl: res.finalUrl, status: res.status, html: res.text, careers };
      site.pages.push(page);
      return page;
    } catch (err) {
      if (!(err instanceof FetchPolicyError)) throw err;
      site.errors.push({ url, code: err.code, message: err.message });
      return null;
    }
  };
  const isBoardHost = (h) => OTHER_BOARDS.some(([re]) => re.test(h)) || ALL_PROVIDERS.some((p) => p.detect.some((re) => new RegExp(re.source, 'i').test(`https://${h}/x`)));
  const careersLinks = (page) => links(page.html, page.finalUrl).filter((l) => !/\.(?:pdf|png|jpe?g|gif|svg|zip|docx?)$/i.test(l.href) && !isBoardHost(hostOf(l.href)) && (CAREERS_TEXT.test(l.text) || CAREERS_PATH.test(pathOf(l.href)) || /^(?:jobs|careers)\./i.test(hostOf(l.href))));
  const home = site.pages[0];
  let fromHome = careersLinks(home);
  // A homepage with no careers link of its own (a thin landing page): the pages it does link to (about, contact) often carry one.
  if (!fromHome.some((l) => same(l.href))) {
    for (const url of pickPages(home.html, home.finalUrl, 2, ['jobs', 'hiring_status'])) { const p = await read(url, false); if (p) fromHome = [...fromHome, ...careersLinks(p)]; }
  }
  const ownLinks = fromHome.filter((l) => same(l.href));
  const outside = fromHome.filter((l) => !same(l.href) && CAREERS_TEXT.test(l.text) && !/^(?:www\.)?(?:linkedin|facebook|twitter|x|instagram|youtube|seek|indeed|glassdoor)\./i.test(hostOf(l.href)));
  const first = [...ownLinks.slice(0, 2), ...outside.slice(0, 1)].map((l) => l.href);
  const careersPages = [];
  for (const url of first) { const p = await read(url, true); if (p) careersPages.push(p); }
  // The jobs page a careers page points at, when the careers page itself shows no board.
  for (const cp of careersPages.slice(0, 2)) {
    const deeper = links(cp.html, cp.finalUrl).filter((l) => same(l.href) && DEEPER.test(pathOf(l.href)) && !NOT_JOBS.test(pathOf(l.href)) && !isBoardHost(hostOf(l.href)));
    if (deeper[0]) await read(deeper[0].href, true);
    if (site.pages.length >= 5) break;
  }
  // One job page: the careers page lists its jobs on its own address, and the apply button on one of them names the board.
  for (const cp of careersPages.slice(0, 1)) {
    const base = pathOf(cp.finalUrl).replace(/\/$/, '');
    const child = links(cp.html, cp.finalUrl).find((l) => same(l.href) && base.length > 1 && pathOf(l.href).startsWith(`${base}/`) && pathOf(l.href).length > base.length + 3 && !NOT_JOBS.test(pathOf(l.href)) && !seen.has(l.href.replace(/\/$/, '')));
    if (child) await read(child.href, true);
  }
  if (!careersPages.length) {
    const origin = new URL(home.finalUrl).origin;
    for (const path of USUAL_PATHS) {
      const p = await read(`${origin}${path}`, true);
      // Sent back to the homepage: there is no page there.
      if (p && CAREERS_PATH.test(pathOf(p.finalUrl))) { careersPages.push(p); break; }
      if (p) site.pages.splice(site.pages.indexOf(p), 1);
    }
  }
  site.retrieved_at = new Date(now()).toISOString();
  return site;
}

// A light look between full ones: the careers page found last time, or the homepage when there was none. Returns null when that is not enough and the whole site should be walked again.
async function lightRead(company, prior, { fetcher, now }) {
  if (!prior?.full_scan_at || now() - Date.parse(prior.full_scan_at) > FULL_SCAN_DAYS * 86400000) return null;
  if (prior.careers_url) {
    try {
      const res = await fetcher.get(prior.careers_url);
      return { pages: [{ url: res.url, finalUrl: res.finalUrl, status: res.status, html: res.text, careers: true }], errors: [], domain: null, light: true };
    } catch (err) { if (!(err instanceof FetchPolicyError)) throw err; return null; }
  }
  const site = await readSite(company.website, { fetcher, now, maxPages: 1 });
  if (!site.pages.length) return { ...site, light: true };
  const linked = links(site.pages[0].html, site.pages[0].finalUrl).some((l) => CAREERS_TEXT.test(l.text) || CAREERS_PATH.test(pathOf(l.href)));
  return linked ? null : { ...site, light: true };
}

// The bare or www host of a vendor (bamboohr.com, www.teamtailor.com): its marketing site. A company's board is on a tenant host (acme.bamboohr.com) or a path under the vendor's board host.
const isVendorHome = (host) => { const h = host.replace(/^www\./, ''); return h.split('.').length <= (/\.(?:com|co|org|net)\.[a-z]{2}$/.test(h) ? 3 : 2); };

// Careers links and links to hosted boards we do not read, from the pages read.
function surveyLinks(pages, ownDomain) {
  const careers = [];
  const others = [];
  for (const page of pages) {
    for (const l of links(page.html, page.finalUrl)) {
      const host = hostOf(l.href);
      const hit = OTHER_BOARDS.find(([re]) => re.test(host));
      if (hit?.[1] && isVendorHome(host)) continue; // "Powered by BambooHR": the vendor's own site, not a company's board
      if (hit?.[1]) { others.push({ provider: hit[1].toLowerCase().replace(/[^a-z0-9]+/g, '-'), name: hit[1], host, url: l.href.replace(/^http:/i, 'https:') }); continue; }
      if (CAREERS_TEXT.test(l.text) || CAREERS_PATH.test(pathOf(l.href))) {
        const own = host.replace(/^www\./, '').endsWith(ownDomain);
        if (own || /^(?:jobs|careers)\./.test(host)) careers.push(l.href);
      }
    }
  }
  return { careers: [...new Set(careers)], others: [...new Map(others.map((o) => [`${o.provider}`, o])).values()] };
}

const nameish = (v) => String(v ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
const namedFor = (company, token) => { const t = nameish(token); const id = nameish(String(company.id).replace(/^vc-/, '')); const name = nameish(company.name); return t.length > 2 && [id, name].some((n) => n.length > 2 && (n.includes(t) || t.includes(n))); };
// A listing that is a portfolio's or a job marketplace's, not the employer's own.
const PORTFOLIO_BOARD = /getro|consider\.com|portfolio (?:jobs|companies|careers)|jobs (?:at|across) our portfolio/i;

// Looks at one company's own website. Returns the coverage row's content, plus `verified`: the boards that were read whole (with how many jobs they list), which the caller turns into
// sources. Never throws for a site that refuses or fails: that is an outcome.
export async function discoverCompany(company, { fetcher, now = Date.now, readOptions = {}, prior = null } = {}) {
  const at = new Date(now()).toISOString();
  const row = { company_id: company.id, checked_at: at, outcome: 'no_website', review: false, careers_url: null, boards: [], source_ids: [], note: '', next_check_at: null, accessible: false, ats: null, listing: null, full_scan_at: prior?.full_scan_at ?? null };
  const done = (outcome, note) => {
    row.outcome = outcome; row.review = REVIEW_OUTCOMES.has(outcome); row.note = note;
    return row; // when it is looked at next is the rotation's business (dueForDiscovery), not a stored date
  };
  if (!company.website) return { ...done('no_website', 'The record has no website, so there is no careers page to read.'), verified: [] };

  let site = await lightRead(company, prior, { fetcher, now });
  if (!site) { site = await readCareersSite(company.website, { fetcher, now }); if (site.pages.length) row.full_scan_at = at; }
  if (site.pages.length === 0) {
    const e = site.errors[0];
    return { ...done('unreadable', `The website could not be read (${e?.code ?? 'no answer'}${e?.message ? `: ${String(e.message).slice(0, 120)}` : ''}).`), verified: [] };
  }
  const ownDomain = (site.domain?.host ?? hostOf(company.website)).replace(/^www\./, '');
  const survey = surveyLinks(site.pages, ownDomain);
  row.accessible = true;
  // The careers page actually read is the record; a link merely seen is the fallback.
  row.careers_url = [...site.pages.filter((p) => p.careers === true && !p.resolved).map((p) => p.finalUrl), ...survey.careers].sort((x, y) => Number(/career|jobs/i.test(y)) - Number(/career|jobs/i.test(x))).find((u) => u.startsWith('https://') && CAREERS_PATH.test(u.replace(/^https:\/\/[^/]+/, ''))) ?? survey.careers.find((u) => u.startsWith('https://')) ?? (site.light ? prior?.careers_url ?? null : null);

  const verified = [];
  // A venture firm's site links to its portfolio's boards too: only a board named for the firm itself is the firm's.
  const vc = isVcEmployer(company.id);
  // Workable's short links (apply.workable.com/j/<code>) name no board: following one shows whose it is.
  const short = site.pages.flatMap((p) => String(p.html).match(/https:\/\/apply\.workable\.com\/j\/[A-Za-z0-9]+/) ?? [])[0];
  if (short) {
    try {
      const res = await fetcher.get(short);
      site.pages.push({ url: res.url, finalUrl: res.finalUrl, status: res.status, html: `<a href="${res.finalUrl}">Open role</a>`, careers: true, resolved: true });
    } catch (err) { if (!(err instanceof FetchPolicyError)) throw err; }
  }
  const named = [...detectBoards(site.pages), ...detectExtra(site.pages)].filter(({ token }) => !vc || namedFor(company, token));
  for (const { provider, token } of named.slice(0, 3)) {
    const supported = SUPPORTED.includes(provider.id);
    const entry = { provider: provider.id, token, host: hostOf(provider.page(token)), url: provider.page(token), supported };
    if (!supported) {
      entry.reason = UNSUPPORTED_REASONS[provider.id] ?? 'the sync has no reader for this provider';
      row.boards.push(entry);
      continue;
    }
    try {
      const read = await readSource({ provider: provider.id, token }, { fetcher, now: now(), companyWebsite: company.website, retries: 1, ...readOptions });
      Object.assign(entry, { listed: read.seen.size, evidence_url: evidencePage(site.pages, provider, token) });
      verified.push({ ...entry, read }); // the whole read: the board is not asked again in this refresh (discoverRun.js applies it)
    } catch (err) {
      if (!(err instanceof SyncError)) throw err;
      entry.error = err.code;
      entry.message = String(err.message).slice(0, 160);
    }
    row.boards.push(entry);
  }
  // One board per provider per company (the source id is <company>-<provider>-jobs): when a page links to two of the same provider, the one whose name is the company's is kept, else the first.
  {
    const fits = (v) => (namedFor(company, v.token) ? 1 : 0);
    const best = new Map();
    for (const v of verified) { const cur = best.get(v.provider); if (!cur || fits(v) > fits(cur)) best.set(v.provider, v); }
    for (let i = verified.length - 1; i >= 0; i -= 1) {
      if (best.get(verified[i].provider) === verified[i]) continue;
      const dropped = verified.splice(i, 1)[0];
      const entry = row.boards.find((b) => b.provider === dropped.provider && b.token === dropped.token);
      if (entry) entry.note = 'a second board of the same provider on the same page: only one is approved per provider';
    }
  }
  for (const o of survey.others) if (!row.boards.some((b) => b.provider === o.provider)) row.boards.push({ provider: o.provider, token: null, host: o.host, url: o.url, supported: false, reason: `${o.name} boards are not read by the sync` });

  // No feed: read the jobs off the company's own listing page (or a hosted board that has no feed reader).
  let unread = null;
  if (!verified.length) {
    const listings = [...new Set([row.careers_url, ...site.pages.filter((p) => p.careers === true).map((p) => p.finalUrl), ...survey.others.map((o) => o.url)].filter((u) => u?.startsWith('https://')))].slice(0, 3);
    for (const url of listings) {
      const page = site.pages.find((p) => p.finalUrl === url);
      if (vc && page && PORTFOLIO_BOARD.test(page.html)) continue;
      try {
        const read = await readListing(url, { fetcher, now: now(), home: company.website, employer: company.name, first: page ? { text: page.html, finalUrl: url } : null });
        if (read.postings.length) {
          const entry = { provider: 'careerspage', token: company.id, host: hostOf(url), url, supported: true, listed: read.postings.length, evidence_url: url };
          verified.push({ ...entry, read: { ...read, attempts: 1 } });
          row.boards.push(entry);
          row.careers_url ??= url;
          row.listing = 'jobs';
          break;
        }
        if (read.noOpenings) row.listing = 'none_stated';
      } catch (err) {
        if (!(err instanceof FetchPolicyError)) throw err;
        unread = err.code;
      }
    }
    if (!verified.length && !row.listing && row.careers_url) row.listing = unread ? `unread:${unread}` : 'unclear';
  } else row.listing = verified.some((v) => v.listed > 0) ? 'jobs' : 'none_stated';
  row.ats = [...row.boards, ...survey.others].find((b) => b.provider !== 'careers_page')?.provider ?? null;

  // A light look reads one page: a job board the full look found elsewhere on the site is still there as far as we know.
  if (site.light && !verified.length && !row.boards.length && ['unsupported_provider', 'board_unreadable'].includes(prior?.outcome)) {
    Object.assign(row, { boards: prior.boards, ats: prior.ats, listing: prior.listing, careers_url: prior.careers_url });
    return { ...done(prior.outcome, prior.note), verified: [] };
  }

  if (verified.length) return { ...done('board', verified[0].provider === 'careerspage' ? `${verified[0].listed} role(s) read from the company's own page ${verified[0].url}.` : `The company's own page links to ${verified.map((v) => `${ALL_PROVIDERS.find((p) => p.id === v.provider)?.name ?? v.provider} (${v.listed} listed)`).join(', ')}.`), verified };
  const readable = row.boards.filter((b) => b.supported);
  if (row.listing === 'none_stated') return { ...done('no_openings', `Its careers page (${row.careers_url}) says there are no open roles.`), verified: [] };
  if (readable.length) return { ...done('board_unreadable', `The company's page links to ${readable.map((b) => b.provider).join(', ')}, but the feed would not answer (${readable.map((b) => b.error).join(', ')}).`), verified: [] };
  if (row.boards.length) return { ...done('unsupported_provider', `Its job board is on ${[...new Set(row.boards.map((b) => b.provider))].join(', ')}, which the sync does not read${row.boards.some((b) => b.reason) ? `: ${row.boards.find((b) => b.reason).reason}` : ''}.`), verified: [] };
  if (row.careers_url) return { ...done('careers_page_only', `It has a careers page (${row.careers_url}) but nothing on the pages read links to a job board we recognise (a board drawn by script is not visible to a plain page read).`), verified: [] };
  return { ...done('no_careers_found', 'No careers page or job-board link was found on the homepage or the pages it links to.'), verified: [] };
}

// What goes into the data for one result: the coverage row, and for each verified board a sources.json row (the company's own page links to it: that is what approves it). The
// catalogue (job_sources.json) is rebuilt from sources.json by buildCatalogue, so this does not write it.
export function applyDiscovery(work, company, result, { at }) {
  const { verified, ...row } = result;
  work.sources ??= [];
  work.job_coverage ??= [];
  const ids = [];
  for (const v of verified) {
    const id = `${company.id}-${v.provider}-jobs`;
    ids.push(id);
    const name = ALL_PROVIDERS.find((p) => p.id === v.provider)?.name ?? (v.provider === 'careerspage' ? 'careers page' : v.provider);
    const note = v.provider === 'careerspage' ? 'The company\'s own listing of its roles, read from the page itself.' : `The company's ${name} job board, which its careers page links to, read through the board's public feed.`;
    const existing = work.sources.find((s) => s.id === id);
    if (existing) { existing.retrieved_at = at; existing.url = v.url; continue; }
    work.sources.push({ id, kind: isVcEmployer(company.id) ? 'investor_website' : 'company_website', url: v.url, title: v.provider === 'careerspage' ? 'Careers page' : `${name} job board`, publisher: hostOf(company.website).replace(/^www\./, '') || company.name, retrieved_at: at, note: `${note} Linked from ${v.evidence_url ?? 'its website'}.` });
  }
  let full = { ...row, source_ids: ids };
  // A company whose board was approved earlier stays covered by it when this reading of its website finds nothing (the site was down, or draws its page by script today): the board is
  // still read every refresh, and a board that stops answering is flagged by its own state, not by this.
  const approved = (work.job_sources ?? []).filter((s) => s.company_id === company.id && s.status === 'approved' && SUPPORTED.includes(s.provider)).map((s) => s.id);
  if (full.outcome !== 'board' && approved.length) {
    full = { ...full, outcome: 'board', review: false, source_ids: approved, note: `Covered by ${approved.join(', ')} (approved from the company's own page earlier). This reading of its website: ${full.note}` };
  }
  const at0 = work.job_coverage.findIndex((r) => r.company_id === company.id);
  if (at0 === -1) work.job_coverage.push(full); else work.job_coverage[at0] = full;
  return full;
}

// A company with an approved board is covered by it, whatever its website said the last time it was looked at. Run after a pass so the ledger never says "for review" about a company whose
// board is being read. Returns how many rows it changed.
export function reconcileCoverage(work, { at }) {
  let n = 0;
  const approved = new Map();
  for (const s of work.job_sources ?? []) if (s.status === 'approved' && SUPPORTED.includes(s.provider)) approved.set(s.company_id, [...(approved.get(s.company_id) ?? []), s.id]);
  work.job_coverage ??= [];
  for (const company of employersOf(work)) {
    const ids = approved.get(company.id);
    if (!ids) continue;
    const row = work.job_coverage.find((r) => r.company_id === company.id);
    if (row?.outcome === 'board' && ids.every((id) => row.source_ids.includes(id))) continue;
    const note = row ? `Covered by ${ids.join(', ')} (approved from the company's own page). Last reading of its website: ${row.note}` : `Covered by ${ids.join(', ')} (approved from the company's own page).`;
    const next = { company_id: company.id, checked_at: row?.checked_at ?? at, outcome: 'board', review: false, careers_url: row?.careers_url ?? null, boards: row?.boards ?? [], source_ids: ids, note, next_check_at: null };
    if (row) Object.assign(row, next); else work.job_coverage.push(next);
    n += 1;
  }
  return n;
}

// Everyone whose careers page is looked for: the directory's companies, and the venture firms (vc-<investor id>) it lists.
export const employersOf = (ds) => [...ds.companies, ...[...employerMap({ investors: ds.investors }).values()].filter((e) => e.website)];

// Who is looked at in this refresh. `isInactive` is the catalogue's own rule (a closed company is not looked at).
//   - a company never looked at, and every company without a board we read: every refresh, unless it was looked at in the last six hours (a second run in the same half day asks nothing);
//   - a company with an approved board: not again, unless that board has failed three times in a row (then its page is read again to see whether the link moved).
// `force` takes every eligible company. The never-looked-at come first, then the longest ago.
export function dueForDiscovery(ds, { now, limit, force = false, isInactive }) {
  const byCompany = new Map((ds.job_coverage ?? []).map((r) => [r.company_id, r]));
  const failing = new Set();
  const state = new Map((ds.job_sync_state ?? []).map((r) => [r.source_id, r]));
  const approved = new Map();
  for (const s of ds.job_sources ?? []) if (s.status === 'approved' && SUPPORTED.includes(s.provider)) approved.set(s.company_id, [...(approved.get(s.company_id) ?? []), s.id]);
  for (const [company, ids] of approved) if (ids.every((id) => (state.get(id)?.consecutive_failures ?? 0) >= 3)) failing.add(company);
  const all = employersOf(ds);
  const eligible = all.filter((c) => !isInactive(c));
  const due = eligible.filter((c) => {
    if (force) return true;
    const r = byCompany.get(c.id);
    if (!r) return true; // never looked at: now
    if (approved.has(c.id) && !failing.has(c.id)) return false;
    // A job network said the company is hiring (network.js) after it was last looked at: look now.
    if (r.hiring_hint_at && (!r.checked_at || Date.parse(r.hiring_hint_at) > Date.parse(r.checked_at))) return true;
    return !r.checked_at || now - Date.parse(r.checked_at) > 6 * 3600000;
  });
  due.sort((a, b) => Number(Boolean(byCompany.get(a.id))) - Number(Boolean(byCompany.get(b.id))) || (Date.parse(byCompany.get(a.id)?.checked_at ?? 0) - Date.parse(byCompany.get(b.id)?.checked_at ?? 0)) || a.id.localeCompare(b.id));
  return { eligible: eligible.length, ineligible: all.length - eligible.length, due: due.length, planned: due.slice(0, limit) };
}
