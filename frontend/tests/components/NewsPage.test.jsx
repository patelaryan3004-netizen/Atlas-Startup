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

describe('NewsPage', () => {
  beforeEach(() => { vi.clearAllMocks(); });
  afterEach(() => { vi.useRealTimers(); });

  it('has a compact header, a slim topic row and a search box, and none of the old wording', async () => {
    fetchNewsFeed.mockResolvedValue(feed({ results: [story('a')] }));
    const { container } = render(<NewsPage />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Australian startup news' })).toBeInTheDocument();
    expect(screen.getByText('Funding, launches and what comes next.')).toBeInTheDocument();
    const tabs = within(screen.getByRole('navigation', { name: 'Topics' })).getAllByRole('button').map((b) => b.textContent);
    expect(tabs).toEqual(['Latest', 'Funding', 'Launches', 'Acquisitions', 'Venture capital', 'Ecosystem']);
    expect(screen.getByRole('button', { name: 'Latest' })).toHaveAttribute('aria-current', 'true');
    expect(screen.getByRole('searchbox', { name: 'Search headlines or companies' })).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/six hours|kept for|Get the latest|live feed|exclusive|breaking|trending/i);
  });

  it('shows the last check, and "Checked twice daily" only when the server says the schedule has run', async () => {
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

  it('lays out a lead and two supporting stories, with a deliberate typographic tile when there is no picture', async () => {
    fetchNewsFeed.mockResolvedValue(feed({
      lead: story('lead', { topic_label: 'Funding', amount: '$62m' }),
      supporting: [story('s1', { topic_label: 'Launches' }), story('s2', { topic_label: 'Ecosystem' })],
      results: [story('r1')],
    }));
    const { container } = render(<NewsPage />);
    const grid = await screen.findByRole('region', { name: 'Top stories' });
    expect(grid).toHaveClass('news-grid-3');
    const lead = within(grid).getAllByRole('article')[0];
    expect(within(lead).getByRole('heading', { level: 2, name: /Headline lead/ })).toBeInTheDocument();
    expect(lead).toHaveClass('news-lead-type');
    expect(within(lead).getByText('$62m')).toBeInTheDocument();
    expect(grid.querySelectorAll('.news-support-type')).toHaveLength(2);
    expect(container.querySelectorAll('.news-photo')).toHaveLength(0); // no empty image box
  });

  it('shows a picture only when the server sent one, with the publisher\'s caption or an empty alt, and falls back to type when it will not load', async () => {
    fetchNewsFeed.mockResolvedValue(feed({
      lead: story('lead', { topic_label: 'Funding', image: { url: 'https://img.example/lead.jpg', alt: 'Two founders at a desk' } }),
      supporting: [story('s1', { topic_label: 'Launches', image: photo('s1') })],
      results: [story('r1', { image: photo('r1') })],
    }));
    const { container } = render(<NewsPage />);
    await screen.findByRole('region', { name: 'Top stories' });
    const imgs = [...container.querySelectorAll('img.news-photo')];
    expect(imgs).toHaveLength(3);
    expect(imgs[0]).toHaveAttribute('alt', 'Two founders at a desk');
    expect(imgs[1]).toHaveAttribute('alt', '');
    expect(imgs.every((i) => i.getAttribute('referrerpolicy') === 'no-referrer' && i.getAttribute('loading') === 'lazy')).toBe(true);
    expect(container.querySelector('.news-lead')).toHaveClass('news-lead-photo');
    fireEvent.error(imgs[0]);
    await waitFor(() => expect(container.querySelector('.news-lead')).toHaveClass('news-lead-type'));
    expect(container.querySelectorAll('img.news-photo')).toHaveLength(2);
  });

  it('adapts when there are fewer than three top stories, or none', async () => {
    fetchNewsFeed.mockResolvedValue(feed({ lead: story('lead', { topic_label: 'Funding' }), supporting: [story('s1')], results: [story('r1')] }));
    const first = render(<NewsPage />);
    expect(await screen.findByRole('region', { name: 'Top stories' })).toHaveClass('news-grid-2');
    first.unmount();
    fetchNewsFeed.mockResolvedValue(feed({ lead: story('lead', { topic_label: 'Funding' }), results: [story('r1')] }));
    const second = render(<NewsPage />);
    expect(await screen.findByRole('region', { name: 'Top stories' })).toHaveClass('news-grid-1');
    second.unmount();
    fetchNewsFeed.mockResolvedValue(feed({ results: [story('r1')] }));
    render(<NewsPage />);
    await screen.findByRole('link', { name: /^Headline r1/ });
    expect(screen.queryByRole('region', { name: 'Top stories' })).toBeNull();
  });

  it('lists the latest as rows, each with publisher, date, a topic, and a clear "Read at" link to the publisher', async () => {
    fetchNewsFeed.mockResolvedValue(feed({ results: [story('a', { topic_label: 'Funding', paywall: 'partial', excerpt: 'A short excerpt.' })] }));
    render(<NewsPage />);
    const link = await screen.findByRole('link', { name: /^Headline a/ });
    expect(link).toHaveAttribute('href', 'https://example.test/a');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', expect.stringContaining('noopener'));
    const row = link.closest('li');
    expect(row).toHaveTextContent('Daily News');
    expect(within(row).getByText('Funding')).toBeInTheDocument();
    expect(within(row).getByText('May need a subscription')).toBeInTheDocument();
    expect(within(row).getByText('A short excerpt.')).toBeInTheDocument();
    expect(row.querySelector('time')).toHaveAttribute('datetime');
    const read = within(row).getByRole('link', { name: /Read “Headline a” at Daily News/ });
    expect(read).toHaveAttribute('href', 'https://example.test/a');
    expect(read).toHaveTextContent('Read at Daily News ↗');
  });

  it('has "Funding this week" beside the list and again after the first few stories (for a phone), and none when there are no funding stories', async () => {
    const results = Array.from({ length: 6 }, (_, i) => story(`r${i}`));
    fetchNewsFeed.mockResolvedValue(feed({ results, funding_week: [story('f1', { amount: '$2.9m' }), story('f2')] }));
    const { container } = render(<NewsPage />);
    await screen.findByRole('link', { name: /^Headline r0/ });
    const boxes = screen.getAllByRole('region', { name: 'Funding this week' });
    expect(boxes).toHaveLength(2);
    expect(container.querySelector('.news-side .news-funding-side')).not.toBeNull();
    const inline = container.querySelector('.news-funding-inline');
    expect(inline.previousElementSibling.querySelectorAll('.news-row')).toHaveLength(4); // after the fourth story
    expect(within(boxes[0]).getByText('$2.9m')).toBeInTheDocument();
  });

  it('leaves the funding section out when there is nothing to put in it', async () => {
    fetchNewsFeed.mockResolvedValue(feed({ results: [story('a')], funding_week: [] }));
    const { container } = render(<NewsPage />);
    await screen.findByRole('link', { name: /^Headline a/ });
    expect(screen.queryByRole('region', { name: 'Funding this week' })).toBeNull();
    expect(container.querySelector('.news-side')).toBeNull();
    expect(container.querySelector('.news-body')).toHaveClass('news-body-solo');
  });

  it('asks the server for a topic, and for a search once typing pauses, not for each letter', async () => {
    fetchNewsFeed.mockResolvedValue(feed({ results: [story('a')] }));
    render(<NewsPage />);
    await screen.findByRole('link', { name: /^Headline a/ });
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
    await screen.findByRole('link', { name: /^Headline a/ });
    fetchNewsFeed.mockResolvedValueOnce(feed({ results: [story('b')], hasMore: false, nextOffset: null, older_count: 7 }));
    await userEvent.click(screen.getByRole('button', { name: 'Load more' }));
    expect(await screen.findByRole('link', { name: /^Headline b/ })).toBeInTheDocument();
    expect(fetchNewsFeed).toHaveBeenLastCalledWith(expect.objectContaining({ offset: 1, window: 'recent' }));
    fetchNewsFeed.mockResolvedValueOnce(feed({ window: 'older', results: [story('old', { published_at: hoursAgo(24 * 30) })] }));
    await userEvent.click(screen.getByRole('button', { name: 'Browse older stories (7)' }));
    expect(await screen.findByRole('link', { name: /^Headline old/ })).toBeInTheDocument();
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
    render(<NewsPage />);
    await screen.findByText(/No stories to show yet/);
    await userEvent.click(screen.getByRole('button', { name: 'Funding' }));
    expect(await screen.findByText('No stories match.')).toBeInTheDocument();
    await act(async () => { await userEvent.click(screen.getByRole('button', { name: 'Clear filters' })); });
    expect(screen.getByRole('button', { name: 'Latest' })).toHaveAttribute('aria-current', 'true');
  });

  it('leaves for Discover from the shared header, and names itself to the tab', async () => {
    fetchNewsFeed.mockResolvedValue(feed({ results: [story('a')] }));
    const discover = vi.fn();
    render(<NewsPage chrome={{ go: { discover } }} />);
    await screen.findByRole('link', { name: /^Headline a/ });
    await userEvent.click(within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', { name: 'Discover' }));
    expect(discover).toHaveBeenCalledTimes(1);
    expect(document.title).toBe('Australian startup news · Still Early');
    expect(document.querySelector('link[rel="canonical"]').getAttribute('href')).toBe(`${window.location.origin}/news`);
  });
});
