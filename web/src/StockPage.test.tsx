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
import { StockPage, type StockItem } from './StockPage';

const flour: StockItem = { id: 1, name: 'Flour', quantity: 2, unit: 'kg' };
const oil: StockItem = {
  id: 2,
  name: 'Olive oil',
  quantity: 3,
  unit: 'bottles',
};

type Reply = [body: unknown, status?: number];

// Answers each request with the next reply for its method and URL, and records the requests.
// A reply given as a promise answers when the promise resolves.
function mockApi(replies: Record<string, (Reply | Promise<Reply>)[]>) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const key = `${init?.method ?? 'GET'} ${url}`;
    const reply = await replies[key]?.shift();
    if (!reply) throw new Error(`Unexpected request: ${key}`);
    return Response.json(reply[0], { status: reply[1] ?? 200 });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function sentBody(fetchMock: ReturnType<typeof mockApi>, key: string) {
  const call = fetchMock.mock.calls.find(
    ([url, init]) => `${init?.method ?? 'GET'} ${url}` === key,
  );
  return JSON.parse(call![1]!.body as string);
}

function renderPage() {
  render(
    <MemoryRouter>
      <StockPage />
    </MemoryRouter>,
  );
}

function rowOf(name: string) {
  return screen.getByRole('rowheader', { name }).closest('tr')!;
}

function amountOf(name: string) {
  return within(rowOf(name)).getAllByRole('cell')[0].textContent;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('stock page', () => {
  it('lists every item with its amount and unit', async () => {
    const fetchMock = mockApi({ 'GET /api/stock': [[[flour, oil]]] });

    renderPage();

    expect(screen.getByText('Loading stock…')).toBeTruthy();
    await screen.findByRole('rowheader', { name: 'Flour' });
    const rows = screen
      .getAllByRole('rowheader')
      .map((cell) => cell.textContent);
    expect(rows).toEqual(['Flour', 'Olive oil']);
    expect(within(rowOf('Olive oil')).getByText('bottles')).toBeTruthy();
    expect(amountOf('Olive oil')).toBe('3');
    expect(fetchMock).toHaveBeenCalledWith('/api/stock');
    expect(
      screen.getByRole('link', { name: 'Status' }).getAttribute('href'),
    ).toBe('/status');
  });

  it('says so when there are no items yet', async () => {
    mockApi({ 'GET /api/stock': [[[]]] });

    renderPage();

    expect(await screen.findByText(/No items yet/)).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('says so when the list cannot be loaded', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('', { status: 502 })),
    );

    renderPage();

    expect((await screen.findByRole('alert')).textContent).toMatch(
      /Could not load the stock list/,
    );
  });

  it('adds an item and shows it in the list', async () => {
    const rice: StockItem = { id: 3, name: 'Rice', quantity: 2.5, unit: 'kg' };
    const fetchMock = mockApi({
      'GET /api/stock': [[[flour]], [[flour, rice]]],
      'POST /api/stock': [[rice, 201]],
    });
    renderPage();
    await screen.findByRole('rowheader', { name: 'Flour' });

    fireEvent.change(screen.getByLabelText('Name'), {
      target: { value: 'Rice' },
    });
    fireEvent.change(screen.getByLabelText('Amount'), {
      target: { value: '2.5' },
    });
    fireEvent.change(screen.getByLabelText('Unit'), {
      target: { value: 'kg' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add item' }));

    await screen.findByRole('rowheader', { name: 'Rice' });
    expect(amountOf('Rice')).toBe('2.5');
    expect(sentBody(fetchMock, 'POST /api/stock')).toEqual({
      name: 'Rice',
      quantity: 2.5,
      unit: 'kg',
    });
    expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe('');
  });

  it('keeps the list on screen when a reload after adding fails', async () => {
    const rice: StockItem = { id: 3, name: 'Rice', quantity: 2.5, unit: 'kg' };
    const egg: StockItem = {
      id: 4,
      name: 'Eggs',
      quantity: 30,
      unit: 'pieces',
    };
    mockApi({
      'GET /api/stock': [[[flour]], [{}, 502], [[flour, rice, egg]]],
      'POST /api/stock': [
        [rice, 201],
        [egg, 201],
      ],
    });
    renderPage();
    await screen.findByRole('rowheader', { name: 'Flour' });
    const add = (name: string, amount: string, unit: string) => {
      fireEvent.change(screen.getByLabelText('Name'), {
        target: { value: name },
      });
      fireEvent.change(screen.getByLabelText('Amount'), {
        target: { value: amount },
      });
      fireEvent.change(screen.getByLabelText('Unit'), {
        target: { value: unit },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Add item' }));
    };

    add('Rice', '2.5', 'kg');

    expect((await screen.findByRole('alert')).textContent).toMatch(
      /Could not refresh the stock list/,
    );
    expect(screen.getByRole('rowheader', { name: 'Flour' })).toBeTruthy();
    expect(screen.queryByText(/Could not load the stock list/)).toBeNull();

    add('Eggs', '30', 'pieces');

    await screen.findByRole('rowheader', { name: 'Eggs' });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('suggests common units', async () => {
    mockApi({ 'GET /api/stock': [[[]]] });

    renderPage();

    const unit = screen.getByLabelText('Unit');
    const options = document.querySelectorAll(
      `#${unit.getAttribute('list')} option`,
    );
    expect([...options].map((option) => option.getAttribute('value'))).toEqual([
      'kg',
      'g',
      'L',
      'ml',
      'bottles',
      'pieces',
      'packs',
    ]);
  });

  it('shows the error when an item cannot be added', async () => {
    mockApi({
      'GET /api/stock': [[[flour]]],
      'POST /api/stock': [
        [{ message: 'flour is already on the stock list' }, 409],
      ],
    });
    renderPage();
    await screen.findByRole('rowheader', { name: 'Flour' });

    fireEvent.change(screen.getByLabelText('Name'), {
      target: { value: 'flour' },
    });
    fireEvent.change(screen.getByLabelText('Amount'), {
      target: { value: '1' },
    });
    fireEvent.change(screen.getByLabelText('Unit'), {
      target: { value: 'kg' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add item' }));

    expect((await screen.findByRole('alert')).textContent).toBe(
      'flour is already on the stock list',
    );
    // What was typed stays, so it can be corrected.
    expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe(
      'flour',
    );
  });

  it('subtracts what was used', async () => {
    const fetchMock = mockApi({
      'GET /api/stock': [[[flour, oil]]],
      'POST /api/stock/1/use': [[{ ...flour, quantity: 1.5 }]],
    });
    renderPage();
    await screen.findByRole('rowheader', { name: 'Flour' });

    fireEvent.change(screen.getByLabelText('Used amount of Flour'), {
      target: { value: '0.5' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'Subtract used amount from Flour' }),
    );

    await waitFor(() => expect(amountOf('Flour')).toBe('1.5'));
    expect(sentBody(fetchMock, 'POST /api/stock/1/use')).toEqual({
      amount: 0.5,
    });
    expect(amountOf('Olive oil')).toBe('3');
    expect(
      (screen.getByLabelText('Used amount of Flour') as HTMLInputElement).value,
    ).toBe('');
  });

  it('keeps an amount changed while an older list reload was still loading', async () => {
    const rice: StockItem = { id: 3, name: 'Rice', quantity: 2.5, unit: 'kg' };
    let answerStaleReload!: (reply: Reply) => void;
    const staleReload = new Promise<Reply>((resolve) => {
      answerStaleReload = resolve;
    });
    const fetchMock = mockApi({
      'GET /api/stock': [
        [[flour]],
        staleReload,
        [[{ ...flour, quantity: 1.5 }, rice]],
      ],
      'POST /api/stock': [[rice, 201]],
      'POST /api/stock/1/use': [[{ ...flour, quantity: 1.5 }]],
    });
    renderPage();
    await screen.findByRole('rowheader', { name: 'Flour' });

    fireEvent.change(screen.getByLabelText('Name'), {
      target: { value: 'Rice' },
    });
    fireEvent.change(screen.getByLabelText('Amount'), {
      target: { value: '2.5' },
    });
    fireEvent.change(screen.getByLabelText('Unit'), {
      target: { value: 'kg' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add item' }));
    await waitFor(() =>
      expect(
        fetchMock.mock.calls.filter(
          ([url, init]) => url === '/api/stock' && !init,
        ),
      ).toHaveLength(2),
    );

    fireEvent.change(screen.getByLabelText('Used amount of Flour'), {
      target: { value: '0.5' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'Subtract used amount from Flour' }),
    );
    await waitFor(() => expect(amountOf('Flour')).toBe('1.5'));

    answerStaleReload([[flour, rice]]);
    await screen.findByRole('button', { name: 'Add item' });
    expect(screen.getByRole('rowheader', { name: 'Rice' })).toBeTruthy();
    expect(amountOf('Flour')).toBe('1.5');
  });

  it('refuses to use more than is left, with the message from the API', async () => {
    mockApi({
      'GET /api/stock': [[[flour]]],
      'POST /api/stock/1/use': [[{ message: 'Only 2 kg left' }, 409]],
    });
    renderPage();
    await screen.findByRole('rowheader', { name: 'Flour' });

    fireEvent.change(screen.getByLabelText('Used amount of Flour'), {
      target: { value: '3' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'Subtract used amount from Flour' }),
    );

    const alert = await within(rowOf('Flour')).findByRole('alert');
    expect(alert.textContent).toBe('Only 2 kg left');
    expect(amountOf('Flour')).toBe('2');
  });

  it("clears a row's error when that row is edited again", async () => {
    mockApi({
      'GET /api/stock': [[[flour, oil]]],
      'POST /api/stock/1/use': [[{ message: 'Only 2 kg left' }, 409]],
      'POST /api/stock/2/use': [[{ message: 'Only 3 bottles left' }, 409]],
    });
    renderPage();
    await screen.findByRole('rowheader', { name: 'Flour' });

    for (const name of ['Flour', 'Olive oil']) {
      fireEvent.change(screen.getByLabelText(`Used amount of ${name}`), {
        target: { value: '9' },
      });
      fireEvent.click(
        screen.getByRole('button', {
          name: `Subtract used amount from ${name}`,
        }),
      );
      await within(rowOf(name)).findByRole('alert');
    }

    fireEvent.change(screen.getByLabelText('New total of Flour'), {
      target: { value: '5' },
    });

    expect(within(rowOf('Flour')).queryByRole('alert')).toBeNull();
    expect(within(rowOf('Olive oil')).getByRole('alert').textContent).toBe(
      'Only 3 bottles left',
    );
  });

  it("clears a row's error when its next change succeeds", async () => {
    mockApi({
      'GET /api/stock': [[[flour]]],
      'POST /api/stock/1/use': [
        [{ message: 'Only 2 kg left' }, 409],
        [{ ...flour, quantity: 1 }],
      ],
    });
    renderPage();
    await screen.findByRole('rowheader', { name: 'Flour' });
    const subtract = () =>
      fireEvent.click(
        screen.getByRole('button', { name: 'Subtract used amount from Flour' }),
      );

    fireEvent.change(screen.getByLabelText('Used amount of Flour'), {
      target: { value: '3' },
    });
    subtract();
    await within(rowOf('Flour')).findByRole('alert');

    subtract();

    await waitFor(() => expect(amountOf('Flour')).toBe('1'));
    expect(within(rowOf('Flour')).queryByRole('alert')).toBeNull();
  });

  it('shows a plain message, not the raw server error, when the API fails', async () => {
    mockApi({
      'GET /api/stock': [[[flour]]],
      'POST /api/stock/1/use': [
        [{ message: 'connect ECONNREFUSED 10.0.0.1:5432' }, 500],
      ],
    });
    renderPage();
    await screen.findByRole('rowheader', { name: 'Flour' });

    fireEvent.change(screen.getByLabelText('Used amount of Flour'), {
      target: { value: '1' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'Subtract used amount from Flour' }),
    );

    const alert = await within(rowOf('Flour')).findByRole('alert');
    expect(alert.textContent).toBe(
      'Something went wrong. Try again, or check the status page.',
    );
    expect(screen.queryByText(/ECONNREFUSED/)).toBeNull();
  });

  it('sets a new total after a restock', async () => {
    const fetchMock = mockApi({
      'GET /api/stock': [[[flour]]],
      'PATCH /api/stock/1': [[{ ...flour, quantity: 25 }]],
    });
    renderPage();
    await screen.findByRole('rowheader', { name: 'Flour' });

    fireEvent.change(screen.getByLabelText('New total of Flour'), {
      target: { value: '25' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Set total of Flour' }));

    await waitFor(() => expect(amountOf('Flour')).toBe('25'));
    expect(sentBody(fetchMock, 'PATCH /api/stock/1')).toEqual({
      quantity: 25,
    });
  });
});
