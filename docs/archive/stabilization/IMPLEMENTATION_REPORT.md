# Stabilization implementation report

The permanent StenoType checkout is `/home/paras/Downloads/stenotype-fixes`.
Branch `fix/workspace-boundaries` started clean at `5f5d620`. It retains the
earlier workspace, typing and device changes.

## Resolved findings

| ID | Baseline behavior and reproduction | Correction | Verification |
| --- | --- | --- | --- |
| DB-01 | Guarded dev startup reported that `StudentDevice` was missing. The pinned database ledger had the nine pre-device migrations. | Backup and restore rehearsal, then the two existing migrations on the pinned verification clone. | All eleven checksums, no schema drift, application privileges, foreign key and bounds validation, counts and trigger. Dev served HTTP 200. |
| AUTH-01 | A previous common-IP burst admitted 3 of 12 students. Better Auth's built-in email rule overlapped the shared application quota. | Explicit Better Auth burst backstop plus independent shared account, address and invalid-credential limits in `lib/auth-config.ts`, the auth route and `lib/shared-rate-limit.ts`. | All 12, 24, 50 and 100 valid sign-ins passed on both workloads. Sequential distributed targeting and password spraying hit their thresholds. |
| AUTH-02 | Two credential requests with no cookie could enroll two devices before the browser settled on one identity. | Auth first establishes an HttpOnly browser cookie outside the credential path. The browser serializes session-cookie requests, including the setup retry, via `lib/browser-session-lock.ts`. | Two raw simultaneous first requests issued no session. Simultaneous first sign-ins in two real Chromium tabs created one registration and one session. The same-device HTTP race left one usable session. Separate-browser, cap and rollback assertions passed. |
| AUTH-03 | An admitted device mutation waited for a target lock, then committed after administrator sign-out. | `lib/admin/authorized-mutation.ts` authorizes the exact acting session at the end of the protected write transaction. Session revocation uses ordered account locks and handles self-revocation before deleting the session. | The queued HTTP request returned 401 and left policy unchanged. Eight same-target requests produced one write, seven conflicts and one audit entry. |
| AUTH-04 | Password change revoked the session, then the separate logout could fail and leave Profile disabled. | The password response expires the auth cookies after the committed change and keeps the device cookie. The form has explicit confirmation and uncertain-response recovery. | The HTTP suite checked the expired token cookie, old-token denial, old-password rejection and new-password sign-in. |
| AUTH-05 | Login in another tab left a dirty guest tab appearing signed out. | Auth changes broadcast a type and timestamp through origin storage. A dirty guest tab shows an action guarded by the existing confirmation. A clean tab reconciles via server role routing. | Real same-profile Chromium tabs verified the notice, exact draft after Cancel and student routing after confirmation. |
| AUTH-06, AUTH-07 | Manual checks could appear inert. An interrupted PostgreSQL connection could arrive as Better Auth's own 500. | Explicit pending, active, ended, different-account and unavailable feedback. The session endpoint normalizes infrastructure failures to 503. | Browser simulated expiry and successful recheck. Severing disposable database connections produced 503 and a subsequent session check returned 200. |
| NAV-01 | Start a catalog search and immediately select Profile while its response is held. The old timer won. | Workspace navigation emits an accepted departure event that cancels deferred catalog and admin list searches. | Chromium held Profile for 700 ms and confirmed the obsolete search made zero requests. |
| ADMIN-01 | Inject 503 while deleting, click Check results list and try again. The surviving result stayed in review mode. | The dialog reads the current revision through an authorized GET and requires explicit reconfirmation with If-Match. | Chromium confirmed the surviving result and performed a second action manually. Concurrent replacement and deletion cutoff checks passed. |
| ADMIN-02 | Submit an Admin Results query and navigate Back. The URL changed while the search input retained the newer value. | Key the Results form from the committed filters, following the existing Login History approach. | Browser restored the query value when navigating Back. |
| PERF-01 | Admin heading appeared about 300 ms after the response finished. | Removed the outer admin fallback. Destination-specific workspace controls continue to report pending navigation. | Comparable 54-transition median improved from 314.8 ms to 19.2 ms. |
| PERF-02 | Study performed four serial database statements per successful read. | One parameterized statement combines active-profile eligibility and published transcript lookup after Better Auth checks the session and device. | Three statements in the timing header. Authenticated study, guest denial, role denial and unpublished read tests passed. |
| UI-01 | Home and About wording overstated guest or historical access. Admin Overview counted saved results under Attempts. Device pagination said it was saving. | Aligned the three pages with the product and separated fetch status from save status in the device UI. | Production renders and Chromium controls passed. |
| DEP-01 | The installed minimatch override was affected by two advisories. | Pinned the override to 11.0.8 and installed the frozen lockfile. | Dependency audit reported zero advisories at every severity. |

The browser profile harness uses isolated temporary profiles and creates the
guest tab from the sign-in page. It activates the intended foreground page
before exercising foreground renewal. HTTP and browser suites used fresh
student accounts to avoid carrying saved results and device counts between
runs.

## Release verdict

**AMBER.** Local build, migration, security and interaction gates passed.
The previous hosted navigation freeze and multi-second API tail still
require an authorized isolated Preview. Browser-native traversal that
cannot be canceled and cross-engine behavior remain release checks.
See the [checklist](STABILIZATION_TODO.md), [regressions](REGRESSION_TEST_REPORT.md)
and [rollout sequence](../../../DATABASE_ROLLOUT.md).

## Post-stabilization independent review

Compared `5f5d620..abfe8e0` and reran the key workflows on a newly
migrated disposable database with separate owner and runtime accounts.

- **PA-01, public auth payload.** The baseline returned a raw token from
  both sign-in and get-session. Get-session also returned the user agent
  and IP address. The public wrappers now return the identity fields the
  app uses and minimal session metadata. Browser cookies and server-side
  session validation retain their existing contract. The HTTP suite asserts
  the response fields and authenticated no-store header.
- **PA-02, stale tab actions.** Waiting for an origin-wide lock serialized
  cookie updates but did not identify which account or session initiated an
  action. Logout and password change from the UI now carry a session ID
  from the authorized layout or a confirmed session recheck. Both routes
  reject a stale intent with 409 and leave the current cookie intact.
  Signed cookies still authenticate the requests. The intent is a freshness
  check. The API retains support for callers that omit the new header.
- **PA-03, shared quota fairness.** An already throttled account could
  consume the shared address allowance before its own quota rejected it.
  The address charge now checks the indexed account quota at admission.
  The separate atomic account charge still handles concurrent requests.
  A controlled counter at 159 stayed at 159 on account rejection, and
  the next unrelated student was admitted.
- **PA-04, queued database timing.** Under load some successful Study
  responses attributed fewer than three statements to the request. The
  pg pool can dispatch a waiter inside the releasing request's async
  context. The acquisition callback now restores its caller's context.
  A max-one-connection regression checks that the queued query is counted
  for its acquiring request and that the releasing request records zero.

The remaining release verdict is **AMBER**. A local implementation and
browser pass does not resolve the observed hosted tail or rollout risk.
See [the post-audit checklist](STABILIZATION_TODO.md).

Code commits are `fe8a028` for session, quota and data minimization and
`56450c5` for query timing attribution. The final independent results and
Preview handoff are recorded in the existing six reports.


## Final hardening changes

- **FINAL-01.** Reserve sign-in quotas atomically before password work. The
  old aggregate failure switch could deny unrelated students. Test two
  consecutive batches of 100 with intervening password mistakes and
  confirm atomic rollback on account and address rejection.
- **FINAL-02.** Retain daily retention for sessions, receipts and audit logs.
  Prune up to 500 expired counters on a separate shared one-minute claim.
  Preserve active counters and skip locked rows. No index or migration is
  needed.
- **FINAL-03.** Better Auth and Prisma perform relation reads in one SQL
  statement. Each dashboard reads its data in one bounded query. The
  sign-in adapter uses the credential lookup’s own account snapshot, reads
  device policy and registry state after the account lock, and keeps
  session creation and registration in the same transaction.
- **FINAL-04.** Pinned development requests reuse existing pool slots
  for up to 60 seconds between queries and use verified direct TLS. The
  production pool retains five slots and the original idle policy.
- **CSP-01.** Apply compatible non-script CSP enforcement and
  Permissions-Policy. Preserve the script-related report-only policy.
- **NAV-02.** Keep in-memory draft protection for the current release.
  The opt-in recovery design remains future work.

- **FINAL-06.** Firefox could reuse a cached standalone guest document
  after sign-in. Require browser revalidation for the three public
  entry routes in standalone mode, preserve Next’s prerender config, and
  test the navigation without a reload.
- **FINAL-07.** The authoritative page session query also selects the
  minimal student profile projection. Request-local data serves the
  layout and page, while unexpected adapter lookup shapes keep the
  original profile read. A live session for an inactive profile still
  receives the denied redirect and student APIs still deny access.


**Ready for an isolated Preview. Production remains AMBER.**
Local student and admin critical paths perform fewer database round
trips and the standalone cache regression has been corrected.
Actual cold Preview invocation, trusted address provenance, private
cache isolation, the original hosted stalls and provider writer
retirement remain release gates. The precise Preview commands are
in the database rollout report. No migrations were added.

Implementation commits are `0272633` for authentication and query
paths, `8960281` for bounded cleanup, `fd1c22d` for compatible
browser policy, `03ae975` for standalone document revalidation,
and `622db96` for the final student read path.
