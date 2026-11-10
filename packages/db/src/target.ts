/**
 * Which database an address points at, in words that are safe to print: host, port and database name. Never the user name or
 * the password, and never the address itself when it cannot be read (an unreadable address is usually a password with a
 * character that needs escaping, so echoing it would print the password).
 *
 * Every command that touches a database prints this first, so that whoever runs it can see, before anything is written, whether
 * the terminal is aimed at the rehearsal copy or at the live database.
 */
export function describeTarget(url: string | undefined): string {
  if (!url) return "(no DATABASE_URL set)";
  try {
    const u = new URL(url);
    if (!u.hostname) return "(unreadable DATABASE_URL)";
    return `${u.hostname}${u.port ? `:${u.port}` : ""}${u.pathname}`;
  } catch {
    return "(unreadable DATABASE_URL)";
  }
}
