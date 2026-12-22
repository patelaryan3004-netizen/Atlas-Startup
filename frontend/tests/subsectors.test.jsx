import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { pruneSubsectors, flattenTree } from '../src/sectorOptions.js';
import { activeChips, withoutChip } from '../src/components/ActiveFilters.jsx';
import CheckMenu from '../src/components/explore/CheckMenu.jsx';
import { readAppRoute } from '../src/appRoute.js';

const TREE = [
  { value: 'Fintech', count: 12, subs: [{ value: 'payments', label: 'Payments', count: 7 }, { value: 'lending', label: 'Lending & Credit', count: 5 }] },
  { value: 'Health & Biotech', count: 9, subs: [{ value: 'medtech', label: 'Medtech & Devices', count: 9 }] },
];

describe('the subcategories under a sector', () => {
  it('flattens the tree, each subcategory knowing its sector', () => {
    expect(flattenTree(TREE).map((s) => [s.value, s.parent])).toEqual([['payments', 'Fintech'], ['lending', 'Fintech'], ['medtech', 'Health & Biotech']]);
    expect(flattenTree(undefined)).toEqual([]);
  });
  it('keeps only the subcategories of a sector that is still chosen, and none when no sector is', () => {
    expect(pruneSubsectors('payments,medtech', 'Fintech', TREE)).toBe('payments');
    expect(pruneSubsectors('payments,medtech', 'Fintech,Health & Biotech', TREE)).toBe('payments,medtech');
    expect(pruneSubsectors('payments', '', TREE)).toBe('');
    expect(pruneSubsectors('', 'Fintech', TREE)).toBe('');
    expect(pruneSubsectors('payments', 'Education', TREE)).toBe('');
  });
});

describe('the subcategory chip', () => {
  it('says the subcategory by its name, and takes off only that one', () => {
    const subs = flattenTree(TREE);
    const filters = { sector: 'Fintech', subsector: 'payments,lending' };
    expect(activeChips(filters, [], subs).filter((c) => c.key === 'subsector').map((c) => c.text ?? c.label ?? c.value)).toEqual(expect.arrayContaining([expect.stringMatching(/Payments|payments/), expect.stringMatching(/Lending/)]));
    expect(withoutChip(filters, { key: 'subsector', value: 'payments' }).subsector).toBe('lending');
  });
  it('takes the subcategories off with the last sector chip', () => {
    expect(withoutChip({ sector: 'Fintech', subsector: 'payments' }, { key: 'sector', value: 'Fintech' })).toMatchObject({ sector: '', subsector: '' });
    expect(withoutChip({ sector: 'Fintech,Education', subsector: 'payments' }, { key: 'sector', value: 'Education' })).toMatchObject({ sector: 'Fintech', subsector: 'payments' });
  });
});

describe('the Subcategory menu', () => {
  it('is not there until there is something to choose, and reads a chosen subcategory by its name', async () => {
    const { rerender, container } = render(<CheckMenu label="Subcategory" allLabel="All subcategories" options={[]} value="" onChange={() => {}} noun="subcategories" />);
    expect(container).toBeEmptyDOMElement();
    const options = flattenTree(TREE).filter((s) => s.parent === 'Fintech');
    rerender(<CheckMenu label="Subcategory" allLabel="All subcategories" options={options} value="lending" onChange={() => {}} noun="subcategories" />);
    expect(screen.getByRole('button', { name: /Lending & Credit/ })).toBeInTheDocument();
  });
  it('offers each subcategory with how many it has, and chooses one', async () => {
    const seen = [];
    const options = flattenTree(TREE).filter((s) => s.parent === 'Fintech');
    render(<CheckMenu label="Subcategory" allLabel="All subcategories" options={options} value="" onChange={(v) => seen.push(v)} noun="subcategories" />);
    await userEvent.click(screen.getByRole('button', { name: /All subcategories/ }));
    await userEvent.click(screen.getByRole('checkbox', { name: /Payments/ }));
    expect(seen).toEqual(['payments']);
  });
});

describe('the address', () => {
  it('opens the app on a link that carries a subcategory, as it does for the other filters', () => {
    expect(readAppRoute({ pathname: '/', search: '?subsector=payments' })).toEqual({ kind: 'explore' });
  });
});
