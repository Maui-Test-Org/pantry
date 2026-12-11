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

function callsTo(fetchMock: ReturnType<typeof mockApi>, key: string) {
  return fetchMock.mock.calls.filter(
    ([url, init]) => `${init?.method ?? 'GET'} ${url}` === key,
  );
}

function sentBody(fetchMock: ReturnType<typeof mockApi>, key: string) {
  return JSON.parse(callsTo(fetchMock, key)[0][1]!.body as string);
}

function renderPage() {
  render(
    <MemoryRouter>
      <StockPage />
    </MemoryRouter>,
  );
}

function rowOf(name: string) {
  return screen.getByRole('button', { name: `Update ${name}` });
}

// The row's description is its amount and unit, as a screen reader hears it after the name.
function amountOf(name: string) {
  const id = rowOf(name).getAttribute('aria-describedby')!;
  return document.getElementById(id)!.textContent;
}

function sheet() {
  return screen.getByRole('dialog');
}

function openItem(name: string) {
  // A click focuses the button in browsers but not in jsdom.
  rowOf(name).focus();
  fireEvent.click(rowOf(name));
  return sheet();
}

function typeAmount(value: string) {
  fireEvent.change(within(sheet()).getByRole('spinbutton'), {
    target: { value },
  });
}

function openAddSheet() {
  fireEvent.click(screen.getByRole('button', { name: 'Add item' }));
  return sheet();
}

function fillAddSheet(name: string, amount: string, unit: string) {
  const dialog = sheet();
  fireEvent.change(within(dialog).getByLabelText('Name'), {
    target: { value: name },
  });
  fireEvent.change(within(dialog).getByLabelText('Amount'), {
    target: { value: amount },
  });
  fireEvent.change(within(dialog).getByLabelText('Unit'), {
    target: { value: unit },
  });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Add' }));
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('stock page', () => {
  it('lists every item with its amount and unit', async () => {
    const fetchMock = mockApi({
      'GET /api/stock': [
        [[flour, oil, { ...flour, id: 3, name: 'Sugar', quantity: 0 }]],
      ],
    });

    renderPage();

    expect(screen.getByText('Loading stock…')).toBeTruthy();
    await screen.findByRole('button', { name: 'Update Flour' });
    const rows = screen
      .getAllByRole('button', { name: /^Update / })
      .map((row) => row.getAttribute('aria-label'));
    expect(rows).toEqual(['Update Flour', 'Update Olive oil', 'Update Sugar']);
    expect(amountOf('Olive oil')).toBe('3 bottles');
    expect(within(rowOf('Sugar')).getByText('Out of stock')).toBeTruthy();
    expect(within(rowOf('Flour')).queryByText('Out of stock')).toBeNull();
    expect(screen.getByText('3 items, 1 out of stock')).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledWith('/api/stock');
  });

  it('says so when there are no items yet, with a way to add the first', async () => {
    mockApi({ 'GET /api/stock': [[[]]] });

    renderPage();

    expect(await screen.findByText('No items yet')).toBeTruthy();
    expect(screen.queryByRole('list')).toBeNull();
    fireEvent.click(
      screen.getByRole('button', { name: 'Add your first item' }),
    );
    expect(sheet().getAttribute('open')).not.toBeNull();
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
    expect(
      screen.getByRole('link', { name: 'Check status' }).getAttribute('href'),
    ).toBe('/status');
  });

  it('adds an item from the add sheet and shows it in the list', async () => {
    const rice: StockItem = { id: 3, name: 'Rice', quantity: 2.5, unit: 'kg' };
    const fetchMock = mockApi({
      'GET /api/stock': [[[flour]], [[flour, rice]]],
      'POST /api/stock': [[rice, 201]],
    });
    renderPage();
    await screen.findByRole('button', { name: 'Update Flour' });

    const dialog = openAddSheet();
    expect(dialog.getAttribute('aria-labelledby')).toBe(
      within(dialog).getByRole('heading', { name: 'Add an item' }).id,
    );
    expect(document.activeElement).toBe(within(dialog).getByLabelText('Name'));
    fillAddSheet('Rice', '2.5', 'kg');

    await screen.findByRole('button', { name: 'Update Rice' });
    expect(amountOf('Rice')).toBe('2.5 kg');
    expect(sentBody(fetchMock, 'POST /api/stock')).toEqual({
      name: 'Rice',
      quantity: 2.5,
      unit: 'kg',
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('status').textContent).toBe('Added Rice');
  });

  it('suggests common units', async () => {
    mockApi({ 'GET /api/stock': [[[]]] });
    renderPage();
    await screen.findByText('No items yet');

    fireEvent.click(
      screen.getByRole('button', { name: 'Add your first item' }),
    );

    const unit = within(sheet()).getByLabelText('Unit');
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

  it('shows the error in the add sheet and keeps what was typed', async () => {
    mockApi({
      'GET /api/stock': [[[flour]]],
      'POST /api/stock': [
        [{ message: 'flour is already on the stock list' }, 409],
      ],
    });
    renderPage();
    await screen.findByRole('button', { name: 'Update Flour' });

    openAddSheet();
    fillAddSheet('flour', '1', 'kg');

    expect((await within(sheet()).findByRole('alert')).textContent).toBe(
      'flour is already on the stock list',
    );
    expect(
      (within(sheet()).getByLabelText('Name') as HTMLInputElement).value,
    ).toBe('flour');

    fireEvent.change(within(sheet()).getByLabelText('Name'), {
      target: { value: 'Flour 00' },
    });
    expect(within(sheet()).queryByRole('alert')).toBeNull();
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
    await screen.findByRole('button', { name: 'Update Flour' });

    openAddSheet();
    fillAddSheet('Rice', '2.5', 'kg');

    expect((await screen.findByRole('alert')).textContent).toMatch(
      /Could not refresh the stock list/,
    );
    expect(screen.getByRole('button', { name: 'Update Flour' })).toBeTruthy();
    expect(screen.queryByText(/Could not load the stock list/)).toBeNull();

    openAddSheet();
    fillAddSheet('Eggs', '30', 'pieces');

    await screen.findByRole('button', { name: 'Update Eggs' });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('logs what was used with a quick amount', async () => {
    const fetchMock = mockApi({
      'GET /api/stock': [[[flour, oil]]],
      'POST /api/stock/1/use': [[{ ...flour, quantity: 1 }]],
    });
    renderPage();
    await screen.findByRole('button', { name: 'Update Flour' });

    const dialog = openItem('Flour');
    expect(within(dialog).getByRole('heading', { name: 'Flour' })).toBeTruthy();
    expect(within(dialog).getByText('2 kg in stock')).toBeTruthy();
    expect(
      (within(dialog).getByRole('radio', { name: 'Used' }) as HTMLInputElement)
        .checked,
    ).toBe(true);
    expect(document.activeElement).toBe(within(dialog).getByRole('spinbutton'));
    expect(
      within(dialog)
        .getByRole('button', { name: '5 kg' })
        .hasAttribute('disabled'),
    ).toBe(true);

    fireEvent.click(within(dialog).getByRole('button', { name: '1 kg' }));
    expect(
      within(dialog)
        .getByRole('button', { name: '1 kg' })
        .getAttribute('aria-pressed'),
    ).toBe('true');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Use 1 kg' }));

    await waitFor(() => expect(amountOf('Flour')).toBe('1 kg'));
    expect(sentBody(fetchMock, 'POST /api/stock/1/use')).toEqual({ amount: 1 });
    expect(amountOf('Olive oil')).toBe('3 bottles');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('status').textContent).toBe('Used 1 kg of Flour');
    expect(document.activeElement).toBe(rowOf('Flour'));
  });

  it('logs a typed amount, and "All" uses everything that is left', async () => {
    const fetchMock = mockApi({
      'GET /api/stock': [[[flour]]],
      'POST /api/stock/1/use': [
        [{ ...flour, quantity: 1.5 }],
        [{ ...flour, quantity: 0 }],
      ],
    });
    renderPage();
    await screen.findByRole('button', { name: 'Update Flour' });

    openItem('Flour');
    typeAmount('0.5');
    fireEvent.click(screen.getByRole('button', { name: 'Use 0.5 kg' }));
    await waitFor(() => expect(amountOf('Flour')).toBe('1.5 kg'));

    openItem('Flour');
    fireEvent.click(screen.getByRole('button', { name: 'All' }));
    fireEvent.click(screen.getByRole('button', { name: 'Use 1.5 kg' }));

    await waitFor(() => expect(amountOf('Flour')).toBe('0 kg'));
    expect(within(rowOf('Flour')).getByText('Out of stock')).toBeTruthy();
    expect(
      callsTo(fetchMock, 'POST /api/stock/1/use').map(([, init]) =>
        JSON.parse(init!.body as string),
      ),
    ).toEqual([{ amount: 0.5 }, { amount: 1.5 }]);
  });

  it('sends one request when confirm is pressed twice', async () => {
    let answer!: (reply: Reply) => void;
    const fetchMock = mockApi({
      'GET /api/stock': [[[flour]]],
      'POST /api/stock/1/use': [new Promise<Reply>((r) => (answer = r))],
    });
    renderPage();
    await screen.findByRole('button', { name: 'Update Flour' });

    openItem('Flour');
    typeAmount('1');
    const form = within(sheet()).getByRole('spinbutton').closest('form')!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    answer([{ ...flour, quantity: 1 }]);

    await waitFor(() => expect(amountOf('Flour')).toBe('1 kg'));
    expect(callsTo(fetchMock, 'POST /api/stock/1/use')).toHaveLength(1);
  });

  it('closes the sheet without a change on Cancel or Escape', async () => {
    const fetchMock = mockApi({ 'GET /api/stock': [[[flour]]] });
    renderPage();
    await screen.findByRole('button', { name: 'Update Flour' });

    openItem('Flour');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(rowOf('Flour'));

    openItem('Flour');
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(document.activeElement).toBe(rowOf('Flour'));
    expect(fetchMock).toHaveBeenCalledTimes(1);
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
    await screen.findByRole('button', { name: 'Update Flour' });

    openAddSheet();
    fillAddSheet('Rice', '2.5', 'kg');
    await waitFor(() =>
      expect(callsTo(fetchMock, 'GET /api/stock')).toHaveLength(2),
    );

    openItem('Flour');
    typeAmount('0.5');
    fireEvent.click(screen.getByRole('button', { name: 'Use 0.5 kg' }));
    await waitFor(() => expect(amountOf('Flour')).toBe('1.5 kg'));

    answerStaleReload([[flour, rice]]);
    await screen.findByRole('button', { name: 'Update Rice' });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(amountOf('Flour')).toBe('1.5 kg');
  });

  it('refuses to use more than is left, with the message from the API in the sheet', async () => {
    mockApi({
      'GET /api/stock': [[[flour]]],
      'POST /api/stock/1/use': [[{ message: 'Only 2 kg left' }, 409]],
    });
    renderPage();
    await screen.findByRole('button', { name: 'Update Flour' });

    openItem('Flour');
    typeAmount('3');
    fireEvent.click(screen.getByRole('button', { name: 'Use 3 kg' }));

    const alert = await within(sheet()).findByRole('alert');
    expect(alert.textContent).toBe('Only 2 kg left');
    expect(amountOf('Flour')).toBe('2 kg');

    typeAmount('2');
    expect(within(sheet()).queryByRole('alert')).toBeNull();
  });

  it('clears the error when the next change succeeds', async () => {
    mockApi({
      'GET /api/stock': [[[flour]]],
      'POST /api/stock/1/use': [
        [{ message: 'Only 2 kg left' }, 409],
        [{ ...flour, quantity: 1 }],
      ],
    });
    renderPage();
    await screen.findByRole('button', { name: 'Update Flour' });

    openItem('Flour');
    typeAmount('3');
    const confirm = screen.getByRole('button', { name: 'Use 3 kg' });
    fireEvent.click(confirm);
    await within(sheet()).findByRole('alert');
    fireEvent.click(confirm);

    await waitFor(() => expect(amountOf('Flour')).toBe('1 kg'));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows a plain message, not the raw server error, when the API fails', async () => {
    mockApi({
      'GET /api/stock': [[[flour]]],
      'POST /api/stock/1/use': [
        [{ message: 'connect ECONNREFUSED 10.0.0.1:5432' }, 500],
      ],
    });
    renderPage();
    await screen.findByRole('button', { name: 'Update Flour' });

    openItem('Flour');
    typeAmount('1');
    fireEvent.click(screen.getByRole('button', { name: 'Use 1 kg' }));

    const alert = await within(sheet()).findByRole('alert');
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
    await screen.findByRole('button', { name: 'Update Flour' });

    openItem('Flour');
    fireEvent.click(screen.getByRole('radio', { name: 'New total' }));
    expect(screen.queryByRole('group', { name: 'Quick amounts' })).toBeNull();
    typeAmount('25');
    fireEvent.click(screen.getByRole('button', { name: 'Set to 25 kg' }));

    await waitFor(() => expect(amountOf('Flour')).toBe('25 kg'));
    expect(sentBody(fetchMock, 'PATCH /api/stock/1')).toEqual({
      quantity: 25,
    });
    expect(screen.getByRole('status').textContent).toBe('Set Flour to 25 kg');
  });
});
