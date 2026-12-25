// Reading roles off a company's own page (src/jobsync/pageJobs.js): what becomes a role, what never does, and that a read is whole or it throws. No network: a scripted fetcher.
import { describe, it, expect } from 'vitest';
import { readListing, readJobPage, looksLikeRoleTitle, inlineRoles } from '../src/jobsync/pageJobs.js';
import { FetchPolicyError } from '../src/discovery/http.js';
import { discoverCompany } from '../src/jobsync/discover.js';
import { coverageReport, coverageCsv } from '../src/jobsync/coverageReport.js';

const NOW = Date.parse('2026-12-25T00:00:00Z');
const LIST = 'https://acme.com.au/careers';
const page = (body) => `<html><head><title>Acme</title></head><body>${body}</body></html>`;
const roleHtml = (title, extra = '') => page(`<main><h1>${title}</h1><p>Location: Melbourne. Full-time. About the role: you will build the product with the team.</p><a href="#">Apply now</a>${extra}</main>`);

function fetcherFor(routes) {
  const calls = [];
  return {
    calls,
    async get(url) {
      calls.push(url);
      const hit = routes[url];
      if (hit === undefined) throw new FetchPolicyError('http_error', 'HTTP 404', url);
      if (hit instanceof Error) throw hit;
      return { url, finalUrl: url, status: 200, text: hit };
    },
  };
}
const read = (routes, extra = {}) => readListing(LIST, { fetcher: fetcherFor(routes), now: NOW, home: 'https://acme.com.au', employer: 'Acme', ...extra });

describe('what is a role title', () => {
  it('reads roles, and not the other things a careers page links to', () => {
    for (const t of ['Senior Software Engineer', 'Account Executive', 'Graduate Analyst', 'Head of Marketing']) expect(looksLikeRoleTitle(t)).toBe(true);
    for (const t of ['Meet the team', 'Life at Acme', 'Our engineering blog?', 'Why work here', 'Sales solutions']) expect(looksLikeRoleTitle(t)).toBe(false);
  });
});

describe('reading a listing page', () => {
  it('stores a linked role only when its own page is headed as a role and says how to apply, with what that page states and nothing more', async () => {
    const r = await read({
      [LIST]: page('<a href="/careers/senior-engineer">Senior Engineer</a><a href="/careers/culture-manager">Culture Manager</a><a href="/blog/how-our-engineer-works">How our engineer works</a><a href="https://linkedin.com/jobs/1">Sales Manager</a>'),
      'https://acme.com.au/careers/senior-engineer': roleHtml('Senior Engineer'),
      'https://acme.com.au/careers/culture-manager': page('<h1>Culture Manager</h1><p>A story about how we manage culture.</p>'),
    });
    expect(r.postings.map((p) => [p.title, p.labels, p.employment, p.posted_at, p.apply_url])).toEqual([['Senior Engineer', ['Melbourne, Australia'], 'Full-time', null, 'https://acme.com.au/careers/senior-engineer']]);
    expect(r.postings[0].excerpt).toMatch(/you will build the product/);
  });

  it('takes structured data as the company\'s statement, leaves out an expired posting and one naming another employer', async () => {
    const ld = (title, extra) => `<script type="application/ld+json">${JSON.stringify({ '@type': 'JobPosting', title, jobLocation: { address: { addressLocality: 'Sydney', addressCountry: 'AU' } }, ...extra })}</script>`;
    const r = await read({ [LIST]: page(ld('Data Analyst', { hiringOrganization: { name: 'Acme Pty Ltd' } }) + ld('Old Analyst', { validThrough: '2026-01-01' }) + ld('Other Analyst', { hiringOrganization: { name: 'Somebody Else' } })) });
    expect(r.postings.map((p) => [p.title, p.labels])).toEqual([['Data Analyst', ['Sydney, Australia']]]);
  });

  it('reads roles written out on the page itself, but not a team page\'s names and titles', () => {
    const ad = 'About the role: you will lead our work with customers across the country, full-time in our office. Requirements: experience in the field and a love of the work. Send your CV to us.';
    expect(inlineRoles(page(`<h2>Account Manager</h2><p>${ad}</p>`)).map((j) => j.title)).toEqual(['Account Manager']);
    expect(inlineRoles(page('<h3>Sam, Software Engineer</h3><p>Sam joined in 2020.</p><a href="#">Apply now</a>'))).toEqual([]);
  });

  it('says no openings only when the page says so', async () => {
    expect((await read({ [LIST]: page('<p>There are no open roles right now.</p>') })).noOpenings).toBe(true);
    expect((await read({ [LIST]: page('<p>We love our team.</p>') })).noOpenings).toBe(false);
  });

  it('is not whole when a role\'s page fails, so nothing can be closed on it', async () => {
    await expect(read({ [LIST]: page('<a href="/careers/engineer">Engineer</a>'), 'https://acme.com.au/careers/engineer': new FetchPolicyError('timeout', 'slow', 'x') })).rejects.toThrow('slow');
  });

  it('asks for a held role the listing no longer links to before letting it go', async () => {
    const held = 'https://acme.com.au/careers/engineer';
    const still = await read({ [LIST]: page('<p>Jobs</p>'), [held]: roleHtml('Engineer') }, { known: [held] });
    expect(still.postings.map((p) => p.apply_url)).toEqual([held]);
    const gone = await read({ [LIST]: page('<p>Jobs</p>') }, { known: [held] });
    expect(gone.postings).toEqual([]);
    expect(readJobPage(roleHtml('Engineer', '<p>This position has been filled.</p>'), held, { now: NOW })).toBeNull();
  });
});

describe('a light look between full ones', () => {
  const company = { id: 'acme', name: 'Acme', website: 'https://acme.com.au' };
  const prior = { full_scan_at: '2026-12-24T00:00:00.000Z', careers_url: LIST, outcome: 'unsupported_provider', note: 'on SmartRecruiters', boards: [{ provider: 'smartrecruiters', supported: false }], ats: 'smartrecruiters', listing: 'unclear' };
  it('asks only for the careers page, and keeps what the full look found elsewhere on the site', async () => {
    const fetcher = fetcherFor({ [LIST]: page('<p>Come and work with us.</p>') });
    const r = await discoverCompany(company, { fetcher, now: () => NOW, prior });
    expect([...new Set(fetcher.calls)]).toEqual([LIST]);
    expect(r).toMatchObject({ outcome: 'unsupported_provider', ats: 'smartrecruiters', full_scan_at: prior.full_scan_at });
  });
});

describe('the coverage report', () => {
  const ds = {
    companies: [{ id: 'a', name: 'A', website: 'https://a.com.au' }, { id: 'b', name: '=B', website: '' }, { id: 'c', name: 'C', website: 'https://c.com.au' }],
    investors: [{ id: 'vc', name: 'VC', website: '' }],
    job_coverage: [{ company_id: 'c', checked_at: '2026-12-24T00:00:00.000Z', outcome: 'careers_page_only', careers_url: 'https://c.com.au/careers', boards: [], note: '' }],
    job_sources: [{ id: 'a-lever-jobs', company_id: 'a', provider: 'lever', status: 'approved' }],
    job_sync_state: [{ source_id: 'a-lever-jobs', consecutive_failures: 0, last_success_at: '2026-12-24T00:00:00.000Z', last_attempt_at: '2026-12-24T00:00:00.000Z', last_counts: { listed: 2 } }],
    jobs: [{ company_id: 'a', status: 'open' }],
    job_health: [],
  };
  it('has a row for every company and firm, each with a status, and leaves none out', () => {
    const r = coverageReport(ds, { now: NOW });
    expect(r.rows.map((x) => [x.id, x.status, x.active_jobs])).toEqual([['b', 'no_website', 0], ['a', 'hiring', 1], ['c', 'unreadable_list', 0], ['vc-vc', 'no_website', 0]].sort((x, y) => r.rows.findIndex((z) => z.id === x[0]) - r.rows.findIndex((z) => z.id === y[0])));
    expect(r.summary).toMatchObject({ total: 4, companies: 3, investors: 1, active_jobs: 1, with_open_roles: 1 });
  });
  it('writes a CSV that a spreadsheet will not run', () => {
    expect(coverageCsv(coverageReport(ds, { now: NOW }))).toContain("'=B,company");
  });
});
