import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    // Integration tests need a Postgres; they self-skip when TEST_DATABASE_URL is unset.
    testTimeout: 20_000,
  },
});
