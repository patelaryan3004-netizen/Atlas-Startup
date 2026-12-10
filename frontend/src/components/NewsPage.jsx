import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchNewsFeed } from '../api.js';
import { usePageMeta } from '../hooks/usePageMeta.js';
import { checkedLabel, groupByDay, publishedLabel, safeHref } from '../newsFormat.js';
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

// "A", "A and B", "A, B and C".
const joinNames = (names) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);

function Story({ story, lead = false }) {
  const href = safeHref(story.url);
  const headline = href
    ? <a className="news-link" href={href} target="_blank" rel="noopener noreferrer">{story.title}<span className="sr-only"> (opens in a new tab)</span></a>
    : <span className="news-link">{story.title}</span>;
  const profile = story.company && /^[a-z0-9-]+$/i.test(story.company.slug) ? story.company : null;
  const meta = (
    <p className="news-meta">
      <span>{story.publisher}</span>
      <time dateTime={story.published_at}>{publishedLabel(story.published_at)}</time>
      {story.topic_label && <span className="badge badge-green">{story.topic_label}</span>}
      {PAYWALL_WORDS[story.paywall] && <span className="badge badge-peach">{PAYWALL_WORDS[story.paywall]}</span>}
      {profile && <a className="news-company" href={`/startup/${profile.slug}`} aria-label={`${profile.name} on Still Early`}>{profile.name} profile</a>}
    </p>
  );
  const excerpt = story.excerpt ? <p className="news-excerpt">{story.excerpt}</p> : null;
  return lead
    ? (<article className="news-lead" aria-labelledby="news-lead-title"><p className="news-kicker">Latest</p><h2 id="news-lead-title">{headline}</h2>{excerpt}{meta}</article>)
    : (<li className="news-item">{headline}{excerpt}{meta}</li>);
}

// Australian startup news, read from what the twice-daily refresh stored. A visitor's page load never makes the server collect anything: it only reads.
// Each story links to the publisher's own page and says who published it and when; nothing here is written by this site.
export default function NewsPage({ chrome = {} }) {
  const [topic, setTopic] = useState('');
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const [period, setPeriod] = useState('recent');
  const [page, setPage] = useState({ status: 'loading', lead: null, results: [], hasMore: false, nextOffset: null, count: 0, olderCount: 0, checked: null, stale: false, sources: [], topics: TOPICS });
  const [more, setMore] = useState({ busy: false, failed: false });
  const generation = useRef(0);
  usePageMeta({
    title: 'Australian startup news · Still Early',
    description: 'Funding, launches and the people building what comes next: recent Australian startup news, each story linked to its publisher.',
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
    read(0, ctrl.signal)
      .then((r) => { if (!ctrl.signal.aborted) setPage({ status: 'ready', lead: r.lead, results: r.results, hasMore: r.hasMore, nextOffset: r.nextOffset, count: r.count, olderCount: r.older_count ?? 0, checked: r.last_checked_at, stale: r.stale, sources: r.sources ?? [], topics: r.topic_list ?? TOPICS }); })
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
  const groups = groupByDay(page.results);
  const empty = page.status === 'ready' && !page.lead && page.results.length === 0;

  return (
    <div id="investorsView" className="news-page">
      <SiteHeader go={chrome.go} counts={chrome.counts} menu={chrome.menu} />
      <main className="inv-main" id="news-main">
        <header className="news-head" aria-labelledby="news-title">
          <h1 id="news-title">Australian startup news</h1>
          <p className="news-sub">Funding, launches and the people building what comes next.</p>
          {page.status === 'ready' && checked && <p className="news-checked">Last checked <time dateTime={page.checked}>{checked}</time></p>}
          {page.status === 'ready' && page.stale && (
            <p className="news-stale" role="status">
              {checked
                ? `The news has not been updated since ${checked}. It is checked twice a day, so an update may be overdue.`
                : 'The news has not been checked yet.'}
            </p>
          )}
        </header>

        <div className="news-tools">
          <ul className="news-chips" aria-label="Topics">
            <li><button type="button" className="news-chip" aria-pressed={topic === ''} onClick={() => setTopic('')}>All</button></li>
            {page.topics.map((t) => (
              <li key={t.id}><button type="button" className="news-chip" aria-pressed={topic === t.id} onClick={() => setTopic(topic === t.id ? '' : t.id)}>{t.label}</button></li>
            ))}
          </ul>
          <div className="news-search">
            <label className="field">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
              <input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Search headlines or companies" aria-label="Search headlines or companies" autoComplete="off" maxLength={100} />
            </label>
          </div>
        </div>

        {page.status === 'loading' && <p className="news-none" role="status">Loading…</p>}
        {page.status === 'error' && <p className="news-none" role="alert">Could not load the news right now. Try again in a moment.</p>}

        {period === 'older' && page.status === 'ready' && <h2 className="news-day" style={{ marginTop: 0 }}>Older stories</h2>}
        {page.lead && <Story story={page.lead} lead />}

        {groups.map((g) => (
          <section key={g.key} aria-label={g.label}>
            <h2 className="news-day">{g.label}</h2>
            <ul className="news-list">{g.items.map((s) => <Story key={s.id} story={s} />)}</ul>
          </section>
        ))}

        {empty && (
          <p className="news-none">
            {filtered ? 'No stories match.' : period === 'older' ? 'No older stories yet.' : 'No stories to show yet. The news is checked twice a day.'}
            {filtered && <button type="button" className="news-clear" onClick={clear}>Clear filters</button>}
          </p>
        )}

        {page.status === 'ready' && (
          <div className="news-foot">
            {page.hasMore && (
              <button type="button" className="btn btn-secondary news-more" onClick={loadMore} disabled={more.busy}>
                {more.busy ? 'Loading…' : more.failed ? 'Could not load more: try again' : 'Show more stories'}
              </button>
            )}
            {period === 'recent' && page.olderCount > 0 && !filtered && (
              <button type="button" className="btn btn-quiet news-more" onClick={() => setPeriod('older')}>Browse older stories ({page.olderCount})</button>
            )}
            {period === 'older' && <button type="button" className="btn btn-quiet news-more" onClick={() => setPeriod('recent')}>Back to the last 14 days</button>}
          </div>
        )}

        {page.status === 'ready' && (
          <p className="news-method">
            {page.sources.length > 0 ? `Read from ${joinNames(page.sources.map((x) => x.name))}. ` : ''}
            This is a partial view of Australian startup news, not all of it. Each story links to the publisher, which holds the article; some publishers ask for a subscription. Topics are set by simple rules on the headline, and a story with no clear topic has none.
          </p>
        )}
      </main>
    </div>
  );
}
