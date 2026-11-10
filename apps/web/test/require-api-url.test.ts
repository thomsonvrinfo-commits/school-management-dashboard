import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

const web = fileURLToPath(new URL("..", import.meta.url));
const checkFile = pathToFileURL(fileURLToPath(new URL("../scripts/require-api-url.mjs", import.meta.url))).href;

/** The check is plain .mjs; it is loaded by address (not a written-out import) so the repository's import check has nothing to trip on. */
const problems = (envs: Record<string, string>[]): (string | null)[] =>
  JSON.parse(
    execFileSync(
      process.execPath,
      ["--input-type=module", "-e", `const { apiUrlProblem } = await import(process.argv[1]); console.log(JSON.stringify(JSON.parse(process.argv[2]).map(apiUrlProblem)))`, checkFile, JSON.stringify(envs)],
      { cwd: web, encoding: "utf8" },
    ),
  );

test("a Cloudflare Pages build without VITE_API_URL is stopped; every other case may go on", () => {
  const [pagesEmpty, pagesMissing, pagesBlank, pagesSet, localEmpty, localSet, pagesOtherFlag] = problems([
    { CF_PAGES: "1", VITE_API_URL: "" },
    { CF_PAGES: "1" },
    { CF_PAGES: "1", VITE_API_URL: "   " },
    { CF_PAGES: "1", VITE_API_URL: "https://schoolpulse-api.example.workers.dev" },
    { VITE_API_URL: "" },
    { VITE_API_URL: "http://localhost:8787" },
    { CF_PAGES: "0" },
  ]);
  for (const stopped of [pagesEmpty, pagesMissing, pagesBlank]) {
    assert.match(stopped ?? "", /VITE_API_URL/);
    assert.match(stopped ?? "", /Variables and secrets/);
  }
  assert.deepEqual([pagesSet, localEmpty, localSet, pagesOtherFlag], [null, null, null, null]);
});

test("run as a command it exits 1 and says why on Pages without the variable, and exits 0 everywhere else", () => {
  const run = (env: Record<string, string>) => {
    const clean: Record<string, string> = { ...(process.env as Record<string, string>) };
    delete clean.CF_PAGES; delete clean.VITE_API_URL;
    return spawnSync(process.execPath, ["scripts/require-api-url.mjs"], { cwd: web, env: { ...clean, ...env }, encoding: "utf8" });
  };
  const stopped = run({ CF_PAGES: "1" });
  assert.equal(stopped.status, 1);
  assert.match(stopped.stderr, /no VITE_API_URL/);
  assert.equal(run({ CF_PAGES: "1", VITE_API_URL: "https://api.example.workers.dev" }).status, 0);
  assert.equal(run({}).status, 0);
});

test("the build command runs this check before anything else that reads the variable", () => {
  const build = (JSON.parse(readFileSync(`${web}/package.json`, "utf8")) as { scripts: { build: string } }).scripts.build;
  assert.ok(build.includes("node scripts/require-api-url.mjs && "), `the build script is: ${build}`);
  assert.ok(build.indexOf("require-api-url.mjs") < build.indexOf("vite build"), "it must run before the build");
});
