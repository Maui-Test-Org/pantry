import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
  vi,
} from 'vitest';
import type { FastifyInstance } from 'fastify';
import pg from 'pg';
import { buildApp } from '../app.js';

const databaseUrl = inject('databaseUrl');

let app: FastifyInstance;
let pool: pg.Pool;

beforeAll(() => {
  pool = new pg.Pool({ connectionString: databaseUrl });
});

afterAll(async () => {
  await pool.end();
});

beforeEach(async () => {
  await pool.query('TRUNCATE stock_items RESTART IDENTITY');
  app = buildApp({ databaseUrl });
});

afterEach(async () => {
  await app.close();
});

async function addItem(body: object) {
  return app.inject({ method: 'POST', url: '/api/stock', body });
}

async function quantityInDatabase(id: number) {
  const { rows } = await pool.query(
    'SELECT quantity FROM stock_items WHERE id = $1',
    [id],
  );
  return rows[0].quantity;
}

describe('POST /api/stock', () => {
  it('adds an item, trimming its name and unit', async () => {
    const response = await addItem({
      name: '  Flour ',
      quantity: 2.5,
      unit: ' kg ',
    });

    expect(response.statusCode).toBe(201);
    expect(response.json()).toEqual({
      id: 1,
      name: 'Flour',
      quantity: 2.5,
      unit: 'kg',
    });
  });

  it('refuses a name already on the list, ignoring case and spaces', async () => {
    await addItem({ name: 'Flour', quantity: 1, unit: 'kg' });

    const response = await addItem({
      name: ' FLOUR ',
      quantity: 3,
      unit: 'kg',
    });

    expect(response.statusCode).toBe(409);
    expect(response.json().message).toBe('FLOUR is already on the stock list');
  });

  it.each([
    ['a missing name', { quantity: 1, unit: 'kg' }],
    ['a blank name', { name: '   ', quantity: 1, unit: 'kg' }],
    ['a blank unit', { name: 'Flour', quantity: 1, unit: '' }],
    ['a missing quantity', { name: 'Flour', unit: 'kg' }],
    ['a negative quantity', { name: 'Flour', quantity: -1, unit: 'kg' }],
    ['a quantity of text', { name: 'Flour', quantity: '2', unit: 'kg' }],
    ['a null quantity', { name: 'Flour', quantity: null, unit: 'kg' }],
    ['more than 3 decimals', { name: 'Flour', quantity: 1.2345, unit: 'kg' }],
    ['an absurd quantity', { name: 'Flour', quantity: 1e12, unit: 'kg' }],
  ])('refuses %s with a 400', async (_, body) => {
    const response = await addItem(body);

    expect(response.statusCode).toBe(400);
    const list = await app.inject({ method: 'GET', url: '/api/stock' });
    expect(list.json()).toEqual([]);
  });

  it('keeps 3 decimal places exactly', async () => {
    const response = await addItem({
      name: 'Saffron',
      quantity: 0.007,
      unit: 'g',
    });

    expect(response.statusCode).toBe(201);
    expect(response.json().quantity).toBe(0.007);
  });
});

describe('GET /api/stock', () => {
  it('lists every item sorted by name, ignoring case', async () => {
    await addItem({ name: 'rice', quantity: 10, unit: 'kg' });
    await addItem({ name: 'Olive oil', quantity: 3, unit: 'bottles' });
    await addItem({ name: 'Eggs', quantity: 0, unit: 'pieces' });

    const response = await app.inject({ method: 'GET', url: '/api/stock' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual([
      { id: 3, name: 'Eggs', quantity: 0, unit: 'pieces' },
      { id: 2, name: 'Olive oil', quantity: 3, unit: 'bottles' },
      { id: 1, name: 'rice', quantity: 10, unit: 'kg' },
    ]);
  });
});

describe('PATCH /api/stock/:id', () => {
  it('sets a new total', async () => {
    await addItem({ name: 'Flour', quantity: 2, unit: 'kg' });

    const response = await app.inject({
      method: 'PATCH',
      url: '/api/stock/1',
      body: { quantity: 25.5 },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      id: 1,
      name: 'Flour',
      quantity: 25.5,
      unit: 'kg',
    });
    expect(await quantityInDatabase(1)).toBe('25.500');
  });

  it('answers 404 for an item that does not exist', async () => {
    const response = await app.inject({
      method: 'PATCH',
      url: '/api/stock/99',
      body: { quantity: 1 },
    });

    expect(response.statusCode).toBe(404);
  });

  it.each([
    ['a negative total', { quantity: -0.5 }],
    ['a null total', { quantity: null }],
    ['more than 3 decimals', { quantity: 0.0001 }],
  ])('refuses %s with a 400', async (_, body) => {
    await addItem({ name: 'Flour', quantity: 2, unit: 'kg' });

    const response = await app.inject({
      method: 'PATCH',
      url: '/api/stock/1',
      body,
    });

    expect(response.statusCode).toBe(400);
    expect(await quantityInDatabase(1)).toBe('2.000');
  });
});

describe('POST /api/stock/:id/use', () => {
  it('subtracts the amount used', async () => {
    await addItem({ name: 'Flour', quantity: 2.5, unit: 'kg' });

    const response = await app.inject({
      method: 'POST',
      url: '/api/stock/1/use',
      body: { amount: 0.75 },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      id: 1,
      name: 'Flour',
      quantity: 1.75,
      unit: 'kg',
    });
  });

  it('can use up everything that is left', async () => {
    await addItem({ name: 'Flour', quantity: 2, unit: 'kg' });

    const response = await app.inject({
      method: 'POST',
      url: '/api/stock/1/use',
      body: { amount: 2 },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().quantity).toBe(0);
  });

  it('refuses to use more than is left, leaving the amount unchanged', async () => {
    await addItem({ name: 'Flour', quantity: 2, unit: 'kg' });

    const response = await app.inject({
      method: 'POST',
      url: '/api/stock/1/use',
      body: { amount: 3 },
    });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual({
      statusCode: 409,
      error: 'Conflict',
      message: 'Only 2 kg left',
    });
    expect(await quantityInDatabase(1)).toBe('2.000');
  });

  it('says there is none left when the amount is 0', async () => {
    await addItem({ name: 'Flour', quantity: 0, unit: 'kg' });

    const response = await app.inject({
      method: 'POST',
      url: '/api/stock/1/use',
      body: { amount: 1 },
    });

    expect(response.statusCode).toBe(409);
    expect(response.json().message).toBe('There is no Flour left');
  });

  it('names the amount it checked, even when a restock comes right after the check', async () => {
    await addItem({ name: 'Flour', quantity: 2, unit: 'kg' });
    const restocker = new pg.Client({ connectionString: databaseUrl });
    await restocker.connect();
    // NOWAIT: a restock blocked by the request's row lock fails at once instead of waiting.
    const restock = async () => {
      await restocker.query('BEGIN');
      try {
        await restocker.query(
          'SELECT 1 FROM stock_items WHERE id = 1 FOR UPDATE NOWAIT',
        );
        await restocker.query(
          'UPDATE stock_items SET quantity = 10 WHERE id = 1',
        );
        await restocker.query('COMMIT');
      } catch {
        await restocker.query('ROLLBACK');
      }
    };
    // Restocks once, as soon as the request's first query on stock_items has answered.
    let restocked = false;
    // pg's Pool.query passes a callback; a client from pool.connect() is awaited.
    const query = pg.Client.prototype.query as (...args: unknown[]) => unknown;
    const spy = vi
      .spyOn(pg.Client.prototype, 'query')
      .mockImplementation(function (this: pg.Client, ...args: unknown[]) {
        const sql = String((args[0] as { text?: string })?.text ?? args[0]);
        const callback = args.at(-1);
        if (restocked || !sql.includes('stock_items')) {
          return query.apply(this, args) as never;
        }
        restocked = true;
        if (typeof callback === 'function') {
          return query.apply(this, [
            ...args.slice(0, -1),
            (err: unknown, result: unknown) =>
              void restock().then(() => callback(err, result)),
          ]) as never;
        }
        return (query.apply(this, args) as Promise<unknown>).then(
          async (result) => {
            await restock();
            return result;
          },
        ) as never;
      });

    try {
      const response = await app.inject({
        method: 'POST',
        url: '/api/stock/1/use',
        body: { amount: 3 },
      });

      expect(restocked).toBe(true);
      expect(response.statusCode).toBe(409);
      expect(response.json().message).toBe('Only 2 kg left');
    } finally {
      spy.mockRestore();
      await restocker.end();
    }
  });

  it('loses no update when several people use the same item at once', async () => {
    await addItem({ name: 'Flour', quantity: 5, unit: 'kg' });

    const responses = await Promise.all(
      Array.from({ length: 8 }, () =>
        app.inject({
          method: 'POST',
          url: '/api/stock/1/use',
          body: { amount: 1 },
        }),
      ),
    );

    const codes = responses.map((response) => response.statusCode).sort();
    expect(codes).toEqual([200, 200, 200, 200, 200, 409, 409, 409]);
    expect(await quantityInDatabase(1)).toBe('0.000');
  });

  it('answers 404 for an item that does not exist', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/stock/99/use',
      body: { amount: 1 },
    });

    expect(response.statusCode).toBe(404);
  });

  it.each([
    ['zero', { amount: 0 }],
    ['a negative amount', { amount: -1 }],
    ['more than 3 decimals', { amount: 0.0005 }],
  ])('refuses %s with a 400', async (_, body) => {
    await addItem({ name: 'Flour', quantity: 2, unit: 'kg' });

    const response = await app.inject({
      method: 'POST',
      url: '/api/stock/1/use',
      body,
    });

    expect(response.statusCode).toBe(400);
    expect(await quantityInDatabase(1)).toBe('2.000');
  });
});
