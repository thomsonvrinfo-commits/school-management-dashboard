/**
 * The two things the deployment steps lean on before any migration runs on a database that matters: saying which database
 * an address points at without leaking its password, and listing what a migration run WOULD apply without changing anything.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createTestDatabase, loadMigrations, pgTestsEnabled } from "../testing/pg-test-runner.ts";
import { describeTarget, migrate, pendingMigrations } from "../src/index.ts";

const skip = pgTestsEnabled() ? false : "no PostgreSQL configured (set PSQL_TEST_CONN)";

test("describeTarget names host, port and database, and never the user or the password", () => {
  const said = describeTarget("postgres://app_user:S3cretP%40ss@ep-cool-name-123.eu-west-2.aws.neon.tech/neondb?sslmode=require");
  assert.equal(said, "ep-cool-name-123.eu-west-2.aws.neon.tech/neondb");
  assert.equal(describeTarget("postgres://u:p@localhost:5432/schoolpulse"), "localhost:5432/schoolpulse");
  for (const s of [said, describeTarget("postgres://u:hunter2@h/db")]) assert.ok(!/hunter2|S3cret|app_user/.test(s), s);
});

test("describeTarget never echoes an address it cannot read (the password is in it)", () => {
  // A port that is not a number is a mistake people really make when they paste an address together by hand.
  const unreadable = "postgres://user:Secr3tWord@host:not-a-port/db";
  const said = describeTarget(unreadable);
  assert.match(said, /unreadable/);
  assert.ok(!/Secr3tWord|user/.test(said), said);
  // An address that parses with odd characters in the password still prints only host and database.
  assert.equal(describeTarget("postgres://user:pa ss@@word@host/db"), "host/db");
  assert.match(describeTarget(undefined), /no DATABASE_URL/);
  assert.match(describeTarget("not a url at all"), /unreadable/);
});

test("pendingMigrations lists what a run would apply, in order, and changes nothing", { skip }, async () => {
  const all = loadMigrations();
  const names = all.map((m) => m.name).sort();
  const db = await createTestDatabase({ migrate: false });
  try {
    const tables = async () => (await db.runner.query<{ t: string }>(`select table_name t from information_schema.tables where table_schema = 'public' order by 1`)).map((r) => r.t);

    // An empty database: everything is pending, and looking did not create the bookkeeping table.
    assert.deepEqual(await pendingMigrations(db.runner, all), names);
    assert.deepEqual(await tables(), []);

    // A database that has only 0001 (the live one): 0002..0004 are pending.
    await migrate(db.runner, all.filter((m) => m.name === "0001_init.sql"));
    const before = await tables();
    assert.deepEqual(await pendingMigrations(db.runner, all), names.filter((n) => n !== "0001_init.sql"));
    assert.deepEqual(await tables(), before, "looking changes no table");
    const rows = async () => (await db.runner.query<{ n: string }>("select count(*)::text n from schema_migrations"))[0]!.n;
    assert.equal(await rows(), "1", "looking records no migration");

    // After a full run nothing is pending.
    await migrate(db.runner, all);
    assert.deepEqual(await pendingMigrations(db.runner, all), []);
  } finally {
    await db.drop();
  }
});
