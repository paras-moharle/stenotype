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
