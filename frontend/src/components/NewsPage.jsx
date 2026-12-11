import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchNewsFeed } from '../api.js';
import { usePageMeta } from '../hooks/usePageMeta.js';
import { checkedLabel, dayHeading, dayOf, publishedLabel, safeHref } from '../newsFormat.js';
import SiteHeader from './brand/SiteHeader.jsx';
import '../investors.css';
import '../news.css';

// The same list the server classifies by (backend/src/news/classify.js); the server's own list replaces it once the page has loaded.
const TOPICS = [
  { id: 'funding', label: 'Funding' },
  { id: 'launches', label: 'Launches' },
  { id: 'acquisitions', label: 'Acquisitions' },
  { id: 'venture-capital', label: 'Venture capital' },
  { id: 'ecosystem', label: 'Ecosystem' },
];
const PAYWALL_WORDS = { yes: 'Subscribers', partial: 'May need a subscription' };
const PAGE = 20;
const TRIO = 3; // stories under the lead
const INLINE_FUNDING_AFTER = 4; // on a phone the funding list sits after the first few stories

// "A", "A and B", "A, B and C".
const joinNames = (names) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);

// The page's one graphic motif: first light, a half sun on a horizon.
const Sun = ({ className = '' }) => <span className={`news-sun ${className}`} aria-hidden="true" />;

// A story's picture. In order: the publisher's own picture, only when the server sent one (that source permits it); else an approved licensed photograph from the register
// (served from this site, with its credit and an "Illustrative image" or "File photo" label); else nothing, and the page draws the typographic layout. A picture that fails to
// load becomes the typographic layout too, credit and all, never an empty box. `licensed: false` is for places too small to carry a credit (the index rows).
// -> { img, credit } (both null when there is no picture).
const PHOTO_BASE = /^\/img\/news\/[a-z0-9-]+$/;
function usePicture(story, { sizes = '100vw', licensed = true } = {}) {
  const [failed, setFailed] = useState(false);
  const publisher = safeHref(story.image?.url);
  if (failed) return { img: null, credit: null };
  if (publisher) return { img: <img className="news-photo" src={publisher} alt={story.image.alt ?? ''} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setFailed(true)} />, credit: null };
  const p = licensed ? story.photo : null;
  if (!p || !PHOTO_BASE.test(p.base ?? '') || !Array.isArray(p.widths) || !p.widths.length) return { img: null, credit: null };
  const srcSet = (fmt) => p.widths.map((w) => `${p.base}-${w}.${fmt} ${w}w`).join(', ');
  const widest = Math.max(...p.widths);
  const img = (
    <picture>
      {(p.formats ?? []).includes('avif') && <source type="image/avif" srcSet={srcSet('avif')} sizes={sizes} />}
      <source type="image/webp" srcSet={srcSet('webp')} sizes={sizes} />
      <img className="news-photo" src={`${p.base}-${widest}.webp`} srcSet={srcSet('webp')} sizes={sizes} alt={p.alt ?? ''} width={p.width ?? undefined} height={p.height ?? undefined} loading="lazy" decoding="async" style={{ objectPosition: `${Number(p.focal?.x ?? 50)}% ${Number(p.focal?.y ?? 50)}%` }} onError={() => setFailed(true)} />
    </picture>
  );
  const creditUrl = safeHref(p.credit?.url);
  const licenseUrl = safeHref(p.credit?.license_url);
  const credit = (
    <p className="news-credit">
      <span className="news-credit-label">{p.label}</span>
      {p.credit?.text && <span>{creditUrl ? <a href={creditUrl} target="_blank" rel="noopener noreferrer">{p.credit.text}</a> : p.credit.text}</span>}
      {p.credit?.license && <span>{licenseUrl ? <a href={licenseUrl} target="_blank" rel="noopener noreferrer">{p.credit.license}</a> : p.credit.license}</span>}
    </p>
  );
  return { img, credit };
}

function Headline({ story, className = '', stretch = false }) {
  const href = safeHref(story.url);
  const cls = `news-hl ${stretch ? 'news-hl-stretch' : ''} ${className}`;
  return href
    ? <a className={cls} href={href} target="_blank" rel="noopener noreferrer">{story.title}<span className="sr-only"> (opens in a new tab)</span></a>
    : <span className={cls}>{story.title}</span>;
}

function Meta({ story, topic = true }) {
  const profile = story.company && /^[a-z0-9-]+$/i.test(story.company.slug) ? story.company : null;
  return (
    <p className="news-meta">
      {topic && story.topic_label && <span className="news-tag">{story.topic_label}</span>}
      <span>{story.publisher}</span>
      <time dateTime={story.published_at}>{publishedLabel(story.published_at)}</time>
      {PAYWALL_WORDS[story.paywall] && <span className="news-lock">{PAYWALL_WORDS[story.paywall]}</span>}
      {profile && <a className="news-company" href={`/startup/${profile.slug}`} aria-label={`${profile.name} on Still Early`}>{profile.name} profile</a>}
    </p>
  );
}

// The lead: a photograph beside a coral-tint panel (7 : 5). With no photograph the same space is a deliberate layout: a large half sun on paper.
function LeadTile({ story }) {
  const { img: photo, credit } = usePicture(story, { sizes: '(max-width: 760px) 100vw, 58vw' });
  const href = safeHref(story.url);
  return (
    <article className={`news-lead ${photo ? 'news-lead-photo' : 'news-lead-type'}`} aria-labelledby="news-lead-title">
      <div className="news-lead-art">
        {photo ? <>{photo}{credit && <div className="news-credit-bar">{credit}</div>}</> : (
          <>
            {story.topic_label && <span className="news-ghost" aria-hidden="true">{story.topic_label}</span>}
            <Sun className="news-sun-xl" />
            <span className="news-horizon" aria-hidden="true" />
          </>
        )}
      </div>
      <div className="news-lead-panel">
        <div className="news-lead-top">
          <span className="news-tag">{story.topic_label ?? 'Latest'}</span>
          {story.amount && <span className="news-sticker">{story.amount}</span>}
        </div>
        <h2 id="news-lead-title"><Headline story={story} /></h2>
        <div className="news-lead-foot">
          <Meta story={story} topic={false} />
          {href && <a className="news-read" href={href} target="_blank" rel="noopener noreferrer" aria-label={`Read “${story.title}” at ${story.publisher} (opens in a new tab)`}>Read at {story.publisher} <span aria-hidden="true">↗</span></a>}
        </div>
        {photo && <Sun className="news-sun-lg" />}
        {photo && <span className="news-horizon" aria-hidden="true" />}
      </div>
    </article>
  );
}

// One of the three stories under the lead, on a shared grid with a different emphasis each: a photograph story (4 : 3, then 16 : 9), or, with no photograph, a navy
// typographic tile in the middle and a light one beside it.
function TrioTile({ story, index }) {
  const { img: photo, credit } = usePicture(story, { sizes: '(max-width: 760px) 100vw, 33vw' });
  const kind = photo ? 'news-t-photo' : index === 1 ? 'news-t-ink' : 'news-t-paper';
  return (
    <article className={`news-t ${kind}`}>
      {photo && <figure className="news-t-fig"><div className={index === 0 ? 'news-t-art news-ratio-43' : 'news-t-art news-ratio-169'}>{photo}</div>{credit}</figure>}
      <div className="news-t-text">
        {story.topic_label && <span className="news-tag">{story.topic_label}</span>}
        <h3><Headline story={story} stretch /></h3>
        <Meta story={story} topic={false} />
      </div>
      {!photo && index === 1 && <Sun className="news-sun-sm" />}
    </article>
  );
}

function Row({ story }) {
  const { img: photo } = usePicture(story, { sizes: '120px', licensed: false });
  return (
    <li className="news-row">
      <span className="news-date">{publishedLabel(story.published_at)}</span>
      <div className="news-row-main">
        <h3 className="news-row-title"><Headline story={story} stretch /></h3>
        {story.excerpt && <p className="news-excerpt">{story.excerpt}</p>}
        <Meta story={story} />
      </div>
      <div className={photo ? 'news-row-photo' : 'news-row-photo news-row-none'} aria-hidden={photo ? undefined : 'true'}>{photo}</div>
      <span className="news-go" aria-hidden="true">↗</span>
    </li>
  );
}

// The rows, with a small-caps heading over each day. `after` is the story just above (when the list is split by the funding box), so a day is not headed twice.
function Rows({ stories, after = null }) {
  const out = [];
  let last = after ? dayOf(after.published_at) : null;
  for (const s of stories) {
    const k = dayOf(s.published_at);
    if (k && k !== last) { out.push(<li key={`d-${k}-${s.id}`} className="news-day" aria-hidden="true">{dayHeading(s.published_at)}</li>); last = k; }
    out.push(<Row key={s.id} story={s} />);
  }
  return <ul className="news-rows">{out}</ul>;
}

function FundingBox({ stories, className }) {
  if (!stories.length) return null;
  return (
    <section className={`news-funding ${className}`} aria-label="Funding this week">
      <h2 className="news-label"><Sun className="news-sun-xs" />Funding this week</h2>
      <ol className="news-funding-list">
        {stories.map((s, i) => (
          <li key={s.id}>
            <span className="news-funding-n" aria-hidden="true">[{String(i + 1).padStart(2, '0')}]</span>
            <div>
              {s.amount && <p className="news-amount">{s.amount}</p>}
              <Headline story={s} className="news-funding-title" />
              <p className="news-meta"><span>{s.publisher}</span><time dateTime={s.published_at}>{publishedLabel(s.published_at)}</time></p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

function Skeleton() {
  return (
    <div className="news-skeleton" role="status" aria-label="Loading the news">
      {[0, 1, 2, 3].map((i) => <div key={i} className="news-skel-row"><i className="s" /><div><i /><i className="s" /></div><i className="th" /></div>)}
    </div>
  );
}

// Australian startup news, read from what the refresh stored. A visitor's page load never makes the server collect anything: it only reads.
// Each story links to the publisher's own page and says who published it and when; nothing here is written by this site.
export default function NewsPage({ chrome = {} }) {
  const [topic, setTopic] = useState('');
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const [period, setPeriod] = useState('recent');
  const [page, setPage] = useState({ status: 'loading', lead: null, supporting: [], results: [], funding: [], hasMore: false, nextOffset: null, count: 0, olderCount: 0, checked: null, stale: false, twiceDaily: false, sources: [], topics: TOPICS });
  const [more, setMore] = useState({ busy: false, failed: false });
  const generation = useRef(0);
  usePageMeta({
    title: 'Australian startup news · Still Early',
    description: 'Funding, launches and what comes next: recent Australian startup news, each story linked to its publisher.',
    path: '/news',
  });

  // Searching waits for a pause in typing, so each letter is not a request.
  useEffect(() => {
    const id = setTimeout(() => setQ(text.trim()), 250);
    return () => clearTimeout(id);
  }, [text]);

  const read = useCallback((offset, signal) => fetchNewsFeed({ window: period, topic, q, offset, limit: PAGE, signal }), [period, topic, q]);

  useEffect(() => {
    const ctrl = new AbortController();
    generation.current += 1;
    setMore({ busy: false, failed: false });
    setPage((p) => ({ ...p, status: p.status === 'ready' ? 'ready' : 'loading' }));
    read(0, ctrl.signal)
      .then((r) => {
        if (ctrl.signal.aborted) return;
        setPage({
          status: 'ready', lead: r.lead, supporting: r.supporting ?? [], results: r.results, funding: r.funding_week ?? [], hasMore: r.hasMore, nextOffset: r.nextOffset, count: r.count,
          olderCount: r.older_count ?? 0, checked: r.last_checked_at, stale: r.stale, twiceDaily: Boolean(r.checked_twice_daily), sources: r.sources ?? [], topics: r.topic_list ?? TOPICS,
        });
      })
      .catch((err) => { if (!ctrl.signal.aborted && err.name !== 'AbortError') setPage((p) => ({ ...p, status: 'error' })); });
    return () => ctrl.abort();
  }, [read]);

  const loadMore = async () => {
    if (more.busy || page.nextOffset == null) return;
    const mine = generation.current;
    setMore({ busy: true, failed: false });
    try {
      const r = await read(page.nextOffset);
      if (mine !== generation.current) return;
      setPage((p) => ({ ...p, results: [...p.results, ...r.results], hasMore: r.hasMore, nextOffset: r.nextOffset }));
      setMore({ busy: false, failed: false });
    } catch (e) {
      if (mine === generation.current) setMore({ busy: false, failed: true });
    }
  };

  const filtered = Boolean(topic || q);
  const clear = () => { setTopic(''); setText(''); setQ(''); };
  const checked = checkedLabel(page.checked);
  const ready = page.status === 'ready';
  const hasGrid = Boolean(page.lead);
  // The three stories under the lead: the server's supporting stories, then the next of the list; none of them is repeated below or in the funding box.
  const trio = hasGrid ? [...page.supporting, ...page.results].slice(0, TRIO) : [];
  const shown = new Set([page.lead?.id, ...trio.map((s) => s.id)].filter(Boolean));
  const rows = page.results.filter((s) => !shown.has(s.id));
  const funding = page.funding.filter((s) => !shown.has(s.id));
  const empty = ready && !hasGrid && page.results.length === 0;
  const quiet = ready && !hasGrid && page.results.length > 0 && !filtered && period === 'recent';
  const head = rows.slice(0, INLINE_FUNDING_AFTER);
  const tail = rows.slice(INLINE_FUNDING_AFTER);

  return (
    <div id="investorsView" className="news-page">
      <SiteHeader go={chrome.go} counts={chrome.counts} menu={chrome.menu} />
      <main className="inv-main" id="news-main">
        <header className="news-mast" aria-labelledby="news-title">
          <h1 id="news-title">News<Sun className="news-sun-title" /></h1>
          <div className="news-mast-side">
            <p className="news-sub">From Australia’s startup community</p>
            {ready && checked && (
              <p className="news-checked">
                Last checked <time dateTime={page.checked}>{checked}</time>
                {page.twiceDaily && <span> · Checked twice daily</span>}
              </p>
            )}
          </div>
        </header>
        {ready && page.stale && (
          <p className="news-stale" role="status">
            {checked
              ? `The news has not been updated since ${checked}. An update may be overdue.`
              : 'The news has not been checked yet.'}
          </p>
        )}

        <div className="news-bar">
          <nav aria-label="Topics" className="news-tabs-wrap">
            <ul className="news-tabs">
              <li><button type="button" className="news-tab" aria-pressed={topic === ''} aria-current={topic === '' ? 'true' : undefined} onClick={() => setTopic('')}>Latest</button></li>
              {page.topics.map((t) => (
                <li key={t.id}><button type="button" className="news-tab" aria-pressed={topic === t.id} aria-current={topic === t.id ? 'true' : undefined} onClick={() => setTopic(topic === t.id ? '' : t.id)}>{t.label}</button></li>
              ))}
            </ul>
          </nav>
          <label className="news-search">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
            <input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Search headlines or companies" aria-label="Search headlines or companies" autoComplete="off" maxLength={100} />
          </label>
        </div>

        {page.status === 'loading' && <Skeleton />}
        {page.status === 'error' && <p className="news-none" role="alert">Could not load the news right now. Try again in a moment.</p>}

        {hasGrid && <LeadTile story={page.lead} />}
        {trio.length > 0 && (
          <section className={`news-trio news-trio-${trio.length}`} aria-label="More top stories">
            {trio.map((s, i) => <TrioTile key={s.id} story={s} index={i} />)}
          </section>
        )}

        {ready && !empty && (
          <div className={funding.length ? 'news-body' : 'news-body news-body-solo'}>
            <section className="news-latest" aria-label={period === 'older' ? 'Older stories' : 'Latest'}>
              <div className="news-index-head">
                <h2 className="news-label"><Sun className="news-sun-xs" />{period === 'older' ? 'Older stories' : 'Latest'}</h2>
                {period === 'recent' && page.count > 0 && <span className="news-count">{page.count} {page.count === 1 ? 'story' : 'stories'} in the last 14 days</span>}
              </div>
              {quiet && <p className="news-quiet"><Sun className="news-sun-sm" />A quiet day. Here is the last fortnight.</p>}
              <Rows stories={head} />
              <FundingBox stories={funding} className="news-funding-inline" />
              <Rows stories={tail} after={head.at(-1)} />
              <div className="news-foot">
                {page.hasMore && (
                  <button type="button" className="news-btn" onClick={loadMore} disabled={more.busy}>
                    {more.busy ? 'Loading…' : more.failed ? 'Could not load more: try again' : 'Load more'}
                  </button>
                )}
                {period === 'recent' && page.olderCount > 0 && !filtered && (
                  <button type="button" className="news-btn news-btn-quiet" onClick={() => setPeriod('older')}>Browse older stories ({page.olderCount})</button>
                )}
                {period === 'older' && <button type="button" className="news-btn news-btn-quiet" onClick={() => setPeriod('recent')}>Back to the last 14 days</button>}
              </div>
            </section>
            {funding.length > 0 && (
              <aside className="news-side">
                <FundingBox stories={funding} className="news-funding-side" />
              </aside>
            )}
          </div>
        )}

        {empty && (
          <div className="news-empty">
            <Sun className="news-sun-md" />
            <div>
              <p className="news-empty-title">{filtered ? 'No stories match.' : period === 'older' ? 'No older stories yet.' : 'No stories to show yet.'}</p>
              {filtered && <button type="button" className="news-clear" onClick={clear}>Clear filters</button>}
            </div>
          </div>
        )}

        {ready && (
          <p className="news-method">
            {page.sources.length > 0 ? `Read from ${joinNames(page.sources.map((x) => x.name))}. ` : ''}
            This is a partial view of Australian startup news, not all of it. Each story links to the publisher, which holds the article; some publishers ask for a subscription. Topics are set by simple rules on the headline, and a story with no clear topic has none.
          </p>
        )}
      </main>
    </div>
  );
}
