import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, within, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('../../src/api.js', () => ({ fetchNewsFeed: vi.fn() }));

import { fetchNewsFeed } from '../../src/api.js';
import NewsPage from '../../src/components/NewsPage.jsx';

const hoursAgo = (h) => new Date(Date.now() - h * 3600000).toISOString();
const story = (id, over = {}) => ({ id, title: `Headline ${id}`, publisher: 'Daily News', url: `https://example.test/${id}`, published_at: hoursAgo(5), modified_at: null, topic: null, topic_label: null, company: null, paywall: null, excerpt: null, ...over });
const TOPICS = [{ id: 'funding', label: 'Funding' }, { id: 'launches', label: 'Launches' }, { id: 'acquisitions', label: 'Acquisitions' }, { id: 'venture-capital', label: 'Venture capital' }, { id: 'ecosystem', label: 'Ecosystem' }];
const feed = (over = {}) => ({ window: 'recent', lead: null, results: [], count: 0, older_count: 0, topics: {}, hasMore: false, nextOffset: null, last_checked_at: hoursAgo(2), stale: false, sources: [{ name: 'Daily News', url: 'https://daily.example/' }], topic_list: TOPICS, ...over });

describe('NewsPage', () => {
  beforeEach(() => { vi.clearAllMocks(); });
  afterEach(() => { vi.useRealTimers(); });

  it('has the heading, subheading, topic filters and search the page is meant to have', async () => {
    fetchNewsFeed.mockResolvedValue(feed({ results: [story('a')] }));
    render(<NewsPage />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Australian startup news' })).toBeInTheDocument();
    expect(screen.getByText('Funding, launches and the people building what comes next.')).toBeInTheDocument();
    const chips = within(screen.getByRole('list', { name: 'Topics' })).getAllByRole('button').map((b) => b.textContent);
    expect(chips).toEqual(['All', 'Funding', 'Launches', 'Acquisitions', 'Venture capital', 'Ecosystem']);
    expect(screen.getByRole('searchbox', { name: 'Search headlines or companies' })).toBeInTheDocument();
  });

  it('links each story to its publisher in a new tab, with publisher, date and topic, and no implementation wording or "Get the latest" button', async () => {
    fetchNewsFeed.mockResolvedValue(feed({ results: [story('a', { topic: 'funding', topic_label: 'Funding', paywall: 'partial' })] }));
    const { container } = render(<NewsPage />);
    const link = await screen.findByRole('link', { name: /Headline a/ });
    expect(link).toHaveAttribute('href', 'https://example.test/a');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', expect.stringContaining('noopener'));
    const row = link.closest('li');
    expect(row).toHaveTextContent('Daily News');
    expect(within(row).getByText('Funding')).toBeInTheDocument();
    expect(within(row).getByText('May need a subscription')).toBeInTheDocument();
    expect(row.querySelector('time')).toHaveAttribute('datetime');
    expect(container.textContent).not.toMatch(/six hours|kept for|Get the latest|live feed/i);
    expect(screen.queryByRole('button', { name: /get the latest/i })).toBeNull();
  });

  it('shows the lead story larger, from the server\'s own choice, and nothing when there is none', async () => {
    fetchNewsFeed.mockResolvedValue(feed({ lead: story('lead', { topic: 'funding', topic_label: 'Funding' }), results: [story('b')] }));
    const first = render(<NewsPage />);
    const lead = await screen.findByRole('article');
    expect(within(lead).getByRole('heading', { level: 2, name: /Headline lead/ })).toBeInTheDocument();
    expect(first.container.textContent).not.toMatch(/most important|trending/i);
    first.unmount();
    fetchNewsFeed.mockResolvedValue(feed({ results: [story('b')] }));
    render(<NewsPage />);
    await screen.findByRole('link', { name: /Headline b/ });
    expect(screen.queryByRole('article')).toBeNull();
  });

  it('says when the news was last checked, and only warns when that is overdue', async () => {
    fetchNewsFeed.mockResolvedValue(feed({ results: [story('a')] }));
    const first = render(<NewsPage />);
    expect(await screen.findByText(/Last checked/)).toBeInTheDocument();
    expect(screen.queryByText(/has not been updated/)).toBeNull();
    first.unmount();
    fetchNewsFeed.mockResolvedValue(feed({ results: [story('a')], stale: true, last_checked_at: hoursAgo(80) }));
    render(<NewsPage />);
    expect(await screen.findByText(/The news has not been updated since/)).toBeInTheDocument();
  });

  it('asks the server for a topic, and for a search once typing pauses, not for each letter', async () => {
    fetchNewsFeed.mockResolvedValue(feed({ results: [story('a')] }));
    render(<NewsPage />);
    await screen.findByRole('link', { name: /Headline a/ });
    await userEvent.click(screen.getByRole('button', { name: 'Funding' }));
    await waitFor(() => expect(fetchNewsFeed).toHaveBeenLastCalledWith(expect.objectContaining({ topic: 'funding', q: '' })));
    expect(screen.getByRole('button', { name: 'Funding' })).toHaveAttribute('aria-pressed', 'true');
    const calls = fetchNewsFeed.mock.calls.length;
    await userEvent.type(screen.getByRole('searchbox'), 'canva');
    await waitFor(() => expect(fetchNewsFeed).toHaveBeenLastCalledWith(expect.objectContaining({ q: 'canva' })));
    expect(fetchNewsFeed.mock.calls.length - calls).toBeLessThanOrEqual(2);
  });

  it('pages: more stories load after the first, and older coverage is a separate step', async () => {
    fetchNewsFeed.mockResolvedValueOnce(feed({ results: [story('a')], hasMore: true, nextOffset: 1, older_count: 7 }));
    render(<NewsPage />);
    await screen.findByRole('link', { name: /Headline a/ });
    fetchNewsFeed.mockResolvedValueOnce(feed({ results: [story('b')], hasMore: false, nextOffset: null, older_count: 7 }));
    await userEvent.click(screen.getByRole('button', { name: 'Show more stories' }));
    expect(await screen.findByRole('link', { name: /Headline b/ })).toBeInTheDocument();
    expect(fetchNewsFeed).toHaveBeenLastCalledWith(expect.objectContaining({ offset: 1, window: 'recent' }));
    fetchNewsFeed.mockResolvedValueOnce(feed({ window: 'older', results: [story('old', { published_at: hoursAgo(24 * 30) })] }));
    await userEvent.click(screen.getByRole('button', { name: 'Browse older stories (7)' }));
    expect(await screen.findByRole('link', { name: /Headline old/ })).toBeInTheDocument();
    expect(fetchNewsFeed).toHaveBeenLastCalledWith(expect.objectContaining({ window: 'older', offset: 0 }));
    expect(screen.getByRole('button', { name: 'Back to the last 14 days' })).toBeInTheDocument();
  });

  it('puts a link to a company profile only when the server matched one, and writes external text as text', async () => {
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

  it('says so when the news cannot be had, and when there is nothing yet or nothing matches', async () => {
    fetchNewsFeed.mockRejectedValueOnce(new Error('down'));
    const first = render(<NewsPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load the news right now');
    first.unmount();
    fetchNewsFeed.mockResolvedValue(feed({ stale: true, last_checked_at: null }));
    const second = render(<NewsPage />);
    expect(await screen.findByText(/No stories to show yet/)).toBeInTheDocument();
    expect(screen.getByText('The news has not been checked yet.')).toBeInTheDocument();
    second.unmount();
    fetchNewsFeed.mockResolvedValue(feed());
    render(<NewsPage />);
    await screen.findByText(/No stories to show yet/);
    await userEvent.click(screen.getByRole('button', { name: 'Funding' }));
    expect(await screen.findByText('No stories match.')).toBeInTheDocument();
    await act(async () => { await userEvent.click(screen.getByRole('button', { name: 'Clear filters' })); });
    expect(screen.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('leaves for Discover from the shared header, and names itself to the tab', async () => {
    fetchNewsFeed.mockResolvedValue(feed({ results: [story('a')] }));
    const discover = vi.fn();
    render(<NewsPage chrome={{ go: { discover } }} />);
    await screen.findByRole('link', { name: /Headline a/ });
    await userEvent.click(within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', { name: 'Discover' }));
    expect(discover).toHaveBeenCalledTimes(1);
    expect(document.title).toBe('Australian startup news · Still Early');
    expect(document.querySelector('link[rel="canonical"]').getAttribute('href')).toBe(`${window.location.origin}/news`);
  });
});
