# Putting P1 live, from a Windows computer, one gate at a time

For the person who holds the keys (the owner). Everything here is typed into **PowerShell**. You do not need Docker, WSL or `psql`:
database checks are pasted into Neon's SQL editor, and the commands that change the database run from this repository with Node.

**The rule of this document:** a gate is a stop sign. Do the steps, tick the box at the bottom, and only then start the next gate.
If anything does not match what is written under "expect", **stop and send the output** (with any password blanked out) to
whoever is helping you. Nothing in Gates 0 to 3 changes the live site, the live Worker or the live database. **Gate 4 changes them,
and starts only when you have been told "go".**

What is being deployed: the P1 foundation (staff invitations, the activity log, stricter security headers, cheaper sync) on top of
Slice 1 and Slice 2, which are not live yet. The live system today is Slice 1 only, with migration 0001 only.

## 0. Before you start

**Two windows, never mixed.** Open one PowerShell window and title it `REHEARSAL`, and (only at Gate 4) a second titled `PRODUCTION`.
A database address lives only in the window you typed it into. If you are unsure which window you are in, close it and open a new one.

**Putting a database address into a window without leaving it in your history** (the typing is hidden):

```powershell
$s = Read-Host "Paste the Neon address (the typing is hidden)" -AsSecureString
$env:DATABASE_URL = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s))
```

Never paste an address or a password into a chat, a document or an email. When you finish with a window: `Remove-Item Env:DATABASE_URL`.

**Every database command prints `Database: <host>/<name>` first** (never the password). Read that line. It is the one check that
tells the rehearsal copy from the live database. Write down both hosts now, in a note on your phone:

| | host (looks like `ep-something-123456.region.aws.neon.tech`) |
|---|---|
| Live database | |
| Rehearsal copy (made in Gate 2) | |

**Use the direct address, not the pooled one.** In Neon, "Connect" shows a "Connection pooling" switch; switch it **off**. The
direct host has no `-pooler` in it. The migration command wants the direct one.

**Node.** `node -v` must say 22.18 or higher (22.18, 22.20, 24.x all fine). If not, install the current LTS from nodejs.org.

Get a clean copy of the repository state:

```powershell
cd C:\path\to\school-management-dashboard
git status
```

Expect nothing but these three untracked files (they are not part of the product; **never** add them): `apps/api/login-test.json`,
`apps/api/npx`, `apps/api/scripts/create-first-admin-hash.ts`. Never use `git add .` or `git add -A`; add files by name.

---

## Gate 0. Your branch has the latest fixes

Claude's fixes come as a *bundle file* (a single file that holds the commits). Save it in `C:\Users\<you>\Downloads\`.

```powershell
git fetch "$HOME\Downloads\schoolpulse-all-branches-6.bundle" "p1/usable-foundation:claude/p1-fixes"
git cherry -v integrate/p1-usable-foundation claude/p1-fixes
```

`git cherry` compares by content. A line starting with `-` is a change your branch already has. A line starting with `+` is a change
it is missing. The list is long because it starts at the first commit of the project, so look at the **last ten lines** (`git cherry -v integrate/p1-usable-foundation claude/p1-fixes | Select-Object -Last 10`).
Claude's fixes of 5 to 10 November have these titles; each that shows `+` is missing from your branch:

| Title | What it fixes |
|---|---|
| Stop saying "You are offline" when the problem is the server | the sign-in page blamed the phone's connection for a server problem |
| Make the "operator commands are not reachable" test work on Windows | a test that failed on Windows only because of `\` in paths |
| Fix JSON stored as one string through the production driver | the cause of GitHub's browser-job seed failure, plus a data check and repair |
| Operator commands: name a school by its id as well as its code | `reset-head` could not find the live school (it has no code) |
| Worker settings template: switch on nodejs_compat | **skip, see below** |
| Migrations: say which database, and add --check | the safe "look first" command used in every gate |
| Correct documents the review found wrong; make the restore drill compare columns... | documents and the restore test |
| Web build: stop early, in plain words, when Node is too old | a clear message if Pages uses an old Node |
| Automatic checks: run the tests the way the production driver sends SQL... | GitHub workflow and the Worker-settings test |
| The deployment documents: Windows runbook with stop/go gates... | this file, the runbook, the handoff |
| Web build: stop a Cloudflare Pages build that has no VITE_API_URL | the mistake that once cost days: the site built without the variable and called itself (405) |
| Handoff: current test counts and the VITE_API_URL build guard | notes only |

Cherry-pick every `+` line **from the top of the list downwards** (oldest first):

```powershell
git checkout integrate/p1-usable-foundation
git cherry-pick <hash-of-first-plus-line>
git cherry-pick <hash-of-next-plus-line>
```

Two commits need a decision:

- **"Worker settings template: switch on nodejs_compat" — skip it** if your `apps/api/wrangler.toml` is the production one (real Hyperdrive id,
  `ENVIRONMENT = "production"`). That file must never be replaced by the template. If a cherry-pick of it reports a conflict:
  `git cherry-pick --abort`, then carry on with the next commit.
- If a cherry-pick stops with a **conflict**, do not resolve it by guessing: `git cherry-pick --abort` and send the output of `git status`.

Then run the whole check on your own computer:

```powershell
npm install
npm test
npm run check:imports
npm run typecheck
$env:VITE_API_URL = "https://schoolpulse-api.wevibedapp.workers.dev"
npm run build:web
Remove-Item Env:VITE_API_URL
git push origin integrate/p1-usable-foundation
```

Expect: `npm test` ends with `# fail 0` (about 264 tests are *skipped* on Windows because they need PostgreSQL tools; GitHub runs those
for you in Gate 1); `check:imports` says `OK`; `typecheck` prints no error; the build ends with the headers file written.
If `npm test` says `# fail` with anything other than 0, stop.

Look at your Worker settings once: open `apps/api/wrangler.toml` and make sure no line contains a database address with a real password in it
(`postgres://name:password@...` pointing at something other than `localhost`). The new test `wrangler-config.test.ts` checks this for you.
It names only a line number if it finds one, so a password is never printed.

- [ ] Gate 0 done: branch pushed, `npm test` shows `# fail 0`, the production `wrangler.toml` untouched.

---

## Gate 1. GitHub's checks are green

Open the draft pull request (#1) on GitHub, **Checks** tab, and look at **each of the five jobs by name**. The overall result is not
enough: two of the jobs are allowed to fail without turning the whole run red, and those two are the ones that matter most.

| Job | Must be |
|---|---|
| Tests, types, imports, migrations | green |
| Screens render | green |
| The web app builds | green |
| Tests through the production database driver (postgres.js) | green. **First time ever run.** This is the real test of the JSON fix |
| Browser check | green. **First time ever past its seed step.** It signs in through a real browser with the production security headers |

If either of the last two is red, **stop**: that is a finding, not noise. Send the name of the failed step and its last 30 lines.
Do not "fix" it by removing `continue-on-error`.

- [ ] Gate 1 done: all five jobs green on the latest commit of the branch.

---

## Gate 2. Rehearsal on a copy of the live database

Goal: run the real migrations on an exact copy of the live data, and prove nothing is lost, before the live database is touched.

**2.1 Make the copy.** Neon console, your project, **Branches**, **Create branch**. Name `rehearsal-p1`. Parent: the live branch (usually
`main` or `production`). Data: *Current data*. Then **Connect**, pick the `rehearsal-p1` branch, pooling **off**, copy the address.
In the `REHEARSAL` window, put it in `DATABASE_URL` (the hidden-typing commands above).

**2.2 Check the aim, and look without changing anything.**

```powershell
npm run db:migrate -- --check
```

Expect: `Database:` shows the **rehearsal** host (not the live one), then
`Check only, nothing changed. Not applied yet: 0002_school_administration.sql, 0003_staff_onboarding.sql, 0004_audit_viewer.sql`.

**If the list starts with `0001_init.sql`, stop.** It means the live database was set up by hand and never recorded that 0001 ran; the
migration command would try to create tables that already exist (it would fail and change nothing, but do not rely on that). Send the output.
The fix is two lines, to be used on the rehearsal copy first and only if all 12 tables exist (the row-count query below shows them):

```sql
create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now());
insert into schema_migrations (name) values ('0001_init.sql') on conflict do nothing;
```

**2.3 Check the data** in Neon's SQL editor. **Look at the branch picker at the top of the editor: it must say `rehearsal-p1`.**
Open each file in the repository, copy its text, paste, run:

| File (in `packages/db/preflight/`) | Expect on a database that has only 0001 |
|---|---|
| `0002_school_administration.sql` | no rows. That is the all-clear |
| `json_shape.sql` | no rows |
| `0003_staff_onboarding.sql` | one row, `blocking`, `earlier_migrations_missing`. **Expected**, not a data problem: it checks that 0002 already ran |
| `0004_audit_viewer.sql` | one row, `blocking`, `earlier_migrations_missing`. Same reason |

Any other row, in any file, is a real finding. Stop and send it.

**2.4 Count the rows before.** Paste into the SQL editor (still on `rehearsal-p1`), run, and save the result (a screenshot is fine):

```sql
select table_name,
       (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I.%I', table_schema, table_name), false, true, '')))[1]::text::int as rows
  from information_schema.tables
 where table_schema = 'public' and table_type = 'BASE TABLE'
 order by table_name;
select id, name, code from schools;
```

You should see 12 tables. Leative Academy appears with an empty `code`. Note its `id`; you need it in Gate 4.

**2.5 Run the migrations on the copy.**

```powershell
npm run db:migrate
```

Expect the `Database:` line to be the rehearsal host, then `Applied: 0002_school_administration.sql, 0003_staff_onboarding.sql, 0004_audit_viewer.sql`.
Then run it again: it must say `Database is up to date.`. Then `npm run db:migrate -- --check` must say the same.

**2.6 Count the rows after** (the first query of 2.4 again). Every table that was there before must have **exactly the same count**.
New tables appear (for example `staff_tokens`) with 0 rows. One class-name rule is relaxed by 0002 (unique per school and academic year);
no row is changed by it except two new student columns, which 0002 fills from existing rows (`docs/SLICE-2-HANDOFF.md`).
A table with fewer rows than before is a stop.

**2.7 Rehearse the password reset on the copy** (this is why Gate 2 exists for the head's account too). Use the id from 2.4:

```powershell
npm run operator -- reset-head --school-id <the-id-of-Leative-Academy> --head-email <the-head's-email>
```

Expect `Mode: dry run`. Then, **still in the REHEARSAL window and only after checking the `Database:` line is the rehearsal host**, add `--apply`.
Expect a line starting `Password reset for` and a link shaped like `<your app address>/reset#token=...`. That link works only against the copy.
This proves the command finds a school with no code and writes to the real database driver.

**2.8 Throw the copy away when you have finished** (Neon, Branches, `rehearsal-p1`, delete). Then `Remove-Item Env:DATABASE_URL` and close the window.

Not covered by this rehearsal, and said plainly: the new API has never run on Cloudflare itself against this database. It has run
against a real PostgreSQL in the automatic checks (Gate 1). Gate 4 therefore deploys the API *before* the website and checks it with
a probe, and rolling the Worker back takes seconds (Gate 4.2).

- [ ] Gate 2 done: 0002 to 0004 applied on the copy, no table lost a row, a second run changes nothing, the reset rehearsal printed a link, the copy deleted.

---

## Gate 3. A backup you could restore from

Do this on the day of the deploy, right before Gate 4, so the backup holds the latest data.

1. Neon, Branches, **Create branch** from the live branch, name `backup-before-p1-YYYY-MM-DD`, current data. **Never connect anything to it and never run a command against it.**
   A Neon branch is a snapshot on the same account, so it protects you from your own mistakes, not from losing the account.
2. Run the row-count query of 2.4 **on the live branch** (in the editor, the branch picker says the live branch; it only reads) and save the result next to the backup's name.
3. Optional, stronger (needs PostgreSQL's client tools installed on your computer): a file copy outside Neon.
   ```powershell
   pg_dump --format=custom --no-owner --no-privileges --file "$HOME\Documents\schoolpulse-before-p1.dump" $env:DATABASE_URL
   ```
   (run it in the `PRODUCTION` window; it only reads.) How a copy is restored and tested: `docs/GOVERNANCE.md`, "Backup and restore".
4. Know the restore path: Neon's "Restore" from the backup branch, or, for just the migration, Gate 4's rollback notes.

- [ ] Gate 3 done: backup branch exists and is untouched, live row counts saved.

---

## Gate 4. Production, in this order. Only when you have been told "go"

Before starting: all boxes above ticked, it is not the middle of a school day, and you have 45 minutes. Today's live state, for comparison:
sign-in works and the head sees only Overview and Account.

### 4.1 Database

Open the `PRODUCTION` window and put the **live** direct address in `DATABASE_URL`.

```powershell
npm run db:migrate -- --check
```

Expect `Database:` shows the **live** host (compare with your note) and the same `Not applied yet:` list as in the rehearsal. Only then:

```powershell
npm run db:migrate
npm run db:migrate
```

Expect `Applied: 0002_..., 0003_..., 0004_...` and, the second time, `Database is up to date.`. In the SQL editor on the live branch, run the
row-count query again: the same counts as before. Existing sign-ins keep working because the old API runs fine on the new schema.
**If the first command fails,** it changes nothing (all three migrations run in one transaction): send the output and stop.

### 4.2 API (the Worker)

```powershell
cd apps\api
npx wrangler deploy --dry-run
```

Expect the printed settings to show the **production** values: `ENVIRONMENT` is `production`, the Hyperdrive binding is `HYPERDRIVE`
with your real id, and `ALLOWED_ORIGIN` is `https://school-management-dashboard-final.pages.dev`. If any shows development or `REPLACE_WITH...`,
stop: that is the template file, not the production one. If it all matches:

```powershell
npx wrangler deploy
cd ..\..
```

Probe, with `curl.exe` (plain `curl` in PowerShell is a different command):

```powershell
curl.exe -s -o NUL -w "%{http_code}`n" https://schoolpulse-api.wevibedapp.workers.dev/v1/staff
curl.exe -i https://schoolpulse-api.wevibedapp.workers.dev/v1/me
```

Expect `401` for the first (that route exists only in the new Worker; the old one answers `404`) and, for the second, a `401` with
`x-content-type-options`, `cache-control: no-store` and `referrer-policy` among the headers. Then open the live website **as it is today**
and sign in: it must still work (the old website against the new API).

**Rollback of the Worker, if the probe or the sign-in is wrong:** `cd apps\api; npx wrangler rollback` (it asks which earlier version; take the one just before).
The database stays as it is; the old Worker runs on it.

### 4.3 Website (Cloudflare Pages)

1. Cloudflare, Workers & Pages, the project `school-management-dashboard-final`, **Settings, Variables and secrets**, Production: add
   `NODE_VERSION` = `22.18.0` (plain text). Leave `VITE_API_URL` exactly as it is. (If either variable is missing, the build now stops with a plain message instead of producing a site that silently fails.)
2. GitHub: mark pull request #1 **Ready for review**, check Gate 1 is still green on its latest commit, then **merge**. Pages builds `main` by itself.
   A failed build of a *preview* of your branch earlier is not the live site and not a problem.
3. Wait for the Pages deployment to say Success, then check the security headers, including on the page that handles invitation secrets:

```powershell
curl.exe -sI https://school-management-dashboard-final.pages.dev/ | findstr /i "content-security x-frame referrer strict-transport"
curl.exe -sI https://school-management-dashboard-final.pages.dev/accept | findstr /i "content-security x-frame"
```

Expect a `Content-Security-Policy` on both. **If `/accept` has none, do not send any invitation link**; roll the website back (below) and send the output.
Then open the site on a computer, press F12, Console tab, reload, sign in, and look for red "Refused to ..." lines. On a phone that used the app before,
close the app completely and open it again once, so it picks up the new version.

**Rollback of the website:** Cloudflare, the project, Deployments, the previous Success deployment, "Rollback to this deployment".

### 4.4 Replace the head's password (the one that was exposed)

In the `PRODUCTION` window (live address in `DATABASE_URL`). Get the school's id first: Neon SQL editor on the live branch, `select id, name, code from schools;`.

```powershell
npm run operator -- reset-head --school-id <id> --head-email <the-head's-email>
```

Check `Database:` is the live host and `Mode: dry run`. Then the same command with `--apply`. Copy the link it prints (it appears once and works once),
and open `https://school-management-dashboard-final.pages.dev/reset#token=<the-token>` in your browser. Choose a **new, long passphrase** that you have not
used anywhere (10+ characters; a few unrelated words is best). Sign in with it. **The old password must stop working:** try it once on a private window.
Then `Remove-Item Env:DATABASE_URL` and close the window.

### 4.5 The pilot, in the app (about 30 minutes)

1. Sign in as the head. The menu should now show Overview, Students, Classes, Staff, School, Activity and Account (before, only Overview and Account).
2. Create the academic year, the classes and a few students (or the real ones).
3. **Staff, invite a teacher.** Send the link to her yourself (WhatsApp or in person). On her phone she opens `.../accept#token=...`, chooses a name and a password, and is signed in.
4. Assign her to a class; she opens the class register and records attendance **with the phone's data switched off** (airplane mode), then switches data on and watches it send.
5. As head, Overview shows the register; Activity shows who did what, in plain words (no ids).
6. Switch her access off in Staff and confirm her phone's next contact with the server is refused (her sessions end); switch it on again.

If any of these steps fail, take a screenshot and note the time; the activity log and the Worker log (`cd apps\api; npx wrangler tail`) show what happened.

- [ ] Gate 4 done: database migrated, Worker probe 401, website headers present on `/` and `/accept`, head's password replaced and the old one refused, one teacher completed a register.

---

## If something goes wrong

| Situation | Do |
|---|---|
| A gate's "expect" does not match | Stop. Send the exact text you saw, passwords blanked. Do not try the next step |
| `Database:` shows the wrong host | Stop. Close the window. Open a new one and start the step again |
| The site shows "Could not reach the server" after Gate 4.2 or 4.3 | Check the Worker first (`curl.exe -i .../v1/me` must answer 401), then `VITE_API_URL` in Pages must be exactly the Worker's address with no path and no trailing slash |
| Sign-in fails after the deploy | Roll back the Worker (4.2), then the website (4.3), and send the Worker's log. The database does not need undoing |
| Something wrong with the data itself | Do not edit rows by hand. Use the backup branch from Gate 3 and `docs/GOVERNANCE.md`, "Backup and restore" |
