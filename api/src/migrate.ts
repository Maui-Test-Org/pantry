import { readdir, readFile } from 'node:fs/promises';
import pg from 'pg';

// Resolves to api/migrations from both api/src (tsx, tests) and api/dist (built).
const MIGRATIONS_DIR = new URL('../migrations/', import.meta.url);

// Any fixed number works, as long as nothing else in this database takes the same advisory lock.
const MIGRATION_LOCK = 7_340_001;

// Applies every api/migrations/*.sql file not yet recorded in schema_migrations, in file name
// order, each in its own transaction. Returns the names of the files it applied.
export async function migrate(databaseUrl: string): Promise<string[]> {
  const client = new pg.Client({
    connectionString: databaseUrl,
    connectionTimeoutMillis: 2000,
  });
  await client.connect();
  try {
    // Two API containers starting at once would otherwise both apply the same file.
    await client.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK]);
    await client.query(
      `CREATE TABLE IF NOT EXISTS schema_migrations (
        name text PRIMARY KEY,
        applied_at timestamptz NOT NULL DEFAULT now()
      )`,
    );
    const { rows } = await client.query<{ name: string }>(
      'SELECT name FROM schema_migrations',
    );
    const done = new Set(rows.map((row) => row.name));
    const files = (await readdir(MIGRATIONS_DIR))
      .filter((file) => file.endsWith('.sql'))
      .sort();

    const applied: string[] = [];
    for (const file of files) {
      if (done.has(file)) continue;
      const sql = await readFile(new URL(file, MIGRATIONS_DIR), 'utf8');
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [
          file,
        ]);
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw new Error(`Migration ${file} failed`, { cause: err });
      }
      applied.push(file);
    }
    return applied;
  } finally {
    // Ending the session also releases the advisory lock.
    await client.end();
  }
}
