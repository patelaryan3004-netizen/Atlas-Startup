// The approved-image register for the news page: free, properly licensed photographs a story may show even when its publisher does not permit its own pictures.
//   node scripts/news-images.mjs build [--only id,id] [--force]   download each approved photograph from its stated source and write responsive AVIF and WebP files to frontend/public/img/news/
//   node scripts/news-images.mjs verify                           check the register and that every file it names exists
//   node scripts/news-images.mjs doc                              write docs/news-images.md (the register as a table)
// sharp is not a dependency of the project (the pictures are made once, like the gallery covers): install it where you run this and set SHARP_FROM to that folder.
import { readFile, writeFile, mkdir, stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { registerProblems } from '../src/news/photos.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const REGISTER = path.join(here, '..', 'src', 'data', 'news_images.json');
const PUBLIC = path.join(here, '..', '..', 'frontend', 'public');
const DOC = path.join(here, '..', '..', 'docs', 'news-images.md');
const USER_AGENT = 'AUStartupMapBot/1.0 (+https://stillearly-au.vercel.app/; news images)';
const MAX_BYTES = 60 * 1024 * 1024;

const [command, ...rest] = process.argv.slice(2);
const flags = {};
for (let i = 0; i < rest.length; i += 1) if (rest[i].startsWith('--')) flags[rest[i].slice(2)] = rest[i + 1] && !rest[i + 1].startsWith('--') ? rest[(i += 1)] : true;

const load = async () => JSON.parse(await readFile(REGISTER, 'utf-8'));
const save = (rows) => writeFile(REGISTER, `${JSON.stringify(rows, null, 1)}\n`, 'utf-8');
const exists = (f) => stat(f).then(() => true, () => false);
const fileOf = (a, w, fmt) => path.join(PUBLIC, `${a.base.replace(/^\//, '')}-${w}.${fmt}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function download(url) {
  const res = await fetch(url, { headers: { 'user-agent': USER_AGENT, accept: 'image/jpeg,image/png,image/webp' }, redirect: 'follow', signal: AbortSignal.timeout(120000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const type = (res.headers.get('content-type') ?? '').split(';')[0];
  if (!/^image\/(jpeg|png|webp)$/.test(type)) throw new Error(`not a photograph (${type || 'no type'})`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > MAX_BYTES) throw new Error('file too large');
  return buf;
}

switch (command) {
  case 'build': {
    const sharp = createRequire(process.env.SHARP_FROM ? path.join(path.resolve(process.env.SHARP_FROM), 'package.json') : import.meta.url)('sharp');
    const only = typeof flags.only === 'string' ? flags.only.split(',') : null;
    const rows = await load();
    for (const r of rows) {
      if (only && !only.includes(r.id)) continue;
      const missing = !r.asset.sha256 || !(await Promise.all(r.asset.widths.flatMap((w) => r.asset.formats.map((f) => exists(fileOf(r.asset, w, f)))))).every(Boolean);
      if (!missing && !flags.force) { console.log(`ok       ${r.id}`); continue; }
      try {
        const buf = await download(r.source.download_url);
        const meta = await sharp(buf).rotate().metadata();
        await mkdir(path.dirname(fileOf(r.asset, 640, 'webp')), { recursive: true });
        let bytes = 0;
        for (const w of r.asset.widths) {
          const base = sharp(buf).rotate().resize({ width: Math.min(w, meta.width), withoutEnlargement: true });
          const avif = await base.clone().avif({ quality: 52, effort: 4 }).toBuffer();
          const webp = await base.clone().webp({ quality: 78, effort: 5 }).toBuffer();
          await writeFile(fileOf(r.asset, w, 'avif'), avif); await writeFile(fileOf(r.asset, w, 'webp'), webp);
          bytes += avif.length + webp.length;
        }
        r.asset.width = meta.width; r.asset.height = meta.height; r.asset.sha256 = createHash('sha256').update(buf).digest('hex'); r.asset.bytes = bytes;
        console.log(`built    ${r.id}  ${meta.width}x${meta.height}  ${(bytes / 1024).toFixed(0)} KB`);
      } catch (err) { console.error(`FAILED   ${r.id}: ${err.message}`); process.exitCode = 1; }
      await sleep(1500);
    }
    await save(rows);
    break;
  }
  case 'verify': {
    const rows = await load();
    const problems = registerProblems(rows);
    for (const r of rows) for (const w of r.asset.widths) for (const f of r.asset.formats) if (!(await exists(fileOf(r.asset, w, f)))) problems.push(`${r.id}: missing file ${path.relative(PUBLIC, fileOf(r.asset, w, f))}`);
    console.log(problems.length ? problems.join('\n') : `${rows.length} approved photographs, every file present`);
    process.exitCode = problems.length ? 1 : 0;
    break;
  }
  case 'doc': {
    const rows = await load();
    const esc = (s) => String(s ?? '').replace(/\|/g, '\\|');
    const lines = [
      '# Approved news photographs (the register)', '',
      'Generated from `backend/src/data/news_images.json` by `npm run news-images -- doc`. Do not edit by hand.', '',
      'Free, properly licensed photographs a news story may show even when its publisher does not allow its own pictures (`image_allowed: false` governs the publisher\'s pictures only). Every entry was checked on the date shown against the licence on its source page. **Illustrative** photographs are labelled "Illustrative image" on the page; a **subject** photograph of the actual company, product or person is captioned as a file photograph with its date when it is old. Nothing here is a photograph of a person or company a story reports on unless it says so.', '',
      '| Id | Kind | Subject / what it shows | Creator (credit) | Licence | Source page | Photo date | Checked | People | Edits and attribution |', '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
      ...rows.map((r) => `| \`${r.id}\` | ${r.kind === 'subject' ? 'Subject photo' : 'Illustrative stock'} | ${esc(r.subject ? `${r.subject.name}: ${r.alt}` : r.alt)} | ${esc(r.credit.name)} | [${esc(r.license.name)}](${r.license.url ?? r.source.page_url}) | [${esc(r.source.site)}](${r.source.page_url}) | ${esc(r.photo_date ?? 'unknown')} | ${r.checked_on} | ${r.people ? 'yes' : 'none'} | ${esc(r.edits)} ${esc(r.attribution)}.${r.license.restrictions ? ` Note: ${esc(r.license.restrictions)}.` : ''}${r.note ? ` ${esc(r.note)}` : ''} |`),
      '', '## Permission evidence', '',
      ...rows.map((r) => `- \`${r.id}\`: ${r.license.permission_evidence}.`), '',
    ];
    await writeFile(DOC, `${lines.join('\n')}\n`, 'utf-8');
    console.log(`wrote ${path.relative(process.cwd(), DOC)}`);
    break;
  }
  default:
    console.error('usage: news-images.mjs build|verify|doc');
    process.exitCode = 2;
}
