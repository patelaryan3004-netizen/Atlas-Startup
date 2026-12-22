import { hiringLabel, present, isBlank } from '../../freshness.js';
import { CompanyRow } from '../brand/parts.jsx';

// A startup, and an investor, as the one row both lists beside the map use (the results column on a wide screen, the bottom sheet on a phone). The row
// says what it is in the words the records give: a startup its sector and city, an investor "Venture capital" and the cities its offices are in.
export function startupSub(startup, withStage = false) {
  // (A company the source gave no sector, and whose description names its business, is said by the sector it was placed in: models/taxonomy.js.)
  const sector = [startup.sectorFull, startup.sector].find((v) => !isBlank(v)) ?? startup.sectorGroup;
  return present(sector, withStage ? startup.stage : '', startup.city).join(' · ');
}
export function vcSub(firm) {
  return ['Venture capital', [...new Set(firm.places)].join(', ')].filter(Boolean).join(' · ');
}

export function StartupRow({ startup, selected, onPick, saved, onToggleSaved, rowRef, withStage = false }) {
  return (
    <CompanyRow
      rowRef={rowRef}
      name={startup.name}
      website={startup.website}
      sub={startupSub(startup, withStage)}
      hiring={hiringLabel(startup).state === 'hiring'}
      selected={selected}
      onSelect={() => onPick(startup)}
      saved={saved}
      onToggleSaved={onToggleSaved}
    />
  );
}

export function VcRow({ firm, selected, onPick, saved, onToggleSaved, rowRef }) {
  return (
    <CompanyRow
      rowRef={rowRef}
      name={firm.name}
      domain={firm.domain}
      sub={vcSub(firm)}
      vc
      selected={selected}
      onSelect={() => onPick(firm.pin)}
      saved={saved}
      onToggleSaved={onToggleSaved}
    />
  );
}
