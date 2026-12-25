import { describe, it, expect } from 'vitest';
import { careerStageOf, levelMatches, levelsOf } from '../src/network/career.js';
import { earlyCareerSignals } from '../src/jobsync/signals.js';
import { presentJob, filterJobs, jobFacets, levelOf, LEVELS } from '../src/network/jobs.js';
import { readSource } from '../src/jobsync/adapters.js';
import { createFetcher } from '../src/discovery/http.js';
import { scriptedWeb, NOW } from './helpers/scheduler.js';

const stage = (title, over = {}) => careerStageOf({ title, ...over });

describe('which roles are early-career, and how sure that is', () => {
  it('takes a title that says graduate, intern, junior or entry level as stated', () => {
    expect(stage('Graduate Software Engineer')).toMatchObject({ stage: 'graduate', certainty: 'stated' });
    expect(stage('Graduate Sales Development Representative')).toMatchObject({ stage: 'graduate', certainty: 'stated' });
    expect(stage('Quantum Sensing Systems Intern')).toMatchObject({ stage: 'intern', certainty: 'stated' });
    expect(stage('Junior Compliance Analyst')).toMatchObject({ stage: 'junior', certainty: 'stated' });
    expect(stage('Entry-Level Data Engineer')).toMatchObject({ stage: 'junior', certainty: 'stated' });
    expect(stage('Apprentice Spray Painter')).toMatchObject({ stage: 'junior', certainty: 'stated' });
  });
  it('takes a kind of employment that is an internship as an internship, whatever the title says', () => {
    expect(stage('Metrology Technician', { employment_type: 'internship' })).toMatchObject({ stage: 'intern', certainty: 'stated' });
  });
  it('takes the experience the employer states, and what the description asks for', () => {
    expect(stage('Operations Associate', { experience_level: 'Entry level' })).toMatchObject({ stage: 'junior', certainty: 'stated' });
    expect(stage('Marketing Executive', { signals: { years_min: 1, years_max: 2 } })).toMatchObject({ stage: 'junior', certainty: 'stated' });
    expect(stage('Marketing Executive', { signals: { no_experience: true } })).toMatchObject({ stage: 'junior', certainty: 'stated' });
    expect(stage('Product Operations', { signals: { graduate_welcome: true } })).toMatchObject({ stage: 'graduate', certainty: 'stated' });
  });
  it('takes a role where people start as likely, and says why', () => {
    for (const title of ['Business Development Representative', 'Sales Development Representative, SME & Growth', 'BDR - APAC', 'Growth Strategy & Operations Associate', 'Fraud Operations Analyst', 'Marketing Coordinator', 'Customer Service Representative']) {
      const r = stage(title);
      expect(r, title).toMatchObject({ stage: 'junior', certainty: 'likely' });
      expect(r.basis[0]).toMatch(/where people usually start/);
    }
  });
  it('never takes a senior, a manager, a lead or a director, whatever else the title says', () => {
    for (const title of ['Senior Associate, Estate Planning', 'Associate Director, Financial Partnerships', 'Senior Data Analyst II, Credit Risk', 'Business Development Manager', 'Head of Sales', 'Graduate Program Manager', 'Lead Sales Development Representative', 'Principal Analyst', 'Customer Success Manager', 'Engineering Manager']) {
      expect(stage(title).stage, title).toBeNull();
    }
  });
  it('never takes a role whose description asks for three years or more, but still takes an internship or a graduate role', () => {
    expect(stage('Business Analyst', { signals: { years_min: 4 } }).stage).toBeNull();
    expect(stage('Account Executive', { signals: { years_min: 3 } }).stage).toBeNull();
    expect(stage('Sales Development Representative', { signals: { years_min: 3 } }).stage).toBeNull();
    expect(stage('Summer Intern', { signals: { years_min: 3 } }).stage).toBe('intern');
  });
  it('leaves a role that names no starting kind unclassified: nothing is guessed', () => {
    for (const title of ['Account Executive', 'Software Engineer', 'Product Designer', 'Customer Success Specialist']) expect(stage(title).stage, title).toBeNull();
  });
});

describe('the three early-career filters', () => {
  const role = (title, over = {}) => ({ title, level: levelOf(title), career: stage(title, over) });
  const grad = role('Graduate Analyst');
  const intern = role('Marketing Intern');
  const junior = role('Junior Designer');
  const likely = role('Business Development Representative');
  const senior = role('Senior Business Analyst');
  it('Graduate is every early-career role: graduate, junior and intern, stated or likely', () => {
    expect([grad, intern, junior, likely].every((r) => levelMatches(r, 'graduate'))).toBe(true);
    expect(levelMatches(senior, 'graduate')).toBe(false);
  });
  it('Internship is the internships; Junior or entry level is the junior and graduate roles and not the internships', () => {
    expect([grad, intern, junior, likely].map((r) => levelMatches(r, 'intern'))).toEqual([false, true, false, false]);
    expect([grad, intern, junior, likely].map((r) => levelMatches(r, 'junior'))).toEqual([true, false, true, true]);
  });
  it('mid, senior, lead and head still read the title, and no level is every role', () => {
    expect(levelMatches(senior, 'senior')).toBe(true);
    expect(levelMatches(likely, 'senior')).toBe(false);
    expect(levelMatches(likely, '')).toBe(true);
  });
  it('reads an older answer with no career stage by its title level', () => {
    expect(levelMatches({ level: 'graduate' }, 'graduate')).toBe(true);
    expect(levelMatches({ level: 'senior' }, 'graduate')).toBe(false);
    expect(levelsOf({ level: 'junior' })).toEqual(['graduate', 'junior']);
  });
});

// A real record: Carma, Business Development Representative, open on 22 December 2026 (backend/src/data/jobs.json: carma-pinpoint-627725).
const CARMA = {
  id: 'carma-pinpoint-627725', company_id: 'carma', title: 'Business Development Representative', location: 'Sydney, NSW', employment_type: 'Permanent - Full Time', remote: null, posted_at: null,
  apply_url: 'https://carma.pinpointhq.com/en/postings/example', status: 'open', source_id: 'carma-pinpoint-jobs', retrieved_at: '2026-12-22T02:40:56.218Z', provider: 'pinpoint',
  first_seen_at: '2026-12-01T00:00:00.000Z', last_confirmed_at: '2026-12-22T02:40:56.218Z', locations: ['Sydney, NSW'], workplace_type: 'onsite', team: 'Wholesale Sales', salary: null, experience_level: null,
};
const card = { name: 'Carma', slug: 'carma', city: 'Sydney', sector: 'Unknown', stage: '', website: 'https://carma.com.au', investors: [], kind: 'company' };

describe('Carma\'s Business Development Representative, a real role', () => {
  const now = Date.parse('2026-12-22T06:00:00Z');
  const job = presentJob(CARMA, card, now);
  it('is an early-career role the listing does not state, and says why', () => {
    expect(job.level).toBeNull(); // the title names no level: that is what hid it before
    expect(job.career).toMatchObject({ stage: 'junior', certainty: 'likely' });
    expect(job.career.basis.join(' ')).toMatch(/business or sales development/);
  });
  it('is returned by the Graduate filter and the Junior filter, and not by Internship or Senior', () => {
    const list = [job, presentJob({ ...CARMA, id: 'x', title: 'Head of Sales' }, card, now)];
    expect(filterJobs(list, { level: 'graduate' }).map((j) => j.id)).toEqual(['carma-pinpoint-627725']);
    expect(filterJobs(list, { level: 'junior' }).map((j) => j.id)).toEqual(['carma-pinpoint-627725']);
    expect(filterJobs(list, { level: 'intern' })).toEqual([]);
    expect(filterJobs(list, { level: 'senior' })).toEqual([]);
  });
  it('is still found with the other filters on: a city, a company, a sector', () => {
    const list = [job];
    expect(filterJobs(list, { level: 'graduate', place: 'Sydney' })).toHaveLength(1);
    expect(filterJobs(list, { level: 'graduate', place: 'Melbourne' })).toHaveLength(0);
    expect(filterJobs(list, { level: 'graduate', company: 'carma' })).toHaveLength(1);
    expect(filterJobs(list, { level: 'graduate', sector: 'Fintech' })).toHaveLength(0);
  });
  it('is counted under Graduate and Junior in the facets, in the order the choices are listed', () => {
    const f = jobFacets([job]);
    expect(f.levels.map((l) => [l.value, l.count])).toEqual([['graduate', 1], ['junior', 1]]);
    expect(LEVELS.indexOf('graduate')).toBeLessThan(LEVELS.indexOf('junior'));
  });
});

describe('what a description says about who the role is for', () => {
  it('reads the years asked for, and the words that welcome beginners', () => {
    expect(earlyCareerSignals('We want someone with 2-4 years of experience in sales. Graduates are welcome to apply. Lots of other words so this is long enough.')).toEqual({ years_min: 2, years_max: 4, graduate_welcome: true });
    expect(earlyCareerSignals('You have 5+ years of professional experience building software and 1 year of experience with Kubernetes. More words to be long enough.')).toEqual({ years_min: 5, years_max: null });
    expect(earlyCareerSignals('This is an entry-level role: no prior experience is required, we will train you fully. Plenty of other words here as well.')).toMatchObject({ no_experience: true, early_career: true });
  });
  it('does not take a number that is not a requirement, and says nothing when there is nothing to say', () => {
    expect(earlyCareerSignals('We have grown 10 years in a row and raised 40 million dollars. Our team loves hiking and coffee a great deal indeed.')).toBeNull();
    expect(earlyCareerSignals('too short')).toBeNull();
    expect(earlyCareerSignals(undefined)).toBeNull();
    expect(earlyCareerSignals('No prior experience with our tools is needed, but you should have 6 years of experience in the field overall, more words.')).toMatchObject({ years_min: 6 });
  });
  it('is read from the feeds that carry a description, and kept as facts, with only a short excerpt of the text', async () => {
    const lever = [{ id: 'a1', text: 'Operations Associate', hostedUrl: 'https://jobs.lever.co/acme/a1', createdAt: Date.parse('2026-08-04T00:00:00Z'), categories: { location: 'Sydney', team: 'Ops', commitment: 'Full-time' },
      descriptionPlain: 'Join us as an associate. We welcome recent graduates and you need 0-2 years of experience. A long enough description for the reader.' }];
    const w = scriptedWeb({ 'https://api.lever.co/v0/postings/acme?mode=json&limit=50&skip=0': { status: 200, body: JSON.stringify(lever), headers: { 'content-type': 'application/json' } } });
    const fetcher = createFetcher({ fetchImpl: w.fetchImpl, resolveHost: async () => ['93.184.216.34'], sleep: async () => {}, now: () => NOW });
    const read = await readSource({ id: 'acme-lever-jobs', company_id: 'acme', provider: 'lever', token: 'acme' }, { fetcher, now: NOW, companyWebsite: 'https://acme.com.au', sleep: async () => {} });
    expect(read.postings[0].signals).toEqual({ years_min: 0, years_max: 2, graduate_welcome: true, early_career: true });
    // The only text kept is the opening excerpt the role's page shows, capped; the full description is never stored.
    expect(read.postings[0].excerpt.length).toBeLessThanOrEqual(601);
    expect(Object.keys(read.postings[0]).filter((k) => /description/i.test(k))).toEqual([]);
  });
});

describe('the sector of a role\'s company', () => {
  const now = Date.parse('2026-12-22T06:00:00Z');
  const job = presentJob(CARMA, { ...card, sector: 'Fintech', sector_label: 'Insurtech' }, now);
  it('is the display sector the directory uses, and an older link that names the source label still finds it', () => {
    expect(job.company).toMatchObject({ sector: 'Fintech', sector_label: 'Insurtech' });
    expect(filterJobs([job], { sector: 'Fintech', level: 'graduate' })).toHaveLength(1);
    expect(filterJobs([job], { sector: 'Insurtech' })).toHaveLength(1);
    expect(filterJobs([job], { sector: 'Education' })).toHaveLength(0);
  });
});
