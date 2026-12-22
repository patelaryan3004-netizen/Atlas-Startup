// Is each company's own website still there? Read-only: every company's homepage is asked for ONCE through the project's own fetcher (robots.txt, an honest user agent, a size cap,
// a timeout), and what came back is written to a CSV and a summary. Nothing in the data changes: what a homepage says, or does not, is evidence for a person (src/enrichment/policy.js),
// and a site that is down is not a company that has closed.
//
//   node scripts/website-check.mjs [--out ../docs/data-quality/website-check.csv] [--only "Name"] [--limit 50]
//
// What each answer means:
//   ok            the page came (or was larger than we read, which means it is there)
//   moved         the page came from another website than the one on file (a company that changed its address, or was bought)
//   refused       the site answered, but not to us (401/403/429, robots.txt closed to robots): it is there
//   not-found     404 or 410 for the homepage
//   server-error  5xx, twice
//   unreachable   no such name (DNS), refused connection or no answer, twice: the strongest sign that a site is gone, and still only a sign
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createFetcher, FetchPolicyError } from '../src/discovery/http.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const arg = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const out = path.resolve(arg('--out') ?? path.join(here, '..', '..', 'docs', 'data-quality', 'website-check.csv'));
const only = arg('--only');
const limit = Number(arg('--limit') ?? Infinity);

const raw = JSON.parse(await readFile(path.join(here, '..', 'src', 'data', 'startups.json'), 'utf8'));
const companies = (Array.isArray(raw) ? raw : raw.startups).filter((c) => c.website && (!only || c.name === only)).slice(0, limit);
const fetcher = createFetcher({ userAgent: 'AUStartupMapBot/1.0 (+https://stillearly-au.vercel.app/; website check)', minDelayMs: 0, timeoutMs: 15000, maxBytes: 200000 });

const registrable = (url) => { try { return new URL(url).hostname.toLowerCase().replace(/^www\./, '').split('.').slice(-3).join('.').replace(/^(?:[^.]+\.)(?=[^.]+\.[^.]+\.[^.]+$)/, ''); } catch { return ''; } };
const sameSite = (a, b) => { const x = registrable(a); const y = registrable(b); return x && y && (x === y || x.endsWith(`.${y}`) || y.endsWith(`.${x}`)); };

async function check(company) {
  const url = /^https?:\/\//i.test(company.website) ? company.website : `https://${company.website}`;
  try {
    const res = await fetcher.get(url, { accept: 'text/html', allow: ['text/html', 'application/xhtml+xml'] });
    const final = res.finalUrl ?? res.url ?? url;
    return sameSite(url, final) ? { result: 'ok', detail: `${res.status ?? 200}` } : { result: 'moved', detail: final };
  } catch (err) {
    if (!(err instanceof FetchPolicyError)) return { result: 'unreachable', detail: String(err?.message ?? err).slice(0, 80), transient: true };
    switch (err.code) {
      case 'too_large': case 'unsupported_content': return { result: 'ok', detail: err.code };
      case 'robots_disallow': case 'access_controlled': case 'robots_unavailable': return { result: 'refused', detail: err.code };
      case 'dns_failed': return { result: 'unreachable', detail: 'no such name (DNS)', transient: false };
      case 'timeout': case 'network_error': return { result: 'unreachable', detail: err.code, transient: true };
      case 'rate_limited': return { result: 'refused', detail: 'rate_limited' };
      case 'http_error': {
        const status = Number(/HTTP (\d{3})/.exec(err.message)?.[1]);
        if (status === 404 || status === 410) return { result: 'not-found', detail: String(status) };
        if (status >= 500) return { result: 'server-error', detail: String(status), transient: true };
        return { result: 'refused', detail: String(status) };
      }
      default: return { result: 'refused', detail: err.code };
    }
  }
}

async function pool(items, size, worker) {
  const results = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: size }, async () => { while (next < items.length) { const i = next; next += 1; results[i] = await worker(items[i]); } }));
  return results;
}

const first = await pool(companies, 8, check);
// A site that did not answer, or answered with a server error, is asked once more after the rest: a busy afternoon is not a closed company.
const again = companies.map((c, i) => i).filter((i) => first[i].transient);
await new Promise((r) => setTimeout(r, 20000));
const second = await pool(again, 4, (i) => check(companies[i]));
again.forEach((i, k) => { first[i] = { ...second[k], detail: `${second[k].detail} (twice)` }; });

const csv = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
const rows = companies.map((c, i) => [c.name, c.slug, c.website, c.company_status ?? '', c.website_status ?? '', first[i].result, first[i].detail].map(csv).join(','));
await writeFile(out, `name,slug,website,company_status,website_status,result,detail\n${rows.join('\n')}\n`, 'utf8');
const tally = {};
for (const r of first) tally[r.result] = (tally[r.result] ?? 0) + 1;
console.log(JSON.stringify({ checked: companies.length, ...tally }));
console.log(`written ${out}`);
