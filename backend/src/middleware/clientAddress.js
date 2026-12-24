// Which address is "the visitor", for the limits on sign-ups, sign-ins, forms and the admin key.
//
// On Render a visitor's request passes Cloudflare and then Render's own proxies before it reaches this server, and each adds the address it
// saw to X-Forwarded-For: "<what the visitor sent>, <the visitor>, <Cloudflare's server>, <a Render proxy>". Express's `trust proxy`
// counts addresses from the right, so the number of hops decides which of them a limit counts. Measured on the live site (2026-12-24),
// from one connection, with the wrong-password limit of 8:
//   1 hop (what this first said)  -> 3 separate allowances (24 wrong passwords): it counted one of Render's own proxies
//   2 hops                        -> 5 or more: it counted Cloudflare's servers
//   3 hops                        -> exactly 8: it counts the visitor
// Counting the wrong thing did two kinds of harm: a few thousand visitors shared one allowance (6 sign-ups an hour, 20 form posts an hour,
// 10 wrong admin keys), and one visitor spread across the servers got several. The left of the chain (which a visitor can write anything
// into) is never read, so it cannot be forged (checked live: a different forged X-Forwarded-For, True-Client-IP, X-Real-IP and Forwarded on
// every try still got 8; Cloudflare itself refuses a request that carries its own CF-Connecting-IP). If Render ever changes the number of
// hops, set TRUST_PROXY_HOPS on the service instead of editing code.
//
// An IPv6 visitor is counted by the first 64 bits of the address (the /64 an internet connection is given), because one connection can
// use billions of addresses inside it and would otherwise get a fresh allowance for each.
import { isIP } from 'node:net';

export const HOPS_ON_RENDER = 3;

// How many proxies sit between the visitor and this server. TRUST_PROXY_HOPS (0 to 5) wins; otherwise 3 on Render and none elsewhere.
export function trustedHops(env = process.env) {
  const given = env.TRUST_PROXY_HOPS;
  if (given !== undefined && String(given).trim() !== '') {
    const n = Number(given);
    if (Number.isInteger(n) && n >= 0 && n <= 5) return n;
  }
  return env.RENDER ? HOPS_ON_RENDER : 0;
}

// An IPv6 address as eight 4-digit groups. Input is already known to be a valid IPv6 address.
function groupsOf(address) {
  let text = address.toLowerCase().replace(/%.*$/, '');
  const quad = /^(.*:)(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(text); // a dotted IPv4 tail becomes two groups
  if (quad) text = `${quad[1]}${((Number(quad[2]) << 8) | Number(quad[3])).toString(16)}:${((Number(quad[4]) << 8) | Number(quad[5])).toString(16)}`;
  const [head, tail] = text.split('::');
  const first = head ? head.split(':') : [];
  const last = tail ? tail.split(':') : [];
  const middle = tail === undefined ? [] : Array(Math.max(0, 8 - first.length - last.length)).fill('0');
  return [...first, ...middle, ...last].map((g) => g.padStart(4, '0'));
}

// The text a limit counts under. IPv4: the address. IPv4 written as IPv6 (::ffff:1.2.3.4): the IPv4 address. IPv6: its /64. Anything else: 'unknown'.
export function addressKey(value) {
  if (typeof value !== 'string' || !value.trim()) return 'unknown';
  const text = value.trim().replace(/%.*$/, '');
  const kind = isIP(text);
  if (kind === 4) return text;
  if (kind !== 6) return 'unknown';
  const g = groupsOf(text);
  if (g.length !== 8) return 'unknown';
  if (g.slice(0, 5).every((x) => x === '0000') && g[5] === 'ffff') { // ::ffff:a.b.c.d, however it was written
    const hi = parseInt(g[6], 16);
    const lo = parseInt(g[7], 16);
    return `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;
  }
  return `${g.slice(0, 4).join(':')}::/64`;
}

// The key for this request's visitor: what every limit uses instead of req.ip.
export const clientKey = (req) => addressKey(req.ip);

// A watch, not a rule: Cloudflare writes the visitor's address in its own header (and overwrites any a visitor sent). If the address read from
// the chain ever differs from it, the hop count is wrong, and the limits would be counting the wrong thing again: say so once in the log.
// It never changes what a request is allowed to do, and the log line holds no address.
export function watchProxyChain({ hops, log = (line) => console.warn(line) } = {}) {
  let told = false;
  return (req, res, next) => {
    if (!told && hops > 0) {
      const theirs = req.get('cf-connecting-ip');
      if (theirs && addressKey(theirs) !== clientKey(req)) {
        told = true;
        log(`[proxy] The visitor address read with ${hops} trusted proxy hop(s) differs from Cloudflare's own header. The limits on sign-in, sign-up and forms may be counting the wrong thing: check TRUST_PROXY_HOPS. (said once)`);
      }
    }
    next();
  };
}
