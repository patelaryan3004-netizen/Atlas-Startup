import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('../../src/api.js', () => ({
  fetchNews: vi.fn(),
}));

import { fetchNews } from '../../src/api.js';
import NewsTicker from '../../src/components/NewsTicker.jsx';

const deal = {
  headline: 'Some startup raises $10M',
  meta: 'Sydney · Seed',
  url: 'https://example.com/deal',
};

const pill = () => screen.getByRole('button', { name: /^News/ });
async function expand() {
  await userEvent.click(pill());
}
async function collapse() {
  await userEvent.click(screen.getByText(/AU Startup Deals/));
}

describe('NewsTicker', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('is only a small pill until pressed: no card, no headline, no hide', async () => {
    fetchNews.mockResolvedValue({ source: 'stored', deals: [deal] });
    render(<NewsTicker visible={true} onClose={() => {}} />);

    await screen.findByText(/latest/);
    expect(pill()).toHaveTextContent('News');
    expect(pill()).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText(deal.headline)).not.toBeInTheDocument();
    expect(screen.queryByText(/AU Startup Deals/)).not.toBeInTheDocument();
    expect(screen.queryByTitle('Hide news')).not.toBeInTheDocument();
  });

  it('expands to show the headline and meta for every deal, labeling the status as the latest', async () => {
    fetchNews.mockResolvedValue({ source: 'stored', deals: [deal] });
    render(<NewsTicker visible={true} onClose={() => {}} />);
    await screen.findByText(/latest/);

    await expand();
    expect(screen.getByText(/AU Startup Deals/)).toBeInTheDocument();
    expect(screen.getByText(/● latest/)).toBeInTheDocument();
    expect(screen.getByText(deal.headline)).toBeInTheDocument();
    expect(screen.getByText(deal.meta)).toBeInTheDocument();
    expect(screen.getByText(deal.headline).closest('a')).toHaveAttribute('href', deal.url);
    expect(screen.getByRole('button', { name: /AU Startup Deals/ })).toHaveAttribute('aria-expanded', 'true');
  });

  it('says the status to a screen reader on the pill, and in a tooltip', async () => {
    fetchNews.mockResolvedValue({ source: 'stored', deals: [deal] });
    render(<NewsTicker visible={true} onClose={() => {}} />);
    expect(await screen.findByText(/latest/)).toBeInTheDocument();
    expect(pill()).toHaveAttribute('title', 'AU Startup Deals · latest');
  });

  it('says so when the stored news has not been updated recently', async () => {
    fetchNews.mockResolvedValue({ source: 'stored', deals: [deal], stale: true });
    render(<NewsTicker visible={true} onClose={() => {}} />);
    expect(await screen.findByText(/not updated recently/)).toBeInTheDocument();
  });

  it('shows "unavailable" if the fetch fails, with a muted dot', async () => {
    fetchNews.mockRejectedValue(new Error('network down'));
    const { container } = render(<NewsTicker visible={true} onClose={() => {}} />);
    expect(await screen.findByText(/unavailable/)).toBeInTheDocument();
    expect(container.querySelector('.nt-dot')).toHaveClass('nt-dot-off');
  });

  it('renders nothing when visible is false', () => {
    fetchNews.mockResolvedValue({ source: 'stored', deals: [deal] });
    const { container } = render(<NewsTicker visible={false} onClose={() => {}} />);
    expect(container.firstChild).toBeNull();
  });

  it('calls onClose when the hide button is clicked', async () => {
    fetchNews.mockResolvedValue({ source: 'stored', deals: [deal] });
    const onClose = vi.fn();
    render(<NewsTicker visible={true} onClose={onClose} />);
    await screen.findByText(/latest/);

    await expand();
    await userEvent.click(screen.getByTitle('Hide news'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('collapses again to the pill when the title is clicked a second time', async () => {
    fetchNews.mockResolvedValue({ source: 'stored', deals: [deal] });
    render(<NewsTicker visible={true} onClose={() => {}} />);
    await screen.findByText(/latest/);

    await expand();
    expect(screen.getByText(deal.headline)).toBeInTheDocument();

    await collapse();
    expect(screen.queryByText(deal.headline)).not.toBeInTheDocument();
    expect(pill()).toBeInTheDocument();
  });

  it('has no refresh button: it reads what was stored, and asking never makes the server collect', async () => {
    fetchNews.mockResolvedValue({ source: 'stored', deals: [deal] });
    render(<NewsTicker visible={true} onClose={() => {}} />);
    await screen.findByText(/latest/);
    await expand();
    expect(screen.queryByTitle('Get the latest news')).not.toBeInTheDocument();
    expect(fetchNews).toHaveBeenCalledTimes(1);
    expect(fetchNews).toHaveBeenCalledWith();
  });
});
