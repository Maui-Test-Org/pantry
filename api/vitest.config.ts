import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globalSetup: ['./src/test-database.ts'],
    // Test files share the pantry_test database, so they run one at a time.
    fileParallelism: false,
  },
});
