// Limits on what a stranger can send to the forms that need no account (a company to add, a correction, feedback, a subscription).
//
//   - postLimit(name, max, windowMs): at most `max` posts an hour (or the window given) from one visitor to one form; over it, a plain 429
//   - clip(value, max): a piece of text of a form, trimmed and cut at `max`; anything that is not text is empty (so an object or a number can never reach .trim())
//   - QUEUE_MAX: how many rows a review queue (a JSON file) may hold: a form cannot fill the disk
// The counts are kept in memory, like the sign-in limits (network/auth.js), so a restart forgets them: a limit, not a record.
import { createLimiter } from '../network/auth.js';
import { clientKey } from './clientAddress.js';

export const QUEUE_MAX = 5000;

const limiters = new Map();

export function postLimit(name, { max = 20, windowMs = 3600000 } = {}) {
  const limiter = createLimiter({ max, windowMs });
  limiters.set(name, limiter);
  return (req, res, next) => {
    try { limiter.hit(`${name}|${clientKey(req)}`); } catch (err) {
      return res.status(429).json({ error: 'Too many submissions from this connection. Try again in an hour.' });
    }
    return next();
  };
}

// For tests: forget every count.
export function resetPostLimits() { for (const limiter of limiters.values()) limiter.clearAll(); }

export const clip = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '');

// A queue that is full says so, and takes no more until the owner has cleared it.
export const queueFull = (rows) => Array.isArray(rows) && rows.length >= QUEUE_MAX;
