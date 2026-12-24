// The Community kept in Postgres (src/network/store.js, openDatabaseStore; db/migrations/0002_network_collections.sql): the reason it can be open on Render, whose free disk is erased on
// every restart and deploy.
//
// These tests use the real `pg` driver against a real Postgres (PGlite: Postgres itself, compiled to WebAssembly, served over a local socket), kept in a folder on disk, so "the server restarts"
// is tested for real: the app, its connection pool and the Postgres process are all stopped and started again, and only the folder is the same. What they cannot show is Neon itself (TLS,
// suspending an idle database): docs/database.md gives the owner the check to run against the real one.
import { describe, it, expect, afterEach, vi } from 'vitest';
import request from 'supertest';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { createApp } from '../src/app.js';
import { createNetwork } from '../src/network/index.js';
import { openDatabase } from '../src/db/database.js';
import { openDatabaseStore, openStore } from '../src/network/store.js';
import { exportCommunity, importCommunity, countsOf, checkImport } from '../src/db/communityTransfer.js';
import { fixture, removeTempDirs } from './helpers/catalog.js';

// Each test starts a Postgres (WebAssembly) of its own, which takes a few seconds alone and much longer while the rest of the suite is running beside it: a slow run must not read as a failure.
vi.setConfig({ testTimeout: 240000 });
const KEY = 'test-admin-key';
const admin = { 'x-admin-key': KEY };
const PASSWORD = 'a-long-enough-password';
const cleanup = [];
afterEach(async () => { await removeTempDirs(); while (cleanup.length) await cleanup.pop()(); });
const quiet = { log() {}, warn() {}, error() {} };
const recording = () => { const lines = []; return { lines, log: (m) => lines.push(String(m)), warn: (m) => lines.push(String(m)), error: (m) => lines.push(String(m)) }; };

let savedKey;
const withAdminKey = () => { savedKey = process.env.ADMIN_KEY; process.env.ADMIN_KEY = KEY; cleanup.push(async () => { if (savedKey === undefined) delete process.env.ADMIN_KEY; else process.env.ADMIN_KEY = savedKey; }); };
const newDir = async () => { const d = await mkdtemp(path.join(os.tmpdir(), 'au-community-')); cleanup.push(() => rm(d, { recursive: true, force: true })); return d; };

// A Postgres on a local port whose data lives in `dir`. `stop()` shuts it down, as a restart would; start again with the same dir to see what survived.
async function postgres(dir) {
  const pglite = await PGlite.create(dir);
  const server = new PGLiteSocketServer({ db: pglite, port: 0, host: '127.0.0.1', maxConnections: 4 }) // (two pools are open at once in the two-servers test; one transaction at a time runs);
  await server.start();
  const url = `postgresql://postgres:postgres@127.0.0.1:${server.server.address().port}/postgres`;
  let stopped = false;
  const stop = async () => { if (stopped) return; stopped = true; await server.stop(); await pglite.close(); };
  cleanup.push(stop);
  return { url, stop };
}

// The whole site over a database at `url`, as the server builds it at boot on Render: no disk, DATABASE_URL set.
async function site(url, { env = {}, log = quiet } = {}) {
  const f = await fixture(3);
  const db = openDatabase({ url, max: 2, log: quiet });
  cleanup.push(async () => { await db.close?.(); });
  const network = createNetwork({ env: { RENDER: 'true', ...env }, db, log, curatedEvents: [], curatedJobsRows: [], limits: { signups: 1000, logins: 1000, accountLogins: 1000 } });
  return { app: createApp({ catalog: f.catalog, network }), network, db };
}
// The restart: everything in memory is gone (the app, its connections, the database process); only the data folder is the same.
async function restart(running, dir, options) {
  await running.site.db.close();
  await running.pg.stop();
  const pg = await postgres(dir);
  return { pg, site: await site(pg.url, options) };
}

const auth = (token) => ({ Authorization: `Bearer ${token}` });
const signUp = (app, over = {}) => request(app).post('/api/auth/signup').send({ name: 'Ada Example', email: 'ada@example.com', password: PASSWORD, ...over });
const signIn = (app, over = {}) => request(app).post('/api/auth/signin').send({ email: 'ada@example.com', password: PASSWORD, ...over });

describe('the Community on a server with a database and no disk (Render)', () => {
  it('is open, says where it keeps things, and is closed only where there is neither a database nor a disk', async () => {
    withAdminKey();
    const pg = await postgres(await newDir());
    const { app, network } = await site(pg.url);
    expect(network).toMatchObject({ available: true, storage: 'database', reason: null });
    expect((await request(app).get('/api/network/status')).body).toMatchObject({ available: true, reason: null, founding: { open: true, durable: true } });
    const out = await request(app).get('/api/admin/network/storage').set(admin);
    expect(out.body).toMatchObject({ available: true, storage: 'database', durable: true, database_problem: null });
    expect(out.body.counts).toMatchObject({ members: 0, posts: 0, replies: 0 });

    // no database and no disk: closed, in plain words (no setting names), as before
    const f = await fixture(3);
    const shut = createNetwork({ env: { RENDER: 'true' }, db: null, curatedEvents: [], curatedJobsRows: [] });
    expect(shut).toMatchObject({ available: false, storage: null });
    expect(shut.reason).toMatch(/not open yet/);
    expect(shut.reason).not.toMatch(/NETWORK_DATA_DIR|DATABASE_URL/);
    const status = await request(createApp({ catalog: f.catalog, network: shut })).get('/api/network/status');
    expect(status.body.available).toBe(false);

    // a disk that was named wins over the database (the owner chose it), and a developer's own computer needs neither
    expect(createNetwork({ env: { RENDER: 'true', NETWORK_DATA_DIR: '/var/data/network' }, db: network.database, curatedEvents: [], curatedJobsRows: [] })).toMatchObject({ available: true, storage: 'disk' });
    expect(createNetwork({ memory: true, curatedEvents: [], curatedJobsRows: [] })).toMatchObject({ available: true, storage: 'memory' });
    // closed by hand still closes it, database or not
    expect(createNetwork({ env: { RENDER: 'true', NETWORK_ENABLED: '0' }, db: network.database, curatedEvents: [], curatedJobsRows: [] })).toMatchObject({ available: false, storage: null });
  });

  it('is closed, and the owner can see why, when DATABASE_URL cannot be used', async () => {
    withAdminKey();
    const f = await fixture(3);
    const lines = recording();
    const network = createNetwork({ env: { RENDER: 'true', DATABASE_URL: 'http://not-a-database.example/x' }, log: lines, curatedEvents: [], curatedJobsRows: [] });
    expect(network).toMatchObject({ available: false, storage: null });
    expect(network.databaseProblem).toMatch(/must start with postgresql/);
    const app = createApp({ catalog: f.catalog, network });
    const res = await signUp(app);
    expect(res.status).toBe(503);
    expect(res.body.code).toBe('network_unavailable');
    expect(JSON.stringify(res.body)).not.toMatch(/not-a-database/);
    expect((await request(app).get('/api/admin/network/storage').set(admin)).body).toMatchObject({ available: false, storage: null, counts: null });
    expect(lines.lines.join('\n')).not.toMatch(/not-a-database/); // the address is never logged
    expect((await request(app).get('/api/events')).status).toBe(200); // the public sections do not need an account or storage
    expect((await request(app).get('/api/jobs')).status).toBe(200);
  });

  it('keeps accounts, sessions, posts, replies and likes across a restart: the same person signs in again, a session carries on, a sign-out stays signed out', async () => {
    withAdminKey();
    const dir = await newDir();
    let running = { pg: await postgres(dir) };
    running.site = await site(running.pg.url);

    // a new person signs up, posts, is replied to and liked
    const up = await signUp(running.site.app);
    expect(up.status, JSON.stringify(up.body)).toBe(201);
    expect(JSON.stringify(up.body)).not.toMatch(/password|scrypt/i);
    const phone = up.body.token;
    expect((await request(running.site.app).get('/api/account').set(auth(phone))).body.member.email).toBe('ada@example.com');
    const made = await request(running.site.app).post('/api/feed').set(auth(phone)).send({ topic: 'idea', body: 'A post that must survive a restart of the server.' });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const postId = made.body.post.id;
    expect((await request(running.site.app).post(`/api/feed/${postId}/replies`).set(auth(phone)).send({ body: 'A reply that must survive too.' })).status).toBe(201);
    expect((await request(running.site.app).put(`/api/feed/${postId}/like`).set(auth(phone))).status).toBe(200);

    // a second device signs in, then signs out again before the restart
    const laptop = (await signIn(running.site.app)).body.token;
    expect(laptop).toBeTruthy();
    expect((await request(running.site.app).post('/api/auth/signout').set(auth(laptop))).status).toBe(204);
    expect((await request(running.site.app).get('/api/account').set(auth(laptop))).status).toBe(401);
    const before = (await request(running.site.app).get('/api/admin/network/storage').set(admin)).body.counts;
    expect(before).toMatchObject({ members: 1, posts: 1, replies: 1, likes: 1 });

    // ---- the restart ----
    running = await restart(running, dir);

    const status = await request(running.site.app).get('/api/network/status');
    expect(status.body).toMatchObject({ available: true, reason: null });
    expect((await request(running.site.app).get('/api/admin/network/storage').set(admin)).body.counts).toEqual(before); // nothing lost, nothing added
    // the session from before the restart still works; the signed-out one still does not
    expect((await request(running.site.app).get('/api/account').set(auth(phone))).body.member.email).toBe('ada@example.com');
    expect((await request(running.site.app).get('/api/account').set(auth(laptop))).status).toBe(401);
    // a returning user signs in with the same password; a wrong password and a stranger are refused the same way
    const again = await signIn(running.site.app);
    expect(again.status, JSON.stringify(again.body)).toBe(200);
    expect(again.body.member.email).toBe('ada@example.com');
    const wrong = await signIn(running.site.app, { password: 'not-the-right-password' });
    const stranger = await signIn(running.site.app, { email: 'nobody@example.com' });
    expect([wrong.status, stranger.status]).toEqual([401, 401]);
    expect(wrong.body.error).toBe(stranger.body.error);
    // the email is still taken
    expect((await signUp(running.site.app, { name: 'Someone Else' })).body.error).toMatch(/already an account/);
    // the community's own content is back
    const thread = await request(running.site.app).get(`/api/feed/${postId}`).set(auth(phone));
    expect(JSON.stringify(thread.body)).toContain('A post that must survive a restart');
    expect(JSON.stringify(thread.body)).toContain('A reply that must survive too');
    expect(JSON.stringify((await request(running.site.app).get('/api/feed')).body)).toContain('A post that must survive a restart');

    // new activity after the restart is kept through a second one, beside the old
    expect((await signUp(running.site.app, { name: 'Grace Example', email: 'grace@example.com' })).status).toBe(201);
    expect((await request(running.site.app).post('/api/auth/signout').set(auth(again.body.token))).status).toBe(204);
    running = await restart(running, dir);
    expect((await request(running.site.app).get('/api/admin/network/storage').set(admin)).body.counts).toMatchObject({ members: 2, posts: 1, replies: 1, likes: 1 });
    expect((await signIn(running.site.app, { email: 'grace@example.com' })).status).toBe(200);
    expect((await request(running.site.app).get('/api/account').set(auth(again.body.token))).status).toBe(401); // the sign-out before the second restart held
    expect((await request(running.site.app).get('/api/account').set(auth(phone))).status).toBe(200);
  });

  it('stores only a password hash and a hash of each session token, never the password or the token', async () => {
    const pg = await postgres(await newDir());
    const { app, db } = await site(pg.url);
    const up = await signUp(app);
    expect(up.status).toBe(201);
    const { rows } = await db.query("select name, data::text as text from network_collections where name in ('members', 'sessions')");
    const all = rows.map((r) => r.text).join('\n');
    expect(all).not.toContain(PASSWORD);
    expect(all).not.toContain(up.body.token);
    expect(all).toContain('scrypt$');
    expect(JSON.parse(rows.find((r) => r.name === 'sessions').text)[0].token_sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it('keeps the public sections open to everyone with no account, whether or not storage is working', async () => {
    const pg = await postgres(await newDir());
    const { app } = await site(pg.url);
    for (const url of ['/api/startups', '/api/events', '/api/jobs', '/api/network/status', '/api/feed']) expect((await request(app).get(url)).status, url).toBe(200);
    expect((await request(app).get('/api/account')).status).toBe(401); // only the members' own things need a session
  });
});

describe('the database store', () => {
  const connect = async (url) => { const db = openDatabase({ url, max: 2, log: quiet }); cleanup.push(async () => { await db.close?.(); }); return db; };

  it('writes only the kinds of record a change touched, in one transaction, and a fresh store reads them back', async () => {
    const pg = await postgres(await newDir());
    const db = await connect(pg.url);
    const a = await openDatabaseStore({ db, log: quiet });
    await a.change((d) => { d.members.push({ id: 'm_1', email: 'a@example.com', password_hash: 'x' }); });
    await a.change((d) => { d.posts.push({ id: 'p_1', body: 'hello' }); });
    await a.change(() => {}); // nothing changed: nothing written
    expect((await db.query('select name, version from network_collections order by name')).rows).toEqual([{ name: 'members', version: 1 }, { name: 'posts', version: 1 }]);
    await a.change((d) => { d.posts.push({ id: 'p_2', body: 'again' }); });
    expect((await db.query("select version from network_collections where name = 'posts'")).rows[0].version).toBe(2);
    expect((await db.query("select version from network_collections where name = 'members'")).rows[0].version).toBe(1); // untouched
    const b = await openDatabaseStore({ db: await connect(pg.url), log: quiet });
    expect(b.read().members.map((m) => m.id)).toEqual(['m_1']);
    expect(b.read().posts.map((p) => p.id)).toEqual(['p_1', 'p_2']);
    expect(b.read().replies).toEqual([]);
  });

  it('keeps nothing of a change that fails halfway, in memory or in the database, and takes the next one', async () => {
    const pg = await postgres(await newDir());
    const db = await connect(pg.url);
    const store = await openDatabaseStore({ db, log: quiet });
    await store.change((d) => { d.posts.push({ id: 'p_1' }); });
    await expect(store.change((d) => { d.posts.push({ id: 'p_2' }); d.members.push({ id: 'm_1' }); throw new Error('boom'); })).rejects.toThrow('boom');
    expect(store.read().posts).toHaveLength(1);
    expect(store.read().members).toHaveLength(0);
    expect((await db.query("select data from network_collections where name = 'posts'")).rows[0].data).toEqual([{ id: 'p_1' }]);
    expect((await db.query("select 1 from network_collections where name = 'members'")).rows).toHaveLength(0);
    await store.change((d) => { d.posts.push({ id: 'p_3' }); });
    expect(store.read().posts.map((p) => p.id)).toEqual(['p_1', 'p_3']);
  });

  it('takes changes one at a time, so twenty-five at once do not lose one', async () => {
    const pg = await postgres(await newDir());
    const db = await connect(pg.url);
    const store = await openDatabaseStore({ db, log: quiet });
    await Promise.all(Array.from({ length: 25 }, (_, i) => store.change(async (d) => { await new Promise((r) => setTimeout(r, 1)); d.posts.push({ id: `p_${i}` }); })));
    expect(new Set(store.read().posts.map((p) => p.id)).size).toBe(25);
    expect((await db.query("select jsonb_array_length(data) as n from network_collections where name = 'posts'")).rows[0].n).toBe(25);
  });

  it('does not let two servers running at once overwrite each other (a deploy briefly runs the old and the new one together)', async () => {
    const pg = await postgres(await newDir());
    const oldServer = await openDatabaseStore({ db: await connect(pg.url), log: quiet });
    const newServer = await openDatabaseStore({ db: await connect(pg.url), log: quiet });
    await oldServer.change((d) => { d.members.push({ id: 'm_old', email: 'old@example.com', password_hash: 'x' }); });
    // the new server has not seen that member; it signs someone up on top of the older picture of the data
    await newServer.change((d) => { d.members.push({ id: 'm_new', email: 'new@example.com', password_hash: 'x' }); });
    expect(newServer.read().members.map((m) => m.id).sort()).toEqual(['m_new', 'm_old']); // it read again and made its change on top of the other's
    await oldServer.change((d) => { d.members.push({ id: 'm_third', email: 'third@example.com', password_hash: 'x' }); });
    const stored = (await (await connect(pg.url)).query("select data from network_collections where name = 'members'")).rows[0].data;
    expect(stored.map((m) => m.id).sort()).toEqual(['m_new', 'm_old', 'm_third']); // nobody was lost

    // a rule checked inside the change (one account per email) holds across the two servers too
    const rule = (email) => (d) => { if (d.members.some((m) => m.email === email)) throw Object.assign(new Error('taken'), { status: 400 }); d.members.push({ id: `m_${d.members.length}`, email, password_hash: 'x' }); };
    await oldServer.change(rule('same@example.com'));
    await expect(newServer.change(rule('same@example.com'))).rejects.toThrow('taken');
  });

  it('refuses a change, loses nothing and says so in plain words when the database cannot save, then carries on when it can', async () => {
    const pg = await postgres(await newDir());
    const real = await connect(pg.url);
    const lines = recording();
    let down = false;
    const db = new Proxy(real, { get(target, key) { if (key === 'withClient' && down) return () => Promise.reject(Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:5432 secret-host.neon.tech'), { code: 'ECONNREFUSED' })); return target[key]; } });
    const store = await openDatabaseStore({ db, log: lines });
    await store.change((d) => { d.posts.push({ id: 'p_1' }); });
    down = true;
    const err = await store.change((d) => { d.posts.push({ id: 'p_2' }); }).catch((e) => e);
    expect(err).toMatchObject({ status: 503, code: 'storage_unavailable' });
    expect(err.message).toMatch(/Nothing was lost/);
    expect(err.message).not.toMatch(/ECONNREFUSED|neon|127\.0\.0\.1/);
    expect(lines.lines.join('\n')).toMatch(/saving failed \(ECONNREFUSED\)/);
    expect(lines.lines.join('\n')).not.toMatch(/secret-host|neon\.tech|127\.0\.0\.1/); // the driver's message (it can name the host) is never logged
    expect(store.read().posts.map((p) => p.id)).toEqual(['p_1']); // not kept in memory either
    down = false;
    await store.change((d) => { d.posts.push({ id: 'p_3' }); });
    expect((await real.query("select data from network_collections where name = 'posts'")).rows[0].data).toEqual([{ id: 'p_1' }, { id: 'p_3' }]);
  });

  it('opens again on a later request if the database was down when the server started', async () => {
    withAdminKey();
    const pg = await postgres(await newDir());
    const real = openDatabase({ url: pg.url, max: 2, log: quiet });
    cleanup.push(async () => { await real.close?.(); });
    let down = true;
    const db = new Proxy(real, { get(target, key) { if (key === 'ready' && down) return () => Promise.reject(Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' })); return target[key]; } });
    const f = await fixture(3);
    const network = createNetwork({ env: { RENDER: 'true' }, db, log: quiet, curatedEvents: [], curatedJobsRows: [] });
    const app = createApp({ catalog: f.catalog, network });
    const first = await signUp(app);
    expect(first.status).toBe(503);
    expect(first.body.code).toBe('storage_unavailable');
    expect(first.body.error).not.toMatch(/ECONNREFUSED/);
    down = false;
    expect((await signUp(app)).status).toBe(201); // no restart needed
    expect((await signIn(app)).status).toBe(200);
  });

  it('is the same store the file store is: the same data in, the same reads out', async () => {
    const dir = await newDir();
    const file = await openStore({ dir });
    const pg = await postgres(await newDir());
    const database = await openDatabaseStore({ db: await connect(pg.url), log: quiet });
    const make = (d) => { d.members.push({ id: 'm_1', email: 'a@example.com', password_hash: 'x', skills: ['design'] }); d.posts.push({ id: 'p_1', body: 'hi', nested: { list: [1, 2, { three: 3 }] } }); };
    await file.change(make);
    await database.change(make);
    expect(database.read()).toEqual(file.read());
    const reopened = await openDatabaseStore({ db: await connect(pg.url), log: quiet });
    expect(reopened.read()).toEqual(file.read());
  });
});

describe('moving the community in and out of the database', () => {
  const sample = () => ({
    version: 1, members: [{ id: 'm_1', email: 'a@example.com', password_hash: 'scrypt$x' }, { id: 'm_2', email: 'b@example.com', password_hash: 'scrypt$y' }],
    posts: [{ id: 'p_1', author_id: 'm_1', body: 'hi' }], sessions: [], replies: [], likes: [], saved: [], reports: [], suggestions: [], events: [], jobs: [], audit: [], projects: [], interests: [], introductions: [],
  });

  it('imports a file store into an empty community, and exports it back out unchanged', async () => {
    const pg = await postgres(await newDir());
    const db = openDatabase({ url: pg.url, max: 2, log: quiet });
    cleanup.push(async () => { await db.close?.(); });
    expect(checkImport(sample())).toMatchObject({ ok: true });
    const dry = await importCommunity(db, sample());
    expect(dry).toMatchObject({ applied: false, counts: { members: 2, posts: 1 } });
    expect(dry.refused).toBeUndefined();
    expect(countsOf(await exportCommunity(db)).members).toBe(0); // a dry run wrote nothing
    expect(await importCommunity(db, sample(), { apply: true })).toMatchObject({ applied: true, counts: { members: 2, posts: 1 } });
    const out = await exportCommunity(db);
    expect(out.members).toEqual(sample().members);
    expect(out.posts).toEqual(sample().posts);
    // and the running community sees what was imported
    const store = await openDatabaseStore({ db, log: quiet });
    expect(store.read().members.map((m) => m.id)).toEqual(['m_1', 'm_2']);
  });

  it('never overwrites a community that already holds records, and refuses a file that is not an export', async () => {
    const pg = await postgres(await newDir());
    const db = openDatabase({ url: pg.url, max: 2, log: quiet });
    cleanup.push(async () => { await db.close?.(); });
    const store = await openDatabaseStore({ db, log: quiet });
    await store.change((d) => { d.members.push({ id: 'm_live', email: 'live@example.com', password_hash: 'scrypt$z' }); });
    const refused = await importCommunity(db, sample(), { apply: true });
    expect(refused).toMatchObject({ applied: false });
    expect(refused.refused).toMatch(/already holds records/);
    expect((await exportCommunity(db)).members.map((m) => m.id)).toEqual(['m_live']); // untouched
    expect((await importCommunity(db, sample())).refused).toMatch(/already holds records/); // a dry run says so too
    for (const bad of [null, [], 'text', { members: 'no' }, { surprise: [] }, { members: [{ id: 'm_1' }] }]) expect((await importCommunity(db, bad, { apply: true })).refused, JSON.stringify(bad)).toBeTruthy();
  });

  it('a file store written on a developer\'s computer can be imported and then signed in to on the server', async () => {
    withAdminKey();
    // the developer's computer: the file store
    const dir = await newDir();
    const f = await fixture(3);
    const local = createNetwork({ dir, db: null, curatedEvents: [], curatedJobsRows: [], limits: { signups: 1000 } });
    const localApp = createApp({ catalog: f.catalog, network: local });
    expect((await signUp(localApp)).status).toBe(201);
    const exported = JSON.parse(await readFile(path.join(dir, 'network.json'), 'utf8'));
    // the server: the database store
    const pg = await postgres(await newDir());
    const db = openDatabase({ url: pg.url, max: 2, log: quiet });
    cleanup.push(async () => { await db.close?.(); });
    expect((await importCommunity(db, exported, { apply: true })).applied).toBe(true);
    const network = createNetwork({ env: { RENDER: 'true' }, db, log: quiet, curatedEvents: [], curatedJobsRows: [] });
    const app = createApp({ catalog: f.catalog, network });
    expect((await signIn(app)).status).toBe(200);
  });
});
