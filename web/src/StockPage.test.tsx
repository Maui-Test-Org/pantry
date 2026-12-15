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
import { parseAmount, StockPage, type StockItem } from './StockPage';

const flour: StockItem = {
  id: 1,
  name: 'Flour',
  quantity: 2,
  unit: 'kg',
  reorderLevel: null,
  low: false,
};
const oil: StockItem = {
  id: 2,
  name: 'Olive oil',
  quantity: 3,
  unit: 'bottles',
  reorderLevel: null,
  low: false,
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

// Focuses the row first, as a keyboard user's Enter would: a click does not focus a button in
// Safari, nor in jsdom.
function openItem(name: string) {
  rowOf(name).focus();
  fireEvent.click(rowOf(name));
  return sheet();
}

function amountBox() {
  return within(sheet()).getByRole('textbox') as HTMLInputElement;
}

function typeAmount(value: string) {
  fireEvent.change(amountBox(), { target: { value } });
}

function confirmButton() {
  return within(sheet()).getByRole('button', { name: /^(Use|Set)/ });
}

// jsdom lays nothing out: give the dialog the box of a bottom sheet on a 320px wide phone.
function layOutSheet() {
  sheet().getBoundingClientRect = () => new DOMRect(0, 200, 320, 400);
}

function clickBackdrop() {
  layOutSheet();
  const dialog = sheet();
  fireEvent.pointerDown(dialog, { clientX: 160, clientY: 100 });
  fireEvent.click(dialog, { clientX: 160, clientY: 100 });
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
  vi.restoreAllMocks();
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
    const rice: StockItem = {
      id: 3,
      name: 'Rice',
      quantity: 2.5,
      unit: 'kg',
      reorderLevel: null,
      low: false,
    };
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
      reorderLevel: null,
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('status').textContent).toBe('Added Rice');
  });

  it('suggests common units as buttons that fill in the unit', async () => {
    mockApi({ 'GET /api/stock': [[[]]] });
    renderPage();
    await screen.findByText('No items yet');

    fireEvent.click(
      screen.getByRole('button', { name: 'Add your first item' }),
    );

    const units = within(sheet()).getByRole('group', { name: 'Common units' });
    expect(
      within(units)
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['kg', 'g', 'L', 'ml', 'bottles', 'pieces', 'packs']);
    const unit = within(sheet()).getByLabelText('Unit') as HTMLInputElement;
    fireEvent.click(within(units).getByRole('button', { name: 'bottles' }));
    expect(unit.value).toBe('bottles');
    expect(
      within(units)
        .getByRole('button', { name: 'bottles' })
        .getAttribute('aria-pressed'),
    ).toBe('true');
    fireEvent.change(unit, { target: { value: 'crates' } });
    expect(unit.value).toBe('crates');
    expect(within(units).queryByRole('button', { pressed: true })).toBeNull();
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
    const rice: StockItem = {
      id: 3,
      name: 'Rice',
      quantity: 2.5,
      unit: 'kg',
      reorderLevel: null,
      low: false,
    };
    const egg: StockItem = {
      id: 4,
      name: 'Eggs',
      quantity: 30,
      unit: 'pieces',
      reorderLevel: null,
      low: false,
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
    // Not the amount box: on a phone that raises the keyboard over the quick amounts.
    expect(document.activeElement).toBe(
      within(dialog).getByRole('heading', { name: 'Flour' }),
    );
    const chips = within(dialog).getByRole('group', {
      name: 'Quick amounts (kg)',
    });
    expect(
      within(chips)
        .getAllByRole('button')
        .map((chip) => chip.textContent),
    ).toEqual(['1', '2', '5', 'All']);
    expect(
      within(chips).getByRole('button', { name: '5' }).hasAttribute('disabled'),
    ).toBe(true);

    fireEvent.click(within(chips).getByRole('button', { name: '1' }));
    expect(
      within(chips)
        .getByRole('button', { name: '1' })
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
    const form = amountBox().closest('form')!;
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
    const rice: StockItem = {
      id: 3,
      name: 'Rice',
      quantity: 2.5,
      unit: 'kg',
      reorderLevel: null,
      low: false,
    };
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
    expect(screen.queryByRole('group', { name: /Quick amounts/ })).toBeNull();
    expect(amountBox().getAttribute('aria-describedby')).toBeTruthy();
    expect(
      document.getElementById(amountBox().getAttribute('aria-describedby')!)!
        .textContent,
    ).toBe('Now 2 kg');
    typeAmount('25');
    fireEvent.click(screen.getByRole('button', { name: 'Set to 25 kg' }));

    await waitFor(() => expect(amountOf('Flour')).toBe('25 kg'));
    expect(sentBody(fetchMock, 'PATCH /api/stock/1')).toEqual({
      quantity: 25,
    });
    expect(screen.getByRole('status').textContent).toBe('Set Flour to 25 kg');
  });

  it('keeps the sheet open while a change is saving, and shows a failure in it', async () => {
    let answer!: (reply: Reply) => void;
    mockApi({
      'GET /api/stock': [[[flour]]],
      'POST /api/stock/1/use': [new Promise<Reply>((r) => (answer = r))],
    });
    renderPage();
    await screen.findByRole('button', { name: 'Update Flour' });

    openItem('Flour');
    typeAmount('1');
    fireEvent.click(confirmButton());

    const cancel = within(sheet()).getByRole('button', { name: 'Cancel' });
    expect(cancel.hasAttribute('disabled')).toBe(true);
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    clickBackdrop();
    // Chrome can close a dialog on Escape without a cancel event.
    (sheet() as HTMLDialogElement).close();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(sheet().hasAttribute('open')).toBe(true);

    answer([{ message: 'Only 0.5 kg left' }, 409]);
    expect((await within(sheet()).findByRole('alert')).textContent).toBe(
      'Only 0.5 kg left',
    );
    expect(cancel.hasAttribute('disabled')).toBe(false);
    fireEvent.click(cancel);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('reopens without the entry animation and puts focus back on the amount box', async () => {
    mockApi({
      'GET /api/stock': [[[flour]]],
      'PATCH /api/stock/1': [new Promise<Reply>(() => {})],
    });
    renderPage();
    await screen.findByRole('button', { name: 'Update Flour' });

    openItem('Flour');
    fireEvent.click(screen.getByRole('radio', { name: 'New total' }));
    typeAmount('25');
    fireEvent.click(screen.getByRole('button', { name: 'Set to 25 kg' }));
    // Chrome closes the dialog on Escape during the save, then the sheet reopens it.
    (sheet() as HTMLDialogElement).close();
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(sheet().hasAttribute('open')).toBe(true);
    expect(sheet().dataset.reopened).toBe('');
    expect(document.activeElement).toBe(amountBox());
  });

  it('closes on a tap outside only when it starts and ends outside the sheet', async () => {
    mockApi({ 'GET /api/stock': [[[flour]]] });
    renderPage();
    await screen.findByRole('button', { name: 'Update Flour' });
    openItem('Flour');
    layOutSheet();

    // A text selection dragged out of the sheet.
    fireEvent.pointerDown(within(sheet()).getByRole('heading'));
    fireEvent.click(sheet(), { clientX: 5, clientY: 5 });
    // The dialog's scrollbar, inside its box.
    fireEvent.pointerDown(sheet(), { clientX: 315, clientY: 300 });
    fireEvent.click(sheet(), { clientX: 315, clientY: 300 });
    expect(screen.getByRole('dialog')).toBeTruthy();

    clickBackdrop();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('accepts a comma as the decimal point and labels the button with the number', async () => {
    const fetchMock = mockApi({
      'GET /api/stock': [[[flour]]],
      'POST /api/stock/1/use': [[{ ...flour, quantity: 1.5 }]],
    });
    renderPage();
    await screen.findByRole('button', { name: 'Update Flour' });
    openItem('Flour');

    expect(amountBox().getAttribute('inputmode')).toBe('decimal');
    expect(confirmButton().textContent).toBe('Use');
    expect(confirmButton().hasAttribute('disabled')).toBe(true);
    typeAmount('05');
    expect(confirmButton().textContent).toBe('Use 5 kg');
    typeAmount('0,5');
    expect(confirmButton().textContent).toBe('Use 0.5 kg');
    fireEvent.click(confirmButton());

    await waitFor(() => expect(amountOf('Flour')).toBe('1.5 kg'));
    expect(sentBody(fetchMock, 'POST /api/stock/1/use')).toEqual({
      amount: 0.5,
    });
  });

  it('explains an amount it cannot use, in the sheet, without sending it', async () => {
    const fetchMock = mockApi({ 'GET /api/stock': [[[flour]]] });
    renderPage();
    await screen.findByRole('button', { name: 'Update Flour' });
    openItem('Flour');

    for (const [typed, message] of [
      ['0', 'Enter more than 0'],
      ['-1', 'Enter a number, like 2 or 0.5'],
      ['1e2', 'Enter a number, like 2 or 0.5'],
      ['two', 'Enter a number, like 2 or 0.5'],
      ['0.0001', 'Use at most 3 decimal places'],
      ['2000000', 'Enter 1,000,000 or less'],
    ]) {
      typeAmount(typed);
      expect(confirmButton().hasAttribute('disabled')).toBe(true);
      expect(confirmButton().textContent).toBe('Use');
      fireEvent.blur(amountBox());
      expect(within(sheet()).getByRole('alert').textContent).toBe(message);
      expect(amountBox().getAttribute('aria-invalid')).toBe('true');
    }

    typeAmount('');
    fireEvent.keyDown(amountBox(), { key: 'Enter' });
    expect(within(sheet()).getByRole('alert').textContent).toBe(
      'Enter how much you used',
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('clears the typed amount when switching between Used and New total', async () => {
    mockApi({ 'GET /api/stock': [[[flour]]] });
    renderPage();
    await screen.findByRole('button', { name: 'Update Flour' });
    openItem('Flour');

    fireEvent.click(screen.getByRole('button', { name: '1' }));
    expect(amountBox().value).toBe('1');
    fireEvent.click(screen.getByRole('radio', { name: 'New total' }));
    expect(amountBox().value).toBe('');
    expect(confirmButton().textContent).toBe('Set total');

    typeAmount('3');
    fireEvent.click(screen.getByRole('radio', { name: 'Used' }));
    expect(amountBox().value).toBe('');
    expect(confirmButton().textContent).toBe('Use');
    expect(screen.queryByRole('button', { pressed: true })).toBeNull();
  });

  it('opens an out-of-stock item on New total with the amount box focused', async () => {
    const fetchMock = mockApi({
      'GET /api/stock': [[[{ ...flour, quantity: 0 }]]],
      'PATCH /api/stock/1': [[{ ...flour, quantity: 0 }]],
    });
    renderPage();
    await screen.findByRole('button', { name: 'Update Flour' });
    openItem('Flour');

    expect(
      (screen.getByRole('radio', { name: 'New total' }) as HTMLInputElement)
        .checked,
    ).toBe(true);
    expect(document.activeElement).toBe(amountBox());
    expect(within(sheet()).getByText('Now 0 kg')).toBeTruthy();
    typeAmount('0');
    fireEvent.click(screen.getByRole('button', { name: 'Set to 0 kg' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(sentBody(fetchMock, 'PATCH /api/stock/1')).toEqual({ quantity: 0 });
  });

  it('gives focus back to the row when the click that opened it focused nothing', async () => {
    mockApi({ 'GET /api/stock': [[[flour]]] });
    renderPage();
    await screen.findByRole('button', { name: 'Update Flour' });

    expect(document.activeElement).toBe(document.body);
    fireEvent.click(rowOf('Flour'));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(rowOf('Flour'));
  });

  it('says what is missing in the add sheet instead of sending it', async () => {
    const fetchMock = mockApi({ 'GET /api/stock': [[[flour]]] });
    renderPage();
    await screen.findByRole('button', { name: 'Update Flour' });

    openAddSheet();
    fireEvent.click(within(sheet()).getByRole('button', { name: 'Add' }));

    expect(
      within(sheet())
        .getAllByRole('alert')
        .map((alert) => alert.textContent),
    ).toEqual(['Enter a name', 'Enter how much there is', 'Enter a unit']);
    expect(document.activeElement).toBe(within(sheet()).getByLabelText('Name'));

    fillAddSheet('Rice', '1e2', ' ');
    expect(
      within(sheet())
        .getAllByRole('alert')
        .map((alert) => alert.textContent),
    ).toEqual(['Enter a number, like 2 or 0.5', 'Enter a unit']);
    expect(document.activeElement).toBe(
      within(sheet()).getByLabelText('Amount'),
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('adds an item with none in stock yet, and a comma decimal', async () => {
    const salt: StockItem = {
      id: 5,
      name: 'Salt',
      quantity: 0,
      unit: 'kg',
      reorderLevel: null,
      low: false,
    };
    const pepper: StockItem = {
      id: 6,
      name: 'Pepper',
      quantity: 2.5,
      unit: 'kg',
      reorderLevel: null,
      low: false,
    };
    const fetchMock = mockApi({
      'GET /api/stock': [[[flour]], [[flour, salt]], [[flour, pepper, salt]]],
      'POST /api/stock': [
        [salt, 201],
        [pepper, 201],
      ],
    });
    renderPage();
    await screen.findByRole('button', { name: 'Update Flour' });

    openAddSheet();
    fillAddSheet('Salt', '0', 'kg');
    await screen.findByRole('button', { name: 'Update Salt' });
    openAddSheet();
    fillAddSheet('Pepper', '2,5', 'kg');
    await screen.findByRole('button', { name: 'Update Pepper' });

    expect(
      callsTo(fetchMock, 'POST /api/stock').map(([, init]) =>
        JSON.parse(init!.body as string),
      ),
    ).toEqual([
      { name: 'Salt', quantity: 0, unit: 'kg', reorderLevel: null },
      { name: 'Pepper', quantity: 2.5, unit: 'kg', reorderLevel: null },
    ]);
  });

  it('moves focus to the new row after adding the first item', async () => {
    const rice: StockItem = {
      id: 3,
      name: 'Rice',
      quantity: 2.5,
      unit: 'kg',
      reorderLevel: null,
      low: false,
    };
    mockApi({
      'GET /api/stock': [[[]], [[rice]]],
      'POST /api/stock': [[rice, 201]],
    });
    renderPage();
    const first = await screen.findByRole('button', {
      name: 'Add your first item',
    });

    first.focus();
    fireEvent.click(first);
    fillAddSheet('Rice', '2.5', 'kg');

    await screen.findByRole('button', { name: 'Update Rice' });
    await waitFor(() => expect(document.activeElement).toBe(rowOf('Rice')));
  });
});

describe('parseAmount', () => {
  it('reads plain decimals with a dot or a comma', () => {
    expect(parseAmount('2')).toEqual({ value: 2 });
    expect(parseAmount(' 0,5 ')).toEqual({ value: 0.5 });
    expect(parseAmount('.5')).toEqual({ value: 0.5 });
    expect(parseAmount('05')).toEqual({ value: 5 });
    expect(parseAmount('0', { allowZero: true })).toEqual({ value: 0 });
  });

  it('refuses anything else', () => {
    for (const text of [
      '',
      '0',
      '-1',
      '+1',
      '1e2',
      'Infinity',
      '1,5,0',
      '1.2.3',
      'abc',
    ]) {
      expect(parseAmount(text).error).toBeTruthy();
    }
  });
});

describe('reorder levels', () => {
  const lowOil: StockItem = {
    id: 2,
    name: 'Olive oil',
    quantity: 2,
    unit: 'bottles',
    reorderLevel: 3,
    low: true,
  };

  it('marks an item Low, but not an item out of stock or one with no level', async () => {
    const eggs: StockItem = {
      id: 3,
      name: 'Eggs',
      quantity: 0,
      unit: 'pieces',
      reorderLevel: 6,
      low: false,
    };
    mockApi({ 'GET /api/stock': [[[flour, lowOil, eggs]]] });

    renderPage();

    await screen.findByRole('button', { name: 'Update Olive oil' });
    expect(within(rowOf('Olive oil')).getByText('Low')).toBeTruthy();
    expect(within(rowOf('Flour')).queryByText('Low')).toBeNull();
    expect(within(rowOf('Eggs')).queryByText('Low')).toBeNull();
    expect(within(rowOf('Eggs')).getByText('Out of stock')).toBeTruthy();
    expect(screen.getByText('3 items, 1 out of stock, 1 low')).toBeTruthy();
  });

  it('sends a reorder level with a new item, and none when it is left empty', async () => {
    const fetchMock = mockApi({
      'GET /api/stock': [[[]], [[flour]]],
      'POST /api/stock': [[{ ...flour, reorderLevel: 5 }, 201]],
    });
    renderPage();
    await screen.findByText('No items yet');

    fireEvent.click(
      screen.getByRole('button', { name: 'Add your first item' }),
    );
    fireEvent.change(within(sheet()).getByLabelText('Reorder at (optional)'), {
      target: { value: '5' },
    });
    fillAddSheet('Flour', '2', 'kg');

    await screen.findByRole('button', { name: 'Update Flour' });
    expect(sentBody(fetchMock, 'POST /api/stock')).toEqual({
      name: 'Flour',
      quantity: 2,
      unit: 'kg',
      reorderLevel: 5,
    });
  });

  it('refuses a reorder level that is not a number, and sends nothing', async () => {
    const fetchMock = mockApi({ 'GET /api/stock': [[[]]] });
    renderPage();
    await screen.findByText('No items yet');
    fireEvent.click(
      screen.getByRole('button', { name: 'Add your first item' }),
    );

    fireEvent.change(within(sheet()).getByLabelText('Reorder at (optional)'), {
      target: { value: 'five' },
    });
    fillAddSheet('Flour', '2', 'kg');

    expect(
      (await within(sheet()).findAllByRole('alert')).map((a) => a.textContent),
    ).toContain('Enter a number, like 2 or 0.5');
    expect(callsTo(fetchMock, 'POST /api/stock')).toHaveLength(0);
  });

  it('sets a reorder level on an existing item without touching the amount', async () => {
    const flourLevel: StockItem = { ...flour, reorderLevel: 1 };
    const fetchMock = mockApi({
      'GET /api/stock': [[[flour]]],
      'PATCH /api/stock/1': [[{ ...flourLevel, low: false }]],
    });
    renderPage();
    await screen.findByRole('button', { name: 'Update Flour' });

    const dialog = openItem('Flour');
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Reorder at' }));
    typeAmount('1');
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Mark Low at 1 kg' }),
    );

    await screen.findByText('Flour will be marked Low at 1 kg');
    expect(sentBody(fetchMock, 'PATCH /api/stock/1')).toEqual({
      reorderLevel: 1,
    });
    expect(amountOf('Flour')).toBe('2 kg');
  });

  it('shows Low straight away after using stock down to the level', async () => {
    mockApi({
      'GET /api/stock': [[[{ ...flour, quantity: 3, reorderLevel: 2 }]]],
      'POST /api/stock/1/use': [
        [{ ...flour, quantity: 2, reorderLevel: 2, low: true }],
      ],
    });
    renderPage();
    await screen.findByRole('button', { name: 'Update Flour' });
    expect(screen.queryByText('Low')).toBeNull();

    const dialog = openItem('Flour');
    typeAmount('1');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Use 1 kg' }));

    await waitFor(() =>
      expect(within(rowOf('Flour')).getByText('Low')).toBeTruthy(),
    );
  });

  it('clears Low when a new total is set above the level', async () => {
    mockApi({
      'GET /api/stock': [[[lowOil]]],
      'PATCH /api/stock/2': [[{ ...lowOil, quantity: 9, low: false }]],
    });
    renderPage();
    await screen.findByRole('button', { name: 'Update Olive oil' });
    expect(within(rowOf('Olive oil')).getByText('Low')).toBeTruthy();

    const dialog = openItem('Olive oil');
    fireEvent.click(within(dialog).getByRole('radio', { name: 'New total' }));
    typeAmount('9');
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Set to 9 bottles' }),
    );

    await waitFor(() =>
      expect(within(rowOf('Olive oil')).queryByText('Low')).toBeNull(),
    );
  });

  it('removes a reorder level, sending only the level', async () => {
    const fetchMock = mockApi({
      'GET /api/stock': [[[lowOil]]],
      'PATCH /api/stock/2': [[{ ...lowOil, reorderLevel: null, low: false }]],
    });
    renderPage();
    await screen.findByRole('button', { name: 'Update Olive oil' });

    const dialog = openItem('Olive oil');
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Reorder at' }));
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Remove reorder level' }),
    );

    await screen.findByText('Olive oil is no longer marked Low');
    expect(sentBody(fetchMock, 'PATCH /api/stock/2')).toEqual({
      reorderLevel: null,
    });
    expect(within(rowOf('Olive oil')).queryByText('Low')).toBeNull();
    expect(amountOf('Olive oil')).toBe('2 bottles');
  });

  it('offers no remove button for an item with no level', async () => {
    mockApi({ 'GET /api/stock': [[[flour]]] });
    renderPage();
    await screen.findByRole('button', { name: 'Update Flour' });

    const dialog = openItem('Flour');
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Reorder at' }));

    expect(
      within(dialog).getByText('Not set: this item is never marked Low.'),
    ).toBeTruthy();
    expect(
      within(dialog).queryByRole('button', { name: 'Remove reorder level' }),
    ).toBeNull();
  });
});

it('only shows a thumbnail for stock with a photo and offers replacement', async () => {
  mockApi({ 'GET /api/stock': [[[{ ...flour, photoId: 'abc' }, oil]]] });
  renderPage();
  fireEvent.click(await screen.findByText('Flour'));
  expect(rowOf('Flour').querySelector('.item-photo')).toBeTruthy();
  expect(rowOf('Olive oil').querySelector('.item-photo')).toBeNull();
  expect(screen.getByRole('button', { name: 'Replace photo' })).toBeTruthy();
});

function pickPhoto(label = 'Item photo') {
  fireEvent.change(within(sheet()).getByLabelText(label), {
    target: { files: [new File(['test'], 'rice.jpg', { type: 'image/jpeg' })] },
  });
}
function mockPhoto() {
  vi.stubGlobal('URL', {
    createObjectURL: () => 'blob:photo',
    revokeObjectURL: vi.fn(),
  });
  vi.stubGlobal(
    'Image',
    class {
      naturalHeight = 400;
      naturalWidth = 600;
      async decode() {}
    },
  );
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    drawImage: vi.fn(),
  } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(
    'data:image/jpeg;base64,abc',
  );
}
it('keeps a typed amount after taking a photo', async () => {
  mockPhoto();
  const api = mockApi({
    'GET /api/stock': [[[flour]]],
    'PUT /api/stock/1/photo': [[{ ...flour, photoId: 'new' }]],
  });
  renderPage();
  await screen.findByText('Flour');
  openItem('Flour');
  typeAmount('1');
  pickPhoto('Camera');
  await waitFor(() =>
    expect(document.querySelector('.item-photo')).toBeTruthy(),
  );
  expect(amountBox().value).toBe('1');
  expect(sentBody(api, 'PUT /api/stock/1/photo')).toEqual({ photo: 'abc' });
});
it('can drop an optional photo after storage failure without retyping the item', async () => {
  mockPhoto();
  const api = mockApi({
    'GET /api/stock': [[[flour]], [[flour, oil]]],
    'POST /api/stock': [
      [{}, 503],
      [oil, 201],
    ],
  });
  renderPage();
  await screen.findByText('Flour');
  openAddSheet();
  pickPhoto();
  fillAddSheet(oil.name, '3', oil.unit);
  expect((await screen.findByRole('alert')).textContent).not.toContain(
    'Photo storage',
  );
  expect(sentBody(api, 'POST /api/stock').photo).toBe('abc');
  fireEvent.click(
    screen.getByRole('button', { name: 'Remove selected photo' }),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Add' }));
  await screen.findByText(oil.name);
  expect(
    JSON.parse(callsTo(api, 'POST /api/stock')[1][1]!.body as string),
  ).toEqual({
    name: oil.name,
    quantity: 3,
    unit: oil.unit,
    reorderLevel: null,
  });
});
it('shows failed photo uploads separately from amount validation', async () => {
  mockPhoto();
  mockApi({
    'GET /api/stock': [[[flour]]],
    'PUT /api/stock/1/photo': [[{ message: 'Photos unavailable' }, 503]],
  });
  renderPage();
  await screen.findByText('Flour');
  openItem('Flour');
  typeAmount('1');
  pickPhoto();
  await within(sheet()).findByRole('alert');
  expect(amountBox().getAttribute('aria-invalid')).not.toBe('true');
  typeAmount('2');
  expect(within(sheet()).getByRole('alert').textContent).toContain(
    'Photo storage',
  );
});
it('shows the saved photo in the open item even without an amount edit', async () => {
  mockPhoto();
  mockApi({
    'GET /api/stock': [[[flour]]],
    'PUT /api/stock/1/photo': [[{ ...flour, photoId: 'new' }]],
  });
  renderPage();
  await screen.findByText('Flour');
  openItem('Flour');
  pickPhoto();
  await waitFor(() =>
    expect(sheet().querySelector('.item-photo')).toBeTruthy(),
  );
});
