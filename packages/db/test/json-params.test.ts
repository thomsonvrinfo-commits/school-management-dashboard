/**
 * JSON going into the database through the production driver.
 *
 * The first GitHub run of the development seed failed with `cannot extract elements from a scalar` (SQLSTATE 22023).
 * Cause: the seed sent JSON TEXT to a `$n::jsonb` parameter. postgres.js learns from the server that the parameter is
 * jsonb and runs the value through its jsonb serializer, which is JSON.stringify, so text that already is JSON is
 * stringified a second time and arrives as ONE JSON string, not as the array or object it spells. `jsonb_array_elements`
 * then refuses it. The same mistake in `audit_log.details` and `processed_operations.result` fails silently instead: the
 * column stores a string where an object belongs, and the Activity screen then shows no detail for that entry.
 * The fix is in the SQL: `$n::text::jsonb`. The server then calls the parameter text, the driver passes it through
 * unchanged, and the cast does the parsing.
 *
 * Two kinds of check: a scan of the source that no `$n::jsonb` comes back (no database needed), and checks on a real
 * PostgreSQL with values sent the way the driver sends them. With PSQL_TEST_CONN the test runner reproduces the driver's
 * serialization (pg-test-runner.ts, `asSentByDriver`); with TEST_DATABASE_URL the real postgres.js is used, so the
 * "trap" test below is then also a direct check on the driver itself.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { createTestDatabase, loadMigrations, pgTestsEnabled } from "../testing/pg-test-runner.ts";
import { DEV_IDS, createAdminDb, createDb, createStaffDb, migrate, seedDev } from "../src/index.ts";

const skip = pgTestsEnabled() ? false : "no PostgreSQL configured (set PSQL_TEST_CONN)";

// ---------- the source scan (no database) ----------

const root = fileURLToPath(new URL("../../..", import.meta.url));
const tsFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? tsFiles(join(dir, e.name)) : e.name.endsWith(".ts") ? [join(dir, e.name)] : []));
const SOURCE = ["packages/db/src", "packages/db/scripts", "apps/api/src", "apps/api/scripts"].flatMap((d) => tsFiles(join(root, d)));
const norm = (p: string) => p.replaceAll("\\", "/");

test("no statement sends a $n placeholder straight to jsonb or json: structured values are cast as $n::text::jsonb", () => {
  const offenders: string[] = [];
  let correct = 0;
  for (const file of SOURCE) {
    // comments may name the wrong form to warn against it (sql.ts does); only code counts
    const text = readFileSync(file, "utf8").split("\n").filter((line) => !/^\s*(\*|\/\*|\/\/)/.test(line)).join("\n");
    correct +=(text.match(/\$\d+::text::jsonb/g) ?? []).length;
    for (const m of text.matchAll(/\$\d+::json\w*|cast\(\s*\$\d+\s+as\s+jsonb?\b/gi)) offenders.push(`${norm(file).split("/").slice(-3).join("/")}: ${m[0]}`);
  }
  // the scan must really have looked, and at the write paths this rule exists for
  for (const must of ["packages/db/src/seed.ts", "packages/db/src/postgres-store.ts", "packages/db/src/postgres-staff-store.ts"]) {
    assert.ok(SOURCE.some((f) => norm(f).endsWith(must)), `the scan did not reach ${must}`);
  }
  assert.ok(correct >= 7, `expected the seed, the sync result and both audit writers to use $n::text::jsonb, found ${correct}`);
  assert.deepEqual(offenders, [], "use $n::text::jsonb: postgres.js stringifies a value a second time when the server says the parameter is jsonb");
});

// ---------- on a real PostgreSQL, values sent the way the driver sends them ----------

/** Runs `fn` with the test runner sending values as the production driver does. (With TEST_DATABASE_URL the real driver is used regardless.) */
async function asDriver<T>(fn: () => Promise<T>): Promise<T> {
  const was = process.env.PSQL_TEST_EXTENDED;
  process.env.PSQL_TEST_EXTENDED = "1";
  try {
    return await fn();
  } finally {
    if (was === undefined) delete process.env.PSQL_TEST_EXTENDED;
    else process.env.PSQL_TEST_EXTENDED = was;
  }
}

test("the trap: JSON text sent to a $n::jsonb parameter arrives as one string; $n::text::jsonb arrives as the array", { skip }, async () => {
  const t = await createTestDatabase({ migrate: false });
  try {
    const text = JSON.stringify([{ id: 1 }, { id: 2 }]);
    await asDriver(async () => {
      await assert.rejects(
        t.runner.query(`select count(*)::int as n from jsonb_array_elements($1::jsonb)`, [text]),
        /cannot extract elements from a scalar/,
      );
      const rows = await t.runner.query<{ n: number }>(`select count(*)::int as n from jsonb_array_elements($1::text::jsonb)`, [text]);
      assert.equal(rows[0]?.n, 2);
    });
  } finally {
    await t.drop();
  }
});

test("the development seed loads when values are sent the way the production driver sends them (what GitHub's first run found)", { skip }, async () => {
  const t = await createTestDatabase();
  try {
    const result = await asDriver(() => seedDev(t.runner, { today: "2026-10-08", passwordHash: "x" }));
    assert.ok(result.students > 0 && result.attendance > 0, "the seed reported what it loaded");
    const counts = await t.runner.query<{ s: number; a: number; c: number }>(
      `select (select count(*) from students)::int as s, (select count(*) from attendance_records)::int as a, (select count(*) from classes)::int as c`,
    );
    assert.equal(counts[0]?.s, result.students);
    assert.equal(counts[0]?.a, result.attendance);
    assert.ok((counts[0]?.c ?? 0) > 0);
  } finally {
    await t.drop();
  }
});

test("audit details and a sync result are stored as JSON objects, and read back as objects", { skip }, async () => {
  const t = await createTestDatabase();
  try {
    await seedDev(t.runner, { today: "2026-10-08", passwordHash: "x" });
    const entry = (name: string) => ({
      schoolId: DEV_IDS.school, actorUserId: DEV_IDS.head, action: "student.created", entityType: "student", entityId: null, opId: null,
      details: { name, fields: ["firstName", "lastName"], count: 2 },
    });
    const opId = "00000000-0000-4000-8000-0000000000a1";
    await asDriver(async () => {
      await createAdminDb(t.runner).store.appendAudit(entry("via-admin-store"));
      await createStaffDb(t.runner).store.appendAudit(entry("via-staff-store"));
      const { store } = createDb(t.runner);
      assert.equal(await store.claimOperation(DEV_IDS.school, opId, DEV_IDS.teacher, "device-1", "attendance.push"), true);
      await store.saveOperationResult(DEV_IDS.school, opId, { results: [{ studentId: "x", outcome: "applied" }], note: "kept" });
      assert.deepEqual((await store.getOperation(DEV_IDS.school, opId))?.result, { results: [{ studentId: "x", outcome: "applied" }], note: "kept" });
    });
    const audit = await t.runner.query<{ kind: string; name: string | null; n: number }>(
      `select jsonb_typeof(details) as kind, details->>'name' as name, jsonb_array_length(details->'fields')::int as n
         from audit_log where details->>'name' is not null or jsonb_typeof(details) <> 'object' order by id`,
    );
    assert.deepEqual(audit.map((r) => r.kind), ["object", "object"], "a string here is the double-encoding bug");
    assert.deepEqual(audit.map((r) => r.name), ["via-admin-store", "via-staff-store"]);
    assert.deepEqual(audit.map((r) => r.n), [2, 2]);
    const result = await t.runner.query<{ kind: string }>(`select jsonb_typeof(result) as kind from processed_operations where op_id = $1`, [opId]);
    assert.equal(result[0]?.kind, "object");
  } finally {
    await t.drop();
  }
});

// ---------- a database that already holds rows written the wrong way (what production could hold) ----------

const sqlOf = (dir: string, name: string) =>
  readFileSync(join(root, "packages/db", dir, name), "utf8").split("\n").filter((l) => !/^\s*--/.test(l)).join("\n").trim().replace(/;\s*$/, "");
const preflight = (name: string) => sqlOf("preflight", name);
const repair = (name: string) => sqlOf("repair", name);

test("everything in packages/db/preflight only reads: the one script that changes data is kept elsewhere", () => {
  const dir = join(root, "packages/db/preflight");
  const files = readdirSync(dir).filter((f) => f.endsWith(".sql"));
  assert.ok(files.length >= 4, `expected the four pre-flight files, found ${files.length}`);
  // words inside quoted text are messages (0002's names what a role cannot "create"), not statements
  const withoutQuotedText = (sql: string) => sql.replace(/'(?:[^']|'')*'/g, "''");
  for (const f of files) {
    const code = withoutQuotedText(sqlOf("preflight", f)).toLowerCase();
    assert.doesNotMatch(code, /\b(insert\s+into|update\s+\w+\s+set|delete\s+from|drop\s|alter\s|truncate\s|create\s|begin\b|commit\b)/, `${f} must only read`);
  }
  // and the guard can see what it is for: the repair script, read the same way, is caught
  assert.match(withoutQuotedText(sqlOf("repair", "json_shape_repair.sql")).toLowerCase(), /update\s+\w+\s+set/);
});

test("the data-shape check finds rows stored as a JSON string, the repair fixes only those, and both run on the schema production has today", { skip }, async () => {
  const t = await createTestDatabase({ migrate: false });
  try {
    // exactly what production has: migration 0001 only
    await migrate(t.runner, loadMigrations().filter((m) => m.name.startsWith("0001")));
    const school = "00000000-0000-4000-8000-0000000000a1";
    const user = "00000000-0000-4000-8000-0000000000a2";
    await t.runner.query(`insert into schools (id, name) values ($1, 'Shape School')`, [school]);
    await t.runner.query(`insert into users (id, email, name, password_hash) values ($1, 'shape@example.test', 'Shape', 'x')`, [user]);

    assert.deepEqual(await t.runner.query(preflight("json_shape.sql")), [], "an empty database has nothing to report");

    // rows as the old code wrote them through the driver (the wrong cast, on purpose), next to rows written correctly
    await asDriver(async () => {
      const bad = `insert into audit_log (school_id, actor_user_id, action, entity_type, details) values ($1, $2, 'student.created', 'student', $3::jsonb)`;
      const good = `insert into audit_log (school_id, actor_user_id, action, entity_type, details) values ($1, $2, 'student.created', 'student', $3::text::jsonb)`;
      await t.runner.query(bad, [school, user, JSON.stringify({ name: "Kuda" })]);
      await t.runner.query(bad, [school, user, JSON.stringify(["a", "b"])]);
      await t.runner.query(good, [school, user, JSON.stringify({ name: "Rudo" })]);
      await t.runner.query(`insert into processed_operations (school_id, op_id, user_id, device_id, type) values ($1, $2, $3, 'd', 'attendance.push')`, [school, "00000000-0000-4000-8000-0000000000b1", user]);
      await t.runner.query(`update processed_operations set result = $2::jsonb where op_id = $1`, ["00000000-0000-4000-8000-0000000000b1", JSON.stringify({ ok: true })]);
    });
    // a details value that is genuinely a string (not JSON text) must be left alone by the repair
    await t.runner.query(`insert into audit_log (school_id, actor_user_id, action, entity_type, details) values ($1, $2, 'x.y', 'thing', to_jsonb('just words'::text))`, [school, user]);

    const found = await t.runner.query<{ severity: string; problem: string; school_id: string; detail: string }>(preflight("json_shape.sql"));
    assert.deepEqual(found.map((r) => [r.severity, r.problem]).sort(), [["advisory", "audit_details_stored_as_string"], ["advisory", "operation_result_stored_as_string"]]);
    assert.ok(found.every((r) => r.school_id === school));
    assert.match(found.find((r) => r.problem === "audit_details_stored_as_string")!.detail, /^3 activity entries/, "two wrong rows and the genuine string are counted: the check reports, it does not judge");

    await t.runner.exec(repair("json_shape_repair.sql"));

    const after = await t.runner.query<{ kind: string; v: string }>(`select jsonb_typeof(details) as kind, details::text as v from audit_log order by id`);
    assert.deepEqual(after.map((r) => r.kind), ["object", "array", "object", "string"]);
    assert.deepEqual(after.map((r) => JSON.parse(r.v)), [{ name: "Kuda" }, ["a", "b"], { name: "Rudo" }, "just words"], "repaired rows read as the original values; the plain string is untouched");
    assert.equal((await t.runner.query<{ k: string }>(`select jsonb_typeof(result) as k from processed_operations`))[0]?.k, "object");
    // what is left is only the genuine string, which the repair deliberately did not touch
    assert.equal((await t.runner.query(preflight("json_shape.sql"))).length, 1);
    await t.runner.exec(repair("json_shape_repair.sql")); // twice is harmless
    assert.deepEqual((await t.runner.query<{ k: string }>(`select jsonb_typeof(details) as k from audit_log order by id`)).map((r) => r.k), ["object", "array", "object", "string"]);
  } finally {
    await t.drop();
  }
});
