// The Command Center's actions and reads, with no HTTP in them: a person (name and role) and what they ask.
//
// Every change is ONE transaction (store.js): it checks the person may do it, makes the change on a fresh copy
// of the data, and writes the change and its audit row together, or neither. So an action that is refused, or
// fails a check, leaves no trace; and an action that happened always has its record. One action, one audit row.
//
// The person is whoever the sign-in said they are. Nothing here reads who did it from the request body.
//
// Candidates are staging data and never public; what reaches a company (merge, publish, a settled conflict, an
// applied suggestion) is the admin's, and the role check is made here, not only in a route.
import { transact, snapshot, DataLockError, DataChangedError, DataValidationError } from '../models/store.js';
import { diffChanges } from '../models/auditTrail.js';
import { auditDataset } from '../models/audit.js';
import { seedFromAudit, enqueueTask, enqueueForApproved, enqueueForPublished, requeueTask, cancelTask, WANTABLE, PRIORITY } from '../models/enrichmentQueue.js';
import { approveCandidate, rejectCandidate, reopenCandidate, markDistinct, mergeCandidate, editCandidate, EDITABLE } from '../discovery/review.js';
import { publishCandidate } from '../discovery/publish.js';
import { createFetcher, DEFAULT_USER_AGENT } from '../discovery/http.js';
import { runQueue } from '../enrichment/worker.js';
import { MODES } from '../enrichment/policy.js';
import { confirmLocation, unconfirmLocation } from '../enrichment/fill.js';
import { createGeocoder, geocodeCached, mergeCache, decide, questionFor } from '../geo/geocode.js';
import { LOCATION_SOURCES, PUBLISHED_AS, isOfficialSource } from '../models/location.js';
import { locationFilterCodes } from '../models/locationAudit.js';
import { resolveConflict, applySuggestion, dismissSuggestion, reasonOf } from './decisions.js';
import { buildOverview, listCandidates, candidateDetail, searchCompanies, missingData, companyDuplicates, listConflicts, listSuggestions, queuePanel, importsPanel, schedulerPanel, auditPage, locationsPanel, listInvestors, investorDetail } from './overview.js';
import {
  approveInvestor, rejectInvestor, reopenInvestor, flagInvestor, publishInvestor, unpublishInvestor, editInvestor, markInactive, mergeInvestors,
  addInvestment, rejectInvestment, resolveInvestorConflict, approvePerson, rejectPerson, publishPerson, unpublishPerson, investorOf,
} from '../models/investorActions.js';
import { INVESTOR_ISSUES } from '../models/investorReview.js';
import { requireRole } from './roles.js';
import { createJobRunner } from './jobs.js';
import { coverageReport } from '../jobsync/coverageReport.js';
import { HttpError, BadRequestError, NotFoundError, ConflictError } from './errors.js';

const ID_RE = /^[a-z0-9][a-z0-9-]{0,119}$/;
const idOf = (v, what = 'id') => { if (typeof v !== 'string' || !ID_RE.test(v)) throw new BadRequestError(`${what} is not valid`); return v; };
const text = (v, { max = 500, required = false, what = 'text' } = {}) => {
  if (v == null || v === '') { if (required) throw new BadRequestError(`${what} is required`); return null; }
  if (typeof v !== 'string') throw new BadRequestError(`${what} must be text`);
  const s = v.replace(/\s+/g, ' ').trim();
  if (required && !s) throw new BadRequestError(`${what} is required`);
  if (s.length > max) throw new BadRequestError(`${what} is longer than ${max} characters`);
  return s || null;
};
const object = (v, what) => { if (!v || typeof v !== 'object' || Array.isArray(v)) throw new BadRequestError(`${what} must be an object`); return v; };
const plural = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

// A place a person confirms, as the form sends it: a city (or only a state), an address and/or suburb, coordinates
// when it is a point, and optionally how precise it is (otherwise worked out from what is given).
function locationFromBody(l) {
  const num = (v, what) => { if (v == null || v === '') return null; const n = Number(v); if (!Number.isFinite(n)) throw new BadRequestError(`${what} must be a number`); return n; };
  const lat = num(l.lat, 'the latitude');
  const lng = num(l.lng, 'the longitude');
  if ((lat == null) !== (lng == null)) throw new BadRequestError('give both a latitude and a longitude, or neither');
  const precision = l.precision == null || l.precision === '' ? null : String(l.precision).toUpperCase();
  if (precision != null && !['EXACT', 'SUBURB', 'CITY', 'STATE'].includes(precision)) throw new BadRequestError('precision must be EXACT, SUBURB, CITY or STATE');
  const state = text(l.state, { max: 3, what: 'the state' });
  if (precision !== 'STATE' && !text(l.city, { max: 80 })) throw new BadRequestError('the city is required');
  return {
    city: text(l.city, { max: 80, what: 'the city' }) ?? undefined, address: text(l.address, { max: 200 }) ?? undefined, suburb: text(l.suburb, { max: 80 }) ?? undefined,
    state: state ?? undefined, postcode: text(l.postcode, { max: 4 }) ?? undefined, lat, lng, precision,
  };
}

// The page a person says states a claim, as the form sends it: its address, what kind of page it is, and what it says.
const PAGE_KINDS = ['investor_website', 'investor_document', 'investor_post', 'press', 'company_website', 'accelerator_profile'];
function pageFromBody(p) {
  if (p == null) return null;
  const s = object(p, 'the source');
  if (s.kind != null && s.kind !== '' && !PAGE_KINDS.includes(s.kind)) throw new BadRequestError(`the kind of page must be one of ${PAGE_KINDS.join(', ')}`);
  return { url: text(s.url, { max: 500, what: 'the page' }), kind: s.kind || 'investor_website', title: text(s.title, { max: 200, what: 'the page title' }), quote: text(s.quote, { max: 600, what: 'what the page says' }) };
}

// A refusal the person should read (a rule said no) is a 400; something that is our bug is left to surface as a 500.
function translate(err) {
  if (err instanceof HttpError) return err;
  if (err instanceof DataValidationError) return new HttpError(422, err.message);
  if (err instanceof DataLockError) return new HttpError(503, 'the data files are busy: try again in a moment');
  if (err instanceof DataChangedError) return new ConflictError(err.message);
  if (err instanceof TypeError || err instanceof ReferenceError || err instanceof RangeError || err instanceof SyntaxError) return err;
  return new BadRequestError(err.message);
}

export function createAdminService({ dir, now = Date.now, fetcherFactory = () => createFetcher({ userAgent: DEFAULT_USER_AGENT }), geocoderFactory = () => createGeocoder({ now }) }) {
  const jobs = createJobRunner({ now });
  const read = async (actor, fn) => { requireRole(actor, 'read'); const { ds } = await snapshot(dir, { now }); return fn(ds); };
  // One geocoder for the life of the server, so the pause between its requests holds however many lookups a person makes.
  let geocoder = null;
  const theGeocoder = () => (geocoder ??= geocoderFactory());

  // The one way anything changes: permission, then a transaction that writes the change with its audit row.
  async function write(actor, permission, mutate) {
    requireRole(actor, permission);
    try {
      const out = await transact(dir, (work, ctx) => mutate(work, ctx), { now });
      return { ...(out.result ?? {}), audit_at: out.at };
    } catch (err) { throw translate(err); }
  }
  const entry = (actor, action, target, summary, extra = {}) => ({ actor: { name: actor.name, role: actor.role }, via: 'admin-ui', action, target, summary, ...extra });
  const candidateOf = (work, id) => work.candidates.find((c) => c.id === id) ?? (() => { throw new NotFoundError(`no candidate "${id}"`); })();

  const WITH_EVIDENCE_FIELDS = (c) => ({ sector: c.evidence.filter((e) => e.field === 'sector').at(-1)?.value ?? null, stage: c.evidence.filter((e) => e.field === 'stage' && e.source?.kind === 'user_supplied').at(-1)?.value ?? null });

  return {
    jobs,

    // ---------- reads ----------
    overview: (actor) => read(actor, (ds) => buildOverview(ds, now())),
    candidates: (actor, filters) => read(actor, (ds) => listCandidates(ds, now(), filters)),
    candidate: (actor, id) => read(actor, (ds) => candidateDetail(ds, idOf(id)) ?? (() => { throw new NotFoundError(`no candidate "${id}"`); })()),
    companies: (actor, q) => read(actor, (ds) => searchCompanies(ds, q)),
    missing: (actor, page = {}) => read(actor, (ds) => missingData(ds, now(), page)),
    locations: (actor, { filter = '', ...page } = {}) => read(actor, (ds) => {
      if (filter && !locationFilterCodes(filter)) throw new BadRequestError(`"${filter}" is not a kind of location problem`);
      return locationsPanel(ds, now(), { filter, ...page });
    }),
    investors: (actor, filters = {}) => read(actor, (ds) => {
      if (filters.issue && !INVESTOR_ISSUES[filters.issue]) throw new BadRequestError(`"${filters.issue}" is not a kind of investor problem`);
      return listInvestors(ds, now(), filters);
    }),
    investor: (actor, id) => read(actor, (ds) => investorDetail(ds, idOf(id), now()) ?? (() => { throw new NotFoundError(`no investor "${id}"`); })()),
    duplicates: (actor, page = {}) => read(actor, (ds) => companyDuplicates(ds, page)),
    conflicts: (actor, page = {}) => read(actor, (ds) => listConflicts(ds, page)),
    suggestions: (actor, page = {}) => read(actor, (ds) => listSuggestions(ds, page)),
    queue: (actor) => read(actor, (ds) => queuePanel(ds, now())),
    imports: (actor) => read(actor, (ds) => importsPanel(ds)),
    hiringCoverage: (actor) => read(actor, (ds) => coverageReport(ds, { now: now() })),
    scheduler: (actor) => read(actor, (ds) => schedulerPanel(ds, now())),
    audit: (actor, filters) => read(actor, (ds) => auditPage(ds, filters)),
    job: (actor) => { requireRole(actor, 'read'); return jobs.current(); },

    // ---------- candidates ----------
    approve: (actor, id, body = {}) => write(actor, 'candidate.approve', (work, { at }) => {
      const note = text(body.note, { what: 'the note' });
      const c = approveCandidate(work, idOf(id), { by: actor.name, note, at });
      const queued = enqueueForApproved(work, c, { by: actor.name, at });
      return { result: { id: c.id, status: c.status, website_queued: Boolean(queued) }, audit: [entry(actor, 'candidate.approve', { type: 'candidate', id: c.id }, `Approved ${c.name}${queued ? '; its website is queued for reading' : ''}`, { reason: note, changes: [{ field: 'status', from: 'needs_review', to: 'approved' }] })] };
    }),

    reject: (actor, id, body = {}) => write(actor, 'candidate.reject', (work, { at }) => {
      const reason = reasonOf(body.reason);
      const before = candidateOf(work, idOf(id)).status;
      const c = rejectCandidate(work, id, { by: actor.name, reason, at });
      return { result: { id: c.id, status: c.status }, audit: [entry(actor, 'candidate.reject', { type: 'candidate', id: c.id }, `Rejected ${c.name}`, { reason, changes: [{ field: 'status', from: before, to: 'rejected' }] })] };
    }),

    reopen: (actor, id) => write(actor, 'candidate.reopen', (work, { at }) => {
      const before = candidateOf(work, idOf(id)).status;
      const c = reopenCandidate(work, id, { by: actor.name, at });
      return { result: { id: c.id, status: c.status }, audit: [entry(actor, 'candidate.reopen', { type: 'candidate', id: c.id }, `Reopened ${c.name} for review`, { changes: [{ field: 'status', from: before, to: c.status }] })] };
    }),

    edit: (actor, id, body = {}) => write(actor, 'candidate.edit', (work, { at }) => {
      const patch = object(body.patch, 'patch');
      const before = structuredClone(candidateOf(work, idOf(id)));
      const c = editCandidate(work, id, patch, { by: actor.name, at, keepOldName: body.keepOldName !== false });
      const changes = [...diffChanges(before, c, EDITABLE.filter((f) => !['sector', 'stage'].includes(f))), ...diffChanges(WITH_EVIDENCE_FIELDS(before), WITH_EVIDENCE_FIELDS(c), ['sector', 'stage'])];
      const moved = c.status !== before.status ? ` (now ${c.status})` : '';
      return { result: { id: c.id, status: c.status, resolution: c.resolution }, audit: [entry(actor, 'candidate.edit', { type: 'candidate', id: c.id }, `Edited ${c.name}: ${changes.map((x) => x.field).join(', ')}${moved}`, { reason: text(body.reason, { what: 'the reason' }), changes })] };
    }),

    note: (actor, id, body = {}) => write(actor, 'candidate.note', (work, { at }) => {
      const textOf = text(body.text, { required: true, max: 500, what: 'the note' });
      const c = candidateOf(work, idOf(id));
      c.notes = [...c.notes, { at, by: actor.name, text: textOf }];
      return { result: { id: c.id, notes: c.notes.length }, audit: [entry(actor, 'candidate.note', { type: 'candidate', id: c.id }, `Added a note to ${c.name}`, { reason: textOf })] };
    }),

    distinct: (actor, id, body = {}) => write(actor, 'candidate.distinct', (work, { at }) => {
      const from = idOf(body.from, 'the company');
      const note = text(body.note, { what: 'the note' });
      const c = markDistinct(work, idOf(id), from, { by: actor.name, at, note });
      return { result: { id: c.id, resolution: c.resolution, matches: c.matches.length }, audit: [entry(actor, 'candidate.distinct', { type: 'candidate', id: c.id }, `Confirmed ${c.name} is not ${from}`, { reason: note })] };
    }),

    merge: (actor, id, body = {}) => write(actor, 'candidate.merge', (work, { at }) => {
      const into = idOf(body.into, 'the company');
      const name = candidateOf(work, idOf(id)).name;
      const s = mergeCandidate(work, id, into, { by: actor.name, at });
      const changes = s.filled.map((f) => ({ field: f.split(':')[0], from: null, to: f.slice(f.indexOf(':') + 2) }));
      return { result: { id, company_id: s.company_id, evidence: s.evidence, filled: s.filled, held: s.held }, audit: [entry(actor, 'candidate.merge', { type: 'candidate', id }, `Merged ${name} into ${s.company_id}: ${s.evidence} evidence${s.filled.length ? `, filled ${s.filled.map((f) => f.split(':')[0]).join(', ')}` : ''}`, { changes })] };
    }),

    publish: (actor, id, body = {}) => write(actor, 'candidate.publish', (work, { at }) => {
      const location = body.location ? locationFromBody(object(body.location, 'location')) : null;
      const { company } = publishCandidate(work, idOf(id), { by: actor.name, at, location });
      const queued = enqueueForPublished(work, company, { by: actor.name, at });
      const precision = company.location_precision ?? (company.verified ? 'EXACT' : 'UNKNOWN');
      return { result: { id, company_id: company.id, on_map: precision === 'EXACT' || precision === 'SUBURB', precision, enrichment_queued: Boolean(queued) }, audit: [entry(actor, 'candidate.publish', { type: 'candidate', id }, `Published ${company.name} as ${company.id} (${PUBLISHED_AS[precision]})${queued ? '; queued for enrichment' : ''}`, { changes: [{ field: 'status', from: 'approved', to: 'published' }] })] };
    }),

    // ---------- evidence ----------
    resolveConflict: (actor, body = {}) => write(actor, 'conflict.resolve', (work, { at }) => {
      const r = resolveConflict(work, object(body, 'the request'), { by: actor.name, at });
      const field = body.field;
      return {
        result: { company_id: r.company.id, field, winner: r.winner, turned_down: r.turnedDown.length },
        audit: [entry(actor, 'conflict.resolve', { type: 'company', id: r.company.id }, `Settled ${r.company.name}'s ${field}: ${JSON.stringify(r.winner)} is right${r.turnedDown.length ? `; turned down ${r.turnedDown.length} claim(s)` : ''}`, { reason: r.reason, changes: r.changes })],
      };
    }),

    applySuggestion: (actor, body = {}) => write(actor, 'suggestion.apply', (work, { at }) => {
      const r = applySuggestion(work, object(body, 'the request'), { by: actor.name, at });
      return { result: { company_id: r.company.id, field: body.field, changes: r.changes }, audit: [entry(actor, 'suggestion.apply', { type: 'company', id: r.company.id }, `Applied ${body.field} to ${r.company.name}: ${JSON.stringify(body.value)}`, { changes: r.changes })] };
    }),

    dismissSuggestion: (actor, body = {}) => write(actor, 'suggestion.dismiss', (work, { at }) => {
      const r = dismissSuggestion(work, object(body, 'the request'), { by: actor.name, at });
      return { result: { company_id: r.company.id, field: body.field, rejected: r.evidence_ids.length }, audit: [entry(actor, 'suggestion.dismiss', { type: 'company', id: r.company.id }, `Turned down ${body.field} ${JSON.stringify(body.value)} for ${r.company.name}`, { reason: r.reason })] };
    }),

    // ---------- where a company is ----------
    // What the geocoder says about an address a person is looking at, before they save it: where it puts it, how exactly,
    // and whether that agrees with the address (and with the point on file, if the company has one). Changes no company.
    // The answer is kept (geocode_cache), so the same address is never asked of the geocoder twice.
    async lookupLocation(actor, body = {}) {
      requireRole(actor, 'location.lookup');
      const l = object(body, 'the request');
      const precision = l.precision == null || l.precision === '' ? null : String(l.precision).toUpperCase();
      const asked = {
        address: text(l.address, { max: 200, what: 'the address' }), suburb: text(l.suburb, { max: 80, what: 'the suburb' }), city: text(l.city, { max: 80, what: 'the city' }),
        state: text(l.state, { max: 3, what: 'the state' }), postcode: text(l.postcode, { max: 4, what: 'the postcode' }), location_precision: precision,
      };
      const question = questionFor(asked);
      if (!question || question.kind === 'city') throw new BadRequestError('give a street address, or a suburb, to look up: a city alone is not a place to look for');
      const { ds } = await snapshot(dir, { now });
      const company = l.company_id ? ds.companies.find((c) => c.id === idOf(l.company_id, 'the company')) : null;
      if (l.company_id && !company) throw new NotFoundError(`no company "${l.company_id}"`);
      const rows = structuredClone(ds.geocode_cache ?? []);
      const { row, fromCache } = await geocodeCached(theGeocoder(), rows, question.query, now());
      if (!fromCache && row.status !== 'error') {
        await write(actor, 'location.lookup', (work) => {
          work.geocode_cache = mergeCache(work.geocode_cache ?? [], rows);
          return { audit: [entry(actor, 'location.geocode', { type: 'system', id: 'geocoder' }, 'Asked the geocoder about 1 address')] };
        });
      }
      // Judged as the record would be: the point on file (if any) is what the answer is compared with.
      const verdict = decide({ ...asked, lat: company?.lat ?? null, lng: company?.lng ?? null, location_verified_at: company?.location_verified_at ?? null }, question, row);
      return {
        query: question.query, kind: question.kind, status: row.status, quality: row.quality ?? null, from_cache: fromCache, error: row.error ?? null,
        found: row.result ? { lat: row.result.lat, lng: row.result.lng, display_name: row.result.display_name ?? null } : null,
        verdict: verdict.action, reason: verdict.reason ?? null, away: verdict.away ?? null,
      };
    },

    // A person says where a company is. How exactly they know it (precision) decides what is kept: a point for an exact
    // office or a suburb, none for a city or a state; `unknown` takes the company off the map. A source that states the
    // address is named (a company's own page needs its link); LinkedIn and the like are refused as places for a person.
    setLocation: (actor, id, body = {}) => write(actor, 'location.set', (work, { at }) => {
      const company = work.companies.find((c) => c.id === idOf(id, 'the company'));
      if (!company) throw new NotFoundError(`no company "${id}"`);
      const reason = text(body.reason, { required: true, max: 300, what: 'the reason' });
      const l = object(body.location, 'the location');
      let changes;
      if (String(l.precision ?? '').toUpperCase() === 'UNKNOWN') changes = unconfirmLocation(company);
      else {
        const source = body.source == null || body.source === '' ? 'manual' : String(body.source);
        if (!LOCATION_SOURCES.includes(source) || source === 'directory_record') throw new BadRequestError(`the source must be one of ${LOCATION_SOURCES.filter((s) => s !== 'directory_record').join(', ')}`);
        const sourceUrl = text(body.source_url, { max: 500, what: 'the page' });
        if (isOfficialSource(source) && !sourceUrl) throw new BadRequestError('name the page that states it: a company\'s own page is only a source if it can be read');
        changes = confirmLocation(company, { ...locationFromBody(l), source, sourceUrl }, { at });
      }
      if (changes.length) company.updated_at = at;
      return {
        result: { company_id: company.id, precision: company.location_precision, changed: changes.map((c) => c.field) },
        audit: [entry(actor, 'location.set', { type: 'company', id: company.id }, `Set ${company.name}'s location (${company.location_precision})`, { reason, changes })],
      };
    }),

    // ---------- investors ----------
    // A reviewer checks an investor (staging data, never public); an admin publishes, unpublishes, merges, marks inactive and settles
    // what two sources disagree about. Every claim an edit sets names the page that states it and what the page says.
    investorApprove: (actor, id, body = {}) => write(actor, 'investor.approve', (work, { at }) => {
      const note = text(body.note, { what: 'the note' });
      const before = investorOf(work, idOf(id)).verification_status;
      const org = approveInvestor(work, id, { at });
      return { result: { id: org.id, status: org.verification_status }, audit: [entry(actor, 'investor.approve', { type: 'investor', id: org.id }, `Approved ${org.name}: checked against its sources, not public yet`, { reason: note, changes: [{ field: 'verification_status', from: before, to: 'verified' }] })] };
    }),

    investorReject: (actor, id, body = {}) => write(actor, 'investor.reject', (work, { at }) => {
      const reason = reasonOf(body.reason);
      const before = investorOf(work, idOf(id)).verification_status;
      const org = rejectInvestor(work, id, { at });
      return { result: { id: org.id, status: org.verification_status }, audit: [entry(actor, 'investor.reject', { type: 'investor', id: org.id }, `Rejected ${org.name}`, { reason, changes: [{ field: 'verification_status', from: before, to: 'rejected' }] })] };
    }),

    investorReopen: (actor, id) => write(actor, 'investor.reopen', (work, { at }) => {
      const org = reopenInvestor(work, idOf(id), { at });
      return { result: { id: org.id, status: org.verification_status }, audit: [entry(actor, 'investor.reopen', { type: 'investor', id: org.id }, `Reopened ${org.name} for review`, { changes: [{ field: 'verification_status', from: 'rejected', to: 'needs_review' }] })] };
    }),

    investorFlag: (actor, id, body = {}) => write(actor, 'investor.flag', (work, { at }) => {
      const reason = reasonOf(body.reason);
      const before = investorOf(work, idOf(id)).verification_status;
      const org = flagInvestor(work, id, { at });
      return { result: { id: org.id, status: org.verification_status }, audit: [entry(actor, 'investor.note', { type: 'investor', id: org.id }, `Sent ${org.name} for review`, { reason, changes: [{ field: 'verification_status', from: before, to: 'needs_review' }] })] };
    }),

    investorPublish: (actor, id) => write(actor, 'investor.publish', (work, { at }) => {
      const org = publishInvestor(work, idOf(id), { at });
      return { result: { id: org.id, status: org.verification_status }, audit: [entry(actor, 'investor.publish', { type: 'investor', id: org.id }, `Published ${org.name}${org.verification_status === 'inactive' ? ' as inactive' : ''}`, { changes: [{ field: 'verification_status', from: 'verified', to: org.verification_status }] })] };
    }),

    investorUnpublish: (actor, id, body = {}) => write(actor, 'investor.unpublish', (work, { at }) => {
      const reason = text(body.reason, { what: 'the reason' });
      const before = investorOf(work, idOf(id)).verification_status;
      const org = unpublishInvestor(work, id, { at });
      return { result: { id: org.id, status: org.verification_status }, audit: [entry(actor, 'investor.unpublish', { type: 'investor', id: org.id }, `Took ${org.name} off the public directory`, { reason, changes: [{ field: 'verification_status', from: before, to: 'verified' }] })] };
    }),

    investorInactive: (actor, id, body = {}) => write(actor, 'investor.inactive', (work, { at }) => {
      const reason = reasonOf(body.reason);
      const { org, changes } = markInactive(work, idOf(id), { at, by: actor.name, source: pageFromBody(body.source) });
      return { result: { id: org.id, status: org.verification_status, active_status: org.active_status }, audit: [entry(actor, 'investor.inactive', { type: 'investor', id: org.id }, `Marked ${org.name} as no longer investing`, { reason, changes })] };
    }),

    investorEdit: (actor, id, body = {}) => write(actor, 'investor.edit', (work, { at }) => {
      const patch = object(body.patch, 'patch');
      const page = pageFromBody(body.source);
      const { org, changes, recorded } = editInvestor(work, idOf(id), patch, { at, by: actor.name, source: page });
      if (!changes.length && !recorded.length) throw new BadRequestError('nothing changed');
      // A value the record already held, given the page that states it, changes nothing on the record but is a change all the same.
      const fieldsOf = changes.length ? changes.map((c) => c.field) : recorded;
      const summary = changes.length ? `Edited ${org.name}: ${fieldsOf.join(', ')}` : `Recorded the page that states ${org.name}'s ${fieldsOf.map((f) => f.replace(/_/g, ' ')).join(', ')}`;
      return { result: { id: org.id, status: org.verification_status, changed: fieldsOf, recorded }, audit: [entry(actor, 'investor.edit', { type: 'investor', id: org.id }, summary, { reason: text(body.reason, { what: 'the reason' }), changes })] };
    }),

    investorMerge: (actor, id, body = {}) => write(actor, 'investor.merge', (work, { at }) => {
      const name = investorOf(work, idOf(id)).name;
      const { into, moved } = mergeInvestors(work, id, idOf(body.into, 'the investor to keep'), { at });
      const parts = [`${plural(moved.investments, 'investment')} moved`, moved.dropped ? `${plural(moved.dropped, 'duplicate investment')} dropped` : null, moved.funds ? `${plural(moved.funds, 'fund')}` : null, moved.team ? `${plural(moved.team, 'team record')}` : null, `${plural(moved.records, 'verification record')}`].filter(Boolean);
      return { result: { id, into: into.id, moved }, audit: [entry(actor, 'investor.merge', { type: 'investor', id }, `Merged ${name} into ${into.name}: ${parts.join(', ')}`, { reason: text(body.reason, { what: 'the reason' }) })] };
    }),

    investorResolve: (actor, body = {}) => write(actor, 'investor.resolve', (work, { at }) => {
      const r = resolveInvestorConflict(work, object(body, 'the request'), { at, by: actor.name });
      return { result: { id: r.org.id, field: body.field, winner: r.winner, turned_down: r.turnedDown.length }, audit: [entry(actor, 'investor.resolve', { type: 'investor', id: r.org.id }, `Settled ${r.org.name}'s ${String(body.field).replace(/_/g, ' ')}: ${JSON.stringify(r.winner)} is right${r.turnedDown.length ? `; turned down ${r.turnedDown.length} claim(s)` : ''}`, { reason: r.reason, changes: r.changes })] };
    }),

    investmentAdd: (actor, body = {}) => write(actor, 'investment.add', (work, { at }) => {
      const b = object(body, 'the request');
      const { investment, org, company } = addInvestment(work, {
        investor_id: idOf(b.investor_id, 'the investor'), company_id: idOf(b.company_id, 'the company'), round: b.round, investment_date: b.investment_date, amount: b.amount,
        currency: b.currency, lead_status: b.lead_status, source: pageFromBody(b.source),
      }, { at });
      return { result: { id: investment.id }, audit: [entry(actor, 'investment.add', { type: 'investment', id: investment.id }, `Recorded that ${org.name} backed ${company.name}${investment.round ? ` (${investment.round})` : ''}, with its page`, { reason: text(b.reason, { what: 'the reason' }) })] };
    }),

    investmentReject: (actor, id, body = {}) => write(actor, 'investment.reject', (work, { at }) => {
      const reason = reasonOf(body.reason);
      const row = rejectInvestment(work, idOf(id, 'the investment'), { at });
      return { result: { id: row.id, status: row.verification_status }, audit: [entry(actor, 'investment.reject', { type: 'investment', id: row.id }, `Turned down the investment ${row.id}`, { reason })] };
    }),

    personApprove: (actor, id) => write(actor, 'person.approve', (work, { at }) => {
      const p = approvePerson(work, idOf(id), { at });
      return { result: { id: p.id, status: p.verification_status }, audit: [entry(actor, 'person.approve', { type: 'investor_person', id: p.id }, `Approved ${p.name}: checked against their sources, not public yet`)] };
    }),
    personReject: (actor, id, body = {}) => write(actor, 'person.reject', (work, { at }) => {
      const reason = reasonOf(body.reason);
      const p = rejectPerson(work, idOf(id), { at });
      return { result: { id: p.id, status: p.verification_status }, audit: [entry(actor, 'person.reject', { type: 'investor_person', id: p.id }, `Rejected ${p.name}`, { reason })] };
    }),
    personPublish: (actor, id) => write(actor, 'person.publish', (work, { at }) => {
      const p = publishPerson(work, idOf(id), { at });
      return { result: { id: p.id, status: p.verification_status }, audit: [entry(actor, 'person.publish', { type: 'investor_person', id: p.id }, `Published ${p.name}`)] };
    }),
    personUnpublish: (actor, id) => write(actor, 'person.unpublish', (work, { at }) => {
      const p = unpublishPerson(work, idOf(id), { at });
      return { result: { id: p.id, status: p.verification_status }, audit: [entry(actor, 'person.unpublish', { type: 'investor_person', id: p.id }, `Took ${p.name} off the public directory`)] };
    }),

    // ---------- the enrichment queue ----------
    enqueue: (actor, body = {}) => write(actor, 'enrichment.enqueue', (work, { at }) => {
      const kind = body.kind === 'candidate' ? 'candidate' : 'company';
      const targetId = idOf(body.id);
      const target = (kind === 'candidate' ? work.candidates : work.companies).find((x) => x.id === targetId);
      if (!target) throw new NotFoundError(`no ${kind} "${targetId}"`);
      if (!target.website) throw new BadRequestError(`${target.name} has no website to read`);
      const { task, created } = enqueueTask(work, { kind, targetId, priority: PRIORITY.manual, reason: 'manual', wanted: WANTABLE, by: actor.name, at });
      return { result: { task_id: task.id, created }, audit: [entry(actor, 'enrichment.enqueue', { type: 'queue', id: task.id }, `Queued ${target.name} to have its website read${created ? '' : ' (it was already waiting; moved up)'}`)] };
    }),

    seedQueue: (actor, body = {}) => write(actor, 'enrichment.seed', (work, { at }) => {
      const limit = body.limit == null ? Infinity : Number(body.limit);
      if (!(limit >= 1)) throw new BadRequestError('limit must be a number from 1');
      const r = seedFromAudit(work, auditDataset(work, { asOf: at.slice(0, 10) }), { at, by: actor.name, limit, force: body.force === true });
      return { result: r, audit: [entry(actor, 'enrichment.seed', { type: 'queue', id: 'enrichment' }, `Queued ${r.queued} compan${r.queued === 1 ? 'y' : 'ies'} for enrichment (${r.no_website} without a website, ${r.fresh} checked recently)`)] };
    }),

    retryTask: (actor, id) => write(actor, 'enrichment.retry', (work, { at }) => {
      const t = requeueTask(work, idOf(id, 'the task'), { at });
      return { result: { id: t.id, status: t.status }, audit: [entry(actor, 'enrichment.retry', { type: 'queue', id: t.id }, `Retried the ${t.kind} task for ${t.target_id}`)] };
    }),

    cancelTask: (actor, id) => write(actor, 'enrichment.cancel', (work, { at }) => {
      const t = cancelTask(work, idOf(id, 'the task'), { at });
      return { result: { id: t.id, status: t.status }, audit: [entry(actor, 'enrichment.cancel', { type: 'queue', id: t.id }, `Cancelled the ${t.kind} task for ${t.target_id}`)] };
    }),

    // Starts reading websites in the background and returns at once. The page watches the job. Each task is
    // its own transaction (worker.js), so a person's decisions made meanwhile are never written over.
    startEnrichmentRun(actor, body = {}) {
      requireRole(actor, 'enrichment.run');
      const mode = body.mode ?? 'suggest';
      if (!MODES.includes(mode)) throw new BadRequestError(`mode must be one of ${MODES.join(', ')}`);
      const concurrency = body.concurrency == null ? 3 : Number(body.concurrency);
      const limit = body.limit == null ? Infinity : Number(body.limit);
      if (!(concurrency >= 1 && concurrency <= 6)) throw new BadRequestError('concurrency must be from 1 to 6');
      if (!(limit >= 1)) throw new BadRequestError('limit must be a number from 1');
      return jobs.start({
        kind: 'enrichment', by: actor.name,
        run: async ({ job, log, shouldStop }) => {
          log(`reading websites in ${mode} mode${mode === 'suggest' ? ' (evidence only: no company is changed)' : ''}`);
          const stats = await runQueue({
            dir, fetcher: fetcherFactory(), now, limit, mode, concurrency, by: 'enrichment', shouldStop,
            onEvent: (e) => { if (e.type !== 'start') log(`${e.type} ${e.task.target_id}${e.error ? `: ${e.error}` : ''}`); },
          });
          job.progress = stats;
          await transact(dir, () => ({ audit: [entry(actor, 'enrichment.run', { type: 'queue', id: 'enrichment' }, `Ran the enrichment queue in ${mode} mode: ${stats.done} read, ${stats.skipped} skipped, ${stats.failed} failed, ${stats.retried} to retry; ${stats.evidence_added} evidence added${stats.applied ? `, ${stats.applied} field(s) filled` : ''}`)] }), { now });
          return stats;
        },
      });
    },
    stopEnrichmentRun(actor) { requireRole(actor, 'enrichment.run'); return jobs.stop(); },

    // ---------- imports ----------
    dismissImport: (actor, body = {}) => write(actor, 'import.dismiss', (work, { at }) => {
      const run = (work.import_runs ?? []).find((r) => r.id === body.run_id);
      if (!run) throw new NotFoundError(`no import run "${body.run_id}"`);
      const sourceId = text(body.source_id, { required: true, what: 'the source' });
      if (!run.sources.some((s) => s.id === sourceId && s.error)) throw new BadRequestError(`${sourceId} did not fail in that run`);
      const note = reasonOf(body.note);
      run.acknowledged = [...run.acknowledged, { source_id: sourceId, by: actor.name, at, note }];
      return { result: { run_id: run.id, source_id: sourceId }, audit: [entry(actor, 'import.dismiss', { type: 'import_run', id: run.id }, `Acknowledged the failure of ${sourceId}`, { reason: note })] };
    }),
  };
}

export { HttpError };
