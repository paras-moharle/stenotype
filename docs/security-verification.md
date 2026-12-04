# Security and data integrity verification

Verification used synthetic disposable records and existing authorization, concurrency and data-integrity tests. It did not use production data or session credentials.

| Surface | Verification and retained checks |
| --- | --- |
| Public/auth and session entry | The auth entry-point allowlist, registered-browser/session checks, role routing, Home preference and single-session replacement remain in force. HTTP tests cover missing or mismatched cookies, logout, renewal and revocation. |
| Student catalog, practice and evaluate | Current authorized student and active profile are required. The joined lookup keeps the same authoritative Better Auth session/device gate. Picker and practice omit the transcript. Ticket verification binds the owner, dictation and submission key before any prior result is used. |
| Student own results, Study and password | History and results are owner-scoped. Study authorizes published transcript access independently. Password changes remain protected. Existing tests cover distinct identities and historical/stale results. |
| Admin Students, devices, bans and revocations | Each API guards the administrator independently of the UI. Queued device mutation after administrator revocation is a dedicated transaction test. |
| Admin Dictations, Results and Login history | Current admin checks and mutation-time authorization remain intact. HTTP cases cover version conflicts, obsolete publication, result deletion, exact replay and same-key conflicting payload. |

- All 11 migrations applied through the local legacy-fixture rehearsal and Prisma reported zero drift. The separately granted runtime role ran the app successfully and lacked schema CREATE, migration ledger SELECT and immutable-reference UPDATE.
- Origin checks, bounded JSON, authoritative ticket checks, rate limits, account locking, session replacement and deletion cutoff are preserved. Invalid short or fast payloads skip shared persistence work after authentication and validation. The process request limiter continues to count those requests.
- The successful result is explicitly private and no-store. No shared cache was added. Actual Vercel protected HTML/RSC isolation, HTTPS cookies, address provenance and cross-instance behavior remain isolated Preview checks.
- Tests cover common cross-origin rejection, access denial, account separation, policy conflicts and ambiguous mutation recovery. The review did not run ZAP or claim exhaustive injection testing.
- Checksum-pinned Gitleaks history and redacted diff scans passed. The package registry audit reported no known high or critical advisories.

Retiring earlier deployment aliases with writable access remains a release gate. A permissive old writer can still undermine device-aware rollout assumptions. [Rollout and runtime grant rehearsal](../DATABASE_ROLLOUT.md) · [HTTP suite](../tests/auth-http.test.mjs) · [PostgreSQL suite](../tests/db-integration.test.mjs)
