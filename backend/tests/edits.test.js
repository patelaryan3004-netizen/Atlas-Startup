import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import request from 'supertest';
import app from '../src/app.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_PATH = path.join(__dirname, '..', 'src', 'data', 'editSuggestions.json');

async function reset() {
  await writeFile(DATA_PATH, '[]\n', 'utf-8');
}

const ADMIN_KEY = 'test-admin-key';

beforeEach(() => {
  process.env.ADMIN_KEY = ADMIN_KEY;
  return reset();
});
afterAll(reset);

describe('POST /api/edits', () => {
  it('rejects a suggestion missing company or message', async () => {
    const res = await request(app).post('/api/edits').send({ company: 'Canva' });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/required/);
  });

  it('rejects blank/whitespace-only fields', async () => {
    const res = await request(app).post('/api/edits').send({ company: '  ', message: 'wrong city' });
    expect(res.status).toBe(400);
  });

  it('accepts a valid edit suggestion and persists it as pending', async () => {
    const res = await request(app).post('/api/edits').send({
      company: 'Canva',
      message: 'Address is out of date, they moved offices.',
      email: 'tipster@example.com',
    });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      company: 'Canva',
      message: 'Address is out of date, they moved offices.',
      status: 'pending',
    });
    expect(res.body.id).toBeTruthy();

    const stored = JSON.parse(await readFile(DATA_PATH, 'utf-8'));
    expect(stored).toHaveLength(1);
    expect(stored[0].company).toBe('Canva');
  });

  it('defaults email to an empty string when omitted', async () => {
    const res = await request(app).post('/api/edits').send({ company: 'Canva', message: 'Logo is wrong' });
    expect(res.status).toBe(201);
    expect(res.body.email).toBe('');
  });
});

describe('GET /api/edits', () => {
  it('rejects a request with no admin key', async () => {
    const res = await request(app).get('/api/edits');
    expect(res.status).toBe(401);
  });

  it('lists submitted edit suggestions for a request with the right admin key', async () => {
    await request(app).post('/api/edits').send({ company: 'A', message: 'One' });
    await request(app).post('/api/edits').send({ company: 'B', message: 'Two' });

    const res = await request(app).get('/api/edits').set('x-admin-key', ADMIN_KEY);
    expect(res.status).toBe(200);
    expect(res.body.count).toBe(2);
    expect(res.body.results.map((e) => e.company)).toEqual(['A', 'B']);
  });
});

describe('GET /api/edits pages by cursor', () => {
  const rows = (n) => Array.from({ length: n }, (_, i) => ({ id: `e-${i}`, company: `Co ${i}`, message: 'm', status: 'pending' }));
  const get = (query = '') => request(app).get(`/api/edits${query}`).set('x-admin-key', ADMIN_KEY);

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
    expect((await request(app).get(`/api/edits?limit=5`)).status).toBe(401); // paging does not open the queue
  });
});

describe('what a stranger can send to the edit form, and how it is saved', () => {
  it('answers 400 to values that are not text, and cuts text to a length', async () => {
    expect((await request(app).post('/api/edits').send({ company: 5, message: {} })).status).toBe(400);
    const edit = await request(app).post('/api/edits').send({ company: 'c', message: 'm'.repeat(5000), email: 'e'.repeat(1000) });
    expect([edit.body.message.length, edit.body.email.length]).toEqual([1000, 254]);
  });
  it('keeps every one of the posts that arrive at the same moment', async () => {
    const posts = await Promise.all(Array.from({ length: 8 }, (_, i) => request(app).post('/api/edits').send({ company: `Co ${i}`, message: `Fix ${i}` })));
    expect(posts.map((p) => p.status)).toEqual(new Array(8).fill(201));
    const rows = JSON.parse(await readFile(DATA_PATH, 'utf-8'));
    expect(rows.map((r) => r.company).sort()).toEqual(Array.from({ length: 8 }, (_, i) => `Co ${i}`).sort());
  });
});
