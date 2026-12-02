# Stabilization security verification

## Sign-in budgets and browser identity

The direct Vercel path uses the platform client-address header. The public
route applies a shared allowance of 160 requests per address per five
minutes, 20 per normalized account per five minutes, and a block after 24
incorrect-credential responses for one address within five minutes.
Better Auth retains a process-local allowance of 120 per ten seconds.
Ordinary forwarded-address headers are ignored in the local simulation.
Identical responses for setup and quota checks cover known and unknown
account identifiers. The address rule requires a valid platform header in
the Vercel runtime. Actual upstream overwrite and CDN behavior remain
Preview checks. [Vercel request headers](https://vercel.com/docs/headers/request-headers)

The incorrect-credential budget counts completed failures. Concurrent
requests already admitted are bounded by the total address and account
allowances. A distributed campaign spanning distinct addresses and accounts
still benefits from upstream abuse controls. Setup responses allocate a browser
cookie with no account lookup, device row or session. Browsers with Web
Locks coordinate initial sign-ins and cookie-writing requests across tabs.
Use HTTPS or localhost for the supported first-time automatic retry.
The cookie remains a bearer credential for a browser profile.

HTTP checks covered a device-only guest request, expired or wrong session
tokens, device mismatch, two finite slots, 1–10 editable policy, Unlimited,
reset/removal, failed enrollment rollback, and preserved active session on
rejected registration. User-agent metadata updates browser/OS display
labels only. First setup requires a 428 cookie response and the locked retry
does not reuse a stale response across accounts.

## Write ordering and access policy

Administrator operations retain request admission, same-origin checks,
and target-specific validation. The transaction locks the acting session
after target operations. If revocation commits first, all target writes
and audit entries roll back. If the write wins the session lock it commits
before the invalidation. The session-revocation endpoint checks the actor
under ordered account locks before deleting the target session, including
when the administrator explicitly revokes their own session.

The local HTTP suite exercised role separation, direct management endpoint
blocking, cross-origin rejection, signed-ticket integrity, cross-student
ticket rejection, publication changes, historical reference pinning,
result replacement/replay and deletion cutoffs. The fault test verified
student logout while a submission was queued, returning 403 with the
previous saved result intact. Repository history secret scan and dependency
audit passed. Full edge-cache isolation, production forwarded headers,
TLS cookie behavior and end-to-end rollback across deployed revisions
remain hosted checks. CSP remains in report-only mode.
