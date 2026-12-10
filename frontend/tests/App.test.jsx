import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, within, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('../src/api.js', () => ({
  fetchStartupPage: vi.fn(),
  exportUrl: vi.fn(() => '/api/startups/export.csv'),
  fetchSummary: vi.fn(),
  fetchMarkers: vi.fn(),
  fetchInstitutionPins: vi.fn(),
  fetchInvestorPins: vi.fn(),
  fetchInvestorMeta: vi.fn(),
  fetchInvestor: vi.fn(),
  fetchInvestors: vi.fn(),
  fetchStartup: vi.fn(),
  fetchStartupsByName: vi.fn(),
  fetchPerson: vi.fn(),
  fetchSuggestions: vi.fn(),
  fetchMeta: vi.fn(),
  fetchNews: vi.fn(),
  fetchNewsFeed: vi.fn(),
  submitStartup: vi.fn(),
  DIRECTORY_URL: '/directory',
}));

vi.mock('../src/components/MapView.jsx', () => ({
  default: ({ markers, areas = [], onSelectStartup, onSelectPin, onClearPin, onViewArea, institutionPins = [], showCompanies, showInstitutions, showVcs, vcPins = [], scope, focus, selectedName, onViewChange, onOpenInternal, onReportRoleClosed, previewAt, previewCard, restoreView }) => (
    <div
      data-testid="map-view"
      data-count={markers.length}
      data-vcs={vcPins.length}
      data-vc-points={JSON.stringify(vcPins.map((p) => [p.id, p.lat, p.lng]))}
      data-show-vcs={String(showVcs)}
      data-areas={areas.map((a) => `${a.label}:${a.count}`).join(',')}
      data-scope={scope}
      data-focus={focus ? JSON.stringify(focus) : ''}
      data-selected={selectedName ?? ''}
      data-institutions={institutionPins.length}
      data-show-companies={String(showCompanies)}
      data-show-institutions={String(showInstitutions)}
      data-preview-at={previewAt ? JSON.stringify(previewAt) : ''}
      data-restore={restoreView ? JSON.stringify(restoreView) : ''}
    >
      <button onClick={() => onOpenInternal('/investors/blackbird')}>trigger-open-firm</button>
      <button onClick={() => onReportRoleClosed('Canva')}>trigger-report-role-closed</button>
      <button onClick={() => onSelectStartup({ slug: 'canva', name: 'Canva', sector: 'AI', hiring: true })}>trigger-select</button>
      <button onClick={() => onSelectStartup({ name: 'Bare Co', sector: 'AI' })}>trigger-select-bare</button>
      <button onClick={() => onSelectPin({ slug: 'canva', name: 'Canva', city: 'Sydney', sector: 'AI', lat: -33.8, lng: 151.2, hiring: true, website: 'https://canva.com', location: { quality: 'Verified office' } })}>trigger-pin</button>
      <button onClick={() => onSelectPin({ slug: 'zeller', name: 'Zeller', city: 'Melbourne', sector: 'Fintech', lat: -37.8, lng: 144.9, hiring: false, website: 'https://zeller.com', location: { quality: 'City-level' } })}>trigger-pin-quiet</button>
      <button onClick={() => onSelectPin({ kind: 'vc', slug: 'oif', id: 'oif@Sydney', name: 'OIF Ventures', city: 'Sydney', lat: -33.87, lng: 151.21, website: 'https://oif.vc', location: { precision: 'CITY', place: 'Sydney, NSW', quality: 'City-level: its headquarters city, no address on file' } })}>trigger-vc-pin</button>
      <button onClick={() => onClearPin()}>trigger-clear-pin</button>
      <button onClick={() => onViewChange({ lat: -33.8, lng: 151.2, zoom: 9 })}>trigger-move</button>
      <button onClick={() => onViewArea({ kind: 'CITY', label: 'Sydney', city: 'Sydney', state: 'NSW', count: 3 })}>trigger-view-area</button>
      <button onClick={() => onViewArea({ kind: 'STATE', label: 'Victoria', city: null, state: 'VIC', count: 2 })}>trigger-view-state</button>
      {previewAt && previewCard && <div data-testid="preview-slot">{previewCard}</div>}
    </div>
  ),
}));

vi.mock('../src/components/StartupDetailPanel.jsx', () => ({
  default: ({ startup, onSuggestEdit, onSelectPerson, onOpenInvestor, onClose }) => (
    <div data-testid="startup-detail-panel" data-partial={String(Boolean(startup.partial))}>
      <span>{startup.name}</span>
      {startup.founders && <span data-testid="founders">{startup.founders.join(',')}</span>}
      <button onClick={() => onSuggestEdit(startup.name)}>trigger-suggest-edit</button>
      <button onClick={() => onSelectPerson('Melanie Perkins')}>trigger-person</button>
      <button onClick={() => onOpenInvestor('blackbird')}>trigger-open-investor</button>
      <button onClick={onClose}>trigger-detail-close</button>
    </div>
  ),
}));

vi.mock('../src/components/network/JobsBoard.jsx', () => ({
  default: ({ chrome }) => (
    <div data-testid="jobs-view" data-hiring={chrome?.counts?.jobs}>
      <button onClick={() => chrome.go.discover()}>trigger-jobs-close</button>
    </div>
  ),
}));

vi.mock('../src/components/investors/InvestorsView.jsx', () => ({
  default: ({ initialRoute, fromLink, onClose, onOpenCompany, chrome }) => (
    <div data-testid="investors-view" data-route={JSON.stringify(initialRoute)} data-from-link={String(Boolean(fromLink))} data-hiring={chrome?.counts?.jobs}>
      <button onClick={onClose}>trigger-investors-close</button>
      <button onClick={() => chrome.tabs.jobs()}>trigger-investors-jobs</button>
      <button onClick={() => chrome.menu.onShowAbout()}>trigger-investors-about</button>
      <button onClick={() => chrome.menu.onShowPrivacy()}>trigger-investors-privacy</button>
      <button onClick={() => chrome.menu.onShowFeedback()}>trigger-investors-feedback</button>
      <button onClick={() => chrome.menu.onShowWaitlist()}>trigger-investors-waitlist</button>
      <button onClick={() => chrome.go.saved()}>trigger-investors-tracked</button>
      <button onClick={() => chrome.menu.onShowLists()}>trigger-investors-lists</button>
      <button onClick={() => onOpenCompany({ slug: 'canva', name: 'Canva', sector: 'AI' })}>trigger-investors-company</button>
    </div>
  ),
}));

vi.mock('../src/components/people/PeopleView.jsx', () => ({
  default: ({ chrome, onOpenCompany, onOpenInternal }) => (
    <div data-testid="people-view">
      <button onClick={() => chrome.go.discover()}>trigger-people-close</button>
      <button onClick={() => onOpenCompany({ slug: 'canva', name: 'Canva', sector: 'AI' })}>trigger-people-company</button>
      <button onClick={() => onOpenInternal('/investors/blackbird')}>trigger-people-investor</button>
    </div>
  ),
}));

vi.mock('../src/components/CuratedLists.jsx', () => ({
  default: ({ currentFilters, onApply, chrome }) => (
    <div data-testid="curated-lists" data-current={JSON.stringify(currentFilters)}>
      <button onClick={() => onApply({ id: 'au-fintech', name: 'Australian Fintech Startups', description: 'Fintech.', filters: { sector: 'Fintech' } })}>trigger-apply-list</button>
      <button onClick={() => chrome.go.discover()}>trigger-curated-close</button>
    </div>
  ),
}));

vi.mock('../src/components/network/HomeFeed.jsx', () => ({ default: ({ chrome }) => (<div data-testid="home-view"><button onClick={() => chrome.go.discover()}>trigger-home-discover</button></div>) }));
vi.mock('../src/components/network/DiscoverPeople.jsx', () => ({ default: ({ chrome }) => (<div data-testid="discover-people-view"><button onClick={() => chrome.tabs.startups()}>trigger-people-startups</button></div>) }));
vi.mock('../src/components/network/EventsBoard.jsx', () => ({ default: ({ chrome }) => (<div data-testid="events-view"><button onClick={() => chrome.tabs.jobs()}>trigger-events-jobs</button></div>) }));
vi.mock('../src/components/network/SavedPage.jsx', () => ({ default: () => <div data-testid="saved-view" /> }));
vi.mock('../src/components/network/MemberProfile.jsx', () => ({ default: ({ id }) => <div data-testid="member-view" data-id={id} /> }));
vi.mock('../src/components/network/ProfileEditor.jsx', () => ({ default: () => <div data-testid="me-view" /> }));
vi.mock('../src/components/network/ModerationPage.jsx', () => ({ default: () => <div data-testid="moderation-view" /> }));

import {
  fetchStartupPage, fetchSummary, fetchMarkers, fetchInstitutionPins, fetchInvestorPins, fetchInvestorMeta, fetchInvestor, fetchInvestors, fetchStartup, fetchStartupsByName, fetchPerson, fetchSuggestions, fetchMeta, fetchNews, fetchNewsFeed,
} from '../src/api.js';
import App from '../src/App.jsx';

const meta = {
  sectors: ['Fintech', 'AI'],
  sectorGroups: [{ value: 'AI & Data', count: 3 }, { value: 'Fintech', count: 4 }], // the display sectors every sector menu offers
  cities: ['Sydney'],
  investors: ['Blackbird'],
  stages: ['Seed'],
};

const EMPTY = { search: '', sector: '', city: '', investor: '', stage: '', hiring: '', taskGate: '', events: '', precision: '', state: '', remote: '', tech: '', team: '', cohort: '', fresh: '', maturity: '', onMap: '' };
const card = (name, overrides = {}) => ({
  name, slug: name.toLowerCase().replace(/\s+/g, '-'), sector: 'AI', sectorFull: 'AI', city: 'Sydney', stage: 'Seed', hiring: true, verified: true, ...overrides,
});
const pin = (slug, name) => [slug, name, -33.8, 151.2, 'AI', 'Sydney', 1, ''];
const summaryOf = (overrides = {}) => ({
  count: 2, pinned: 2, unverified: 0, hiring: 2, taskGated: 0, cities: 1,
  topCities: [], notable: { total: 0, items: [] }, vouched: { total: 0, items: [] }, ...overrides,
});
const page = (results) => ({ total: 2, count: results.length, results, offset: 0, limit: 48, hasMore: false });

async function openFilters() {
  await userEvent.click(screen.getByRole('button', { name: /^Filters/ }));
}

// The layers, the basemap and the key are in the filter panel's Map tab.
async function openMapTab() {
  await openFilters();
  await userEvent.click(screen.getByRole('tab', { name: 'Map' }));
}

// A phone: the query for a wide screen does not match, so the company's card is in the bottom sheet.
const phone = () => vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} })));

// A value of a filter of several (Sector, City): open the box and tick it.
async function tick(label, name) {
  const group = screen.getByRole('group', { name: label });
  await userEvent.click(group.querySelector('summary'));
  await userEvent.click(within(group).getByRole('checkbox', { name }));
}

// A place of the header (the bar along the bottom of a phone repeats them, so ask the header's own navigation).
const place = (name) => within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', { name });

async function openMenu() {
  await userEvent.click(screen.getByLabelText('Menu'));
  // The mobile menu repeats some nav-center labels (Lists, News) verbatim for
  // small screens; jsdom doesn't apply the CSS that hides one or the other by
  // viewport, so scope queries to the open panel to disambiguate.
  return within(document.querySelector('.hdr-menu-panel'));
}

describe('App', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.history.replaceState(null, '', '/discover?view=map'); // the app writes its page and filters in the address: each test starts on Discover, on the map
    localStorage.clear();
    fetchMeta.mockResolvedValue(meta);
    fetchSummary.mockResolvedValue(summaryOf());
    fetchMarkers.mockResolvedValue({ total: 2, count: 2, pinned: 2, items: [pin('canva', 'Canva'), pin('zeller', 'Zeller')] });
    fetchInstitutionPins.mockResolvedValue({ count: 0, items: [] });
    fetchInvestorPins.mockResolvedValue({ total: 0, count: 0, pinned: 0, unplaced: 0, items: [] });
    fetchInvestorMeta.mockResolvedValue({ sectors: [], stages: [] });
    fetchInvestors.mockResolvedValue({ results: [] });
    fetchStartupPage.mockResolvedValue(page([card('Canva'), card('Zeller')]));
    fetchStartup.mockImplementation(async (slug) => ({ slug, name: 'Canva', sector: 'AI', founders: ['Melanie Perkins'], investors: ['Blackbird'] }));
    fetchStartupsByName.mockResolvedValue({ results: [] });
    fetchPerson.mockResolvedValue({ name: 'Melanie Perkins', companies: [] });
    fetchSuggestions.mockResolvedValue({ companies: [], people: [], investors: [], industries: [], locations: [] });
    fetchNews.mockResolvedValue({ source: 'stored', deals: [] });
    fetchNewsFeed.mockResolvedValue({ lead: null, results: [], hasMore: false, nextOffset: null, count: 0, older_count: 0, last_checked_at: null, stale: true, sources: [], topic_list: [] });
  });

  describe('what it asks the server for', () => {
    it('loads the filter options, the whole directory\'s counts, this view\'s counts and the map\'s pins on mount, and never the whole list', async () => {
      render(<App />);
      await waitFor(() => expect(fetchMeta).toHaveBeenCalledTimes(1));
      await waitFor(() => expect(fetchMarkers).toHaveBeenCalled());
      expect(fetchSummary).toHaveBeenCalledWith({}, expect.objectContaining({ onSnapshot: expect.any(Function) }));
      expect(fetchSummary).toHaveBeenCalledWith(EMPTY, expect.objectContaining({ signal: expect.any(AbortSignal) }));
      expect(fetchMarkers).toHaveBeenCalledWith(EMPTY, expect.objectContaining({ signal: expect.any(AbortSignal) }));
      await waitFor(() => expect(fetchStartupPage).toHaveBeenCalled());
      for (const [, options] of fetchStartupPage.mock.calls) expect(options).toMatchObject({ offset: 0, limit: expect.any(Number) }); // one page for the results beside the map, never the whole list
    });

    it('draws the map from the pins, and tells it which city it is on', async () => {
      render(<App />);
      await waitFor(() => expect(screen.getByTestId('map-view').dataset.count).toBe('2'));
      expect(screen.getByTestId('map-view').dataset.scope).toBe('');
    });

    it('asks for fresh counts and pins once typing in the search box pauses, not for every letter', async () => {
      render(<App />);
      await waitFor(() => expect(fetchMarkers).toHaveBeenCalledWith(EMPTY, expect.anything()));
      fetchMarkers.mockClear();

      await userEvent.type(screen.getByLabelText(/Search startups/), 'abc');
      await waitFor(() => expect(fetchMarkers).toHaveBeenLastCalledWith({ ...EMPTY, search: 'abc' }, expect.anything()));
      expect(fetchMarkers.mock.calls.map(([f]) => f.search)).not.toContain('a');
      expect(fetchMarkers.mock.calls.map(([f]) => f.search)).not.toContain('ab');
    });

    it('applies a dropdown filter at once', async () => {
      render(<App />);
      await waitFor(() => expect(fetchMarkers).toHaveBeenCalled());
      await openFilters();
      await tick('Sector', 'Fintech');
      await waitFor(() => expect(fetchMarkers).toHaveBeenLastCalledWith({ ...EMPTY, sector: 'Fintech' }, expect.anything()));
      expect(fetchSummary).toHaveBeenLastCalledWith({ ...EMPTY, sector: 'Fintech' }, expect.anything());
    });

    it('resets filters back to empty when Clear all is clicked', async () => {
      render(<App />);
      await waitFor(() => expect(fetchMarkers).toHaveBeenCalled());

      await userEvent.type(screen.getByLabelText(/Search startups/), 'x');
      await waitFor(() => expect(fetchMarkers).toHaveBeenLastCalledWith(expect.objectContaining({ search: 'x' }), expect.anything()));

      await openFilters();
      await userEvent.click(screen.getByText('Clear all'));
      await waitFor(() => expect(fetchMarkers).toHaveBeenLastCalledWith(EMPTY, expect.anything()));
    });

    it('asks for pins only while the map is showing, and for the list only while the list is', async () => {
      render(<App />);
      await waitFor(() => expect(fetchMarkers).toHaveBeenCalledTimes(1));

      await userEvent.click(screen.getByRole('button', { name: 'Gallery' }));
      await waitFor(() => expect(fetchStartupPage).toHaveBeenCalled());
      fetchMarkers.mockClear();
      await userEvent.type(await screen.findByLabelText(/Search startups/), 'z');
      await waitFor(() => expect(fetchStartupPage).toHaveBeenLastCalledWith({ ...EMPTY, search: 'z' }, expect.objectContaining({ offset: 0 })));
      expect(fetchMarkers).not.toHaveBeenCalled();

      await userEvent.click(screen.getByRole('button', { name: 'Map' }));
      // (the map page asks for the companies the map shows: the curated list leaves some off it)
      await waitFor(() => expect(fetchMarkers).toHaveBeenCalledWith({ ...EMPTY, search: 'z', onMap: 'yes' }, expect.anything()));
    });

    it('seeds filters from the URL query string on load and fetches with them applied', async () => {
      window.history.pushState({}, '', '/discover?sector=Fintech&city=Sydney&view=map');
      render(<App />);
      await waitFor(() => expect(fetchMarkers).toHaveBeenCalledWith({ ...EMPTY, sector: 'Fintech', city: 'Sydney' }, expect.anything()));
      window.history.pushState({}, '', '/');
    });

    it('reads a city written in lower case in the address (/map?city=melbourne) as the city, so the link in the brief works', async () => {
      window.history.pushState({}, '', '/map?city=melbourne');
      render(<App />);
      await waitFor(() => expect(fetchMarkers).toHaveBeenCalledWith({ ...EMPTY, city: 'Melbourne', onMap: 'yes' }, expect.anything()));
      window.history.pushState({}, '', '/');
    });

    it('asks only for companies from Companies, and for spaces from Spaces, and writes it in the address (the type is not written twice)', async () => {
      window.history.pushState({}, '', '/map?city=perth&show=companies');
      render(<App />);
      await waitFor(() => expect(fetchMarkers).toHaveBeenCalledWith({ ...EMPTY, city: 'Perth', orgType: 'company', onMap: 'yes' }, expect.anything()));
      await waitFor(() => expect(window.location.search).toBe('?city=Perth&show=companies'));
      await userEvent.selectOptions(await screen.findByRole('combobox', { name: 'What kind of organisation' }), 'spaces'); // (the map page's type select: the layer the map shows)
      await waitFor(() => expect(fetchMarkers).toHaveBeenCalledWith({ ...EMPTY, city: 'Perth', orgType: 'space', onMap: 'yes' }, expect.anything()));
      // (the map page's national view counts its badges from the pins of every city under the same filters, so those are asked for too, with no city)
      await waitFor(() => expect(fetchMarkers).toHaveBeenCalledWith({ ...EMPTY, orgType: 'space', onMap: 'yes' }, expect.anything()));
      await waitFor(() => expect(window.location.search).toBe('?city=Perth&show=spaces'));
      window.history.pushState({}, '', '/');
    });

    it('applying a curated list replaces the active filters (not merging with whatever was set) and shows it as a list', async () => {
      render(<App />);
      await userEvent.type(screen.getByLabelText(/Search startups/), 'x');
      await waitFor(() => expect(fetchMarkers).toHaveBeenLastCalledWith(expect.objectContaining({ search: 'x' }), expect.anything()));

      const menu = await openMenu();
      await userEvent.click(menu.getByText('Collections'));
      await userEvent.click(screen.getByText('trigger-apply-list'));

      expect(screen.queryByTestId('curated-lists')).not.toBeInTheDocument();
      await waitFor(() => expect(fetchStartupPage).toHaveBeenLastCalledWith({ ...EMPTY, sector: 'Fintech' }, expect.objectContaining({ offset: 0 })));
      expect(screen.queryByTestId('map-view')).not.toBeInTheDocument();
      expect(window.location.pathname).toBe('/lists/au-fintech'); // the list has an address of its own
    });

    it('falls back to an empty map and zero counts if the server cannot be reached', async () => {
      fetchMarkers.mockRejectedValue(new Error('network error'));
      fetchSummary.mockRejectedValue(new Error('network error'));
      render(<App />);
      await waitFor(() => expect(screen.getByTestId('map-view').dataset.count).toBe('0'));
      expect(place('Opportunities')).toHaveAttribute('href', '/jobs');
    });
  });

  describe('companies known only to a city or a state', () => {
    const groups = [{ kind: 'CITY', label: 'Sydney', city: 'Sydney', state: 'NSW', lat: -33.87, lng: 151.21, count: 3, sample: [] }];

    it('hands the map the groups the server sent with the pins, and none when the server sends none', async () => {
      fetchMarkers.mockResolvedValue({ total: 2, count: 2, pinned: 2, items: [pin('canva', 'Canva')], areas: groups, unplaced: 0 });
      render(<App />);
      await waitFor(() => expect(screen.getByTestId('map-view').dataset.areas).toBe('Sydney:3'));
      cleanup();
      fetchMarkers.mockResolvedValue({ total: 2, count: 2, pinned: 2, items: [pin('canva', 'Canva')] }); // a server from before groups
      render(<App />);
      await waitFor(() => expect(screen.getByTestId('map-view').dataset.count).toBe('1'));
      expect(screen.getByTestId('map-view').dataset.areas).toBe('');
    });

    it('opens a group as a list of exactly those companies, and says what the list is narrowed to', async () => {
      render(<App />);
      await waitFor(() => expect(fetchMarkers).toHaveBeenCalled());
      await userEvent.click(screen.getByText('trigger-view-area'));
      await waitFor(() => expect(fetchStartupPage).toHaveBeenLastCalledWith({ ...EMPTY, city: 'Sydney', precision: 'CITY' }, expect.objectContaining({ offset: 0 })));
      expect(screen.queryByTestId('map-view')).not.toBeInTheDocument();
      expect(await screen.findByText('City-level locations in Sydney')).toBeInTheDocument();
    });

    it('opens a state group the same way, by the state', async () => {
      render(<App />);
      await waitFor(() => expect(fetchMarkers).toHaveBeenCalled());
      await userEvent.click(screen.getByText('trigger-view-state'));
      await waitFor(() => expect(fetchStartupPage).toHaveBeenLastCalledWith({ ...EMPTY, state: 'VIC', precision: 'STATE' }, expect.objectContaining({ offset: 0 })));
      expect(await screen.findByText('State-level locations in VIC')).toBeInTheDocument();
    });

    it('keeps the filters already chosen when a group is opened, and widens the list again with "Show every location"', async () => {
      render(<App />);
      await waitFor(() => expect(fetchMarkers).toHaveBeenCalled());
      await openFilters();
      await tick('Sector', 'Fintech');
      await userEvent.click(screen.getByText('Apply filters'));
      await userEvent.click(screen.getByText('trigger-view-area'));
      await waitFor(() => expect(fetchStartupPage).toHaveBeenLastCalledWith({ ...EMPTY, sector: 'Fintech', city: 'Sydney', precision: 'CITY' }, expect.objectContaining({ offset: 0 })));
      await userEvent.click(await screen.findByText('Show every location'));
      await waitFor(() => expect(fetchStartupPage).toHaveBeenLastCalledWith({ ...EMPTY, sector: 'Fintech' }, expect.objectContaining({ offset: 0 })));
      expect(screen.queryByText('Show every location')).not.toBeInTheDocument();
    });

    it('takes the kind of location and the state from the address bar, so a list of one group can be shared', async () => {
      window.history.pushState({}, '', '/discover?precision=CITY&city=Sydney&view=map');
      render(<App />);
      await waitFor(() => expect(fetchMarkers).toHaveBeenCalledWith({ ...EMPTY, city: 'Sydney', precision: 'CITY' }, expect.anything()));
      window.history.pushState({}, '', '/');
    });
  });

  describe('counts', () => {
    it('hands the pages how many are hiring, from the whole directory and not just the current filters', async () => {
      fetchSummary.mockImplementation(async (filters) => (Object.values(filters).some(Boolean) ? summaryOf({ count: 1, hiring: 1 }) : summaryOf({ hiring: 70 })));
      window.history.pushState({}, '', '/discover?city=Sydney&view=map');
      render(<App />);
      await userEvent.click(await screen.findByRole('link', { name: 'Investors' }));
      await waitFor(() => expect(screen.getByTestId('investors-view')).toHaveAttribute('data-hiring', '70'));
      window.history.pushState({}, '', '/');
    });

    it('has no hiring hint in the header at all: the places are three plain words', async () => {
      fetchSummary.mockResolvedValue(summaryOf({ hiring: 12 }));
      render(<App />);
      await waitFor(() => expect(fetchSummary).toHaveBeenCalledTimes(2));
      expect(place('Opportunities')).not.toHaveAttribute('title');
      const menu = await openMenu();
      expect(menu.queryByText(/hiring now/)).not.toBeInTheDocument();
    });

    it('switches the main canvas from the map to the list and back with the Map | List switch', async () => {
      render(<App />);
      expect(await screen.findByTestId('map-view')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Map' })).toHaveAttribute('aria-pressed', 'true');

      await userEvent.click(screen.getByRole('button', { name: 'Gallery' }));
      expect(screen.getByRole('button', { name: 'Gallery' })).toHaveAttribute('aria-pressed', 'true');
      expect(screen.queryByTestId('map-view')).not.toBeInTheDocument();
      expect(await screen.findByRole('heading', { name: 'Zeller' })).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: 'Canva' })).toBeInTheDocument();

      await userEvent.click(screen.getByRole('button', { name: 'Map' }));
      expect(screen.getByTestId('map-view')).toBeInTheDocument();
    });

    it('offers the map\'s key in the filter panel\'s Map tab over the map, and no Map tab over the list', async () => {
      render(<App />);
      await openMapTab();
      expect(screen.getByRole('region', { name: 'Map key' })).toBeInTheDocument();
      expect(screen.queryByRole('group', { name: 'Map layers' })).not.toBeInTheDocument(); // no firms' offices to switch

      await userEvent.click(screen.getByRole('button', { name: 'Gallery' }));
      expect(screen.queryByRole('tab', { name: 'Map' })).not.toBeInTheDocument();
      expect(screen.queryByRole('region', { name: 'Map key' })).not.toBeInTheDocument();
    });

    describe('the map\'s layers and basemap', () => {
      const FIRM = { id: 'blackbird#0', institution: 'blackbird', name: 'Blackbird', lat: -33.87, lng: 151.21, city: 'Sydney', state: 'NSW', place: null, office: 'Sydney', website: 'https://www.blackbird.vc', href: '/investors/blackbird' };
      const map = () => screen.getByTestId('map-view');

      it('has no Companies switch (the toolbar says which of the startups and the VCs are drawn), and no layers at all while there are no offices of firms to draw', async () => {
        render(<App />);
        await openMapTab();
        expect(screen.queryByRole('group', { name: 'Map layers' })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /Institutions/ })).not.toBeInTheDocument(); // (Companies is a type of the toolbar now, with Startups, Investors and Spaces: not a layer)
        expect(map()).toHaveAttribute('data-institutions', '0');
      });

      it('asks for the firms\' offices once, hands them to the map, and offers an Institutions switch with how many there are', async () => {
        fetchInstitutionPins.mockResolvedValue({ count: 1, items: [FIRM] });
        render(<App />);
        await openMapTab();
        const group = screen.getByRole('group', { name: 'Map layers' });
        const firms = await within(group).findByRole('button', { name: /Institutions/ });
        expect(firms).toHaveTextContent('1');
        expect(map()).toHaveAttribute('data-institutions', '1');
        expect(fetchInstitutionPins).toHaveBeenCalledTimes(1);
      });

      it('switches the firms\' layer off and on, tells the map, and remembers it in this browser', async () => {
        fetchInstitutionPins.mockResolvedValue({ count: 1, items: [FIRM] });
        const first = render(<App />);
        await openMapTab();
        const group = screen.getByRole('group', { name: 'Map layers' });
        await within(group).findByRole('button', { name: /Institutions/ });
        expect(map()).toHaveAttribute('data-show-institutions', 'true');
        await userEvent.click(within(group).getByRole('button', { name: /Institutions/ }));
        expect(map()).toHaveAttribute('data-show-institutions', 'false');
        expect(JSON.parse(localStorage.getItem('auStartupMapLayers'))).toEqual({ institutions: false });
        first.unmount();
        cleanup();
        render(<App />);
        await screen.findByTestId('map-view');
        expect(screen.getByTestId('map-view')).toHaveAttribute('data-show-institutions', 'false');
      });

      it('has one map background: no basemap to choose, none kept in this browser', async () => {
        render(<App />);
        await openMapTab();
        expect(screen.queryByRole('button', { name: /dark map|light map/i })).not.toBeInTheDocument();
        expect(map()).not.toHaveAttribute('data-basemap');
        expect(localStorage.getItem('auStartupBasemap')).toBeNull();
      });

      it('opens a firm\'s own page in the app from its card on the map', async () => {
        render(<App />);
        await screen.findByTestId('map-view');
        await userEvent.click(screen.getByRole('button', { name: 'trigger-open-firm' }));
        expect(await screen.findByTestId('investors-view')).toBeInTheDocument();
      });

      it('has neither the layers nor the basemap over the list', async () => {
        render(<App />);
        await openMapTab();
        await userEvent.click(screen.getByRole('button', { name: 'Gallery' }));
        expect(screen.queryByRole('group', { name: 'Map layers' })).not.toBeInTheDocument();
      });

      it('carries on with no firms when they cannot be fetched', async () => {
        fetchInstitutionPins.mockRejectedValue(new Error('down'));
        render(<App />);
        await screen.findByTestId('map-view');
        expect(map()).toHaveAttribute('data-institutions', '0');
      });
    });

    describe('the panel on the left', () => {
      afterEach(() => { vi.unstubAllGlobals(); });

      it('is shut when the page opens, whatever the screen, with the map clear', async () => {
        const { container } = render(<App />);
        await waitFor(() => expect(fetchMarkers).toHaveBeenCalled());
        expect(screen.queryByRole('complementary', { name: 'Filters and cities' })).not.toBeInTheDocument();
        expect(container.querySelector('#app')).not.toHaveClass('panel-open');
        expect(screen.getByRole('button', { name: /^Filters/ })).toHaveAttribute('aria-expanded', 'false');
      });

      it('opens from the Filters button, and the page moves the map\'s own cards aside for it', async () => {
        const { container } = render(<App />);
        await waitFor(() => expect(fetchMarkers).toHaveBeenCalled());
        await openFilters();
        expect(await screen.findByRole('complementary', { name: 'Filters and cities' })).toBeInTheDocument();
        expect(container.querySelector('#app')).toHaveClass('panel-open');
        expect(screen.getByRole('button', { name: /^Filters/ })).toHaveAttribute('aria-expanded', 'true');
        await userEvent.click(screen.getByLabelText('Close'));
        expect(container.querySelector('#app')).not.toHaveClass('panel-open');
      });

      it('gives focus back to the Filters button when it is closed with Escape, and is a sheet from the bottom on a phone', async () => {
        phone();
        render(<App />);
        await waitFor(() => expect(fetchMarkers).toHaveBeenCalled());
        await openFilters();
        expect(await screen.findByRole('complementary', { name: 'Filters and cities' })).toBeInTheDocument();
        await userEvent.keyboard('{Escape}');
        expect(screen.queryByRole('complementary', { name: 'Filters and cities' })).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: /^Filters/ })).toHaveFocus();
      });
    });

    it('gives the filter panel the number of matches, and its Cities tab the cities the server counted', async () => {
      fetchSummary.mockResolvedValue(summaryOf({ count: 41, topCities: [{ city: 'Sydney', count: 30 }, { city: 'Melbourne', count: 11 }] }));
      render(<App />);
      await waitFor(() => expect(fetchSummary).toHaveBeenCalledTimes(2));
      await openFilters();
      expect(await screen.findByText('41 startups match your filters')).toBeInTheDocument();
      await userEvent.click(screen.getByRole('tab', { name: 'Cities' }));
      const items = within(document.getElementById('leaderboardList')).getAllByRole('listitem');
      expect(items[0]).toHaveTextContent('Sydney');
      expect(items[0]).toHaveTextContent('30');
    });
  });

  describe('opening things', () => {
    it('opens the unconfirmed-location list showing the unverified startups the server finds, via the More menu', async () => {
      fetchSummary.mockResolvedValue(summaryOf({ unverified: 1 }));
      fetchStartupPage.mockImplementation(async (filters) => (filters.verified === 'no' ? { ...page([card('Mystery Co', { verified: false })]), count: 1 } : page([card('Canva')])));
      render(<App />);
      await waitFor(() => expect(fetchMarkers).toHaveBeenCalled());

      await openMenu();
      expect(await screen.findByText('Unconfirmed (1)')).toBeInTheDocument();
      await userEvent.click(screen.getByText('Unconfirmed (1)'));
      expect(await screen.findByText('Unconfirmed location (1)')).toBeInTheDocument();
      expect(screen.getByText('Mystery Co')).toBeInTheDocument();
    });

    it('opens the startup detail panel at once when a pin is selected, then fills it in with the full record', async () => {
      let release;
      fetchStartup.mockImplementationOnce(() => new Promise((r) => { release = r; }));
      render(<App />);
      await userEvent.click(screen.getByText('trigger-select'));
      expect(screen.getByTestId('startup-detail-panel')).toHaveAttribute('data-partial', 'true');
      expect(within(screen.getByTestId('startup-detail-panel')).getByText('Canva')).toBeInTheDocument();
      expect(screen.queryByTestId('founders')).not.toBeInTheDocument();
      expect(fetchStartup).toHaveBeenCalledWith('canva');

      release({ slug: 'canva', name: 'Canva', sector: 'AI', founders: ['Melanie Perkins'] });
      await waitFor(() => expect(screen.getByTestId('startup-detail-panel')).toHaveAttribute('data-partial', 'false'));
      expect(screen.getByTestId('founders')).toHaveTextContent('Melanie Perkins');

      await userEvent.click(screen.getByText('trigger-detail-close'));
      expect(screen.queryByTestId('startup-detail-panel')).not.toBeInTheDocument();
    });

    it('keeps what it has when the full record cannot be fetched, and drops it if another company was opened meanwhile', async () => {
      fetchStartup.mockRejectedValueOnce(new Error('down'));
      render(<App />);
      await userEvent.click(screen.getByText('trigger-select'));
      await waitFor(() => expect(fetchStartup).toHaveBeenCalled());
      expect(within(screen.getByTestId('startup-detail-panel')).getByText('Canva')).toBeInTheDocument();
      expect(screen.getByTestId('startup-detail-panel')).toHaveAttribute('data-partial', 'true');

      let release;
      fetchStartup.mockImplementationOnce(() => new Promise((r) => { release = r; }));
      await userEvent.click(screen.getByText('trigger-select'));
      await userEvent.click(screen.getByText('trigger-detail-close'));
      release({ slug: 'canva', name: 'Canva', sector: 'AI', founders: ['Late'] });
      await waitFor(() => expect(screen.queryByTestId('startup-detail-panel')).not.toBeInTheDocument());
    });

    it('opens a company that has no slug without asking the server for it', async () => {
      render(<App />);
      await userEvent.click(screen.getByText('trigger-select-bare'));
      expect(screen.getByTestId('startup-detail-panel')).toHaveAttribute('data-partial', 'false');
      expect(fetchStartup).not.toHaveBeenCalled();
    });

    it('opens Suggest an edit for a specific company when triggered from the detail panel', async () => {
      render(<App />);
      await userEvent.click(screen.getByText('trigger-select'));
      await userEvent.click(screen.getByText('trigger-suggest-edit'));
      expect(await screen.findByText('Suggest an edit')).toBeInTheDocument();
      expect(screen.getAllByText('Canva').length).toBeGreaterThan(0);
    });

    it('opens a founder\'s profile at once, and adds the companies they founded when the server answers', async () => {
      let release;
      fetchPerson.mockImplementationOnce(() => new Promise((r) => { release = r; }));
      render(<App />);
      await userEvent.click(screen.getByText('trigger-select'));
      await userEvent.click(screen.getByText('trigger-person'));
      const profile = await screen.findByRole('heading', { name: 'Melanie Perkins' });
      expect(profile).toBeInTheDocument();
      expect(fetchPerson).toHaveBeenCalledWith('Melanie Perkins');
      const panel = document.querySelector('.person-profile-panel');
      expect(within(panel).queryByText('Founder at')).not.toBeInTheDocument();

      release({ name: 'Melanie Perkins', companies: [{ name: 'Canva', founders: ['Melanie Perkins'], investors: [], website: 'https://canva.com' }] });
      expect(await within(panel).findByText('Founder at')).toBeInTheDocument();
      expect(within(panel).getByRole('link', { name: 'Canva' })).toHaveAttribute('href', 'https://canva.com');
    });

    it('shows the news ticker by default and toggles it off/on via the More menu, persisting the choice', async () => {
      render(<App />);
      // The ticker is not part of the first view: it is fetched, and mounted, once the page has settled (App.jsx, useWhenIdle).
      await waitFor(() => expect(document.getElementById('newsTicker')).toBeInTheDocument(), { timeout: 4000 });

      let menu = await openMenu();
      await userEvent.click(menu.getByText('Hide news ticker'));
      expect(document.getElementById('newsTicker')).not.toBeInTheDocument();
      expect(localStorage.getItem('auStartupNewsVisible')).toBe('0');

      menu = await openMenu();
      await userEvent.click(menu.getByText('Show news ticker'));
      expect(document.getElementById('newsTicker')).toBeInTheDocument();
      expect(localStorage.getItem('auStartupNewsVisible')).toBe('1');
    });

    it('opens the submit-a-startup form from the header\'s one action', async () => {
      render(<App />);
      await userEvent.click(screen.getByRole('button', { name: 'Add company' }));
      expect(await screen.findByText('Know an AU startup that should be on the map?', { exact: false })).toBeInTheDocument();
    });

    it('says in the menu that this is a beta, with the full sourcing disclosure one click away in About & sources', async () => {
      render(<App />);
      const menu = await openMenu();
      expect(menu.getByText(/A beta, independent project/)).toBeInTheDocument();
      await userEvent.click(menu.getByText('About & sources'));
      expect(await screen.findByText(/public sources/)).toBeInTheDocument();
    });

    it('opens About & sources and Privacy from the menu, and links to the no-JS directory', async () => {
      render(<App />);
      let menu = await openMenu();
      expect(menu.getByText('Full list (no JS)').closest('a')).toHaveAttribute('href', '/directory');

      await userEvent.click(menu.getByText('About & sources'));
      expect(await screen.findByText(/independent, unofficial directory/)).toBeInTheDocument();
      await userEvent.click(screen.getByLabelText('Close'));

      menu = await openMenu();
      await userEvent.click(menu.getByText('Privacy'));
      expect(await screen.findByText(/No account, no tracking cookies/)).toBeInTheDocument();
    });

    it('opens the site-wide Feedback form from the menu', async () => {
      render(<App />);
      const menu = await openMenu();
      await userEvent.click(menu.getByText('Feedback'));
      expect(await screen.findByLabelText('Type')).toBeInTheDocument();
    });

    it('opens the waitlist modal from the menu', async () => {
      render(<App />);
      const menu = await openMenu();
      await userEvent.click(menu.getByText('Join waitlist'));
      expect(await screen.findByText('Get early access to task-gated startup applications.')).toBeInTheDocument();
    });

    it('shows the waitlist and submit forms as dialogs that give focus back to the button that opened them when they close', async () => {
      render(<App />);
      const menu = await openMenu();
      await userEvent.click(menu.getByText('Join waitlist'));
      expect(await screen.findByRole('dialog', { name: 'Join the waitlist' })).toBeInTheDocument();
      await userEvent.keyboard('{Escape}');
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(screen.getByLabelText('Menu')).toHaveFocus(); // the item that opened it was in the menu, which is gone: the menu's own button is what is left

      const submit = screen.getByRole('button', { name: 'Add company' });
      await userEvent.click(submit);
      expect(await screen.findByRole('dialog', { name: 'Submit a startup' })).toBeInTheDocument();
      await userEvent.click(screen.getByLabelText('Close'));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(submit).toHaveFocus();
    });

    it('opens the edit form, with the sentence about a closed role started, from the "Report: role closed" link on a pin\'s card', async () => {
      render(<App />);
      await userEvent.click(await screen.findByText('trigger-report-role-closed'));
      expect(await screen.findByText('Suggest an edit')).toBeInTheDocument();
      expect(screen.getByLabelText(/What.s wrong/)).toHaveValue('Role closed: Canva is no longer hiring. ');
    });

    it('credits the builder in the menu', async () => {
      render(<App />);
      const menu = await openMenu();
      expect(menu.getByText(/Built by Aryan · Monash University/)).toBeInTheDocument();
    });

    it('swaps to the Jobs view (no map) when Jobs is clicked, and back again on close', async () => {
      render(<App />);
      expect(screen.getByTestId('map-view')).toBeInTheDocument();

      await userEvent.click(place('Opportunities'));
      expect(screen.queryByTestId('map-view')).not.toBeInTheDocument();
      expect(screen.getByTestId('jobs-view')).toBeInTheDocument();

      await userEvent.click(screen.getByText('trigger-jobs-close'));
      expect(screen.getByTestId('map-view')).toBeInTheDocument();
      expect(screen.queryByTestId('jobs-view')).not.toBeInTheDocument();
    });

    it('swaps to the investor directory (no map) when Investors is clicked, and back to the map on close', async () => {
      render(<App />);
      await userEvent.click(screen.getByRole('link', { name: 'Investors' }));
      expect(screen.queryByTestId('map-view')).not.toBeInTheDocument();
      expect(screen.getByTestId('investors-view').dataset.route).toBe(JSON.stringify({ kind: 'list' }));

      await userEvent.click(screen.getByText('trigger-investors-close'));
      expect(screen.getByTestId('map-view')).toBeInTheDocument();
      expect(screen.queryByTestId('investors-view')).not.toBeInTheDocument();
    });

    it('opens the directory, or one investor or person, when linked by their own addresses', async () => {
      for (const [address, route] of [['/investors', { kind: 'list' }], ['/investors/blackbird', { kind: 'investor', slug: 'blackbird' }], ['/investors/people/sam', { kind: 'person', slug: 'sam' }]]) {
        window.history.pushState({}, '', address);
        const view = render(<App />);
        expect(screen.getByTestId('investors-view').dataset.route).toBe(JSON.stringify(route));
        expect(screen.getByTestId('investors-view').dataset.fromLink).toBe('true'); // it is in the history already
        expect(screen.queryByTestId('map-view')).not.toBeInTheDocument();
        view.unmount();
      }
      window.history.pushState({}, '', '/');
    });

    it('opened from the nav the pages are not "from a link": the address gets a step of its own', async () => {
      render(<App />);
      await userEvent.click(screen.getByRole('link', { name: 'Investors' }));
      expect(screen.getByTestId('investors-view').dataset.fromLink).toBe('false');
    });

    it('opens the directory, or one investor or person, when linked the way the first version did, with ?view=investors', async () => {
      window.history.pushState({}, '', '/?view=investors');
      const first = render(<App />);
      expect(screen.getByTestId('investors-view').dataset.route).toBe(JSON.stringify({ kind: 'list' }));
      expect(screen.queryByTestId('map-view')).not.toBeInTheDocument();
      first.unmount();

      window.history.pushState({}, '', '/?view=investors&investor=blackbird');
      const second = render(<App />);
      expect(screen.getByTestId('investors-view').dataset.route).toBe(JSON.stringify({ kind: 'investor', slug: 'blackbird' }));
      second.unmount();

      window.history.pushState({}, '', '/?view=investors&investorPerson=sam');
      render(<App />);
      expect(screen.getByTestId('investors-view').dataset.route).toBe(JSON.stringify({ kind: 'person', slug: 'sam' }));
      window.history.pushState({}, '', '/');
    });

    describe('the investors\' page has the app\'s header', () => {
      it('is given how many are hiring, and the Jobs link goes to the jobs page', async () => {
        fetchSummary.mockResolvedValue(summaryOf({ hiring: 70 }));
        render(<App />);
        await userEvent.click(screen.getByRole('link', { name: 'Investors' }));
        await waitFor(() => expect(screen.getByTestId('investors-view').dataset.hiring).toBe('70'));
        await userEvent.click(screen.getByText('trigger-investors-jobs'));
        expect(screen.getByTestId('jobs-view')).toBeInTheDocument();
        expect(screen.queryByTestId('investors-view')).not.toBeInTheDocument();
      });

      it('opens the dialogs its menu asks for over the page, which stays where it is: About, Privacy, Feedback and the waitlist', async () => {
        render(<App />);
        await userEvent.click(screen.getByRole('link', { name: 'Investors' }));
        await userEvent.click(screen.getByText('trigger-investors-about'));
        expect(await screen.findByText(/independent, unofficial directory/)).toBeInTheDocument();
        expect(screen.getByTestId('investors-view')).toBeInTheDocument();
        await userEvent.click(screen.getByLabelText('Close'));
        await userEvent.click(screen.getByText('trigger-investors-privacy'));
        expect(await screen.findByText(/No account, no tracking cookies/)).toBeInTheDocument();
        await userEvent.click(screen.getByLabelText('Close'));
        await userEvent.click(screen.getByText('trigger-investors-feedback'));
        expect(await screen.findByLabelText('Type')).toBeInTheDocument();
        await userEvent.click(screen.getByLabelText('Close'));
        await userEvent.click(screen.getByText('trigger-investors-waitlist'));
        expect(await screen.findByRole('dialog', { name: 'Join the waitlist' })).toBeInTheDocument();
        expect(screen.getByTestId('investors-view')).toBeInTheDocument();
      });

      it('opens the saved page from the header\'s hand-off, and leaves the investors', async () => {
        render(<App />);
        await userEvent.click(screen.getByRole('link', { name: 'Investors' }));
        await userEvent.click(screen.getByText('trigger-investors-tracked'));
        expect(await screen.findByTestId('saved-view')).toBeInTheDocument();
        expect(window.location.pathname).toBe('/saved');
        expect(screen.queryByTestId('investors-view')).not.toBeInTheDocument();
      });

      it('leaves the investors for another page of the app from its menu: the lists', async () => {
        render(<App />);
        await userEvent.click(screen.getByRole('link', { name: 'Investors' }));
        await userEvent.click(screen.getByText('trigger-investors-lists'));
        expect(await screen.findByTestId('curated-lists')).toBeInTheDocument();
        expect(screen.queryByTestId('investors-view')).not.toBeInTheDocument();
      });
    });

    it('opens an investor from a company\'s panel, and the panel is closed behind it', async () => {
      render(<App />);
      await userEvent.click(await screen.findByText('trigger-select'));
      expect(screen.getByTestId('startup-detail-panel')).toBeInTheDocument();
      await userEvent.click(screen.getByText('trigger-open-investor'));
      expect(screen.getByTestId('investors-view').dataset.route).toBe(JSON.stringify({ kind: 'investor', slug: 'blackbird' }));
      expect(screen.queryByTestId('startup-detail-panel')).not.toBeInTheDocument();

      await userEvent.click(screen.getByText('trigger-investors-close'));
      expect(screen.getByTestId('map-view')).toBeInTheDocument();
      expect(screen.queryByTestId('startup-detail-panel')).not.toBeInTheDocument();
    });

    it('opens a company an investor backed over the map, and leaves the directory', async () => {
      render(<App />);
      await userEvent.click(screen.getByRole('link', { name: 'Investors' }));
      await userEvent.click(screen.getByText('trigger-investors-company'));
      expect(screen.queryByTestId('investors-view')).not.toBeInTheDocument();
      expect(screen.getByTestId('map-view')).toBeInTheDocument();
      expect(await screen.findByTestId('startup-detail-panel')).toHaveTextContent('Canva');
      await waitFor(() => expect(fetchStartup).toHaveBeenCalledWith('canva'));
    });

    it('opens Curated lists via the More menu and closes it again', async () => {
      render(<App />);
      const menu = await openMenu();
      await userEvent.click(menu.getByText('Collections'));
      expect(screen.getByTestId('curated-lists')).toBeInTheDocument();

      await userEvent.click(screen.getByText('trigger-curated-close'));
      expect(screen.queryByTestId('curated-lists')).not.toBeInTheDocument();
    });

    it('opens Jobs directly when linked with ?view=jobs', async () => {
      window.history.pushState({}, '', '/?view=jobs');
      render(<App />);
      expect(screen.getByTestId('jobs-view')).toBeInTheDocument();
      expect(screen.queryByTestId('map-view')).not.toBeInTheDocument();
      window.history.pushState({}, '', '/');
    });

    it('opens Curated lists directly when linked with ?view=lists', async () => {
      window.history.pushState({}, '', '/?view=lists');
      render(<App />);
      expect(screen.getByTestId('curated-lists')).toBeInTheDocument();
      window.history.pushState({}, '', '/');
    });

    it('opens the list of startups, not the map, when linked with ?view=list, and filters it as the link says', async () => {
      window.history.pushState({}, '', '/?view=list&search=Canva');
      render(<App />);
      await waitFor(() => expect(fetchStartupPage).toHaveBeenCalledWith({ ...EMPTY, search: 'Canva' }, expect.objectContaining({ offset: 0 })));
      expect(screen.queryByTestId('map-view')).not.toBeInTheDocument();
      expect(fetchMarkers).not.toHaveBeenCalled(); // the pins are asked for only while the map is showing
      window.history.pushState({}, '', '/');
    });

    it("opens the waitlist form directly when linked with ?view=waitlist, over Discover", async () => {
      window.history.pushState({}, '', '/?view=waitlist');
      render(<App />);
      expect(screen.getByText('Get early access to task-gated startup applications.')).toBeInTheDocument();
      expect(await screen.findByRole('heading', { level: 1, name: 'Startup gallery.' })).toBeInTheDocument();
      window.history.pushState({}, '', '/');
    });

    it("opens Discover, and no form, for a view it does not know", async () => {
      window.history.pushState({}, '', '/?view=nonsense');
      render(<App />);
      expect(await screen.findByRole('heading', { level: 1, name: 'Startup gallery.' })).toBeInTheDocument();
      expect(screen.queryByText('Get early access to task-gated startup applications.')).not.toBeInTheDocument();
      window.history.pushState({}, '', '/');
    });
  });

  describe('every page has an address', () => {
    const at = () => `${window.location.pathname}${window.location.search}`;
    const company = { slug: 'canva', name: 'Canva', sector: 'AI', blurb: 'Design for everyone', founders: ['Melanie Perkins'], city: 'Sydney', state: 'NSW', website: 'https://canva.com' };

    it('writes the filters and the view into the address, so any view can be shared', async () => {
      render(<App />);
      await openFilters();
      await tick('Sector', 'Fintech');
      await waitFor(() => expect(at()).toBe('/discover?sector=Fintech&view=map'));
      await userEvent.click(screen.getByRole('button', { name: 'Gallery' }));
      await waitFor(() => expect(at()).toBe('/discover?sector=Fintech'));
      await userEvent.click(await screen.findByRole('button', { name: 'Map' })); // the gallery's Map is the map page: the same filters, at its own address
      await waitFor(() => expect(at()).toBe('/map?sector=Fintech'));
    });

    it('opens a company at /startup/<slug> over the map, and Back closes it', async () => {
      render(<App />);
      await userEvent.click(await screen.findByText('trigger-select'));
      expect(await screen.findByTestId('startup-detail-panel')).toBeInTheDocument();
      expect(at()).toBe('/startup/canva?view=map');

      await userEvent.click(screen.getByText('trigger-detail-close'));
      expect(screen.queryByTestId('startup-detail-panel')).not.toBeInTheDocument();
      await waitFor(() => expect(at()).toBe('/discover?view=map'));
    });

    it('keeps the filters in the address while a company is open, and closing returns to them', async () => {
      window.history.pushState({}, '', '/discover?sector=AI&view=map');
      render(<App />);
      await userEvent.click(await screen.findByText('trigger-select'));
      expect(at()).toBe('/startup/canva?sector=AI&view=map');
      await userEvent.click(screen.getByText('trigger-detail-close'));
      await waitFor(() => expect(at()).toBe('/discover?sector=AI&view=map'));
    });

    it('opens the company a link names, filled in from the server, and says so when there is none', async () => {
      fetchStartup.mockImplementation(async (slug) => { if (slug === 'nobody') throw Object.assign(new Error('missing'), { status: 404 }); return { ...company, slug }; });
      window.history.pushState({}, '', '/startup/canva');
      const first = render(<App />);
      expect(await screen.findByTestId('startup-detail-panel')).toHaveTextContent('Canva');
      first.unmount();

      window.history.pushState({}, '', '/startup/nobody');
      render(<App />);
      expect(await screen.findByText('This company is not in the directory.')).toBeInTheDocument();
      expect(screen.queryByTestId('startup-detail-panel')).not.toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: 'Back to the map' }));
      expect(screen.queryByText('This company is not in the directory.')).not.toBeInTheDocument();
      expect(window.location.pathname).toBe('/discover');
    });

    it('opens Jobs at /jobs, Lists at /lists and the news at /news, and leaves each for the map', async () => {
      render(<App />);
      await userEvent.click(place('Opportunities'));
      expect(screen.getByTestId('jobs-view')).toBeInTheDocument();
      expect(window.location.pathname).toBe('/jobs');
      await userEvent.click(screen.getByText('trigger-jobs-close'));
      await waitFor(() => expect(screen.getByTestId('map-view')).toBeInTheDocument());
      await waitFor(() => expect(window.location.pathname).toBe('/discover'));

      await userEvent.click((await openMenu()).getByText('Collections'));
      expect(screen.getByTestId('curated-lists')).toBeInTheDocument();
      expect(window.location.pathname).toBe('/lists');
      await userEvent.click(screen.getByText('trigger-curated-close'));
      await waitFor(() => expect(screen.queryByTestId('curated-lists')).not.toBeInTheDocument());

      await userEvent.click((await openMenu()).getByText('News'));
      expect(await screen.findByRole('heading', { level: 1, name: 'Australian startup news' })).toBeInTheDocument();
      expect(window.location.pathname).toBe('/news');
      expect(screen.queryByTestId('map-view')).not.toBeInTheDocument();
      await userEvent.click(place('Discover')); // the header's own way back to the map
      await waitFor(() => expect(screen.getByTestId('map-view')).toBeInTheDocument());
    });

    it('has the brand as a link to the home page on the map page, and Explore, the map, as the page it is on', async () => {
      render(<App />);
      const home = screen.getByRole('link', { name: 'Go to home' });
      expect(home).toHaveAttribute('href', '/');
      expect(home).toHaveTextContent('still early.');
      expect(place('Discover')).toHaveAttribute('aria-current', 'page');
      expect(screen.getByRole('heading', { level: 1, name: 'Find your people.' })).toBeInTheDocument();
    });

    it('has them on the page over the map too, and its Explore link goes back to the map', async () => {
      render(<App />);
      await userEvent.click((await openMenu()).getByText('News'));
      await screen.findByRole('heading', { level: 1, name: 'Australian startup news' });
      expect(screen.getByRole('link', { name: 'Go to home' })).toHaveAttribute('href', '/');
      await userEvent.click(place('Discover'));
      await waitFor(() => expect(screen.getByTestId('map-view')).toBeInTheDocument());
      await waitFor(() => expect(window.location.pathname).toBe('/discover'));
    });

    it('opens People at /people from the menu, and leaves it for the map', async () => {
      render(<App />);
      await userEvent.click((await openMenu()).getByText('People'));
      expect(await screen.findByTestId('people-view')).toBeInTheDocument();
      expect(window.location.pathname).toBe('/people');
      expect(screen.queryByTestId('map-view')).not.toBeInTheDocument();
      await userEvent.click(screen.getByText('trigger-people-close'));
      await waitFor(() => expect(screen.getByTestId('map-view')).toBeInTheDocument());
      await waitFor(() => expect(window.location.pathname).toBe('/discover'));
    });

    it('opens the people page a link names, with the query it carries left for the page to read', async () => {
      window.history.pushState({}, '', '/people?tab=operators&list=picks');
      render(<App />);
      expect(await screen.findByTestId('people-view')).toBeInTheDocument();
      expect(`${window.location.pathname}${window.location.search}`).toBe('/people?tab=operators&list=picks');
    });

    it('opens a company from the people page as the company page, and an investor in the investor pages', async () => {
      window.history.pushState({}, '', '/people');
      render(<App />);
      await userEvent.click(await screen.findByText('trigger-people-company'));
      expect(await screen.findByTestId('startup-detail-panel')).toBeInTheDocument();
      expect(window.location.pathname).toBe('/startup/canva');
      expect(screen.queryByTestId('people-view')).not.toBeInTheDocument();
    });

    it('opens an investor page from the people page in the investor pages', async () => {
      window.history.pushState({}, '', '/people');
      render(<App />);
      await userEvent.click(await screen.findByText('trigger-people-investor'));
      const view = await screen.findByTestId('investors-view');
      expect(JSON.parse(view.getAttribute('data-route'))).toEqual({ kind: 'investor', slug: 'blackbird' });
      expect(screen.queryByTestId('people-view')).not.toBeInTheDocument();
    });

    describe('with the people switched off (VITE_SHOW_PEOPLE not set: how the live site is until the people have been told)', () => {
      beforeEach(() => { vi.stubEnv('VITE_SHOW_PEOPLE', ''); });

      it('has no People in the header or in the menu, and the other links are as they were', async () => {
        render(<App />);
        await waitFor(() => expect(fetchMarkers).toHaveBeenCalled());
        expect(screen.getByRole('link', { name: 'People' })).toHaveAttribute('href', '/discover/people'); // Discover's People tab is members, not the page that is switched off
        expect(screen.queryByRole('button', { name: 'People' })).not.toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: 'Menu' }));
        expect(screen.getByRole('button', { name: 'Hide news ticker' })).toBeInTheDocument(); // the menu is open
        expect(screen.queryByRole('button', { name: 'People' })).not.toBeInTheDocument();
        for (const name of ['Collections', 'News']) expect(screen.getAllByRole('button', { name }).length).toBeGreaterThan(0);
      });

      it('has no /people page: the address opens the map, and the address is put right', async () => {
        window.history.pushState({}, '', '/people?tab=operators');
        render(<App />);
        expect(await screen.findByRole('heading', { level: 1, name: 'Startup gallery.' })).toBeInTheDocument();
        expect(screen.queryByTestId('people-view')).not.toBeInTheDocument();
        await waitFor(() => expect(window.location.pathname).toBe('/discover'));
      });

      it('does not ask for the firms\' offices for the map, at all', async () => {
        render(<App />);
        await waitFor(() => expect(fetchMarkers).toHaveBeenCalled());
        await screen.findByTestId('map-view');
        expect(fetchInstitutionPins).not.toHaveBeenCalled();
        expect(screen.getByTestId('map-view')).toHaveAttribute('data-institutions', '0');
      });

      it('asks for the firms\' offices once it is on', async () => {
        vi.stubEnv('VITE_SHOW_PEOPLE', '1');
        render(<App />);
        await waitFor(() => expect(fetchInstitutionPins).toHaveBeenCalled());
      });
    });

    it('opens the page a link names: /jobs, /lists and /news, and the first versions\' ?view=jobs and ?view=lists', async () => {
      for (const [address, check] of [
        ['/jobs', () => screen.getByTestId('jobs-view')],
        ['/lists', () => screen.getByTestId('curated-lists')],
        ['/news', () => screen.getByRole('heading', { level: 1, name: 'Australian startup news' })],
        ['/?view=jobs', () => screen.getByTestId('jobs-view')],
        ['/?view=lists', () => screen.getByTestId('curated-lists')],
      ]) {
        window.history.pushState({}, '', address);
        const view = render(<App />);
        expect(check()).toBeInTheDocument();
        view.unmount();
      }
      window.history.pushState({}, '', '/?view=jobs');
      render(<App />);
      await waitFor(() => expect(window.location.pathname).toBe('/jobs')); // an old address is written as the page
      expect(window.location.search).toBe('');
    });

    it("opens the community's pages at their own addresses, from a link and from the header", async () => {
      for (const [address, id] of [['/', 'home-view'], ['/home', 'home-view'], ['/discover/people', 'discover-people-view'], ['/events', 'events-view'], ['/saved', 'saved-view'], ['/me', 'me-view'], ['/members/m_abc', 'member-view'], ['/moderation', 'moderation-view']]) {
        window.history.pushState({}, '', address);
        const view = render(<App />);
        expect(await screen.findByTestId(id), address).toBeInTheDocument();
        expect(screen.queryByTestId('map-view')).not.toBeInTheDocument();
        view.unmount();
      }
      window.history.pushState({}, '', '/members/m_abc');
      render(<App />);
      expect((await screen.findByTestId('member-view')).dataset.id).toBe('m_abc');
    });

    it("starts a bare / on Home and writes it as /home, and moves between Home, Discover and Opportunities from the header with each a step of its own", async () => {
      window.history.pushState({}, '', '/');
      render(<App />);
      expect(await screen.findByTestId('home-view')).toBeInTheDocument();
      await waitFor(() => expect(window.location.pathname).toBe('/home'));
      await userEvent.click(screen.getByText('trigger-home-discover'));
      expect(await screen.findByRole('heading', { level: 1, name: 'Startup gallery.' })).toBeInTheDocument();
      expect(window.location.pathname).toBe('/discover');
      expect(place('Discover')).toHaveAttribute('aria-current', 'page');
      await userEvent.click(place('Opportunities'));
      expect(await screen.findByTestId('jobs-view')).toBeInTheDocument();
      expect(window.location.pathname).toBe('/jobs');
      window.history.back();
      expect(await screen.findByRole('heading', { level: 1, name: 'Startup gallery.' })).toBeInTheDocument();
      window.history.back();
      expect(await screen.findByTestId('home-view')).toBeInTheDocument();
    });

    it("moves between the tabs of Discover and of Opportunities without leaving the place", async () => {
      render(<App />);
      const discover = within(screen.getByRole('navigation', { name: 'Discover' }));
      expect(discover.getByRole('link', { name: 'Startups' })).toHaveAttribute('aria-current', 'page');
      await userEvent.click(discover.getByRole('link', { name: 'People' }));
      expect(await screen.findByTestId('discover-people-view')).toBeInTheDocument();
      expect(window.location.pathname).toBe('/discover/people');
      await userEvent.click(screen.getByText('trigger-people-startups'));
      expect(await screen.findByRole('heading', { level: 1, name: 'Find your people.' })).toBeInTheDocument();
      await userEvent.click(place('Opportunities'));
      await userEvent.click(await screen.findByText('trigger-jobs-close'));
      await screen.findByRole('heading', { level: 1, name: 'Find your people.' });
    });

    it("keeps the search and filters of Discover while the visitor is on another page, and brings them back", async () => {
      window.history.pushState({}, '', '/discover?sector=AI&view=map');
      render(<App />);
      await waitFor(() => expect(fetchMarkers).toHaveBeenCalledWith({ ...EMPTY, sector: 'AI' }, expect.anything()));
      await userEvent.click(place('Opportunities'));
      await screen.findByTestId('jobs-view');
      await userEvent.click(screen.getByText('trigger-jobs-close'));
      await waitFor(() => expect(window.location.search).toBe('?sector=AI&view=map'));
      expect(await screen.findByTestId('map-view')).toBeInTheDocument();
    });

    it('opens a curated list at /lists/<slug> as a list of its companies, with a banner that says what it is', async () => {
      window.history.pushState({}, '', '/lists/au-fintech');
      render(<App />);
      expect(await screen.findByRole('region', { name: 'List: Australian Fintech Startups' })).toBeInTheDocument();
      await waitFor(() => expect(fetchStartupPage).toHaveBeenLastCalledWith({ ...EMPTY, sector: 'Fintech' }, expect.objectContaining({ offset: 0 })));
      expect(screen.queryByTestId('map-view')).not.toBeInTheDocument();
      expect(window.location.pathname).toBe('/lists/au-fintech'); // the address stays the list's own
      expect(window.location.search).toBe('');
    });

    it('leaves the list\'s address, and drops its banner, once a filter is changed: it is no longer that list', async () => {
      window.history.pushState({}, '', '/lists/au-fintech');
      render(<App />);
      await screen.findByRole('region', { name: 'List: Australian Fintech Startups' });
      await userEvent.click(screen.getByRole('button', { name: 'All cities' })); // the gallery's bar has the city (the filters drawer no longer repeats it)
      await userEvent.click(within(screen.getByRole('group', { name: 'City' })).getByRole('checkbox', { name: /Sydney/ }));
      await waitFor(() => expect(screen.queryByRole('region', { name: /^List:/ })).not.toBeInTheDocument());
      await waitFor(() => expect(at()).toBe('/discover?sector=Fintech&city=Sydney'));
    });

    it('says so when a link names a list there is not', async () => {
      window.history.pushState({}, '', '/lists/no-such-list');
      render(<App />);
      expect(await screen.findByText('This list does not exist.')).toBeInTheDocument();
    });

    it('chooses a list from Lists: its address is the list\'s own, and Back goes to the map', async () => {
      render(<App />);
      await userEvent.click((await openMenu()).getByText('Collections'));
      await userEvent.click(screen.getByText('trigger-apply-list'));
      expect(await screen.findByRole('region', { name: 'List: Australian Fintech Startups' })).toBeInTheDocument();
      expect(window.location.pathname).toBe('/lists/au-fintech');
      window.history.back();
      await waitFor(() => expect(screen.getByTestId('map-view')).toBeInTheDocument());
      expect(window.location.pathname).toBe('/discover');
    });

    it('goes back and forward between pages: the page and the filters come from the address again', async () => {
      render(<App />);
      await userEvent.click(place('Opportunities'));
      expect(screen.getByTestId('jobs-view')).toBeInTheDocument();
      window.history.back();
      await waitFor(() => expect(screen.getByTestId('map-view')).toBeInTheDocument());
      window.history.forward();
      await waitFor(() => expect(screen.getByTestId('jobs-view')).toBeInTheDocument());
    });

    it('tells the tab and search engines what a company page is: title, description, address and structured data', async () => {
      fetchStartup.mockImplementation(async (slug) => ({ ...company, slug }));
      render(<App />);
      await userEvent.click(await screen.findByText('trigger-select'));
      await waitFor(() => expect(document.title).toBe('Canva · Australian Startup Map'));
      expect(document.querySelector('meta[name="description"]').getAttribute('content')).toBe('Design for everyone');
      expect(document.querySelector('link[rel="canonical"]').getAttribute('href')).toBe(`${window.location.origin}/startup/canva`);
      const ld = JSON.parse(document.querySelector('script[data-page-jsonld]').textContent);
      expect(ld).toMatchObject({ '@type': 'Organization', name: 'Canva', url: 'https://canva.com', founder: [{ '@type': 'Person', name: 'Melanie Perkins' }] });
      await userEvent.click(screen.getByText('trigger-detail-close'));
      await waitFor(() => expect(document.querySelector('script[data-page-jsonld]')).toBeNull());
    });
  });

  describe('the map\'s page: the city, the sector, the company\'s card and the phone\'s sheet', () => {
    afterEach(() => { vi.unstubAllGlobals(); });
    const CITIES = summaryOf({ count: 41, topCities: [{ city: 'Sydney', count: 30 }, { city: 'Melbourne', count: 11 }] });
    const withCities = () => { fetchSummary.mockResolvedValue(CITIES); fetchMeta.mockResolvedValue({ ...meta, cities: ['Melbourne', 'Sydney', 'Unknown'] }); };
    const where = () => screen.getByRole('button', { name: /^City: Australia/ });
    const pickCity = async (city) => {
      await userEvent.click(where());
      await userEvent.click(within(screen.getByRole('group', { name: 'Choose a city' })).getByRole('button', { name: new RegExp(`^${city}`) }));
    };

    it('narrows everything to a city picked from the toolbar\'s menu, the map included, and says so in the results heading', async () => {
      withCities();
      render(<App />);
      await waitFor(() => expect(fetchSummary).toHaveBeenCalledTimes(2));
      expect(screen.getByRole('heading', { name: 'Explore Australia' })).toBeInTheDocument();
      await pickCity('Melbourne');
      await waitFor(() => expect(fetchMarkers).toHaveBeenLastCalledWith({ ...EMPTY, city: 'Melbourne' }, expect.anything()));
      await waitFor(() => expect(screen.getByTestId('map-view').dataset.scope).toBe('Melbourne'));
      expect(screen.getByRole('button', { name: 'City: Melbourne' })).toHaveTextContent('Melbourne'); // the city button in the toolbar
      expect(screen.getByRole('heading', { name: 'Explore Melbourne' })).toBeInTheDocument();
      expect(window.location.search).toBe('?city=Melbourne&view=map');
    });

    it('has no dock of cities on the map: the cities are in the toolbar\'s menu', async () => {
      withCities();
      render(<App />);
      await waitFor(() => expect(fetchSummary).toHaveBeenCalledTimes(2));
      expect(screen.queryByRole('navigation', { name: 'Explore cities' })).not.toBeInTheDocument();
    });

    it('has a menu of every city, with how many each has, and "All of Australia" to leave one', async () => {
      withCities();
      render(<App />);
      await waitFor(() => expect(fetchSummary).toHaveBeenCalledTimes(2));
      await userEvent.click(where());
      const menu = screen.getByRole('group', { name: 'Choose a city' });
      expect(within(menu).getAllByRole('button').map((b) => b.textContent)).toEqual(['All of Australia41', 'Sydney30', 'Melbourne11']); // no "Unknown"
      await userEvent.click(within(menu).getByRole('button', { name: /^Sydney/ }));
      await waitFor(() => expect(fetchMarkers).toHaveBeenLastCalledWith({ ...EMPTY, city: 'Sydney' }, expect.anything()));
      expect(screen.queryByRole('group', { name: 'Choose a city' })).not.toBeInTheDocument(); // it closes

      await userEvent.click(screen.getByRole('button', { name: 'City: Sydney' }));
      await userEvent.click(within(screen.getByRole('group', { name: 'Choose a city' })).getByRole('button', { name: /^All of Australia/ }));
      await waitFor(() => expect(fetchMarkers).toHaveBeenLastCalledWith(EMPTY, expect.anything()));
    });

    it('filters by sector from the Filters panel, counts it on the Filters button, and takes it off with its chip', async () => {
      render(<App />);
      await waitFor(() => expect(fetchMarkers).toHaveBeenCalled());
      expect(screen.queryByRole('button', { name: /^Sector/ })).not.toBeInTheDocument(); // the toolbar has no sector menu while startups are shown: the panel has it
      await openFilters();
      await tick('Sector', 'Fintech');
      await waitFor(() => expect(fetchMarkers).toHaveBeenLastCalledWith({ ...EMPTY, sector: 'Fintech' }, expect.anything()));
      expect(screen.getByRole('button', { name: /^Filters/ })).toHaveTextContent('1');
      await userEvent.click(screen.getByRole('button', { name: 'Remove filter: Sector Fintech' }));
      await waitFor(() => expect(fetchMarkers).toHaveBeenLastCalledWith(EMPTY, expect.anything()));
    });

    it('counts any other filter on the Filters button', async () => {
      window.history.pushState({}, '', '/discover?stage=Seed&hiring=yes&view=map');
      render(<App />);
      await waitFor(() => expect(fetchMarkers).toHaveBeenCalled());
      expect(screen.getByRole('button', { name: /^Filters/ })).toHaveTextContent('2');
    });

    describe('a company picked on the map', () => {
      const cardOf = async () => screen.findByRole('region', { name: 'Canva' });

      it('opens its preview beside its mark at once with what the pin knows, and lights its row in the results', async () => {
        const { container } = render(<App />);
        await userEvent.click(await screen.findByText('trigger-pin'));
        const card = await cardOf();
        expect(screen.getByTestId('preview-slot')).toContainElement(card); // MapView draws it beside the mark
        expect(JSON.parse(screen.getByTestId('map-view').dataset.previewAt)).toEqual({ lat: -33.8, lng: 151.2 });
        expect(within(card).getByText('Canva')).toBeInTheDocument();
        expect(within(card).getByText('AI · Sydney')).toBeInTheDocument(); // its sector and its place, and the logo and the name above them
        expect(within(card).queryByText('Verified office')).not.toBeInTheDocument(); // how well its place is known is on its own page
        expect(within(card).queryByText('Hiring')).not.toBeInTheDocument();
        expect(screen.getByTestId('map-view').dataset.selected).toBe('Canva'); // its mark is drawn as the open one
        await waitFor(() => expect(container.querySelector('.xc-list [aria-current="true"]')).toHaveTextContent('Canva')); // and its row beside the map
        // a preview opens as the pin (above) and adds what the record says (its description, its website, its sources) as it arrives; it is never waited for
        await waitFor(() => expect(fetchStartup).toHaveBeenCalledWith('canva', expect.anything()));
        expect(fetchStartup).toHaveBeenCalledTimes(1);
        expect(screen.queryByTestId('startup-detail-panel')).not.toBeInTheDocument(); // a pin opens a preview, not the company
      });

      it('opens the company from the preview, and puts the preview away', async () => {
        render(<App />);
        await userEvent.click(await screen.findByText('trigger-pin'));
        await userEvent.click(within(await cardOf()).getByRole('button', { name: 'View company' }));
        expect(await screen.findByTestId('startup-detail-panel')).toHaveTextContent('Canva');
        expect(screen.queryByRole('region', { name: 'Canva' })).not.toBeInTheDocument();
        expect(window.location.pathname).toBe('/startup/canva');
      });

      it('has no save button of its own (saving is from the company\'s row beside the map and from its page), and the row saves the company in this browser', async () => {
        render(<App />);
        await userEvent.click(await screen.findByText('trigger-pin'));
        const card = await cardOf();
        expect(within(card).queryByRole('button', { name: /Save Canva|saved/ })).not.toBeInTheDocument();
        const save = await screen.findByRole('button', { name: 'Save Canva' }); // its row in the results
        expect(save).toHaveAttribute('aria-pressed', 'false');
        await userEvent.click(save);
        expect(screen.getByRole('button', { name: 'Remove Canva from saved' })).toHaveAttribute('aria-pressed', 'true');
        expect(JSON.parse(localStorage.getItem('auStartupTracked'))).toEqual(['Canva']);
        await userEvent.click(screen.getByRole('button', { name: 'Remove Canva from saved' }));
        expect(JSON.parse(localStorage.getItem('auStartupTracked'))).toEqual([]);
      });

      it('puts the preview away from its own button, with Escape, with a press on the bare map, and when what is shown changes', async () => {
        render(<App />);
        await userEvent.click(await screen.findByText('trigger-pin'));
        await userEvent.click(within(await cardOf()).getByRole('button', { name: 'Close the preview' }));
        expect(screen.queryByRole('region', { name: 'Canva' })).not.toBeInTheDocument();

        await userEvent.click(screen.getByText('trigger-pin'));
        await cardOf();
        await userEvent.keyboard('{Escape}');
        expect(screen.queryByRole('region', { name: 'Canva' })).not.toBeInTheDocument();

        await userEvent.click(screen.getByText('trigger-pin'));
        await cardOf();
        await userEvent.click(screen.getByText('trigger-clear-pin'));
        expect(screen.queryByRole('region', { name: 'Canva' })).not.toBeInTheDocument();

        await userEvent.click(screen.getByText('trigger-pin'));
        await cardOf();
        await userEvent.type(screen.getByLabelText(/Search startups/), 'z');
        await waitFor(() => expect(screen.queryByRole('region', { name: 'Canva' })).not.toBeInTheDocument());
      });

      it('picks a company from its row in the results: the preview opens beside its mark, and the map is sent to it', async () => {
        render(<App />);
        await userEvent.click(await screen.findByRole('button', { name: /^Zeller/ }));
        expect(await screen.findByRole('region', { name: 'Zeller' })).toBeInTheDocument();
        expect(screen.getByTestId('map-view').dataset.selected).toBe('Zeller');
        expect(JSON.parse(screen.getByTestId('map-view').dataset.focus)).toMatchObject({ lat: -33.8, lng: 151.2 });
      });

      it('has no preview over the list', async () => {
        render(<App />);
        await userEvent.click(await screen.findByText('trigger-pin'));
        await cardOf();
        await userEvent.click(screen.getByRole('button', { name: 'Gallery' }));
        expect(screen.queryByRole('region', { name: 'Canva' })).not.toBeInTheDocument();
      });

      it('has no "Report: role closed", for a company that is hiring or not: the card says one thing about the company and one way on (the report is on its page)', async () => {
        render(<App />);
        await userEvent.click(await screen.findByText('trigger-pin-quiet'));
        const quiet = await screen.findByRole('region', { name: 'Zeller' });
        expect(within(quiet).queryByRole('button', { name: 'Report: role closed' })).not.toBeInTheDocument();
        await userEvent.click(screen.getByText('trigger-clear-pin'));
        await userEvent.click(screen.getByText('trigger-pin'));
        const card = await cardOf();
        expect(within(card).queryByRole('button', { name: 'Report: role closed' })).not.toBeInTheDocument();
        expect(within(card).getAllByRole('button').map((b) => b.getAttribute('aria-label') || b.textContent.trim())).toEqual(['Close the preview', 'View company']);
        expect(within(card).queryByRole('link')).not.toBeInTheDocument(); // no website, no source
      });

      it('says nothing about hiring, for the company the pin says is hiring or any other (that is on the company\'s page)', async () => {
        render(<App />);
        await userEvent.click(await screen.findByText('trigger-pin'));
        expect(within(await cardOf()).queryByText(/hiring/i)).not.toBeInTheDocument();
        await userEvent.click(screen.getByText('trigger-clear-pin'));
        await userEvent.click(screen.getByText('trigger-pin-quiet'));
        const quiet = await screen.findByRole('region', { name: 'Zeller' });
        expect(within(quiet).queryByText(/hiring|Roles unverified|No open roles/i)).not.toBeInTheDocument();
        // (each preview asks for its company's record to add the description and the sources: 'Canva' and 'Zeller')
        await waitFor(() => expect(fetchStartup).toHaveBeenCalledTimes(2));
      });
    });

    describe('the page scrolls to the workspace when part of it is below the screen', () => {
      let scroll;
      beforeEach(() => { scroll = vi.fn(); Element.prototype.scrollIntoView = scroll; });
      afterEach(() => { delete Element.prototype.scrollIntoView; vi.restoreAllMocks(); });
      const belowTheFold = () => vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ top: 400, bottom: window.innerHeight + 600, left: 0, right: 0, width: 0, height: 0 });
      const toWorkspace = () => expect(scroll).toHaveBeenCalledWith({ block: 'start', behavior: expect.any(String) });

      it('does it for a row picked in the results, so the mark and its preview are in sight, and not when the workspace is all in view', async () => {
        render(<App />);
        await userEvent.click(await screen.findByRole('button', { name: /^Zeller/ }));
        expect(scroll).not.toHaveBeenCalledWith({ block: 'start', behavior: expect.any(String) }); // nothing is below the screen

        belowTheFold();
        await userEvent.click(screen.getByRole('button', { name: /^Canva/ }));
        toWorkspace();
      });

      it('does it on a phone when the sheet is pulled up, and when a mark is picked', async () => {
        phone();
        belowTheFold();
        render(<App />);
        const sheet = await screen.findByRole('region', { name: 'Startups on the map' });
        await userEvent.click(within(sheet).getByRole('button', { name: /companies/ }));
        toWorkspace();
        scroll.mockClear();
        await userEvent.click(screen.getByText('trigger-pin'));
        toWorkspace();
      });
    });

    describe('the way back to all of Australia', () => {
      const back = () => screen.queryByRole('button', { name: 'All Australia' });

      it('is not there on all of Australia, and is there once a city is chosen: it clears the city and sends the map home', async () => {
        withCities();
        window.history.pushState({}, '', '/discover?city=Sydney&view=map');
        render(<App />);
        await screen.findByTestId('map-view');
        await userEvent.click(back());
        await waitFor(() => expect(fetchMarkers).toHaveBeenLastCalledWith(EMPTY, expect.anything()));
        expect(JSON.parse(screen.getByTestId('map-view').dataset.focus)).toMatchObject({ home: true });
        expect(back()).toBeNull();
        window.history.pushState({}, '', '/');
      });

      it('is also there when the map has been zoomed in, with no city, and not over the list', async () => {
        render(<App />);
        await screen.findByTestId('map-view');
        expect(back()).toBeNull();
        await userEvent.click(screen.getByText('trigger-move')); // the map says it is at zoom 9
        expect(back()).not.toBeNull();
        await userEvent.click(screen.getByRole('button', { name: 'Gallery' }));
        expect(back()).toBeNull();
      });

      it('is on a phone too', async () => {
        phone();
        window.history.pushState({}, '', '/discover?city=Sydney&view=map');
        render(<App />);
        await screen.findByTestId('map-view');
        expect(back()).not.toBeNull();
        window.history.pushState({}, '', '/');
      });
    });

    describe('on a phone', () => {
      beforeEach(() => { phone(); });
      const sheet = () => screen.getByRole('region', { name: 'Startups on the map' });

      it('has the count in a bar at the foot of the map, shut, and no card beside the map', async () => {
        const { container } = render(<App />);
        await waitFor(() => expect(within(sheet()).getByText('2 companies')).toBeInTheDocument());
        expect(within(sheet()).getByText(/in Australia/)).toBeInTheDocument();
        expect(container.querySelector('.xs')).toHaveClass('xs-peek');
        expect(fetchStartupPage).not.toHaveBeenCalled(); // the list is asked for only once the sheet is pulled up
      });

      it('names the city in the bar once one is picked', async () => {
        withCities();
        render(<App />);
        await waitFor(() => expect(fetchSummary).toHaveBeenCalledTimes(2));
        await pickCity('Sydney');
        await waitFor(() => expect(within(sheet()).getByText(/in Sydney/)).toBeInTheDocument());
      });

      it('pulls up to a list of the startups, a page at a time, and shuts again', async () => {
        const { container } = render(<App />);
        await userEvent.click(within(sheet()).getByRole('button', { name: /companies/ }));
        expect(container.querySelector('.xs')).toHaveClass('xs-open');
        await waitFor(() => expect(within(sheet()).getAllByRole('button', { name: /^(Canva|Zeller)/ })).toHaveLength(2));
        expect(fetchStartupPage).toHaveBeenCalledWith(EMPTY, expect.objectContaining({ offset: 0 }));
        await userEvent.click(within(sheet()).getByRole('button', { name: /companies/, expanded: true }));
        expect(container.querySelector('.xs')).toHaveClass('xs-peek');
      });

      it('opens a startup picked from the list as a card in the same sheet, and the map is sent to its pin, clear of the sheet', async () => {
        const { container } = render(<App />);
        await userEvent.click(within(sheet()).getByRole('button', { name: /companies/ }));
        await userEvent.click(await within(sheet()).findByRole('button', { name: /^Canva/ }));
        const card = await within(sheet()).findByRole('region', { name: 'Canva' });
        expect(container.querySelector('.xs')).toHaveClass('xs-detail');
        expect(card).toHaveClass('xp-card-sheet');
        expect(JSON.parse(screen.getByTestId('map-view').dataset.focus)).toMatchObject({ lat: -33.8, lng: 151.2, inset: 445 });

        await userEvent.click(within(card).getByRole('button', { name: 'Close this panel' }));
        expect(container.querySelector('.xs')).not.toHaveClass('xs-detail');
      });

      it('opens the card in the sheet when a pin is pressed on the map, and the map is sent clear of it', async () => {
        render(<App />);
        await userEvent.click(await screen.findByText('trigger-pin'));
        expect(await within(sheet()).findByRole('region', { name: 'Canva' })).toBeInTheDocument();
        expect(JSON.parse(screen.getByTestId('map-view').dataset.focus)).toMatchObject({ lat: -33.8, lng: 151.2, inset: 445 });
      });

      it('keeps the toolbar to the city, the Map | List switch, the search and the filters, with the sectors inside the filters', async () => {
        render(<App />);
        await waitFor(() => expect(fetchMarkers).toHaveBeenCalled());
        expect(screen.getByLabelText(/Search startups/)).toHaveAttribute('placeholder', 'Search startups or investors');
        await openFilters();
        expect(screen.getByRole('complementary', { name: 'Filters and cities' })).toBeInTheDocument();
        expect(screen.getByRole('group', { name: 'Sector' })).toBeInTheDocument(); // in the panel
      });
    });
  });

  describe('the VCs on the map', () => {
    afterEach(() => { vi.unstubAllGlobals(); });
    const VC_ITEM = { id: 'oif@Sydney', slug: 'oif', name: 'OIF Ventures', type: 'venture_capital', type_label: 'Venture Capital', domain: 'oif.vc', logo: null, lat: -33.87, lng: 151.21, city: 'Sydney', state: 'NSW', place: 'Sydney, NSW', role: 'headquarters', precision: 'CITY', stages: ['Seed'], sectors: ['Software'], portfolio_count: 1 };
    const withVcs = (items = [VC_ITEM], over = {}) => fetchInvestorPins.mockResolvedValue({ total: 19, count: 19, pinned: items.length, unplaced: 6, items, ...over });
    const shown = () => screen.getByRole('group', { name: 'What the map shows' });
    const map = () => screen.getByTestId('map-view');
    const VC_FILTERS = { search: '', sector: '', stage: '', city: '' };

    it('draws the startups and the VCs together, as it opens, and asks only for what narrows the investors: the search, sector, stage and city', async () => {
      withVcs();
      render(<App />);
      await waitFor(() => expect(map()).toHaveAttribute('data-vcs', '1'));
      expect(fetchInvestorPins).toHaveBeenCalledWith(VC_FILTERS, expect.objectContaining({ signal: expect.any(AbortSignal) }));
      expect(map()).toHaveAttribute('data-show-vcs', 'true');
      expect(map()).toHaveAttribute('data-show-companies', 'true');
      expect(within(shown()).getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true');
      expect(window.location.search).toBe('?view=map'); // both is no parameter, and the map is asked for
    });

    it('moves no investor on the map page except the firms of one building, a few paces apart, so each has its logo: a firm known only to its city stays on the city\'s point, and the older map keeps its numbered mark', async () => {
      const building = { lat: -33.8636, lng: 151.2049, city: 'Sydney', precision: 'EXACT', place: '1 George Street, Sydney', role: 'office' };
      const city = { lat: -33.8688, lng: 151.2093, city: 'Sydney', precision: 'CITY' };
      const firms = [
        { ...VC_ITEM, ...building, id: 'airtree@Sydney', slug: 'airtree', name: 'AirTree' }, { ...VC_ITEM, ...building, id: 'blackbird@Sydney', slug: 'blackbird', name: 'Blackbird' },
        { ...VC_ITEM, ...city, id: 'carthona@Sydney', slug: 'carthona', name: 'Carthona Capital' }, { ...VC_ITEM, ...city, id: 'antler@Sydney', slug: 'antler', name: 'Antler' },
      ];
      withVcs(firms);
      window.history.pushState({}, '', '/map');
      const { unmount } = render(<App />);
      await waitFor(() => expect(map()).toHaveAttribute('data-vcs', '4'));
      const points = Object.fromEntries(JSON.parse(map().dataset.vcPoints).map(([id, lat, lng]) => [id, [lat, lng]]));
      expect(points['airtree@Sydney']).toEqual([-33.8636, 151.2049]); // the first of the building stays
      expect(points['blackbird@Sydney']).not.toEqual([-33.8636, 151.2049]); // the other is a few paces off
      expect(Math.hypot((points['blackbird@Sydney'][0] + 33.8636) * 111320, (points['blackbird@Sydney'][1] - 151.2049) * 111320 * Math.cos((33.8636 * Math.PI) / 180))).toBeLessThan(40);
      expect(points['carthona@Sydney']).toEqual([-33.8688, 151.2093]); // known only to its city: not moved...
      expect(points['antler@Sydney']).toEqual([-33.8688, 151.2093]); // ...nor is any other
      // all four are in the rows beside the map, the two without a street address too
      for (const name of ['AirTree', 'Blackbird', 'Carthona Capital', 'Antler']) expect(await screen.findByRole('button', { name: new RegExp(`^${name}`) })).toBeInTheDocument();
      unmount();
      window.history.pushState({}, '', '/discover?view=map');
      render(<App />);
      await waitFor(() => expect(map()).toHaveAttribute('data-vcs', '4'));
      const older = JSON.parse(map().dataset.vcPoints);
      expect(older.map(([, lat, lng]) => `${lat},${lng}`)).toEqual(firms.map((f) => `${f.lat},${f.lng}`)); // as they were
    });

    it('picks an investor from the rows beside the map as it always did when it has a mark (a verified street address): its card, and the map goes to it', async () => {
      withVcs([{ ...VC_ITEM, precision: 'EXACT', place: '1 George Street, Sydney', role: 'office' }]);
      window.history.pushState({}, '', '/map');
      render(<App />);
      await userEvent.click(await screen.findByRole('button', { name: /^OIF Ventures/ }));
      expect(await screen.findByRole('region', { name: 'OIF Ventures' })).toBeInTheDocument();
      expect(JSON.parse(map().dataset.focus)).toMatchObject({ lat: -33.87, lng: 151.21 });
      expect(screen.queryByTestId('investors-view')).not.toBeInTheDocument();
    });

    it('opens the page of an investor known only to its city when its row is picked: it has no mark to light, and the map is not sent to a city\'s point or given a card there', async () => {
      withVcs([VC_ITEM]); // a city, no street address
      window.history.pushState({}, '', '/map');
      render(<App />);
      await userEvent.click(await screen.findByRole('button', { name: /^OIF Ventures/ }));
      const view = await screen.findByTestId('investors-view');
      expect(JSON.parse(view.dataset.route)).toEqual({ kind: 'investor', slug: 'oif' });
      expect(screen.queryByRole('region', { name: 'OIF Ventures' })).not.toBeInTheDocument();
    });

    it('picks the verified office of a firm that also has a city-level mark: its row names both places and opens the office\'s card', async () => {
      withVcs([{ ...VC_ITEM, id: 'oif@Perth', city: 'Perth', lat: -31.95, lng: 115.86, precision: 'CITY' }, { ...VC_ITEM, precision: 'EXACT', place: '1 George Street, Sydney', role: 'office' }]);
      window.history.pushState({}, '', '/map');
      render(<App />);
      const row = await screen.findByRole('button', { name: /^OIF Ventures/ });
      expect(row).toHaveTextContent('Perth, Sydney');
      await userEvent.click(row);
      expect(await screen.findByRole('region', { name: 'OIF Ventures' })).toBeInTheDocument();
      expect(JSON.parse(map().dataset.focus)).toMatchObject({ lat: -33.87, lng: 151.21 }); // Sydney's office, not Perth's city point
    });

    it('passes the search, sector, stage and city to the investors, and not the filters that are about startups', async () => {
      withVcs();
      window.history.pushState({}, '', '/discover?search=fin&sector=AI&stage=Seed&city=Sydney&show=vcs&remote=remote&view=map');
      render(<App />);
      await waitFor(() => expect(fetchInvestorPins).toHaveBeenCalledWith({ search: 'fin', sector: 'AI', stage: 'Seed', city: 'Sydney' }, expect.anything()));
    });

    it('shows only the startups from Startups, asks for no investors, and writes it in the address', async () => {
      withVcs();
      render(<App />);
      await waitFor(() => expect(map()).toHaveAttribute('data-vcs', '1'));
      await userEvent.click(within(shown()).getByRole('button', { name: 'Startups' }));
      await waitFor(() => expect(map()).toHaveAttribute('data-vcs', '0'));
      expect(map()).toHaveAttribute('data-show-vcs', 'false');
      expect(map()).toHaveAttribute('data-show-companies', 'true');
      await waitFor(() => expect(window.location.search).toBe('?view=map&show=startups'));
      fetchInvestorPins.mockClear();
      await userEvent.type(screen.getByLabelText(/Search startups/), 'z');
      await waitFor(() => expect(fetchMarkers).toHaveBeenLastCalledWith({ ...EMPTY, search: 'z', orgType: 'startup' }, expect.anything())); // Startups is the startup type: the address says show=startups, the question orgType=startup
      expect(fetchInvestorPins).not.toHaveBeenCalled();
    });

    it('shows only the VCs from VCs: no startup is drawn, the menus offer what investors state, and the address says so', async () => {
      withVcs();
      fetchInvestorMeta.mockResolvedValue({ sectors: [{ value: 'Technology', count: 9 }], stages: [{ value: 'Seed', count: 8 }] });
      render(<App />);
      await userEvent.click(within(shown()).getByRole('button', { name: 'Investors' }));
      await waitFor(() => expect(map()).toHaveAttribute('data-show-companies', 'false'));
      expect(map()).toHaveAttribute('data-show-vcs', 'true');
      await waitFor(() => expect(window.location.search).toBe('?view=map&show=vcs'));
      await waitFor(() => expect(fetchInvestorMeta).toHaveBeenCalledTimes(1));
      await userEvent.click(screen.getByRole('button', { name: /^Sector/ }));
      expect(within(screen.getByRole('group', { name: 'Sector' })).getByRole('checkbox', { name: /Technology/ })).toBeInTheDocument();
      expect(within(screen.getByRole('group', { name: 'Sector' })).queryByRole('checkbox', { name: 'Fintech' })).not.toBeInTheDocument(); // not a startup's sector
      await userEvent.click(screen.getByRole('button', { name: /^Stage/ }));
      await userEvent.click(within(screen.getByRole('group', { name: 'Stage' })).getByRole('checkbox', { name: /Seed/ }));
      await waitFor(() => expect(fetchInvestorPins).toHaveBeenLastCalledWith({ ...VC_FILTERS, stage: 'Seed' }, expect.anything()));
      expect(screen.getByLabelText(/Search/)).toHaveAttribute('placeholder', 'Search investors');
    });

    it('opens as the address says: ?show=vcs shows the VCs, ?show=startups the startups, and anything else both', async () => {
      withVcs();
      window.history.pushState({}, '', '/discover?show=vcs&view=map');
      const first = render(<App />);
      await screen.findByTestId('map-view');
      expect(within(shown()).getByRole('button', { name: 'Investors' })).toHaveAttribute('aria-pressed', 'true');
      first.unmount();
      cleanup();
      window.history.pushState({}, '', '/discover?show=startups&view=map');
      fetchInvestorPins.mockClear();
      const second = render(<App />);
      await screen.findByTestId('map-view');
      expect(within(shown()).getByRole('button', { name: 'Startups' })).toHaveAttribute('aria-pressed', 'true');
      expect(fetchInvestorPins).not.toHaveBeenCalled();
      second.unmount();
      cleanup();
      window.history.pushState({}, '', '/discover?show=rubbish&view=map');
      render(<App />);
      await screen.findByTestId('map-view');
      expect(within(shown()).getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true');
    });

    it('leaves the VCs off while a filter that is about startups alone is on, when both are shown, and keeps them when only they are', async () => {
      withVcs();
      window.history.pushState({}, '', '/discover?hiring=yes&view=map');
      render(<App />);
      await screen.findByTestId('map-view');
      expect(map()).toHaveAttribute('data-show-vcs', 'false');
      expect(fetchInvestorPins).not.toHaveBeenCalled();
      await userEvent.click(within(shown()).getByRole('button', { name: 'Investors' }));
      await waitFor(() => expect(map()).toHaveAttribute('data-show-vcs', 'true'));
      await waitFor(() => expect(fetchInvestorPins).toHaveBeenCalled());
    });

    it('says on the map when no VC matches, with only the VCs on, and how many more have no city; and says nothing over the startups', async () => {
      withVcs([], { count: 5, pinned: 0, unplaced: 5 });
      window.history.pushState({}, '', '/discover?show=vcs&view=map');
      const first = render(<App />);
      expect(await screen.findByText('No venture capital firm with a city on file matches. 5 more match but have no city we can place.')).toBeInTheDocument();
      first.unmount();
      cleanup();
      window.history.pushState({}, '', '/');
      render(<App />);
      await waitFor(() => expect(fetchInvestorPins).toHaveBeenCalled());
      expect(screen.queryByText(/No venture capital firm with a city on file matches/)).not.toBeInTheDocument();
    });

    it('carries on with no investors when they cannot be fetched', async () => {
      fetchInvestorPins.mockRejectedValue(new Error('down'));
      render(<App />);
      await waitFor(() => expect(fetchInvestorPins).toHaveBeenCalled());
      expect(map()).toHaveAttribute('data-vcs', '0');
      expect(map()).toHaveAttribute('data-count', '2');
    });

    describe('a VC picked on the map', () => {
      const VC_PIN = 'trigger-vc-pin';
      const INVESTOR = {
        slug: 'oif', name: 'OIF Ventures', type_label: 'Venture Capital', website: 'https://oif.vc', description: 'Backs software founders.', sectors: ['Software'], stages: ['Seed'], other_offices: [],
        verified_at: new Date().toISOString(), portfolio: [{ company: { slug: 'canva', name: 'Canva', city: 'Sydney', sector: 'AI', website: 'https://canva.com' } }, { company: { slug: 'zzz', name: 'Zzz', city: 'Perth', sector: 'AI', website: '' } }],
      };
      beforeEach(() => { fetchInvestor.mockResolvedValue(INVESTOR); });

      it('opens its preview beside its mark, as an investor, with its place and how well that place is known, and the map is not sent clear of a side panel', async () => {
        const { container } = render(<App />);
        await userEvent.click(await screen.findByText(VC_PIN));
        const card = await screen.findByRole('region', { name: 'OIF Ventures' });
        expect(screen.getByTestId('preview-slot')).toContainElement(card);
        expect(within(card).getByText('Venture capital · Sydney')).toBeInTheDocument();
        expect(within(card).getByText('VC')).toBeInTheDocument(); // the badge
        expect(within(card).queryByText(/City-level|address on file/)).not.toBeInTheDocument(); // how well its place is known is on its own page
        expect(fetchStartup).not.toHaveBeenCalled(); // an investor is not a company
        expect(map().dataset.selected).toBe('OIF Ventures'); // its mark is drawn as the open one
        expect(container.querySelector('.xc-list [aria-current="true"]')).toHaveTextContent('OIF Ventures'); // and its row beside the map
        const focus = JSON.parse(map().dataset.focus);
        expect(focus).toMatchObject({ lat: -33.87, lng: 151.21 });
        expect(focus.insetRight).toBeUndefined();
        expect(focus.inset).toBeUndefined();
      });

      it('saves the investor in this browser, in the same list as the investors\' page, from its row beside the map', async () => {
        render(<App />);
        await userEvent.click(await screen.findByText(VC_PIN));
        const panel = await screen.findByRole('region', { name: 'OIF Ventures' });
        expect(within(panel).queryByRole('button', { name: /Save OIF Ventures/ })).not.toBeInTheDocument();
        await userEvent.click(await screen.findByRole('button', { name: 'Save OIF Ventures' }));
        expect(JSON.parse(localStorage.getItem('auStartupSavedInvestors'))).toEqual(['oif']);
        expect(screen.getByRole('button', { name: 'Remove OIF Ventures from saved' })).toHaveAttribute('aria-pressed', 'true');
        await userEvent.click(screen.getByRole('button', { name: 'Remove OIF Ventures from saved' }));
        expect(JSON.parse(localStorage.getItem('auStartupSavedInvestors'))).toEqual([]);
      });

      it('opens the investor\'s own page in the app from "View investor profile"', async () => {
        render(<App />);
        await userEvent.click(await screen.findByText(VC_PIN));
        await userEvent.click(await screen.findByRole('button', { name: /View investor profile/ }));
        const view = await screen.findByTestId('investors-view');
        expect(JSON.parse(view.dataset.route)).toEqual({ kind: 'investor', slug: 'oif' });
      });

      it('goes to the pin of a portfolio company when it has one (the map moves to it and its panel opens), and opens its page when it has none', async () => {
        phone(); // the portfolio is in the panel of the phone's sheet; on a wide screen the preview has the one way on, the investor's profile
        render(<App />);
        await userEvent.click(await screen.findByText(VC_PIN));
        const sheet = screen.getByRole('region', { name: 'Startups on the map' });
        const panel = await within(sheet).findByRole('region', { name: 'OIF Ventures' });
        expect(await within(panel).findByText('Backs software founders.')).toBeInTheDocument();
        expect(within(panel).getByText('Software')).toBeInTheDocument();
        expect(within(panel).getByRole('heading', { name: 'Portfolio (2)' })).toBeInTheDocument();
        expect(fetchInvestor).toHaveBeenCalledWith('oif', expect.anything());
        await userEvent.click(await within(panel).findByRole('button', { name: /^Canva/ }));
        expect(await within(sheet).findByRole('region', { name: 'Canva' })).toBeInTheDocument(); // Canva has a pin: its panel replaces the investor's
        expect(screen.queryByRole('region', { name: 'OIF Ventures' })).not.toBeInTheDocument();
        expect(map().dataset.selected).toBe('Canva');

        await userEvent.click(screen.getByText(VC_PIN));
        await userEvent.click(await within(await screen.findByRole('region', { name: 'OIF Ventures' })).findByRole('button', { name: /^Zzz/ }));
        expect(await screen.findByTestId('startup-detail-panel')).toBeInTheDocument(); // no pin: its page, asked for by its address
        expect(fetchStartup).toHaveBeenCalledWith('zzz');
        expect(window.location.pathname).toBe('/startup/zzz');
      });

      it('is put away by its button, by Escape, by a press on the bare map, and when what is shown changes', async () => {
        render(<App />);
        await userEvent.click(await screen.findByText(VC_PIN));
        await userEvent.click(within(await screen.findByRole('region', { name: 'OIF Ventures' })).getByRole('button', { name: 'Close the preview' }));
        expect(screen.queryByRole('region', { name: 'OIF Ventures' })).not.toBeInTheDocument();
        await userEvent.click(screen.getByText(VC_PIN));
        await screen.findByRole('region', { name: 'OIF Ventures' });
        await userEvent.keyboard('{Escape}');
        expect(screen.queryByRole('region', { name: 'OIF Ventures' })).not.toBeInTheDocument();
        await userEvent.click(screen.getByText(VC_PIN));
        await screen.findByRole('region', { name: 'OIF Ventures' });
        await userEvent.click(screen.getByText('trigger-clear-pin'));
        expect(screen.queryByRole('region', { name: 'OIF Ventures' })).not.toBeInTheDocument();
        await userEvent.click(screen.getByText(VC_PIN));
        await screen.findByRole('region', { name: 'OIF Ventures' });
        await userEvent.click(within(shown()).getByRole('button', { name: 'Startups' }));
        await waitFor(() => expect(screen.queryByRole('region', { name: 'OIF Ventures' })).not.toBeInTheDocument());
      });

      it('keeps the search, the filters and the city while it opens and shuts, and when the view changes', async () => {
        window.history.pushState({}, '', '/discover?sector=AI&city=Sydney&view=map');
        render(<App />);
        await userEvent.click(await screen.findByText(VC_PIN));
        await screen.findByRole('region', { name: 'OIF Ventures' });
        await userEvent.click(screen.getByRole('button', { name: 'Close the preview' }));
        expect(window.location.search).toBe('?sector=AI&city=Sydney&view=map');
        await userEvent.click(screen.getByRole('button', { name: 'Gallery' }));
        await userEvent.click(await screen.findByRole('button', { name: 'Map' }));
        expect(window.location.search).toBe('?sector=AI&city=Sydney'); // the map page: its address has no view word
        expect(window.location.pathname).toBe('/map');
        expect(await screen.findByTestId('map-view')).toBeInTheDocument();
      });

      it('is the same panel in the phone\'s sheet, and the map is sent clear of the sheet, not of a side panel', async () => {
        vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} })));
        render(<App />);
        await userEvent.click(await screen.findByText(VC_PIN));
        const sheet = screen.getByRole('region', { name: 'Startups on the map' });
        const panel = await within(sheet).findByRole('region', { name: 'OIF Ventures' });
        expect(panel).toHaveClass('xp-card-sheet');
        expect(JSON.parse(map().dataset.focus)).toMatchObject({ lat: -33.87, lng: 151.21, inset: 445 }); // 58% of the screen (jsdom's is 768px tall), the most a sheet takes
        expect(JSON.parse(map().dataset.focus).insetRight).toBeUndefined();
      });
    });

    describe('as a list', () => {
      it('lists the VCs, one card each, instead of the startups, when only the VCs are on, and opens an investor\'s page', async () => {
        withVcs([VC_ITEM, { ...VC_ITEM, id: 'oif@Melbourne', city: 'Melbourne', lat: -37.8, lng: 144.9 }]);
        window.history.pushState({}, '', '/?show=vcs&view=list');
        render(<App />);
        expect(await screen.findByRole('heading', { name: '1 venture capital firm in Australia' })).toBeInTheDocument();
        expect(fetchStartupPage).not.toHaveBeenCalled(); // no list of startups is asked for
        expect(screen.getByText(/6 more investors match but have no city we can place/)).toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: 'OIF Ventures' }));
        expect(JSON.parse((await screen.findByTestId('investors-view')).dataset.route)).toEqual({ kind: 'investor', slug: 'oif' });
      });

      it('lists the startups, as it always did, with All or Startups on', async () => {
        withVcs();
        window.history.pushState({}, '', '/?view=list');
        render(<App />);
        await waitFor(() => expect(fetchStartupPage).toHaveBeenCalled());
        expect(screen.queryByRole('heading', { name: /venture capital firm/ })).not.toBeInTheDocument();
      });
    });

    describe('on a phone', () => {
      beforeEach(() => { phone(); });
      const sheet = () => screen.getByRole('region', { name: 'Startups on the map' });

      it('counts the startups and the VCs in the sheet\'s bar, and lists the firms after the startups', async () => {
        withVcs([{ ...VC_ITEM, precision: 'EXACT', place: '1 George Street, Sydney', role: 'office' }, { ...VC_ITEM, id: 'oif@Melbourne', city: 'Melbourne', lat: -37.8, lng: 144.9 }]);
        render(<App />);
        await waitFor(() => expect(within(sheet()).getByText(/2 companies · 1 VC/)).toBeInTheDocument());
        await userEvent.click(within(sheet()).getByRole('button', { name: /companies/ }));
        const firm = await within(sheet()).findByRole('button', { name: /^OIF Ventures/ });
        expect(firm).toHaveTextContent('Sydney, Melbourne');
        await userEvent.click(firm);
        expect(await within(sheet()).findByRole('region', { name: 'OIF Ventures' })).toBeInTheDocument();
        expect(JSON.parse(map().dataset.focus)).toMatchObject({ lat: -33.87, inset: 445 });
      });

      it('has the entity switch on a row of its own, and the VC menus under it, with only the VCs on', async () => {
        fetchInvestorMeta.mockResolvedValue({ sectors: [{ value: 'Technology', count: 9 }], stages: [{ value: 'Seed', count: 8 }] });
        window.history.pushState({}, '', '/discover?show=vcs&view=map');
        const { container } = render(<App />);
        await waitFor(() => expect(container.querySelector('.xt-vcmenus .xt-btn')).not.toBeNull());
        expect(container.querySelector('.xt-entity')).not.toBeNull();
        expect(screen.getByLabelText(/Search/)).toHaveAttribute('placeholder', 'Search investors');
      });
    });
  });

  describe('the filters that are on', () => {
    const chipsOver = () => screen.queryByRole('list', { name: 'Filters that are on' });

    it('shows each as a chip over the map, none while no filter is on, and takes a filter off with its chip', async () => {
      window.history.pushState({}, '', '/discover?sector=AI,Fintech&city=Sydney&view=map');
      render(<App />);
      expect(await screen.findByRole('list', { name: 'Filters that are on' })).toBeInTheDocument();
      // the city is not a chip: the breadcrumb in the toolbar says it, and takes it off
      expect(screen.getAllByRole('button', { name: /^Remove filter/ }).map((b) => b.getAttribute('aria-label'))).toEqual([
        'Remove filter: Sector AI', 'Remove filter: Sector Fintech',
      ]);
      await userEvent.click(screen.getByRole('button', { name: 'Remove filter: Sector Fintech' }));
      await waitFor(() => expect(fetchMarkers).toHaveBeenCalledWith({ ...EMPTY, sector: 'AI', city: 'Sydney' }, expect.anything())); // (the map page also asks for every city's pins, to count its badges)
      await waitFor(() => expect(window.location.search).toBe('?sector=AI&city=Sydney&view=map'));
      await userEvent.click(screen.getByRole('button', { name: 'Remove filter: Sector AI' }));
      await waitFor(() => expect(chipsOver()).not.toBeInTheDocument());
      await waitFor(() => expect(window.location.search).toBe('?city=Sydney&view=map'));
    });

    it('clears them all at once from Clear all, and leaves the city the visitor is on', async () => {
      window.history.pushState({}, '', '/discover?sector=AI&stage=Seed&city=Sydney&view=map');
      render(<App />);
      await userEvent.click(await screen.findByRole('button', { name: 'Clear all' }));
      await waitFor(() => expect(chipsOver()).not.toBeInTheDocument());
      await waitFor(() => expect(fetchMarkers).toHaveBeenLastCalledWith({ ...EMPTY, city: 'Sydney' }, expect.anything()));
    });

    it("is the map's other view: the gallery carries its filters to the map page and back, asking for the same startups", async () => {
      window.history.pushState({}, '', '/discover?sector=AI&city=Sydney');
      render(<App />);
      await screen.findByRole('heading', { level: 1, name: 'Startup gallery.' });
      await waitFor(() => expect(fetchStartupPage).toHaveBeenLastCalledWith({ ...EMPTY, sector: 'AI', city: 'Sydney' }, expect.anything()));
      expect(screen.getByRole('button', { name: 'Sydney' })).toBeInTheDocument(); // the bar says what is picked
      expect(screen.getByRole('button', { name: 'AI' })).toBeInTheDocument();

      await userEvent.click(screen.getByRole('button', { name: 'Map' }));
      await waitFor(() => expect(window.location.pathname + window.location.search).toBe('/map?sector=AI&city=Sydney'));
      expect(await screen.findByTestId('map-view')).toBeInTheDocument();
      await waitFor(() => expect(fetchMarkers).toHaveBeenCalledWith({ ...EMPTY, sector: 'AI', city: 'Sydney', onMap: 'yes' }, expect.anything())); // (the map page also asks for every city's pins, to count its badges)

      // "View list": the list of exactly what the map is showing, with every filter it has and its scope (only the companies the map shows) in the address and as a chip
      await userEvent.click(screen.getByRole('link', { name: 'View list' }));
      expect(await screen.findByRole('heading', { level: 1, name: 'Startup gallery.' })).toBeInTheDocument();
      expect(window.location.pathname + window.location.search).toBe('/discover?sector=AI&city=Sydney&onMap=yes');
      expect(screen.queryByTestId('map-view')).not.toBeInTheDocument();
      await waitFor(() => expect(fetchStartupPage).toHaveBeenLastCalledWith({ ...EMPTY, sector: 'AI', city: 'Sydney', onMap: 'yes' }, expect.anything()));
      expect(screen.getByRole('button', { name: 'Remove filter: Scope On the map' })).toBeInTheDocument();

      // and "Back to map" is the map as it was: the same city and sector, and no scope in its address (the map is only what it shows)
      await userEvent.click(screen.getByRole('button', { name: 'Back to map' }));
      await waitFor(() => expect(window.location.pathname + window.location.search).toBe('/map?sector=AI&city=Sydney'));
      expect(await screen.findByTestId('map-view')).toBeInTheDocument();
    });

    describe('the badge over the map page\'s map (the edition, the city and its figure, at the upper left)', () => {
      const badgeOf = async () => { await waitFor(() => expect(document.querySelector('.at-over')).not.toBeNull()); return within(document.querySelector('.at-over')); };
      const pickFromBadge = async (name) => {
        const badge = await badgeOf();
        await userEvent.click(badge.getByRole('button', { name: /^City: / }));
        await userEvent.click(within(screen.getByRole('group', { name: 'Choose a city' })).getByRole('button', { name }));
      };

      it('says "National overview" under Australia, then the city and how many of its organisations have a pin, and follows each switch of city made from it', async () => {
        window.history.pushState({}, '', '/map');
        render(<App />);
        let badge = await badgeOf();
        expect(badge.getByText('The Australian edition')).toBeInTheDocument();
        expect(badge.getByRole('button', { name: 'City: Australia' })).toHaveTextContent('Australia');
        expect(badge.getByText('National overview')).toBeInTheDocument();
        expect(document.querySelector('.at-over')).not.toHaveClass('at-over-card'); // bare over the sea
        await pickFromBadge(/Sydney/);
        await waitFor(() => expect(screen.getByTestId('map-view').dataset.scope).toBe('Sydney'));
        badge = await badgeOf();
        await waitFor(() => expect(badge.getByRole('button', { name: 'City: Sydney' })).toHaveTextContent('Sydney'));
        expect(badge.getByText('2 organisations with a pin on the map')).toBeInTheDocument();
        expect(badge.queryByText('National overview')).not.toBeInTheDocument();
        expect(document.querySelector('.at-over')).toHaveClass('at-over-card'); // a card of the night over the street map
        fetchMarkers.mockResolvedValue({ total: 1, count: 1, pinned: 1, items: [pin('zeller', 'Zeller')] });
        await pickFromBadge(/Melbourne/);
        await waitFor(() => expect(screen.getByTestId('map-view').dataset.scope).toBe('Melbourne'));
        await waitFor(() => expect(within(document.querySelector('.at-over')).getByRole('button', { name: 'City: Melbourne' })).toHaveTextContent('Melbourne'));
        await waitFor(() => expect(within(document.querySelector('.at-over')).getByText('1 organisation with a pin on the map')).toBeInTheDocument());
        expect(window.location.search).toBe('?city=Melbourne');
      });

      it('follows the city picked anywhere else on the page too (the panel\'s select, the map\'s names, a link), and goes back to Australia with it', async () => {
        window.history.pushState({}, '', '/map?city=Sydney');
        render(<App />);
        const badge = await badgeOf();
        expect(badge.getByRole('button', { name: 'City: Sydney' })).toHaveTextContent('Sydney');
        await userEvent.selectOptions(screen.getByRole('combobox', { name: 'City' }), 'Melbourne'); // the panel's own select
        await waitFor(() => expect(within(document.querySelector('.at-over')).getByRole('button', { name: 'City: Melbourne' })).toBeInTheDocument());
        await userEvent.selectOptions(screen.getByRole('combobox', { name: 'City' }), '');
        await waitFor(() => expect(within(document.querySelector('.at-over')).getByText('National overview')).toBeInTheDocument());
      });

      it('is there on a phone as well (smaller, by the styles), with the city menu in it, and is not on the page that is not the map page', async () => {
        phone();
        window.history.pushState({}, '', '/map');
        const { unmount } = render(<App />);
        const badge = await badgeOf();
        expect(badge.getByText('National overview')).toBeInTheDocument();
        await userEvent.click(badge.getByRole('button', { name: 'City: Australia' }));
        await userEvent.click(within(screen.getAllByRole('group', { name: 'Choose a city' }).at(-1)).getByRole('button', { name: /Perth/ }));
        await waitFor(() => expect(screen.getByTestId('map-view').dataset.scope).toBe('Perth'));
        expect(await within(document.querySelector('.at-over')).findByText('2 organisations with a pin on the map')).toBeInTheDocument();
        unmount();
        window.history.pushState({}, '', '/discover');
        render(<App />);
        await screen.findByRole('heading', { level: 1, name: 'Startup gallery.' });
        expect(document.querySelector('.at-over')).toBeNull();
      });
    });

    it('brings the map back where it was, exactly, from the list: the centre and zoom it was left at, with the city and every filter still on', async () => {
      window.history.pushState({}, '', '/map?sector=Fintech&city=Sydney');
      render(<App />);
      const first = await screen.findByTestId('map-view');
      expect(first.dataset.restore).toBe(''); // a map that has never been left opens as a link says
      await userEvent.click(screen.getByText('trigger-move')); // the map moves: centre -33.8, 151.2, zoom 9
      await userEvent.click(screen.getByRole('link', { name: 'View list' }));
      expect(await screen.findByRole('heading', { level: 1, name: 'Startup gallery.' })).toBeInTheDocument();
      expect(screen.queryByTestId('map-view')).not.toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: 'Back to map' }));
      const back = await screen.findByTestId('map-view');
      expect(JSON.parse(back.dataset.restore)).toEqual({ lat: -33.8, lng: 151.2, zoom: 9, city: 'Sydney' });
      expect(back.dataset.scope).toBe('Sydney');
      expect(window.location.pathname + window.location.search).toBe('/map?sector=Fintech&city=Sydney');
      // and the browser's Back from the list does the same
      await userEvent.click(screen.getByRole('link', { name: 'View list' }));
      await screen.findByRole('heading', { level: 1, name: 'Startup gallery.' });
      window.history.back();
      await waitFor(() => expect(screen.getByTestId('map-view').dataset.restore).toBe('{"lat":-33.8,"lng":151.2,"zoom":9,"city":"Sydney"}'));
    });

    it('does not send the map that comes back to a company that was picked before: that was for the map that has gone', async () => {
      window.history.pushState({}, '', '/map?city=Sydney');
      render(<App />);
      await userEvent.click(await screen.findByText('trigger-pin'));
      expect(JSON.parse(screen.getByTestId('map-view').dataset.focus)).toMatchObject({ lat: -33.8, lng: 151.2 }); // picked: the map is sent to it
      await userEvent.click(screen.getByRole('link', { name: 'View list' }));
      await screen.findByRole('heading', { level: 1, name: 'Startup gallery.' });
      await userEvent.click(screen.getByRole('button', { name: 'Back to map' }));
      expect((await screen.findByTestId('map-view')).dataset.focus).toBe('');
    });

    it('does not take the map back to where it was when the city is another one: the list changed it, so the map goes where the filters now say', async () => {
      window.history.pushState({}, '', '/map?city=Sydney');
      render(<App />);
      await screen.findByTestId('map-view');
      await userEvent.click(screen.getByText('trigger-move'));
      await userEvent.click(screen.getByRole('link', { name: 'View list' }));
      await screen.findByRole('heading', { level: 1, name: 'Startup gallery.' });
      await userEvent.click(screen.getByRole('button', { name: 'Sydney' }));
      await userEvent.click(within(screen.getByRole('group', { name: 'City' })).getByRole('checkbox', { name: /Sydney/ })); // takes Sydney off: all of Australia
      await userEvent.click(screen.getByRole('button', { name: 'Back to map' }));
      const back = await screen.findByTestId('map-view');
      expect(back.dataset.scope).toBe('');
      expect(back.dataset.restore).toBe(''); // the camera was Sydney's: this is the whole country's
    });

    it('opens a company from the gallery over the gallery, and Back closes it with the filters still on', async () => {
      window.history.pushState({}, '', '/discover?sector=AI');
      render(<App />);
      const link = await screen.findByRole('link', { name: /Zeller/ });
      expect(link).toHaveAttribute('href', '/startup/zeller');
      await userEvent.click(link);
      expect(await screen.findByTestId('startup-detail-panel')).toBeInTheDocument();
      expect(window.location.pathname + window.location.search).toBe('/startup/zeller?sector=AI');
      expect(screen.getByRole('heading', { level: 1, name: 'Startup gallery.' })).toBeInTheDocument(); // the gallery is still under it

      await userEvent.click(screen.getByText('trigger-detail-close'));
      expect(screen.queryByTestId('startup-detail-panel')).not.toBeInTheDocument();
      await waitFor(() => expect(window.location.pathname + window.location.search).toBe('/discover?sector=AI'));
      expect(screen.getByRole('link', { name: /Zeller/ })).toBeInTheDocument();
    });

    it('shows them over the gallery too, in its own row, for the filters its bar does not show (an investor), and not for the ones it does (the stage, the city)', async () => {
      window.history.pushState({}, '', '/?investor=Blackbird&view=list');
      const { unmount } = render(<App />);
      const chips = await screen.findByRole('list', { name: 'Filters that are on' });
      expect(chips.closest('.startup-list-chips')).not.toBeNull();
      expect(within(chips).getByText('Blackbird')).toBeInTheDocument();
      expect(screen.queryByTestId('map-view')).not.toBeInTheDocument();
      unmount();

      window.history.pushState({}, '', '/?stage=Seed&city=Sydney&view=list');
      render(<App />);
      await screen.findByRole('heading', { level: 1, name: 'Startup gallery.' });
      expect(screen.getByRole('button', { name: 'Seed' })).toBeInTheDocument(); // the bar's own Stage menu says it
      expect(screen.queryByRole('list', { name: 'Filters that are on' })).not.toBeInTheDocument();
    });

    it('shows none over a curated list: its filters are the list', async () => {
      window.history.pushState({}, '', '/lists/au-fintech');
      render(<App />);
      await screen.findByRole('region', { name: 'List: Australian Fintech Startups' });
      expect(chipsOver()).not.toBeInTheDocument();
    });

    it('filters by several sectors at once from the drawer, and says so in the address', async () => {
      render(<App />);
      await openFilters();
      await tick('Sector', 'Fintech');
      await userEvent.click(within(screen.getByRole('group', { name: 'Sector' })).getByRole('checkbox', { name: 'AI & Data' }));
      await waitFor(() => expect(fetchMarkers).toHaveBeenLastCalledWith({ ...EMPTY, sector: 'Fintech,AI & Data' }, expect.anything()));
      await waitFor(() => expect(window.location.search).toBe('?sector=Fintech%2CAI+%26+Data&view=map'));
    });
  });
});
