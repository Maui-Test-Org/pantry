import { StrictMode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { StatusPage } from './StatusPage';

function statusOf(label: string) {
  const row = screen.getByText(label).closest('li')!;
  return within(row).getByText(/^(Up|Down|Unknown|Checking…)$/).textContent;
}

function mockHealth(body: object, status = 200) {
  const fetchMock = vi.fn(async () => Response.json(body, { status }));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function StatusPageAt() {
  return (
    <MemoryRouter>
      <StatusPage />
    </MemoryRouter>
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('status page', () => {
  it('shows everything up when the API and database are up', async () => {
    const fetchMock = mockHealth({ api: 'up', database: 'up' });

    render(<StatusPageAt />);

    expect(screen.getByRole('heading', { name: 'Pantry' })).toBeTruthy();
    expect(screen.getByText('Pantry is running.')).toBeTruthy();
    await waitFor(() => expect(statusOf('Database')).toBe('Up'));
    expect(statusOf('Web app')).toBe('Up');
    expect(statusOf('API')).toBe('Up');
    // A relative URL keeps the request on the web app's origin, where the proxy forwards it.
    expect(fetchMock).toHaveBeenCalledWith('/api/health');
    expect(
      screen
        .getByRole('link', { name: 'Back to the stock list' })
        .getAttribute('href'),
    ).toBe('/');
  });

  it('shows the database down when the API reports it down', async () => {
    mockHealth({ api: 'up', database: 'down' }, 503);

    render(<StatusPageAt />);

    await waitFor(() => expect(statusOf('Database')).toBe('Down'));
    expect(statusOf('API')).toBe('Up');
  });

  it('shows the API down and the database unknown when the API cannot be reached', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      }),
    );

    render(<StatusPageAt />);

    await waitFor(() => expect(statusOf('API')).toBe('Down'));
    expect(statusOf('Database')).toBe('Unknown');
    expect(statusOf('Web app')).toBe('Up');
  });

  it('shows the API down and the database unknown when the proxy cannot reach the API', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('', { status: 502 })),
    );

    render(<StatusPageAt />);

    await waitFor(() => expect(statusOf('API')).toBe('Down'));
    expect(statusOf('Database')).toBe('Unknown');
  });

  it('shows the database unknown when the API answers without a health report', async () => {
    mockHealth({ statusCode: 500, error: 'Internal Server Error' }, 500);

    render(<StatusPageAt />);

    await waitFor(() => expect(statusOf('API')).toBe('Down'));
    expect(statusOf('Database')).toBe('Unknown');
  });

  it('checks again when the button is pressed', async () => {
    const fetchMock = mockHealth({ api: 'up', database: 'down' }, 503);
    render(<StatusPageAt />);
    await waitFor(() => expect(statusOf('Database')).toBe('Down'));

    fetchMock.mockImplementation(async () =>
      Response.json({ api: 'up', database: 'up' }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Check again' }));

    await waitFor(() => expect(statusOf('Database')).toBe('Up'));
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('shows the newest check when an older one finishes last', async () => {
    let finishFirst: (response: Response) => void = () => {};
    const fetchMock = vi
      .fn()
      .mockImplementationOnce(
        () => new Promise<Response>((resolve) => (finishFirst = resolve)),
      )
      .mockImplementation(async () =>
        Response.json({ api: 'up', database: 'up' }),
      );
    vi.stubGlobal('fetch', fetchMock);

    render(
      <StrictMode>
        <StatusPageAt />
      </StrictMode>,
    );
    await waitFor(() => expect(statusOf('Database')).toBe('Up'));
    finishFirst(
      Response.json({ api: 'up', database: 'down' }, { status: 503 }),
    );
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(statusOf('Database')).toBe('Up');
  });
});
