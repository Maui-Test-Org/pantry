import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { App } from './App';

function mockApi() {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) =>
      Response.json(url === '/api/stock' ? [] : { api: 'up', database: 'up' }),
    ),
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('pages', () => {
  it('opens on the stock list and links to the status page and back', async () => {
    mockApi();
    render(
      <MemoryRouter>
        <App />
      </MemoryRouter>,
    );
    expect(screen.getByRole('heading', { name: 'Stock list' })).toBeTruthy();

    fireEvent.click(screen.getByRole('link', { name: 'Status' }));
    expect(await screen.findByText('Pantry is running.')).toBeTruthy();

    fireEvent.click(
      screen.getByRole('link', { name: 'Back to the stock list' }),
    );
    expect(
      await screen.findByRole('heading', { name: 'Stock list' }),
    ).toBeTruthy();
  });

  it('shows the status page at /status', () => {
    mockApi();
    render(
      <MemoryRouter initialEntries={['/status']}>
        <App />
      </MemoryRouter>,
    );

    expect(screen.getByText('Pantry is running.')).toBeTruthy();
  });

  it('shows a not found page with a link back for an unknown address', async () => {
    mockApi();
    render(
      <MemoryRouter initialEntries={['/nope']}>
        <App />
      </MemoryRouter>,
    );

    expect(
      screen.getByRole('heading', { name: 'Page not found' }),
    ).toBeTruthy();
    fireEvent.click(
      screen.getByRole('link', { name: 'Back to the stock list' }),
    );
    expect(
      await screen.findByRole('heading', { name: 'Stock list' }),
    ).toBeTruthy();
  });
});
