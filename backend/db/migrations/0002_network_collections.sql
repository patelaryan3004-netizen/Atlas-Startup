-- The members' side of the Community, kept where a restart does not erase it: accounts, sessions, posts, replies, likes, saved things, reports, suggestions, projects,
-- interests and introductions (see src/network/store.js, "the database store").
--
-- One row for each kind of record ("members", "posts", ...), holding that kind's whole list as JSON. The code reads the lists from memory and writes a kind back, inside one
-- transaction, whenever a change touches it, so a restart loses nothing and a request never waits on a query to read. `version` goes up with every write and is how two servers
-- running at the same moment (a deploy briefly runs the old and the new one together) cannot silently overwrite each other: a write that finds a newer version than the one it read
-- is refused, the server reads again and the change is made again on top of what the other one saved.
--
-- This holds emails and password hashes, so it is never part of the public data. backend/db/planned/community_schema.sql is the relational design this can grow into.

create table network_collections (
  name        text        primary key,
  data        jsonb       not null,
  version     integer     not null default 1 check (version >= 1),
  updated_at  timestamptz not null default now()
);
