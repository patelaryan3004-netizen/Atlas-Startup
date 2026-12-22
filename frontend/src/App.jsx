import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { fetchMeta, fetchSummary, fetchMarkers, fetchInstitutionPins, fetchInvestorPins, fetchInvestorMeta, fetchStartup, fetchPerson, DIRECTORY_URL } from './api.js';
import FilterPanel from './components/FilterPanel.jsx';
import { splitValues } from './components/MultiSelect.jsx';
import MapKey from './components/MapKey.jsx';
import MapLayers from './components/MapLayers.jsx';
import SiteHeader from './components/brand/SiteHeader.jsx';
import SectionTabs from './components/brand/SectionTabs.jsx';
import { DISCOVER_TABS } from './components/brand/nav.js';
import { useSavedCount } from './savedStore.js';
import ExploreHero from './components/explore/ExploreHero.jsx';
import ResultsColumn from './components/explore/ResultsColumn.jsx';
import ExploreToolbar, { placeLabel } from './components/explore/ExploreToolbar.jsx';
import MapToolbar from './components/explore/MapToolbar.jsx';
import { MAP_CITIES } from './cityViews.js';
import AllAustralia from './components/explore/AllAustralia.jsx';
import ResultsSheet from './components/explore/ResultsSheet.jsx';
import { getPersonProfile } from './people.js';
import { areaFilters, pinPayload, scopeText, vcTuple, vcFirms, spreadVcPins } from './mapPins.js';
import { useSavedInvestors } from './hooks/useSavedInvestors.js';
import { readRoute as readInvestorsRoute } from './components/investors/route.js';
import { readAppRoute, appUrl, appPath, settledAddress } from './appRoute.js';
import { usePageMeta } from './hooks/usePageMeta.js';
import { startupDescription, startupJsonLd } from './seo.js';
import { curatedLists } from './curatedLists.js';
import { showPeople } from './flags.js';
import { hiringLabel, roleClosedMessage } from './freshness.js';
import { PALETTE } from './sectorPalette.js';
import { useSectorOptions, useSubsectorOptions, pruneSubsectors, flattenTree } from './sectorOptions.js';
import { ATLAS_ZOOM } from './atlas/zoomModes.js';
import ListBanner from './components/ListBanner.jsx';
import ActiveFilters, { activeChips } from './components/ActiveFilters.jsx';
import PageNotFound from './components/PageNotFound.jsx';
import { useTrackedStartups } from './hooks/useTrackedStartups.js';
import { useMediaQuery, DESKTOP } from './hooks/useMediaQuery.js';
import { lazyView, Lazy } from './lazyLoad.jsx';
import { ListSkeleton, MapPlaceholder, GalleryWait } from './components/Skeletons.jsx';
import { peek } from './peek.js';
import './explore.css';
import './atlas.css';
import './map-ui.css'; // the map page's monochrome look, over the atlas's
import './gallery.css';

// Fetched when first wanted, not with the page: the pages (the map and its library, the list, the jobs board, the investors, the
// news, the people), the news ticker (once the page has settled), the company's panel and every dialog. What stays here is what every
// visit draws at once: the header, search, filters, the map's key and the footer.
const MapView = lazyView(() => import('./components/MapView.jsx'));
const AtlasOverlay = lazyView(() => import('./components/explore/AtlasOverlay.jsx')); // the words over the map page's map: with the map, not with the app's first load
const NewsTicker = lazyView(() => import('./components/NewsTicker.jsx'));
const ListView = lazyView(() => import('./components/ListView.jsx'));
const GalleryPage = lazyView(() => import('./components/gallery/GalleryPage.jsx')); // the gallery's heading and bar are a file of their own: the map's visitors never load them
const StartupPanel = lazyView(() => import('./components/explore/StartupPanel.jsx'));
const PreviewCard = lazyView(() => import('./components/explore/PreviewCard.jsx'));
const VcPanel = lazyView(() => import('./components/explore/VcPanel.jsx'));
const VcList = lazyView(() => import('./components/explore/VcList.jsx'));
const JobsBoard = lazyView(() => import('./components/network/JobsBoard.jsx'));
const EventsBoard = lazyView(() => import('./components/network/EventsBoard.jsx'));
const HomeFeed = lazyView(() => import('./components/network/HomeFeed.jsx'));
const DiscoverPeople = lazyView(() => import('./components/network/DiscoverPeople.jsx'));
const SavedPage = lazyView(() => import('./components/network/SavedPage.jsx'));
const MemberProfile = lazyView(() => import('./components/network/MemberProfile.jsx'));
const ProfileEditor = lazyView(() => import('./components/network/ProfileEditor.jsx'));
const ModerationPage = lazyView(() => import('./components/network/ModerationPage.jsx'));
const InvestorsView = lazyView(() => import('./components/investors/InvestorsView.jsx'));
const MapStats = lazyView(() => import('./components/explore/MapStats.jsx')); // the map page's own pieces: not part of the app's first load
const MapSearch = lazyView(() => import('./components/explore/MapSearch.jsx'));
const ListToggle = lazyView(() => import('./components/explore/ListToggle.jsx'));
const NewsPage = lazyView(() => import('./components/NewsPage.jsx'));
const PeopleView = lazyView(() => import('./components/people/PeopleView.jsx'));
const StartupDetailPanel = lazyView(() => import('./components/StartupDetailPanel.jsx'));
const PersonProfile = lazyView(() => import('./components/PersonProfile.jsx'));
const SubmitStartupForm = lazyView(() => import('./components/SubmitStartupForm.jsx'));
const SuggestEditForm = lazyView(() => import('./components/SuggestEditForm.jsx'));
const FeedbackForm = lazyView(() => import('./components/FeedbackForm.jsx'));
const WaitlistForm = lazyView(() => import('./components/WaitlistForm.jsx'));
const AboutSources = lazyView(() => import('./components/AboutSources.jsx'));
const PrivacyPolicy = lazyView(() => import('./components/PrivacyPolicy.jsx'));
const UnverifiedList = lazyView(() => import('./components/UnverifiedList.jsx'));
const CuratedLists = lazyView(() => import('./components/CuratedLists.jsx'));

// What shows while a page's file arrives: the page's own words, over the dark background the page already has.
const loading = (what) => <div className="view-loading" role="status">Loading {what}…</div>;

// True once the browser has nothing better to do (a moment after the page is up), so a part the first view does not need is asked for
// then and not alongside the page's own files. A browser without requestIdleCallback waits a short fixed time.
function useWhenIdle() {
  const [idle, setIdle] = useState(false);
  useEffect(() => {
    if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(() => setIdle(true), { timeout: 2500 });
      return () => window.cancelIdleCallback?.(id);
    }
    const timer = setTimeout(() => setIdle(true), 1200);
    return () => clearTimeout(timer);
  }, []);
  return idle;
}


// precision (EXACT, SUBURB, CITY, STATE) is how well a company's place is known, and state its state: a group on the
// map ("Sydney, 42 startups with city-level locations") opens as a list by setting them.
// remote (a remote policy), tech (tools it builds with, several), team (a bucket of team size), cohort (an accelerator intake, such as
// "startmate-w26") and fresh ("week": new this week) filter by the optional facts a page may give a company.
// (`onMap` is "only the companies the map shows" (the owner's curated list leaves some off it, and a company that has closed is never on it). The map page asks for it by itself; the list opened
// from the map carries it in its address, so "View list" is the list of what the map was showing, and its chip takes it off.)
const EMPTY_FILTERS = { search: '', sector: '', subsector: '', city: '', investor: '', stage: '', hiring: '', taskGate: '', events: '', precision: '', state: '', remote: '', tech: '', team: '', cohort: '', fresh: '', maturity: '', onMap: '' };
const EMPTY_META = { sectors: [], sectorGroups: [], sectorTree: [], cities: [], investors: [], stages: [], remotePolicies: [], techStack: [], teamSizes: [], cohorts: [], maturities: [], hasFresh: false };
const NEWS_VISIBLE_KEY = 'auStartupNewsVisible';
const SEARCH_DEBOUNCE_MS = 250;
// The phone's sheet holds a panel at most 58% of the screen tall (explore.css .xs-detail) and no more than 520px: a pin picked on the map is brought clear of
// that much, so the one that is open is in sight above the sheet whatever the panel says.
const sheetInset = () => Math.round(Math.min(window.innerHeight * 0.58, 520));
// What the map shows: the startups, the VCs, or both. It is in the address (?show=startups or ?show=vcs; both is no parameter), so a link opens as it was.
const SHOWN = ['all', 'startups', 'companies', 'vcs', 'spaces'];
// What each of them asks of the directory: the organisation type (the startup is the default type; an established company and a space are marked as such)
const ORG_TYPE_OF = { startups: 'startup', companies: 'company', spaces: 'space' };
// The filters that are about a startup alone (whether it is hiring, its remote policy, how it is placed...): an investor has none of them, so with one on
// the VCs are left off the map when both are shown, and ignored when only they are.
const STARTUP_ONLY = ['subsector', 'hiring', 'taskGate', 'events', 'remote', 'tech', 'team', 'cohort', 'fresh', 'investor', 'precision', 'state', 'verified', 'maturity'];
const NO_VCS = { items: [], unplaced: 0, count: 0, ready: false };
const ALL_AUSTRALIA_ZOOM = 6.5; // zoomed in past this, the map offers the way back to all of Australia even with no city chosen

// The results beside the map are open unless the visitor put them away, and this browser remembers it. A browser that will not say gets them open.
const RESULTS_KEY = 'auStartupMapResults';
function loadResultsOpen() {
  try { return localStorage.getItem(RESULTS_KEY) !== '0'; } catch (e) { return true; }
}
// A pin's tuple as the result row of a company reads it (mapPins.js MARKER_FIELDS: slug, name, lat, lng, sector, city, hiring, domain...).
const markerStartup = (m) => ({ slug: m[0], name: m[1], sector: m[4], sectorGroup: m[13] ?? null, city: m[5], website: m[7] ? `https://${m[7]}` : '' });

function loadNewsVisible() {
  try {
    const raw = localStorage.getItem(NEWS_VISIBLE_KEY);
    return raw === null ? true : raw === '1';
  } catch (e) {
    return true;
  }
}

// The firms' layer is kept in this browser, so a visitor who switched it off finds it as they left it. A browser that will not say (a private
// window) gets the default: the layer on.
const LAYERS_KEY = 'auStartupMapLayers';
function loadLayers() {
  try {
    const saved = JSON.parse(localStorage.getItem(LAYERS_KEY) ?? 'null');
    return { institutions: saved?.institutions !== false };
  } catch (e) {
    return { institutions: true };
  }
}

// A city written in lower case in an address (/map?city=melbourne) is the city: the ten the map knows are matched without regard to case.
const canonicalCity = (value) => splitValues(value).map((part) => MAP_CITIES.find((city) => city.toLowerCase() === part.trim().toLowerCase()) ?? part).join(',');

function loadFiltersFromUrl() {
  try {
    const params = new URLSearchParams(window.location.search);
    const fromUrl = {};
    Object.keys(EMPTY_FILTERS).forEach((key) => {
      const value = params.get(key);
      if (value) fromUrl[key] = key === 'city' ? canonicalCity(value) : value;
    });
    return { ...EMPTY_FILTERS, ...fromUrl };
  } catch (e) {
    return EMPTY_FILTERS;
  }
}

// The curated list a /lists/<slug> address names (a list of companies, not one of the lists of people).
const filterList = (id) => curatedLists.find((list) => list.type === 'filter' && list.id === id) ?? null;
const sameFilters = (a, b) => Object.keys(EMPTY_FILTERS).every((key) => (a[key] || '') === (b[key] || ''));
const listFilters = (list) => ({ ...EMPTY_FILTERS, ...list.filters });

// The filters a page opens with: a curated list's own, or what the address says.
function initialFilters(route) {
  const list = route.kind === 'list' ? filterList(route.slug) : null;
  return list ? listFilters(list) : loadFiltersFromUrl();
}

function loadShown() {
  try {
    const value = new URLSearchParams(window.location.search).get('show');
    return SHOWN.includes(value) ? value : 'all';
  } catch (e) {
    return 'all';
  }
}

function loadInitialView() {
  try {
    return new URLSearchParams(window.location.search).get('view');
  } catch (e) {
    return null;
  }
}

// The filters the data is fetched with. A dropdown applies at once; text being typed waits for a short pause, so
// a word is one request and not one request per letter.
function useAppliedFilters(filters) {
  const [applied, setApplied] = useState(filters);
  useEffect(() => {
    if (filters === applied) return undefined;
    const typing = filters.search !== applied.search;
    const timer = setTimeout(() => setApplied(filters), typing ? SEARCH_DEBOUNCE_MS : 0);
    return () => clearTimeout(timer);
  }, [filters, applied]);
  return applied;
}

const aborted = (err) => err?.name === 'AbortError';

// The page holds what is being looked at: the map's compact pins, one page of the list, counts, the one company
// that is open. Everything else is asked of the server when it is needed, so the page is as fast at five
// thousand companies as at two hundred.
export default function App() {
  // Where a link into the app lands: ?view=jobs, lists, list (the list of startups), waitlist (the waitlist form) or submit (the form to
  // submit a startup); and the
  // investor pages by their own addresses: /investors, /investors/<slug> and /investors/people/<slug> (the first version's
  // ?view=investors addresses still work).
  const initialView = loadInitialView();
  const peopleOn = showPeople(); // VITE_SHOW_PEOPLE: without it the People page, its links and the firms on the map do not exist (flags.js)
  // The page is in the address bar (appRoute.js): a link opens it, Back leaves it.
  const [route, setRoute] = useState(readAppRoute);
  // A company opened from the map page keeps the map page behind its panel (not the Discover page the address /startup/<slug> otherwise is): where it was opened from.
  const [startupOrigin, setStartupOrigin] = useState('');
  const mapBase = route.kind === 'map' || (route.kind === 'startup' && startupOrigin === 'map');
  // The app is on the page, so a link inside it (a post's author, a tab) can move to another page of it without loading the site again (navigate.js).
  useEffect(() => { window.__stillEarlyApp = true; return () => { window.__stillEarlyApp = false; }; }, []);
  const [filters, setFilters] = useState(() => initialFilters(route));
  const [shown, setShown] = useState(loadShown); // 'all', 'startups', 'companies', 'vcs' (investors) or 'spaces': which layers of the map (and which list) are on
  const appliedFilters = useAppliedFilters(filters);
  const orgType = ORG_TYPE_OF[shown] ?? '';
  // On the map page (and a company opened over it) the companies are only those the map shows: the owner's curated list leaves some off it (show_on_map), and the counts and the rows beside the
  // map say the same as the map. Everywhere else, the gallery included, every company is listed. (`onMap` is the API's word for it and is never written in an address.)
  const onMapOnly = mapBase || filters.onMap === 'yes';
  const applied = useMemo(() => ({ ...appliedFilters, ...(orgType ? { orgType } : {}), ...(onMapOnly ? { onMap: 'yes' } : { onMap: '' }) }), [appliedFilters, orgType, onMapOnly]);
  // What the snapshot already holds is what the first paint has (peek.js): the filters' options, the counts and, on the map, the pins. An
  // address with filters asks something the snapshot does not hold, so those start empty and the API answers, as before.
  // The map is one way to look at startups, not the first: a visit starts on the list, and the map is asked for (?view=map).
  const startsOnMap = (initialView === 'map' && route.kind !== 'list') || route.kind === 'map';
  const [first] = useState(() => ({ meta: peek.meta(), stats: peek.summary({}), summary: peek.summary(applied), pins: startsOnMap ? peek.markers(applied) : null }));
  const [meta, setMeta] = useState(first.meta ?? EMPTY_META);
  const treeRef = useRef([]); // the sector tree, for the callbacks that prune subcategories when a sector changes
  const [summary, setSummary] = useState(first.summary);
  const [stats, setStats] = useState(first.stats);
  const [mapStats, setMapStats] = useState(() => peek.summary({ onMap: 'yes' })); // the same counts for the companies the map shows only: the map page's city menu says what its map says
  // The sectors every sector menu offers (the map's, Discover's, the filter panel's): the twelve display sectors that have a company for the city and the type chosen. With neither chosen the
  // counts are ones the page already has (the whole directory's, or the map's).
  treeRef.current = meta.sectorTree ?? [];
  const subsectorOptions = useSubsectorOptions({ city: filters.city, orgType, onMap: onMapOnly ? 'yes' : '', sector: filters.sector }, meta.sectorTree ?? []);
  const sectorOptions = useSectorOptions({ city: filters.city, orgType, onMap: onMapOnly ? 'yes' : '' }, (onMapOnly ? mapStats?.sectors : meta.sectorGroups) ?? []);
  const [markers, setMarkers] = useState(first.pins?.items ?? []);
  const [areas, setAreas] = useState(first.pins?.areas ?? []);
  const [nationalPins, setNationalPins] = useState(null); // the pins under every filter but the city: what the national view counts its badges from (MapView)
  const [newsVisible, setNewsVisible] = useState(loadNewsVisible);
  const [layers, setLayers] = useState(loadLayers);
  const [institutionPins, setInstitutionPins] = useState([]);
  const [vcData, setVcData] = useState(NO_VCS); // the investors' marks for the filters (api.fetchInvestorPins)
  const [vcOptions, setVcOptions] = useState({ sectors: [], stages: [] }); // what the VC-only menus offer (the investors' own sectors and stages)
  const savedVcs = useSavedInvestors();
  const desktop = useMediaQuery(DESKTOP, true); // a card on the map (wide) or a sheet that slides up from the bottom (a phone)
  const [filtersOpen, setFiltersOpen] = useState(false); // the slide-out panel on the left, opened by the Filters button: the map's own cards move aside while it is open
  const filtersButton = useRef(null);
  const [preview, setPreview] = useState(null); // the company or the VC picked on the map: its panel (as pinPayload makes it from a pin)
  const [focus, setFocus] = useState(null); // a place for the map to bring into view (MapView's focus)
  const focusTicket = useRef(0);
  const [mapView, setMapView] = useState(null); // where the map is looking, for the little map of Australia
  const [sheetOpen, setSheetOpen] = useState(false); // the phone's sheet: its list is showing
  const [showSubmitForm, setShowSubmitForm] = useState(initialView === 'submit');
  const [showUnverified, setShowUnverified] = useState(false);
  const [viewMode, setViewMode] = useState(startsOnMap ? 'map' : 'list');
  const { tracked, toggleTracked, isTracked } = useTrackedStartups();
  const savedCount = useSavedCount();
  const [showAbout, setShowAbout] = useState(false);
  const [showPrivacy, setShowPrivacy] = useState(false);
  const [showFeedback, setShowFeedback] = useState(false);
  const [showWaitlist, setShowWaitlist] = useState(initialView === 'waitlist');
  const showInvestors = route.kind === 'investors';
  const showCuratedLists = route.kind === 'lists';
  const [investorsStart, setInvestorsStart] = useState(() => readInvestorsRoute() ?? { kind: 'list' });
  // Opened from a link, the page is already in the history; opened from the map it is a step of its own, so Back returns to the map.
  const [investorsFromLink, setInvestorsFromLink] = useState(() => readInvestorsRoute() !== null);
  const [missing, setMissing] = useState(null); // a link to a company or a list the directory does not have
  const [editingCompany, setEditingCompany] = useState(null);
  const [editingMessage, setEditingMessage] = useState('');
  const [selectedStartup, setSelectedStartup] = useState(null);
  const [selectedPersonName, setSelectedPersonName] = useState(null);
  const [personCompanies, setPersonCompanies] = useState([]);
  const newsReady = useWhenIdle();

  // A page that is opened from another is a step of its own in the history (marked, so closing it can go Back and land where the
  // visitor was); one opened from a link is not, and closing it puts the map at the root.
  const ui = useRef({});
  ui.current = { applied, viewMode, route, entity: shown, mapBase };
  const goTo = useCallback((next, { replace = false } = {}) => {
    const url = appUrl(next, ui.current);
    try {
      if (replace) window.history.replaceState(window.history.state, '', url);
      else window.history.pushState({ app: 'step' }, '', url);
    } catch (e) { /* a locked-down browser: the page still moves */ }
    setRoute(next);
  }, []);
  const leave = useCallback(() => {
    setSelectedStartup(null);
    setMissing(null);
    setRoute({ kind: 'explore' });
    if (window.history.state?.app === 'step') { window.history.back(); return; }
    try { window.history.replaceState(null, '', appUrl({ kind: 'explore' }, ui.current)); } catch (e) { /* ignore */ }
  }, []);

  // Back and forward: the page and, on the pages that carry them, the filters come from the address again.
  useEffect(() => {
    const onPop = () => {
      const next = readAppRoute();
      setRoute((now) => (now.kind === next.kind && now.slug === next.slug ? now : next));
      if (next.kind !== 'startup') setSelectedStartup(null);
      setMissing(null);
      if (next.kind === 'explore' || next.kind === 'startup' || next.kind === 'map') {
        const from = loadFiltersFromUrl();
        setFilters((now) => (sameFilters(now, from) ? now : from));
        setViewMode(next.kind === 'map' || new URLSearchParams(window.location.search).get('view') === 'map' ? 'map' : 'list');
        setShown(loadShown());
      } else if (next.kind === 'list') {
        const list = filterList(next.slug);
        if (list) { setFilters(listFilters(list)); setViewMode('list'); }
      }
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // The address follows the filters and the view (so any view can be shared), and an old ?view= address is written as the page.
  useEffect(() => {
    try {
      if (route.kind === 'explore' || route.kind === 'startup' || route.kind === 'map') {
        const url = appUrl(route, { filters: mapBase ? { ...applied, onMap: '' } : applied, viewMode, entity: shown, selected: route.kind === 'map' && preview?.kind !== 'vc' ? preview?.slug ?? null : null });
        if (url !== `${window.location.pathname}${window.location.search}`) window.history.replaceState(window.history.state, '', url);
      } else if (route.kind !== 'investors') {
        const settled = settledAddress(route);
        if (settled) window.history.replaceState(window.history.state, '', settled);
      }
    } catch (e) { /* ignore */ }
  }, [route, applied, viewMode, shown, preview?.slug, preview?.kind, mapBase]);

  // The map is only what it shows: a list that was scoped to the map stops being when the map is the page again.
  useEffect(() => { if (route.kind === 'map' && filters.onMap) setFilters((now) => (now.onMap ? { ...now, onMap: '' } : now)); }, [route.kind, filters.onMap]);

  // A /startup/<slug> address (a link, or Forward) opens that company; one the directory does not have says so.
  useEffect(() => {
    if (route.kind !== 'startup' || selectedStartup?.slug === route.slug) return undefined;
    const ctrl = new AbortController();
    fetchStartup(route.slug, { signal: ctrl.signal })
      .then((full) => { if (!ctrl.signal.aborted) setSelectedStartup(full); })
      .catch((err) => { if (!ctrl.signal.aborted && err?.status === 404) setMissing({ kind: 'startup' }); });
    return () => ctrl.abort();
  }, [route, selectedStartup?.slug]);

  // A /lists/<slug> address is a list of companies, and it stays that list only while the filters are its own.
  const activeList = route.kind === 'list' ? filterList(route.slug) : null;
  useEffect(() => {
    if (route.kind !== 'list') return;
    if (!activeList) setMissing({ kind: 'list' });
    else if (!sameFilters(filters, listFilters(activeList))) goTo({ kind: 'explore' }, { replace: true });
  }, [route, activeList, filters, goTo]);

  // The first views draw from the snapshot file when it holds the answer (api.js, snapshot.js), and the API's answer then replaces it. An API
  // that cannot be reached leaves what the snapshot gave; with no snapshot either, these stay as they start (empty options, no counts).
  useEffect(() => {
    fetchMeta({ onSnapshot: setMeta }).then(setMeta).catch(() => {});
    // The whole directory's counts, once: the Jobs link says how many are hiring however the map is filtered.
    fetchSummary({}, { onSnapshot: setStats }).then(setStats).catch(() => {});
  }, []);

  // The map page's city menu counts the companies the map shows (asked for once, and only when that page is the one open).
  useEffect(() => {
    if (!mapBase) return;
    fetchSummary({ onMap: 'yes' }, { onSnapshot: setMapStats }).then(setMapStats).catch(() => {});
  }, [mapBase]);

  useEffect(() => {
    const ctrl = new AbortController();
    let shown = false;
    fetchSummary(applied, { signal: ctrl.signal, onSnapshot: (found) => { shown = true; setSummary(found); } })
      .then((found) => { if (!ctrl.signal.aborted) setSummary(found); })
      .catch((err) => { if (!ctrl.signal.aborted && !aborted(err) && !shown) setSummary(null); });
    return () => ctrl.abort();
  }, [applied]);

  // The map's pins, and the groups for companies known only to their city or state, only while the map is showing.
  useEffect(() => {
    if (viewMode !== 'map') return undefined;
    const ctrl = new AbortController();
    let shown = false;
    const draw = ({ items, areas: groups }) => { if (!ctrl.signal.aborted) { setMarkers(items); setAreas(groups ?? []); if (!applied.city) setNationalPins(items); } };
    fetchMarkers(applied, { signal: ctrl.signal, onSnapshot: (found) => { shown = true; draw(found); } })
      .then(draw)
      .catch((err) => { if (!ctrl.signal.aborted && !aborted(err) && !shown) { setMarkers([]); setAreas([]); } });
    return () => ctrl.abort();
  }, [applied, viewMode]);

  // The map page's national view counts a badge for each city, and a city picked narrows the pins above to that city: so while one is picked the pins of every city
  // are asked for as well (the same filters but the city), and the badges are counted from those. With no city picked the pins above are those.
  useEffect(() => {
    if (!mapBase || viewMode !== 'map' || !applied.city) return undefined;
    const ctrl = new AbortController();
    fetchMarkers({ ...applied, city: '' }, { signal: ctrl.signal })
      .then(({ items }) => { if (!ctrl.signal.aborted) setNationalPins(items); })
      .catch(() => { /* the badges keep the last pins they had */ });
    return () => ctrl.abort();
  }, [applied, viewMode, mapBase]);

  // The firms' offices, once, for the map (they do not depend on the filters): none until the owner's file of firms is in place.
  // With the people switched off the firms are not asked for at all.
  useEffect(() => {
    if (!peopleOn || viewMode !== 'map' || institutionPins.length) return undefined;
    const ctrl = new AbortController();
    fetchInstitutionPins({ signal: ctrl.signal })
      .then(({ items }) => { if (!ctrl.signal.aborted) setInstitutionPins(items ?? []); })
      .catch(() => { /* no firms on the map: the map is as it was */ });
    return () => ctrl.abort();
  }, [peopleOn, viewMode, institutionPins.length]);

  // The investors the map draws, for the search, sector, stage and city. Only while they are on, and not while a filter that is about startups alone is.
  const vcOn = shown === 'vcs' || (shown === 'all' && !STARTUP_ONLY.some((key) => applied[key]));
  const vcFilters = useMemo(() => ({ search: applied.search, sector: applied.sector, stage: applied.stage, city: applied.city }), [applied.search, applied.sector, applied.stage, applied.city]);
  useEffect(() => {
    if (!vcOn || (route.kind !== 'explore' && route.kind !== 'map')) { setVcData((was) => (was === NO_VCS ? was : NO_VCS)); return undefined; }
    const ctrl = new AbortController();
    fetchInvestorPins(vcFilters, { signal: ctrl.signal })
      .then((found) => { if (!ctrl.signal.aborted) setVcData({ items: found.items ?? [], unplaced: found.unplaced ?? 0, count: found.count ?? 0, ready: true }); })
      .catch((err) => { if (!ctrl.signal.aborted && !aborted(err)) setVcData(NO_VCS); });
    return () => ctrl.abort();
  }, [vcOn, vcFilters, route.kind]);

  // With only the VCs on, the menus offer what investors state: asked of the directory once.
  useEffect(() => {
    if (shown !== 'vcs' || vcOptions.sectors.length) return undefined;
    const ctrl = new AbortController();
    fetchInvestorMeta({ signal: ctrl.signal })
      .then((found) => { if (!ctrl.signal.aborted) setVcOptions({ sectors: found.sectors ?? [], stages: found.stages ?? [] }); })
      .catch(() => { /* the menus stay empty and are left out */ });
    return () => ctrl.abort();
  }, [shown, vcOptions.sectors.length]);

  const toggleLayer = (name) => setLayers((was) => {
    const next = { ...was, [name]: !was[name] };
    try { localStorage.setItem(LAYERS_KEY, JSON.stringify(next)); } catch (e) { /* ignore */ }
    return next;
  });

  const sectorColors = useMemo(() => {
    const colors = {};
    [...meta.sectors].sort().forEach((sector, i) => {
      colors[sector] = PALETTE[i % PALETTE.length];
    });
    return colors;
  }, [meta.sectors]);

  // The filters that are on, as chips that take them off one at a time. A curated list's own filters are the list: no chips for them.
  // The city is not a chip: the toolbar's breadcrumb already says it (and takes it off).
  const chipFilters = { ...filters, city: '' };
  const chipsShown = !activeList && activeChips(chipFilters).length > 0;
  const chips = chipsShown ? <ActiveFilters filters={chipFilters} cohorts={meta.cohorts} subsectors={flattenTree(meta.sectorTree)} onChange={(next) => setFilters({ ...next, city: filters.city })} onClear={() => setFilters({ ...EMPTY_FILTERS, city: filters.city })} /> : null;

  // The gallery's bar already shows the search, the city, the industry and the stage, and its quick chips the hiring, events and cohort switches: a chip for each of those would say
  // it twice. What is left (a place, an investor, a remote policy ...) has its chip, since nothing else on the page shows it.
  const BAR_KEYS = ['search', 'city', 'sector', 'subsector', 'stage', 'hiring', 'events', 'cohort'];
  const barValues = () => Object.fromEntries(BAR_KEYS.map((key) => [key, filters[key]]));
  const galleryChipFilters = { ...filters, ...Object.fromEntries(BAR_KEYS.map((key) => [key, ''])) };
  const galleryChips = !activeList && activeChips(galleryChipFilters).length > 0
    ? <ActiveFilters filters={galleryChipFilters} cohorts={meta.cohorts} subsectors={flattenTree(meta.sectorTree)} onChange={(next) => setFilters({ ...next, ...barValues() })} onClear={() => setFilters({ ...EMPTY_FILTERS, ...barValues() })} />
    : null;

  const resultCount = summary?.count ?? 0;
  const unverifiedCount = summary?.unverified ?? 0;
  // From the whole directory, so this reflects all of it - not whatever filters are active right now.
  const hiringCount = stats?.hiring ?? 0;

  // A company opens at once with what the map or list already knows, then fills in as the full record arrives.
  const openStartup = useCallback((startup) => {
    setSelectedStartup(startup?.slug ? { ...startup, partial: true } : startup);
    if (!startup?.slug) return;
    const now = ui.current.route;
    if (now.kind !== 'startup') setStartupOrigin(now.kind === 'map' ? 'map' : '');
    if (!(now.kind === 'startup' && now.slug === startup.slug)) goTo({ kind: 'startup', slug: startup.slug }, { replace: now.kind === 'startup' });
    fetchStartup(startup.slug)
      .then((full) => setSelectedStartup((current) => (current && current.slug === full.slug ? full : current)))
      .catch(() => {});
  }, [goTo]);

  // A person's profile opens at once; the companies they founded arrive a moment later (an answer to a person
  // who has since been replaced by another is dropped).
  const personTicket = useRef(0);
  const openPerson = useCallback((name) => {
    personTicket.current += 1;
    const ticket = personTicket.current;
    setSelectedPersonName(name);
    setPersonCompanies([]);
    fetchPerson(name)
      .then(({ companies }) => { if (ticket === personTicket.current) setPersonCompanies(companies); })
      .catch(() => {});
  }, []);

  // A group on the map (the companies known only to a city) opens as a list of exactly those companies, inside the
  // filters already chosen.
  const viewArea = useCallback((area) => {
    setFilters((current) => ({ ...current, ...areaFilters(area) }));
    setViewMode('list');
  }, []);

  const toggleNews = () => {
    setNewsVisible((prev) => {
      const next = !prev;
      try { localStorage.setItem(NEWS_VISIBLE_KEY, next ? '1' : '0'); } catch (e) { /* ignore */ }
      return next;
    });
  };

  // The three places, and the pages under a person's avatar. Each is a step of its own in the history (the Back button returns to where the visitor was), and the page
  // the app is already on is not stepped to again. Discover keeps the search, filters and view it was left with: the app does not forget them.
  const goPlace = (next) => () => {
    setSelectedStartup(null);
    setMissing(null);
    if (route.kind === next.kind) return;
    if (route.kind === 'investors') setInvestorsFromLink(false);
    // The map page is the map, and Discover opens on its list: moving between them changes the view with the page.
    if (next.kind === 'map') setViewMode('map');
    else if (next.kind === 'explore' && route.kind === 'map') setViewMode('list');
    goTo(next);
  };
  // The map page shows the map and nothing else (an address with another view word is still the map).
  useEffect(() => { if (route.kind === 'map' && viewMode !== 'map') setViewMode('map'); }, [route.kind, viewMode]);
  const showNews = goPlace({ kind: 'news' });
  const openPeople = goPlace({ kind: 'people' });
  const showJobsPage = goPlace({ kind: 'jobs' });
  const showLists = goPlace({ kind: 'lists' });
  // A list is chosen: its filters apply, the list view shows them, and the address is the list's own.
  const openList = (list) => {
    setFilters(listFilters(list));
    setViewMode('list');
    goTo({ kind: 'list', slug: list.id }, { replace: route.kind === 'lists' });
  };

  // What a page says about itself to the tab and to search engines (hooks/usePageMeta.js).
  const loaded = selectedStartup && !selectedStartup.partial ? selectedStartup : null;
  const pageMeta = useMemo(() => {
    switch (route.kind) {
      case 'startup':
        return loaded && loaded.slug === route.slug
          ? { title: `${loaded.name} · Australian Startup Map`, description: startupDescription(loaded), path: appPath(route), jsonLd: startupJsonLd(loaded) }
          : { path: appPath(route) };
      case 'lists': return { title: 'Curated lists of Australian startups · Still Early', description: 'Lists of Australian startups by industry, city and what they are doing now.', path: '/lists' };
      case 'list': return activeList ? { title: `${activeList.name} · Still Early`, description: activeList.description, path: appPath(route) } : null;
      case 'explore': return { title: 'Discover Australian startups · Still Early', description: 'Search and filter Australian startups, on a list or a map.', path: '/discover' };
      case 'map': return { title: 'Map of Australian startups · Still Early', description: 'Australian startups on a map, with a logo for every company.', path: '/map' };
      default: return null;
    }
  }, [route, loaded, activeList]);
  usePageMeta(pageMeta);

  // The investor directory, or one investor or person in it. A company's panel is closed first: it was a step along the way.
  const openInvestors = useCallback((route = { kind: 'list' }) => {
    setSelectedStartup(null);
    setInvestorsStart(route);
    setInvestorsFromLink(false);
    setRoute({ kind: 'investors' });
  }, []);

  // A page the app already has for someone on the People page (an investor, or a person who invests), opened in the app.
  const openInternal = useCallback((href) => {
    const page = readInvestorsRoute({ pathname: href, search: '' });
    if (page) openInvestors(page);
  }, [openInvestors]);

  // ---------- the map's chrome (components/explore) ----------

  // The cities for the toolbar's menu, each with how many startups it has, the busiest first. The counts are the whole
  // directory's (stats.topCities); a city the directory lists without a count is still in the menu, after those that have one. A company whose
  // city is not known is not a city.
  const cityOptions = useMemo(() => {
    const counts = new Map((stats?.topCities ?? []).map(({ city, count }) => [city, count]));
    const known = (city) => city && String(city).trim() && String(city).trim().toLowerCase() !== 'unknown';
    const names = new Set([...(meta.cities ?? []), ...counts.keys()].filter(known));
    return [...names]
      .map((city) => ({ city, count: counts.get(city) ?? null }))
      .sort((a, b) => (b.count ?? -1) - (a.count ?? -1) || a.city.localeCompare(b.city));
  }, [meta.cities, stats]);

  // The map page's menu: the ten cities it lists, in that order, with how many companies each has where the directory says (the busiest cities' counts are in
  // stats.topCities; a city with none says nothing, and picking it still takes the map there).
  const mapCityOptions = useMemo(() => {
    const counts = new Map(((mapStats ?? stats)?.topCities ?? []).map(({ city, count }) => [city, count]));
    return MAP_CITIES.map((city) => ({ city, count: counts.get(city) ?? null }));
  }, [stats, mapStats]);

  // (Changing the sector takes away the subcategories that no longer belong to one: a subcategory of a sector that is off would otherwise go on narrowing the list unseen.)
  const applyFilters = useCallback((partial) => setFilters((now) => {
    const next = { ...now, ...partial };
    if ('sector' in partial && !('subsector' in partial)) next.subsector = pruneSubsectors(next.subsector, next.sector, treeRef.current);
    return next;
  }), []);
  const showAustralia = useCallback(() => {
    setFilters((now) => ({ ...now, city: '' }));
    focusTicket.current += 1;
    setFocus({ key: focusTicket.current, home: true });
  }, []);

  // The page is scrolled so that the workspace (the toolbar, the results and the map) is under the sticky header, when part of it is below the screen: a mark
  // picked from the results, or the sheet pulled up on a phone, then has the map in sight. Left alone when the workspace is already all in view.
  const workspace = useRef(null);
  const showWorkspace = useCallback(() => {
    const el = workspace.current;
    if (!el?.scrollIntoView || el.getBoundingClientRect().bottom <= window.innerHeight + 1) return;
    const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    el.scrollIntoView({ block: 'start', behavior: calm ? 'auto' : 'smooth' });
  }, []);

  // A company or a VC is picked on the map (or in the results beside it): its preview opens (a card beside its mark on a wide map, the panel in the sheet on
  // a phone), and the map brings its pin into view clear of the edges (and of the sheet), so the one that is open is always in sight. Any change to what
  // is being looked at puts the preview away: it was for the last view.
  const selectPin = useCallback((pin) => {
    setPreview(pin);
    if (Number.isFinite(pin.lat) && Number.isFinite(pin.lng)) {
      focusTicket.current += 1;
      setFocus({ key: focusTicket.current, lat: pin.lat, lng: pin.lng, id: pin.id ?? pin.slug, ...(desktop ? {} : { inset: sheetInset() }) });
    }
    if (!desktop) showWorkspace();
  }, [desktop, showWorkspace]);
  const clearPin = useCallback(() => setPreview(null), []);
  useEffect(() => { setPreview(null); }, [applied, viewMode, shown]);
  // /map?city=melbourne&selected=<slug> opens that company's mark once the pins have come in (a company with no mark has nothing to open).
  const pendingSelect = useRef(null);
  if (pendingSelect.current === null) { try { pendingSelect.current = new URLSearchParams(window.location.search).get('selected') || ''; } catch (e) { pendingSelect.current = ''; } }
  useEffect(() => {
    const slug = pendingSelect.current;
    if (!slug || route.kind !== 'map') return;
    const tuple = markers.find((m) => m[0] === slug);
    if (tuple) { pendingSelect.current = ''; selectPin(pinPayload(tuple)); }
  }, [markers, route.kind, selectPin]);

  // The results beside the map: open or put away (kept in this browser), and "Search this area": after the visitor moves the map, the results can be asked to follow
  // where it is looking. The list does not jump by itself as the map moves.
  const [resultsOpen, setResultsOpen] = useState(loadResultsOpen);
  const toggleResults = useCallback((open) => { setResultsOpen(open); try { localStorage.setItem(RESULTS_KEY, open ? '1' : '0'); } catch (e) { /* kept for this visit */ } }, []);
  const [area, setArea] = useState(null); // the box the results are of (south, west, north, east), or null: the whole city
  const [areaOffer, setAreaOffer] = useState(null); // the box the map is looking at after the visitor moved it
  useEffect(() => { setArea(null); setAreaOffer(null); }, [applied, shown, viewMode]);
  // Where the map page's map is looking, kept for when it comes back: from a company's page (the map stays under it) or from the list ("Back to map" makes a new map). It is the camera for the
  // city it was looking at: a map that comes back with another city picked goes to that city instead.
  const lastMapView = useRef(null);
  const onMapMoved = useCallback((view) => {
    setMapView(view);
    if (view.byUser && view.bounds) setAreaOffer(view.bounds);
    if (ui.current.mapBase && Number.isFinite(view.lat) && Number.isFinite(view.lng) && Number.isFinite(view.zoom)) lastMapView.current = { lat: view.lat, lng: view.lng, zoom: view.zoom, city: ui.current.applied.city ?? '' };
  }, []);
  // A place the map was sent to (a company picked from the list) is for that map: it is not asked for again by the map that comes back.
  useEffect(() => { if (!mapBase) setFocus(null); }, [mapBase]);
  const areaRows = useMemo(() => (area ? markers.filter((m) => m[2] >= area.south && m[2] <= area.north && m[3] >= area.west && m[3] <= area.east).map(markerStartup).sort((a, b) => a.name.localeCompare(b.name)) : null), [area, markers]);

  // A company picked from the sheet's list: the pin it has on the map when it has one (the map then goes to it), else just what the list knows.
  const pickFromSheet = (startup) => {
    const tuple = markers.find((m) => m[0] === startup.slug);
    selectPin(tuple ? pinPayload(tuple) : {
      slug: startup.slug, name: startup.name, city: startup.city, sector: startup.sector, sectorGroup: startup.sectorGroup ?? null, verified: true, website: startup.website || '',
      hiring: hiringLabel(startup).state === 'hiring',
    });
  };
  // A company picked in the results column: its mark on the map when it has one (the map goes to it and its preview opens there), else its page: a company
  // known only to a city has no mark to open.
  const pickFromColumn = (startup) => {
    const tuple = markers.find((m) => m[0] === startup.slug);
    if (tuple) selectPin(pinPayload(tuple)); else openStartup(startup);
    showWorkspace();
  };
  // An investor picked in the rows beside the map (or the phone's sheet): its mark when it has one (a verified street address: the map goes to it and its card opens there), else its own page, as for
  // a company known only to its city: a city is not a place to fly to or to hang a card on.
  const pickVc = (pin) => { if (pin.precision === 'EXACT') selectPin(pinPayload(vcTuple(pin))); else openInvestors({ kind: 'investor', slug: pin.slug }); };
  // A company named on a VC's panel: its pin when it has one (the map goes to it), else its page.
  const openCompanyFromVc = (company) => {
    const tuple = markers.find((m) => m[0] === company.slug);
    if (tuple) selectPin(pinPayload(tuple)); else openStartup({ slug: company.slug, name: company.name, city: company.city ?? '', sector: company.sector ?? '', website: company.website || '', verified: true });
  };
  // What picking a row of the top bar's search does: a company is gone to (its pin, else its page), a city, sector, investor or accelerator filters the map.
  const pickFromPalette = (kind, value) => { if (kind === 'company') pickFromColumn(value); else applyFilters(kind === 'search' ? { search: value } : { search: '', [kind]: value }); };
  const openFromPreview = () => { const pin = preview; setPreview(null); openStartup(pin); };
  const reportRoleClosed = (name) => { setEditingMessage(roleClosedMessage(name)); setEditingCompany(name); };
  const previewPanel = (variant) => (preview.kind === 'vc' ? (
    <Lazy><VcPanel
      key={preview.id}
      pin={preview}
      variant={variant}
      saved={savedVcs.isSaved(preview.slug)}
      onToggleSaved={() => savedVcs.toggle(preview.slug)}
      onClose={clearPin}
      onOpenProfile={(slug) => openInvestors({ kind: 'investor', slug })}
      onOpenCompany={openCompanyFromVc}
    /></Lazy>
  ) : (
    <Lazy><StartupPanel
      key={preview.slug}
      pin={preview}
      variant={variant}
      onOpen={openFromPreview}
      onClose={clearPin}
    /></Lazy>
  ));
  // The VCs the map draws, one row each, for the phone's sheet and the list.
  // On the map page each investor at a verified street address is its own logo (a firm known only to its city has none: it is in the rows beside the map). Firms in one building are spread a few
  // paces (mapPins.js spreadVcPins), and every place that names an investor's mark (the map, its card, the rows beside it) says the same spot; the list of VCs (VcList) has them as they are.
  const mapVcPins = useMemo(() => (mapBase ? spreadVcPins(vcData.items) : vcData.items), [vcData.items, mapBase]);
  const vcRows = useMemo(() => vcFirms(mapVcPins), [mapVcPins]);
  const where = placeLabel(splitValues(filters.city));
  const sheetMode = preview ? 'detail' : sheetOpen ? 'open' : 'peek';

  // The header: the three places (Home, Discover, Opportunities) and what is under the avatar (your profile, what you saved). `tabs` are the pages inside Discover
  // (People, Startups, Investors) and inside Opportunities (Jobs, Events). Every page of the app takes them as `chrome`.
  const go = {
    home: goPlace({ kind: 'home' }),
    discover: goPlace({ kind: 'explore' }),
    map: goPlace({ kind: 'map' }),
    opportunities: showJobsPage,
    me: goPlace({ kind: 'me' }),
    saved: goPlace({ kind: 'saved' }),
  };
  const tabs = {
    people: goPlace({ kind: 'discoverPeople' }),
    startups: goPlace({ kind: 'explore' }),
    investors: () => { if (route.kind !== 'investors') { setSelectedStartup(null); openInvestors(); } },
    jobs: showJobsPage,
    events: goPlace({ kind: 'events' }),
  };
  const counts = { jobs: hiringCount, saved: savedCount };
  const menuProps = {
    onShowLists: showLists,
    onShowPeople: peopleOn ? openPeople : undefined,
    onShowNews: showNews,
    newsVisible,
    onToggleNews: toggleNews,
    onShowWaitlist: () => setShowWaitlist(true),
    onShowUnverified: () => setShowUnverified(true),
    unverifiedCount,
    onShowAbout: () => setShowAbout(true),
    onShowPrivacy: () => setShowPrivacy(true),
    onShowFeedback: () => setShowFeedback(true),
    directoryUrl: DIRECTORY_URL,
  };

  // The dialogs the menu and the header open, which are over any page of the app, not only the map.
  const sharedDialogs = (
    <>
      {showSubmitForm && <Lazy><SubmitStartupForm onClose={() => setShowSubmitForm(false)} /></Lazy>}
      {showUnverified && <Lazy><UnverifiedList filters={applied} onClose={() => setShowUnverified(false)} /></Lazy>}
      {showAbout && <Lazy><AboutSources onClose={() => setShowAbout(false)} /></Lazy>}
      {showPrivacy && <Lazy><PrivacyPolicy onClose={() => setShowPrivacy(false)} /></Lazy>}
      {showFeedback && <Lazy><FeedbackForm onClose={() => setShowFeedback(false)} /></Lazy>}
      {showWaitlist && <Lazy><WaitlistForm onClose={() => setShowWaitlist(false)} /></Lazy>}
    </>
  );

  // The header and its menu, for every page of the app: the places, the tabs inside them, the counts beside them and everything else. A page that has an action
  // of its own (add a company, suggest a role) draws it itself.
  const chrome = { go, tabs, counts, menu: menuProps, onAdd: () => setShowSubmitForm(true) };

  // The community's pages: Home, the profile pages, what was saved, Opportunities and the moderators' page. Each draws the header itself.
  const community = {
    home: () => <HomeFeed chrome={chrome} />,
    discoverPeople: () => <DiscoverPeople chrome={chrome} />,
    jobs: () => <JobsBoard chrome={chrome} />,
    events: () => <EventsBoard chrome={chrome} />,
    saved: () => <SavedPage chrome={chrome} />,
    me: () => <ProfileEditor chrome={chrome} onViewPublic={(id) => goTo({ kind: 'member', slug: id })} />,
    member: () => <MemberProfile id={route.slug} chrome={chrome} onEdit={() => goTo({ kind: 'me' })} />,
    moderation: () => <ModerationPage chrome={chrome} />,
  };
  if (community[route.kind]) {
    return (
      <>
        <Lazy fallback={loading('the page')} key={route.kind === 'member' ? `member-${route.slug}` : route.kind}>{community[route.kind]()}</Lazy>
        {sharedDialogs}
      </>
    );
  }

  if (route.kind === 'news') {
    return (
      <>
        <Lazy fallback={loading('news')}><NewsPage onClose={leave} chrome={chrome} /></Lazy>
        {sharedDialogs}
      </>
    );
  }

  if (route.kind === 'people' && peopleOn) {
    return (
      <>
        <Lazy fallback={loading('people')}><PeopleView onClose={leave} chrome={chrome} onOpenCompany={(company) => openStartup(company)} onOpenInternal={openInternal} /></Lazy>
        {sharedDialogs}
      </>
    );
  }

  if (showInvestors) {
    return (
      <>
        <Lazy fallback={loading('investors')}>
          <InvestorsView
            initialRoute={investorsStart}
            fromLink={investorsFromLink}
            onClose={() => setRoute({ kind: 'explore' })}
            onOpenCompany={(company) => openStartup(company)}
            chrome={chrome}
          />
        </Lazy>
        {sharedDialogs}
      </>
    );
  }

  // The collections are a page of their own, under the header; one that is picked opens as a list of its companies.
  if (showCuratedLists) {
    return (
      <>
        <Lazy fallback={loading('collections')}><CuratedLists currentFilters={filters} onApply={openList} chrome={chrome} /></Lazy>
        {sharedDialogs}
      </>
    );
  }

  const listBody = shown === 'vcs' ? (
    <VcList
      pins={vcData.items}
      unplaced={vcData.unplaced}
      where={where}
      onOpen={(slug) => openInvestors({ kind: 'investor', slug })}
      onOpenDirectory={() => openInvestors()}
    />
  ) : (
    <ListView
      filters={applied}
      sectorColors={sectorColors}
      onSelectStartup={openStartup}
      selectedName={selectedStartup?.name}
      trackedNames={tracked}
      scope={scopeText(applied)}
      onClearScope={() => setFilters({ ...filters, precision: '', state: '', city: filters.precision ? '' : filters.city })}
      chips={galleryChips}
      meta={meta}
      onFiltersChange={setFilters}
    />
  );

  // The open mark's compact preview (a wide screen: beside its mark, MapView draws it there) and, on a phone, the panel in the bottom sheet.
  const wideMap = viewMode === 'map' && desktop;
  const isMapPage = mapBase;
  // Discover's startups are a gallery, and the gallery is the map's other view: the same filters, the same startups. (The map's own page is the atlas; an address
  // of the older Discover map, ?view=map, is still drawn as it was.)
  const galleryPage = !isMapPage && viewMode === 'list';
  const showMap = () => { setViewMode('map'); goTo({ kind: 'map' }); };
  // "View list": Discover's list of exactly what the map is showing (the same city, sector, type, stage and search). "Back to map" there returns to this map with the same filters (they are one
  // state, and the map's own address carries them).
  const mapListHref = appUrl({ kind: 'explore' }, { filters: { ...applied, onMap: 'yes' }, viewMode: 'list', entity: shown });
  const viewList = () => { setFilters((now) => ({ ...now, onMap: 'yes' })); setViewMode('list'); goTo({ kind: 'explore' }); };
  // The map page ("Startup atlas") on a wide screen: the directory panel beside the map, always there, and the heading, the selects and the counts in it. On a phone
  // the map comes first with the same bar as before and the directory one tap away in the sheet.
  const atlasWide = isMapPage && wideMap;
  // National: no city is picked and the map has not been zoomed in (the badge over the map says "National overview" then, and the city's figure once one is picked).
  const national = splitValues(filters.city).length === 0 && (mapView?.zoom ?? 0) <= ATLAS_ZOOM;
  // The map page's list sits beside the map until it is put away, and stays put away until it is asked for again (this browser).
  const listOpen = atlasWide && resultsOpen;
  const filterCount = Object.entries(filters).filter(([key, value]) => value && !['search', 'city', 'sector', 'onMap'].includes(key)).length; // (the stage is under "More filters" now, so it counts there)
  const onCount = Object.entries(filters).filter(([key, value]) => value && !['search', 'onMap'].includes(key)).length; // every filter in use: what the pill says with the list away
  const previewCard = wideMap && preview ? (
    <Lazy><PreviewCard
      key={preview.id ?? preview.slug}
      pin={preview}
      full={isMapPage}
      onOpen={() => (preview.kind === 'vc' ? (clearPin(), openInvestors({ kind: 'investor', slug: preview.slug })) : openFromPreview())}
      onClose={clearPin}
    /></Lazy>
  ) : null;

  return (
    <div id="app" className={['xp', isMapPage && 'xp-mappage xp-atlas xp-mono', galleryPage && 'xp-gallery', activeList && 'has-list-banner', filtersOpen && 'panel-open', atlasWide && 'results-on'].filter(Boolean).join(' ')}>
      <SiteHeader active={isMapPage ? 'map' : 'discover'} go={go} counts={counts} onAdd={chrome.onAdd} addLabel="Add company" menu={menuProps} rail={isMapPage} mark={isMapPage}
        extra={isMapPage && <Lazy><MapSearch onPick={pickFromPalette} /><MapStats companies={summary?.count} investors={vcOn ? vcRows.length : 0} entity={shown} /></Lazy>} />
      {!isMapPage && <SectionTabs label="Discover" tabs={DISCOVER_TABS} active="startups" go={tabs} className="st-page" />}

      {!isMapPage && !galleryPage && <ExploreHero filters={filters} onApplyFilters={applyFilters} entity={shown} />}

      {galleryPage && (
        <>
          <Lazy fallback={<GalleryWait />}>
            <GalleryPage
              onView={(id) => { if (id === 'map') showMap(); }}
              fromMap={filters.onMap === 'yes'}
              filters={filters}
              onFilterChange={applyFilters}
              cities={cityOptions}
              sectors={sectorOptions}
              subsectors={subsectorOptions}
              stages={meta.stages}
              entity={shown}
              onEntityChange={setShown}
              filtersOpen={filtersOpen}
              onToggleFilters={() => setFiltersOpen((open) => !open)}
              filtersRef={filtersButton}
              onClear={() => { setFilters(EMPTY_FILTERS); setShown('all'); }}
              banner={activeList ? <ListBanner list={activeList} count={summary?.count ?? null} url={new URL(appPath(route), window.location.origin).href} onAllLists={showLists} /> : null}
            >
              <Lazy fallback={<ListSkeleton />}>{listBody}</Lazy>
            </GalleryPage>
          </Lazy>
          <FilterPanel
            filters={filters}
            onChange={setFilters}
            onReset={() => setFilters(EMPTY_FILTERS)}
            meta={meta}
            sectorOptions={sectorOptions}
            inBar={['city', 'sector']}
            resultCount={resultCount}
            summary={summary}
            open={filtersOpen}
            onOpenChange={setFiltersOpen}
            toggleRef={filtersButton}
          />
        </>
      )}

      {!galleryPage && (
      <div className="xw" ref={workspace}>
        {isMapPage ? (wideMap ? null : (
          <MapToolbar
            filters={filters}
            onFilterChange={applyFilters}
            cities={mapCityOptions}
            sectors={sectorOptions}
            subsectors={subsectorOptions}
            companies={summary?.count}
            vcs={vcOn ? vcRows.length : 0}
            entity={shown}
            onEntityChange={setShown}
            filtersOpen={filtersOpen}
            onToggleFilters={() => setFiltersOpen((open) => !open)}
            filtersRef={filtersButton}
            listHref={mapListHref}
            onList={viewList}
          />
        )) : (
          <ExploreToolbar
            filters={filters}
            onFilterChange={applyFilters}
            cities={cityOptions}
            total={stats?.count}
            filtersOpen={filtersOpen}
            onToggleFilters={() => setFiltersOpen((open) => !open)}
            filtersRef={filtersButton}
            viewMode={viewMode}
            onSetViewMode={setViewMode}
            entity={shown}
            onEntityChange={setShown}
            vcOptions={vcOptions}
          />
        )}

        {activeList && (
          <ListBanner
            list={activeList}
            count={summary?.count ?? null}
            url={new URL(appPath(route), window.location.origin).href}
            onAllLists={showLists}
          />
        )}

        <div className="xb" data-view={viewMode} data-results={listOpen ? 'open' : undefined}>
          {wideMap && (!isMapPage || listOpen) && (
            <ResultsColumn
              variant={isMapPage ? 'atlas' : 'explore'}
              atlas={isMapPage ? {
                filters,
                onFilterChange: applyFilters,
                sectors: sectorOptions,
                subsectors: subsectorOptions,
                onEntityChange: setShown,
                filtersOpen,
                onToggleFilters: () => setFiltersOpen((open) => !open),
                filtersRef: filtersButton,
                filterCount,
                listHref: mapListHref,
                onList: viewList,
                cities: mapCityOptions,
              } : null}
              search={filters.search}
              onSearch={(search) => applyFilters({ search })}
              onCollapse={() => toggleResults(false)}
              area={area}
              areaRows={areaRows}
              onClearArea={() => setArea(null)}
              where={where}
              entity={shown}
              filters={applied}
              selected={preview}
              onPick={pickFromColumn}
              onPickVc={(pin) => { pickVc(pin); showWorkspace(); }}
              vcFirms={vcOn ? vcRows : []}
              isTracked={isTracked}
              onToggleTracked={toggleTracked}
              isSavedVc={savedVcs.isSaved}
              onToggleVc={savedVcs.toggle}
              chips={chips}
              onViewAll={() => setViewMode('list')}
              onShowCollections={showLists}
              onClearFilters={() => setFilters({ ...EMPTY_FILTERS, city: filters.city })}
            />
          )}

          <main className="xm" data-view={viewMode} data-sheet={sheetMode} data-card={desktop && viewMode === 'map' && preview ? '' : undefined} data-shown={shown}>
            <Lazy fallback={viewMode === 'map' ? <MapPlaceholder /> : <ListSkeleton />}>
              {viewMode === 'map' ? (
                <MapView
                  markers={markers}
                  areas={areas}
                  onSelectStartup={openStartup}
                  onSelectPin={selectPin}
                  onClearPin={clearPin}
                  onViewArea={viewArea}
                  selectedName={preview?.name ?? selectedStartup?.name}
                  trackedNames={tracked}
                  vcPins={mapVcPins}
                  showVcs={vcOn}
                  institutionPins={institutionPins}
                  showCompanies={shown !== 'vcs'}
                  showInstitutions={layers.institutions}
                  scope={applied.city}
                  focus={focus}
                  onViewChange={onMapMoved}
                  onOpenInternal={openInternal}
                  onReportRoleClosed={reportRoleClosed}
                  previewAt={wideMap && preview && Number.isFinite(preview.lat) && Number.isFinite(preview.lng) ? { lat: preview.lat, lng: preview.lng } : null}
                  previewCard={previewCard}
                  previewKey={preview ? String(preview.id ?? preview.slug) : ''}
                  atlas={isMapPage}
                  restoreView={isMapPage && lastMapView.current && lastMapView.current.city === (applied.city ?? '') ? lastMapView.current : null}
                  nationalMarkers={nationalPins ?? markers}
                  onPickCity={(city) => applyFilters({ city })}
                  onShowAustralia={showAustralia}
                />
              ) : listBody}
            </Lazy>

            {viewMode === 'map' && !desktop && chips && <div className="chips-float">{chips}</div>}
            {atlasWide && (
              <Lazy><ListToggle open={listOpen} onToggle={toggleResults} filtersOpen={filtersOpen} filterCount={onCount} onToggleFilters={() => setFiltersOpen((open) => !open)} filtersRef={filtersButton} /></Lazy>
            )}
            {listOpen && (mapView?.zoom ?? Infinity) > ATLAS_ZOOM && areaOffer && !area && <button type="button" className="xr-area" onClick={() => { setArea(areaOffer); setAreaOffer(null); }}>Search this area</button>}
            {isMapPage && viewMode === 'map' && (
              <Lazy><AtlasOverlay filters={filters} onFilterChange={applyFilters} cities={mapCityOptions} national={national} pinned={shown === 'vcs' ? undefined : markers.length} /></Lazy>
            )}
            {viewMode === 'map' && shown === 'vcs' && vcData.ready && vcData.items.length === 0 && (
              <p className="xm-empty" role="status">No venture capital firm with a city on file matches{vcData.unplaced > 0 ? `. ${vcData.unplaced} more match but have no city we can place.` : '.'}</p>
            )}

            {viewMode === 'map' && (splitValues(filters.city).length > 0 || (mapView?.zoom ?? 0) > ALL_AUSTRALIA_ZOOM) && <AllAustralia onClick={showAustralia} atlas={isMapPage} />}

            {viewMode === 'map' && !desktop && (
              <ResultsSheet
                filters={applied}
                count={resultCount}
                where={placeLabel(splitValues(filters.city))}
                open={sheetOpen}
                onOpenChange={(open) => { setSheetOpen(open); if (open) showWorkspace(); }}
                selectedName={preview?.name}
                onPick={pickFromSheet}
                detail={preview ? previewPanel('sheet') : null}
                entity={shown}
                vcFirms={vcRows}
                onPickVc={pickVc}
                isTracked={isTracked}
                onToggleTracked={toggleTracked}
                isSavedVc={savedVcs.isSaved}
                onToggleVc={savedVcs.toggle}
              />
            )}

            {newsReady && <Lazy><NewsTicker visible={newsVisible} onClose={toggleNews} /></Lazy>}
          </main>

          <FilterPanel
            filters={filters}
            onChange={setFilters}
            onReset={() => setFilters(EMPTY_FILTERS)}
            meta={meta}
            sectorOptions={sectorOptions}
            inBar={isMapPage && !(atlasWide && !listOpen) ? ['city', 'sector'] : []}
            resultCount={resultCount}
            summary={summary}
            open={filtersOpen}
            onOpenChange={setFiltersOpen}
            toggleRef={filtersButton}
            mapTools={viewMode === 'map' ? (
              <>
                <MapLayers
                  institutionCount={institutionPins.length}
                  showInstitutions={layers.institutions}
                  onToggleInstitutions={() => toggleLayer('institutions')}
                />
                <MapKey showInstitutions={institutionPins.length > 0} places={!isMapPage} />
              </>
            ) : null}
          />
        </div>
      </div>
      )}

      {sharedDialogs}
      {editingCompany && <Lazy><SuggestEditForm company={editingCompany} initialMessage={editingMessage} onClose={() => { setEditingCompany(null); setEditingMessage(''); }} /></Lazy>}
      {selectedStartup && (
        <Lazy>
          <StartupDetailPanel
            startup={selectedStartup}
            isTracked={isTracked}
            onToggleTracked={toggleTracked}
            onSuggestEdit={(name, message = '') => { setEditingMessage(message); setEditingCompany(name); }}
            onSelectPerson={openPerson}
            onOpenInvestor={(slug) => openInvestors({ kind: 'investor', slug })}
            onClose={leave}
          />
        </Lazy>
      )}
      {selectedPersonName && (
        <Lazy>
          <PersonProfile
            person={getPersonProfile(selectedPersonName, personCompanies)}
            onClose={() => setSelectedPersonName(null)}
          />
        </Lazy>
      )}
      {missing?.kind === 'startup' && (
        <PageNotFound title="This company is not in the directory." onClose={leave}>
          The link may be mistyped, or the company may not have been added yet. You can add it with Submit startup.
        </PageNotFound>
      )}
      {missing?.kind === 'list' && (
        <PageNotFound title="This list does not exist." onClose={leave}>
          The link may be mistyped. The lists we have are under Lists.
        </PageNotFound>
      )}
    </div>
  );
}
