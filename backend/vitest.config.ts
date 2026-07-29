import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    // Integration tests need a Postgres; they self-skip when TEST_DATABASE_URL is unset.
    testTimeout: 20_000,
    // Every integration file runs runMigrations() against the same database in its
    // beforeAll. Running files serially keeps them off each other's migration table.
    fileParallelism: false,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      // Type-only declarations and the Drizzle table definitions carry no branches —
      // counting them would inflate the number without measuring any logic.
      exclude: ['src/types/**', 'src/db/schema.ts'],
      reporter: ['text-summary', 'text', 'lcov'],
    },
  },
});
