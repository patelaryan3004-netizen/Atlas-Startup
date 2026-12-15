// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// What a browser is told about every page of the site (vercel.json). The referrer policy keeps the site's address going to Mapbox on its tile requests, which is how the
// map's token is held to this site; "no-referrer" would break the map.
const config = JSON.parse(readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'vercel.json'), 'utf8'));

describe('the headers of every page', () => {
  const all = config.headers.find((h) => h.source === '/(.*)');
  const value = (key) => all?.headers.find((h) => h.key === key)?.value;
  it('stop the page being framed or read as another type', () => {
    expect(value('X-Content-Type-Options')).toBe('nosniff');
    expect(value('X-Frame-Options')).toBe('DENY');
  });
  it('send the site\'s address, and nothing more, to other sites', () => {
    expect(value('Referrer-Policy')).toBe('strict-origin-when-cross-origin');
  });
  it('switch off the browser features the site never uses', () => {
    expect(value('Permissions-Policy')).toMatch(/camera=\(\).*microphone=\(\).*geolocation=\(\)/);
  });
});
