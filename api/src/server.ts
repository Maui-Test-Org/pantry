import { bucketPhotos } from './photos.js';
import { setTimeout as sleep } from 'node:timers/promises';
import { buildApp } from './app.js';
import { migrate } from './migrate.js';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error(
    'DATABASE_URL is not set. Copy .env.example to .env, or see README.md.',
  );
  process.exit(1);
}

const app = buildApp({
  databaseUrl,
  logger: true,
  photos: process.env.PHOTO_BUCKET
    ? bucketPhotos(process.env.PHOTO_BUCKET)
    : undefined,
});

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, async () => {
    await app.close();
    process.exit(0);
  });
}

await app.listen({
  port: Number(process.env.PORT ?? 3000),
  host: process.env.HOST ?? '0.0.0.0',
});

// Migrating after listening keeps the API up while Postgres is unreachable, so the status page
// can report the database as down; the retries apply the migrations once it is back.
const RETRY_SECONDS = 3;
for (;;) {
  try {
    const applied = await migrate(databaseUrl);
    app.log.info(
      applied.length > 0
        ? `applied migrations: ${applied.join(', ')}`
        : 'database schema is up to date',
    );
    break;
  } catch (err) {
    app.log.error(
      { err },
      `could not apply migrations, trying again in ${RETRY_SECONDS} seconds`,
    );
    await sleep(RETRY_SECONDS * 1000);
  }
}
