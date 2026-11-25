/**
 * Stops a Cloudflare Pages build that has no API address, in plain words.
 *
 * Without VITE_API_URL the app is built to call the API on its OWN address. On Cloudflare Pages that is always wrong: the API
 * is a separate Worker, so every sign-in would be sent to the static site, which answers 405, and nothing in the build says why.
 * That cost days once. Pages sets CF_PAGES=1 during its builds; on a developer's computer it is not set, and an empty value
 * stays allowed there (the dev server forwards API calls itself).
 *
 * Plain JavaScript, like require-node.mjs, so it runs before anything else on any Node.
 */
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** `env` is process.env (or a stand-in). Returns the message to show, or null when the build may go on. */
export function apiUrlProblem(env) {
  if (env.CF_PAGES !== "1") return null;
  if (String(env.VITE_API_URL ?? "").trim() !== "") return null;
  return (
    "This Cloudflare Pages build has no VITE_API_URL, so the app would call its own address instead of the API and every sign-in would fail with 405.\n" +
    "Cloudflare, Workers & Pages, this project, Settings > Variables and secrets: add VITE_API_URL = the API's address (https://..., no path, no trailing slash)\n" +
    "for the environment being built (Production or Preview), then retry the deployment."
  );
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  const problem = apiUrlProblem(process.env);
  if (problem) {
    console.error(problem);
    process.exit(1);
  }
}
