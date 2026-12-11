import { buildApp } from './app.js';
import { migrate } from './migrate.js';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error(
    'DATABASE_URL is not set. Copy .env.example to .env, or see README.md.',
  );
  process.exit(1);
}

const app = buildApp({ databaseUrl, logger: true });

const applied = await migrate(databaseUrl);
app.log.info(
  applied.length > 0
    ? `applied migrations: ${applied.join(', ')}`
    : 'database schema is up to date',
);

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
