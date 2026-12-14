// The map page's counts, as pills in the top bar: how many organisations fit the filters in use, from the same figures the list beside the map shows
// (never typed in). A figure that is not known yet, or is none, has no pill.
export default function MapStats({ companies, investors, entity = 'all' }) {
  const pills = [
    entity !== 'vcs' && Number.isFinite(companies) && { id: 'companies', label: companies === 1 ? 'company' : 'companies', n: companies },
    (entity === 'all' || entity === 'vcs') && investors > 0 && { id: 'investors', label: investors === 1 ? 'investor' : 'investors', n: investors },
  ].filter(Boolean);
  if (!pills.length) return null;
  return (
    <ul className="ms-stats" aria-label="On this map">
      {pills.map((p) => <li key={p.id}><b>{p.n.toLocaleString('en-AU')}</b> {p.label}</li>)}
    </ul>
  );
}
