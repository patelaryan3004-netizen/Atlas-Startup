import { describe, it, expect, afterEach, vi } from 'vitest';
import request from 'supertest';
import './helpers/limits.js';
import { createApp } from '../src/app.js';
import { createNetwork } from '../src/network/index.js';
import { addressKey, clientKey, trustedHops, watchProxyChain } from '../src/middleware/clientAddress.js';
import { postLimit } from '../src/middleware/limits.js';

// In front of the server Render has Cloudflare and then its own proxies: a request arrives with X-Forwarded-For =
// "<anything the visitor wrote>, <the visitor>, <Cloudflare's server>, <a Render proxy>" (the shape measured on the live site).
// supertest is the last hop (127.0.0.1), the way Render's innermost proxy is for the real server.
const chain = (visitor, edge = '104.16.0.1', forged = '', inner = '10.19.7.4') => `${forged ? `${forged}, ` : ''}${visitor}, ${edge}, ${inner}`;

afterEach(() => vi.unstubAllEnvs());

describe('which address is the visitor', () => {
  it('uses an IPv4 address as it is, and an IPv4 written as IPv6 as the IPv4 address', () => {
    expect(addressKey('203.0.113.7')).toBe('203.0.113.7');
    expect(addressKey('::ffff:203.0.113.7')).toBe('203.0.113.7');
    expect(addressKey('::ffff:cb00:7107')).toBe('203.0.113.7');
  });

  it('counts an IPv6 visitor by the first 64 bits, however the address is written', () => {
    const home = addressKey('2001:db8:abcd:12::1');
    expect(home).toBe('2001:0db8:abcd:0012::/64');
    expect(addressKey('2001:DB8:ABCD:12:ffff:eeee:dddd:cccc')).toBe(home); // another address on the same connection
    expect(addressKey('2001:0db8:abcd:0012:0000:0000:0000:0001')).toBe(home);
    expect(addressKey('2001:db8:abcd:12::1%eth0')).toBe(home); // a zone name is not part of the address
    expect(addressKey('2001:db8:abcd:13::1')).not.toBe(home); // a different connection
    expect(addressKey('::1')).toBe('0000:0000:0000:0000::/64');
    expect(addressKey('64:ff9b::192.0.2.33')).toBe('0064:ff9b:0000:0000::/64'); // a dotted tail is read, not tripped over
  });

  it('puts anything that is not an address in one bucket instead of failing', () => {
    for (const odd of [undefined, null, '', '   ', 'not-an-address', '999.1.1.1', 42, {}]) expect(addressKey(odd)).toBe('unknown');
    expect(clientKey({})).toBe('unknown');
  });

  it('trusts three proxies on Render, none elsewhere, and lets TRUST_PROXY_HOPS decide when it is set to something sensible', () => {
    expect(trustedHops({ RENDER: 'true' })).toBe(3);
    expect(trustedHops({})).toBe(0);
    expect(trustedHops({ RENDER: 'true', TRUST_PROXY_HOPS: '4' })).toBe(4);
    expect(trustedHops({ TRUST_PROXY_HOPS: '1' })).toBe(1);
    expect(trustedHops({ RENDER: 'true', TRUST_PROXY_HOPS: '0' })).toBe(0);
    for (const bad of ['two', '-1', '9', '1.5', ' ']) expect(trustedHops({ RENDER: 'true', TRUST_PROXY_HOPS: bad })).toBe(3);
  });
});

describe('the limits on a real server behind Cloudflare and Render\'s proxies', () => {
  const onRender = (limits = { signups: 1000, logins: 8 }) => {
    vi.stubEnv('RENDER', 'true');
    return createApp({ network: createNetwork({ memory: true, limits }) });
  };
  const signIn = (app, email, forwarded) => request(app).post('/api/auth/signin').set('X-Forwarded-For', forwarded).send({ email, password: 'not-the-password-123' });

  it('gives one visitor eight wrong passwords, even when their requests come through different Cloudflare servers and Render proxies', async () => {
    const app = onRender();
    const edges = ['104.16.0.1', '172.69.2.2', '162.158.9.9'];
    const inner = ['10.19.7.4', '10.19.8.9', '10.20.1.1'];
    const seen = [];
    for (let i = 0; i < 12; i += 1) seen.push((await signIn(app, 'someone@example.com', chain('203.0.113.7', edges[i % 3], '', inner[(i + 1) % 3]))).status);
    expect(seen).toEqual([401, 401, 401, 401, 401, 401, 401, 401, 429, 429, 429, 429]); // eight, then refused whichever server the next one comes through
  });

  it('does not make a visitor wait because someone else is behind the same Cloudflare server', async () => {
    const app = onRender();
    for (let i = 0; i < 9; i += 1) await signIn(app, 'someone@example.com', chain('203.0.113.7'));
    expect((await signIn(app, 'someone@example.com', chain('203.0.113.7'))).status).toBe(429);
    expect((await signIn(app, 'someone@example.com', chain('198.51.100.9'))).status).toBe(401); // another visitor, same Cloudflare server and same account: their own allowance
  });

  it('cannot be got round by writing a different address at the start of the header', async () => {
    const app = onRender();
    const seen = [];
    for (let i = 0; i < 10; i += 1) seen.push((await signIn(app, 'someone@example.com', chain('203.0.113.7', '104.16.0.1', `10.0.0.${i}`))).status);
    expect(seen.slice(0, 8).every((s) => s === 401)).toBe(true);
    expect(seen.slice(8)).toEqual([429, 429]);
  });

  it('counts an IPv6 connection once, not once for each of its addresses', async () => {
    const app = onRender();
    const seen = [];
    for (let i = 0; i < 10; i += 1) seen.push((await signIn(app, 'someone@example.com', chain(`2001:db8:abcd:12:${i}:${i}:${i}:${i}`))).status);
    expect(seen.slice(8)).toEqual([429, 429]);
    expect((await signIn(app, 'someone@example.com', chain('2001:db8:abcd:99::1'))).status).toBe(401); // a different connection
  });

  it('counts sign-ups for each visitor, not for everyone behind one Cloudflare server', async () => {
    const app = onRender({ signups: 3, logins: 8 });
    const up = (n, visitor) => request(app).post('/api/auth/signup').set('X-Forwarded-For', chain(visitor)).send({ name: 'Ada Example', email: `new${n}@example.com`, password: 'a-long-enough-password' });
    const first = [];
    for (let i = 0; i < 4; i += 1) first.push((await up(i, '203.0.113.7')).status);
    expect(first).toEqual([201, 201, 201, 429]);
    expect((await up(10, '198.51.100.9')).status).toBe(201); // somebody else, same Cloudflare server
  });

  it('locks the admin key out for the visitor who sent ten wrong ones, not for everyone behind the same Cloudflare server', async () => {
    vi.stubEnv('ADMIN_KEY', 'the-real-admin-key-for-this-test');
    const app = onRender();
    const wrong = (visitor) => request(app).get('/api/admin/network/summary').set('X-Forwarded-For', chain(visitor)).set('x-admin-key', 'a-wrong-key');
    const seen = [];
    for (let i = 0; i < 12; i += 1) seen.push((await wrong('203.0.113.7')).status);
    expect(seen.slice(0, 10).every((s) => s === 401)).toBe(true);
    expect(seen.slice(10)).toEqual([429, 429]);
    expect((await wrong('198.51.100.9')).status).toBe(401);
    expect((await request(app).get('/api/admin/network/summary').set('X-Forwarded-For', chain('198.51.100.9')).set('x-admin-key', 'the-real-admin-key-for-this-test')).status).toBe(200);
  });

  const spread = async (hops) => {
    vi.stubEnv('RENDER', 'true');
    vi.stubEnv('TRUST_PROXY_HOPS', String(hops));
    const app = createApp({ network: createNetwork({ memory: true, limits: { signups: 1000, logins: 8 } }) });
    const edges = ['104.16.0.1', '172.69.2.2', '162.158.9.9', '108.162.1.1', '141.101.3.3'];
    const inner = ['10.19.7.4', '10.19.8.9', '10.20.1.1'];
    let through = 0;
    for (let i = 0; i < 60; i += 1) if ((await signIn(app, 'someone@example.com', chain('203.0.113.7', edges[i % 5], '', inner[i % 3]))).status === 401) through += 1;
    return through;
  };

  it('shows what the first setting did: with one trusted hop the limits counted one of Render\'s proxies, so one visitor got a new allowance for each', async () => {
    expect(await spread(1)).toBe(24); // three proxies, eight each: the number measured on the live site before any change (it should be 8)
  });

  it('shows what the second guess did: with two trusted hops the limits counted Cloudflare\'s servers, still several allowances for one visitor', async () => {
    expect(await spread(2)).toBe(40); // five servers, eight each: more than eight again (measured on the live site: five or more)
  });

  it('counts exactly one allowance with three trusted hops, the number on Render', async () => {
    expect(await spread(3)).toBe(8);
  });

  it('is unchanged on a computer with no proxy in front: the address is the connection\'s own, and a header cannot change it', async () => {
    const app = createApp({ network: createNetwork({ memory: true, limits: { signups: 1000, logins: 8 } }) });
    const seen = [];
    for (let i = 0; i < 10; i += 1) seen.push((await signIn(app, 'someone@example.com', chain(`203.0.113.${i}`))).status);
    expect(seen.slice(8)).toEqual([429, 429]);
  });
});

describe('the limit on the open forms', () => {
  const run = (limit, ip) => { const out = { status: 200 }; const res = { status(code) { out.status = code; return this; }, json() { return this; } }; limit({ ip }, res, () => {}); return out.status; };

  it('counts each visitor, an IPv6 connection once, and keeps the forms apart', () => {
    const feedback = postLimit('test-feedback', { max: 2 });
    const edits = postLimit('test-edits', { max: 2 });
    expect([run(feedback, '203.0.113.7'), run(feedback, '203.0.113.7'), run(feedback, '203.0.113.7')]).toEqual([200, 200, 429]);
    expect(run(feedback, '198.51.100.9')).toBe(200);
    expect(run(edits, '203.0.113.7')).toBe(200);
    expect([run(feedback, '2001:db8::1'), run(feedback, '2001:db8::2'), run(feedback, '2001:db8::3')]).toEqual([200, 200, 429]);
  });
});

describe('the watch on the proxy chain', () => {
  const run = (hops, req) => { const lines = []; const next = vi.fn(); const mw = watchProxyChain({ hops, log: (l) => lines.push(l) }); mw({ get: (h) => req.headers?.[h], ip: req.ip }, {}, next); return { lines, next, mw }; };

  it('stays quiet while the address read from the chain is the one Cloudflare names', () => {
    expect(run(3, { ip: '203.0.113.7', headers: { 'cf-connecting-ip': '203.0.113.7' } }).lines).toEqual([]);
    expect(run(3, { ip: '2001:db8:abcd:12::1', headers: { 'cf-connecting-ip': '2001:db8:abcd:12:aaaa::5' } }).lines).toEqual([]); // same connection
    expect(run(3, { ip: '203.0.113.7', headers: {} }).lines).toEqual([]); // no Cloudflare header (a health check from inside Render)
    expect(run(0, { ip: '127.0.0.1', headers: { 'cf-connecting-ip': '203.0.113.7' } }).lines).toEqual([]); // no proxy configured: nothing to check
  });

  it('says so once, with no address in it, when they differ, and never blocks the request', () => {
    const { lines, next, mw } = run(3, { ip: '104.16.0.1', headers: { 'cf-connecting-ip': '203.0.113.7' } });
    expect(next).toHaveBeenCalledOnce();
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/TRUST_PROXY_HOPS/);
    expect(lines[0]).not.toMatch(/\d+\.\d+\.\d+\.\d+/);
    mw({ get: () => '203.0.113.7', ip: '104.16.0.1' }, {}, () => {});
    expect(lines).toHaveLength(1); // not again
  });
});
