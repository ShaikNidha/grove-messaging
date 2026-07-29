import { describe, expect, it } from 'vitest';

/**
 * The eight integration suites self-skip when TEST_DATABASE_URL is unset, which keeps
 * a laptop without Docker usable. That same behaviour would let CI report success
 * having executed only the unit tests, so in CI the variable is mandatory: this guard
 * turns a missing database into a red build instead of a quiet 56-test skip.
 *
 * Locally the guard does not run at all.
 */
describe('CI integration guard', () => {
  it.runIf(process.env.CI)('CI provides TEST_DATABASE_URL, so no integration suite can silently skip', () => {
    expect(process.env.TEST_DATABASE_URL).toBeTruthy();
  });
});
