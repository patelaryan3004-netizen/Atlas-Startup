// How completely the hiring desk watches the directory: one row for EVERY company and venture firm, with what was found, and the totals. Pure: rows in, the report out. Read by the
// Command Center (admin) and by `jobsync coverage`. Nothing here is fetched.
import { employerMap } from './employers.js';
import { SUPPORTED } from './providers.js';

export const STATUSES = {
  hiring: 'Monitored: open roles',
  no_openings: 'Monitored: no current openings',
  no_au_openings: 'Monitored: roles listed, none stated as in Australia',
  check_failing: 'Monitored: last check failed',
  unsupported_ats: 'Needs attention: job board we cannot read',
  unreadable_list: 'Needs attention: careers page found, roles not readable',
  no_careers_page: 'No careers page found',
  unreachable: 'Website could not be checked',
  no_website: 'No website on record',
  not_checked: 'Not checked yet',
  closed_company: 'Company has closed',
};
export const NEEDS_ATTENTION = ['check_failing', 'unsupported_ats', 'unreadable_list', 'unreachable', 'no_website', 'not_checked'];
const PROVIDER_LABELS = { careerspage: 'Own careers page', greenhouse: 'Greenhouse', lever: 'Lever', workable: 'Workable', ashby: 'Ashby', recruitee: 'Recruitee', smartrecruiters: 'SmartRecruiters', breezy: 'Breezy', pinpoint: 'Pinpoint', bamboohr: 'BambooHR', teamtailor: 'Teamtailor', rippling: 'Rippling', workday: 'Workday' };
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return ''; } };
const latest = (list) => list.filter(Boolean).sort().at(-1) ?? null;

export function coverageReport(ds, { now = Date.now() } = {}) {
  const employers = [...employerMap(ds).values()];
  const defunct = new Set((ds.companies ?? []).filter((c) => c.company_status === 'defunct' || c.maturity === 'Collapsed').map((c) => c.id));
  const ledger = new Map((ds.job_coverage ?? []).map((r) => [r.company_id, r]));
  const state = new Map((ds.job_sync_state ?? []).map((r) => [r.source_id, r]));
  const bySource = new Map();
  for (const s of ds.job_sources ?? []) if (s.status === 'approved') bySource.set(s.company_id, [...(bySource.get(s.company_id) ?? []), s]);
  const openRoles = new Map();
  for (const j of ds.jobs ?? []) if (j.status === 'open') openRoles.set(j.company_id, (openRoles.get(j.company_id) ?? 0) + 1);

  const rows = employers.map((e) => {
    const c = ledger.get(e.id);
    const sources = bySource.get(e.id) ?? [];
    const read = sources.filter((s) => SUPPORTED.includes(s.provider));
    const states = read.map((s) => state.get(s.id)).filter(Boolean);
    const active = openRoles.get(e.id) ?? 0;
    const listed = states.reduce((n, s) => n + (s.last_counts?.listed ?? 0), 0);
    const ats = [...new Set([...sources.map((s) => s.provider), ...(c?.boards ?? []).map((b) => b.provider)])];
    let status;
    if (defunct.has(e.id)) status = 'closed_company';
    else if (read.length) status = states.length && states.every((s) => s.consecutive_failures > 0) ? 'check_failing' : active ? 'hiring' : listed ? 'no_au_openings' : 'no_openings';
    else if (!e.website) status = 'no_website';
    else if (!c) status = 'not_checked';
    else status = { unreadable: 'unreachable', no_openings: 'no_openings', unsupported_provider: 'unsupported_ats', board_unreadable: 'unsupported_ats', careers_page_only: 'unreadable_list', no_careers_found: 'no_careers_page', no_website: 'no_website', board: 'unreadable_list' }[c.outcome] ?? 'not_checked';
    const careers = c?.careers_url ?? read.find((s) => s.provider === 'careerspage')?.board_url ?? read[0]?.board_url ?? null;
    return {
      id: e.id, company: e.name, kind: e.kind, website: e.website || null, domain: hostOf(e.website) || null, careers_url: careers,
      ats: ats.map((p) => PROVIDER_LABELS[p] ?? p).join(', ') || null, active_jobs: active,
      accessible: c ? c.accessible ?? !['unreadable', 'no_website'].includes(c.outcome) : null,
      last_checked: latest([c?.checked_at, ...states.map((s) => s.last_attempt_at)]), last_success: latest([...states.map((s) => s.last_success_at), c && !['unreadable', 'no_website'].includes(c.outcome) ? c.checked_at : null]),
      status, status_label: STATUSES[status], note: c?.note ?? '',
    };
  }).sort((a, b) => a.company.localeCompare(b.company));

  const count = (fn) => rows.filter(fn).length;
  const health = ds.job_health ?? [];
  const since = health.at(-2)?.at ?? new Date(now - 86400000).toISOString();
  const by_status = Object.fromEntries(Object.keys(STATUSES).map((k) => [k, count((r) => r.status === k)]).filter(([, n]) => n));
  return {
    summary: {
      total: rows.length, companies: count((r) => r.kind === 'company'), investors: count((r) => r.kind === 'investor'),
      checked: count((r) => r.last_checked), with_careers_page: count((r) => r.careers_url), with_ats: count((r) => r.ats && r.ats !== PROVIDER_LABELS.careerspage),
      with_open_roles: count((r) => r.active_jobs > 0), no_openings: count((r) => r.status === 'no_openings' || r.status === 'no_au_openings'),
      not_checkable: count((r) => ['unreachable', 'no_website', 'not_checked'].includes(r.status)), needs_attention: count((r) => NEEDS_ATTENTION.includes(r.status)),
      active_jobs: rows.reduce((n, r) => n + r.active_jobs, 0),
      new_jobs: (ds.jobs ?? []).filter((j) => j.status === 'open' && (j.first_seen_at ?? '') >= since).length,
      closed_jobs: (ds.jobs ?? []).filter((j) => ['closed', 'archived'].includes(j.status)).length,
      last_refresh: health.at(-1)?.at ?? null, since, by_status,
    },
    statuses: STATUSES,
    rows,
  };
}

// A cell that starts like a formula is quoted as text, so a spreadsheet never runs it.
const cell = (v) => { let s = v == null ? '' : String(v); if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
export const coverageCsv = (report) => [
  ['Company', 'Type', 'Website', 'Careers URL', 'ATS', 'Active Jobs', 'Last Checked', 'Status', 'Note'],
  ...report.rows.map((r) => [r.company, r.kind, r.website, r.careers_url, r.ats, r.active_jobs, r.last_checked, r.status_label, r.note]),
].map((row) => row.map(cell).join(',')).join('\r\n');
