# StenoType stabilization checklist

Permanent checkout `/home/paras/Downloads/stenotype-fixes` on `fix/workspace-boundaries`.
Baseline `5f5d620`. Prior evidence is in [implementation notes](IMPLEMENTATION_TODO.md) and [audit](AUDIT_TODO.md).

| ID | Finding or verification gate | Status | Commit or evidence |
| --- | --- | --- | --- |
| DB-01 | Missing device migrations on the development clone | Fixed and verified | [Eleven matching migrations and guarded dev startup](../../../DATABASE_ROLLOUT.md) |
| AUTH-01 | Classroom sign-in hit a three-request Better Auth IP rule | Fixed and verified | `e9eeb4b` |
| AUTH-02 | Initial same-profile requests could create two registrations | Fixed and verified | `e9eeb4b` |
| AUTH-03 | An administrator mutation could commit after session revocation | Fixed and verified | `e9eeb4b` |
| AUTH-04 | Password change could remain pending after successful revocation | Fixed and verified | `e9eeb4b` |
| AUTH-05 | An open guest tab stayed on Home without a notice after sign-in | Fixed and verified | `e9eeb4b` |
| AUTH-06 | Session recovery lacked terminal feedback | Fixed and verified | `e9eeb4b` |
| AUTH-07 | Better Auth could return 500 on database interruption | Fixed and verified | `e9eeb4b` |
| DEP-01 | Two minimatch advisories affected the pinned override | Fixed and verified | `5dc064e` |
| SEC-01 | Proxy header provenance, cache isolation and HTTPS cookies in the hosted topology | Requires hosted testing | [Security verification](SECURITY_VERIFICATION.md) |
| NAV-01 | Catalog debounce could supersede intentional departure | Fixed and verified | `e9eeb4b` |
| NAV-02 | Browser history traversal may be noncancelable | Confirmed | [Navigation limitations](REGRESSION_TEST_REPORT.md) |
| ADMIN-01 | Ambiguous deletion left result dialog stuck | Fixed and verified | `e9eeb4b` |
| ADMIN-02 | Results filter controls did not restore on Back | Fixed and verified | `e9eeb4b` |
| PERF-01 | Outer admin fallback kept the destination hidden | Fixed and verified | `ba2e2a9` |
| PERF-02 | Sequential eligibility and transcript queries added one database round trip | Fixed and verified | `ba2e2a9` |
| PERF-03 | Query plans, pool, capacity and sign-in overhead | Confirmed | [Loopback plans and measurements](PERFORMANCE_BEFORE_AFTER.md) |
| PERF-04 | Shared catalog dialog increased transfer during the measured trial | Confirmed | [Experiment reverted](PERFORMANCE_BEFORE_AFTER.md) |
| PERF-05 | Hosted tail latency and intermittent navigation stalls | Requires hosted testing | [Trace plan](PERFORMANCE_BEFORE_AFTER.md) |
| UI-01 | Practice access, result terminology and device paging feedback | Fixed and verified | `e9eeb4b` |
| UI-02 | Browser and physical-device coverage | Requires hosted testing | Chromium, Firefox and WebKit passed focused desktop-engine checks. Real devices remain. |
| TEST-01 | Local build, mandatory suites and representative loads | Fixed and verified | [Regression matrix](REGRESSION_TEST_REPORT.md) |
| RELEASE-01 | Production-equivalent grant, Preview and rollback rehearsal | Requires hosted testing | [Rollout gates](../../../DATABASE_ROLLOUT.md) |

See [implementation report](IMPLEMENTATION_REPORT.md) for corrections, reproduction steps and release verdict.

## Post-stabilization candidate gates

| ID | Status | Evidence or remaining gate |
| --- | --- | --- |
| PA-01 | Fixed and verified | Public auth JSON excludes raw session tokens and driver-sourced IP/user-agent metadata. |
| PA-02 | Fixed and verified | UI logout and password change reject a stale session intent without clearing the newer session. |
| PA-03 | Fixed and verified | Already-capped account leaves the remaining shared address allowance available. |
| PA-04 | Fixed and verified | Queued attribution regression and 4,020-request workload passed. |
| PA-05 | Fixed and verified | Two 100-student batches and 40 ordinary errors in one window succeeded locally. Verify trusted addresses and realistic limited load on Preview. |
| UI-02 | Requires hosted testing | Three local engines passed focused workflows. Real Safari/mobile devices, playback and assistive technology remain. |
| NAV-02 | Confirmed | Keep in-memory protection for this release. Noncancelable history and abrupt termination can still lose a draft. Future opt-in recovery is designed in the regression report. |
| CSP-01 | Requires hosted testing | Focused non-script enforcement is implemented. Script and resource restrictions remain report-only. |
| RELEASE-01 | Requires hosted testing | Local restricted-role setup passed. Preview isolation, restricted provider role, old-writer fence, rollback and hosted latency remain gates. |


## Final hardening and performance gates

| ID | Status | Evidence or remaining gate |
| --- | --- | --- |
| FINAL-01 | Fixed and verified | Atomic shared admission reserves account, account-address and address quotas before credential work. See the classroom verification. |
| FINAL-02 | Fixed and verified | Counter cleanup claims one bounded indexed batch per traffic minute. Verify production backlog monitoring on Preview. |
| FINAL-03 | Fixed and verified | Joined session reads and single-query dashboards shorten hot paths. Cold transport and hosted tail latency remain separate gates. |
| FINAL-04 | Fixed and verified | Guarded development uses direct TLS with full validation on the pinned endpoint and retains existing pool slots through ordinary pauses. |
| FINAL-05 | Requires hosted testing | Measure student navigation, protected HTML/RSC and ISR under the actual Preview CDN and app/database topology. |
| FINAL-06 | Fixed and verified | Firefox cached guest Home even after valid login. Browser revalidation fixes standalone return routing. Verify actual hosted headers in Preview. |
| FINAL-07 | Fixed and verified | The joined profile projection removes one serial student page read. Independent student API/transaction guards remain. See browser click-to-usable measurements. |
| FINAL-08 | Fixed and verified | Full suites, three focused browser engines, 30-minute mixed soak and final 100-client follow-up passed locally. Hosted and physical-device checks remain. |
