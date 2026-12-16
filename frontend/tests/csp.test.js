// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import { inlineScriptHashes, policyFor, addPolicy } from '../scripts/csp.mjs';

const hash = (text) => `'sha256-${createHash('sha256').update(text, 'utf8').digest('base64')}'`;
const PAGE = '<!doctype html><html><head><meta charset="utf-8"><script>var a = 1;</script><script type="application/ld+json">{"@type":"Organization"}</script><script type="module" crossorigin src="/assets/index-abc.js"></script></head><body><div id="root"></div></body></html>';

describe('the policy of a page', () => {
  it('hashes a script as a browser reads it: the same whether the file has CRLF or LF line breaks', () => {
    const lf = '<html><head><script>\nvar a = 1;\nvar b = 2;\n</script></head></html>';
    expect(inlineScriptHashes(lf.replace(/\n/g, '\r\n'))).toEqual(inlineScriptHashes(lf));
    expect(inlineScriptHashes(lf)).toEqual([hash('\nvar a = 1;\nvar b = 2;\n')]);
  });
  it('lets exactly the page\'s inline script run: its hash, and not a data block or a file', () => {
    expect(inlineScriptHashes(PAGE)).toEqual([hash('var a = 1;')]);
  });
  it('names the site and the API as the only places a script can send data, and Tally as the only frame', () => {
    const policy = policyFor(PAGE, { apiBase: 'https://api.example.com/some/path' });
    expect(policy).toContain("connect-src 'self' https://api.example.com;");
    expect(policy).toContain('frame-src https://tally.so;');
    expect(policy).toContain("object-src 'none'");
    expect(policy).toContain("base-uri 'self'");
    expect(policy).toMatch(/script-src 'self' 'sha256-[A-Za-z0-9+/=]+';/);
    expect(policy).not.toMatch(/unsafe-eval|script-src[^;]*unsafe-inline/);
  });
  it('is the first thing in the head, once, and a build with no API address is still a valid policy', () => {
    const page = addPolicy(PAGE, {});
    expect(page.match(/Content-Security-Policy/g)).toHaveLength(1);
    expect(page.indexOf('Content-Security-Policy')).toBeLessThan(page.indexOf('<script>'));
    expect(page).toContain("connect-src 'self';");
  });
  it('leaves a document with no head as it was', () => {
    expect(addPolicy('<p>fragment</p>', {})).toBe('<p>fragment</p>');
  });
});
