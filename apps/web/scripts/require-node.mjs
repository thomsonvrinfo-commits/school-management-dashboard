/**
 * Stops the web build early, in plain words, when Node is too old.
 *
 * The build runs TypeScript files directly (scripts/write-headers.ts writes the security headers), which Node can only do without a
 * flag from 22.18 (22.x) or 23.6 (23.x). On an older Node the build would fail much later with "Unknown file extension .ts", which says
 * nothing about the cause. Cloudflare Pages picks its own Node version unless the build variable NODE_VERSION says otherwise.
 *
 * This file is plain JavaScript on purpose: it has to run on the Node that is too old to run the TypeScript ones.
 */
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** `version` as Node writes it ("22.18.0"). */
export function nodeIsNewEnough(version) {
  const [major = 0, minor = 0] = String(version).split(".").map((part) => Number.parseInt(part, 10));
  return major > 23 || (major === 23 && minor >= 6) || (major === 22 && minor >= 18);
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  if (!nodeIsNewEnough(process.versions.node)) {
    console.error(
      `The web build needs Node 22.18 or newer, and this is Node ${process.versions.node}.\n` +
        `On Cloudflare Pages: Settings > Variables and secrets > add NODE_VERSION = 22.18.0 (plain text), then retry the deployment.\n` +
        `On your own computer: install Node 22.18 or newer from nodejs.org.`,
    );
    process.exit(1);
  }
}
