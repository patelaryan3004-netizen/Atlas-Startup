# The community: accounts, Home feed, saved items, Opportunities

Added 2026-10-28 (not yet committed or deployed). One small layer on top of the directory: people can join, post short notes, reply, like and bookmark; save startups, investors, roles, events and people; suggest a role or an event for review; and moderators read reports and approve suggestions. Everything real is kept by the server. Nothing is invented, and nothing pretends to be a live community when it is stored in the visitor's browser.

## What is where

| Place | What it is |
|---|---|
| `backend/src/network/` | the whole server side: `store.js` (one JSON file, written atomically), `auth.js`, `members.js`, `feed.js`, `saved.js`, `events.js`, `jobs.js`, `suggestions.js`, `index.js` (availability), `router.js` (every address), `validate.js` |
| `backend/src/data/events.json` | the curated events, each with the page it was read from and the day it was read |
| `backend/.network/network.json` | the community's data on a developer's machine (git ignores it) |
| `frontend/src/components/network/` | Home feed, composer, post card, reports, sign-in dialog, profile and editor, Discover People, Jobs board, Events board, Saved, Moderation |
| `frontend/src/{networkApi,session,savedStore,authUi,navigate}.js` | the API client, the session, where saved things live, the sign-in dialog's state, in-app moves |

## Addresses (frontend)

`/` the welcome page (the homepage; `/welcome` is redirected to it); `/home` Home; `/map` the map page; `/discover` Startups (list; `?view=map` the map); `/discover/people`; `/investors…`; `/startup/<slug>`; `/jobs` (also `/opportunities`); `/events`; `/me` your profile; `/members/<id>`; `/saved`; `/moderation` (linked from nowhere). The welcome page (`/welcome`) is unchanged. Three places in the header and on a phone's bottom bar: Home, Discover, Opportunities; profile, saved and sign out are under the avatar.

## API (all under `/api`)

Public: `GET /network/status`, `/feed`, `/feed/:id`, `/members`, `/members/:id`, `/events`, `/events/:id`, `/events/:id/calendar.ics`, `/jobs`.
Needs an account: `POST /auth/signup|signin|signout`, `GET|PATCH|DELETE /account`, `POST /account/password`, `POST /feed`, `PATCH|DELETE /feed/:id`, `POST /feed/:id/replies`, `PATCH|DELETE /replies/:id`, `PUT|DELETE /feed/:id/like`, `POST /feed/:id/report`, `POST /replies/:id/report`, `GET|PUT /account/saved`, `POST /account/saved/merge`, `POST /suggestions`.
Moderator (header `x-admin-key`, the `ADMIN_KEY` variable): `/admin/network/summary|reports|reports/:kind/:id|suggestions|suggestions/:id/approve|reject|listings/:kind/:id/withdraw|members|members/:id`.

The account address is `/api/account`, not `/api/me`: the Command Center owns `/api/me`, and a test (`adminIsolation.test.js`) pins that the public server answers 404 there.

## Accounts

Email and password. Passwords are hashed with scrypt; a session token (`se_…`) is sent as `Authorization: Bearer` and only its SHA-256 is stored; 30 days. Limits: 6 sign-ups an hour per address, 8 sign-ins per 15 minutes per email and address, 12 posts an hour, 40 replies, 30 reports a day, 10 suggestions a day. Unknown emails take as long as known ones. There is no email check and no password reset: there is no mail service to send them. Profile photos are not offered (initials only): there is nowhere to keep files.

## Home feed

Five kinds of short post: an idea, a question, what you are building, a request for feedback, a small win. Posts up to 600 characters, replies up to 400, at most two links. Filters: All, Ideas, Building (building, feedback, wins), Questions. There is no Following filter because there is nothing to follow. Authors edit and delete their own (the server checks; a deleted post keeps no words). Anyone signed in can report a post or reply; three different reporters hide it for everyone but its author until a moderator decides. Moderator actions: leave it up, hide, restore, remove, remove and suspend the author; each is written to an audit list.

## Saving

Startups, investors, roles and events can be saved without an account: they stay in this browser (`auStartupTracked`, `auStartupSavedInvestors`, `stillEarlySavedJobs`, `stillEarlySavedEvents`), and the Saved page says so. Posts and people need an account. On signing in, what the browser held is added to the account (nothing is ever removed by that); on signing out the browser's own list is back.

## Opportunities

**Jobs** (the hiring desk, [hiring-desk.md](hiring-desk.md); the hourly sync that keeps them current, [jobs-sync.md](jobs-sync.md)) come only from employers' own public job boards and the directory's own careers-page reads (`jobs.json`) for companies in the catalog. Generic rows ("Careers", "Open roles"), closed rows and unknown companies are left out. Each shows the role and company, where it is, remote or not (only when the page says), employment type and level read from the title, a plain reason it is listed, the employer's own application link, and the day it was last read. A board where every read is older than 14 days says so at the top. There is no salary and no experience field because nothing in the data states them. Overseas roles are behind an "Overseas" choice and never shown as Australian.

**Events** come from `events.json` plus approved suggestions. A record needs: name, organiser, starts (and ends, if known), an Australian IANA timezone, a place or a link, who it is for, why it is listed, the registration page, the page the facts came from and the day it was read. Cost is "free" or "paid" only when the page says so; otherwise "not confirmed". Past events are hidden by the clock (no end time means three hours after the start; a day with no time lasts until the end of that day). Each has an `.ics` download with a reminder a day before, and a Google Calendar link. `eventProblems()` is the single validator for both curated and approved events.

To add an event: open the organiser's page, read it, add a record to `events.json` (see any existing one), run `npx vitest run tests/networkStore.test.js` (it checks every record). Never copy a date from a search summary: two events that only a summary mentioned did not hold up on their own pages and were left out.

**Suggestions**: "Suggest a role" / "Suggest an event" on the boards need an account. A suggestion is stored as pending and is not public. A moderator opens the page, checks every fact, fills in what the page says (time zone, audience, reason, source day; for a role: the day the employer's page was read and a factual reason), and only then does "Approve and list" put it live. Withdrawing a listing later is one more moderator action.

## Moderators

Open `/moderation`, type the key. The key is held in the page's memory only and is sent with each request; the server compares it in constant time and locks out repeated misses. The page lists open reports, pending suggestions and members (search; suspend or lift).

## Where the community keeps its data, and when it is open

Accounts, sessions, posts, replies, likes, saved things, reports, suggestions, projects, interests and introductions all go through one small store (`src/network/store.js`: `read()` and `change(fn)`). Three stores answer those two calls, and the community is **open only where one of the first two is available**:

1. **Postgres** (`DATABASE_URL`, Neon's free plan: [database.md](database.md)). This is how it runs on Render. Render's free plan erases its disk on every restart and deploy, so a file kept there would lose everyone's accounts and posts without a word; the database does not.
2. **A disk that survives restarts** (`NETWORK_DATA_DIR`, or a developer's own folder `backend/.network`, which git ignores): one JSON file written whole and atomically. If both are set, the named disk wins.
3. Memory, for tests.

With neither (Render with no database), the API answers `503 network_unavailable` and the pages say, in plain words, that the community is not open yet. The events and the jobs board, Discover, the map and the directory never need an account or storage and stay open either way. `NETWORK_ENABLED=0` closes the community by hand.

**How the database store behaves.** Everything is read into memory when the server starts (so reading costs no query), a change is made on a copy and the kinds of record it touched are written back in **one transaction** (all saved or none), and each row carries a version so that two servers running at the same moment (Render starts the new version of the site before it stops the old one) cannot overwrite each other: the later one reads again and repeats its change on top. If the database cannot take a change it is refused with `503 storage_unavailable` and a plain message ("Nothing was lost; please try again in a little while"): it is never "saved" somewhere a restart erases, and a brief outage needs no restart (the store opens again on the next request). Passwords are scrypt hashes and session tokens are stored only as SHA-256 hashes, so a copy of the table cannot be used to sign in.

**Checking it.** `GET /api/network/status` says whether it is open. With the admin key, `GET /api/admin/network/storage` says where it keeps things and how many records of each kind it holds (counts only): after a restart or a redeploy the same counts come back. `npm run community:status --prefix backend` shows the same from your own computer.

**Backups.** Neon's free plan keeps six hours of history and no scheduled backups: `npm run community:export --prefix backend -- community-backup.json` saves everything (it holds emails and password hashes: private, never committed or pasted). `community:import` puts such a file into a community that holds no records; it never overwrites one that does.

**Limit.** A write sends the kinds of record it touched whole, which is comfortable for the first few thousand accounts and posts. Past roughly ten thousand records, move to the relational tables designed in `backend/db/planned/community_schema.sql`.

**The founding-member list** is separate (it needs no account): it lives in its own table, see [database.md](database.md).

## Sign-in, as reviewed (2026-12-24)

- **Passwords** are kept only as scrypt hashes with a salt of their own, compared in constant time; at least 10 characters; the password is never stored or logged. Changing a password ends every other sign-in. Deleting an account asks for the password again.
- **Sessions** last 30 days. The token the browser holds (`se_...`) is stored on the server only as a SHA-256 hash, so a copy of the storage cannot be used to sign in. Signing out removes that session; expired ones are tidied away. A session survives a restart or a redeploy because it lives in the same storage as the accounts.
- **Guessing** is slowed three ways: sign-ups per visitor per hour, sign-in attempts per visitor per 15 minutes, and attempts per account per 15 minutes. These counters live in the server's memory, so a restart resets them; they slow a guesser, they are not the only defence (the scrypt cost is).
- **Which address is the visitor.** On Render a request passes Cloudflare and then Render's own proxies before the server sees it, and each adds an address to `X-Forwarded-For`: "what the visitor wrote, the visitor, Cloudflare's server, a Render proxy". The server counts from the right and trusts three, so the visitor is the one it reads; what a visitor writes at the left of the header is never read, so it cannot be forged. Measured on the live site (2026-12-24) from one connection against the limit of 8 wrong passwords: trusting one hop gave 3 separate allowances (24 tries: it counted one of Render's proxies), two hops gave 5 or more (it counted Cloudflare's servers), three hops gave exactly 8. Before this, every limit counted a proxy: one person got a fresh allowance for each, and everybody behind one proxy shared one (6 sign-ups an hour, 20 posts an hour to each open form, 10 wrong admin keys). Checked live with three hops: a different forged `X-Forwarded-For`, `True-Client-IP`, `X-Real-IP` and `Forwarded` on every try still got 8, and Cloudflare itself refuses (403) a request that carries its own `CF-Connecting-IP`. `TRUST_PROXY_HOPS` (0 to 5) overrides the count if Render ever changes its chain; the server logs one line, with no address in it, if the address it reads ever differs from the one Cloudflare names (`CF-Connecting-IP`). An IPv6 visitor is counted by the first 64 bits of the address (the part one connection owns), so a new address inside it is not a new allowance. The code is `src/middleware/clientAddress.js`.
- **A wrong password and an unknown email** get the same answer, so the sign-in cannot be used to find out who has an account. (Sign-up does say an email is taken: closing that needs an email service, below.)
- **Not built:** email verification and a "forgot my password" email. Both need an email service, which is a separate decision (and cost). Until then a person who forgets a password cannot recover the account.

## Not built, and why

Email checking and password reset (no mail service). Profile photos (no file storage). Following (no one to follow yet). Groups, chat, trending (not wanted). Salary and experience on roles (not in the data). Introductions or any "member" status for directory people: Discover shows members and directory records separately and says directory people have not joined.

## Tests

`backend/tests/network.test.js` and `networkStore.test.js` (accounts, ownership, feed, reports, saving, events, jobs, suggestions, restarts); `frontend/tests/network/` (Home, accounts, Opportunities, saving and Discover People, moderation).
