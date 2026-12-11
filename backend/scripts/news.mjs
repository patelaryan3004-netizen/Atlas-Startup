// The news refresh, from a terminal or a workflow. See docs/news.md.
//   npm run news -- refresh [--dir PATH] [--only id,id] [--dry-run]   read the enabled feeds, keep the stories, save the results (exit 1 if no source could be read)
//   npm run news -- status [--dir PATH]                                every source: status, last read, stories kept, newest story
//   npm run news -- sources [--dir PATH]                               the registry, checked
//   npm run news -- photos [--dir PATH] [--dry-run]                    give every stored story that has none a photograph from the approved-image register (no feeds are read)
//   npm run news -- slot [--now ISO]                                   this firing's label ("2026-12-10 AM") for the workflow (GITHUB_OUTPUT)
//   npm run news -- meaningful [--dir PATH]                            was it worth a commit, and a redeploy? (compared with the last commit) commit=yes|no deploy=yes|no
// --dir defaults to NEWS_DATA_DIR, else backend/src/data. Give a copy of the data to try a refresh without touching the repository's files.
import { readFile, appendFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runRefresh } from '../src/news/refresh.js';
import { loadRegistry } from '../src/news/registry.js';
import { readState, readArticles, readRegister, writeArticles, retain } from '../src/news/newsData.js';
import { assignPhotos, registerProblems } from '../src/news/photos.js';
import { decide } from '../src/news/verdict.js';
import { slotAt } from '../src/jobsync/slot.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_DIR = path.join(here, '..', 'src', 'data');

const args = process.argv.slice(2);
const command = args.shift();
const flags = {};
for (let i = 0; i < args.length; i += 1) {
  if (!args[i].startsWith('--')) continue;
  const k = args[i].slice(2);
  flags[k] = args[i + 1] && !args[i + 1].startsWith('--') ? args[(i += 1)] : true;
}
const dir = path.resolve(flags.dir ?? process.env.NEWS_DATA_DIR ?? DEFAULT_DIR);
const out = (name, value) => (process.env.GITHUB_OUTPUT ? appendFile(process.env.GITHUB_OUTPUT, `${name}=${value}\n`) : Promise.resolve());
const rel = (iso) => (iso ? iso.replace('T', ' ').slice(0, 16) + 'Z' : 'never');

async function companies() {
  try { return JSON.parse(await readFile(path.join(DEFAULT_DIR, 'startups.json'), 'utf-8')).map((c) => ({ name: c.name, slug: c.slug ?? c.id, organisation_type: c.organisation_type ?? null })); } catch { return []; }
}

function gitDiffers(file) {
  // True when the working copy of the file is not what the last commit has.
  try { execFileSync('git', ['diff', '--quiet', 'HEAD', '--', file], { cwd: path.join(here, '..', '..'), stdio: 'ignore' }); return false; } catch { return true; }
}

switch (command) {
  case 'refresh': {
    const only = typeof flags.only === 'string' ? flags.only.split(',') : null;
    // GITHUB_EVENT_NAME is 'schedule' when GitHub's own timer started the run, 'workflow_dispatch' when a person did; anything else is a manual run.
    const trigger = process.env.GITHUB_EVENT_NAME === 'schedule' ? 'schedule' : process.env.GITHUB_EVENT_NAME ? 'dispatch' : 'manual';
    const r = await runRefresh({ dir, companies: await companies(), only, dryRun: Boolean(flags['dry-run']), trigger });
    for (const [id, row] of Object.entries(r.perSource)) {
      const c = row.last_counts;
      const rej = Object.entries(c.rejected).map(([k, n]) => `${k} ${n}`).join(', ');
      console.log(`${row.last_status.padEnd(12)} ${id.padEnd(28)} items ${String(c.items).padStart(3)}  kept ${String(c.accepted).padStart(3)}  new ${String(c.new).padStart(3)}${rej ? `  rejected: ${rej}` : ''}${row.last_error ? `  ERROR ${row.last_error.code}: ${row.last_error.message}` : ''}`);
    }
    console.log(`\n${r.run.sources_ok}/${r.run.sources_read} sources read, ${r.run.new_stories} new stories, ${r.run.stored_stories} kept in all${r.dryRun ? ' (dry run: nothing written)' : ''}`);
    await out('articles_changed', r.changed ? 'yes' : 'no');
    await out('success_advanced', r.run.sources_ok > 0 ? 'yes' : 'no');
    if (r.run.sources_ok === 0) { console.error('No source could be read.'); process.exitCode = 1; }
    break;
  }
  case 'status': {
    const [registry, state, articles] = [await loadRegistry(dir), await readState(dir), await readArticles(dir)];
    console.log(`last run ${rel(state.last_run_at)}   last success ${rel(state.last_success_at)}   stories kept ${articles.length}`);
    for (const s of registry) {
      const h = state.sources[s.id];
      const kept = articles.filter((a) => a.source_id === s.id).length;
      console.log(`${s.status.padEnd(16)} ${s.enabled ? 'on ' : 'off'} ${s.id.padEnd(28)} ${h ? `${h.last_status.padEnd(12)} read ${rel(h.last_checked_at)}  kept ${kept}  newest item ${rel(h.newest_item_at)}` : '-'}`);
    }
    break;
  }
  case 'sources': {
    const rows = await loadRegistry(dir);
    for (const s of rows) console.log(`${s.status.padEnd(16)} ${s.id.padEnd(28)} ${s.feed_url ?? '(no confirmed feed)'}`);
    console.log(`\n${rows.length} sources, ${rows.filter((s) => s.enabled).length} read`);
    break;
  }
  case 'photos': {
    const [articles, register] = [await readArticles(dir), await readRegister(dir)];
    const problems = registerProblems(register);
    if (problems.length) { console.error(`The image register has problems:\n  ${problems.join('\n  ')}`); process.exitCode = 1; break; }
    const given = assignPhotos(articles, register, Date.now());
    const by = {};
    for (const a of articles) if (a.photo_id) by[a.photo_id] = (by[a.photo_id] ?? 0) + 1;
    console.log(`${given} stories given a photograph; ${articles.filter((a) => a.photo_id).length} of ${articles.length} have one`);
    for (const [id, n] of Object.entries(by).sort((x, y) => y[1] - x[1])) console.log(`  ${String(n).padStart(3)}  ${id}`);
    if (!flags['dry-run'] && given > 0) await writeArticles(dir, retain(articles, Date.now()));
    break;
  }
  case 'slot': {
    const at = flags.now ? Date.parse(flags.now) : Date.now();
    const slot = slotAt(at)?.id ?? `${new Date(at).toISOString().slice(0, 10)} manual`;
    console.log(slot);
    await out('slot', slot);
    break;
  }
  case 'meaningful': {
    const slot = typeof flags.slot === 'string' ? flags.slot : process.env.SLOT ?? '';
    const verdict = decide({
      articlesChanged: gitDiffers(path.join(dir, 'news_articles.json')),
      successAdvanced: gitDiffers(path.join(dir, 'news_state.json')),
      slot,
    });
    console.log(`commit=${verdict.commit ? 'yes' : 'no'} deploy=${verdict.deploy ? 'yes' : 'no'} (${verdict.reason})`);
    await out('commit', verdict.commit ? 'yes' : 'no');
    await out('deploy', verdict.deploy ? 'yes' : 'no');
    await out('reason', verdict.reason);
    break;
  }
  default:
    console.error('usage: news.mjs refresh|status|sources|slot|meaningful');
    process.exitCode = 2;
}
