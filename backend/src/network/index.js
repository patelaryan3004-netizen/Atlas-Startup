// The members' side of the site, opened: its store, its accounts, and whether it can honestly be open at all.
//
// It is open only where what people make can be kept past a restart. In this order:
//   1. NETWORK_DATA_DIR names a folder on a disk that survives restarts (or a test passes `dir`): the file store.
//   2. DATABASE_URL names a working Postgres database (Neon's free plan, docs/database.md): the database store. This is how it runs on Render, whose free disk is erased on every restart.
//   3. A developer's own computer with neither: a folder in backend/, which git ignores.
// On Render with none of these it is NOT open: accounts and posts kept on the erased disk would vanish. The API says so (503, "network_unavailable") and the pages say the community
// is not open yet. NETWORK_ENABLED=0 closes it by hand.
import path from 'node:path';
import { readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { openStore, openDatabaseStore, memoryStore } from './store.js';
import { createAuth } from './auth.js';
import { createFounding } from './founding.js';
import { openDatabase } from '../db/database.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_DIR = path.join(HERE, '..', '..', '.network');
export const EVENTS_FILE = path.join(HERE, '..', 'data', 'events.json');
export const JOBS_FILE = path.join(HERE, '..', 'data', 'jobs.json');
export const JOB_SOURCES_FILE = path.join(HERE, '..', 'data', 'job_sources.json');
export const JOB_SYNC_FILE = path.join(HERE, '..', 'data', 'job_sync_state.json');
export const INVESTORS_FILE = path.join(HERE, '..', 'data', 'investors.json');
export const JOB_LEDGER_FILES = {
  coverage: path.join(HERE, '..', 'data', 'job_coverage.json'),
  vc: path.join(HERE, '..', 'data', 'job_vc_boards.json'),
  health: path.join(HERE, '..', 'data', 'job_health.json'),
  leads: path.join(HERE, '..', 'data', 'job_leads.json'),
};

// A JSON file read again only when it has changed.
function watched(file) {
  let stamp = -1;
  let value = [];
  return () => {
    try {
      const m = statSync(file).mtimeMs;
      if (m !== stamp) { value = JSON.parse(readFileSync(file, 'utf8')); stamp = m; }
    } catch (e) { if (e.code !== 'ENOENT') throw e; value = []; stamp = -1; }
    return value;
  };
}

export function createNetwork({ dir, memory = false, env = process.env, now = Date.now, limits, eventsFile = EVENTS_FILE, curatedEvents, jobsFile = JOBS_FILE, curatedJobsRows, jobSourcesFile = JOB_SOURCES_FILE, jobSyncFile = JOB_SYNC_FILE, curatedJobSync, curatedInvestors, foundingDir, db, log = console } = {}) {
  const off = ['0', 'false', 'no', 'off'].includes(String(env.NETWORK_ENABLED ?? '').trim().toLowerCase());

  // The database, when the machine names one (DATABASE_URL: Neon's free Postgres, see docs/database.md): what must survive a restart is kept there. A test passes its own (or null); an in-memory community
  // never opens one. An address that cannot be used is not fatal: the server runs, says why in its log and to the owner (`databaseProblem`), and what needs a database says it cannot be kept.
  const opened = db !== undefined ? db : memory ? null : openDatabase({ url: env.DATABASE_URL, log });
  const databaseProblem = opened?.problem ?? null;
  const database = opened && !opened.problem ? opened : null;
  if (databaseProblem) log.error?.(`[db] DATABASE_URL is ignored: ${databaseProblem}`);

  // Where the community keeps what people make: 'memory', 'disk' (a folder), 'database', or nowhere (null: closed).
  let folder = dir ?? env.NETWORK_DATA_DIR ?? null;
  let storage = null;
  let reason = null;
  if (off) reason = 'The community has been closed by the site owner.';
  else if (memory) storage = 'memory';
  else if (folder) storage = 'disk';
  else if (database) storage = 'database';
  else if (env.RENDER) reason = 'The community is not open yet. It will open once the site has a safe place to keep accounts and posts, and this page will say so.';
  else { folder = DEFAULT_DIR; storage = 'disk'; }
  const available = reason === null;
  const events = curatedEvents ? () => curatedEvents : watched(eventsFile);
  const jobs = curatedJobsRows ? () => curatedJobsRows : watched(jobsFile);
  // The hourly sync's catalogue of employer boards and where each stands (jobsync/): what the board says about how current it is.
  const jobSources = curatedJobSync ? () => curatedJobSync.sources : watched(jobSourcesFile);
  const jobSyncState = curatedJobSync ? () => curatedJobSync.state : watched(jobSyncFile);
  // The sync's ledgers beside them (job_coverage, job_vc_boards, job_health, job_leads: models/jobDiscovery.js): which companies were looked at and what was found, the venture boards, how the
  // last refresh went. Only their totals reach a visitor (network/board.js).
  const ledgers = Object.fromEntries(Object.entries(JOB_LEDGER_FILES).map(([k, f]) => [k, curatedJobSync?.[k] ? () => curatedJobSync[k] : curatedJobSync ? () => [] : watched(f)]));
  const jobSync = () => ({ sources: jobSources(), state: jobSyncState(), coverage: ledgers.coverage(), vc: ledgers.vc(), health: ledgers.health(), leads: ledgers.leads() });

  // The investor directory, read as the hiring desk's second kind of employer: a venture firm's own vacancies (jobsync/employers.js).
  const investors = curatedInvestors ? () => curatedInvestors : watched(INVESTORS_FILE);

  // The founding-member list needs no account and no store of the community's: Postgres when there is a database (it lasts), else a small file in the network folder (it lasts only where that disk does).
  const founding = createFounding({ dir: foundingDir ?? folder ?? DEFAULT_DIR, db: database, durable: available && !memory, now, log });

  // The store is opened on first use. A failure is not remembered: the next request tries again (Neon wakes from sleep a moment after the first query, and a brief outage should not close the
  // community until the next restart).
  let ready = null;
  const open = () => {
    if (!available) return Promise.reject(Object.assign(new Error(reason), { status: 503, code: 'network_unavailable' }));
    ready ??= (async () => {
      const store = storage === 'memory' ? memoryStore() : storage === 'database' ? await openDatabaseStore({ db: database, log }) : await openStore({ dir: folder });
      return { store, auth: createAuth({ store, now, limits }) };
    })().catch((err) => { ready = null; throw err; });
    return ready;
  };

  return { available, reason, storage, open, events, jobs, jobSync, investors, founding, database, databaseProblem, now, dir: storage === 'disk' ? folder : null };
}
