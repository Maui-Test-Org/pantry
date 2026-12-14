import { randomUUID } from 'node:crypto';
import { thumbnail, type Photos } from '../photos.js';
import { STATUS_CODES } from 'node:http';
import type { FastifyPluginAsync, FastifyReply } from 'fastify';
import type pg from 'pg';

interface StockItem {
  id: number;
  name: string;
  quantity: number;
  unit: string;
  reorderLevel: number | null;
  low: boolean;
  photoId: string | null;
}

// An item at 0 is out of stock, which has its own mark, so it is not also Low. This is the only
// place the rule is written.
const LOW =
  'quantity > 0 AND reorder_level IS NOT NULL AND quantity <= reorder_level';

// pg returns numeric as a string; a numeric(12,3) cast to float8 comes back as a JS number.
const COLUMNS = `id, name, quantity::float8 AS quantity, unit,
  reorder_level::float8 AS "reorderLevel", (${LOW}) AS low, photo_id AS "photoId"`;

// Far above any real stock room, and well inside numeric(12,3).
const MAX_AMOUNT = 1_000_000;

const text = { type: 'string', maxLength: 100, pattern: '\\S' } as const;
const quantity = { type: 'number', minimum: 0, maximum: MAX_AMOUNT } as const;
// null clears the reorder level; an absent key leaves it as it is.
const reorderLevel = {
  type: ['number', 'null'],
  minimum: 0,
  maximum: MAX_AMOUNT,
} as const;
const idParams = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'integer', minimum: 1, maximum: 2147483647 } },
} as const;

// JSON schema's multipleOf: 0.001 rejects some valid floats such as 0.007, so this checks
// that rounding to 3 decimal places changes nothing; numeric(12,3) would round silently.
function hasAtMostThreeDecimals(value: number) {
  return Math.round(value * 1000) / 1000 === value;
}

function sendError(reply: FastifyReply, statusCode: number, message: string) {
  const error = STATUS_CODES[statusCode];
  return reply.code(statusCode).send({ statusCode, error, message });
}

const TOO_PRECISE = 'Amounts can have at most 3 decimal places';

export const stockRoutes: FastifyPluginAsync<{
  pool: pg.Pool;
  photos?: Photos;
}> = async (app, { pool, photos }) => {
  // Fastify's validator coerces types, which would turn {"quantity": null} into 0 and wipe the
  // stock, so amounts must arrive as JSON numbers.
  app.addHook('preValidation', async (request, reply) => {
    const body = request.body as Record<string, unknown> | null;
    for (const field of ['quantity', 'amount']) {
      const value = body?.[field];
      if (value !== undefined && typeof value !== 'number') {
        return sendError(reply, 400, `${field} must be a number`);
      }
    }
    const level = body?.reorderLevel;
    if (level !== undefined && level !== null && typeof level !== 'number') {
      return sendError(reply, 400, 'reorderLevel must be a number or null');
    }
  });

  app.get('/api/stock', async () => {
    const { rows } = await pool.query<StockItem>(
      `SELECT ${COLUMNS} FROM stock_items ORDER BY lower(name), id`,
    );
    return rows;
  });

  app.get('/api/shopping-list', async () => {
    const { rows } = await pool.query<StockItem>(
      `SELECT ${COLUMNS} FROM stock_items
       WHERE quantity = 0 OR (${LOW})
       ORDER BY (quantity = 0) DESC, lower(name), id`,
    );
    return rows;
  });

  const photo = { type: 'string', minLength: 1, maxLength: 700000 } as const;
  async function store(encoded: string, reply: FastifyReply) {
    if (!photos) {
      sendError(reply, 503, 'Photos unavailable');
      return null;
    }
    const data = await thumbnail(encoded);
    if (!data) {
      sendError(reply, 400, 'Choose a valid photo');
      return null;
    }
    const id = randomUUID();
    try {
      await photos.put(id, data);
    } catch {
      sendError(reply, 503, 'Photos unavailable');
      return null;
    }
    return id;
  }
  async function discard(id: string) {
    try {
      await photos?.remove(id);
    } catch {
      app.log.warn({ id }, 'Could not remove unused photo');
    }
  }
  async function linkPhoto(id: string | null, sql: string, values: unknown[]) {
    if (!id) return pool.query<StockItem & { previous?: string }>(sql, values);
    // Before COMMIT a failed connection rolls back. After sending it we may no longer know the outcome.
    let committing = false;
    try {
      const client = await pool.connect();
      let failed = true;
      try {
        await client.query('BEGIN');
        const result = await client.query<StockItem & { previous?: string }>(
          sql,
          values,
        );
        committing = true;
        await client.query('COMMIT');
        failed = false;
        return result;
      } finally {
        client.release(failed);
      }
    } catch (err) {
      if (!committing) await discard(id);
      else app.log.warn({ id }, 'Check photo reference after uncertain commit');
      throw err;
    }
  }
  app.get<{ Params: { id: number }; Querystring: { v?: string } }>(
    '/api/stock/:id/photo',
    { schema: { params: idParams } },
    async (request, reply) => {
      if (!photos) return sendError(reply, 503, 'Photos unavailable');
      let missing: string | undefined;
      for (let attempt = 0; attempt < 2; attempt++) {
        const { rows } = await pool.query(
          'SELECT photo_id FROM stock_items WHERE id=$1',
          [request.params.id],
        );
        const id = rows[0]?.photo_id;
        if (!id || id === missing) break;
        try {
          const data = await photos.get(id);
          const cache =
            request.query.v === id
              ? 'private, max-age=3600'
              : 'private, no-store';
          return reply
            .type('image/jpeg')
            .header('Cache-Control', cache)
            .send(data);
        } catch (err) {
          if ((err as { code?: number }).code !== 404) throw err;
          missing = id;
        }
      }
      return sendError(reply, 404, 'No photo');
    },
  );
  app.put<{ Params: { id: number }; Body: { photo: string } }>(
    '/api/stock/:id/photo',
    {
      schema: {
        params: idParams,
        body: { type: 'object', required: ['photo'], properties: { photo } },
      },
    },
    async (request, reply) => {
      const id = await store(request.body.photo, reply);
      if (!id) return reply;
      // Lock before reading the old key so simultaneous replacements retire the right file.
      const { rows } = await linkPhoto(
        id,
        `WITH old AS (SELECT id,photo_id FROM stock_items WHERE id=$1 FOR UPDATE),
      changed AS (UPDATE stock_items SET photo_id=$2,updated_at=now() WHERE id IN (SELECT id FROM old) RETURNING ${COLUMNS})
      SELECT changed.*,old.photo_id AS previous FROM changed JOIN old USING(id)`,
        [request.params.id, id],
      );
      if (!rows.length) {
        await discard(id);
        return sendError(reply, 404, 'No such item');
      }
      const { previous, ...item } = rows[0];
      if (previous) await discard(previous);
      return item;
    },
  );
  app.post<{
    Body: {
      name: string;
      quantity: number;
      unit: string;
      reorderLevel?: number | null;
      photo?: string;
    };
  }>(
    '/api/stock',
    {
      schema: {
        body: {
          type: 'object',
          required: ['name', 'quantity', 'unit'],
          properties: {
            name: text,
            quantity,
            unit: text,
            reorderLevel,
            photo,
          },
        },
      },
    },
    async (request, reply) => {
      const name = request.body.name.trim();
      const unit = request.body.unit.trim();
      const level = request.body.reorderLevel ?? null;
      if (!hasAtMostThreeDecimals(request.body.quantity)) {
        return sendError(reply, 400, TOO_PRECISE);
      }
      if (level !== null && !hasAtMostThreeDecimals(level)) {
        return sendError(reply, 400, TOO_PRECISE);
      }
      const photoId =
        request.body.photo === undefined
          ? null
          : await store(request.body.photo, reply);
      if (request.body.photo !== undefined && !photoId) return reply;
      try {
        const { rows } = await linkPhoto(
          photoId,
          `INSERT INTO stock_items (name, quantity, unit, reorder_level, photo_id)
           VALUES ($1, $2, $3, $4, $5)
           RETURNING ${COLUMNS}`,
          [name, request.body.quantity, unit, level, photoId],
        );
        return reply.code(201).send(rows[0]);
      } catch (err) {
        if ((err as { code?: string }).code === '23505') {
          return sendError(reply, 409, `${name} is already on the stock list`);
        }
        throw err;
      }
    },
  );

  // A key that is not sent is left as it is, so changing the level never changes the amount.
  app.patch<{
    Params: { id: number };
    Body: { quantity?: number; reorderLevel?: number | null };
  }>(
    '/api/stock/:id',
    {
      schema: {
        params: idParams,
        body: {
          type: 'object',
          minProperties: 1,
          properties: { quantity, reorderLevel },
        },
      },
    },
    async (request, reply) => {
      const body = request.body;
      if (
        body.quantity !== undefined &&
        !hasAtMostThreeDecimals(body.quantity)
      ) {
        return sendError(reply, 400, TOO_PRECISE);
      }
      if (
        typeof body.reorderLevel === 'number' &&
        !hasAtMostThreeDecimals(body.reorderLevel)
      ) {
        return sendError(reply, 400, TOO_PRECISE);
      }
      const hasQuantity = body.quantity !== undefined;
      const hasLevel = body.reorderLevel !== undefined;
      const { rows } = await pool.query<StockItem>(
        `UPDATE stock_items SET
           quantity = CASE WHEN $1::boolean THEN $2::numeric ELSE quantity END,
           reorder_level = CASE WHEN $3::boolean THEN $4::numeric ELSE reorder_level END,
           updated_at = now()
         WHERE id = $5
         RETURNING ${COLUMNS}`,
        [
          hasQuantity,
          body.quantity ?? null,
          hasLevel,
          body.reorderLevel ?? null,
          request.params.id,
        ],
      );
      if (rows.length === 0) return sendError(reply, 404, 'No such item');
      return rows[0];
    },
  );

  app.post<{ Params: { id: number }; Body: { amount: number } }>(
    '/api/stock/:id/use',
    {
      schema: {
        params: idParams,
        body: {
          type: 'object',
          required: ['amount'],
          properties: {
            amount: {
              type: 'number',
              exclusiveMinimum: 0,
              maximum: MAX_AMOUNT,
            },
          },
        },
      },
    },
    async (request, reply) => {
      const { amount } = request.body;
      if (!hasAtMostThreeDecimals(amount)) {
        return sendError(reply, 400, TOO_PRECISE);
      }
      const client = await pool.connect();
      let failed: Error | undefined;
      try {
        await client.query('BEGIN');
        // The row lock holds the amount still until the transaction ends, so the refusal names
        // the amount it checked, and two people using the same item at once cannot lose an
        // update or take it below zero.
        const current = await client.query<StockItem>(
          `SELECT ${COLUMNS} FROM stock_items WHERE id = $1 FOR UPDATE`,
          [request.params.id],
        );
        if (current.rows.length === 0) {
          await client.query('ROLLBACK');
          return sendError(reply, 404, 'No such item');
        }
        const { rows } = await client.query<StockItem>(
          `UPDATE stock_items SET quantity = quantity - $1, updated_at = now()
           WHERE id = $2 AND quantity >= $1
           RETURNING ${COLUMNS}`,
          [amount, request.params.id],
        );
        if (rows.length === 0) {
          await client.query('ROLLBACK');
          const { name, quantity: left, unit } = current.rows[0];
          const message =
            left === 0
              ? `There is no ${name} left`
              : `Only ${left} ${unit} left`;
          return sendError(reply, 409, message);
        }
        await client.query('COMMIT');
        return rows[0];
      } catch (err) {
        failed = err as Error;
        throw err;
      } finally {
        // Given an error, the pool closes the connection, which also ends a transaction left open.
        client.release(failed);
      }
    },
  );
};
