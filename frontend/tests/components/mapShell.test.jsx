import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import MapStats from '../../src/components/explore/MapStats.jsx';
import ListToggle from '../../src/components/explore/ListToggle.jsx';

describe('the counts in the map page\'s top bar', () => {
  it('shows the figures it is given, and no pill for one that is unknown or none', () => {
    const { rerender, container } = render(<MapStats companies={1426} investors={13} />);
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['1,426 companies', '13 investors']);
    rerender(<MapStats companies={1} investors={0} />);
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['1 company']);
    rerender(<MapStats companies={undefined} investors={0} />);
    expect(container).toBeEmptyDOMElement();
  });
  it('counts investors alone when investors are all that is shown', () => {
    render(<MapStats companies={400} investors={13} entity="vcs" />);
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['13 investors']);
  });
});

describe('the button that puts the map\'s list away', () => {
  it('says which way it goes and asks for the other state', async () => {
    const onToggle = vi.fn();
    const { rerender } = render(<ListToggle open onToggle={onToggle} />);
    const hide = screen.getByRole('button', { name: 'Hide list' });
    expect(hide).toHaveAttribute('aria-expanded', 'true');
    await userEvent.click(hide);
    expect(onToggle).toHaveBeenLastCalledWith(false);
    rerender(<ListToggle open={false} onToggle={onToggle} />);
    await userEvent.click(screen.getByRole('button', { name: 'Show list' }));
    expect(onToggle).toHaveBeenLastCalledWith(true);
  });
});

describe('the filters pill, with the list away', () => {
  it('is there only when the list is away, says how many filters are on, and opens them', async () => {
    const onToggleFilters = vi.fn();
    const { rerender } = render(<ListToggle open onToggle={() => {}} onToggleFilters={onToggleFilters} filterCount={2} />);
    expect(screen.queryByRole('button', { name: /Filters/ })).toBeNull();
    rerender(<ListToggle open={false} onToggle={() => {}} onToggleFilters={onToggleFilters} filterCount={2} />);
    const pill = screen.getByRole('button', { name: /Filters/ });
    expect(pill).toHaveTextContent('Filters2');
    await userEvent.click(pill);
    expect(onToggleFilters).toHaveBeenCalled();
  });
});
