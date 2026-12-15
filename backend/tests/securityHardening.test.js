import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import request from 'supertest';
import app from '../src/app.js';
import { createAuth } from '../src/network/auth.js';
import { clip, queueFull, QUEUE_MAX } from '../src/middleware/limits.js';

const data = (name) => path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'data', name);
const emptyAll = () => Promise.all(['submissions.json', 'feedback.json', 'editSuggestions.json'].map((f) => writeFile(data(f), '[]\n', 'utf-8')));
beforeEach(() => { process.env.ADMIN_KEY = 'right-key'; return emptyAll(); });
afterAll(emptyAll);

describe('the review queues\' key', () => {
  it('refuses a wrong key, and a connection that sends ten wrong ones is locked out, even with the right key, for ten minutes', async () => {
    for (let i = 0; i < 10; i += 1) expect((await request(app).get('/api/submissions').set('x-admin-key', `wrong-${i}`)).status).toBe(401);
    const locked = await request(app).get('/api/submissions').set('x-admin-key', 'right-key');
    expect(locked.status).toBe(429);
    expect(locked.body.error).toMatch(/wrong keys/i);
  });
  it('still opens for the right key, and a right key clears the wrong ones before it', async () => {
    for (let i = 0; i < 5; i += 1) await request(app).get('/api/feedback').set('x-admin-key', 'wrong');
    expect((await request(app).get('/api/feedback').set('x-admin-key', 'right-key')).status).toBe(200);
    for (let i = 0; i < 9; i += 1) await request(app).get('/api/feedback').set('x-admin-key', 'wrong');
    expect((await request(app).get('/api/feedback').set('x-admin-key', 'right-key')).status).toBe(200);
  });
  it('is closed when no key is set, and a key of another length is simply wrong', async () => {
    expect((await request(app).get('/api/edits').set('x-admin-key', 'r')).status).toBe(401);
    delete process.env.ADMIN_KEY;
    expect((await request(app).get('/api/edits').set('x-admin-key', 'anything')).status).toBe(401);
  });
});

describe('the forms that need no account', () => {
  it('answer 400, not a crash, to values that are not text', async () => {
    expect((await request(app).post('/api/submissions').send({ name: { a: 1 }, description: ['x'] })).status).toBe(400);
    expect((await request(app).post('/api/edits').send({ company: 5, message: {} })).status).toBe(400);
    expect((await request(app).post('/api/feedback').send({ type: 'bug', message: { x: 1 } })).status).toBe(400);
    const ok = await request(app).post('/api/submissions').send({ name: 'Acme', description: 'Anvils', website: { x: 1 }, email: 7, stage: [] });
    expect(ok.status).toBe(201);
    expect(ok.body).toMatchObject({ website: '', email: '', stage: '' });
  });
  it('keep a piece of text to its length', async () => {
    const res = await request(app).post('/api/submissions').send({ name: 'n'.repeat(500), description: 'd'.repeat(5000), website: 'w'.repeat(5000) });
    expect(res.status).toBe(201);
    expect([res.body.name.length, res.body.description.length, res.body.website.length]).toEqual([120, 600, 300]);
    const edit = await request(app).post('/api/edits').send({ company: 'c', message: 'm'.repeat(5000), email: 'e'.repeat(1000) });
    expect([edit.body.message.length, edit.body.email.length]).toEqual([1000, 254]);
  });
  it('take only so many from one connection in an hour', async () => {
    const codes = [];
    for (let i = 0; i < 12; i += 1) codes.push((await request(app).post('/api/submissions').send({ name: `Co ${i}`, description: 'x' })).status);
    expect(codes.slice(0, 10).every((c) => c === 201)).toBe(true);
    expect(codes.slice(10)).toEqual([429, 429]);
    // another form has its own count
    expect((await request(app).post('/api/feedback').send({ type: 'bug', message: 'x' })).status).toBe(201);
  });
  it('clip and queueFull', () => {
    expect(clip('  hi  ', 10)).toBe('hi');
    expect(clip({ toString: () => 'x' }, 10)).toBe('');
    expect(clip(undefined, 10)).toBe('');
    expect(queueFull(new Array(QUEUE_MAX).fill(0))).toBe(true);
    expect(queueFull(new Array(QUEUE_MAX - 1).fill(0))).toBe(false);
  });
});

describe('every answer', () => {
  it('is not sniffed, framed or followed by a referrer, and does not name the framework', async () => {
    const res = await request(app).get('/api/health');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBe('DENY');
    expect(res.headers['referrer-policy']).toBe('no-referrer');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });
});

describe('sign-in', () => {
  it('has an allowance for one account that connections do not each have to themselves', async () => {
    const store = { read: () => ({ members: [], sessions: [] }), change: async () => {} };
    const auth = createAuth({ store, limits: { logins: 100, accountLogins: 3 } });
    for (let i = 0; i < 3; i += 1) await expect(auth.signIn({ email: 'a@b.co', password: 'x', ip: `10.0.0.${i}` })).rejects.toMatchObject({ status: 401 });
    await expect(auth.signIn({ email: 'a@b.co', password: 'x', ip: '10.0.0.99' })).rejects.toMatchObject({ status: 429 });
    // another account is not affected
    await expect(auth.signIn({ email: 'c@d.co', password: 'x', ip: '10.0.0.99' })).rejects.toMatchObject({ status: 401 });
  });
});
