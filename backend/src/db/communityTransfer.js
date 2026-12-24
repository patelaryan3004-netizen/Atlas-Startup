// Taking the community's records out of the database (a backup the owner keeps) and putting an earlier copy in (what a developer's file store, or a backup, held).
//
// The file has the same shape as the file store's network.json: one list for each kind of record. It holds EMAIL ADDRESSES AND PASSWORD HASHES (and every post), so it is private: the
// commands that write it make it readable by its owner only, never overwrite an existing file, and print counts and never a name, an address or a post.
//
// Importing never overwrites or deletes anything: it only goes ahead on a community that holds no records yet, and says so and stops otherwise (merging two communities by guesswork could
// give one person's posts to another account).
import { emptyData } from '../network/store.js';

// The kinds of record, and the ones that mean "this community has people in it".
export const COLLECTIONS = Object.keys(emptyData()).filter((k) => Array.isArray(emptyData()[k]));
const RECORDS = ['members', 'sessions', 'posts', 'replies', 'likes', 'saved', 'reports', 'suggestions', 'projects', 'interests', 'introductions'];

export const countsOf = (data) => Object.fromEntries(COLLECTIONS.map((k) => [k, Array.isArray(data?.[k]) ? data[k].length : 0]));
const total = (counts) => RECORDS.reduce((n, k) => n + (counts[k] ?? 0), 0);

// Everything the database holds, in the file store's shape.
export async function exportCommunity(db) {
  await db.ready();
  const { rows } = await db.query('select name, data from network_collections order by name');
  const out = emptyData();
  for (const row of rows) out[row.name] = row.data;
  return out;
}

// What a file would put in: its counts, or the reason it cannot be imported.
export function checkImport(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, reason: 'The file is not a community export (it should be an object with a list for each kind of record).' };
  for (const key of Object.keys(input)) {
    if (key === 'version') continue;
    if (!COLLECTIONS.includes(key)) return { ok: false, reason: `The file has a kind of record this site does not know ("${key.slice(0, 40)}").` };
    if (!Array.isArray(input[key])) return { ok: false, reason: `"${key}" in the file is not a list.` };
  }
  const bad = (input.members ?? []).find((m) => !m || typeof m.id !== 'string' || typeof m.email !== 'string' || typeof m.password_hash !== 'string');
  if (bad !== undefined) return { ok: false, reason: 'A member in the file has no id, email or password hash: it is not a community export.' };
  return { ok: true, counts: countsOf(input) };
}

// A dry run unless `apply`. Returns { applied, counts } or { applied: false, refused } (nothing written).
export async function importCommunity(db, input, { apply = false } = {}) {
  const checked = checkImport(input);
  if (!checked.ok) return { applied: false, refused: checked.reason };
  await db.ready();
  if (!apply) {
    const here = countsOf(await exportCommunity(db));
    return total(here) > 0
      ? { applied: false, counts: checked.counts, refused: 'The community in the database already holds records, so nothing can be imported into it (nothing is ever overwritten).' }
      : { applied: false, counts: checked.counts };
  }
  return db.withClient(async (client) => {
    await client.query('begin');
    try {
      await client.query('lock table network_collections in exclusive mode'); // two imports, or an import and a sign-up, cannot both pass the check below
      const { rows } = await client.query('select name, data from network_collections');
      const here = countsOf(Object.fromEntries(rows.map((r) => [r.name, r.data])));
      if (total(here) > 0) {
        await client.query('rollback');
        return { applied: false, counts: checked.counts, refused: 'The community in the database already holds records, so nothing can be imported into it (nothing is ever overwritten).' };
      }
      for (const name of COLLECTIONS) {
        if (!(input[name]?.length)) continue; // an empty list needs no row: the server treats a missing row as empty
        await client.query(
          'insert into network_collections (name, data, version) values ($1, $2::jsonb, 1) on conflict (name) do update set data = excluded.data, version = network_collections.version + 1, updated_at = now()',
          [name, JSON.stringify(input[name])],
        );
      }
      await client.query('commit');
      return { applied: true, counts: checked.counts };
    } catch (err) {
      await client.query('rollback').catch(() => {});
      throw err;
    }
  });
}
