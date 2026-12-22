// A read-only audit of the companies and the jobs: what is duplicated, missing, stale, misplaced or unclassified, with the real counts. Changes nothing; writes a Markdown report.
//
//   node scripts/platform-audit.mjs [--out ../docs/data-quality/platform-audit.md] [--as-of 2026-12-22]
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { classify, subLabel } from '../src/models/taxonomy.js';
import { sectorGroupOf } from '../src/models/sectors.js';
import { presentJob, isGenericListing, STALE_DAYS } from '../src/network/jobs.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const data = (name) => path.join(here, '..', 'src', 'data', name);
const args = process.argv.slice(2);
const arg = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const out = path.resolve(arg('--out') ?? path.join(here, '..', '..', 'docs', 'data-quality', 'platform-audit.md'));
const asOf = Date.parse(`${arg('--as-of') ?? new Date().toISOString().slice(0, 10)}T06:00:00Z`);
const json = async (name) => { const v = JSON.parse(await readFile(data(name), 'utf8')); return Array.isArray(v) ? v : Object.values(v).find(Array.isArray) ?? []; };

const companies = await json('startups.json');
const jobs = await json('jobs.json');
const investors = await json('investors.json').catch(() => []);
const lines = [];
const h = (text) => lines.push('', text, '');
const p = (text) => lines.push(text);
const table = (head, rows) => { p(`| ${head.join(' | ')} |`); p(`|${head.map(() => ' --- ').join('|')}|`); for (const r of rows) p(`| ${r.map((c) => String(c ?? '').replace(/\|/g, '/')).join(' | ')} |`); };
const day = 86400000;

p(`# Platform audit, ${new Date(asOf).toISOString().slice(0, 10)}`);
p('');
p('Read-only: nothing in the data was changed to make this. Companies and jobs are counted as they are in `backend/src/data`.');

// ---------------- companies ----------------
h('## Companies');
const placed = companies.map((c) => ({ c, r: classify(c) }));
const noGroup = placed.filter(({ r }) => !r.group);
p(`- **${companies.length}** companies; **${companies.filter((c) => c.show_on_map).length}** are on the map's list; **${companies.filter((c) => c.website).length}** have a website; **${companies.filter((c) => c.blurb || c.description).length}** have a description.`);
p(`- Sector: **${placed.length - noGroup.length}** placed (${placed.filter(({ c }) => c.sector && !/^unknown$/i.test(c.sector)).length} by the label their source gave, ${placed.filter(({ r }) => /^its description/.test(r.basis ?? '')).length} from their own description); **${noGroup.length}** unclassified (${noGroup.filter(({ c }) => !(c.blurb || c.description)).length} of them have no description to place them from).`);
p(`- Multi-tag: **${placed.filter(({ r }) => r.tags.length > 1).length}** companies are found under more than one subcategory.`);

h('### Companies by sector and subcategory');
const bySub = new Map();
for (const { r } of placed.filter(({ r }) => r.group)) { const k = `${r.group} > ${subLabel(r.sub) ?? '(sector only)'}`; bySub.set(k, (bySub.get(k) ?? 0) + 1); }
table(['Sector > subcategory', 'Companies (primary)'], [...bySub].sort().map(([k, v]) => [k, v]));

h('### Placed from their description (the source gave no sector): to check by eye');
table(['Company', 'Placed in', 'Because'], placed.filter(({ r }) => /^its description/.test(r.basis ?? '')).map(({ c, r }) => [c.name, `${r.group} > ${subLabel(r.sub)}`, r.basis]));

h('### Still unclassified, with a description (no clear words in it)');
table(['Company', 'Its description'], noGroup.filter(({ c }) => c.blurb || c.description).map(({ c }) => [c.name, String(c.blurb ?? c.description).replace(/\s+/g, ' ').slice(0, 110)]));
p('');
p(`And ${noGroup.filter(({ c }) => !(c.blurb || c.description)).length} with no description at all: ${noGroup.filter(({ c }) => !(c.blurb || c.description)).map(({ c }) => c.name).join(', ')}.`);

h('### Possible duplicates');
const norm = (s) => String(s ?? '').toLowerCase().replace(/\b(pty|ltd|limited|inc|group|australia|labs?|technologies|technology)\b/g, '').replace(/[^a-z0-9]/g, '');
const domain = (u) => { try { return new URL(/^https?:/.test(u) ? u : `https://${u}`).hostname.replace(/^www\./, '').toLowerCase(); } catch { return ''; } };
const groups = new Map();
for (const c of companies) for (const key of [`name:${norm(c.name)}`, c.website ? `site:${domain(c.website)}` : null]) if (key && key.length > 6) groups.set(key, [...(groups.get(key) ?? []), c]);
const dupes = [...groups].filter(([, v]) => v.length > 1);
if (!dupes.length) p('None: no two companies share a name (ignoring "Pty Ltd" and the like) or a website address.');
else table(['Shared', 'Companies'], dupes.map(([k, v]) => [k, v.map((c) => `${c.name} (${c.city ?? '?'})`).join('; ')]));

h('### Closed, acquired or sold');
table(['Company', 'Status on record', 'On the map list?', 'Note'], companies.filter((c) => c.company_status && c.company_status !== 'active').map((c) => [c.name, c.company_status, c.show_on_map ? 'yes' : 'no', String(c.status_note ?? c.notes ?? '').slice(0, 70)]));

h('### Locations: a pin that disagrees with its own state');
// Rough boxes (south, west, north, east) of each state and territory, a little generous: a pin outside its own state's box is for a person to look at, not necessarily wrong.
const BOX = { NSW: [-37.6, 140.9, -28.1, 153.7], VIC: [-39.3, 140.9, -33.9, 150.1], QLD: [-29.3, 137.9, -9.0, 153.7], SA: [-38.2, 128.9, -25.9, 141.1], WA: [-35.2, 112.8, -13.6, 129.1], TAS: [-43.8, 143.7, -39.5, 148.6], NT: [-26.1, 128.9, -10.8, 138.1], ACT: [-35.97, 148.7, -35.1, 149.4] };
const off = companies.filter((c) => Number.isFinite(c.lat) && Number.isFinite(c.lng) && BOX[c.state] && !(c.lat >= BOX[c.state][0] && c.lat <= BOX[c.state][2] && c.lng >= BOX[c.state][1] && c.lng <= BOX[c.state][3]));
p(`${companies.filter((c) => Number.isFinite(c.lat) && Number.isFinite(c.lng)).length} companies have coordinates; **${off.length}** sit outside the rough box of the state on record.`);
if (off.length) table(['Company', 'State on record', 'City', 'Coordinates', 'Place known as'], off.map((c) => [c.name, c.state, c.city, `${c.lat}, ${c.lng}`, c.location_precision]));

h('### How old is what we know');
const age = (c) => (c.last_verified_at ? (asOf - Date.parse(c.last_verified_at)) / day : null);
p(`- Last verified within 90 days: **${companies.filter((c) => age(c) != null && age(c) <= 90).length}**; 90 to 180 days: **${companies.filter((c) => age(c) != null && age(c) > 90 && age(c) <= 180).length}**; over 180 days: **${companies.filter((c) => age(c) != null && age(c) > 180).length}**; never: **${companies.filter((c) => age(c) == null).length}**.`);

// ---------------- jobs ----------------
h('## Jobs');
const byStatus = {};
for (const j of jobs) byStatus[j.status] = (byStatus[j.status] ?? 0) + 1;
const open = jobs.filter((j) => j.status === 'open');
const companyIds = new Set(companies.map((c) => c.id));
const vcIds = new Set(investors.map((i) => `vc:${i.id}`).concat(investors.map((i) => i.id)));
p(`- **${jobs.length}** roles on record: ${Object.entries(byStatus).map(([k, v]) => `${v} ${k}`).join(', ')}.`);
const confirmed = (j) => (asOf - Date.parse(j.last_confirmed_at ?? j.retrieved_at)) / day;
p(`- Of the ${open.length} open: confirmed in the employer's own feed within 2 days **${open.filter((j) => confirmed(j) <= 2).length}**, within ${STALE_DAYS} days **${open.filter((j) => confirmed(j) <= STALE_DAYS).length}**, older **${open.filter((j) => confirmed(j) > STALE_DAYS).length}** (these leave the board).`);
const noCompany = open.filter((j) => !companyIds.has(j.company_id) && !vcIds.has(j.company_id));
p(`- Open roles whose company is not in the directory: **${noCompany.length}**${noCompany.length ? ` (${[...new Set(noCompany.map((j) => j.company_id))].join(', ')})` : ''}.`);
p(`- Open roles with no https apply link: **${open.filter((j) => !/^https:\/\//.test(j.apply_url ?? '')).length}**; with a generic title ("talent community", "careers"): **${open.filter((j) => isGenericListing(j.title)).length}**.`);
const dup = new Map();
for (const j of open) { const k = `${j.company_id}|${String(j.title).toLowerCase().replace(/[^a-z0-9]/g, '')}|${[...(j.locations ?? [j.location])].sort().join(';').toLowerCase()}`; dup.set(k, [...(dup.get(k) ?? []), j]); }
const dupJobs = [...dup.values()].filter((v) => v.length > 1);
p(`- Open roles that repeat (same company, title and place): **${dupJobs.length}** groups${dupJobs.length ? ': ' + dupJobs.slice(0, 12).map((v) => `${v[0].company_id} "${v[0].title}" x${v.length}`).join('; ') : ''}.`);
const urls = new Map();
for (const j of open) if (j.canonical_url) urls.set(j.canonical_url, (urls.get(j.canonical_url) ?? 0) + 1);
p(`- Open roles sharing one web address: **${[...urls.values()].filter((n) => n > 1).length}**.`);
p(`- Roles the employer's own feed said a description for (kept as early-career facts): **${open.filter((j) => j.signals).length}** of ${open.length}, so far. The others are read by title, kind of employment and team (the feeds of Greenhouse, BambooHR, Breezy, Teamtailor and Rippling carry no description).`);

h('### Early-career roles, as the classification reads them today');
const cards = new Map(companies.map((c) => [c.id, { name: c.name, slug: c.slug, city: c.city, sector: c.sector, stage: c.stage, website: c.website, investors: c.investors, kind: 'company' }]));
const shown = open.map((j) => presentJob(j, cards.get(j.company_id) ?? null, asOf));
const stage = (s, k) => shown.filter((j) => j.career.stage === s && (!k || j.career.certainty === k)).length;
table(['Graduate and early career (all)', 'Internship', 'Junior or entry level', 'of which stated by the listing', 'of which likely (by the kind of role)'], [[shown.filter((j) => j.career.stage).length, stage('intern'), stage('junior') + stage('graduate'), shown.filter((j) => j.career.certainty === 'stated').length, shown.filter((j) => j.career.certainty === 'likely').length]]);
p('');
p(`Before this work the same title-only reading found ${shown.filter((j) => ['intern', 'graduate', 'junior'].includes(j.level)).length} early-career roles of ${open.length}.`);

await writeFile(out, `${lines.join('\n')}\n`, 'utf8');
console.log(`written ${out} (${lines.length} lines)`);
