import HeaderMenu from '../HeaderMenu.jsx';
import { PlusIcon, ArrowRight } from '../explore/icons.jsx';
import Wordmark from './Wordmark.jsx';
import BottomNav, { ICONS } from './BottomNav.jsx';
import AccountMenu from '../network/AccountMenu.jsx';
import AuthHost from '../network/AuthHost.jsx';
import { HOME_PATH } from '../../paths.js';
import { NAV, ADD_HREF, linkProps } from './nav.js';

// The header: the same on every page. The site's name goes to the welcome page, the pill in the middle goes to the three places (Home, Discover,
// Opportunities), the page's own action (when it has one) and the person's avatar sit at the end, and the dots hold everything else. On a phone the three
// places move to a bar along the bottom (BottomNav). `active` is the place the page is, `go` the handlers of the app's own pages (a link a page can take over
// is followed inside the app), `counts` the numbers beside the places, `extra` anything the page puts beside the action.
//
// What belongs to a person (their profile, what they saved, signing out) is in the avatar's menu: there is no "Saved" or "Profile" place of its own.
//
// The map page asks for two things more: `rail` gives each place its icon, so the pill can be drawn as a rail down the left edge (map-ui.css), and `mark`
// puts the logo mark (the name's first letter in a circle) before the name.
export default function SiteHeader({ active = null, go = {}, counts = {}, onAdd, menu = {}, extra = null, addLabel = null, rail = false, mark = false }) {
  return (
    <>
      <header className="sh">
        <a className="sh-brand" href={HOME_PATH} aria-label="Go to home">
          {mark && <span className="sh-mark" aria-hidden="true">s</span>}
          <Wordmark className="sh-wordmark" />
        </a>

        <nav className="sh-nav" aria-label="Main">
          {NAV.map(({ id, label, href }) => {
            const Icon = ICONS[id];
            return (
              <a
                key={id}
                className="sh-link"
                aria-current={active === id ? 'page' : undefined}
                {...linkProps(href, go[id])}
              >
                {rail && <span className="sh-icon" aria-hidden="true"><Icon size={22} /></span>}
                {label}
              </a>
            );
          })}
        </nav>

        <div className="sh-end">
          {extra}
          {addLabel && (onAdd ? (
            <button type="button" className="sh-add" onClick={onAdd} aria-label={addLabel}>
              <PlusIcon size={20} /><span className="sh-add-text">{addLabel}</span><ArrowRight size={18} className="sh-add-text" />
            </button>
          ) : (
            <a className="sh-add" href={ADD_HREF} aria-label={addLabel}>
              <PlusIcon size={20} /><span className="sh-add-text">{addLabel}</span><ArrowRight size={18} className="sh-add-text" />
            </a>
          ))}
          <AccountMenu go={go} savedCount={counts.saved} />
          <HeaderMenu {...menu} go={go} />
        </div>
      </header>
      <BottomNav active={active} go={go} />
      <AuthHost />
    </>
  );
}
