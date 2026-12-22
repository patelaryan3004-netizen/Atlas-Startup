import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { TREE, SUBS, classify, subLabel, parentOf } from '../src/models/taxonomy.js';
import { SECTOR_GROUPS, OTHER_SECTOR, sectorGroupOf, isPlacedSector } from '../src/models/sectors.js';
import { createCatalog, select, readFilters } from '../src/catalog/catalog.js';

const raw = JSON.parse(readFileSync(path.resolve('src/data/startups.json'), 'utf8'));
const COMPANIES = Array.isArray(raw) ? raw : raw.startups;
const byName = (name) => COMPANIES.find((c) => c.name === name);

describe('the sector tree', () => {
  it('has every display sector once, with at least one subcategory, and every subcategory in one place', () => {
    expect(TREE.map((t) => t.parent)).toEqual([...SECTOR_GROUPS, OTHER_SECTOR]);
    expect(new Set(SUBS.map((s) => s.id)).size).toBe(SUBS.length);
    expect(new Set(SUBS.map((s) => s.label)).size).toBe(SUBS.length);
    for (const t of TREE) expect(t.subs.length, t.parent).toBeGreaterThan(0);
  });
  it('agrees with the sector table on the sector of every source label (the one table that already existed)', () => {
    for (const sub of SUBS) for (const label of sub.labels) expect(sectorGroupOf(label), label).toBe(sub.parent);
  });
  it('places every label that the data has, so a new label is noticed and not silently put somewhere', () => {
    const labels = new Set(COMPANIES.map((c) => c.sector).filter((l) => l && !/^unknown$/i.test(l)));
    for (const label of labels) {
      expect(isPlacedSector(label), `the sector table does not place "${label}"`).toBe(true);
      expect(classify({ sector: label }).group, `the tree does not place "${label}"`).not.toBe(OTHER_SECTOR === 'Other' && label !== 'Community' ? 'Other' : '__none__');
    }
  });
});

describe('where a company is placed, and why', () => {
  it('uses its source label, and says so', () => {
    expect(classify({ sector: 'Insurtech', name: 'Acme' })).toMatchObject({ group: 'Fintech', sub: 'insurtech', basis: 'its label "Insurtech"' });
    expect(classify({ sector: 'Construction SaaS', name: 'Acme' })).toMatchObject({ group: 'Property & Construction', sub: 'construction' });
    expect(classify({ sector: 'Community' })).toMatchObject({ group: 'Other', sub: 'community' });
  });
  it('refines a general label by what the company says, inside the sector the label gave: a Fintech that does payments is under Payments, never under another sector', () => {
    const r = classify({ sector: 'Fintech', name: 'Acme Pay', blurb: 'We help merchants take payments online and in store, with one checkout.' });
    expect(r).toMatchObject({ group: 'Fintech', sub: 'payments' });
    expect(r.basis).toMatch(/its label "Fintech" and its description/);
    expect(classify({ sector: 'Fintech', name: 'Acme', blurb: 'A great company that does things.' })).toMatchObject({ group: 'Fintech', sub: 'fintech' });
    // a description that sounds like another sector does not move a company out of the sector its label gave
    expect(classify({ sector: 'Fintech', name: 'Acme', blurb: 'Machine learning for hospitals and clinics.' }).group).toBe('Fintech');
  });
  it('tags a company with both sides when its own label names two', () => {
    expect(classify({ sector: 'HealthTech', sectorFull: 'HealthTech / AI', name: 'Acme' }).tags).toEqual(['digital-health', 'ai-ml']);
    expect(classify({ sector: 'PropTech', sectorFull: 'PropTech/fintech', name: 'Acme' }).tags).toEqual(['proptech', 'fintech']);
    // one part naming the place the label already gave is not a second tag
    expect(classify({ sector: 'Fintech', sectorFull: 'Fintech (payments)', name: 'Acme' }).tags).toEqual(['fintech']);
  });
  it('places a company the source gave no sector from its description when that names it clearly, and says which words', () => {
    const r = classify({ sector: 'Unknown', name: 'Block Earner', blurb: 'Block Earner offers Crypto-Backed Loans. Borrow AUD using Bitcoin, Ethereum or XRP.' });
    expect(r).toMatchObject({ group: 'Fintech', sub: 'crypto' });
    expect(r.basis).toMatch(/^its description/);
    expect(classify({ sector: 'Unknown', name: 'Affinda', blurb: 'Affinda is an AI platform for intelligent document processing: resume parsing, invoice processing and more.' })).toMatchObject({ group: 'AI & Data', sub: 'ai-ml' });
    expect(classify({ sector: 'Unknown', name: 'Cochlear', blurb: 'Cochlear is a leader in implantable hearing devices that help to restore hearing.' })).toMatchObject({ group: 'Health & Biotech', sub: 'medtech' });
  });
  it('leaves a company unclassified when there is no description, or one that names no business: nothing is guessed', () => {
    expect(classify({ sector: 'Unknown', name: 'Edrolo' })).toEqual({ group: null, sub: null, tags: [], basis: null });
    expect(classify({ sector: 'Unknown', name: 'HelpPay', blurb: 'Everyone needs a little help sometimes. Really, everyone does so.' })).toMatchObject({ group: null });
    expect(classify({ sector: '', name: 'X' }).group).toBeNull();
  });
  it('puts a label no subcategory holds under Other, as the sector table does, until a person places it', () => {
    expect(classify({ sector: 'Underwater basket weaving', name: 'X' })).toMatchObject({ group: 'Other', sub: null });
  });
});

describe('the real companies', () => {
  const placed = COMPANIES.map((c) => ({ c, r: classify(c) }));
  it('are all placed or deliberately left unclassified, and most are placed', () => {
    const none = placed.filter(({ r }) => !r.group);
    expect(placed.length - none.length).toBeGreaterThanOrEqual(860);
    for (const { c, r } of none) expect(!c.blurb && !c.description || /^unknown$/i.test(c.sector || 'Unknown'), c.name).toBe(true);
  });
  it('have a placement whose sector is the parent of its subcategory, and whose tags all exist', () => {
    for (const { c, r } of placed.filter(({ r }) => r.sub)) {
      expect(parentOf(r.sub), c.name).toBe(r.group);
      expect(r.tags[0], c.name).toBe(r.sub);
      for (const t of r.tags) expect(subLabel(t), `${c.name} ${t}`).toBeTruthy();
    }
  });
  it('keep their source label in the sector it gave: a labelled company never moves to another sector because of a word', () => {
    for (const { c, r } of placed) if (c.sector && !/^unknown$/i.test(c.sector)) expect(r.group, `${c.name} (${c.sector})`).toBe(sectorGroupOf(c.sector));
  });
  it('put known companies where they belong', () => {
    const where = (name) => { const r = classify(byName(name)); return `${r.group} > ${subLabel(r.sub)}`; };
    expect(where('Airwallex')).toMatch(/^Fintech > /);
    expect(where('Block Earner')).toBe('Fintech > Crypto & Web3');
    expect(where('Affinda')).toBe('AI & Data > AI & Machine Learning');
    expect(where('Cochlear')).toBe('Health & Biotech > Medtech & Devices');
  });
});

describe('choosing a sector and a subcategory', () => {
  const catalog = createCatalog({ file: path.resolve('src/data/startups.json'), hiringWindowDays: 14 });
  it('a sector holds its subcategories: choosing Fintech finds every Fintech subcategory, and a subcategory finds only its own', async () => {
    const snap = await catalog.snapshot();
    const names = (q) => Array.from(select(snap, readFilters(q)), (i) => snap.records[i].name);
    const fintech = new Set(names({ sector: 'Fintech' }));
    for (const sub of ['payments', 'lending', 'insurtech', 'crypto', 'invest']) {
      const inSub = names({ subsector: sub });
      expect(inSub.length, sub).toBeGreaterThan(0);
      for (const n of inSub) expect(fintech.has(n), `${n} is under ${sub} but not under Fintech`).toBe(true);
    }
    const payments = Array.from(select(snap, readFilters({ subsector: 'payments' })), (i) => snap.records[i]);
    for (const r of payments) expect(r.sectorTags).toContain('payments');
  });
  it('a company that is tagged on two sides is found under both, and a sector the tags do not name does not find it', async () => {
    const snap = await catalog.snapshot();
    const two = snap.records.find((r) => r.sectorGroups.length > 1);
    expect(two).toBeTruthy();
    const found = (q) => Array.from(select(snap, readFilters(q)), (i) => snap.records[i].name);
    for (const g of two.sectorGroups) expect(found({ sector: g, search: two.name })).toContain(two.name);
    const other = SECTOR_GROUPS.find((g) => !two.sectorGroups.includes(g));
    expect(found({ sector: other, search: two.name })).not.toContain(two.name);
  });
  it('combines with the other filters, and the counts of the tree match what choosing returns', async () => {
    const snap = await catalog.snapshot();
    const rows = Array.from(select(snap, readFilters({ subsector: 'payments', city: 'Sydney' })));
    expect(rows.length).toBeGreaterThan(0);
    for (const i of rows) { expect(snap.records[i].sectorTags).toContain('payments'); expect([snap.records[i].city, snap.metros[i]]).toContain('Sydney'); }
    for (const t of snap.meta.sectorTree) {
      expect(select(snap, readFilters({ sector: t.value })).length, t.value).toBe(t.count);
      for (const s of t.subs) expect(select(snap, readFilters({ subsector: s.value })).length, s.label).toBe(s.count);
    }
  });
});
