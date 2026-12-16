import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { writeFile, rm, readFile, mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import app from '../src/app.js';
import { createAuth } from '../src/network/auth.js';
import { clip, queueFull, QUEUE_MAX } from '../src/middleware/limits.js';
import { appendRow, FULL } from '../src/http/queueFile.js';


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

describe('saving to a queue', () => {
  let dir;
  beforeEach(async () => { dir = await mkdtemp(path.join(os.tmpdir(), 'queue-')); });
  afterAll(async () => { if (dir) await rm(dir, { recursive: true, force: true }); });

  it('says FULL, and writes nothing, once the queue holds its most', async () => {
    const file = path.join(dir, 'q.json');
    await writeFile(file, `${JSON.stringify(new Array(QUEUE_MAX).fill({ id: 'x' }))}\n`, 'utf-8');
    expect(await appendRow(file, { id: 'y' })).toBe(FULL);
    expect(JSON.parse(await readFile(file, 'utf-8'))).toHaveLength(QUEUE_MAX);
    expect(await appendRow(file, { id: 'y' }, { max: QUEUE_MAX + 1 })).toEqual({ id: 'y' });
  });
  it('starts a queue that has no file yet, and keeps rows added together', async () => {
    const file = path.join(dir, 'new.json');
    await Promise.all(Array.from({ length: 12 }, (_, i) => appendRow(file, { id: i })));
    expect(JSON.parse(await readFile(file, 'utf-8')).map((r) => r.id).sort((a, b) => a - b)).toEqual(Array.from({ length: 12 }, (_, i) => i));
  });
});

describe('the form helpers', () => {
  it('clip trims text, cuts it, and makes anything that is not text empty', () => {
    expect(clip('  hi  ', 10)).toBe('hi');
    expect(clip('abcdef', 3)).toBe('abc');
    expect(clip({ toString: () => 'x' }, 10)).toBe('');
    expect(clip(undefined, 10)).toBe('');
  });
  it('queueFull is true at the most and not before', () => {
    expect(queueFull(new Array(QUEUE_MAX).fill(0))).toBe(true);
    expect(queueFull(new Array(QUEUE_MAX - 1).fill(0))).toBe(false);
  });
});
