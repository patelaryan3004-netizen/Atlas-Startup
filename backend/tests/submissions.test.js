import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import request from 'supertest';
import app from '../src/app.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_PATH = path.join(__dirname, '..', 'src', 'data', 'submissions.json');

async function reset() {
  await writeFile(DATA_PATH, '[]\n', 'utf-8');
}

const ADMIN_KEY = 'test-admin-key';

beforeEach(() => {
  process.env.ADMIN_KEY = ADMIN_KEY;
  return reset();
});
afterAll(reset);

describe('POST /api/submissions', () => {
  it('rejects a submission missing name or description', async () => {
    const res = await request(app).post('/api/submissions').send({ name: 'Acme' });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/required/);
  });

  it('rejects blank/whitespace-only fields', async () => {
    const res = await request(app).post('/api/submissions').send({ name: '   ', description: 'Does things' });
    expect(res.status).toBe(400);
  });

  it('accepts a valid submission and persists it', async () => {
    const res = await request(app).post('/api/submissions').send({
      name: 'Acme Startup',
      description: 'Does things for people',
      website: 'https://acme.example',
      stage: 'Seed',
      email: 'founder@acme.example',
      hiringUrl: 'https://acme.example/careers',
    });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      name: 'Acme Startup',
      description: 'Does things for people',
      status: 'pending',
    });
    expect(res.body.id).toBeTruthy();
    expect(res.body.submittedAt).toBeTruthy();

    const stored = JSON.parse(await readFile(DATA_PATH, 'utf-8'));
    expect(stored).toHaveLength(1);
    expect(stored[0].name).toBe('Acme Startup');
  });

  it('defaults optional fields to empty strings', async () => {
    const res = await request(app).post('/api/submissions').send({ name: 'Bare Co', description: 'Minimal info' });
    expect(res.status).toBe(201);
    expect(res.body.website).toBe('');
    expect(res.body.stage).toBe('');
    expect(res.body.email).toBe('');
    expect(res.body.hiringUrl).toBe('');
    expect(res.body).toMatchObject({ city: '', role: '', claim: '' });
  });

  it('keeps the city, the role and the wish to claim the profile, trimmed', async () => {
    const res = await request(app).post('/api/submissions').send({
      name: 'Acme', description: 'Does things', city: '  Melbourne ', role: ' Founder ', claim: 'Yes',
    });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ city: 'Melbourne', role: 'Founder', claim: 'yes' });
    const stored = JSON.parse(await readFile(DATA_PATH, 'utf-8'));
    expect(stored[0]).toMatchObject({ city: 'Melbourne', role: 'Founder', claim: 'yes' });
  });

  it('leaves the claim empty unless it is a yes or a no, and drops anything that is not text, rather than refusing the submission', async () => {
    const odd = await request(app).post('/api/submissions').send({ name: 'Acme', description: 'Does things', claim: 'maybe', city: 42, role: { a: 1 } });
    expect(odd.status).toBe(201);
    expect(odd.body).toMatchObject({ city: '', role: '', claim: '' });
    const no = await request(app).post('/api/submissions').send({ name: 'Beta', description: 'Does more', claim: 'no' });
    expect(no.body.claim).toBe('no');
  });

  it('cuts a very long city or role to 200 characters', async () => {
    const res = await request(app).post('/api/submissions').send({ name: 'Acme', description: 'Does things', city: 'x'.repeat(500), role: 'y'.repeat(500) });
    expect(res.body.city).toHaveLength(200);
    expect(res.body.role).toHaveLength(200);
  });
});

describe('GET /api/submissions', () => {
  it('rejects a request with no admin key', async () => {
    const res = await request(app).get('/api/submissions');
    expect(res.status).toBe(401);
  });

  it('rejects a request with the wrong admin key', async () => {
    const res = await request(app).get('/api/submissions').set('x-admin-key', 'wrong');
    expect(res.status).toBe(401);
  });

  it('lists submissions in insertion order for a request with the right admin key', async () => {
    await request(app).post('/api/submissions').send({ name: 'First', description: 'One' });
    await request(app).post('/api/submissions').send({ name: 'Second', description: 'Two' });

    const res = await request(app).get('/api/submissions').set('x-admin-key', ADMIN_KEY);
    expect(res.status).toBe(200);
    expect(res.body.count).toBe(2);
    expect(res.body.results.map((s) => s.name)).toEqual(['First', 'Second']);
  });
});

describe('GET /api/submissions pages by cursor', () => {
  const rows = (n) => Array.from({ length: n }, (_, i) => ({ id: `s-${i}`, name: `Co ${i}`, description: 'd', status: 'pending' }));
  const get = (query = '') => request(app).get(`/api/submissions${query}`).set('x-admin-key', ADMIN_KEY);

  it('gives 20 at a time, oldest first, each row once, until the last page says there is no more', async () => {
    await writeFile(DATA_PATH, `${JSON.stringify(rows(45))}
`);
    const first = await get();
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ count: 45, limit: 20, hasMore: true });
    expect(first.body.results.map((r) => r.id)).toEqual(rows(45).slice(0, 20).map((r) => r.id));
    const seen = [...first.body.results];
    let next = first.body.nextCursor;
    let pages = 1;
    while (next) {
      const res = await get(`?cursor=${next}`);
      seen.push(...res.body.results);
      next = res.body.nextCursor;
      pages += 1;
      if (!next) expect(res.body.hasMore).toBe(false);
    }
    expect(pages).toBe(3);
    expect(seen.map((r) => r.id)).toEqual(rows(45).map((r) => r.id));
  });

  it('is not moved by a row added while someone reads: the next page still starts after the last row seen', async () => {
    await writeFile(DATA_PATH, `${JSON.stringify(rows(30))}
`);
    const first = await get('?limit=10');
    await writeFile(DATA_PATH, `${JSON.stringify(rows(31))}
`);
    const second = await get(`?limit=10&cursor=${first.body.nextCursor}`);
    expect(second.body.results.map((r) => r.id)).toEqual(rows(31).slice(10, 20).map((r) => r.id));
  });

  it('takes a limit up to 100, and refuses 0, 101, text, and a cursor that names no row', async () => {
    await writeFile(DATA_PATH, `${JSON.stringify(rows(120))}
`);
    expect((await get('?limit=100')).body.results).toHaveLength(100);
    for (const q of ['?limit=0', '?limit=101', '?limit=abc', '?cursor=bm9wZQ', '?cursor=']) expect((await get(q)).status, q).toBe(400);
    expect((await request(app).get(`/api/submissions?limit=5`)).status).toBe(401); // paging does not open the queue
  });
});

describe('what a stranger can send to the submit form', () => {
  it('is answered with 400, not a crash, when a required field is not text; other fields that are not text are left empty', async () => {
    expect((await request(app).post('/api/submissions').send({ name: { a: 1 }, description: ['x'] })).status).toBe(400);
    const ok = await request(app).post('/api/submissions').send({ name: 'Acme', description: 'Anvils', website: { x: 1 }, email: 7, stage: [] });
    expect(ok.status).toBe(201);
    expect(ok.body).toMatchObject({ website: '', email: '', stage: '' });
  });
  it('is cut to a length', async () => {
    const res = await request(app).post('/api/submissions').send({ name: 'n'.repeat(500), description: 'd'.repeat(5000), website: 'w'.repeat(5000) });
    expect([res.body.name.length, res.body.description.length, res.body.website.length]).toEqual([120, 600, 300]);
  });
  it('is taken ten times an hour from one connection', async () => {
    const codes = [];
    for (let i = 0; i < 12; i += 1) codes.push((await request(app).post('/api/submissions').send({ name: `Co ${i}`, description: 'x' })).status);
    expect(codes).toEqual([...new Array(10).fill(201), 429, 429]);
  });
});

describe('the key of the review queue', () => {
  it('locks a connection out after ten wrong keys, even for the right one', async () => {
    for (let i = 0; i < 10; i += 1) expect((await request(app).get('/api/submissions').set('x-admin-key', `wrong-${i}`)).status).toBe(401);
    const locked = await request(app).get('/api/submissions').set('x-admin-key', ADMIN_KEY);
    expect(locked.status).toBe(429);
  });
  it('is cleared by the right key, so slips before it do not add up', async () => {
    for (let i = 0; i < 9; i += 1) await request(app).get('/api/submissions').set('x-admin-key', 'wrong');
    expect((await request(app).get('/api/submissions').set('x-admin-key', ADMIN_KEY)).status).toBe(200);
    for (let i = 0; i < 9; i += 1) await request(app).get('/api/submissions').set('x-admin-key', 'wrong');
    expect((await request(app).get('/api/submissions').set('x-admin-key', ADMIN_KEY)).status).toBe(200);
  });
});
