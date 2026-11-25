/**
 * Apply SQL migrations to DATABASE_URL.
 *   DATABASE_URL=postgres://... npm run db:migrate              applies every migration not yet applied
 *   DATABASE_URL=postgres://... npm run db:migrate -- --check   only lists them; writes nothing (not even the bookkeeping table)
 * It always says which database it is aimed at (host and name, never the password) before it does anything.
 */
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import postgres from "postgres";
import { describeTarget } from "../src/target.ts";
import { migrate, pendingMigrations } from "../src/migrate.ts";
import { postgresJsRunner } from "../src/postgres-js.ts";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is required");
const extra = process.argv.slice(2).filter((a) => a !== "--check");
if (extra.length) throw new Error(`Unknown option "${extra[0]}". The only option is --check.`);
const checkOnly = process.argv.includes("--check");

const dir = fileURLToPath(new URL("../migrations/", import.meta.url));
const migrations = readdirSync(dir)
  .filter((f) => f.endsWith(".sql"))
  .map((name) => ({ name, sql: readFileSync(dir + name, "utf8") }));

console.log(`Database: ${describeTarget(url)}`);
const sql = postgres(url, { max: 1 });
try {
  if (checkOnly) {
    const pending = await pendingMigrations(postgresJsRunner(sql), migrations);
    console.log(pending.length ? `Check only, nothing changed. Not applied yet: ${pending.join(", ")}` : "Check only, nothing changed. Database is up to date.");
  } else {
    const applied = await migrate(postgresJsRunner(sql), migrations);
    console.log(applied.length ? `Applied: ${applied.join(", ")}` : "Database is up to date.");
  }
} finally {
  await sql.end();
}
