# Stabilization database rollout

## Development verification clone

The permanent checkout's environment selects `neondb` on the repository's
pinned direct disposable Neon host
`ep-holy-sun-bbvyyis1.c-15.us-east-1.aws.neon.tech`. Prisma uses the same
configuration when an explicit datasource override is absent. Development
preflight checks the exact host and rejects conflicting shell values.
The existing development login, `neondb_owner`, owned the affected
Profile, session and audit tables and had schema USAGE and CREATE.

The nine existing migrations matched their SHA-256 checksums. The two
pending device migrations were rehearsed on a local PostgreSQL 17 restore
of a private TLS-verified custom-format backup. A guarded Prisma
`migrate deploy` then applied those migration files to the disposable
clone. All eleven checksums match and Prisma reports zero schema drift.
Aggregate counts remained three users, three credentials and zero results.
The enabled session replacement trigger, device bounds, unique user/digest
index and validated composite session binding were checked. The configured
role retains device read/write privileges through existing ownership.

The guarded dev command started from the permanent checkout and served
Home over `http://localhost:3000`. The test workloads and destructive cases
used separate loopback PostgreSQL databases with synthetic accounts.

## Production-equivalent rehearsal gates

1. Confirm the authorized isolated Preview's branch, direct migration owner,
   loopback-independent runtime role, TLS and trusted origin. Compare the
   complete ledger and schema before applying any migration. Test runtime
   CRUD on the registry, session and audit tables with the restricted role.
2. Rehearse backup and restore and compare protected aggregate counts and
   implementation-required constraints. Stop writers before taking the
   release backup. Keep backup credentials and private archives out of
   logs.
3. Apply the matching additive migrations before starting the device-aware
   build. Preserve existing users, results and references. The new app
   denies older unbound student sessions, which need a new sign-in.
4. Drain and restrict older app instances and aliases sharing the database
   before reopening public traffic. Legacy code can create sessions with
   a null device digest and its own reads can lack device binding.
   A stale sign-in client without a device cookie can see HTTP 428 and
   needs the matching browser code to retry automatically.
5. Verify secure cookies, shared-edge cache, role recovery, real browser
   history, concurrent first sign-ins, and deprovisioning under real Preview
   request headers. Capture hosted navigation and tail timings before
   deciding whether to promote.
6. Preserve and reconcile all writes accepted after reopening traffic during
   recovery. Prefer a device-compatible forward repair. A frontend-only
   rollback to an older writer can reintroduce device-binding bypass.

The [release runbook](docs/production-database-release.md) has the private
backup and restore process. Its historical migration counts refer to an
earlier release.

## Post-stabilization restricted-role rehearsal

An isolated PostgreSQL 17 database used an unprivileged migration owner
and a different runtime login. The owner executed all 11 migrations with
zero Prisma drift. The restore preserved 1,000 synthetic student rows,
250 dictations and 10,000 synthetic results, apart from synthetic
administrative test activity. The app then ran with this grant set:

- Database CONNECT and schema USAGE. The runtime login has no schema
  CREATE, database ownership or role-admin rights.
- SELECT, INSERT, UPDATE and DELETE on `user`, `account`, `session`,
  `verification`, `StudentProfile`, `Dictation`, `TypingAttempt`,
  `ResultDeletionCutoff`, `LoginAttempt`, `StudentDevice` and
  `AbuseBucket`.
- SELECT and INSERT on `DictationReference`. The runtime cannot update
  immutable reference rows.
- No access to the migration ledger or legacy archive. Migration and
  drift checks use the owner connection.

Restricted-role HTTP and browser suites exercised student sign-in using
the replacement trigger and composite device relation, protected writes,
device mutation and audit storage. A local fixture changed an existing
student session to the legacy unbound shape and the new app denied it.
Previous readers can still interpret an unbound row if they keep working
credentials, so production rehearsal must verify old-writer retirement.
The grant rehearsal applies to application paths exercised locally.
Provider role hierarchy, pooling and network access still need Preview
verification.

### Exact isolated Preview procedure for a later authorized deployment

1. Create or designate a separate Vercel audit project or dedicated
   protected Preview scope. Reserve a single test hostname before the
   build. Turn on Vercel Authentication and use a dedicated test team.
   Leave the live alias and production project untouched.
2. Provision a new disposable Neon branch or project from an empty
   synthetic base. Use a direct migration-owner connection for
   `prisma migrate deploy` and `pnpm db:check-sync`, followed by
   the local restricted-role grant set. Seed only synthetic fixtures
   in a controlled process. Take a role-aware backup and record the
   sanitized hostname, database, ledger, and restore checkpoint.
3. Set `DATABASE_URL` to the restricted Preview DSN, with TLS and the
   approved pooling configuration. Set `BETTER_AUTH_URL` to the exact
   HTTPS Preview origin and generate a distinct high-entropy
   `BETTER_AUTH_SECRET`. Keep migration-owner credentials, production
   variables, synthetic seed passwords and capacity-test overrides out
   of the Vercel runtime environment. Allow no development trusted
   origins. Enable Vercel system variables for build-revision checks.
   Collocate application and database, then record the actual Vercel
   region and Neon endpoint. The existing US East layout calls for
   confirming iad1 and AWS us-east-1 in the dedicated environment.
4. When explicitly authorized, build the recorded candidate commit
   using the frozen lockfile and target the Preview environment only.
   Verify the deployment SHA in the dashboard and the Study
   `X-Steno-Revision` header. Exercise only the reserved origin so cookies
   and mutation origin checks are deterministic. Check refusal of the
   live DSN and secrets from the Preview configuration. Use verification
   access scoped to the testers, with any bypass secret kept out of HARs.
5. From isolated browser profiles exercise guest Home, About, legacy
   redirect, direct protected routes, student/admin account switching,
   stale sessions, revoke/remove/reset, cross-account cache isolation
   and Secure/HttpOnly/SameSite cookies. Confirm upstream provenance by
   comparing an ordinary request and a controlled request with unrelated
   forwarded headers. Verify the static manifest, cache headers, repeated
   guest ISR behavior and protected no-store HTML, RSC and auth responses.
   Ask for a separate traffic budget before shared-network burst/load
   tests on hosted infrastructure.
6. Collect cold and warm samples with browser navigation/waterfall,
   App request IDs, Server-Timing, Git SHA, region and sanitized Vercel
   request metadata. Redact cookies, tokens, personal URLs and transcript
   bodies. Record whether any approximately 14-second response or
   navigation freeze occurs, and correlate its request before closing
   the blocker.
7. For rollout rehearsal, fence writes first, take a verified snapshot,
   activate the migrated device-aware build and revoke old runtime
   credentials and aliases before reopening traffic. Verify an old
   target cannot connect. If rollback is needed after reopened writes,
   keep the latest accepted writes authoritative. Restore a new copy
   from a current snapshot or reconcile a verified delta before changing
   routes. Avoid a frontend-only rollback to old readers.

[Preview environment variables](https://vercel.com/docs/environment-variables)
· [Deployment Protection](https://vercel.com/docs/deployment-protection)
· [System environment variables](https://vercel.com/docs/environment-variables/system-environment-variables)

A synthetic result was accepted after the initial restore using the
restricted app role. A current owner backup then restored into a separate
recovery database with the same 11 ledger entries, 10,004 results and an
exact match for the new result's transcript digest, reference and scoring
version. This rehearses a forward restore of a current snapshot. Provider
point-in-time restore and writer fencing require the isolated hosted rehearsal.

### Preview command sequence after authorization

Use a separate protected Vercel project with no production variables or
domains and a disposable Neon database created from synthetic data.
Confirm the Preview database host and database name against the new Neon
dashboard, the migration owner and restricted runtime role identities,
the isolated Preview hostname and its exact HTTPS Better Auth URL. Set
the reviewed Preview-only runtime DSN and a distinct auth secret through
the Vercel project’s secret controls. Keep development trusted origins
unset. Set the project’s install command to `pnpm install --frozen-lockfile`
and build command to `pnpm build`. Confirm Neon AWS US East and Vercel
`iad1` in the provider settings.

With an operator-provided migration DSN already in the environment, run
only after validating its host and name against the isolated project.
Disable shell tracing and pass the credential as an environment variable.

```bash
set +x
cd /home/paras/Downloads/stenotype-fixes
DATABASE_URL="$PREVIEW_MIGRATION_DATABASE_URL" pnpm exec prisma migrate status
DATABASE_URL="$PREVIEW_MIGRATION_DATABASE_URL" pnpm exec prisma migrate deploy
DATABASE_URL="$PREVIEW_MIGRATION_DATABASE_URL" pnpm db:check-sync
```

The first status may report pending changes on a new database. Before
deployment, rerun status and verify the 11 applied checksums, roles and
runtime grants described above. Seed only new synthetic test accounts
with the restricted connection. Verify the runtime role cannot create
schema objects, access the migration ledger, or update immutable
references. Record a sanitized recovery checkpoint.

Use a tracked-source release archive after recording the reviewed full
commit and approved Preview project ID. It excludes .env files and
keeps the permanent checkout untouched. Prepare the stage with an
approved operator. The deploy and alias lines require separate approval.

```bash
set -euo pipefail
set +x
umask 077
cd /home/paras/Downloads/stenotype-fixes
test -z "$(git status --porcelain)"
test "$(git branch --show-current)" = fix/workspace-boundaries
revision="$(git rev-parse HEAD)"
test "$revision" = "$APPROVED_PREVIEW_SHA"
release_dir="$(mktemp -d /tmp/stenotype-preview.XXXXXX)"
git archive "$revision" | tar -x -C "$release_dir"
test -z "$(find "$release_dir" -maxdepth 1 -type f -name '.env*' ! -name '.env.example' -print)"
vercel --cwd "$release_dir" link --scope "$PREVIEW_SCOPE" --project "$PREVIEW_PROJECT" --yes
node -e 'const p=require(process.argv[1]); if(p.projectId!==process.argv[2])process.exit(1)' \
  "$release_dir/.vercel/project.json" "$APPROVED_PREVIEW_PROJECT_ID"
vercel --cwd "$release_dir" env ls preview --scope "$PREVIEW_SCOPE"
deployment_url="$(vercel --cwd "$release_dir" deploy --target=preview \
  --regions iad1 --scope "$PREVIEW_SCOPE" --meta "stenotypeRevision=$revision")"
vercel inspect "$deployment_url" --scope "$PREVIEW_SCOPE" --wait
vercel alias set "$deployment_url" "$APPROVED_PREVIEW_HOST" --scope "$PREVIEW_SCOPE"
```

Use the dedicated Preview hostname for browser tests. Verify its alias
was preassigned exclusively to the test project and access protection
covers it. Associate the exact deployment ID and revision metadata with
each `X-Vercel-Id`, Study `X-Request-Id` and any available application
revision header. Tracked-source archives may omit Git-derived platform
variables, so correlate the deployment ID and recorded revision explicitly.
The authorization for isolated Preview does not authorize hostname changes
outside the Preview project or load on any production resource.

Use a fresh profile and a profile that has already cached guest Home.
Check cookie-free ISR HIT/STALE behavior across the 60-second interval,
zero guest auth requests, session-sensitive root/About/Typing redirects,
private HTML/RSC isolation, concurrent tab account changes, actual
HTTPS cookies and a revocation after session issuance. Confirm the
platform overwrites forged address headers on protected Preview before
testing a staged classroom batch. Confirm with browser waterfalls from
the student network and paired cold/warm runtime traces before increasing
traffic. Investigate any navigation freeze, response over 14 seconds, or
wrong workspace. Collect only bounded timing, status, cache and trace
metadata. Use a deployment-specific window such as the command below and
sanitize request details before sharing.

```bash
vercel logs --deployment "$deployment_url" --scope "$PREVIEW_SCOPE" \
  --environment preview --since 15m --limit 50
```

[Vercel Preview deploy CLI](https://vercel.com/docs/cli/deploy) ·
[Vercel function regions](https://vercel.com/docs/functions/configuring-functions/region) ·
[Vercel log filters](https://vercel.com/docs/cli/logs)

### Production cutover rehearsal

1. Fence every old writer, including older deployment aliases, jobs and
   runtime credentials. Confirm the old deployment cannot write from its
   unique hostname.
2. Capture and restore-test a backup with migration ledger, account/result
   totals, constraints and writer position. Pause accepted writes while
   preparing the migration boundary.
3. Apply additive migrations using the migration owner. Verify checksums,
   constraints and grants. Start the device-aware application with the
   restricted runtime role. Establish that unbound legacy sessions are
   denied and device-aware logins are issued usable sessions.
4. Compare existing synthetic accounts and referenced results across
   the cutover and confirm role routing, concurrent admission and audit logs.
   Reopen writes only after the retired writer cannot reach the database.
5. Rehearse failure after writes resume. Keep the latest accepted writes
   authoritative. Validate a current backup or reconcile a verified change
   delta into a new recovery target. Resume on a device-aware build or a
   forward repair with equivalent authorization. A frontend-only rollback
   would reintroduce incompatible session and write semantics.
