import { afterAll, beforeAll, describe, expect, inject, it, vi } from 'vitest';
import { once } from 'node:events';
import { createServer, type AddressInfo, type Socket } from 'node:net';
import pg from 'pg';
import { migrate } from './migrate.js';

// A database of its own, so applying migrations from scratch leaves pantry_test alone.
const SCRATCH_DATABASE = 'pantry_test_migrate';
const serverUrl = inject('databaseUrl');
const scratchUrl = new URL(serverUrl);
scratchUrl.pathname = `/${SCRATCH_DATABASE}`;

async function onServer(sql: string) {
  const client = new pg.Client({ connectionString: serverUrl });
  await client.connect();
  try {
    await client.query(sql);
  } finally {
    await client.end();
  }
}

describe('migrate', () => {
  beforeAll(async () => {
    await onServer(`DROP DATABASE IF EXISTS ${SCRATCH_DATABASE} WITH (FORCE)`);
    await onServer(`CREATE DATABASE ${SCRATCH_DATABASE}`);
  });

  afterAll(async () => {
    await onServer(`DROP DATABASE IF EXISTS ${SCRATCH_DATABASE} WITH (FORCE)`);
  });

  it('applies each migration once, even when two runs start together', async () => {
    const [first, second] = await Promise.all([
      migrate(scratchUrl.href),
      migrate(scratchUrl.href),
    ]);

    expect([...first, ...second]).toEqual([
      '001_create_stock_items.sql',
      '002_add_reorder_level.sql',
      '003_item_photo.sql',
    ]);
    expect(await migrate(scratchUrl.href)).toEqual([]);

    const client = new pg.Client({ connectionString: scratchUrl.href });
    await client.connect();
    try {
      const { rows } = await client.query(
        'SELECT name FROM schema_migrations ORDER BY name',
      );
      expect(rows).toEqual([
        { name: '001_create_stock_items.sql' },
        { name: '002_add_reorder_level.sql' },
        { name: '003_item_photo.sql' },
      ]);
    } finally {
      await client.end();
    }
  });

  it('preserves existing items without photos', async () => {
    await migrate(scratchUrl.href);
    const client = new pg.Client({ connectionString: scratchUrl.href });
    await client.connect();
    try {
      await client.query(
        `ALTER TABLE stock_items DROP COLUMN photo_id; DELETE FROM schema_migrations WHERE name='003_item_photo.sql'; INSERT INTO stock_items(name,quantity,unit) VALUES('Rice',4,'kg')`,
      );
      await migrate(scratchUrl.href);
      expect(
        (
          await client.query(
            'SELECT name, quantity::float8,photo_id FROM stock_items',
          )
        ).rows,
      ).toEqual([{ name: 'Rice', quantity: 4, photo_id: null }]);
    } finally {
      await client.end();
    }
  });
  it('takes the password from PGPASSWORD when the URL has none', async () => {
    // Cloud Run passes the database password in PGPASSWORD, from Secret Manager, not in the URL.
    const withoutPassword = new URL(scratchUrl.href);
    const password = decodeURIComponent(withoutPassword.password);
    withoutPassword.password = '';
    vi.stubEnv('PGPASSWORD', password);
    try {
      await expect(migrate(withoutPassword.href)).resolves.toEqual(
        expect.any(Array),
      );
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('gives up after a few seconds when the server accepts but never answers', async () => {
    const sockets = new Set<Socket>();
    const silent = createServer((socket) => sockets.add(socket));
    silent.listen(0, '127.0.0.1');
    await once(silent, 'listening');
    const { port } = silent.address() as AddressInfo;
    try {
      await expect(
        migrate(`postgres://pantry:pantry@127.0.0.1:${port}/pantry`),
      ).rejects.toThrow(/timeout/);
    } finally {
      for (const socket of sockets) socket.destroy();
      silent.close();
    }
  }, 10_000);
});
