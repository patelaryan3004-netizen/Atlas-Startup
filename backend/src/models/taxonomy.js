// The sector tree: a company's sector (one of the 12 display sectors, or Other), its subcategory inside it, and the other subcategories it is tagged with.
//
// Nothing here changes what the data says. A record's `sector` stays what its source gave. Everything below is worked out from what the record itself holds, in this order, and the
// answer says which evidence it used (`basis`), so a placement can be checked and a wrong one corrected at its cause (a label in the table, a word in a list):
//
//   1. its source label ("Insurtech", "HealthTech", "Construction SaaS"...) is placed in the tree by hand: SUBS[].labels. That decides the sector, and the subcategory when the label is
//      specific. A general label ("SaaS", "Fintech", "Consumer", "HealthTech", "AI") is refined by what the company says about itself (its description), inside the sector the label gave;
//   2. a record whose label has more than one part ("PropTech/fintech", "AI / MarTech", "HR Tech / SaaS") is tagged with each part's subcategory too: a company with two real sides is found
//      under both, and the sector counts say so;
//   3. a record with no sector at all (the source gave none) is placed from its description by the words below, when they name the business clearly, and is otherwise left unclassified.
//      It is never filled in with a guess: no description, or one with none of the words, stays "unclassified" and is listed for a person to look at.
//
// The twelve sectors are the ones the site already used (models/sectors.js keeps the list and its order); this adds the level under them.
import { SECTOR_GROUPS, OTHER_SECTOR } from './sectors.js';

// A word list matches only from the start of a word ("repayments" is not "payments"; "accredited" is not "credit"), and may run on after it ("insur" is "insurance").
const w = (...words) => new RegExp(`\\b(?:${words.join('|')})`, 'i');

// parent -> subcategories, in the order they are offered. `labels`: source labels placed here. `words`: what a description says about this kind of business.
export const TREE = [
  { parent: 'AI & Data', subs: [
    { id: 'ai-ml', label: 'AI & Machine Learning', labels: ['AI', 'AI infrastructure', 'Enterprise AI', 'Enterprise AI software', 'Sales AI', 'Vertical AI', 'Industrial AI', 'Maritime AI', 'Computer vision'],
      words: w('machine learning', 'artificial intelligence', '\\bAI\\b', 'AI-(?:powered|native|first)', '\\bLLMs?\\b', 'generative', 'agentic', 'AI agents?', 'deep learning', 'computer vision', 'foundation models?', 'neural') },
    { id: 'data-analytics', label: 'Data & Analytics', labels: ['Data', 'Data infrastructure', 'Analytics'],
      words: w('analytics', 'process intelligence', 'task mining', 'data platform', 'data warehouse', 'business intelligence', 'process mining', 'data integration', 'data pipelines?', 'customer intelligence', 'data infrastructure', 'insights platform') },
  ] },
  { parent: 'Software & DevTools', subs: [
    { id: 'saas', label: 'SaaS & Business Software', labels: ['SaaS', 'B2B SaaS', 'Enterprise', 'Enterprise Software', 'Productivity SaaS', 'Strategy SaaS', 'Engineering SaaS', 'Contact-centre SaaS', 'Video software', 'Research Tech'],
      words: w('\\bSaaS\\b', 'software platform', 'workflow', 'productivity', 'enterprise software', 'business software', 'no-code', 'CRM') },
    { id: 'devtools', label: 'Developer Tools', labels: ['DevTools'], words: w('developers?\\b', 'deploy(?:ment|ing)?\\b', 'CI/CD', 'devops', 'observability', 'open[- ]source', 'software delivery', 'API platform', 'infrastructure as code') },
    { id: 'cloud', label: 'Cloud & Infrastructure', labels: [], words: w('cloud infrastructure', 'fibre', 'network solutions', 'data cent(?:er|re)s?', 'colocation', 'hosting', 'multi-cloud', 'edge computing', 'network infrastructure') },
    { id: 'hr', label: 'HR & Workforce', labels: ['HR Tech', 'HR', 'Workforce'], words: w('recruit', 'hiring platform', 'talent', 'human resources', 'payroll', 'workforce', 'employee (?:experience|engagement|benefits)', 'rostering', 'people operations') },
    { id: 'legal', label: 'Legal & Compliance Tech', labels: ['Legal tech', 'Legaltech', 'GRC'], words: w('legal', 'lawyers?', 'law firms?', 'contracts?\\b', 'regulatory', 'governance', 'risk and compliance') },
    { id: 'martech', label: 'Marketing & Adtech', labels: ['Martech', 'Adtech'], words: w('marketing', 'advertis', 'email marketing', 'customer engagement', 'social media', '\\bSEO\\b', 'brand(?:s|ing)? (?:platform|teams)') },
  ] },
  { parent: 'Cybersecurity', subs: [
    { id: 'cybersecurity', label: 'Cybersecurity', labels: ['Cybersecurity'], words: w('cyber', 'security', 'threat', 'phishing', 'ransomware', 'zero trust', 'identity (?:and|&) access') },
  ] },
  { parent: 'Fintech', subs: [
    { id: 'payments', label: 'Payments', labels: [], words: w('payments?\\b', 'merchants?\\b', 'checkout', 'card (?:issuing|payments)', 'point of sale', 'payouts?', 'remittance', 'money transfer', 'foreign exchange', 'cross-border') },
    { id: 'lending', label: 'Lending & Credit', labels: [], words: w('lending', 'loans?\\b', 'credit', 'mortgages?', 'buy now,? pay later', 'BNPL', 'debt recovery', 'finance broker', 'invoice finance', 'factoring') },
    { id: 'banking', label: 'Banking & Open Banking', labels: ['Open banking'], words: w('neobank', 'digital bank', 'banking', 'open banking', 'bank accounts?', 'core banking') },
    { id: 'invest', label: 'Investing & Wealth', labels: ['WealthTech'], words: w('invest(?:ing|ment|or)s?\\b', 'wealth', 'superannuation', 'super fund', 'trading', 'portfolio', 'retirement', 'brokerage', 'funds? management', 'savings', 'super funds?', 'derivatives', 'capital raising', 'proprietary trading') },
    { id: 'insurtech', label: 'Insurance Tech', labels: ['Insurtech'], words: w('insur', 'underwrit', 'claims') },
    { id: 'fin-infra', label: 'Financial Infrastructure', labels: [], words: w('billing', 'invoice (?:finance|automation)', 'accounting', 'bookkeeping', 'treasury', 'expense', 'reconcil', 'revenue automation', 'financial infrastructure', 'accounts payable', 'procurement', '\\btax\\b') },
    { id: 'crypto', label: 'Crypto & Web3', labels: ['Web3'], words: w('crypto', 'bitcoin', 'blockchain', '\\bDeFi\\b', 'stablecoin', 'ethereum', 'tokeni[sz]') },
    { id: 'fintech', label: 'Other Fintech', labels: ['Fintech'], words: null },
  ] },
  { parent: 'Health & Biotech', subs: [
    { id: 'digital-health', label: 'Digital Health', labels: ['HealthTech', 'Telehealth', 'Aged'], words: w('patients?\\b', 'clinics?\\b', 'clinicians?', 'telehealth', 'health records', 'practice management', '\\bGPs?\\b', 'mental health', 'digital health', 'care providers?', 'aged care', '\\bNDIS\\b', 'disability') },
    { id: 'medtech', label: 'Medtech & Devices', labels: ['Medtech', 'Wearables'], words: w('medical devices?', 'implantable', 'hearing', 'diagnostic', 'implants?', 'surgical', 'imaging', 'wearables?', 'point[- ]of[- ]care', 'patient monitoring') },
    { id: 'biotech', label: 'Biotech & Therapeutics', labels: ['Biotech'], words: w('therapeutics?', 'drugs?\\b', 'vaccines?', 'biolog', 'pharma', 'cell therapy', 'gene (?:therapy|editing)', 'oncology', 'proteins?\\b', 'clinical trials?', 'antibod', 'neurons?') },
  ] },
  { parent: 'Climate & Energy', subs: [
    { id: 'energy', label: 'Energy', labels: ['Energy', 'Green ammonia'], words: w('energy', 'solar', 'batter(?:y|ies)', '\\bgrid\\b', 'hydrogen', 'renewables?', 'wind (?:farm|power|energy)', 'EV charging', 'electrification', 'microgrids?', 'power systems?') },
    { id: 'climate', label: 'Climate Tech', labels: ['Climate', 'ClimateTech', 'Climate SaaS', 'ESG SaaS'], words: w('carbon', 'emissions', 'climate', 'sustainab', '\\bESG\\b', 'decarbon', 'net zero', 'circular economy', 'recycl') },
  ] },
  { parent: 'Food & Agriculture', subs: [
    { id: 'agtech', label: 'AgTech', labels: ['AgTech'], words: w('farm', 'livestock', 'crops?\\b', 'agricultur', 'cattle', 'soil', 'growers?', 'paddock') },
    { id: 'food', label: 'Food & Alt-protein', labels: ['Food', 'Alt-protein', 'Cellular agriculture'], words: w('\\bfood\\b', 'plant-based', 'alternative protein', 'meat\\b', 'dairy', 'beverage') },
  ] },
  { parent: 'Consumer & Commerce', subs: [
    { id: 'marketplace', label: 'Marketplaces', labels: ['Marketplace'], words: w('marketplace', 'two-sided', 'peer-to-peer') },
    { id: 'retail', label: 'Retail & E-commerce', labels: ['Consumer', 'Retail', 'Retail media', 'Ecommerce', 'Fashion'], words: w('retail', 'e-?commerce', 'shopify', 'shopping', 'fashion', 'apparel', 'consumer products', 'direct-to-consumer') },
    { id: 'media-gaming', label: 'Media, Gaming & Sport', labels: ['Media', 'Gaming', 'Gaming infrastructure', 'Sports', 'Experiences'], words: w('gaming', '\\bgames?\\b', 'esports', 'sport', 'entertainment', 'streaming', 'music', 'podcast') },
    { id: 'travel', label: 'Travel & Hospitality', labels: ['Travel', 'Hospitality', 'Hospitality Tech', 'Hospitality SaaS'], words: w('travel', 'airport transfers?', 'hotels?\\b', 'hospitality', 'restaurants?\\b', 'tourism', 'accommodation') },
  ] },
  { parent: 'Education', subs: [
    { id: 'edtech', label: 'EdTech', labels: ['EdTech'], words: w('education', 'learning', 'students?\\b', 'schools?\\b', 'teachers?\\b', 'tutoring', 'curriculum') },
  ] },
  { parent: 'Property & Construction', subs: [
    { id: 'proptech', label: 'PropTech & Real Estate', labels: ['PropTech'], words: w('property', 'real estate', 'floor plans?', 'rental', 'tenants?\\b', 'landlords?', 'conveyancing', 'strata', 'home loans?') },
    { id: 'construction', label: 'Construction Tech', labels: ['Construction SaaS', 'Construction safety SaaS'], words: w('construction', 'pavement', 'building (?:sites?|projects?)', 'civil engineering', 'builders (?:and|&) (?:trades|contractors)') },
  ] },
  { parent: 'Industrial & Logistics', subs: [
    { id: 'logistics', label: 'Logistics & Supply Chain', labels: ['Logistics', 'Logistics SaaS'], words: w('logistics', 'freight', 'shipping', 'supply chain', 'warehous', 'last[- ]mile', 'courier', 'trucking', 'customs') },
    { id: 'manufacturing', label: 'Manufacturing & Automation', labels: ['Manufacturing', 'Industrial Automation', 'Packaging'], words: w('manufactur', 'factory', 'factories', 'industrial', 'production line', 'fabrication', '3D print') },
    { id: 'mining', label: 'Mining & Resources', labels: ['Mining Tech'], words: w('mining (?:industry|sector|compan|operations?|sites?)', 'mine sites?', 'minerals?\\b', 'mineral exploration', 'drilling', 'lithium') },
    { id: 'mobility', label: 'Mobility & Automotive', labels: ['Mobility', 'Automotive', 'Automotive SaaS', 'Automotive data'], words: w('automotive', 'vehicles?\\b', '\\bcars?\\b', '\\bEVs?\\b', 'mobility', 'dealerships?', 'scooters?', 'parking') },
  ] },
  { parent: 'Deep Tech & Space', subs: [
    { id: 'space', label: 'Space & Geospatial', labels: ['Space', 'Satellite IoT', 'Geospatial'], words: w('satellites?', '\\bspace\\b', 'orbit', 'earth observation', 'geospatial', 'lidar', 'remote sensing', 'launch vehicles?') },
    { id: 'quantum', label: 'Quantum', labels: ['Quantum', 'Quantum computing'], words: w('quantum') },
    { id: 'robotics', label: 'Robotics & Autonomy', labels: ['Robotics'], words: w('robots?\\b', 'robotics', 'autonomous', 'drones?\\b', '\\bUAVs?\\b', 'autonomy') },
    { id: 'hardware', label: 'Hardware & Electronics', labels: ['Hardware'], words: w('hardware', 'semiconductors?', '\\bchips?\\b', 'photonic', 'electronics', 'lasers?\\b', 'instruments?\\b') },
    { id: 'defence', label: 'Defence', labels: ['Defence'], words: w('defen[cs]e', 'military', 'national security') },
    { id: 'xr', label: 'XR & Spatial Computing', labels: ['Spatial Computing', 'VR'], words: w('virtual reality', 'augmented reality', '\\bXR\\b', 'spatial computing', 'mixed reality') },
  ] },
  { parent: OTHER_SECTOR, subs: [
    { id: 'community', label: 'Communities & Coworking', labels: ['Community'], words: null },
  ] },
];

// The order the descriptions of an unlabelled company are tried in: the businesses that are only one thing first (a quantum company is not "AI" because its page says so), the broad
// software and AI ones last.
const PRIORITY = ['quantum', 'defence', 'space', 'robotics', 'xr', 'crypto', 'insurtech', 'payments', 'lending', 'banking', 'invest', 'fin-infra', 'biotech', 'medtech', 'digital-health', 'edtech',
  'proptech', 'construction', 'mining', 'logistics', 'mobility', 'manufacturing', 'energy', 'climate', 'agtech', 'food', 'travel', 'media-gaming', 'marketplace', 'retail', 'cybersecurity',
  'legal', 'hr', 'martech', 'cloud', 'devtools', 'data-analytics', 'ai-ml', 'saas', 'hardware'];

export const SUBS = TREE.flatMap(({ parent, subs }) => subs.map((s) => ({ ...s, parent })));
const BY_ID = new Map(SUBS.map((s) => [s.id, s]));
const BY_LABEL = new Map();
for (const s of SUBS) for (const l of s.labels) { const k = l.trim().toLowerCase(); if (BY_LABEL.has(k)) throw new Error(`label "${l}" is placed in two subcategories`); BY_LABEL.set(k, s); }
export const subById = (id) => BY_ID.get(id) ?? null;
export const subLabel = (id) => BY_ID.get(id)?.label ?? null;
export const parentOf = (id) => BY_ID.get(id)?.parent ?? null;
for (const g of SECTOR_GROUPS) if (!TREE.some((t) => t.parent === g)) throw new Error(`sector "${g}" has no subcategories`);

const MISSING = /^(?:|unknown|n\/a|none)$/i;
// How many different words of a list a text uses.
const distinct = (re, text) => new Set([...text.matchAll(new RegExp(re.source, 'gi'))].map((m) => m[0].toLowerCase())).size;
// Subcategories one word of the description is enough to name: they are not what another business would be called.
const STRONG = new Set(['quantum', 'defence', 'crypto', 'insurtech', 'payments', 'lending', 'biotech', 'edtech', 'proptech', 'logistics', 'mining', 'agtech', 'devtools', 'space', 'robotics', 'xr', 'medtech', 'digital-health', 'mobility']);
const first = (re, text) => { const m = re.exec(text); return m ? m[0] : null; };

// The subcategories of a record: { group, sub, tags, basis }. `group` is the display sector (null when unclassified), `sub` the subcategory id (null when unclassified), `tags` every subcategory the
// company is found under (its own first), `basis` what decided it.
export function classify({ sector, sectorFull, name, blurb, description } = {}) {
  const text = `${name ?? ''}. ${blurb ?? description ?? ''}`;
  const label = String(sector ?? '').trim();
  const tags = [];
  let main = null;
  let basis = null;

  if (!MISSING.test(label)) {
    const placed = BY_LABEL.get(label.toLowerCase());
    if (placed) {
      main = placed;
      basis = `its label "${label}"`;
      // A general label is refined by what the company says, inside the sector its label gave.
      const general = ['saas', 'fintech', 'ai-ml', 'digital-health', 'retail', 'devtools'].includes(placed.id) || placed.id === 'saas';
      if (general) {
        const inside = SUBS.filter((s) => s.parent === placed.parent && s.words && s.id !== placed.id && PRIORITY.includes(s.id)).sort((a, b) => PRIORITY.indexOf(a.id) - PRIORITY.indexOf(b.id));
        for (const s of inside) {
          const hit = first(s.words, text);
          if (hit) { main = s; basis = `its label "${label}" and its description ("${hit}")`; break; }
        }
      }
    } else {
      // A label the table does not place: it is "Other" until a person places it (sectors.js has the same rule).
      return { group: OTHER_SECTOR, sub: null, tags: [], basis: `its label "${label}", which no subcategory holds yet` };
    }
    // The other parts of a label with more than one ("PropTech/fintech", "AI / MarTech"): each part's own subcategory, as a tag.
    for (const part of String(sectorFull ?? '').split(/\s*[/,&]\s*/)) {
      const p = part.replace(/\(.*?\)/g, '').trim().toLowerCase();
      const hit = p && BY_LABEL.get(p);
      if (hit && hit.id !== main.id && hit.id !== placed.id) tags.push(hit.id);
    }
  } else if (text.replace(/[^a-z]/gi, '').length > 40) {
    // No sector from the source: placed from the description when it names the business clearly. Each subcategory is scored by how many different of its words the text uses (not by the
    // first one it meets), and one word is enough only for the kinds of business that word cannot be mistaken for.
    const scores = SUBS.filter((x) => x.words).map((x) => ({ x, n: distinct(x.words, text) })).filter((r) => r.n > 0);
    scores.sort((p, q) => q.n - p.n || PRIORITY.indexOf(p.x.id) - PRIORITY.indexOf(q.x.id));
    const best = scores.find((r) => r.n >= 2 || STRONG.has(r.x.id));
    const opening = text.slice(0, 200);
    const aiFirst = /\bAI\b|artificial intelligence|machine learning/i.test(opening) && (!best || best.x.id === 'ai-ml');
    if (aiFirst) { const hit = first(BY_ID.get('ai-ml').words, opening); main = BY_ID.get('ai-ml'); basis = `its description ("${hit}", in how it describes itself)`; }
    else if (best) { main = best.x; basis = `its description (${best.n} of its words, e.g. "${first(best.x.words, text)}")`; }
  }
  if (!main) return { group: null, sub: null, tags: [], basis: null };
  return { group: main.parent, sub: main.id, tags: [main.id, ...new Set(tags)], basis };
}
