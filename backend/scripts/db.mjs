// The owner's commands for the database (Neon's free Postgres; docs/database.md). Each reads DATABASE_URL from the environment or from backend/.env (a file git ignores: put it there with
// an editor, so the password is never typed into a command line or a shell history). Nothing here prints that address, the password or an email address.
//
//   npm run db:status                                   connects and says what is there (migrations applied, how many founding members): no addresses
//   npm run db:migrate                                  makes or updates the tables (the server also does this by itself when it starts)
//   npm run founding:import -- <file.json>              counts what importing an earlier list would do (a dry run)
//   npm run founding:import -- <file.json> --apply      imports it (safe to run twice: the same email is one person)
//   npm run community:status                            how many accounts, posts, replies... the community holds (counts only: no name, address or post is printed)
//   npm run community:export -- <file.json>             a private backup of the whole community (it holds emails and password hashes: keep it off git and out of chat)
//   npm run community:import -- <file.json>             a dry run: what putting an earlier copy in would do. Add --apply to do it. It only ever goes into a community that holds no records.
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDatabase } from '../src/db/database.js';
import { importFounding, rowsOf } from '../src/db/foundingImport.js';
import { makeId } from '../src/network/validate.js';
import { exportCommunity, importCommunity, countsOf } from '../src/db/communityTransfer.js';

const here = path.dirname(fileURLToPath(import.meta.url));

// A minimal .env reader: KEY=VALUE lines, optional quotes, # comments. Only DATABASE_URL is looked for, and only when it is not already in the environment.
async function loadDatabaseUrl() {
  if (process.env.DATABASE_URL !== undefined) return process.env.DATABASE_URL; // set in the environment (even to nothing, as the tests do): the file is not read
  try {
    for (const line of (await readFile(path.join(here, '..', '.env'), 'utf8')).split(/\r?\n/)) {
      const m = /^\s*DATABASE_URL\s*=\s*(.*?)\s*$/.exec(line);
      if (m) return m[1].replace(/^(['"])(.*)\1$/, '$2');
    }
  } catch (err) { if (err.code !== 'ENOENT') throw err; }
  return '';
}

const [command, ...args] = process.argv.slice(2);
const fail = (message) => { console.error(message); process.exit(1); };

const opened = openDatabase({ url: await loadDatabaseUrl() });
if (!opened) fail('DATABASE_URL is not set. Put it in backend/.env (one line: DATABASE_URL=...) or in the environment. See docs/database.md.');
if (opened.problem) fail(opened.problem);
const db = opened;

try {
  if (command === 'migrate') {
    const { applied } = await db.ready();
    console.log(applied.length ? `Applied: ${applied.join(', ')}` : 'Already up to date.');
  } else if (command === 'status') {
    const { rows: [v] } = await db.query('select version() as v, current_database() as d');
    console.log(`Connected to database "${v.d}" (${v.v.split(' ').slice(0, 2).join(' ')}), over TLS.`);
    const has = async (t) => (await db.query('select to_regclass($1) as r', [t])).rows[0].r !== null;
    if (await has('schema_migrations')) console.log('Migrations applied:', (await db.query('select name from schema_migrations order by name')).rows.map((r) => r.name).join(', ') || 'none');
    else console.log('No migrations applied yet: run npm run db:migrate (or start the server).');
    if (await has('founding_members')) console.log('Founding members:', (await db.query('select count(*)::int as n from founding_members')).rows[0].n);
    if (await has('network_collections')) console.log('Community records:', Object.entries(countsOf(await exportCommunity(db))).map(([k, n]) => `${k} ${n}`).join(', '));
  } else if (command === 'founding-import') {
    const file = args.find((a) => !a.startsWith('--'));
    if (!file) fail('Say which file: npm run founding:import -- path/to/founding-export.json [--apply]');
    const rows = rowsOf(JSON.parse((await readFile(file, 'utf8')).replace(/^\uFEFF/, ''))); // Windows PowerShell saves a byte-order mark first
    const apply = args.includes('--apply');
    const counts = await importFounding(db, rows, { apply, makeId });
    console.log(apply ? 'Imported.' : 'Dry run (nothing written; add --apply to import).');
    console.table(counts);
  } else if (command === 'community-status') {
    await db.ready();
    console.log('Where the community keeps its records: Postgres, table network_collections.');
    console.table(countsOf(await exportCommunity(db)));
  } else if (command === 'community-export') {
    const file = args.find((a) => !a.startsWith('--'));
    if (!file) fail('Say where to save it: npm run community:export -- path/to/community-backup.json');
    const data = await exportCommunity(db);
    await writeFile(file, `${JSON.stringify(data)}\n`, { flag: 'wx', mode: 0o600 }); // never over an existing file
    console.log('Saved. It holds email addresses and password hashes: keep it private (not in git, not in chat).');
    console.table(countsOf(data));
  } else if (command === 'community-import') {
    const file = args.find((a) => !a.startsWith('--'));
    if (!file) fail('Say which file: npm run community:import -- path/to/community-backup.json [--apply]');
    const apply = args.includes('--apply');
    const out = await importCommunity(db, JSON.parse((await readFile(file, 'utf8')).replace(/^\uFEFF/, '')), { apply });
    if (out.refused) { console.log(`Nothing was imported. ${out.refused}`); if (out.counts) console.table(out.counts); process.exitCode = 1; }
    else { console.log(out.applied ? 'Imported.' : 'Dry run (nothing written; add --apply to import).'); console.table(out.counts); }
  } else {
    fail('Commands: migrate | status | founding-import <file> [--apply] | community-status | community-export <file> | community-import <file> [--apply]');
  }
} catch (err) {
  if (err instanceof SyntaxError) fail('That file is not valid JSON: save the admin export again.');
  if (err?.code === 'ENOENT') fail('That file was not found.');
  fail(`Failed (${err?.code ?? err?.name ?? 'error'}). Check that DATABASE_URL is right and the database is reachable.`);
} finally {
  await db.close();
}
