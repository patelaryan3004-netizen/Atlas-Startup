// What a job's description says about who it is for, kept as a few small facts instead of the text (the feeds that carry descriptions are large, and a description is the
// employer's to publish, not ours to store). Pure: text in, facts out, or null when the text says nothing about it.
//
//   years_min / years_max   the years of experience the text asks for: "2-4 years" is 2 and 4, "3+ years" is 3 and null, "at least 5 years" is 5
//   no_experience           "no prior experience required", "no experience necessary"
//   graduate_welcome        "graduates welcome", "recent graduate", "final-year student", "currently studying"
//   early_career            "entry-level", "early-career", "0-2 years", "new to the industry"
//
// A number is only read when it sits next to "years" and "experience" (or "exp"), so "10 years of growth", a salary or a year number are not taken for a requirement.
// When a text names several requirements ("3+ years of sales and 1 year of tools") the SMALLEST minimum is kept as years_min only if every one is lower than 3; otherwise the
// largest is: one demanding line is enough to make the role not an entry-level one.
const strip = (s) => String(s ?? '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;|&amp;|&#39;|&quot;/g, ' ').replace(/\s+/g, ' ').trim();

const NUM = '(\\d{1,2})';
const RANGE = new RegExp(`${NUM}\\s*(?:-|–|—|to)\\s*${NUM}\\s*\\+?\\s*(?:years?|yrs?)\\b[^.]{0,40}?\\bexp`, 'gi');
const PLUS = new RegExp(`${NUM}\\s*\\+\\s*(?:years?|yrs?)\\b[^.]{0,40}?\\bexp`, 'gi');
const ATLEAST = new RegExp(`(?:at least|minimum(?: of)?|min\\.?|over|more than)\\s+${NUM}\\s*(?:years?|yrs?)\\b[^.]{0,40}?\\bexp`, 'gi');
const PLAIN = new RegExp(`${NUM}\\s*(?:years?|yrs?)(?:['’]s?)?\\s+(?:of\\s+)?(?:\\w+[ ,/&-]+){0,4}?exp`, 'gi');

export function earlyCareerSignals(raw) {
  const text = strip(raw);
  if (text.length < 40) return null;
  const mins = [];
  const maxes = [];
  for (const m of text.matchAll(RANGE)) { mins.push(Number(m[1])); maxes.push(Number(m[2])); }
  for (const m of text.matchAll(PLUS)) mins.push(Number(m[1]));
  for (const m of text.matchAll(ATLEAST)) mins.push(Number(m[1]));
  if (!mins.length) for (const m of text.matchAll(PLAIN)) mins.push(Number(m[1]));
  const sane = mins.filter((n) => n >= 0 && n <= 25);
  const out = {};
  if (sane.length) {
    out.years_min = sane.every((n) => n < 3) ? Math.min(...sane) : Math.max(...sane);
    const top = maxes.filter((n) => n >= out.years_min && n <= 25);
    out.years_max = top.length ? Math.max(...top) : null;
  }
  if (/\bno (?:prior|previous|formal)? ?(?:work |industry |commercial )?experience (?:is )?(?:required|necessary|needed)\b|\bno experience (?:is )?(?:required|necessary|needed)\b|\bexperience (?:is )?not (?:required|necessary)\b/i.test(text)) out.no_experience = true;
  if (/\b(?:recent|new|soon[- ]to[- ]be) graduates?\b|\bgraduates? (?:are )?(?:welcome|encouraged|invited)\b|\bfinal[- ]year (?:students?|undergrad)|\bcurrently (?:studying|enrolled|completing)|\bpenultimate[- ]year|\buniversity students?\b|\bgraduate program(?:me)?\b/i.test(text)) out.graduate_welcome = true;
  if (/\bentry[- ]level\b|\bearly[- ]career\b|\bnew to (?:the )?(?:industry|workforce|sales|tech)\b|\b0\s*(?:-|–|to)\s*2\s*years?\b|\bjust starting (?:out|your career)\b/i.test(text)) out.early_career = true;
  return Object.keys(out).length ? out : null;
}
