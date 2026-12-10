// What a story is about, by fixed rules on its headline and the publisher's own categories. No model is asked, nothing is guessed: a rule that does not clearly apply leaves the
// topic empty, and a story that does not clearly concern startups is not kept.

export const TOPICS = [
  { id: 'funding', label: 'Funding' },
  { id: 'launches', label: 'Launches' },
  { id: 'acquisitions', label: 'Acquisitions' },
  { id: 'venture-capital', label: 'Venture capital' },
  { id: 'ecosystem', label: 'Ecosystem' },
];

const RULES = {
  acquisitions: /\b(acquires?|acquired|acquisition|acquiring|buys|bought|takeover|merges? with|merger|snaps up|snapped up|sold to|sells (?:itself|its business|company) to|scoops up)\b/i,
  // A fund, not a company's own round: the investors' side.
  'venture-capital': /\b(venture (?:capital|fund|investor)s?|vcs?|new fund|fund (?:i{1,3}|iv|v|vi{0,3}|\d+)\b|closes? (?:its )?(?:\w+ )?fund|limited partners|lps|early-stage fund|backs? (?:\d+|a dozen|new) (?:founders|startups))\b/i,
  funding: /\b(raises?|raised|raising|secures?|secured|lands?|closes?|bags?|nabs?|funding round|capital raise|seed round|pre-seed|series [a-f]\b|seed funding|investment of|backed by|(?:\$|a\$|us\$)\s?\d[\d.,]*\s?(?:k|m|b|million|billion))/i,
  launches: /\b(launch(?:es|ed|ing)?|unveils?|unveiled|releases?|released|introduces?|rolls? out|debuts?|goes live|opens? (?:its|a new)|new (?:product|app|platform|feature|tool))\b/i,
  ecosystem: /\b(grants?|accelerator|incubator|cohort|programs?|programmes?|ecosystem|policy|government|r&d tax|regulation|regulator|summit|conference|demo day|hackathon|community|startup (?:visa|week|muster)|innovation (?:fund|bay)|consultations?|submissions?|reforms?|concession|esvclp|vclp|national reconstruction|ndis)\b/i,
};

// A rule needs to be clear: the funding rule only counts when the headline carries money or a round, because "closes" or "lands" alone are not about funding.
const FUNDING_CLEAR = /(?:\$|a\$|us\$)\s?\d|\b(round|series [a-f]|seed|funding|capital raise|investment)\b/i;

// -> a topic id, or null. Specific beats general: acquisitions, then a fund, then a company's funding, then a launch, then the wider ecosystem.
export function topicOf({ title, categories = [] }) {
  const head = String(title ?? '');
  if (RULES.acquisitions.test(head)) return 'acquisitions';
  if (RULES['venture-capital'].test(head)) return 'venture-capital';
  if (RULES.funding.test(head) && FUNDING_CLEAR.test(head)) return 'funding';
  if (RULES.launches.test(head)) return 'launches';
  if (RULES.ecosystem.test(head)) return 'ecosystem';
  const cats = categories.join(' | ');
  if (/\b(funding|investment|capital raising|venture)\b/i.test(cats) && RULES.funding.test(head)) return 'funding';
  if (/\b(ecosystem|policy|grants?|accelerators?)\b/i.test(cats)) return 'ecosystem';
  return null;
}

// Words that make a headline about startups. 'Founder' alone is not one: an executive "co-founder" moving to chair a firm is not startup news.
const STARTUP = /\b(start-?ups?|product-market fit|scale-?ups?|venture (?:capital|fund|backed)|vcs?|seed (?:round|funding)|pre-seed|series [a-f]\b|raises? (?:a\$|us\$|\$)|raised (?:a\$|us\$|\$)|funding round|capital raise|accelerator|incubator|unicorn|angel investors?|blackbird|airtree|square peg|main sequence|startmate|antler|investible|black nova|startup (?:daily|victoria|muster))\b/i;
// In a summary, only the plainest signals count: a passing word in a paragraph does not make an article about startups.
const STARTUP_IN_SUMMARY = /\b(start-?ups?|scale-?ups?|venture capital|seed round|pre-seed|series [a-f]\b)\b/i;
const FOUNDERS = /\b(founders?|co-?founders?)\b/i;
const AUSTRALIA = /\b(australia|australian|aussie|sydney|melbourne|brisbane|perth|adelaide|canberra|hobart|darwin|nsw|queensland|victoria|asx|a\$|aud|anz)\b/i;
const NOT_NEWS = /^(sponsored|partner content|advertorial|promoted)\b|\b(job (?:ad|alert|opening)s?|now hiring|we(?:'|’)re hiring|apply now|promo code|discount code|giveaway|win a)\b/i;

// -> { keep: boolean, why } . `scope` is the publisher's reach: 'startup' (a startup title: kept when it is about startups or Australia), 'general' (business or technology news: it must be
// about startups, venture capital or founders), 'global' (not Australian: it must be about startups and about Australia).
// `known` is true when the headline names a startup in the directory (an established listed company in it does not count).
export function relevance({ title, categories = [], description = '' }, scope, known = false) {
  const head = String(title ?? '');
  if (!head.trim()) return { keep: false, why: 'no headline' };
  if (NOT_NEWS.test(head)) return { keep: false, why: 'promotional or a job advertisement' };
  const headline = `${head} ${categories.join(' ')}`;
  const summary = String(description).slice(0, 400);
  const topic = topicOf({ title: head, categories });
  // A startup publication also prints general technology and business news: a story is kept when it is about startups, Australia or a company in the directory, or when a rule gives it a
  // topic (a round, a launch, a sale); a headline that is none of these is not about Australian startups.
  if (scope === 'startup') {
    return STARTUP.test(headline) || STARTUP_IN_SUMMARY.test(summary) || AUSTRALIA.test(`${headline} ${summary}`) || known || topic
      ? { keep: true, why: 'startup publication, and about startups' } : { keep: false, why: 'not about startups or Australia' };
  }
  const startup = STARTUP.test(headline) || STARTUP_IN_SUMMARY.test(summary) || known;
  if (scope === 'general') return startup ? { keep: true, why: 'startup signal' } : { keep: false, why: 'not about startups' };
  if (scope === 'global') {
    if (!startup && !FOUNDERS.test(headline)) return { keep: false, why: 'not about startups' };
    const australian = AUSTRALIA.test(`${headline} ${summary}`) || known;
    return australian && (startup || FOUNDERS.test(headline)) ? { keep: true, why: 'startup and Australian' } : { keep: false, why: 'not Australian' };
  }
  return { keep: false, why: `unknown scope ${scope}` };
}
