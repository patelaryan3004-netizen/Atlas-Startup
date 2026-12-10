# News

The news page (`/news`) lists Australian startup stories from publishers' own public feeds, refreshed twice a day by a scheduled job. **Status: built and tested on the branch `feature/news-refresh`. Not merged, not deployed, not scheduled.** Nothing here has run on GitHub.

## What a visitor sees

- **A compact header:** the title, "Funding, launches and what comes next.", and a small "Last checked …" time (Melbourne time, zone named). It is the time of the last refresh in which at least one source could be read. "Checked twice daily" is added only after the schedule itself (not a person pressing a button) has run a refresh that worked, and only while the news is not overdue; until then the page shows just the real last-check time.
- **One slim topic row** (Latest, Funding, Launches, Acquisitions, Venture capital, Ecosystem) with an underline on the active one, and search beside it on a desktop (below it on a phone). On a phone the row scrolls sideways; every item is a button, so the keyboard reaches it.
- **Three top stories:** a large lead on the left (about two thirds), two supporting stories stacked on the right, about 480 px tall on a desktop. A story with a permitted photograph shows it (the lead's headline sits over a dark gradient; a supporting story's headline sits on a light surface under a smaller photograph). A story with no usable photograph gets a deliberate typographic tile: a navy panel for the lead, a light panel with a green rule for the others. With fewer than three stories the grid adapts (two, one, or none).
- **Latest** (about 70%): rows on the page with fine rules, each with the headline, an excerpt if permitted, topic, publisher and date, a "May need a subscription" label for publishers known to carry subscriber content, a company profile link only when the headline reliably names one company in the directory, a landscape thumbnail if permitted, and "Read at <publisher> ↗". "Load more" loads the next page; "Browse older stories" opens everything older than 14 days (up to a year).
- **Funding this week** (about 30%): up to five funding stories from the last 7 days, newest first, not repeating the three top stories. An amount is shown only when the headline itself states it, exactly as the publisher wrote it ("$62m" is not turned into A$ or US$). The section is hidden when nothing qualifies. On a phone it moves to after the first four latest stories.
- **A stale notice** appears only when the last successful refresh is more than 36 hours old, or there has never been one.
- No "Get the latest" button, no implementation wording, and no "exclusive", "breaking", "live" or "trending" badge. A page load only reads stored files; it never goes to a publisher.

**The top-story rules.** The lead is the newest story published in the last 72 hours that has a classified topic and is not marked as subscriber content. The two supporting stories are the next newest stories of the last 7 days with a topic and no subscriber label, from a publisher not already in the grid when there is one. Newest first is the only ranking: nothing is called "most important". The grid is shown on the plain first page only (no topic or search), and its stories are not repeated in the list or the funding box.

**Pictures.** The code reads the picture address a publisher's own feed gives for a story and shows it from the publisher's server (nothing is downloaded or stored here; the page asks the visitor's browser to fetch it with no referrer). A source's picture is stored and shown only when its registry row has `image_allowed: true`, and **every row is `false` today**: I found no permission to reuse any publisher's photographs. SmartCompany's terms say copyright in images stays with each contributor and nothing may be reproduced without written permission; Business News Australia's terms prohibit copying and displaying its content without authorisation; for the others no terms page was found at the usual addresses. So the live page uses the typographic tiles. To turn pictures on for a source, get that publisher's permission, then set `image_allowed` to `true` in `news_sources.json` and run a refresh. Alt text is the publisher's own caption when the feed gave one, and empty otherwise (the headline beside a picture already says what the story is, and a picture is never described by guessing). Excerpts are off for the same reason (`excerpt_allowed`).

**One thing to decide about Business News Australia.** Its terms (checked 11 Dec 2026) also prohibit "collecting content in a database" without authorisation and prohibit AI scraping. This system stores only the headline and link of items the publisher puts in its public RSS feed and uses no AI, but the wording is broad. Ask them to confirm, or switch the source off (`enabled: false`, `status: "awaiting_review"`).

## How stories are chosen

Deterministic rules, no model (`backend/src/news/classify.js`):

1. A source's `scope` says how much of its feed is wanted: `startup` (a startup title: kept when about startups, Australia or a directory company, or when a topic rule applies), `general` (business or technology news: kept only when about startups, venture capital or founders), `global` (not Australian: startups and Australia both needed).
2. Promotional and job-advertisement headlines are dropped.
3. A topic is set only when a rule on the headline clearly applies (acquisition, fund, funding with money or a round, launch, ecosystem); otherwise it is empty.
4. Nothing is invented: no summaries, amounts or investors are written.
5. A story links to a company profile only for an exact, whole-word, single-company match of a directory name that is not an everyday word.

## Dates and duplicates

Each story stores `published_at` (the publisher's time, never replaced), `modified_at` (the publisher's own "updated" time, kept apart), `first_seen_at`, and its canonical address. When a source was last read, and how that went, is the source's record in `news_state.json`, not a field on every story, so a second run with nothing new changes no story. A story with no date, an invalid date, a date more than a day in the future, a feed that stamps every item with one time, or older than a year is not kept (and the source's record says how many were refused and why). Duplicates are removed by canonical address (tracking parameters and fragments ignored, `www` ignored) and by the source's own item id; the same story from two different publishers is deliberately not merged.

## The sources

`backend/src/data/news_sources.json` is the registry: publisher, homepage, confirmed feed address, type, status (`working`, `awaiting_review`, `unavailable`), enabled, scope, paywall, excerpt/image permission, the date the feed was confirmed, and notes. People edit it; a refresh never writes it. Only a working source with a confirmed feed can be enabled (the tests enforce this). What a refresh learns goes to `news_state.json`: last read, last success, ETag and Last-Modified (reads are conditional), counts kept and refused, errors.

Checked on 10 December 2026 with a real refresh into an isolated copy of the data:

| Source | Status | Stories kept | Note |
| --- | --- | ---: | --- |
| Startup Daily | working | 7 | RSS; robots allow |
| SmartCompany (startups) | working | 10 | RSS |
| SmartCompany (all news) | working | 1 | RSS; general news filtered to startup stories; same address as the startups feed counts once |
| InnovationAus | awaiting review, not read | 0 | RSS reads from a home connection, but answers 403 to GitHub's servers (11 Dec 2026): the scheduled job cannot read it, and it is not worked around |
| Business News Australia | working | 10 | RSS at `/rss.xml`; filtered (40 of 50 refused as unrelated) |
| Startup News (WA) | working | 13 | RSS; publishes only now and then (newest 4 Nov) |
| Capital Brief | working | 2 | Atom "Latest"; headline and link only (its robots.txt says ai-input=no; this system uses no AI); subscription publication |
| Innovation Bay | working | 9 | WordPress feed; its own news only, never the job network |
| Antler (Insights) | working | 8 | global blog feed filtered to Australia |
| Black Nova VC | working, dormant | 0 | feed answers, newest post 2020 |
| Tech Council of Australia | working | 5 | policy news; filtered |
| Google News | awaiting review, not read | 0 | was the only source; redirect links cannot be matched to a publisher's address and its terms limit automated use |
| Overnight Success | awaiting review | 0 | domain does not resolve; needs the real address |
| Blackbird, AirTree, Square Peg, Investible, Startmate | awaiting review | 0 | sites read, no feed advertised, no news page found |
| Main Sequence | awaiting review | 0 | site did not answer (TLS error, then reset) |
| Cicada Innovations, Innovation Victoria, business.gov.au | awaiting review | 0 | sites read, no feed advertised |
| Department of Industry, Austrade | awaiting review | 0 | did not answer in 20 s |
| Startup Victoria | unavailable | 0 | answers 403: access-controlled, not worked around |
| Companies in the directory | awaiting review | 0 | no company feed confirmed yet; added one company at a time after its feed and robots.txt are checked |

That refresh kept 66 stories published from 4 February to 10 December 2026: 33 in the last 14 days and 33 older. A second run read every feed conditionally, found 0 new stories and rewrote no story. Coverage is partial and the page says so; it names only the publications whose last read worked.

To add a source: find the feed address the publisher itself advertises (not a guess), check its robots.txt and terms, add a row with `status: "working"`, `confirmed_on`, a `scope`, and notes; run `npm run news -- refresh --dir <a copy of the data> --only <id>` and read the result before enabling it for real.

## Running it

From `backend/`:

```bash
npm run news -- sources                         # the registry
npm run news -- refresh --dir "<copy of src/data>"   # a real refresh into storage you can throw away
npm run news -- status --dir "<copy>"           # every source: status, last read, kept, newest
```

`--dir` (or the `NEWS_DATA_DIR` environment variable) names the folder holding `news_*.json`; the default is `backend/src/data`. To look at the page against such a copy, start the API with `NEWS_DATA_DIR` set to it (`node src/server.js`) and the site with `npm run dev` in `frontend/`, then open `/news`.

API: `GET /api/news` (the short shape the map's ticker and a company's panel read) and `GET /api/news/feed?window=recent|older&topic=&q=&limit=&offset=`.

## The schedule (not installed)

`docs/news-refresh.workflow.yml` is the only schedule that refreshes the news: `cron: '10 8,20 * * *'` with `timezone: 'Australia/Melbourne'` is 8:10 am and 8:10 pm Melbourne time all year, daylight saving included (tests check 8:10 either side of the change). It has its own concurrency group (`news`), apart from the jobs refresh (`jobsync`); both push with a pull-rebase and retries and touch different files. A run reads the feeds with three at a time, a 20 s timeout, polite pacing, robots.txt, conditional requests and up to two retries for a temporary failure. It commits only `news_articles.json` and `news_state.json`, and only when a story changed or a source was read; the commit redeploys the API when a story changed or at the morning check (so "Last checked" is true each day), otherwise it carries `[skip render]`. A run in which no source could be read fails the job, commits nothing and does not move "last success". It costs nothing (free Actions minutes on a public repository, free public feeds, no model calls) and takes about a minute.

The scheduler in `backend/src/scheduler` (discovery and funding feeds, parked in `docs/scheduled-refresh.workflow.yml`) is a different job with a different purpose (candidate companies for review). It does not fetch news and is not the owner of this schedule.

### To turn it on (all of this is yours to do, in order)

1. Review and merge the branch (Render redeploys the API; deploy the site to Vercel as usual).
2. In GitHub's web editor, create `.github/workflows/news-refresh.yml` with the contents of `docs/news-refresh.workflow.yml` (the push credential has no `workflow` scope, the same reason the jobs workflow was installed that way).
3. Set the repository variable `NEWS_REFRESH_ENABLED` to `true` (Settings, Secrets and variables, Actions, Variables).
4. Run it once by hand from the Actions tab and check that it committed `data: news refresh …` with real stories and that `/news` shows them with a true "Last checked".
5. Only after a scheduled 8:10 run has succeeded and its saved results are verified is it fair to say the news updates twice a day.

## Tests

`backend/tests/newsParse.test.js`, `newsRefresh.test.js`, `newsFeed.test.js` (parsing, text safety, dates and timezones, duplicates and repeated runs, missing and old dates, partial and complete failure, retries, conditional requests, persistence across a restart, the lead rule, filters and search, paging, the stale notice, the registry, daylight-saving slots, the commit/deploy decision) and `frontend/tests/components/NewsPage.test.jsx`, `NewsTicker.test.jsx`, `newsFormat.test.js`, `api.test.js`.

Screenshots of the page with real retrieved stories and no photographs (the live setting) are in `docs/news-screenshots/`. Photographs belong to the publishers, so no screenshot with photographs is kept in the repository.
