# Company websites, checked 22 December 2026

Every company website on file (882 of 920 companies have one) was asked for once through the project's own fetcher (robots.txt, an honest user agent, a size cap, a timeout), and the ones that did not answer were asked a second time after the rest. **Nothing in the data was changed.** A homepage that cannot be read, or that has moved, is evidence for a person (src/enrichment/policy.js), and a site that is down is not a company that has closed. The full list is in website-check-2026-12-22.csv.

- **882** checked: **836** answered, **26** answered but refuse robots (403, robots.txt: the site is there), **10** now redirect to another website, **9** do not resolve (no such name), **1** answered 404 for the homepage.

## No longer resolve (strongest sign that a site is gone; still only a sign)

| Company | Website | Status on record | Already marked unavailable? |
| --- | --- | --- | --- |
| Zoomo | https://zoomo.co | - | yes |
| DataMesh Group | https://datameshgroup.com | - | no |
| Duohub | https://duohub.ai | - | no |
| Gloss Guide | https://glossguide.com.au | - | yes |
| PentaCue AI | https://pentacue.com | - | yes |
| React Melbourne | https://reactmelbourne.com | - | no |
| Supportly | https://supportly.au | - | no |
| Synodic Medical | https://synodicmedical.com | - | no |
| BioScout | https://bioscout.ai | - | no |

## Redirect to another website: the address on file is probably out of date, or the company was renamed or bought

| Company | On file | Now goes to |
| --- | --- | --- |
| JigSpace | https://jig.space | https://www.jig.com/ |
| Clear Dynamics | https://cleardynamics.com.au | https://www.cleardynamics.com/ |
| Vow | https://vowfood.com | https://www.eatvow.com/ |
| Vyro | https://vyro.com.au | https://vyro.co/ |
| EstiMate | https://estimateai.com.au | https://useestimate.ai/ |
| Amentum Scientific | https://amentum.com.au | https://www.amentum.io/ |
| Inventia Life Sciences | https://inventia.com.au | https://inventialifescience.com/ |
| NexusMD | https://nexusmd.com.au | https://nexusmd.ai/ |
| Exergenics | https://exergenics.com.au | https://www.exergenics.com/ |
| Tally Group | https://tallygroup.com.au | https://www.tally.co/ |

## Homepage not found (404)

| Company | Website |
| --- | --- |
| Fluency | https://getfluency.com.au |

## What a person would do with this

- Companies that do not resolve: look for news of a closure or a new site; if the company has closed, set  in the Command Center (it is then left off the map and lists); if only the site is gone, mark  unavailable.
- Redirects: confirm it is the same company (a different name, like Tally Group to tally.co, may be a rename or a purchase) and then update .
