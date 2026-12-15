import type { Photos } from './photos.js';
import Fastify, { type FastifyInstance } from 'fastify';
import pg from 'pg';
import { stockRoutes } from './routes/stock.js';

export interface AppOptions {
  databaseUrl: string;
  logger?: boolean;
  photos?: Photos;
}

export function buildApp({
  databaseUrl,
  logger = false,
  photos,
}: AppOptions): FastifyInstance {
  const app = Fastify({ logger });

  // Short timeouts so the status page reports "down" within a few seconds
  // instead of hanging while Postgres is unreachable.
  const pool = new pg.Pool({
    connectionString: databaseUrl,
    connectionTimeoutMillis: 2000,
    query_timeout: 2000,
  });
  // Without a listener, an idle connection dropped by Postgres (for example a
  // database restart) is an unhandled 'error' event and crashes the API.
  pool.on('error', (err) =>
    app.log.warn('idle database client error: %s', err.message),
  );
  app.addHook('onClose', () => pool.end());

  app.get('/api/health', async (_request, reply) => {
    try {
      await pool.query('SELECT 1');
      return { api: 'up', database: 'up' };
    } catch (err) {
      app.log.warn({ err }, 'database health check failed');
      return reply.code(503).send({ api: 'up', database: 'down' });
    }
  });

  app.register(stockRoutes, { pool, photos });

  return app;
}
