# Job levels: Graduate, Internship, Junior

The three early-career filters read more than the title. `backend/src/network/career.js` decides, for each role, a **stage** (intern, graduate, junior or none), **how sure** that is,
and **why**; the hiring desk shows the reason on the role ("Likely: ... where people usually start; the listing does not state a level").

## What it reads

| Evidence | Means |
| --- | --- |
| A title that says graduate, grad, early career, cadet, intern, internship, junior, entry level, trainee, apprentice | stated |
| A kind of employment that is an internship | stated (intern) |
| The experience the employer states ("Entry level"...) | stated |
| A description that asks for 0-2 years, says no experience is needed, welcomes graduates, or says entry-level (read from the feeds that carry a description: Lever, Ashby, Workable, Pinpoint; only these small facts are kept, `jobsync/signals.js`) | stated |
| A kind of role where people usually start: business or sales development representative, associate, analyst, coordinator, assistant, representative | **likely**: the listing does not say |

A role whose title says senior, lead, principal, head, director, manager, staff, architect or a roman numeral, or whose description asks for **three years or more**, is never
early-career. "Graduate Program Manager" runs a program: it is not one.

## What each filter holds

- **Graduate and early career**: every early-career role (graduate, junior and intern; stated or likely).
- **Internship**: the internships.
- **Junior or entry level**: the junior and graduate roles (up to about two years), not the internships.
- Mid-level, senior, lead and head still read the title.

The page repeats how a stage is read (`frontend/src/jobsBoard.js`); `frontend/tests/jobsBoard.test.js` runs both on the same roles and checks they agree.

## Changing it

An entry role that should (or should not) count: its pattern is in `ENTRY_ROLES` (or the seniority words in `SENIOR`) in `career.js`. The tests in `backend/tests/careerStage.test.js`
include a real record (Carma's Business Development Representative).
