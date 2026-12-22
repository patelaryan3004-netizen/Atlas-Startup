import { describe, it, expect } from 'vitest';
import request from 'supertest';
import app, { createApp, HIRING_WINDOW_DAYS } from '../src/app.js';
import { createCatalog } from '../src/catalog/catalog.js';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import startups from '../src/data/startups.json' with { type: 'json' };
import sources from '../src/data/sources.json' with { type: 'json' };
import candidates from '../src/data/candidates.json' with { type: 'json' };
import identifiers from '../src/data/identifiers.json' with { type: 'json' };
import { INTERNAL_FIELDS } from '../src/models/company.js';
import { metroOf } from '../src/geo/metro.js';

// Derived from the data file so adding a company never breaks these tests; the
// "don't silently lose companies" floor lives in dataIntegrity.test.js.
const TOTAL = startups.length;
const DATA_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'data', 'startups.json');

// The list answers a page at a time (20 unless asked, 200 at most): every company, by following nextOffset.
async function everyCompany(query = '') {
  const found = [];
  let offset = 0;
  for (;;) {
    const res = await request(app).get(`/api/startups?limit=200&offset=${offset}${query}`);
    expect(res.status).toBe(200);
    found.push(...res.body.results);
    if (res.body.nextOffset === null) return found;
    offset = res.body.nextOffset;
  }
}

describe('GET /api/startups', () => {
  it('gives the first 20 with no filters, and every company by following nextOffset', async () => {
    const res = await request(app).get('/api/startups');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ total: TOTAL, count: TOTAL, offset: 0, limit: 20, hasMore: TOTAL > 20, nextOffset: TOTAL > 20 ? 20 : null });
    expect(res.body.results).toHaveLength(Math.min(20, TOTAL));
    const every = await everyCompany();
    expect(every).toHaveLength(TOTAL);
    expect(new Set(every.map((s) => s.id)).size).toBe(TOTAL); // no company twice, none missed, across pages
  });

  it('keeps every legacy field the frontend reads, with the same types, on every record (schema v2 is additive)', async () => {
    for (const s of await everyCompany()) {
      expect(typeof s.name).toBe('string');
      for (const key of ['sector', 'sectorFull', 'city', 'stage', 'website', 'blurb']) expect(typeof s[key]).toBe('string');
      expect(Array.isArray(s.investors)).toBe(true);
      expect(typeof s.hiring).toBe('boolean');
      expect(typeof s.verified).toBe('boolean');
      expect(typeof s.taskGate.enabled).toBe('boolean');
      // A pin is only served for a location that is a point; a company known to its city or state has none to show.
      if (['EXACT', 'SUBURB'].includes(s.location_precision)) { expect(typeof s.lat, s.name).toBe('number'); expect(typeof s.lng, s.name).toBe('number'); } else expect([s.lat, s.lng], s.name).toEqual([null, null]);
      expect(['EXACT', 'SUBURB', 'CITY', 'STATE', 'UNKNOWN']).toContain(s.location_precision);
      expect(s.verified, s.name).toBe(s.location_precision !== 'UNKNOWN');
    }
  });

  it('exposes a unique id and slug on every record', async () => {
    const every = await everyCompany();
    const ids = every.map((s) => s.id);
    expect(ids.every((id) => typeof id === 'string' && id.length > 0)).toBe(true);
    expect(new Set(ids).size).toBe(TOTAL);
    expect(new Set(every.map((s) => s.slug)).size).toBe(TOTAL);
  });

  it('does not serve record-keeping or provenance, but keeps the facts and still filters on the full record', async () => {
    const every = await everyCompany();
    for (const s of every) {
      for (const key of INTERNAL_FIELDS) expect(s, `${s.name} exposes ${key}`).not.toHaveProperty(key);
      expect(typeof s.id).toBe('string');
    }
    // No source id appears anywhere in the payload.
    const payload = JSON.stringify(every);
    // (a source's id is made from its address, so one can equal a company's own public slug: that one is not a leak)
    const publicIds = new Set(every.flatMap((s) => [s.id, s.slug]));
    // (and a source id can be the front of a company's public id: "creativecubes-co" in "creativecubes-co-carlton". The public ids are taken out of the payload first, longest first)
    const rest = [...publicIds].sort((a, b) => b.length - a.length).reduce((text, id) => text.split(id).join(''), payload);
    for (const { id } of sources) if (!publicIds.has(id)) expect(rest, `source "${id}" leaked`).not.toContain(id);
    // A company that has sources still comes back with its public facts.
    const superstat = every.find((s) => s.name === 'Superstat');
    // Its roles were read by hand from a page's text on 5 Oct: a check with a date, not a confirmation, so it is not "hiring now".
    expect(superstat).toMatchObject({ id: 'superstat', state: 'VIC', hiring: false, hiringState: 'checked', hiring_checked_at: '2026-10-05T03:59:04.292Z' });
    expect(superstat.founders).toEqual(['Cordelia King', 'Kai Bloomfield', 'Sam Hung']);
  });

  it('never serves a discovery candidate or an identifier: staging and internal data are not public', async () => {
    for (const p of ['/api/candidates', '/api/discovery', '/api/identifiers', '/api/review', '/api/startups/candidates', '/candidates.json', '/identifiers.json']) {
      expect((await request(app).get(p)).status, p).toBe(404);
    }
    const every = await everyCompany();
    const payload = JSON.stringify(every);
    const companyNames = new Set(startups.map((s) => s.name));
    for (const c of candidates) {
      expect(payload, `candidate id ${c.id} leaked`).not.toContain(c.id);
      if (!companyNames.has(c.name)) expect(payload, `candidate "${c.name}" is in the public list`).not.toContain(`"${c.name}"`);
      // a candidate that has been published IS a company now, and is found like one; one that has not been is found nowhere
      if (!companyNames.has(c.name)) expect((await request(app).get(`/api/startups?limit=200&search=${encodeURIComponent(c.name)}`)).body.results.map((s) => s.name), c.name).not.toContain(c.name);
    }
    for (const i of identifiers) expect(every.every((s) => !('identifiers' in s)), `identifier ${i.id}`).toBe(true);
    const directory = (await request(app).get('/directory')).text;
    // (a name is a table cell of its own: a candidate called "Andromeda" is not the company "Andromeda Robotics")
    for (const c of candidates) if (!companyNames.has(c.name)) expect(directory, `candidate "${c.name}" is in /directory`).not.toContain(`<td>${c.name}</td>`);
  });

  it('includes the three companies added from the owner-supplied research, findable by name and by founder', async () => {
    const byName = await request(app).get('/api/startups?limit=200&search=Superstat');
    expect(byName.body.count).toBe(1);
    expect(byName.body.results[0].founders).toEqual(['Cordelia King', 'Kai Bloomfield', 'Sam Hung']);

    const byFounder = await request(app).get('/api/startups?limit=200&search=Daniel Yoon');
    expect(byFounder.body.results.map((s) => s.name)).toEqual(['Forward']);

    // Hiring now means a page confirmed the roles inside the window (14 days): Fastlane's roles were read on 13 Oct 2026, so it is hiring on a day inside the window and, correctly,
    // only "checked" after it. The clock is fixed here so the test does not depend on the day it runs (the window rule itself is tested in provenance.test.js).
    const inWindow = createApp({ catalog: createCatalog({ file: DATA_FILE, now: () => Date.parse('2026-10-20T00:00:00Z'), hiringWindowDays: HIRING_WINDOW_DAYS }) });
    const sydneyHiring = await request(inWindow).get('/api/startups?limit=200&city=Sydney&hiring=yes');
    expect(sydneyHiring.body.results.map((s) => s.name)).toContain('Fastlane');
    const later = createApp({ catalog: createCatalog({ file: DATA_FILE, now: () => Date.parse('2026-11-05T00:00:00Z'), hiringWindowDays: HIRING_WINDOW_DAYS }) });
    const stale = await request(later).get('/api/startups?limit=200&search=Fastlane');
    expect(stale.body.results[0]).toMatchObject({ name: 'Fastlane', hiring: false, hiringState: 'checked' });
  });

  it('lists the new investors in the filter metadata, keeping "Latitude 37" distinct from the existing "Latitude"', async () => {
    const res = await request(app).get('/api/startups/meta');
    expect(res.body.investors).toEqual(expect.arrayContaining(['Y Combinator', 'NextGen Ventures', 'Latitude 37', 'Latitude']));
  });

  it('offers no investor whose only claim was an unconfirmed lead: Lyra Capital and AirTree came off Forward', async () => {
    const meta = await request(app).get('/api/startups/meta');
    expect(meta.body.investors).not.toContain('Lyra Capital');
    expect(meta.body.investors).toContain('AirTree'); // other companies list it
    const forward = (await request(app).get('/api/startups?limit=200&search=Forward')).body.results.find((s) => s.name === 'Forward');
    expect(forward.investors).toEqual(['Y Combinator', 'Startmate', 'NextGen Ventures', 'Latitude 37']);
  });

  it('lists Forward as Unconfirmed, not on the map, because its headquarters is in San Francisco', async () => {
    const forward = (await request(app).get('/api/startups?limit=200&search=Daniel Yoon')).body.results[0];
    expect(forward).toMatchObject({ name: 'Forward', verified: false, city: 'Unknown', lat: null, lng: null, state: null });
    const sydney = await request(app).get('/api/startups?limit=200&city=Sydney');
    expect(sydney.body.results.map((s) => s.name)).not.toContain('Forward');
  });

  it("serves Superstat with the lead investor's round label and the founding year the press states", async () => {
    const superstat = (await request(app).get('/api/startups?limit=200&search=Superstat')).body.results[0];
    expect(superstat).toMatchObject({ stage: 'Seed', last_funding_round: 'Seed', foundedYear: 2025 });
  });

  it('filters by search (case-insensitive, partial match)', async () => {
    const res = await request(app).get('/api/startups?limit=200&search=canva');
    expect(res.status).toBe(200);
    expect(res.body.count).toBe(1);
    expect(res.body.results[0].name).toBe('Canva');
  });

  it('filters by sector', async () => {
    const res = await request(app).get('/api/startups?limit=200&sector=Fintech');
    expect(res.status).toBe(200);
    // "Fintech" is the display sector (models/sectors.js): the source labels Fintech, Insurtech, WealthTech and Open banking are in it
    // (a company with two sides, labelled for another sector as well, is found here too: its card says which sectors, `sectorGroups`)
    expect(res.body.results.every((s) => s.sectorGroups.includes('Fintech'))).toBe(true);
    expect(res.body.results.some((s) => s.sectorGroup === 'Fintech')).toBe(true);
    expect(res.body.results.some((s) => s.sector === 'Fintech')).toBe(true);
    expect(res.body.count).toBeGreaterThan(0);
  });

  it('filters by city', async () => {
    const res = await request(app).get('/api/startups?limit=200&city=Adelaide');
    expect(res.status).toBe(200);
    expect(res.body.results.every((s) => s.city === 'Adelaide')).toBe(true);
    expect(res.body.count).toBeGreaterThan(0);
  });

  it('filters by investor', async () => {
    const res = await request(app).get('/api/startups?limit=200&investor=Rampersand');
    expect(res.status).toBe(200);
    expect(res.body.results.every((s) => s.investors.includes('Rampersand'))).toBe(true);
    expect(res.body.count).toBeGreaterThan(0);
  });

  it('filters by stage', async () => {
    const res = await request(app).get('/api/startups?limit=200&stage=Unicorn');
    expect(res.status).toBe(200);
    expect(res.body.results.every((s) => s.stage === 'Unicorn')).toBe(true);
    expect(res.body.count).toBeGreaterThan(0);
  });

  it('filters hiring=yes', async () => {
    const res = await request(app).get('/api/startups?limit=200&hiring=yes');
    expect(res.status).toBe(200);
    expect(res.body.results.every((s) => s.hiring === true)).toBe(true);
  });

  it('filters hiring=no', async () => {
    const res = await request(app).get('/api/startups?limit=200&hiring=no');
    expect(res.status).toBe(200);
    expect(res.body.results.every((s) => s.hiring === false)).toBe(true);
    expect(res.body.count).toBeGreaterThan(0);
  });

  it('filters taskGate=yes', async () => {
    const res = await request(app).get('/api/startups?limit=200&taskGate=yes');
    expect(res.status).toBe(200);
    expect(res.body.results.every((s) => s.taskGate.enabled === true)).toBe(true);
    expect(res.body.count).toBeGreaterThan(0);
  });

  it('filters taskGate=no', async () => {
    const res = await request(app).get('/api/startups?limit=200&taskGate=no');
    expect(res.status).toBe(200);
    expect(res.body.results.every((s) => s.taskGate.enabled === false)).toBe(true);
    expect(res.body.count).toBeGreaterThan(0);
  });

  it('filters by a comma-separated sector list, matching any one of them (curated lists use this to roll up real sector variants)', async () => {
    const res = await request(app).get('/api/startups?limit=200&sector=HealthTech,Healthtech');
    expect(res.status).toBe(200);
    expect(res.body.results.every((s) => s.sector === 'HealthTech' || s.sector === 'Healthtech')).toBe(true);
    expect(res.body.count).toBeGreaterThan(0);
  });

  it('filters by a comma-separated city list, matching any one of them', async () => {
    const res = await request(app).get('/api/startups?limit=200&city=Sydney,Sydney (Chippendale)');
    expect(res.status).toBe(200);
    // a company is found under its own city and under the big city its postcode puts it in (src/geo/metro.js)
    const inSydney = startups.filter((s) => ['Sydney', 'Sydney (Chippendale)'].includes(s.city) || metroOf(s) === 'Sydney');
    expect(res.body.count).toBe(inSydney.length);
    expect(res.body.results.every((s) => inSydney.some((x) => x.name === s.name))).toBe(true);
    expect(res.body.count).toBeGreaterThan(0);
  });

  it('combines multiple filters', async () => {
    const res = await request(app).get('/api/startups?limit=200&sector=Fintech&city=Sydney');
    expect(res.status).toBe(200);
    expect(res.body.results.every((s) => s.sectorGroups.includes('Fintech') && (s.city === 'Sydney' || metroOf(startups.find((x) => x.name === s.name)) === 'Sydney'))).toBe(true);
    expect(res.body.count).toBeGreaterThan(0);
  });

  it('filters by search matching a founder name, not just the company name', async () => {
    const res = await request(app).get('/api/startups?limit=200&search=Melanie Perkins');
    expect(res.status).toBe(200);
    expect(res.body.count).toBe(1);
    expect(res.body.results[0].name).toBe('Canva');
  });

  it('returns empty results for a search with no matches', async () => {
    const res = await request(app).get('/api/startups?limit=200&search=zzzznotarealstartupzzzz');
    expect(res.status).toBe(200);
    expect(res.body.count).toBe(0);
    expect(res.body.results).toEqual([]);
    expect(res.body.total).toBe(TOTAL);
  });
});

describe('GET /api/startups/meta', () => {
  it('returns sorted, de-duplicated filter option lists', async () => {
    const res = await request(app).get('/api/startups/meta');
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('sectors');
    expect(res.body).toHaveProperty('cities');
    expect(res.body).toHaveProperty('investors');
    expect(res.body).toHaveProperty('stages');

    expect(res.body.sectors).toContain('Fintech');
    expect(res.body.cities).toContain('Sydney');
    expect(res.body.investors).toContain('Blackbird');

    const isSorted = (arr) => JSON.stringify(arr) === JSON.stringify([...arr].sort());
    expect(isSorted(res.body.sectors)).toBe(true);

    const isUnique = (arr) => new Set(arr).size === arr.length;
    expect(isUnique(res.body.sectors)).toBe(true);
    expect(isUnique(res.body.investors)).toBe(true);
  });
});

