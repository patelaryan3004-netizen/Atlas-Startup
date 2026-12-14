import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import MapSearch, { paletteRows } from '../../src/components/explore/MapSearch.jsx';
import { fetchSuggestions } from '../../src/api.js';

vi.mock('../../src/api.js', () => ({ fetchSuggestions: vi.fn() }));
const FOUND = { companies: [{ slug: 'canva', name: 'Canva' }], people: [{ name: 'Sam Lee', company: 'Canva' }], investors: ['Blackbird'], industries: ['AI'], locations: ['Sydney'] };

describe('the map page\'s search palette', () => {
  beforeEach(() => { fetchSuggestions.mockReset(); fetchSuggestions.mockResolvedValue(FOUND); });

  it('lists companies first, then places, sectors, investors and people', () => {
    expect(paletteRows(FOUND).map((r) => [r.kind, r.label])).toEqual([['company', 'Canva'], ['city', 'Sydney'], ['sector', 'AI'], ['investor', 'Blackbird'], ['search', 'Sam Lee']]);
    expect(paletteRows(null)).toEqual([]);
  });

  it('opens with Ctrl+K, is walked with the arrows, picks with Enter and gives focus back', async () => {
    const onPick = vi.fn();
    render(<MapSearch onPick={onPick} />);
    expect(screen.queryByRole('dialog')).toBeNull();
    await userEvent.keyboard('{Control>}k{/Control}');
    const box = screen.getByRole('combobox', { name: 'Search a startup, city or sector' });
    expect(box).toHaveFocus();
    await userEvent.type(box, 'syd');
    expect(await screen.findByRole('option', { name: 'Canva' })).toHaveAttribute('aria-selected', 'true');
    await userEvent.keyboard('{ArrowDown}');
    expect(screen.getByRole('option', { name: 'Sydney' })).toHaveAttribute('aria-selected', 'true');
    await userEvent.keyboard('{Enter}');
    expect(onPick).toHaveBeenCalledWith('city', 'Sydney');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('button', { name: /Search a startup, city or sector/ })).toHaveFocus();
  });

  it('closes with Escape and says when nothing matches', async () => {
    fetchSuggestions.mockResolvedValue({ companies: [], people: [], investors: [], industries: [], locations: [] });
    render(<MapSearch onPick={() => {}} />);
    await userEvent.click(screen.getByRole('button', { name: /Search a startup/ }));
    await userEvent.type(screen.getByRole('combobox'), 'zzz');
    expect(await screen.findByText(/No matches for/)).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
