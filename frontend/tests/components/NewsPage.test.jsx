import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, within, act, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('../../src/api.js', () => ({ fetchNewsFeed: vi.fn() }));

import { fetchNewsFeed } from '../../src/api.js';
import NewsPage from '../../src/components/NewsPage.jsx';

const hoursAgo = (h) => new Date(Date.now() - h * 3600000).toISOString();
const story = (id, over = {}) => ({ id, title: `Headline ${id}`, publisher: 'Daily News', url: `https://example.test/${id}`, published_at: hoursAgo(5), modified_at: null, topic: null, topic_label: null, company: null, paywall: null, excerpt: null, image: null, amount: null, ...over });
const TOPICS = [{ id: 'funding', label: 'Funding' }, { id: 'launches', label: 'Launches' }, { id: 'acquisitions', label: 'Acquisitions' }, { id: 'venture-capital', label: 'Venture capital' }, { id: 'ecosystem', label: 'Ecosystem' }];
const feed = (over = {}) => ({ window: 'recent', lead: null, supporting: [], funding_week: [], results: [], count: 0, older_count: 0, topics: {}, hasMore: false, nextOffset: null, last_checked_at: hoursAgo(2), stale: false, checked_twice_daily: false, sources: [{ name: 'Daily News', url: 'https://daily.example/' }], topic_list: TOPICS, ...over });
const photo = (id) => ({ url: `https://img.example/${id}.jpg`, alt: '' });
const licensed = (id, over = {}) => ({ id, kind: 'illustrative', label: 'Illustrative image', alt: 'A line of wind turbines on a dry hillside', focal: { x: 55, y: 35 }, base: `/img/news/${id}`, widths: [640, 1280], formats: ['avif', 'webp'], width: 1920, height: 1080, credit: { text: 'Photo: Ed Dunens', url: 'https://commons.wikimedia.org/wiki/File:Waubra.jpg', license: 'CC BY 2.0', license_url: 'https://creativecommons.org/licenses/by/2.0/' }, ...over });
const link = (id) => screen.findByRole('link', { name: new RegExp(`^Headline ${id}\\b`) });

describe('NewsPage', () => {
  beforeEach(() => { vi.clearAllMocks(); });
  afterEach(() => { vi.useRealTimers(); });

  it('has the "News" masthead with the half sun, the supporting line, a topic row and search, and none of the old wording', async () => {
    fetchNewsFeed.mockResolvedValue(feed({ results: [story('a')] }));
    const { container } = render(<NewsPage />);
    expect(await screen.findByRole('heading', { level: 1, name: 'News' })).toBeInTheDocument();
    expect(container.querySelector('h1 .news-sun')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByText('From Australia’s startup community')).toBeInTheDocument();
    const tabs = within(screen.getByRole('navigation', { name: 'Topics' })).getAllByRole('button').map((b) => b.textContent);
    expect(tabs).toEqual(['Latest', 'Funding', 'Launches', 'Acquisitions', 'Venture capital', 'Ecosystem']);
    expect(screen.getByRole('button', { name: 'Latest' })).toHaveAttribute('aria-current', 'true');
    expect(screen.getByRole('searchbox', { name: 'Search headlines or companies' })).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/six hours|kept for|Get the latest|live feed|exclusive|breaking|trending/i);
  });

  it('shows the last check quietly, and "Checked twice daily" only when the server says the schedule has run', async () => {
    fetchNewsFeed.mockResolvedValue(feed({ results: [story('a')] }));
    const first = render(<NewsPage />);
    expect(await screen.findByText(/Last checked/)).toBeInTheDocument();
    expect(screen.queryByText(/Checked twice daily/)).toBeNull();
    first.unmount();
    fetchNewsFeed.mockResolvedValue(feed({ results: [story('a')], checked_twice_daily: true }));
    render(<NewsPage />);
    expect(await screen.findByText(/Checked twice daily/)).toBeInTheDocument();
  });

  it('warns only when the last check is overdue, and says so when it has never been made', async () => {
    fetchNewsFeed.mockResolvedValue(feed({ results: [story('a')], stale: true, last_checked_at: hoursAgo(80) }));
    const first = render(<NewsPage />);
    expect(await screen.findByText(/The news has not been updated since/)).toBeInTheDocument();
    first.unmount();
    fetchNewsFeed.mockResolvedValue(feed({ stale: true, last_checked_at: null }));
    render(<NewsPage />);
    expect(await screen.findByText('The news has not been checked yet.')).toBeInTheDocument();
    expect(screen.getByText('No stories to show yet.')).toBeInTheDocument();
  });

  it('shows a loading skeleton while the news is on its way', async () => {
    let resolve;
    fetchNewsFeed.mockReturnValue(new Promise((r) => { resolve = r; }));
    render(<NewsPage />);
    expect(screen.getByRole('status', { name: 'Loading the news' })).toBeInTheDocument();
    await act(async () => { resolve(feed({ results: [story('a')] })); });
    await link('a');
    expect(screen.queryByRole('status', { name: 'Loading the news' })).toBeNull();
  });

  it('lays out the lead beside a panel and three stories beneath it, with a typographic layout when there is no picture', async () => {
    fetchNewsFeed.mockResolvedValue(feed({
      lead: story('lead', { topic_label: 'Funding', amount: '$62m' }),
      supporting: [story('s1', { topic_label: 'Launches' }), story('s2', { topic_label: 'Ecosystem' })],
      results: [story('r1', { topic_label: 'Funding' }), story('r2'), story('r3')],
    }));
    const { container } = render(<NewsPage />);
    const lead = await screen.findByRole('article', { name: /Headline lead/ });
    expect(lead).toHaveClass('news-lead-type');
    expect(within(lead).getByRole('heading', { level: 2, name: /Headline lead/ })).toBeInTheDocument();
    expect(within(lead).getByText('$62m')).toBeInTheDocument(); // the amount sticker
    expect(within(lead).getByRole('link', { name: /Read “Headline lead” at Daily News/ })).toHaveTextContent('Read at Daily News ↗');
    const trio = screen.getByRole('region', { name: 'More top stories' });
    const tiles = [...trio.querySelectorAll('.news-t')];
    expect(tiles.map((t) => t.querySelector('h3').textContent.replace(/ \(opens in a new tab\)/, ''))).toEqual(['Headline s1', 'Headline s2', 'Headline r1']); // two supporting stories and the next of the list
    expect(tiles.map((t) => t.className.match(/news-t-(ink|paper|photo)/)[1])).toEqual(['paper', 'ink', 'paper']);
    expect(container.querySelectorAll('.news-photo')).toHaveLength(0); // no empty image box
    // the three are not repeated in the list below
    const rows = [...container.querySelectorAll('.news-row')].map((r) => r.querySelector('.news-row-title').textContent);
    expect(rows.join()).toMatch(/Headline r2/);
    expect(rows.join()).not.toMatch(/Headline (r1|s1|s2|lead)/);
  });

  it('shows a picture only when the server sent one, with the publisher\'s caption or an empty alt, and falls back to type when it will not load', async () => {
    fetchNewsFeed.mockResolvedValue(feed({
      lead: story('lead', { topic_label: 'Funding', image: { url: 'https://img.example/lead.jpg', alt: 'Two founders at a desk' } }),
      supporting: [story('s1', { image: photo('s1') }), story('s2')],
      results: [story('r1', { image: photo('r1') }), story('r2', { image: photo('r2') })],
    }));
    const { container } = render(<NewsPage />);
    await screen.findByRole('article', { name: /Headline lead/ });
    const imgs = [...container.querySelectorAll('img.news-photo')];
    expect(imgs).toHaveLength(4); // the lead, one trio story, one more trio story, one row
    expect(imgs[0]).toHaveAttribute('alt', 'Two founders at a desk');
    expect(imgs[1]).toHaveAttribute('alt', '');
    expect(imgs.every((i) => i.getAttribute('referrerpolicy') === 'no-referrer' && i.getAttribute('loading') === 'lazy')).toBe(true);
    expect(container.querySelector('.news-lead')).toHaveClass('news-lead-photo');
    fireEvent.error(imgs[0]);
    await waitFor(() => expect(container.querySelector('.news-lead')).toHaveClass('news-lead-type'));
    expect(container.querySelector('.news-lead .news-sun-xl')).not.toBeNull(); // the half sun stands in for the picture
    expect(container.querySelectorAll('img.news-photo')).toHaveLength(3);
  });

  it('shows an approved licensed photograph from this site, responsive, with its label and a credit linked to the creator and the licence', async () => {
    fetchNewsFeed.mockResolvedValue(feed({ lead: story('lead', { topic_label: 'Funding', photo: licensed('waubra-wind-farm-2020') }), supporting: [story('s1', { photo: licensed('mount-majura-solar-farm-2024', { label: 'File photo, 2 June 2017' }) })], results: [story('r1')] }));
    const { container } = render(<NewsPage />);
    const lead = await screen.findByRole('article', { name: /Headline lead/ });
    expect(lead).toHaveClass('news-lead-photo');
    const img = lead.querySelector('picture img');
    expect(img).toHaveAttribute('src', '/img/news/waubra-wind-farm-2020-1280.webp');
    expect(img).toHaveAttribute('alt', 'A line of wind turbines on a dry hillside');
    expect(img).toHaveAttribute('width', '1920');
    expect(img.style.objectPosition).toBe('55% 35%');
    expect(lead.querySelector('source[type="image/avif"]')).toHaveAttribute('srcset', '/img/news/waubra-wind-farm-2020-640.avif 640w, /img/news/waubra-wind-farm-2020-1280.avif 1280w');
    expect(lead.querySelector('source[type="image/webp"]')).toHaveAttribute('srcset', expect.stringContaining('-640.webp 640w'));
    const credit = lead.querySelector('.news-credit');
    expect(credit).toHaveTextContent('Illustrative image');
    expect(within(credit).getByRole('link', { name: 'Photo: Ed Dunens' })).toHaveAttribute('href', 'https://commons.wikimedia.org/wiki/File:Waubra.jpg');
    expect(within(credit).getByRole('link', { name: 'CC BY 2.0' })).toHaveAttribute('href', 'https://creativecommons.org/licenses/by/2.0/');
    // a trio story carries its own caption, with a file photograph's date
    const tile = container.querySelector('.news-t-photo');
    expect(tile.querySelector('figcaption, .news-credit')).toHaveTextContent('File photo, 2 June 2017');
    // the small index rows have no room for a credit, so they never draw a licensed photograph
    expect(container.querySelectorAll('.news-row picture')).toHaveLength(0);
  });

  it('prefers the publisher\'s own picture when one is permitted, and refuses a photograph address that is not one of this site\'s own', async () => {
    fetchNewsFeed.mockResolvedValue(feed({
      lead: story('lead', { image: photo('lead'), photo: licensed('waubra-wind-farm-2020') }),
      supporting: [story('s1', { photo: licensed('x', { base: 'https://evil.example/img/news/x' }) }), story('s2', { photo: licensed('y', { base: '/img/other/y' }) })],
      results: [story('r1')],
    }));
    const { container } = render(<NewsPage />);
    const lead = await screen.findByRole('article', { name: /Headline lead/ });
    expect(lead.querySelector('img')).toHaveAttribute('src', 'https://img.example/lead.jpg'); // the publisher's picture, no licensed credit
    expect(lead.querySelector('.news-credit')).toBeNull();
    expect(container.querySelectorAll('.news-t picture')).toHaveLength(0); // both refused: typography
  });

  it('falls back to the typographic layout, credit and all, when a licensed photograph will not load', async () => {
    fetchNewsFeed.mockResolvedValue(feed({ lead: story('lead', { topic_label: 'Funding', photo: licensed('waubra-wind-farm-2020') }), results: [story('r1')] }));
    const { container } = render(<NewsPage />);
    const lead = await screen.findByRole('article', { name: /Headline lead/ });
    fireEvent.error(lead.querySelector('picture img'));
    await waitFor(() => expect(container.querySelector('.news-lead')).toHaveClass('news-lead-type'));
    expect(container.querySelector('.news-credit')).toBeNull();
    expect(container.querySelector('.news-lead .news-sun-xl')).not.toBeNull();
  });

  it('adapts when there are fewer than three stories under the lead, or none at all', async () => {
    fetchNewsFeed.mockResolvedValue(feed({ lead: story('lead', { topic_label: 'Funding' }), supporting: [story('s1')], results: [] }));
    const first = render(<NewsPage />);
    expect(await screen.findByRole('region', { name: 'More top stories' })).toHaveClass('news-trio-1');
    first.unmount();
    fetchNewsFeed.mockResolvedValue(feed({ lead: story('lead', { topic_label: 'Funding' }) }));
    const second = render(<NewsPage />);
    await screen.findByRole('article', { name: /Headline lead/ });
    expect(screen.queryByRole('region', { name: 'More top stories' })).toBeNull();
    second.unmount();
    fetchNewsFeed.mockResolvedValue(feed({ results: [story('r1')] }));
    render(<NewsPage />);
    await link('r1');
    expect(screen.queryByRole('article', { name: /Headline/ })).toBeNull();
    expect(screen.queryByRole('region', { name: 'More top stories' })).toBeNull();
  });

  it('says so on a quiet day, when stories exist but none qualifies for the top', async () => {
    fetchNewsFeed.mockResolvedValue(feed({ results: [story('r1')] }));
    render(<NewsPage />);
    expect(await screen.findByText('A quiet day. Here is the last fortnight.')).toBeInTheDocument();
  });

  it('lists the latest as dated rows under day headings, each with publisher and topic, and one link to the publisher', async () => {
    fetchNewsFeed.mockResolvedValue(feed({ results: [
      story('a', { topic_label: 'Funding', paywall: 'partial', excerpt: 'A short excerpt.', published_at: hoursAgo(5) }),
      story('b', { published_at: hoursAgo(5) }),
      story('c', { published_at: hoursAgo(80) }),
    ] }));
    const { container } = render(<NewsPage />);
    const a = await link('a');
    expect(a).toHaveAttribute('href', 'https://example.test/a');
    expect(a).toHaveAttribute('target', '_blank');
    expect(a).toHaveAttribute('rel', expect.stringContaining('noopener'));
    const row = a.closest('li');
    expect(row).toHaveTextContent('Daily News');
    expect(within(row).getByText('Funding')).toBeInTheDocument();
    expect(within(row).getByText('May need a subscription')).toBeInTheDocument();
    expect(within(row).getByText('A short excerpt.')).toBeInTheDocument();
    expect(row.querySelector('time')).toHaveAttribute('datetime');
    expect(row.querySelector('.news-date')).toHaveTextContent(/\d/);
    expect(within(row).getAllByRole('link')).toHaveLength(1);
    expect(container.querySelectorAll('li.news-day').length).toBe(2); // two different days
  });

  it('does not head a day twice when the funding box splits the list', async () => {
    const same = hoursAgo(5);
    fetchNewsFeed.mockResolvedValue(feed({ results: Array.from({ length: 7 }, (_, i) => story(`r${i}`, { published_at: same })), funding_week: [story('f1')] }));
    const { container } = render(<NewsPage />);
    await link('r0');
    expect(container.querySelectorAll('li.news-day')).toHaveLength(1);
  });

  it('has "Funding this week" beside the list and again after the first few stories (for a phone), without repeating the top stories, and none when there are no funding stories', async () => {
    const results = Array.from({ length: 8 }, (_, i) => story(`r${i}`));
    fetchNewsFeed.mockResolvedValue(feed({
      lead: story('lead', { topic_label: 'Funding' }), supporting: [story('s1'), story('s2')],
      results, funding_week: [story('f1', { amount: '$2.9m' }), story('r0', { amount: '$1m' })],
    }));
    const { container } = render(<NewsPage />);
    await link('lead');
    const boxes = screen.getAllByRole('region', { name: 'Funding this week' });
    expect(boxes).toHaveLength(2);
    expect(container.querySelector('.news-side .news-funding-side')).not.toBeNull();
    expect(within(boxes[0]).getByText('$2.9m')).toBeInTheDocument();
    expect(within(boxes[0]).queryByText(/Headline r0/)).toBeNull(); // r0 is one of the three under the lead
    expect(within(boxes[0]).getByText('[01]')).toBeInTheDocument();
    const inline = container.querySelector('.news-funding-inline');
    expect(inline.previousElementSibling.querySelectorAll('.news-row')).toHaveLength(4); // after the fourth story
  });

  it('leaves the funding section out when there is nothing to put in it', async () => {
    fetchNewsFeed.mockResolvedValue(feed({ results: [story('a')], funding_week: [] }));
    const { container } = render(<NewsPage />);
    await link('a');
    expect(screen.queryByRole('region', { name: 'Funding this week' })).toBeNull();
    expect(container.querySelector('.news-side')).toBeNull();
    expect(container.querySelector('.news-body')).toHaveClass('news-body-solo');
  });

  it('asks the server for a topic, and for a search once typing pauses, not for each letter', async () => {
    fetchNewsFeed.mockResolvedValue(feed({ results: [story('a')] }));
    render(<NewsPage />);
    await link('a');
    await userEvent.click(screen.getByRole('button', { name: 'Funding' }));
    await waitFor(() => expect(fetchNewsFeed).toHaveBeenLastCalledWith(expect.objectContaining({ topic: 'funding', q: '' })));
    expect(screen.getByRole('button', { name: 'Funding' })).toHaveAttribute('aria-current', 'true');
    const calls = fetchNewsFeed.mock.calls.length;
    await userEvent.type(screen.getByRole('searchbox'), 'canva');
    await waitFor(() => expect(fetchNewsFeed).toHaveBeenLastCalledWith(expect.objectContaining({ q: 'canva' })));
    expect(fetchNewsFeed.mock.calls.length - calls).toBeLessThanOrEqual(2);
  });

  it('loads more stories after the first, and offers older coverage as a separate step', async () => {
    fetchNewsFeed.mockResolvedValueOnce(feed({ results: [story('a')], hasMore: true, nextOffset: 1, older_count: 7 }));
    render(<NewsPage />);
    await link('a');
    fetchNewsFeed.mockResolvedValueOnce(feed({ results: [story('b')], hasMore: false, nextOffset: null, older_count: 7 }));
    await userEvent.click(screen.getByRole('button', { name: 'Load more' }));
    expect(await link('b')).toBeInTheDocument();
    expect(fetchNewsFeed).toHaveBeenLastCalledWith(expect.objectContaining({ offset: 1, window: 'recent' }));
    fetchNewsFeed.mockResolvedValueOnce(feed({ window: 'older', results: [story('old', { published_at: hoursAgo(24 * 30) })] }));
    await userEvent.click(screen.getByRole('button', { name: 'Browse older stories (7)' }));
    expect(await link('old')).toBeInTheDocument();
    expect(fetchNewsFeed).toHaveBeenLastCalledWith(expect.objectContaining({ window: 'older', offset: 0 }));
    expect(screen.getByRole('button', { name: 'Back to the last 14 days' })).toBeInTheDocument();
  });

  it('links a company profile only when the server matched one, and writes external text as text', async () => {
    fetchNewsFeed.mockResolvedValue(feed({ results: [
      story('a', { company: { slug: 'canva', name: 'Canva' } }),
      story('b', { title: '<img src=x onerror=alert(1)> Bold <b>claim</b>', url: 'javascript:alert(1)' }),
    ] }));
    const { container } = render(<NewsPage />);
    expect(await screen.findByRole('link', { name: 'Canva on Still Early' })).toHaveAttribute('href', '/startup/canva');
    expect(container.querySelector('img[src="x"]')).toBeNull();
    expect(container.querySelector('b')).toBeNull();
    expect(screen.getByText(/<img src=x onerror=alert\(1\)> Bold <b>claim<\/b>/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /onerror/ })).toBeNull(); // a javascript: address is not a link
  });

  it('says it is a partial view, naming the publications read', async () => {
    fetchNewsFeed.mockResolvedValue(feed({ results: [story('a')], sources: [{ name: 'Startup Daily', url: 'x' }, { name: 'InnovationAus', url: 'y' }] }));
    render(<NewsPage />);
    expect(await screen.findByText(/Read from Startup Daily and InnovationAus/)).toBeInTheDocument();
    expect(screen.getByText(/partial view of Australian startup news, not all of it/)).toBeInTheDocument();
  });

  it('says so when the news cannot be had, and when nothing matches', async () => {
    fetchNewsFeed.mockRejectedValueOnce(new Error('down'));
    const first = render(<NewsPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load the news right now');
    first.unmount();
    fetchNewsFeed.mockResolvedValue(feed());
    const { container } = render(<NewsPage />);
    await screen.findByText(/No stories to show yet/);
    expect(container.querySelector('.news-empty .news-sun')).not.toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Funding' }));
    expect(await screen.findByText('No stories match.')).toBeInTheDocument();
    await act(async () => { await userEvent.click(screen.getByRole('button', { name: 'Clear filters' })); });
    expect(screen.getByRole('button', { name: 'Latest' })).toHaveAttribute('aria-current', 'true');
  });

  it('leaves for Discover from the shared header, and names itself to the tab', async () => {
    fetchNewsFeed.mockResolvedValue(feed({ results: [story('a')] }));
    const discover = vi.fn();
    render(<NewsPage chrome={{ go: { discover } }} />);
    await link('a');
    await userEvent.click(within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', { name: 'Discover' }));
    expect(discover).toHaveBeenCalledTimes(1);
    expect(document.title).toBe('Australian startup news · Still Early');
    expect(document.querySelector('link[rel="canonical"]').getAttribute('href')).toBe(`${window.location.origin}/news`);
  });
});
