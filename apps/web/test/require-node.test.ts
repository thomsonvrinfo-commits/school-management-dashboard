import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const web = fileURLToPath(new URL("..", import.meta.url));

/**
 * The check is a plain .mjs file (it must run on a Node too old for TypeScript files), so it is exercised through node itself.
 * The file is passed in by address rather than written into the code, so that the import check (which reads every quoted import
 * in this repository) is not shown an import that only exists inside a string.
 */
const checkFile = pathToFileURL(fileURLToPath(new URL("../scripts/require-node.mjs", import.meta.url))).href;
const verdicts = (versions: string[]): boolean[] =>
  JSON.parse(
    execFileSync(
      process.execPath,
      ["--input-type=module", "-e", `const { nodeIsNewEnough } = await import(process.argv[1]); console.log(JSON.stringify(JSON.parse(process.argv[2]).map(nodeIsNewEnough)))`, checkFile, JSON.stringify(versions)],
      { cwd: web, encoding: "utf8" },
    ),
  );

test("Node versions that can run the build's TypeScript files are accepted, older ones are not", () => {
  assert.deepEqual(
    verdicts(["22.18.0", "22.22.0", "22.100.1", "23.6.0", "24.0.0", "25.1.2", "22.17.9", "22.16.0", "22.0.0", "23.5.9", "20.19.0", "18.20.0", "21.7.3", "garbage", ""]),
    [true, true, true, true, true, true, false, false, false, false, false, false, false, false, false],
  );
});

test("on this computer's Node the check passes, silently, and the build can begin", () => {
  const r = spawnSync(process.execPath, ["scripts/require-node.mjs"], { cwd: web, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, "");
});

test("the build command runs the check first", async () => {
  const { readFileSync } = await import("node:fs");
  const build = (JSON.parse(readFileSync(`${web}/package.json`, "utf8")) as { scripts: { build: string } }).scripts.build;
  assert.ok(build.startsWith("node scripts/require-node.mjs && "), `the build script is: ${build}`);
});
