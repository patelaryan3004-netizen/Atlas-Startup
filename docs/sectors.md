# Sectors and subcategories

A company has one **sector** (one of 12, plus Other), one **subcategory** inside it, and sometimes more subcategories it is also found under. Choosing a sector finds every company
in it, and choosing a subcategory finds the companies under it. The tree is `backend/src/models/taxonomy.js` (the sectors' names and order are `backend/src/models/sectors.js`).

## How a company is placed

The record's own `sector` is never changed: it stays what its source said. The placement is worked out when the catalog loads, from what the record holds, in this order, and the
reason is kept with it (`sectorBasis`):

1. **Its source label** ("Insurtech", "Construction SaaS", "Marketplace"...) is placed in the tree by hand (`labels` of each subcategory). That decides the sector and, for a specific
   label, the subcategory. A general label ("SaaS", "Fintech", "HealthTech", "AI", "Consumer") is refined by the company's own description, inside the sector the label gave: a
   Fintech that says "home loan" is under Lending and Credit, and never leaves Fintech.
2. **More than one part** in its label ("PropTech/fintech", "AI / MarTech", "HR Tech / SaaS"): each part's subcategory is added as a tag, so the company is found under both.
3. **No sector from the source** (about 90 companies): placed from the description only when it names the business: a subcategory needs two of its words, or one for the kinds of
   business no other can be mistaken for (quantum, insurance, crypto, payments...), or the description opens by calling the company an AI one. Otherwise it stays unclassified
   and is listed in `docs/data-quality/platform-audit-*.md`. Nothing is guessed: no description, no placement.

Words match from the start of a word ("repayments" is not "payments").

## Changing a placement

Fix the cause, not the company: a label that is in the wrong subcategory goes in the right one's `labels`; a word that misleads is taken out of a `words` list (or one is added). The
tests (`backend/tests/taxonomy.test.js`) check that every label in the data is placed, that a labelled company never leaves the sector its label gave, and that choosing a sector finds
all of its subcategories. A new label the table does not know is "Other" until someone places it.

## What the page and API do

- `GET /api/startups?sector=Fintech&subsector=payments` (a `subsector` is an id from the tree; several are comma-separated). `GET /api/startups/meta` has `sectorTree`, and the
  summary has `subsectors`, counted for what is chosen (city, type...).
- A company with two sides counts under both sectors, so the sector counts can add up to more than the number of companies.
- The Subcategory menu appears on Discover and on the map once a sector is chosen, and lists that sector's subcategories with their counts. Changing the sector takes away the
  subcategories that no longer belong.
