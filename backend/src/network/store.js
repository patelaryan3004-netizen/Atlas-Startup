// Where the members' side of the site keeps what people made: accounts, sessions, posts, replies, saved things, reports and suggestions.
//
// Every part of the community reads and writes through the same two calls: `read()` (the current data, never changed by the caller) and `change(fn)` (a copy to change, kept only if
// `fn` finishes and the copy was saved, one change at a time). Three stores answer them:
//
//   * the DATABASE store (below): Postgres (Neon's free plan, see docs/database.md). This is what runs on Render, whose free plan erases its disk on every restart or deploy.
//   * the FILE store: one JSON file, written whole and atomically (a temporary file, then a rename). It is for a developer's own computer and for any machine that really has a disk
//     that survives restarts (NETWORK_DATA_DIR).
//   * the MEMORY store: for a test that does not want either.
//
// THE LIMIT THAT MATTERS: a community kept on a disk that is erased would lose everyone's accounts and posts without a word. So the site is only open where one of the first two is
// available (see createNetwork in index.js); where neither is, the whole members' side says it is not open yet, rather than take posts it cannot keep.
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import path from 'node:path';
import { ApiError } from './validate.js';
import { errorCode } from '../db/database.js';

const FILE = 'network.json';
export const emptyData = () => ({
  version: 1, members: [], sessions: [], posts: [], replies: [], likes: [], saved: [], reports: [], suggestions: [], events: [], jobs: [], audit: [],
  projects: [], interests: [], introductions: [],
});

export async function openStore({ dir }) {
  const target = path.join(dir, FILE);
  let data;
  try {
    data = { ...emptyData(), ...JSON.parse(await readFile(target, 'utf8')) };
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
    data = emptyData();
  }
  let queue = Promise.resolve();

  async function persist(next) {
    await mkdir(dir, { recursive: true });
    const tmp = `${target}.${process.pid}.tmp`;
    await writeFile(tmp, `${JSON.stringify(next)}\n`, { mode: 0o600 });
    await rename(tmp, target);
  }

  return {
    kind: 'disk',
    file: target,
    // The current data. Callers read it and never change it.
    read: () => data,
    // Makes a change: `fn` gets a copy to change and may return a value. If it throws, nothing is kept. The next change waits for this one.
    change(fn) {
      const run = async () => {
        const draft = structuredClone(data);
        const result = await fn(draft);
        await persist(draft);
        data = draft;
        return result;
      };
      const done = queue.then(run, run);
      queue = done.catch(() => {});
      return done;
    },
  };
}

// A store that lives in memory only, for a test that does not want a folder.
export function memoryStore() {
  let data = emptyData();
  let queue = Promise.resolve();
  return {
    kind: 'memory',
    file: null,
    read: () => data,
    change(fn) {
      const run = async () => {
        const draft = structuredClone(data);
        const result = await fn(draft);
        data = draft;
        return result;
      };
      const done = queue.then(run, run);
      queue = done.catch(() => {});
      return done;
    },
  };
}

// ---------- the database store ----------

// What a visitor is told when the database cannot take a change. The database's own message is never shown or logged (it can name the host): only its short code goes to the log.
const cannotSave = () => new ApiError(503, 'The community could not save that right now. Nothing was lost; please try again in a little while.', 'storage_unavailable');
const cannotOpen = () => new ApiError(503, 'The community cannot reach its storage right now. Please try again in a little while.', 'storage_unavailable');
const clash = Object.assign(new Error('another server saved first'), { code: 'NETWORK_VERSION_CLASH' });
const CLASH_RETRIES = 3;

// The store on a Postgres database (src/db/database.js), in the table network_collections (db/migrations/0002_network_collections.sql): one row for each kind of record, holding that kind's
// whole list as JSON.
//
//   * Everything is read into memory when the store opens, so reading costs no query, and `read()` is the same plain object the other stores give.
//   * A change is made on a copy, as always. Only the kinds of record the change actually touched are written back, all inside ONE transaction: either all of them are saved or none is
//     (and then neither the database nor memory has the change, and the person is told it was not saved).
//   * Each row has a version. A write says which version it started from and is refused if the row has moved on: that is what happens if a second server runs beside this one for a
//     moment (Render starts the new version of the site before it stops the old one). The store then reads the database again and makes the same change again on top of what the
//     other server saved, so neither one's accounts or posts are overwritten.
//   * If the database is down, the change is refused (503, "storage_unavailable"); it is never "saved" somewhere a restart erases.
export async function openDatabaseStore({ db, log = console }) {
  let data = emptyData();
  let versions = new Map(); // name -> the version of the row this server last read or wrote (absent: no row yet)
  let written = new Map(); // name -> the JSON this server knows the database holds for that name (or the empty list, when there is no row yet)
  let queue = Promise.resolve();

  // Reads every row. Used when the store opens and again after a clash.
  async function load() {
    await db.ready();
    const { rows } = await db.query('select name, data, version from network_collections');
    const next = emptyData();
    const nextVersions = new Map();
    for (const row of rows) { next[row.name] = row.data; nextVersions.set(row.name, row.version); }
    data = next;
    versions = nextVersions;
    written = new Map(Object.entries(next).map(([name, value]) => [name, JSON.stringify(value)]));
  }

  try { await load(); } catch (err) {
    log.error?.(`[community] could not open its storage (${errorCode(err)})`);
    throw cannotOpen();
  }

  // Writes the kinds of record in `changed` ([[name, json], ...]) in one transaction. Resolves to the new versions. Throws `clash` if any row had moved on.
  async function save(changed) {
    const next = new Map();
    await db.withClient(async (client) => {
      await client.query('begin');
      try {
        for (const [name, json] of changed) {
          const known = versions.get(name);
          const res = known === undefined
            ? await client.query('insert into network_collections (name, data, version) values ($1, $2::jsonb, 1) on conflict (name) do nothing returning version', [name, json])
            : await client.query('update network_collections set data = $2::jsonb, version = version + 1, updated_at = now() where name = $1 and version = $3 returning version', [name, json, known]);
          if (res.rows.length === 0) throw clash;
          next.set(name, res.rows[0].version);
        }
        await client.query('commit');
      } catch (err) {
        await client.query('rollback').catch(() => {});
        throw err;
      }
    });
    return next;
  }

  async function attempt(fn, left) {
    const draft = structuredClone(data);
    const result = await fn(draft); // a rule of the site (an ApiError) or a bug in `fn` is passed on as it is: nothing has been written yet
    const changed = [];
    for (const [name, value] of Object.entries(draft)) {
      const json = JSON.stringify(value);
      if (json !== written.get(name)) changed.push([name, json]);
    }
    if (changed.length) {
      let next;
      try { next = await save(changed); } catch (err) {
        if (err === clash) {
          try { await load(); } catch (reloadErr) { log.error?.(`[community] could not read its storage again (${errorCode(reloadErr)})`); throw cannotSave(); }
          if (left > 0) return attempt(fn, left - 1);
          log.warn?.('[community] a change kept clashing with another server and was refused');
          throw new ApiError(503, 'Something else changed at the same moment. Please try again.', 'storage_busy');
        }
        log.error?.(`[community] saving failed (${errorCode(err)})`);
        throw cannotSave();
      }
      for (const [name, json] of changed) { written.set(name, json); versions.set(name, next.get(name)); }
    }
    data = draft;
    return result;
  }

  return {
    kind: 'database',
    file: null,
    read: () => data,
    change(fn) {
      const run = () => attempt(fn, CLASH_RETRIES);
      const done = queue.then(run, run);
      queue = done.catch(() => {});
      return done;
    },
  };
}
