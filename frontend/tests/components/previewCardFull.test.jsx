import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import PreviewCard from '../../src/components/explore/PreviewCard.jsx';
import { fetchStartup } from '../../src/api.js';

vi.mock('../../src/api.js', async (actual) => ({ ...(await actual()), fetchStartup: vi.fn() }));
const PIN = { slug: 'acme', name: 'Acme', sector: 'AI', city: 'Sydney', website: 'https://acme.test' };

describe('the map page\'s company card', () => {
  it('adds the stage, the website and the founders the record has', async () => {
    fetchStartup.mockResolvedValue({ ...PIN, stage: 'Seed', founders: ['Sam Lee'], blurb: 'Makes anvils.' });
    render(<PreviewCard pin={PIN} full onOpen={() => {}} onClose={() => {}} />);
    expect(await screen.findByText('Seed')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'acme.test' })).toHaveAttribute('href', 'https://acme.test');
    expect(screen.getByRole('link', { name: 'Search LinkedIn for Sam Lee' })).toHaveAttribute('href', 'https://www.linkedin.com/search/results/people/?keywords=Sam%20Lee%20Acme');
  });
  it('leaves out what the record does not have', async () => {
    fetchStartup.mockResolvedValue({ ...PIN, stage: 'Unknown', founders: [], website: '', blurb: 'Makes anvils.' });
    render(<PreviewCard pin={{ ...PIN, website: '' }} full onOpen={() => {}} onClose={() => {}} />);
    expect(await screen.findByText('Makes anvils.')).toBeInTheDocument();
    expect(screen.queryByText('Unknown')).toBeNull();
    expect(screen.queryByText(/Founder/)).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
  });
});
