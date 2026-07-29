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
      // Enforced only when a database is present, because without one the
      // integration suites skip and coverage is ~8.5% — a guaranteed failure that
      // says nothing about the code and would tempt someone to lower the gate.
      // CI always qualifies: ci-guard.test.ts makes TEST_DATABASE_URL mandatory there.
      //
      // Measured in CI at 90.58% stmts / 83.95% br / 90.59% fn, with the gate a
      // point or two under so honest refactors don't trip it but a real regression
      // does. Raise as coverage improves; never lower one to turn a build green.
      thresholds: process.env.TEST_DATABASE_URL
        ? { statements: 89, lines: 89, branches: 82, functions: 89 }
        : undefined,
    },
  },
});
