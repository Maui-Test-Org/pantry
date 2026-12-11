import { STATUS_CODES } from 'node:http';
import type { FastifyPluginAsync, FastifyReply } from 'fastify';
import type pg from 'pg';

interface StockItem {
  id: number;
  name: string;
  quantity: number;
  unit: string;
}

// pg returns numeric as a string; a numeric(12,3) cast to float8 comes back as a JS number.
const COLUMNS = 'id, name, quantity::float8 AS quantity, unit';

// Far above any real stock room, and well inside numeric(12,3).
const MAX_AMOUNT = 1_000_000;

const text = { type: 'string', maxLength: 100, pattern: '\\S' } as const;
const quantity = { type: 'number', minimum: 0, maximum: MAX_AMOUNT } as const;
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

export const stockRoutes: FastifyPluginAsync<{ pool: pg.Pool }> = async (
  app,
  { pool },
) => {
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
  });

  app.get('/api/stock', async () => {
    const { rows } = await pool.query<StockItem>(
      `SELECT ${COLUMNS} FROM stock_items ORDER BY lower(name), id`,
    );
    return rows;
  });

  app.post<{ Body: { name: string; quantity: number; unit: string } }>(
    '/api/stock',
    {
      schema: {
        body: {
          type: 'object',
          required: ['name', 'quantity', 'unit'],
          properties: { name: text, quantity, unit: text },
        },
      },
    },
    async (request, reply) => {
      const name = request.body.name.trim();
      const unit = request.body.unit.trim();
      if (!hasAtMostThreeDecimals(request.body.quantity)) {
        return sendError(reply, 400, TOO_PRECISE);
      }
      try {
        const { rows } = await pool.query<StockItem>(
          `INSERT INTO stock_items (name, quantity, unit) VALUES ($1, $2, $3)
           RETURNING ${COLUMNS}`,
          [name, request.body.quantity, unit],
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

  app.patch<{ Params: { id: number }; Body: { quantity: number } }>(
    '/api/stock/:id',
    {
      schema: {
        params: idParams,
        body: {
          type: 'object',
          required: ['quantity'],
          properties: { quantity },
        },
      },
    },
    async (request, reply) => {
      if (!hasAtMostThreeDecimals(request.body.quantity)) {
        return sendError(reply, 400, TOO_PRECISE);
      }
      const { rows } = await pool.query<StockItem>(
        `UPDATE stock_items SET quantity = $1, updated_at = now() WHERE id = $2
         RETURNING ${COLUMNS}`,
        [request.body.quantity, request.params.id],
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
