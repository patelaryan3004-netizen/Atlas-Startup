import { useCallback, useEffect, useState } from 'react';
import { fetchNews } from '../api.js';

const STATUS_LABEL = { stored: 'latest' };

// The news on the map: a small pill ("News") until it is pressed, then a card with the latest headlines and a way to hide it.
export default function NewsTicker({ visible, onClose }) {
  const [deals, setDeals] = useState([]);
  const [status, setStatus] = useState('latest');
  const [expanded, setExpanded] = useState(false);

  // The stories stored by the twice-daily refresh: reading them never makes the server collect anything.
  const load = useCallback(() => fetchNews()
    .then(({ source, deals, stale }) => {
      setDeals(deals);
      setStatus(stale ? 'not updated recently' : STATUS_LABEL[source] || source);
    })
    .catch(() => setStatus('unavailable')), []);

  useEffect(() => {
    load();
  }, [load]);

  if (!visible) return null;

  return (
    <div id="newsTicker" className={expanded ? 'nt-expanded' : 'nt-collapsed'}>
      {expanded ? (
        <>
          <div className="nt-head">
            <button className="nt-title" aria-expanded="true" aria-controls="newsTickerBody" onClick={() => setExpanded(false)}>
              AU Startup Deals <span className="nt-live">● {status}</span>
            </button>
            <div className="nt-head-actions">
              <button className="nt-close" title="Hide news" onClick={onClose}>✕</button>
            </div>
          </div>
          <div id="newsTickerBody" className="nt-body">
            {deals.map((d) => (
              <a className="nt-item" href={d.url} target="_blank" rel="noopener noreferrer" key={d.url}>
                <span className="nt-headline">{d.headline}</span>
                <span className="nt-meta">{d.meta}</span>
              </a>
            ))}
          </div>
        </>
      ) : (
        <button className="nt-pill" aria-expanded="false" aria-controls="newsTickerBody" title={`AU Startup Deals · ${status}`} onClick={() => setExpanded(true)}>
          <span className={status === 'unavailable' ? 'nt-dot nt-dot-off' : 'nt-dot'} aria-hidden="true">●</span>
          News<span className="sr-only"> ({status})</span>
        </button>
      )}
    </div>
  );
}
