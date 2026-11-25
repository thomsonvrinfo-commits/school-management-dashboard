/**
 * What the Worker's settings file must always say, whichever copy of it a branch carries (the template in this repository, or the
 * production copy that holds the real Hyperdrive id). It reads the file as text; it never contacts Cloudflare.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const text = readFileSync(fileURLToPath(new URL("../wrangler.toml", import.meta.url)), "utf8");
/** The file's lines with their numbers, comments removed (a "#" inside a quoted value is not a comment). */
const lines = text.split(/\r?\n/).map((raw, i) => ({ n: i + 1, code: raw.replace(/^\s*#.*$/, "").replace(/\s#\s.*$/, "") }));

test("the Worker keeps the Node compatibility flag the database driver needs", () => {
  assert.match(
    lines.map((l) => l.code).join("\n"),
    /^\s*compatibility_flags\s*=\s*\[[^\]]*"nodejs_compat[a-z_0-9]*"/m,
    "apps/api/wrangler.toml must list nodejs_compat in compatibility_flags: postgres.js does not run in a Worker without it",
  );
});

test("the database is bound under the name the code reads (HYPERDRIVE)", () => {
  assert.match(lines.map((l) => l.code).join("\n"), /\[\[hyperdrive\]\][^[]*binding\s*=\s*"HYPERDRIVE"/);
});

test("no database address with a password is written in the file (it is committed to GitHub)", () => {
  const found: number[] = [];
  for (const { n, code } of lines) {
    for (const m of code.matchAll(/postgres(?:ql)?:\/\/[^\s"']*?:[^\s"'@]+@([^\s"'\/:?]+)/gi)) {
      const host = (m[1] ?? "").toLowerCase();
      if (!["localhost", "127.0.0.1", "::1", "[::1]"].includes(host)) found.push(n);
    }
  }
  // Only line numbers are reported: the value is a secret and a test log is not the place for it.
  assert.deepEqual(found, [], `apps/api/wrangler.toml line(s) ${found.join(", ")} hold a database address with a password for a real host. Remove it, change the database password, and use the Hyperdrive id instead.`);
});

test("the guard against a committed password works (and does not complain about the local development address)", () => {
  const scan = (s: string) => [...s.matchAll(/postgres(?:ql)?:\/\/[^\s"']*?:[^\s"'@]+@([^\s"'\/:?]+)/gi)].map((m) => (m[1] ?? "").toLowerCase());
  assert.deepEqual(scan(`localConnectionString = "postgres://schoolpulse:schoolpulse@localhost:5432/schoolpulse"`), ["localhost"]);
  assert.deepEqual(scan(`x = "postgresql://owner:s3cret@ep-cool-123.eu-west-2.aws.neon.tech/neondb?sslmode=require"`), ["ep-cool-123.eu-west-2.aws.neon.tech"]);
  assert.deepEqual(scan(`id = "0123456789abcdef0123456789abcdef"`), []);
});
