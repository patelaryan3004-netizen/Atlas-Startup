import { useEffect, useMemo, useState } from 'react';
import { fetchSummary } from './api.js';
import { peek } from './peek.js';

// The sectors a menu offers, on the map and on Discover alike. They are the twelve display sectors (and "Other") the server groups the source labels into
// (backend/src/models/sectors.js), never the raw labels. A menu offers only the sectors that have a company for the city and the type of organisation chosen, so
// an option never leads to an empty list; the sector (and the search, the stage...) is deliberately not part of the question, or the menu would shrink to
// the one chosen.
//
// `context` is { city, orgType, onMap }; `fallback` is what the page already knows with no city and no type chosen: the whole directory's list (meta.sectorGroups), or the map's
// (the counts of the companies the map shows). Only a city or a type narrows the question further, and only then is the server asked (so a page with neither makes no request
// for this). The fallback is also what the menu offers until the answer is in. Resolves to [{ value, count }] in the order of the list of sectors.
export function useSectorOptions({ city = '', orgType = '', onMap = '' } = {}, fallback = []) {
  const narrowed = Boolean(city || orgType);
  const key = `${city}|${orgType}|${onMap}`;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const context = useMemo(() => Object.fromEntries(Object.entries({ city, orgType, onMap }).filter(([, value]) => value)), [key]);
  const [found, setFound] = useState(() => (narrowed ? peek.summary(context)?.sectors ?? null : null));
  useEffect(() => {
    if (!narrowed) return undefined;
    const ctrl = new AbortController();
    const first = peek.summary(context)?.sectors;
    if (first) setFound(first);
    fetchSummary(context, { signal: ctrl.signal })
      .then((summary) => { if (!ctrl.signal.aborted) setFound(Array.isArray(summary?.sectors) ? summary.sectors : null); })
      .catch(() => { /* the menu keeps what it had */ });
    return () => ctrl.abort();
  }, [context, narrowed]);
  return narrowed ? found ?? fallback : fallback;
}

// ---------- the subcategories under a sector ----------
// The tree is `meta.sectorTree` ([{ value, count, subs: [{ value, label, count }] }], backend/src/models/taxonomy.js): each sector and the subcategories a company can be found under.
const splitCsv = (v) => (v ? String(v).split(',').filter(Boolean) : []);
export const flattenTree = (tree = []) => tree.flatMap((t) => t.subs.map((s) => ({ ...s, parent: t.value })));

// The subcategories still wanted once the sector changes: only those that belong to a sector that is chosen (none when no sector is).
export function pruneSubsectors(subsector, sector, tree = []) {
  const chosen = new Set(splitCsv(sector));
  if (!chosen.size) return '';
  const parent = new Map(flattenTree(tree).map((s) => [s.value, s.parent]));
  return splitCsv(subsector).filter((v) => chosen.has(parent.get(v))).join(',');
}

// What the Subcategory menu offers: the subcategories of the sector(s) chosen, each with how many companies it has (under the city and the type chosen too, like the sector menu), and none
// at all while no sector is chosen. The tree's own counts are what it shows until a city or a type narrows the question and the server answers.
export function useSubsectorOptions({ city = '', orgType = '', onMap = '', sector = '' } = {}, tree = []) {
  const chosen = splitCsv(sector);
  const fallback = useMemo(() => flattenTree(tree).filter((s) => chosen.includes(s.parent)), [tree, sector]); // eslint-disable-line react-hooks/exhaustive-deps
  const narrowed = chosen.length > 0 && Boolean(city || orgType || onMap);
  const key = `${city}|${orgType}|${onMap}|${sector}`;
  const [found, setFound] = useState(null);
  useEffect(() => {
    setFound(null);
    if (!narrowed) return undefined;
    const ctrl = new AbortController();
    fetchSummary({ city, orgType, onMap, sector }, { signal: ctrl.signal })
      .then((summary) => { if (!ctrl.signal.aborted && Array.isArray(summary?.subsectors)) setFound(summary.subsectors.filter((s) => chosen.includes(s.parent))); })
      .catch(() => { /* the menu keeps the tree's counts */ });
    return () => ctrl.abort();
  }, [key, narrowed]); // eslint-disable-line react-hooks/exhaustive-deps
  return chosen.length ? found ?? fallback : [];
}
