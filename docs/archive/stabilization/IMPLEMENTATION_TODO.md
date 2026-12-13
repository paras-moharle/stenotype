# StenoType release checkpoints

Base commit `517fa3d`. Candidate branch `fix/workspace-boundaries`. Browser and database measurements below use a synthetic loopback environment.

## Locally completed and verified

- [x] Keep guest Home prerendered with 60-second revalidation. About stays static and Typing stays a static redirect. The Sign in link exists in initial HTML. Ten requests each to Home, About, Typing and Sign in recorded zero PostgreSQL statements.
- [x] Route authenticated users to their workspace on the server. Preserve the student role and ownership checks, cache isolation for cookie-bearing public responses, session revocation and sign-out. HTTP tests cover renewal at 4, 12 and 24 hours.
- [x] Keep Custom and Dictation locked for guests. Verify both confirmation choices on guest links, student sidebar departure and active-practice sign-out. Chromium covers a cancelled Back, an accepted Back and a Forward after discard.
- [x] Retain a direct, ownership-checked result destination and immutable comparison content. Remove automatic list prefetch from the comparison page. Ten throttled comparison opens consistently issued one result request, down from two or three result-related requests per click.
- [x] Separate transcript session, profile, pool acquisition, driver, lookup, handler and browser-readiness timing. Correlate study reports through the response ID and result reads through the opaque DOM trace and readiness mark. Driver timings include network and decoding. Independently sampled PostgreSQL execution averaged 0.053 ms for study and 0.098 ms for saved result documents.
- [x] Run 30 additional practice cycles after the guard change, covering 90 client navigation transitions on a throttled mobile viewport. Median practice-ready time was 148 ms (nearest-rank p95 161 ms), and median departure was 114 ms (p95 121 ms). No tracked practice timer or worker remained after the 15 active departures. A real submission with its response held allowed accepted navigation to Profile in 107 ms. The earlier run also completed 50 administrator sidebar transitions.
- [x] Fail a study request, verify visible retry recovery, and close a second study dialog while its request is held. Verify that Profile is usable afterward. Test Students pagination with 35 filtered records, then reload page 2 and use Back to restore page 1.
- [x] With a 12-hour synthetic session, fail the foreground renewal request in Chromium and verify the current profile stays visible. Expired and revoked tokens returned 401 from the study endpoint. Reload with the expired token led to Sign in, and About remained usable with the revoked token.
- [x] Test Student A → Student B → Administrator → Student A in the same Chromium browser. Verify each student's profile identity. The last rapid sign-in hit HTTP 429, then succeeded after the server’s 10-second retry interval. Logout took 39–57 ms across the four synthetic samples.
- [x] Verify server-acknowledged admin deletion and that another account can be created while the first action's list refresh is deliberately held. Abort obsolete list reads during reconciliation. Update deleted rows after confirmation. Show dictation mutation feedback on the affected row and avoid a transcript read when opening the purge confirmation. The server still rechecks the displayed title and result count in the purge transaction.
- [x] Use URL-owned administrator filters, bounded Login History lookahead, and scoring-version-aware comparison. Drop the redundant Profile count. Keep the authenticated student attempts endpoint and Login History API contract. Filtered Dictations reload renders the selected view without a duplicate list API request.
- [x] A/B test shared versus row-owned transcript dialogs with a 500-dictation fixture. Retain the row-owned implementation. The shared prototype increased compressed document size by 38% with equivalent click-to-readable time.
- [x] Fix GHSA-ghv9-86vm-4v8m with a targeted `cross-spawn@7` override to 7.1.0. This covers ESLint’s direct transitive path and Prisma's development path through `foreground-child`. Frozen installation and high-severity audit passed.

The complete final checkpoint passed TypeScript, ESLint, the production build, 203 offline tests, 3 PostgreSQL tests, 3 authenticated HTTP tests, 4 Chromium smoke tests, 11 throttled Chromium tests, capacity, dependency audit, Git whitespace checks and redacted secret scans. The offline run skipped 18 environment-gated cases. Those are exercised by the dedicated HTTP, PostgreSQL, Chromium and capacity runs, alongside the supported local scenarios above.

### Local measurements

Mobile Chromium used a 393 × 760 viewport, 3× CPU throttling and 80 ms injected network latency. Click metrics used 10 measured interactions each after warm-up. Document and JS sizes are medians of 3 cache-disabled loads. The result comparison includes a 1,100-character saved transcription. Loopback timings do not represent Vercel or Neon.

| Metric | Row-owned candidate before result prefetch change | Shared-dialog experiment | Retained final candidate |
|---|---:|---:|---:|
| Catalog HTML, raw bytes | 253,441 | 284,138 | 253,441 |
| Catalog HTML, encoded bytes | 40,927 | 56,624 | 40,928 |
| Initial JavaScript transfer, bytes | 197,868 | 197,950 | 197,868 |
| Catalog DOM elements | 893 | 918 | 893 |
| Catalog load event, median ms | 594 | 588 | 592 |
| Study click to readable, median / maximum ms | 120 / 122 | 120 / 122 | 120 / 137 |
| Result click to comparison, median / maximum ms | 192 / 364 | 197 / 367 | 197 / 374 |
| Result-related requests per click | 2–3 | 2–3 | 1 |

The final study path was approximately 30 ms from click to request start, 80 ms waiting and 5 ms from completed response to readable UI, by median. Representative server sample was 2.0 ms session, 0.5 ms profile, 0.1 ms pool checkout, 1.4 ms total driver round trips, 0.6 ms lookup and 3.2 ms handler. These server phases overlap. Independent PostgreSQL counters showed 4 statements for Study, 6 for direct Result documents, 3 for Profile, 5 for admin Students, 3 for admin Dictations and 3 for Login History. A previous fixture audit measured 4 for Profile and 5 for Login History. Raw admin payload sizes across those different fixture populations are not directly comparable.

Administrator HTTP tests exercised creation, edits, email changes, ban/restore, revocation, reset, purge, dictation lifecycle and result deletion. Warm successful handler medians included student PUT 10.1 ms (n=5), dictation PUT 6.4 ms (n=8), revoke 4.9 ms (n=1) and result delete 8.0 ms (n=2). Student POST combines password hashing and account actions, with a median of 121.8 ms (n=3). These samples describe mutation execution, not complete UI settlement. The Chromium interception checks settlement under delayed refresh separately.

## Locally unresolved or limited

- [ ] Certify native history behaviour in browsers without the Navigation API and for noncancelable same-document traversals. Page unload keeps the native browser warning, and tested Chromium traversals keep the exact draft on Cancel. Browser support and whether a traversal can be cancelled limit interception.
- [ ] Extend real device and lengthy idle validation, including database outage recovery and inactive-tab restore. Existing age-based session tests run on synthetic accounts.
- [ ] Collect action-by-action click-to-settlement distributions for every administrative dialog and run comparable baseline admin payload benchmarks. The current evidence combines HTTP instrumentation and browser checks for deletion and an unrelated create during reconciliation.

## Hosted Preview release gates

- [ ] Verify cache isolation, role routing, cross-account sign-out and result deletion in an isolated Preview before release.
- [ ] Reproduce the reported multi-second transcript and result tails. Correlate the client marks with server trace IDs, route timing, redirects and platform request summaries. Determine browser blocking, invocation startup, upstream network wait, database driver and PostgreSQL execution separately.
- [ ] Validate ordinary Browser Back/Forward and long-lived sessions on representative mobile and desktop devices. Compare distributions from the target geography before judging the production hanging issue resolved.

## Hydrogen audit and Phase 3 checkpoint

The permanent candidate checkout is `/home/paras/Downloads/stenotype-fixes` on `fix/workspace-boundaries`. The comparison checkpoint is `b261bbf`. The separate checkout at `/home/paras/Projects/stenotype-fixes` is on `fix/reliability-v3`.

| Finding | Disposition | Evidence |
|---|---|---|
| H1, consumed ticket reused | Fixed | Dictation → Free → Dictation requests a fresh ticket for a new run. The Chromium test saves again without reloading and checks replacement under the same result ID. Retrying the same finished run keeps its original submission identity. |
| H2, passive validation interrupts typing | Fixed | An expired session shows a copyable draft and a nonblocking alert. Recovery checks the original account. Chromium simulates the expired response while typing, asserts zero prompts and the exact draft, and restores the real session through the check. HTTP tests cover server-side revocation. |
| M1, missing student navigation feedback | Fixed | The unprefetched dashboard, library, study, results and pagination links use the guarded transition. Existing workspace boundaries remain in place. |
| M2, stale credential revision | Fixed | The reset transaction returns its committed revision. Both modal snapshots update while preserving unsaved edits. The HTTP test proves that the next account action accepts the revision. |
| M3, inconsistent administrator reconciliation | Fixed | Dictation edit waits for an in-flight mutation. Missing, conflicting or unconfirmed deletions reload the list. A stale purge closes its outdated confirmation. Server-side checks still govern deletion. |
| M4, repeated prompts on superseding navigation | Fixed locally | Approval applies to the pending navigation and the current draft. A throttled Chromium test held Profile while Dictations took over after one confirmation. |
| M5, public prefetch and stale-cookie redirect | Partially resolved | Public auth links avoid prefetch. With an invalid cookie, local `/typing` now returns private guest content directly instead of redirecting to `/`. Cookie-free `/typing` still redirects from its prerendered response. Verify the managed cache in Preview. An external reverse proxy would need to bypass public-route cache for session cookies. |
| M6, native same-document traversal | Partially resolved | Chromium covers cancelable Back and Forward. Navigation API support and browser cancelability still determine whether a confirmation can intercept a same-document traversal. |
| L1, bare sign-out error | Fixed | The workspace displays the styled, accessible error. |
| L2, stale session and filters | Fixed locally | Workspace providers derive identity from their server seed and reset on account change. Student and dictation pagination commits a pending search and normalizes mismatched URLs. |
| L3, callback cleanup and timing | Fixed for current callbacks | Animation frames, obsolete passage responses and worker callbacks are discarded on reset or unmount. PostgreSQL timing sums driver operations, which can overlap. The installed Prisma adapter uses the instrumented promise and callback paths. |

Phase 3 uses a reducer for each run’s ready, running and finished states. First input captures mode, duration, reference visibility, scoring envelope and ticket as applicable. Timers and workers are scoped to the run. Submission uses the finished snapshot and carries the same key across retries. The private session and result API responses explicitly prohibit storage. CSP stays report-only pending hosted compatibility evidence.

Warm HTTP observations used 24 alternating requests per build and the same synthetic PostgreSQL database. A second comparison used 12 warm mobile-Chromium page loads per build with 3× CPU and 80 ms simulated latency. Median guest typing readiness was 149.3 → 149.7 ms. Guest Home returned 0 initial browser session requests in each build. Dictation document time to response headers was 4.7 → 4.9 ms median, and Study API time to headers was 2.0 → 2.2 ms median. These samples establish local behavior and leave hosted tail latency open.

Final local verification passed TypeScript, ESLint, production builds, Prisma validation and schema drift checks, the legacy fixture, 205 offline tests, 3 PostgreSQL tests, 3 authenticated HTTP tests, 4 Chromium smoke tests, 11 throttled Chromium tests, and the capacity test. The offline run gated 18 cases. The corresponding dedicated runs had zero skips. The high and critical dependency audit found no known advisories.

## Phase 4

- [x] Implement persistent browser registration, configurable student limits, atomic session binding, administrator removal and reset, and device events in Login History. See [registered student browsers](../../student-devices.md).
- [x] Verify Phase 4 on disposable PostgreSQL 17. TypeScript, ESLint, production builds, migration and drift checks, 205 offline tests, 3 PostgreSQL tests, 3 authenticated HTTP tests, 4 Chromium smoke tests, 11 throttled Chromium tests, and the capacity suite passed. Restricted storage blocked new registration while a recognized browser could sign in. HTTPS cookie attributes passed a focused check.
- [ ] Rehearse migration and deployment in an approved hosted Preview. Retire old writers before release.
