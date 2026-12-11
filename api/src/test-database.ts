import pg from 'pg';
import type { TestProject } from 'vitest/node';
import { migrate } from './migrate.js';

declare module 'vitest' {
  export interface ProvidedContext {
    databaseUrl: string;
  }
}

const TEST_DATABASE = 'pantry_test';

// Vitest global setup: the API tests write rows, so they get a database of their own on the
// same server as DATABASE_URL (or the Postgres from `docker compose up -d db`), never pantry.
export default async function setup(project: TestProject) {
  const serverUrl =
    process.env.DATABASE_URL ??
    'postgres://pantry:pantry@localhost:5432/pantry';
  const testUrl = new URL(serverUrl);
  testUrl.pathname = `/${TEST_DATABASE}`;

  const client = new pg.Client({ connectionString: serverUrl });
  await client.connect();
  try {
    const { rowCount } = await client.query(
      'SELECT 1 FROM pg_database WHERE datname = $1',
      [TEST_DATABASE],
    );
    if (rowCount === 0) {
      await client.query(`CREATE DATABASE ${TEST_DATABASE}`).catch((err) => {
        // Another test run created it between the check and here.
        if (err.code !== '42P04') throw err;
      });
    }
  } finally {
    await client.end();
  }

  await migrate(testUrl.href);
  project.provide('databaseUrl', testUrl.href);
}
