# Reliability checkpoint, 12 December 2026

AMBER. Hold production. Local edits against 1cecab32bc2242c95843fa4bef12bfb12497062c on fix/dictation-results-session-restoration. Remote branch matched. Remote HEAD d713d4b7149a9180c3de189a871af24180386ae0 includes PR 6 and has a successful Vercel status. Both live alias metadata requests returned 403. A successful build does not identify the live alias.

The archived December 6 findings use ST-01 through ST-07. The requested IDs below map the supplied symptoms to work in this checkout. Their original individual descriptions were unavailable.

| ID | Severity | Evidence, change and disposition |
|---|---|---|
| SCORE-01 | High | Wrong token length inflated accuracy-weighted raw speed. V3 credits only exact normalized tokens and one space between adjacent correct tokens separated by whitespace, capped by typed length. At 30 s the padded example falls from 37 to 26 net WPM. Exact control stays 26. |
| SCORE-02 | High | Character deletion distance confused shorter substitutions with early stopping. V3 completion tracks last paired position through final word. Attempted coverage counts paired items divided by all reference items. Omitting one of seven inside the passage gives 85% attempted and 100% progression. Completion does not certify correctness. |
| SCORE-03 | Medium | Accuracy floors exact items over evaluated items, including insertions, internal omissions and missing final punctuation. Untouched suffix excluded. Repeated sentence prefixes 1–40 and variable substitutions passed in tests/dictation-scoring.test.mjs. Inherits V2 alignment ambiguity around repeated phrases. |
| SCORE-04 | High | Free, Custom, worker and server use V3 for new attempts. Historical review dispatches V1/V2/V3, with no rescore or data rewrite. HTTP duplicate save returns version 3. Exact original private transcript unverified. |
| ADM-01 | High | Students shared busy state could block other accounts. Delete now tracks pending IDs. Paused DELETE browser test checks same-row exclusion and unrelated Manage and Add availability. |
| ADM-02 | High | Unconfirmed creation or malformed receipt triggers list refresh and review. Form retained in memory. Filtered lists cannot prove absence, verify by email before repeating. |
| ADM-03 | Medium | Save or discard unsaved edits before access or revocation. Inputs protected during pending submission. Stale record responses require review. |
| ADM-04 | High | Password reset now validates receipt and credential revision. If response lost, recheck account before deliberate reset. Generated password cannot be recovered. |
| ADM-05 | High | Device errors invalidate uncertain registry and re-read. GET reports activity by page. Never infer no session from an incomplete page. Reopen after failed confirmation. |
| ADM-06 | Medium | List and student errors distinguish expired session, denial and rate limiting. Existing purge preconditions retained. Unverified simultaneous error messages, filtered retries and every malformed row shape. No evidence all live admin failures share a cause. |
| AUTH-01 | High | Existing logout status recovery tested locally. Active production revision unknown. Confirm alias SHA and repeat lost-response and newer-session cases in isolated Preview. |
| AUTH-02 | High | ST-01 ordinary logout could delete after save eligibility read. Inside transaction, lock session FOR SHARE after student lock. HTTP test holds publication and verifies conflicting exclusive lock fails with 55P03, then confirms save. No extra eligibility statement. |
| AUTH-03 | High | HTTP tests cover single-session replacement, device rejection, admin revocation while queued and rollback. Cross-tab draft cases passed in final Chromium. No hosted verification or guarantee on forced tab termination. |
| PERF-01 | High | Existing alternate-network-investigation.md line 7 records HTTP/2 PING failure at 10.002 s, replacement request at 10.134 s and ingress around 10.235 s. Explains one 11.090 s restore. Failing network hop unknown. |
| PERF-02 | High | production-reliability-incident.md records two aborted logout requests. HAR alone cannot prove revocation. Need request correlation. |
| PERF-03 | Medium | Prior Firefox credential POST reached ingress in 65 ms, function 1244 ms including 722 ms checkout. Spans overlap. No evidence for a pool change. |
| PERF-04 | Medium | Public Login GET 12/12 HTTP 200. Independent cold curl connections HTTP/1.1 401–1603 ms, HTTP/2 410–690 ms. Separate runs first/reused/reused HTTP/1.1 1375/334/268 ms and HTTP/2 320/292/318 ms. No idle reuse conclusion. |
| PERF-05 | High | Public Login Chromium HTTP/2 first then warm focus-ready 1071/501/388 ms, responseStart 169/47/50 ms, responseEnd 535/379/290 ms. Firefox Playwright expected 1586 but only 1572 installed. Three readiness timeouts (35.6/35.5/65.9 s), three diagnostic focus timeouts. Separate document 200 at 655 ms and scripts responding by 828 ms, evaluation failed. Inconclusive browser comparison. |
| PERF-06 | Medium | Local table below. No reliable evidence for protected prefetch or cross-request caching. Fresh hosted authenticated SQL counts, idle traces, application spans and p99 remain open. |

## Local browser evidence

Production Webpack builds, same disposable PostgreSQL 17, synthetic accounts, sandboxed Chromium. Click to pathname plus React-attached destination heading, ready typing surface or login input and two frames. This measures destination readiness only, not every child control. Five repetitions per route except single samples. With n=5 nearest-rank p95 and p99 both equal max and cannot establish tail performance. No failures in these two 65-action probes. No claim of speedup.

| Destination | n each | Before median/max ms | After median/max ms |
|---|---:|---:|---:|
| About | 5 | 67/111 | 67/99 |
| Home | 5 | 99/101 | 99/100 |
| Login | 1 | 298/298 | 266/266 |
| STUDENT-signin | 1 | 723/723 | 609/609 |
| /student/typing | 5 | 100/133 | 100/167 |
| /student/dictations | 5 | 100/133 | 100/133 |
| /student/results | 5 | 100/100 | 100/100 |
| /student/profile | 5 | 100/100 | 67/101 |
| /student/dashboard | 5 | 99/100 | 99/100 |
| STUDENT-logout | 1 | 133/133 | 150/150 |
| ADMIN-signin | 1 | 346/346 | 329/329 |
| /admin/students | 5 | 100/166 | 100/166 |
| /admin/dictations | 5 | 99/100 | 100/100 |
| /admin/results | 5 | 100/100 | 100/100 |
| /admin/login-history | 5 | 100/100 | 100/100 |
| /admin | 5 | 100/100 | 100/100 |
| ADMIN-logout | 1 | 134/134 | 134/134 |

## Verification and remaining gates

TypeScript, ESLint, git diff --check, Next 16.4.5 Webpack build, 220 offline passes. The 22 offline skips ran separately on disposable fixtures (6 PostgreSQL including legacy migration, 4 authenticated HTTP, 11 browser, 1 capacity). Prisma current with no drift. Clean final browser run measured 559 ms picker to ready and 8 ms Next Passage to ready. A superseded run encountered port collision, another had 10/11 and a guest tab readiness timeout. Clean isolated rebuild passed 11/11. Retain the intermittent timeout for follow-up. No physical devices, new hosted authenticated tests or production writes.

Before release confirm deployment and isolated database. Use clean matching Firefox and Chromium builds. Open Login, sign in with synthetic accounts, open Home after idle, visit both sidebars, submit, suspend, restore, reset, delete a disposable record and sign out. Drop a logout response, check status in the original tab and verify newer sessions survive. Repeat on Wi-Fi and USB tethering. Record UTC, request ID, browser queue and connection spans, first byte, hydration, Vercel receipt, function, checkout and SQL. Compare cold, warm and idle separately. Retain failed samples. Keep secrets and bodies out of captures. No active transport or infrastructure changes justified yet.

No schema migration. Existing integer scoreVersion supports V3. For rollback keep V3 reader and stored snapshots, switch only new scoring writers and matching client to V2 if necessary. Revert admin edits independently. Preserve transaction locking and device-aware auth. No deployment, Git commits or changes to pre-existing incident notes.
