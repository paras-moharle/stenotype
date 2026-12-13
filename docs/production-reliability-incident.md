# Reliability incidents and open verification

| Open question | Evidence and next check |
| --- | --- |
| Why does restoration occasionally stall? | The December capture lacks the Home redirect. Capture Home through usable Dashboard and match browser connection events to ingress timestamps. Record retries separately. |
| Did sign-out reach the server? | Two aborted requests had no response headers. Confirm revocation against the original session and check draft retention after a lost response. Never infer success from a timeout. |
| Where does cold latency occur? | Separate pool checkout, connection setup, SQL and browser delivery. Compare idle and warm requests on the same revision. A blocked HAR interval alone cannot identify the responsible layer. |

Use the [hosted verification procedure](hosted-incident-verification.md) for isolated testing. Keep raw captures private. The [stabilization archive](archive/stabilization/) preserves earlier decisions, measurements and unresolved findings. Its release decisions apply to the revisions recorded there.

## December 5 production evidence

**Open.** The user still observed a 10–20 second return to an authenticated workspace. The supplied capture independently records 10–12 second protected document loads and two 30-second aborted sign-out requests. The capture does not include a Home request, so the exact redirect chain for the latest return was not recorded.

## Revision and timing

- Production alias `stenotype.vercel.app` resolved to ready deployment `dpl_EfvzdNeN885beMZLYaTiCLspGGkb`. GitHub's successful deployment status ties the same ID to `a51bd5ee5ed58634a3e5eb70368872d15d0f25c0`, merged at 01:19:04 IST. The HAR starts at 01:30:17 IST. The branch `fix/dictation-results-session-restoration` initially pointed to `bb6ade8d157cdae73c37b6bda998e8924b1bd9d3`, with tracked files identical to the deployed main commit. Remote refs were fetched locally. [Vercel deployment](https://vercel.com/paras-moharle/stenotype/EfvzdNeN885beMZLYaTiCLspGGkb)
- The prior main revision was `cf55632`. The new release did change authenticated Home entry and post-sign-in activity. It did not change the sign-out request or its two independent time budgets. The Home change skips an extra session lookup for a browser with a role hint. The workspace still validates the live session, device and role. The release timing makes a controlled comparison worthwhile. The capture has no earlier matched timing sample to establish when the first stall began or identify a deployment regression.

## Correlated evidence

| Operation | Browser HTTP duration | Blocked | Wait for first byte | What the evidence establishes |
| --- | ---: | ---: | ---: | --- |
| Admin document | 11,384 ms | 10,007 ms | — | Matching Vercel request record at 20:00:27.203 UTC, 10.071 s after browser start. |
| Admin document reload | 10,741 ms | 6,042 ms | — | Matching Vercel record at 20:02:01.691, 6.125 s after browser start. |
| Student Profile reload | 11,554 ms | 10,006 ms | — | Matching Vercel record at 20:03:16.049, 10.129 s after browser start. |
| Login document | 7,508 ms | — | 7,498 ms | Different signature from the three blocked document requests. |
| Profile static JS cache miss | 4,207 ms | — | 4,201 ms | A same-origin static asset also stalled. No application SQL span was present. |
| Admin Results | 4,948 / 302 ms | — | — | Same destination varied substantially during the capture. |
| Student sign-in | 3,151 ms | — | 3,085 ms | 11 measured driver round trips totaled 30.6 ms. |
| Admin result deletion | 4,164 ms | — | 4,158 ms | Reported mutation took 92.1 ms. Measured driver time totaled 30.3 ms. |
| Admin / student sign-out | 30,406 / 30,000 ms | Entire recorded duration | Unavailable | HTTP status 0 and `net::ERR_ABORTED`. No response headers or request IDs. |

The HAR covers 108 same-origin requests. Successful dynamic responses show `bom1::iad1`, identifying Mumbai ingress and US East execution. For 21 short-blocked requests with same-window `x-vercel-id` timestamps, the timestamp offset was 19 ms at p50 and 127 ms at maximum. Cached responses can carry older IDs and were excluded from that comparison. Chromium's explicit queueing field is only a few milliseconds on the long blocked document and logout requests. A replay trace is needed to assign the unclassified gap to the browser, connection, ingress, invocation or another phase. Reported driver time excludes several of those phases.

Vercel production request logs show two `POST /api/auth/sign-out` responses with HTTP 200 in that window. One was recorded at 20:02:01.690 UTC (`k7zmz-1796414521690-446b9d84be97`), 21.884 seconds after the admin browser abort. The second was at 20:03:19.694 UTC (`2slml-1796414599694-6b1f754ed04b`), 9.217 seconds after the student abort. They occurred near the first successful subsequent reloads. The available runtime log query returned no matching entries. The missing browser request IDs prevent an exact match. The deployed idempotent response gives the same 200 for a revoked row and an already absent row, so historical revocation for each attempt remains unproven.

A clean-profile guest follow-up on the same workstation had one Chromium Login sample at **7,013 ms to actionable input**, **6,934 ms document HTTP**, and **24 ms to first byte**. Firefox Login was **847 and 1,645 ms** to actionable input, **724 and 1,535 ms HTTP**, with **23 and 24 ms** to first byte. Chromium Home was **1,127 and 341 ms** to the typing surface. Firefox Home was **357 and 103 ms**. The second Chromium Login sample did not complete the measurement and is excluded from latency summaries. These are small guest samples on one network with different connection and cache states. Partial sanitized Chromium NetLog event summaries showed up to 6,909 ms reading response headers, up to 148 ms waiting in a stream job, and ordinary connection and TLS spans in that capture. Those are maxima across requests and cannot attribute the specific Login delay or distinguish a browser from a provider issue.

## Plausible causes and how to distinguish them

| Candidate cause | Evidence and next discriminator |
| --- | --- |
| Request stream or edge connection stalls | The affected documents started 6–10 seconds before their matching provider records. Reused HTTP/2 connections, stalled streams and intermediary transport remain possible. The HAR's explicit queueing field is small. Compare stream-ready and request-send timestamps with edge receipt in both browsers and on a second network. |
| Serverless initialization, routing or edge/cache issue | The Login wait and static chunk miss occurred too. Early headers with slow completion appeared in a later guest Login sample. Compare identical build and static asset responses through the same region and compare provider entry, first byte and body completion. |
| PostgreSQL connection opening, pool contention or compute wake | The sign-in and delete driver sums are much smaller than browser waits. The HAR cannot rule out pool/connection delay on a different request. For Home and Dashboard use checkout, new connection count, round trips and per-phase duration. Verify this before changing the pool or region. |
| Home redirect or extra authorization | With a role hint, local Home performs one redirect and the destination performs one session statement and one dashboard-data statement. Without a role hint the older fallback validates before redirecting, adding a request and read. Measure both, record the actual redirect chain, and test returning after inactivity. |
| React/RSC, stale router state, or JavaScript download | One static script spent 4.2 seconds waiting. Next keeps the previous workspace visible during guarded transitions and private routes disable prefetch. Compare response end with control readiness, look for delayed or blocked chunks, and test a superseding click with draft protection active. |
| Logout lock wait or response lost | The old client gave the lock and fetch separate time budgets. Once a POST appears in HAR, waiting to acquire the application Web Lock cannot explain that POST's recorded duration. The candidate provides lock and endpoint timing and explicit recovery for both queued and interrupted requests. |

## Local correction

- Stop waiting is available immediately during sign-out and status checks. Waiting for the session-cookie Web Lock is capped at four seconds within the overall 30-second deadline. If the lock times out, no request is sent. The user can check the session without renewal or retry sign-out. Stopping a browser wait can leave a request already accepted by the server in flight.
- Retry stays tied to the original session. A matching active session allows retry or resumption. A different session gets a separate recovery action. Confirmed sign-out keeps a guarded draft in memory until the student copies it or leaves. Refresh performs the existing server authorization and does not replay a pending sign-out.
- The existing device-bound SQL revocation remains a single statement. The endpoint distinguishes a deleted row from an idempotent retry and supplies no-store headers plus a trace identifier. Opt-in route logs record entry and completion, the revision, whether a row was revoked and driver timing. They exclude cookie values, identities and parameters.
- Authenticated restore and sidebar routing retain private cache isolation and fresh authorization. React request-local session reuse and existing transition feedback remain in place. Current evidence does not justify private data prefetch, additional full-document navigation or a region change. The local correction addresses logout recovery. The source of the production restore delay remains open.
- Opt-in Home and Dashboard traces correlate the proxy response header with phase completion logs for the authoritative session and dashboard reads, including query counts and checkout time. They report app data work only. Compare with provider and browser timings for the unmeasured phases.

## Local browser control

Optimized build, Chromium and a disposable loopback PostgreSQL database. Times are in milliseconds. Dashboard readiness required the correct path, heading and hydrated sign-out control. Login readiness required the hydrated email input. Durations include the test harness's up-to-100 ms readiness polling. The warm samples are too few for a meaningful p95. Fresh-browser sign-in below refers to browser state. Only the admin sample opened a new PostgreSQL connection during sign-in.

| Browser workflow | Admin n and click/open-to-usable | Student n and click/open-to-usable | HTTP/TTFB evidence |
| --- | ---: | ---: | --- |
| Fresh-browser sign-in, including device-cookie setup | 1 / 616 | 1 / 326 | Successful POST about 287/288 ms admin, 140/140 ms student. The 428 setup POST's TTFB was 91 and 6 ms. |
| Warm Home restore | 3 / median 164, max 165 | 3 / median 149, max 152 | Navigation response end/first byte medians 33/29 ms admin, 24/20 ms student, including redirect. |
| Warm direct Dashboard | 3 / median 152, max 154 | 3 / median 147, max 151 | Navigation response end/first byte medians 25/21 ms admin, 22/18 ms student. |
| Warm logout | 1 / 114 | 1 / 112 | POST about 19/20 ms admin and 10/10 ms student. Browser observed 200 and a usable sign-in page. |

Instrumented reads were one statement each for the session and dashboard data. Median session duration was 5.9 ms across 14 requests. Median dashboard data duration was 2.1 ms admin and 1.7 ms student across seven requests per role. The optional Admin Overview capacity notice is a separate streamed read outside these dashboard-data timings. Logout used one statement for each measured request. These timings explain the local control only. They do not establish a hosted fix.

TypeScript, ESLint, the optimized build, schema validation and synchronization, the legacy migration fixture, and all mandatory suites passed. The offline run passed 218 tests. All 22 gated cases passed across six PostgreSQL, four authenticated HTTP, eleven throttled Chromium and one storage-capacity test. The focused Chromium run also verified both roles could refresh during a paused logout without replaying the request. The deliberately lost response after a real revocation and the exact retained draft are covered by the browser regression.
