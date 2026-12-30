# StenoType database deployment and recovery

**Current operating target: Singapore.** This runbook supersedes the US East
hosted deployment steps in the previous stabilization runbook. It is a
documentation-only revision based on the repository at
[ceef9c8](https://github.com/paras-moharle/stenotype/commit/ceef9c81e684e282cb55a00c8f94ed6ace12d0c3)
(28 December 2026, PR #9). Last reviewed 30 December 2026.

## 1. Current state and scope

- The merged source pins Vercel Functions to `sin1` in [vercel.json](vercel.json).
- The intended hosted Neon project is AWS Singapore (`aws-ap-southeast-1`).
  Production and Preview were migrated separately; the operator's migration
  record reported matching schema, migration checksums and integrity checks.
- The repository contains 11 Prisma migrations at the reviewed revision.
- This guide does not independently certify the live Vercel deployment,
  database URLs, recovery branch, current data, or retiring old writers.
  Confirm these from the actual provider dashboards and the gates below.
- Do not rerun the migration or restore a dump simply because the guide was
  updated. Do not change database credentials, deployment aliases, production
  traffic or branch state without explicit authorization.

The old [production database release](docs/production-database-release.md)
and [promotion assessment](docs/database-promotion-assessment.md) document
historical rehearsals. Their seven-migration counts and US East assumptions
are not instructions for the current Singapore migration.

## 2. Environment map

| Environment | Database target | Application connection |
| --- | --- | --- |
| Production | Singapore project; `production` branch, `neondb`* | Restricted `stenotype_app`* login, pooled |
| Preview | Singapore project; `stenotype-verification` branch, `neondb`* | Separate restricted `stenotype_app`* credentials, pooled |
| Recovery | Singapore project; `stenotype-recovery` branch | Isolated restore target; never the active app database |
| Local development | Exact disposable endpoint guarded by `scripts/dev-config.mjs` | Direct development URL in private `.env.local`; never production |
| Legacy | Original US East production and verification targets | Retain for recovery until retirement is approved; no active production writes |

Names reflect the operator's reported migration configuration. Verify
the current branch, database, role and compute in Neon Console independently
before using a URL. In particular, `scripts/db/migrate-singapore.py` can
create a different database named `steno_<random>` and a dedicated
`<database>_app` role. The script is an alternative cutover utility,
not an instruction to create another database now. Do not infer deployed
names from the script; use the actual environment configuration.

The committed development guard still references a disposable US East
endpoint. That is not a Vercel production setting. It may remain in use if
the old verification target is deliberately preserved. Moving local
development requires a separate, approved guard/configuration change and
verification against a **disposable** Singapore database. Never point
`pnpm dev` at production or bypass the guard.

### Credentials and configuration

Set production and preview values in their respective Vercel environment
scopes; never copy a production URL or secret into Preview.

| Setting | Production | Preview |
| --- | --- | --- |
| `DATABASE_URL` | Singapore production pooled runtime role | Singapore verification pooled runtime role |
| `BETTER_AUTH_URL` | Exact canonical HTTPS origin, `https://stenotype.vercel.app` | Exact approved Preview HTTPS origin |
| `BETTER_AUTH_SECRET` | Preserve existing valid secret | Separate secret |
| Function location | `sin1` | `sin1` |

For Node's runtime connection, use the pooled Neon hostname and
`sslmode=verify-full`. Do not disable TLS certificate checks. For
`pg_dump` / `pg_restore` / `psql`, use a verified direct endpoint, libpq's
`sslmode=verify-full`, `sslrootcert=system` when supported, and
`channel_binding=require` where supported and tested. For Prisma CLI use
the separately tested Prisma-compatible direct owner URL (strict server
certificate verification; do not assume every libpq option is understood
by Prisma). `db:verify` uses node-postgres and needs an owner/verification
role that can read the migration ledger; use a driver-compatible direct
URL, not the pooled restricted app role.

Runtime roles must have only the approved application grants:

- CONNECT on their own database and USAGE on public schema; no schema
  CREATE, app table ownership, role administration or ledger access.
- SELECT, INSERT, UPDATE and DELETE on `user`, `account`, `session`,
  `verification`, `StudentProfile`, `Dictation`, `TypingAttempt`,
  `ResultDeletionCutoff`, `LoginAttempt`, `StudentDevice`, `AbuseBucket`.
- SELECT and INSERT on `DictationReference`; no update/delete of immutable
  references. No access to the legacy archive. Verify effective inherited
  permissions and trigger/row-lock access; review grants for new tables.
- Production and Preview must use different endpoint identities and
  independent secrets. Confirm database UTC and correct TLS.

No seed credentials, owner URLs, development trusted origins, or capacity
test overrides in Vercel. Store secrets only in the provider's protected
settings; never in Git, logs, screenshots or chat. Environment-variable
changes apply to a new deployment, not retroactively to every old build.

## 3. Read-only release verification

Do the following before claiming the Singapore cutover is complete. If it
was already checked, retain the evidence instead of repeating it.

### GitHub and Vercel

Run in Fish from the permanent checkout. The commands below do not deploy
or change aliases.

```fish
cd /home/paras/Downloads/stenotype-fixes
git rev-parse --show-toplevel
git status --short
git fetch origin
git log origin/main -3 --oneline
gh pr view 9 --json state,mergedAt,mergeCommit
vercel ls --environment production
vercel inspect https://stenotype.vercel.app
vercel env ls production
vercel env ls preview
```

Check the deployed Git SHA against the intended source, not just the last
PR merge. The reviewed PR #9 merge SHA is
`ceef9c81e684e282cb55a00c8f94ed6ace12d0c3`; a later approved release may
supersede it. In the Vercel dashboard, record the current Production
deployment ID, Ready state, Build Source revision, production domain,
and observed region of the database-backed functions. Confirm `sin1` in
the deployment summary; a checked-in region setting alone is not proof of
live runtime location. Environment-variable names alone are not proof of
endpoint identity. Privately verify the actual production and preview
values against the Neon Console; do not dump or share their values.

### Neon identity and integrity gates

In Neon Console confirm production, verification and recovery branch IDs,
database names, and direct/pooled hostnames. All three Singapore targets
must be distinct at the branch/endpoint level. Confirm recovery's actual
status; a schema-only branch is not a backup and a branch that contains
data is not an empty restore target. Confirm no active runtime or background
job uses the legacy US East production endpoint. Inspect before revoking
credentials; do not revoke a role still needed by an authorized consumer.

Run the read-only Prisma status and sync checks using a previously tested
direct owner URL for the **specific** verified branch. Never implicitly
fall back to `.env.local`. Repeat separately for Production and Preview
only where access has been authorized.

```fish
read -P 'Confirmed direct Singapore host from Neon Console: ' STENO_EXPECTED_HOST
read -P 'Confirmed database name from Neon Console: ' STENO_EXPECTED_DB
read -s -P 'Direct Prisma owner URL (hidden): ' STENO_OWNER_PRISMA
read -s -P 'Direct node-postgres owner URL (hidden): ' STENO_OWNER_PG

env CHECK_HOST="$STENO_EXPECTED_HOST" CHECK_DB="$STENO_EXPECTED_DB" PRISMA_URL="$STENO_OWNER_PRISMA" PG_URL="$STENO_OWNER_PG" node -e '
const e = process.env;
try {
  for (const raw of [e.PRISMA_URL, e.PG_URL]) {
    const u = new URL(raw);
    if (!["postgres:", "postgresql:"].includes(u.protocol)
      || !u.hostname || u.hostname !== e.CHECK_HOST
      || !u.hostname.endsWith(".ap-southeast-1.aws.neon.tech")
      || u.hostname.includes("-pooler")
      || !u.username || !u.password
      || decodeURIComponent(u.pathname.slice(1)) !== e.CHECK_DB
      || !e.CHECK_DB) throw new Error();
  }
  if (new URL(e.PG_URL).searchParams.get("sslmode") !== "verify-full") throw new Error();
  console.log("PASS: supplied URLs match the confirmed direct Singapore target.");
} catch { console.error("STOP: target/TLS mismatch."); process.exit(1); }'
and env DATABASE_URL="$STENO_OWNER_PRISMA" pnpm exec prisma migrate status
and env DATABASE_URL="$STENO_OWNER_PRISMA" pnpm db:check-sync
and env DATABASE_URL="$STENO_OWNER_PG" pnpm db:verify

set -e STENO_OWNER_PRISMA
set -e STENO_OWNER_PG
set -e STENO_EXPECTED_HOST
set -e STENO_EXPECTED_DB
```

Use an owner connection with strict Prisma TLS settings already qualified
on a disposable database. The guard verifies target identity fields and
the node-postgres TLS mode, not ownership or the contents of remote secrets.
Any error means stop and inspect; do not execute a schema repair command.
Expect all 11 migrations at the reviewed revision, zero schema drift, and
all 16 integrity checks passing. For subsequent revisions compare against
the exact checked-in migration list rather than a hard-coded count.

Compare every completed migration's name and SHA-256 checksum with the
matching `prisma/migrations/*/migration.sql`, including a check for
unfinished or rolled-back entries. Use private aggregate counts and
keyed fingerprints for actual accounts, students, dictations, references
and attempts. Compare against the migration checkpoint; newer legitimate
writes after reopening must be reconciled, not treated as data to delete.
Never publish row contents, credentials, hashes of user records or
connection strings.

### Hosted smoke check and latency

Use the actual live site and a designated test account if a write is
necessary. An authorized admin should verify that their existing accounts,
students, dictations and saved results remain accessible. Separately test
Preview with its own test users: no fixture seeding on Production.
Check role routing, existing sign-in, practice/read paths, historical
results, logout, protected routes, device limits and secure cookies. Test
state-changing device/session operations and a controlled write in Preview;
only run a real production write with explicit authorization.

Run a limited, low-volume public Home check (Fish):

```fish
for i in (seq 5)
    curl -sS --max-time 20 -o /dev/null -D - -w 'Status: %{http_code} | TTFB: %{time_starttransfer}s | Total: %{time_total}s\n' https://stenotype.vercel.app | grep -Ei '^(HTTP/|x-vercel-id:|x-vercel-cache:|Status:)'
    sleep 1
end
```

Record cold and warm results and compare against earlier measurements from
the same network. Public static or cached pages may reflect edge/CDN
routing rather than a database-backed function. In browser DevTools
capture a real authenticated dynamic request (e.g. the Study route);
its `X-Steno-Revision`, `Server-Timing`, `X-Request-Id`, and
`X-Vercel-Id` where present help associate the request with the
deployment. Use the Vercel deployment summary and runtime logs to confirm
Singapore execution. Never share cookies, auth headers, query contents,
tokens or dictation text. Do not run burst/load tests on production.

## 4. Future releases

1. Record the exact candidate commit, CI status, prior deployment ID,
   database migration delta, expected grants, and rollback compatibility.
   Use `pnpm install --frozen-lockfile` and `pnpm build` in the approved
   workflow. No secrets or local uncommitted files in release artifacts.
2. Rehearse on the isolated Singapore verification target. Verify schema,
   migration checksums, role permissions and preserved data. Run the CI
   and device-aware tests. Use synthetic fixtures only in disposable
   environments. Confirm actual Vercel Function region is `sin1`.
3. In a migration window, fence every writer if the schema change or
   data copy requires it: old deployment URLs, app instances, jobs and
   sessions. Drain in-flight writes. Retain a verified backup and
   document the writer position. Vercel's alias alone is not a write fence.
4. Apply an approved migration only with the separately verified direct
   owner role and after rehearsing its exact delta. Re-run read-only
   gates. Never use `prisma db push`, `migrate dev`, seed, or blind
   `migrate resolve` against Production.
5. Keep database and application changes compatible. Promote the known
   passing release through the approved GitHub/Vercel workflow; verify
   effective environment scopes and the live domain, then smoke-test.
   Retain previous known-good deployment records and keep old writers
   fenced. Reopen traffic only when the release gates pass.
6. Compare logs and timings after release, monitor actual Neon capacity
   and pool usage, and retain a sanitized record of results.

## 5. Backup and recovery

### Maintain a recoverable checkpoint

Before an authorized production cutover, record active verified database
identity, frozen writer position, current revision, Vercel deployment ID,
migration ledger, aggregate counts, grants and relevant constraints.
Use a PostgreSQL client version compatible with the server (the migration
used PostgreSQL 18.x tooling). Create a private custom-format dump using
the direct owner connection with verified TLS.

Keep the dump outside Git in mode-0700 storage with mode-0600 files;
retain its SHA-256 and `pg_restore --list` evidence. Encrypt backups
and protect credentials. Do not put connection strings in arguments or
logs where other local processes might read them: use an approved private
libpq service/password-file configuration or the established private
operator workflow. Verify archive contents and checksum before recovery,
then perform a real restore drill to an independently confirmed **empty,
disposable** destination. A checksum alone does not prove recoverability.

For a separately authorized maintenance window, after confirming the
service entries point to the correct direct owner endpoints, a backup can
be created without putting a connection URI on the command line. Configure
libpq service entries and a private password file first; use the exact
verified service names. The database identity and writer fence are
human-reviewed gates, not inferred from the service name.

```fish
read -P 'Verified production backup service name: ' STENO_BACKUP_SERVICE
test -n "$STENO_BACKUP_SERVICE"
and set STENO_BACKUP_DIR (mktemp -d "$HOME/stenotype-backup.XXXXXX")
and test -n "$STENO_BACKUP_DIR"
and chmod 700 "$STENO_BACKUP_DIR"
and psql --dbname="service=$STENO_BACKUP_SERVICE" -X -v ON_ERROR_STOP=1 -c 'SELECT current_database(), current_user, ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid();'
and pg_dump --dbname="service=$STENO_BACKUP_SERVICE" --format=custom --no-owner --no-acl --file="$STENO_BACKUP_DIR/production.dump"
and chmod 600 "$STENO_BACKUP_DIR/production.dump"
and pg_restore --list "$STENO_BACKUP_DIR/production.dump" > "$STENO_BACKUP_DIR/archive.list"
and sha256sum "$STENO_BACKUP_DIR/production.dump" > "$STENO_BACKUP_DIR/archive.sha256"
and chmod 600 "$STENO_BACKUP_DIR/archive.list" "$STENO_BACKUP_DIR/archive.sha256"
and sha256sum --check "$STENO_BACKUP_DIR/archive.sha256"
```

Stop if any command fails, the identity differs, or SSL is not true.
The service must enforce hostname-verifying TLS; the SSL query alone
only proves that encryption is active. The output directory is private
but not necessarily encrypted; move the verified backup to approved
encrypted storage. Preserve the source database.

Make sure the destination has compatible PostgreSQL settings, extensions,
schema, and separate owner/runtime roles. Restore with a verified owner
connection, `pg_restore --exit-on-error --single-transaction --no-owner
--no-acl` where appropriate, then recreate approved grants (not the
source's unrestricted roles). Never use `--clean` or reset an existing
database as a shortcut. On failure stop and preserve the failed restore
and logs for investigation. Compare ledger, data fingerprints, referential
integrity, enabled session trigger, device constraints, and role privileges.
Document the measure of recovery completeness and its restore point.

The schema-only recovery branch may be used only after its actual state
and intended use are verified; if it already contains objects, prepare
a separately approved empty database for the restore. Until a recovery
drill succeeds, treat backup usability as unverified. Check Neon history
retention and actual recovery options in the dashboard. Preserve current
writes before any point-in-time restore; do not restore in-place routinely.

### Recovery decision table

| Situation | Preferred action |
| --- | --- |
| Application regression, database healthy | Forward repair. If an app rollback is needed, use only a revision proven compatible with the **current Singapore** schema, device policy and database target. |
| Cutover fails before accepting new writes | Keep writes fenced; verify the prior app/DB pair against the cutover checkpoint, then restore/promote only with explicit approval. |
| Failure after accepting new writes | Freeze mutations again. Keep the newest Singapore state authoritative, take a current backup, then restore/repair a compatible target or reconcile every accepted delta. |
| Database corruption or unintended deletion | Contain writers and preserve current evidence. Identify an appropriate restore point, rehearse in an isolated target; compare integrity and reconcile later legitimate writes before switching. |
| Singapore provider incident | Follow verified provider status and recovery options. Do not automatically switch to the stale US East endpoint. |

**Do not blindly run Vercel Instant Rollback or switch DATABASE_URL.**
A previous deployment can retain its previous environment values.
Rolling back only the domain may revive old US East credentials or
device-incompatible code while leaving newer Singapore writes behind.
Confirm the actual destination, schema, secret scope, writer fence and
compatibility of any rollback deployment before routing traffic.

After a repair or recovery: run the release gates, validate current
record counts and representative historical results, inspect dynamic
requests, verify that only approved writers can connect, and reopen
traffic gradually. Preserve the old US East projects and backups until
the recovery decision, retention period and retirement are explicitly
approved. No deletion, credential revocation or branch reset is implied
by this guide.

## 6. Release sign-off (operator record)

- [ ] Intended Git commit and GitHub CI checks recorded.
- [ ] Current Production deployment is Ready, correct alias and revision.
- [ ] Dynamic functions observed in Singapore; actual Neon target confirmed.
- [ ] Preview scope isolated, with distinct runtime credentials.
- [ ] Current source checksum ledger matches; zero schema drift; integrity checks pass.
- [ ] Production and Preview data/role separation confirmed.
- [ ] Known admin/student read paths and approved smoke checks pass.
- [ ] Cold/warm timings and deployment-specific errors reviewed.
- [ ] Backup checksums retained; isolated restore drill passed.
- [ ] Recovery target status confirmed; legacy writers fenced.
- [ ] Data recovery and compatibility plan recorded; old resources retained.

A checked box requires evidence. If a gate cannot be verified, leave it
open. This guide does not mark any live environment check as complete.

## 7. Historical engineering evidence

The previous stabilization rehearsal remains useful context: all 11
migration checksums matched in the approved disposable development
target, zero drift was reported, and the device-aware constraints and
session trigger were checked. An isolated PostgreSQL 17 role rehearsal
preserved synthetic users, dictations, and results and tested restricted
role access; a later synthetic result was successfully recovered from a
current owner backup. These local exercises do not prove hosted Singapore
recovery or current production state.

For the historical implementation and detailed rehearsal procedure, see
the [previous rollout at the reviewed commit](https://github.com/paras-moharle/stenotype/blob/ceef9c81e684e282cb55a00c8f94ed6ace12d0c3/DATABASE_ROLLOUT.md)
and the [release runbook](docs/production-database-release.md). Do not
execute their region-specific or migration-count-dependent commands
without reconciling them to the current environment.

## References

- [Vercel function regions](https://vercel.com/docs/functions/configuring-functions/region)
- [Vercel environment variables](https://vercel.com/docs/environment-variables)
- [Vercel inspect](https://vercel.com/docs/cli/inspect)
- [Vercel response headers](https://vercel.com/docs/headers/response-headers)
- [Vercel instant rollback](https://vercel.com/docs/instant-rollback)
- [Neon connection pooling](https://neon.com/docs/connect/connection-pooling)
- [Neon instant restore](https://neon.com/docs/postgres/backup-restore/branch-restore)
- [Prisma PostgreSQL configuration](https://docs.prisma.io/docs/orm/v7/core-concepts/supported-databases/postgresql)
- [Node-postgres TLS](https://node-postgres.com/features/ssl)
