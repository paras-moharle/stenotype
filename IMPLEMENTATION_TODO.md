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

## Deferred to Phase 3

- [ ] Establish browser parity before extracting a small explicit practice-attempt reducer. Snapshot mode, limits, scoring version and ticket on first valid input. Carry attempt identity through clock, worker and submission callbacks.
- [ ] Evaluate CSP violations and script/style compatibility in isolation before proposing enforcement.

## Deferred to Phase 4

- [ ] Design secure persistent device cookies, atomic device and session binding, configurable student device limits with a default of two, unlimited administrator devices, device reset/removal and device-related audit and anomaly signals.
