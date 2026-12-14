import sharp from 'sharp';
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
      reorderLevel: null,
      low: false,
      photoId: null,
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
      {
        id: 3,
        name: 'Eggs',
        quantity: 0,
        unit: 'pieces',
        reorderLevel: null,
        low: false,
        photoId: null,
      },
      {
        id: 2,
        name: 'Olive oil',
        quantity: 3,
        unit: 'bottles',
        reorderLevel: null,
        low: false,
        photoId: null,
      },
      {
        id: 1,
        name: 'rice',
        quantity: 10,
        unit: 'kg',
        reorderLevel: null,
        low: false,
        photoId: null,
      },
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
      reorderLevel: null,
      low: false,
      photoId: null,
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
      reorderLevel: null,
      low: false,
      photoId: null,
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

describe('reorder level', () => {
  async function lowFlag(name: string) {
    const list = await app.inject({ method: 'GET', url: '/api/stock' });
    return list.json().find((item: { name: string }) => item.name === name).low;
  }

  async function patch(id: number, body: object) {
    return app.inject({ method: 'PATCH', url: `/api/stock/${id}`, body });
  }

  async function use(id: number, amount: number) {
    return app.inject({
      method: 'POST',
      url: `/api/stock/${id}/use`,
      body: { amount },
    });
  }

  it('sets a reorder level when adding an item', async () => {
    const response = await addItem({
      name: 'Flour',
      quantity: 10,
      unit: 'kg',
      reorderLevel: 5,
    });

    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({ reorderLevel: 5, low: false });
  });

  it('leaves the level empty when adding an item without one, or with null', async () => {
    const without = await addItem({ name: 'Salt', quantity: 1, unit: 'kg' });
    const withNull = await addItem({
      name: 'Pepper',
      quantity: 1,
      unit: 'kg',
      reorderLevel: null,
    });

    expect(without.json().reorderLevel).toBeNull();
    expect(withNull.json().reorderLevel).toBeNull();
  });

  it.each([
    ['a negative level', { reorderLevel: -1 }],
    ['a level of text', { reorderLevel: '5' }],
    ['more than 3 decimals', { reorderLevel: 1.2345 }],
    ['an absurd level', { reorderLevel: 1e12 }],
  ])('refuses %s when adding, with a 400', async (_, extra) => {
    const response = await addItem({
      name: 'Flour',
      quantity: 1,
      unit: 'kg',
      ...extra,
    });

    expect(response.statusCode).toBe(400);
    expect(
      (await app.inject({ method: 'GET', url: '/api/stock' })).json(),
    ).toEqual([]);
  });

  it('sets a level on an existing item without changing its amount', async () => {
    await addItem({ name: 'Flour', quantity: 8, unit: 'kg' });

    const response = await patch(1, { reorderLevel: 5 });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ quantity: 8, reorderLevel: 5 });
    expect(await quantityInDatabase(1)).toBe('8.000');
  });

  it('changes the level without changing the amount', async () => {
    await addItem({ name: 'Flour', quantity: 8, unit: 'kg', reorderLevel: 5 });

    const response = await patch(1, { reorderLevel: 3 });

    expect(response.json()).toMatchObject({ quantity: 8, reorderLevel: 3 });
  });

  it('removes the level with null, leaving the amount', async () => {
    await addItem({ name: 'Flour', quantity: 2, unit: 'kg', reorderLevel: 5 });

    const response = await patch(1, { reorderLevel: null });

    expect(response.json()).toMatchObject({
      quantity: 2,
      reorderLevel: null,
      low: false,
      photoId: null,
    });
  });

  it('keeps the level when only the amount is set', async () => {
    await addItem({ name: 'Flour', quantity: 8, unit: 'kg', reorderLevel: 5 });

    const response = await patch(1, { quantity: 4 });

    expect(response.json()).toMatchObject({ quantity: 4, reorderLevel: 5 });
  });

  it('refuses an empty change, and a bad level, leaving the item unchanged', async () => {
    await addItem({ name: 'Flour', quantity: 8, unit: 'kg', reorderLevel: 5 });

    expect((await patch(1, {})).statusCode).toBe(400);
    expect((await patch(1, { reorderLevel: -2 })).statusCode).toBe(400);
    expect((await patch(1, { reorderLevel: '4' })).statusCode).toBe(400);
    expect((await patch(1, { reorderLevel: 0.0001 })).statusCode).toBe(400);
    expect(await quantityInDatabase(1)).toBe('8.000');
    expect(await lowFlag('Flour')).toBe(false);
  });

  it('is Low exactly at the level, and not above it', async () => {
    await addItem({ name: 'Flour', quantity: 6, unit: 'kg', reorderLevel: 5 });

    await use(1, 0.5);
    expect(await lowFlag('Flour')).toBe(false);
    await use(1, 0.5);
    expect(await lowFlag('Flour')).toBe(true);
  });

  it('marks Low right away when using stock brings it to the level', async () => {
    await addItem({
      name: 'Oil',
      quantity: 10,
      unit: 'bottles',
      reorderLevel: 4,
    });

    const response = await use(1, 6);

    expect(response.json()).toMatchObject({ quantity: 4, low: true });
  });

  it('clears Low when a new total goes above the level', async () => {
    await addItem({
      name: 'Oil',
      quantity: 2,
      unit: 'bottles',
      reorderLevel: 4,
    });
    expect(await lowFlag('Oil')).toBe(true);

    const response = await patch(1, { quantity: 5 });

    expect(response.json()).toMatchObject({ quantity: 5, low: false });
  });

  it('never marks an item Low when it has no level', async () => {
    await addItem({ name: 'Salt', quantity: 1, unit: 'kg' });
    await use(1, 0.5);

    expect(await lowFlag('Salt')).toBe(false);
  });

  it('is out of stock, not Low, when using stock takes it to zero', async () => {
    await addItem({
      name: 'Eggs',
      quantity: 2,
      unit: 'pieces',
      reorderLevel: 5,
    });

    const response = await use(1, 2);

    expect(response.json()).toMatchObject({ quantity: 0, low: false });
  });

  it('clears the Low mark when the level is removed', async () => {
    await addItem({
      name: 'Oil',
      quantity: 2,
      unit: 'bottles',
      reorderLevel: 4,
    });

    const response = await patch(1, { reorderLevel: null });

    expect(response.json().low).toBe(false);
  });
});

describe('GET /api/shopping-list', () => {
  it('lists only the low and out-of-stock items, out of stock first, then by name', async () => {
    await addItem({ name: 'rice', quantity: 1, unit: 'kg', reorderLevel: 2 });
    await addItem({
      name: 'Olive oil',
      quantity: 0,
      unit: 'bottles',
      reorderLevel: 3,
    });
    await addItem({ name: 'Eggs', quantity: 0, unit: 'pieces' });
    await addItem({ name: 'Flour', quantity: 10, unit: 'kg', reorderLevel: 5 });
    await addItem({ name: 'Salt', quantity: 0.5, unit: 'kg', reorderLevel: 1 });
    await addItem({ name: 'Sugar', quantity: 3, unit: 'kg' });

    const response = await app.inject({
      method: 'GET',
      url: '/api/shopping-list',
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().map((item: { name: string }) => item.name)).toEqual([
      'Eggs',
      'Olive oil',
      'rice',
      'Salt',
    ]);
    expect(response.json()[0]).toEqual({
      id: 3,
      name: 'Eggs',
      quantity: 0,
      unit: 'pieces',
      reorderLevel: null,
      low: false,
      photoId: null,
    });
  });

  it('is empty when nothing needs ordering', async () => {
    await addItem({ name: 'Flour', quantity: 10, unit: 'kg', reorderLevel: 5 });
    await addItem({ name: 'Sugar', quantity: 3, unit: 'kg' });

    const response = await app.inject({
      method: 'GET',
      url: '/api/shopping-list',
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual([]);
  });
});

describe('item photos', () => {
  const files = new Map<string, Buffer>();
  const item = { name: 'Flour', quantity: 0, unit: 'kg' };
  beforeEach(async () => {
    files.clear();
    await app.close();
    app = buildApp({
      databaseUrl,
      photos: {
        async put(id, data) {
          files.set(id, data);
        },
        async get(id) {
          if (!files.has(id))
            throw Object.assign(new Error('missing'), { code: 404 });
          return files.get(id)!;
        },
        async remove(id) {
          files.delete(id);
        },
      },
    });
  });
  async function photo(background: string) {
    return (
      await sharp({
        create: { width: 400, height: 300, channels: 3, background },
      })
        .jpeg()
        .toBuffer()
    ).toString('base64');
  }
  it('returns 503 without adding an item if storage rejects a valid image', async () => {
    const encoded = await photo('red');
    const write = vi.spyOn(files, 'set').mockImplementationOnce(() => {
      throw new Error('Storage failed');
    });
    try {
      const result = await addItem({ ...item, photo: encoded });
      expect(write).toHaveBeenCalledOnce();
      expect(result.statusCode).toBe(503);
      expect(result.json().message).toBe('Photos unavailable');
      expect((await app.inject('/api/stock')).json()).toEqual([]);
    } finally {
      write.mockRestore();
    }
  });
  it('resizes, serves and replaces the same item photo across both lists', async () => {
    const added = await addItem({ ...item, photo: await photo('red') });
    expect(added.statusCode).toBe(201);
    const url = '/api/stock/1/photo';
    const first = await app.inject(url);
    expect(first.headers['content-type']).toBe('image/jpeg');
    expect((await sharp(first.rawPayload).metadata()).width).toBe(256);
    const changed = await app.inject({
      method: 'PUT',
      url,
      body: { photo: await photo('blue') },
    });
    expect(changed.statusCode).toBe(200);
    expect(changed.json().photoId).not.toBe(added.json().photoId);
    expect(files.size).toBe(1);
    const second = await app.inject(url);
    expect(second.statusCode).toBe(200);
    expect(second.headers['content-type']).toBe('image/jpeg');
    expect(
      (await sharp(second.rawPayload).raw().toBuffer())[2],
    ).toBeGreaterThan(245);
    expect(
      (await app.inject(`${url}?v=${changed.json().photoId}`)).headers[
        'cache-control'
      ],
    ).toContain('max-age');
    for (const path of ['/api/stock', '/api/shopping-list'])
      expect((await app.inject(path)).json()).toEqual([changed.json()]);
  });
  it('rejects invalid photos and cleans up duplicate item uploads', async () => {
    expect((await addItem({ ...item, photo: 'bad' })).statusCode).toBe(400);
    expect((await addItem(item)).statusCode).toBe(201);
    expect(
      (await addItem({ ...item, photo: await photo('red') })).statusCode,
    ).toBe(409);
    expect(files.size).toBe(0);
    expect((await app.inject('/api/stock/1/photo')).statusCode).toBe(404);
  });

  it('handles missing objects, missing items and invalid replacements', async () => {
    const url = '/api/stock/1/photo';
    const body = { photo: await photo('red') };
    expect((await app.inject({ method: 'PUT', url, body })).statusCode).toBe(
      404,
    );
    expect(files.size).toBe(0);
    await addItem({ ...item, ...body });
    files.clear();
    expect((await app.inject(url)).statusCode).toBe(404);
    for (const value of ['bad', 'a'.repeat(700001)])
      expect(
        (await app.inject({ method: 'PUT', url, body: { photo: value } }))
          .statusCode,
      ).toBe(400);
  });
  it('does not leave uploads after rejected database writes', async () => {
    const body = { photo: await photo('red') };
    await addItem(item);
    await pool.query(
      'ALTER TABLE stock_items ADD CONSTRAINT test_no_photo CHECK (photo_id IS NULL)',
    );
    try {
      expect(
        (await addItem({ ...item, name: 'Oil', ...body })).statusCode,
      ).toBe(500);
      expect(
        (await app.inject({ method: 'PUT', url: '/api/stock/1/photo', body }))
          .statusCode,
      ).toBe(500);
      expect(files.size).toBe(0);
    } finally {
      await pool.query('ALTER TABLE stock_items DROP CONSTRAINT test_no_photo');
    }
  });
});
it('reports unavailable storage without saving a partial item', async () => {
  expect(
    (await addItem({ name: 'Oil', quantity: 0, unit: 'L', photo: 'abc' }))
      .statusCode,
  ).toBe(503);
  expect((await app.inject('/api/stock')).json()).toEqual([]);
});
