// The Content Security Policy of each page: what the page may load and run, so that a script someone managed to get into it could neither run from elsewhere nor send what it
// found (the sign-in token the browser keeps, say) to another site.
//
// It is written into each page's own <meta http-equiv="Content-Security-Policy">, at build (scripts/prerender.mjs), and not into vercel.json, because the page's one inline script (the
// preloads in index.html) holds the names of files that change with every build: its hash is only known once the build is done, and the policy lets exactly that script run.
// (A meta policy cannot carry frame-ancestors; vercel.json's X-Frame-Options does that.)
//
//   scripts   the site's own files and the page's inline script by its hash: no other inline script, no eval
//   styles    the site's own, and inline styles (React and the map set them on elements)
//   images    the site's own, data: and blob:, and any https address (the logos, the covers, the map's tiles)
//   fonts     the site's own (they are served with it)
//   connect   the site and the API (VITE_API_BASE), nothing else: where a script could send data
//   frames    Tally's forms, and nothing else; no plug-ins; <base> and forms can only go where they should
import { createHash } from 'node:crypto';

const INLINE_SCRIPT = /<script(?![^>]*\ssrc=)([^>]*)>([\s\S]*?)<\/script>/gi;

// The hashes of every inline script that runs (not a data block such as the JSON-LD the pages carry for search engines).
export function inlineScriptHashes(html) {
  const hashes = [];
  for (const [, attributes, body] of html.matchAll(INLINE_SCRIPT)) {
    if (/\stype\s*=\s*["']?(application\/(ld\+)?json|importmap)/i.test(` ${attributes}`)) continue;
    // A browser reads a line break of a page as one \n whatever the file has (CRLF on a Windows checkout), and hashes it so: the hash must be of the same text.
    hashes.push(`'sha256-${createHash('sha256').update(body.replace(/\r\n?/g, '\n'), 'utf8').digest('base64')}'`);
  }
  return hashes;
}

const originOf = (address) => { try { return new URL(address).origin; } catch { return ''; } };

export function policyFor(html, { apiBase = '' } = {}) {
  const api = originOf(apiBase);
  return [
    "default-src 'self'",
    `script-src 'self' ${inlineScriptHashes(html).join(' ')}`.trim(),
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    `connect-src 'self'${api ? ` ${api}` : ''}`,
    'frame-src https://tally.so',
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self' https://tally.so",
  ].join('; ');
}

// The page with its policy as the first thing in its head (a policy only covers what comes after it).
export function addPolicy(html, options) {
  if (!/<head[^>]*>/i.test(html)) return html;
  return html.replace(/<head([^>]*)>/i, (open) => `${open}\n<meta http-equiv="Content-Security-Policy" content="${policyFor(html, options).replace(/"/g, '&quot;')}">`);
}
