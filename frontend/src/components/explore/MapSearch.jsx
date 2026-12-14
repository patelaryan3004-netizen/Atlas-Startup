import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchSuggestions } from '../../api.js';
import { SearchIcon, CloseIcon } from './icons.jsx';

const SUGGEST_DELAY_MS = 200;
const isMac = () => typeof navigator !== 'undefined' && /mac|iphone|ipad/i.test(navigator.platform || navigator.userAgent || '');

// The server's suggestions as one list, in the order they are shown, so the arrow keys can walk it. `kind` says what picking one does (App.jsx).
export function paletteRows(found) {
  if (!found) return [];
  return [
    ...(found.companies ?? []).map((c) => ({ kind: 'company', group: 'Companies', key: `c:${c.slug || c.name}`, label: c.name, value: c })),
    ...(found.locations ?? []).map((c) => ({ kind: 'city', group: 'Locations', key: `l:${c}`, label: c, value: c })),
    ...(found.industries ?? []).map((s) => ({ kind: 'sector', group: 'Industries', key: `s:${s}`, label: s, value: s })),
    ...(found.investors ?? []).map((i) => ({ kind: 'investor', group: 'Investors', key: `i:${i}`, label: i, value: i })),
    ...(found.people ?? []).map((p) => ({ kind: 'search', group: 'People', key: `p:${p.name}`, label: p.name, meta: p.company, value: p.name })),
    ...(found.cohorts ?? []).map((c) => ({ kind: 'cohort', group: 'Accelerators', key: `a:${c.id}`, label: c.label, value: c.id })),
  ];
}

// The search pill in the map page's top bar, and the palette it opens (also Ctrl+K, ⌘K on a Mac). Nothing is searched here: the server is asked, as the site's
// other search box asks it.
export default function MapSearch({ onPick }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [found, setFound] = useState(null);
  const [at, setAt] = useState(0);
  const pill = useRef(null);
  const input = useRef(null);
  const q = text.trim();
  const rows = paletteRows(found);
  const active = rows[Math.min(at, rows.length - 1)];

  const close = useCallback(() => { setOpen(false); setText(''); setFound(null); setAt(0); pill.current?.focus(); }, []);

  useEffect(() => {
    const onKey = (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); setOpen(true); }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
  useEffect(() => { if (open) input.current?.focus(); }, [open]);

  useEffect(() => {
    setAt(0);
    if (!q) { setFound(null); return undefined; }
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      fetchSuggestions(q, { signal: ctrl.signal })
        .then((next) => { if (!ctrl.signal.aborted) setFound(next); })
        .catch((err) => { if (!ctrl.signal.aborted && err.name !== 'AbortError') setFound(null); });
    }, SUGGEST_DELAY_MS);
    return () => { clearTimeout(timer); ctrl.abort(); };
  }, [q]);

  const pick = (row) => { close(); onPick(row.kind, row.value); };
  const onKeyDown = (event) => {
    if (event.key === 'Escape') { event.preventDefault(); close(); return; }
    if (event.key === 'Tab') { event.preventDefault(); return; } // the box is the only stop: the rows are walked with the arrows
    if (!rows.length) return;
    if (event.key === 'ArrowDown') { event.preventDefault(); setAt((n) => (Math.min(n, rows.length - 1) + 1) % rows.length); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); setAt((n) => (Math.min(n, rows.length - 1) - 1 + rows.length) % rows.length); }
    else if (event.key === 'Enter') { event.preventDefault(); pick(active); }
  };
  useEffect(() => { if (open) document.getElementById(`msp-${active?.key}`)?.scrollIntoView?.({ block: 'nearest' }); }, [open, active?.key]);

  return (
    <>
      <button ref={pill} type="button" className="ms-search" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
        <SearchIcon size={18} />
        <span className="ms-search-text">Search a startup, city or sector</span>
        <kbd aria-hidden="true">{isMac() ? '⌘K' : 'Ctrl K'}</kbd>
      </button>
      {open && (
        <div className="msp" onMouseDown={(event) => { if (event.target === event.currentTarget) close(); }}>
          <div className="msp-box" role="dialog" aria-modal="true" aria-label="Search the map">
            <div className="msp-field">
              <SearchIcon size={20} />
              <input
                ref={input}
                type="text"
                role="combobox"
                aria-label="Search a startup, city or sector"
                aria-expanded={rows.length > 0}
                aria-controls="msp-list"
                aria-activedescendant={active ? `msp-${active.key}` : undefined}
                autoComplete="off"
                placeholder="Search a startup, city or sector"
                value={text}
                onChange={(event) => setText(event.target.value)}
                onKeyDown={onKeyDown}
              />
              <button type="button" className="msp-close" aria-label="Close the search" onClick={close}><CloseIcon size={18} /></button>
            </div>
            <ul id="msp-list" className="msp-list" role="listbox" aria-label="Results">
              {rows.map((row, i) => [
                (i === 0 || rows[i - 1].group !== row.group) && <li key={`g:${row.group}`} className="msp-group" role="presentation">{row.group}</li>,
                <li key={row.key} id={`msp-${row.key}`} role="option" aria-selected={row === active} className={row.kind === 'company' ? 'msp-row msp-company' : 'msp-row'} onMouseMove={() => setAt(i)} onClick={() => pick(row)}>
                  <span>{row.label}</span>{row.meta && <small>{row.meta}</small>}
                </li>,
              ])}
            </ul>
            {q && found && !rows.length && <p className="msp-none" role="status">No matches for &ldquo;{q}&rdquo;.</p>}
          </div>
        </div>
      )}
    </>
  );
}
