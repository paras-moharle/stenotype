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
