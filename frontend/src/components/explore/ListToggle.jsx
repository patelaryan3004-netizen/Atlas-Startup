import { ListIcon, SlidersIcon } from './icons.jsx';

// The one press that puts the list beside the map away, and brings it back, on the map's top left. With the list away, its "More filters" goes too, so the
// filters have a pill of their own at the bottom left, with how many are on.
export default function ListToggle({ open, onToggle, filtersOpen, filterCount = 0, onToggleFilters, filtersRef }) {
  return (
    <>
      <button type="button" className="ms-toggle" aria-expanded={open} onClick={() => onToggle(!open)}>
        <ListIcon size={18} /><span>{open ? 'Hide list' : 'Show list'}</span>
      </button>
      {!open && onToggleFilters && (
        <button ref={filtersRef} type="button" className="ms-filters" aria-expanded={filtersOpen} aria-controls="filters" onClick={onToggleFilters}>
          <SlidersIcon size={18} /><span>Filters</span>{filterCount > 0 && <b>{filterCount}</b>}
        </button>
      )}
    </>
  );
}
