/**
 * A green run must not be able to mean "the database tests never ran". Without PSQL_TEST_CONN or TEST_DATABASE_URL every real-PostgreSQL
 * test (about 264 of them) skips itself and says so, and the run still passes. On a personal computer that is fine and is printed in the
 * summary. In the automatic checks (GitHub sets CI=true) a missing database is a broken setup, so it must fail loudly.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { pgTestsEnabled } from "../testing/pg-test-runner.ts";

test("in the automatic checks (CI=true) a database is configured, so the database tests really run", () => {
  if (process.env.CI !== "true") return;
  assert.ok(pgTestsEnabled(), "CI=true but neither PSQL_TEST_CONN nor TEST_DATABASE_URL is set: every database test would skip and the run would still be green");
});

// The inner runs below execute this same file; they must not start inner runs of their own.
test("the guard itself: it fails with CI=true and no database, and passes with a database or off CI", { skip: process.env.GUARD_INNER_RUN === "1" }, () => {
  const self = fileURLToPath(import.meta.url);
  const run = (env: Record<string, string>) => {
    const clean: Record<string, string> = { ...(process.env as Record<string, string>) };
    delete clean.CI; delete clean.PSQL_TEST_CONN; delete clean.TEST_DATABASE_URL; delete clean.NODE_TEST_CONTEXT;
    return spawnSync(process.execPath, ["--no-warnings", "--test", self], { env: { ...clean, ...env, GUARD_INNER_RUN: "1" }, encoding: "utf8", timeout: 60_000 }).status;
  };
  assert.notEqual(run({ CI: "true" }), 0, "CI with no database must fail");
  assert.equal(run({ CI: "true", PSQL_TEST_CONN: "host=localhost" }), 0, "CI with a database configured passes (nothing is connected to here)");
  assert.equal(run({}), 0, "a personal computer with no database is allowed");
});
