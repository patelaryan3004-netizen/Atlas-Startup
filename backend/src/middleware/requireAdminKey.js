// Gates read access to the review queues behind a shared secret.
// Fails closed: if ADMIN_KEY isn't configured on the server, every request is rejected rather than left open.
// The key is compared in constant time (how long a wrong guess takes says nothing about how close it was), and a connection that sends
// ten wrong keys in ten minutes is refused for the rest of that time, like the moderators' routes (network/router.js).
import { timingSafeEqual } from 'node:crypto';
import { createLimiter } from '../network/auth.js';
import { clientKey } from './clientAddress.js';

const wrongKeys = createLimiter({ max: 10, windowMs: 600000 });

const sameKey = (a, b) => {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
};

// For tests: forget every wrong key.
export const resetAdminKeyLimit = () => wrongKeys.clearAll();

export function requireAdminKey(req, res, next) {
  const configured = process.env.ADMIN_KEY;
  if (!configured) return res.status(401).json({ error: 'Unauthorized' });
  const who = clientKey(req);
  if (wrongKeys.used(who) >= 10) return res.status(429).json({ error: 'Too many wrong keys. Wait ten minutes.' });
  if (!sameKey(req.get('x-admin-key') ?? '', configured)) {
    try { wrongKeys.hit(who); } catch (err) { /* over the allowance now: the next request is refused above */ }
    return res.status(401).json({ error: 'Unauthorized' });
  }
  wrongKeys.clear(who);
  return next();
}
