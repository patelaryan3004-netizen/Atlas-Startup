// Is this an early-career role? Asked of a role's title, kind of employment, team, what the employer says about experience and, where the feed carried a description, the facts
// jobsync/signals.js took from it. The answer is a stage (intern, graduate, junior or none), HOW SURE it is, and WHY, so the page can say so and a person can check it:
//
//   certainty "stated"   the listing says so: its title says graduate, intern, junior or entry level; its kind of employment is an internship; the employer states an entry-level
//                        experience; its description asks for 0-2 years, no experience, or welcomes graduates
//   certainty "likely"   the listing does not say, but the kind of role is an entry role (Business Development Representative, Sales Development Representative, Associate, Analyst,
//                        Coordinator, Assistant, Representative) with nothing in it that says otherwise: no senior or manager word in the title, no description asking for three years or more
//
// A role the title marks as senior, a manager or a lead, or whose description asks for three years or more, is never early-career, whatever else it says. "Graduate Program Manager" runs a
// program: it is not one.
//
// What "Graduate", "Internship" and "Junior" then mean as filters (levelMatches): Graduate is every early-career role (graduate, junior and intern, stated or likely);
// Internship is the internships; Junior or entry level is the junior and graduate roles (up to about two years of experience), not the internships.

const lower = (s) => String(s ?? '').toLowerCase();

// Words in a title that make a role something other than a beginner's. (II and III are mid-level; "associate director" is a director.)
const SENIOR = /\b(senior|sr\.?|lead|principal|head of|head|director|vp|vice president|chief|manager|managing|staff|architect|supervisor|team leader|partner|president|expert|specialist lead|cto|ceo|coo|cfo|cmo|ii|iii|iv)\b/;

const INTERN = /\b(intern|interns|internship|internships)\b|\bwork experience\b|\bvacation (?:student|work|scholar)|\bstudent placement\b|\bco-?op\b/;
const GRADUATE = /\b(graduate|graduates|grad)\b|\bnew grad\b|\bearly[- ]careers?\b|\bcadet(?:ship)?s?\b|\brotational program(?:me)?\b/;
const JUNIOR = /\b(junior|jr\.?|entry[- ]level|trainee|apprentice(?:ship)?|beginner)\b/;

// Roles that are, by their kind, where people start. Each has a plain name for the reason shown.
const ENTRY_ROLES = [
  [/\b(?:sales development|business development) (?:representative|rep|associate|coordinator|executive)\b|\b(?:sdr|bdr)\b|\bbusiness development\b(?!.*\b(?:manager|lead|head|director)\b)/, 'a business or sales development role'],
  [/\bassociate\b/, 'an associate role'],
  [/\banalyst\b/, 'an analyst role'],
  [/\bcoordinator\b/, 'a coordinator role'],
  [/\bassistant\b/, 'an assistant role'],
  [/\b(?:customer (?:success|support|service|experience)|sales|account|client) (?:associate|representative|rep|advisor|officer)\b|\brepresentative\b/, 'a representative role'],
  [/\bcustomer success (?:consultant|executive)\b|\bpartnerships? (?:associate|coordinator|executive)\b/, 'an entry customer or partnerships role'],
];

const EXPERIENCE_ENTRY = /\b(entry|junior|graduate|intern|associate|trainee|no experience)\b/i;

export function careerStageOf({ title, employment_type: employment, team, experience_level: stated, signals } = {}) {
  const t = lower(title);
  const years = signals?.years_min ?? null;
  const basis = [];
  const isIntern = INTERN.test(t) || employment === 'internship';
  // Seniority wins over every other word, except in the title of an internship or a stated entry role.
  const senior = SENIOR.test(t);
  if (senior && !isIntern) return { stage: null, certainty: null, basis: [] };
  if (years != null && years >= 3 && !isIntern && !GRADUATE.test(t)) return { stage: null, certainty: null, basis: [] };

  if (isIntern) {
    const named = INTERN.exec(t);
    if (named) basis.push(`the title says "${named[0]}"`);
    if (employment === 'internship') basis.push('the listing is an internship');
    return { stage: 'intern', certainty: 'stated', basis };
  }
  const grad = GRADUATE.exec(t);
  if (grad || signals?.graduate_welcome) {
    basis.push(grad ? `the title says "${grad[0]}"` : 'the description welcomes graduates');
    return { stage: 'graduate', certainty: 'stated', basis };
  }
  const junior = JUNIOR.exec(t);
  if (junior) return { stage: 'junior', certainty: 'stated', basis: [`the title says "${junior[0]}"`] };
  if (typeof stated === 'string' && EXPERIENCE_ENTRY.test(stated)) return { stage: 'junior', certainty: 'stated', basis: [`the employer states "${stated}" experience`] };
  if (signals?.no_experience) return { stage: 'junior', certainty: 'stated', basis: ['the description says no experience is needed'] };
  if (signals?.early_career) return { stage: 'junior', certainty: 'stated', basis: ['the description says entry-level or early-career'] };
  if (years != null && years <= 2) return { stage: 'junior', certainty: 'stated', basis: [`the description asks for ${years === 0 ? 'no' : `about ${years}`} years of experience`] };

  for (const [re, label] of ENTRY_ROLES) {
    if (re.test(t)) return { stage: 'junior', certainty: 'likely', basis: [`it is ${label}, where people usually start; the listing does not state a level`] };
  }
  return { stage: null, certainty: null, basis: [] };
}

const EARLY = ['graduate', 'junior', 'intern'];

// Does a role (as presentJob makes it) match the level a visitor picked? The three early-career levels read the career stage; the others (mid, senior, lead, head) read what the
// title names, as before.
export function levelMatches(role, level) {
  if (!level) return true;
  // A role that carries a career stage is judged by it (it already weighs the title, and a "Graduate Program Manager" is no graduate role); an older answer with none falls back to the title's level.
  const stage = role.career ? role.career.stage : EARLY.includes(role.level) ? role.level : null;
  if (level === 'graduate') return EARLY.includes(stage);
  if (level === 'intern') return stage === 'intern';
  if (level === 'junior') return stage === 'junior' || stage === 'graduate';
  return role.level === level;
}

// The levels a role counts under (for the counts beside each choice): a role can be under more than one (a graduate role is under Graduate and under Junior).
export const levelsOf = (role) => ['graduate', 'intern', 'junior', 'mid', 'senior', 'lead', 'head'].filter((l) => levelMatches(role, l));
