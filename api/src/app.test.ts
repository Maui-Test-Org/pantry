import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from './app.js';

// Falls back to the Postgres from `docker compose up -d db`, so `npm test` works without a .env file.
const databaseUrl =
  process.env.DATABASE_URL ?? 'postgres://pantry:pantry@localhost:5432/pantry';

describe('GET /api/health', () => {
  let app: FastifyInstance;

  afterEach(async () => {
    await app.close();
  });

  it('reports the API and database up when Postgres answers', async () => {
    app = buildApp({ databaseUrl });

    const response = await app.inject({ method: 'GET', url: '/api/health' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ api: 'up', database: 'up' });
  });

  it('reports the database down with a 503 when Postgres is unreachable', async () => {
    app = buildApp({
      databaseUrl: 'postgres://pantry:pantry@127.0.0.1:1/pantry',
    });

    const response = await app.inject({ method: 'GET', url: '/api/health' });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({ api: 'up', database: 'down' });
  });
});
