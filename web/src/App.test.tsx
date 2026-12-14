import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { App } from './App';

function mockApi() {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) =>
      Response.json(
        url === '/api/stock' || url === '/api/shopping-list'
          ? []
          : { api: 'up', database: 'up' },
      ),
    ),
  );
}

function renderAt(path: string) {
  mockApi();
  render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
}

function nav() {
  return screen.getByRole('navigation', { name: 'Main' });
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('pages', () => {
  it('opens on the stock list and moves between pages with the app nav', async () => {
    renderAt('/');
    expect(screen.getByRole('heading', { name: 'Stock list' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Pantry' })).toBeTruthy();
    expect(
      within(nav())
        .getByRole('link', { name: 'Stock' })
        .getAttribute('aria-current'),
    ).toBe('page');

    fireEvent.click(within(nav()).getByRole('link', { name: 'Status' }));
    expect(await screen.findByText('Pantry is running.')).toBeTruthy();
    expect(
      within(nav())
        .getByRole('link', { name: 'Status' })
        .getAttribute('aria-current'),
    ).toBe('page');

    fireEvent.click(within(nav()).getByRole('link', { name: 'Stock' }));
    expect(
      await screen.findByRole('heading', { name: 'Stock list' }),
    ).toBeTruthy();
  });

  it('opens the shopping list from the app nav, between Stock and Status', async () => {
    renderAt('/');
    const links = within(nav())
      .getAllByRole('link')
      .map((link) => link.textContent);
    expect(links).toEqual(['Stock', 'Shopping list', 'Status']);

    fireEvent.click(within(nav()).getByRole('link', { name: 'Shopping list' }));
    expect(
      await screen.findByRole('heading', { name: 'Shopping list' }),
    ).toBeTruthy();
    expect(
      within(nav())
        .getByRole('link', { name: 'Shopping list' })
        .getAttribute('aria-current'),
    ).toBe('page');
  });

  it('shows the status page at /status inside the app shell', () => {
    renderAt('/status');

    expect(screen.getByText('Pantry is running.')).toBeTruthy();
    expect(nav()).toBeTruthy();
    expect(screen.getByRole('main')).toBeTruthy();
  });

  it('shows a not found page inside the app shell, with a way back', async () => {
    renderAt('/nope');

    expect(
      within(screen.getByRole('main')).getByRole('heading', {
        name: 'Page not found',
      }),
    ).toBeTruthy();
    expect(nav()).toBeTruthy();
    fireEvent.click(
      screen.getByRole('link', { name: 'Back to the stock list' }),
    );
    expect(
      await screen.findByRole('heading', { name: 'Stock list' }),
    ).toBeTruthy();
  });
});
