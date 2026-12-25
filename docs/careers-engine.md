# Careers engine: every company's open roles, from its own site

The aim: check every company and venture firm in the directory for open roles, read them from the employer, and pay for nothing. It extends the job sync ([jobs-sync.md](jobs-sync.md)); it does not replace it.

## What was there before (audit, 2026-12-25)

- 920 companies and 80 investors. 917 companies had a coverage row.
- Outcomes: board 106, unreadable 57, careers page only 290, no careers found 397, no website 37, unsupported provider 26, board unreadable 4.
- 503 open roles at 74 companies, from 10 provider feeds. About 690 companies had never yielded a readable role.
- Already working and kept: the compliant fetcher (robots.txt, pacing, honest user agent), the role lifecycle, de-duplication, the desk and its filters, and the twice-daily GitHub Actions schedule.
- Missing: roles listed on a company's own page, Workday, boards embedded as widgets, a look at every company in every refresh, and a per-company coverage view.

## What was added

| | |
|---|---|
| `jobsync/pageJobs.js` | reads roles from a careers page: `JobPosting` structured data first, then job links and plain lists. A role is kept only with a stated Australian place. |
| `jobsync/adapters.js` | `workday` and `careerspage` providers. |
| `jobsync/discover.js` | every company and venture firm each refresh; `/careers` and `/jobs` fallbacks; Workday, Greenhouse-embed, Workable-embed and Workable short-link detection. |
| `jobsync/coverageReport.js` | one row and one status per company and firm. Command Center "Hiring coverage", and `npm run jobsync -- coverage [--status s] [--csv file]`. |
| Job detail | a short excerpt (600 characters at most) from the employer's listing, with the employer's apply link. |

The table as of the first full run is [hiring-coverage.csv](hiring-coverage.csv).

## Statuses

`hiring`, `no_openings`, `no_au_openings` (roles listed, none stated as in Australia), `check_failing`, `unsupported_ats`, `unreadable_list`, `no_careers_page`, `unreachable`, `no_website`, `not_checked`, `closed_company`.

## Rules

- Only the employer's own site and its own board. No LinkedIn, Seek, Indeed or other aggregator; no login, CAPTCHA or robots.txt refusal is got past.
- Nothing is invented: what a listing does not state stays unstated.
- A read that fails closes no role. A role is archived only after two whole reads without it, and is never deleted.
- No paid API and no language model.

## Limits

- A careers page drawn entirely by script cannot be read by a plain page read.
- SmartRecruiters forbids robots; some sites refuse automated readers.
- The desk is Australian: a role with no stated Australian place is not listed.
- Only an excerpt of a description is kept, not the whole text.
- A company with no website on record cannot be checked.
- The desk answers with every open role at once (`PAGE_LIMIT` 3000, about 2 KB a role). Past a few thousand roles it will need paging.
