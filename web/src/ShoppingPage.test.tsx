import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { ShoppingPage } from './ShoppingPage';
import type { StockItem } from './StockPage';

const eggs: StockItem = {
  id: 1,
  name: 'Eggs',
  quantity: 0,
  unit: 'pieces',
  reorderLevel: 6,
  low: false,
};
const oil: StockItem = {
  id: 2,
  name: 'Olive oil',
  quantity: 2,
  unit: 'bottles',
  reorderLevel: 3,
  low: true,
};

function renderWith(response: () => Response | Promise<Response>) {
  const fetchMock = vi.fn(async (url: string) => {
    expect(url).toBe('/api/shopping-list');
    return response();
  });
  vi.stubGlobal('fetch', fetchMock);
  render(
    <MemoryRouter>
      <ShoppingPage />
    </MemoryRouter>,
  );
  return fetchMock;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('shopping list page', () => {
  it('lists the items that need ordering, in the order the API gives them', async () => {
    const fetchMock = renderWith(() => Response.json([eggs, oil]));

    expect(await screen.findByText('Olive oil')).toBeTruthy();
    const rows = screen.getAllByRole('listitem');
    expect(
      rows.map((row) => row.querySelector('.shopping-row-name')?.textContent),
    ).toEqual(['EggsOut of stock', 'Olive oilLow']);
    expect(within(rows[0]).getByText('0 pieces left')).toBeTruthy();
    expect(within(rows[0]).getByText('Reorder at 6 pieces')).toBeTruthy();
    expect(within(rows[1]).getByText('2 bottles left')).toBeTruthy();
    expect(within(rows[1]).getByText('Reorder at 3 bottles')).toBeTruthy();
    expect(screen.getByText('2 to order, 1 out of stock')).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('says plainly when nothing needs ordering', async () => {
    renderWith(() => Response.json([]));

    expect(await screen.findByText('Nothing to order')).toBeTruthy();
    expect(
      screen.getByText('Nothing is low or out of stock right now.'),
    ).toBeTruthy();
    expect(screen.queryByRole('list')).toBeNull();
  });

  it('says so when the list cannot be loaded', async () => {
    renderWith(() => new Response('', { status: 502 }));

    expect((await screen.findByRole('alert')).textContent).toMatch(
      /Could not load the shopping list/,
    );
  });
});

it('loads only the photographed shopping item through Pantry', async () => {
  renderWith(() => Response.json([eggs, { ...oil, photoId: 'abc' }]));
  await screen.findByText('Olive oil');
  expect(document.querySelectorAll('.item-photo')).toHaveLength(1);
  expect(document.querySelector('.item-photo')?.getAttribute('src')).toBe(
    '/api/stock/2/photo?v=abc',
  );
});
