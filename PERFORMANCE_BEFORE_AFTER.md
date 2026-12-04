# Stabilization performance comparison

## Comparable loopback measurements

Production-mode builds used PostgreSQL 17, 500 synthetic students, 500
dictations and 5,000 saved rows. Measurements below are elapsed milliseconds.
Navigation measures click to destination heading, including browser commit.
HTTP TTFB ends at response headers. Total includes body consumption.

| Metric | Samples per build | Before p50 / p95 / p99 | After p50 / p95 / p99 |
| --- | ---: | ---: | ---: |
| Admin click to heading | 54 | 314.8 / 324.2 / 329.1 | 19.2 / 34.8 / 55.1 |
| Student click to heading | 52 | 10.0 / 31.7 / 54.4 | 12.8 / 26.7 / 34.1 |
| Study TTFB | 100 | 3.28 / 7.35 / 7.73 | 2.95 / 4.32 / 5.56 |
| Study total | 100 | 3.36 / 7.53 / 7.85 | 3.05 / 4.40 / 5.74 |

A final repeat measured admin navigation p50 16.4 ms, p95 29.3 ms and
p99 41.2 ms. Thirty dictation click-and-departure cycles reported
click-to-practice-ready p50 54.4 ms and p95 56.7 ms. That browser measurement
polls at 50 ms intervals.

The study endpoint dropped from four statements and four checkouts to
three of each. The earlier 140 ms injected database-RTT run had a 569 ms
warm median over 12 requests. The final TCP-delay run measured 427.4 ms
p50, 429.8 ms p95, and 430.3 ms max over 30 warm requests. A sample had
424.1 ms total driver round-trip, 0.1 ms pool acquisition and 425.8 ms
server handler time. Driver round-trip includes network and response
handling. Individual SQL execution was measured separately with
`EXPLAIN ANALYZE` on loopback.

In Chromium at 390 px, 4× CPU slowdown and 150 ms injected browser latency,
15 transcript clicks measured 162.5 ms p50 and 177.6 ms p95 to readable.
Fifteen result clicks measured 197.8 ms p50 and 522.9 ms p95 to comparison
ready. The p95 of 15 falls at the maximum and is a small-sample observation.
The earlier comparable transcript estimate was a single 193.5 ms observation.

## Catalog experiment

| Variant, 24 rows | Decoded HTML bytes | Encoded HTML bytes | Encoded JS bytes | DOM nodes |
| --- | ---: | ---: | ---: | ---: |
| Baseline | 258,635 | 41,797 | 198,427 | 894 |
| Shared dialog experiment | 290,729 | 59,751 | 198,792 | 942 |
| Restored row-owned dialog with other fixes | 259,482 | 42,203 | 198,815 | 895 |

The shared dialog increased serialized flight data from 134,664 to 161,896
characters. The experiment was discarded. The original lazy transcript
retrieval remains. The final modest size additions come with the other
workspace fixes. These encoded sizes describe resources, including
resources the browser may already have cached. Hydration and cold mobile
startup were not independently decomposed after the revert.

## Database workload and hosted evidence

The 500-student fixture occupied 22.6 MB locally. The result table and its
indexes occupied 11.8 MB, device registry and indexes 221 KB for 197
registrations, and login audit 254 KB during the test. The three measured
read plans took approximately 2.97, 0.49 and 0.27 ms of PostgreSQL execution.
This workload did not justify adding indexes or increasing the pool.
The first browser sign-in adds a cookie setup HTTP round trip and zero
database statements on that preliminary response. Recognized browsers
proceed directly to quota and credential checks. The previous classroom burst
admitted 3 of 12, so comparison focuses on success rate. A matched pre-fix
latency distribution for 100 successful sign-ins is unavailable.

Use isolated Preview to capture the client navigation waterfall together
with the revision, request ID, Server-Timing phases, cold/warm invocation,
cache response and resource timing. Study sends a redacted request ID,
optional Vercel revision and session, combined eligibility, pool, driver
and handler durations. Result review already carries correlated server and
browser readiness IDs. The reported hosted 14-second response and
intermittent navigation hang remain open.

## Independent post-stabilization benchmark

One isolated app process with a five-connection pool used the restricted
role against 1,000 students, 250 dictations and 10,000 synthetic results.
Each client used an independent session and issued mixed student requests
with 120–509 ms between operations. These accelerated think times model
overlap and provide 800 or more samples per level. Latencies are in ms.

| Concurrent clients | Successful | TTFB p50 / p95 / p99 | Total p50 / p95 / p99 | Study pool wait p95 |
| ---: | ---: | ---: | ---: | ---: |
| 12 | 804 | 12.91 / 25.02 / 34.34 | 15.72 / 32.38 / 44.93 | 0.1 |
| 24 | 816 | 10.95 / 23.14 / 34.12 | 13.45 / 31.88 / 44.6 | 0.1 |
| 32 | 800 | 10.88 / 25.36 / 32.03 | 13.4 / 33.9 / 44.57 | 0.1 |
| 50 | 800 | 10.36 / 30.5 / 40.74 | 13.86 / 41.91 / 60.47 | 0.1 |
| 100 | 800 | 17.88 / 50.41 / 65.02 | 27.24 / 115.31 / 178.48 | 6.2 |

There were 4,020 expected responses and zero unexpected statuses. Five
app connections were observed at all load levels. Periodic database
samples observed no lock waits in this mixed read workload. CPU consumed
9.59, 6.95, 5.85, 4.60 and 3.64 process CPU seconds across the five stages.
A dashboard recovery probe returned 200 in at most 19.6 ms after the
first stage, and 9.31 ms after the last. Study reported exactly three
driver statements per sampled request after fixing request-context
attribution. The old measurement sometimes reported zero to two in
this same workload. That change is telemetry accuracy.

Process RSS increased from about 262 MiB at the first stage to about
492 MiB after the last idle sample. The earlier stage ranges fluctuated.
This short run cannot settle sustained heap growth or leak behavior.
A long soak with heap/GC samples remains a release check. The earlier
12-worker workload used a different request mix and scheduling, so its
percentiles are useful context and cannot isolate a code regression.

Chromium mobile Home used a 393 × 760 viewport, 3× CPU slowdown, 80 ms
simulated latency and 12 independent cold/warm profile pairs.

| Home metric | Cold p50 | Warm p50 |
| --- | ---: | ---: |
| Ready marker | 912.6 ms | 210.8 ms |
| TTFB | 80.9 ms | 80.8 ms |
| JavaScript transfer | 216064 bytes | 0 bytes |
| Script execution before ready | 88.56 ms | 30.52 ms |
| Browser task time before ready | 264.24 ms | 121.99 ms |
| Initial session requests | 0 | 0 |

Home retained 60-second ISR, with About and legacy Typing still static.
The older warm mobile baseline was about 150 ms on a different revision
and measurement harness. The current warm result is slower against that
historical reference. Collect paired trace samples before assigning the
difference to a specific change. The catalog-dialog experiment remains
reverted. The third Study statement reads the authorized published text
after Better Auth's session and account validation. Further consolidation
would require evidence that it preserves the adapter's binding, renewal
and expiry semantics. No data-path change is justified from these tests.


## Final investigation with the guarded Neon endpoint

The pinned disposable endpoint passed all 11 migration checksums and full
TLS hostname validation. Mode comparisons used tiny synthetic accounts
and dictation fixtures that were removed afterward. The verification database
had two standing student rows, one dictation and no saved results. The
larger restricted-role loopback soak and query plans exercised 1,000
students, 250 dictations and 10,000 results separately. The samples below
are diagnostics, with one first request and two warm repeats per route.
They cannot estimate hosted tails.

The Admin Overview trace separates three causes. The old warm
overview made nine statements, with five sequential database waves.
It loaded result rows and then fetched dictation, profile and user
relations separately. Next’s React cache already deduplicated the page
and layout guard. Joining Better Auth/Prisma relations reduced
authentication to one statement and removed the child relation fetches.
A first attempt still spent 2.12 seconds opening the first connection
and 1.73 seconds on additional connections. The next version consolidated
the overview into one bounded statement and streamed the capacity notice.
No extra connection appeared on that updated cold trace. Student Dashboard
similarly consolidated both owned results and the published catalog preview
into one parameterized statement after profile authorization.

| Production-mode Admin Overview | Cold TTFB / complete | Warm status |
| --- | ---: | --- |
| Baseline with trace | 4,035 / 4,039 ms | 1,173–1,179 ms server time |
| Joined reads with parallel data calls | 4,548 / 4,550 ms | 613–615 ms complete |
| Consolidated query and separate capacity notice | 2,014–2,478 / 2,245–2,788 ms | 450–513 ms server time |

The body can finish after the capacity result. Network timings for the
browser are separate from SQL execution. Warm Neon SELECT 1 round trips
ranged from 228 to 311 ms in the original read-only probe and SQL time
was 0.017–0.019 ms. In repeated direct/pooled probes, process-to-Neon
TCP establishment was 214–336 ms and the PostgreSQL SSL negotiation step
finished at 425–600 ms cumulative. Connection startup was 1,364–1,650 ms
direct and 1,444–1,716 ms pooled. The paired samples do not justify
switching to a pooled endpoint. Verify provider connection budgets and any
pooling change in Preview.

Full certificate validation supported direct TLS on the pinned development
server. Direct TLS removed the SSLRequest round trip in the probe and took
1,229–1,535 ms to reach PostgreSQL readiness. The ordinary negotiation
succeeded in three samples at 1,470–1,971 ms, with one unclassified
failure. Both validated the certificate and read-only mode. A separate
12.5-second idle probe changed checkout from 1,731 ms with a 10-second
timeout to effectively zero with a 60-second timeout. The guarded dev
runtime now uses these two changes. Production keeps its five-connection
pool and 10-second idle policy, pending actual Vercel evidence.

The final Admin and Student dashboard SQL took 3.398 and 0.422 ms
respectively on the 10,000-result loopback fixture. On Neon’s small
fixture, measured server execution was 0.164 and 0.091 ms. The large
loopback fixture used existing attempt and relation indexes. This
evidence does not suggest adding indexes or increasing the pool.

### Warm route comparison before the final student profile join

Cells are milliseconds TTFB / complete. SQL counts report query dispatches
and the longest observed sequential chain. Counts can change with
pagination, renewal, absent references or a capacity sample. Unmeasured
baseline paths are shown as an em dash.

| Route | Before Neon production build | After Neon production build | After guarded dev | After loopback | Statements / serial before → after |
| --- | ---: | ---: | ---: | ---: | ---: |
| `/` | 3 / 4 | 3 / 4 | 30 / 32 | 3 / 4 | 0/0 → 0/0 |
| `/about` | 2 / 3 | 2 / 4 | 24 / 28 | 3 / 4 | 0/0 → 0/0 |
| `/typing` | 2 / 3 | 4 / 5 | 25 / 26 | 3 / 4 | 0/0 → 0/0 |
| `/login` | 4 / 8 | 6 / 8 | 24 / 26 | 6 / 8 | 0/0 → 0/0 |
| `/admin` | 1174 / 1176 | 488 / 490 | 566 / 568 | 14 / 16 | 9/5 → 2/2 |
| `/admin/students` | 1300 / 1302 | 864 / 867 | 862 / 865 | 19 / 22 | 5/5 → 3/3 |
| `/admin/dictations` | 656 / 658 | 562 / 563 | 606 / 610 | 9 / 10 | 3/3 → 2/2 |
| `/admin/results` | 1220 / 1222 | 664 / 668 | 609 / 614 | 18 / 25 | 6/5 → 2/2 |
| `/admin/login-history` | 771 / 774 | 560 / 562 | 611 / 614 | 7 / 8 | 3/3 → 2/2 |
| `/api/auth/get-session (admin)` | 440 / 440 | 278 / 278 | 274 / 274 | 4 / 4 | 2/2 → 1/1 |
| `/student/dashboard` | 1164 / 1165 | 868 / 871 | 919 / 922 | 7 / 9 | 6/5 → 3/3 |
| `/student/typing` | 658 / 660 | 558 / 560 | 509 / 512 | 6 / 8 | 3/3 → 2/2 |
| `/student/dictations` | 1072 / 1075 | 918 / 921 | 860 / 866 | 12 / 18 | 4/4 → 3/3 |
| `/student/results` | 1137 / 1139 | 868 / 871 | 816 / 818 | 6 / 6 | 5/5 → 3/3 |
| `/student/profile` | 654 / 656 | 610 / 612 | 554 / 556 | 6 / 8 | 3/3 → 2/2 |
| `/api/auth/get-session (student)` | 448 / 448 | 308 / 308 | 280 / 280 | 4 / 4 | 2/2 → 1/1 |
| `/admin/results/:result` | — | 532 / 534 | 520 / 522 | 6 / 7 | — → 2/2 |
| `/api/admin/students/:student/devices` | — | 820 / 820 | 849 / 849 | 5 / 5 | — → 3/3 |
| `/student/results/:result` | — | 776 / 778 | 873 / 876 | 6 / 6 | — → 3/3 |
| `/student/results/dictation/:dictation` | — | 828 / 830 | 816 / 819 | 6 / 6 | — → 3/3 |
| `/student/typing (dictation)` | — | 818 / 818 | 867 / 870 | 7 / 8 | — → 3/3 |
| `/api/dictations/:dictation/study` | — | 492 / 492 | 613 / 613 | 4 / 4 | — → 2/2 |
| `/api/dictations` | — | 819 / 819 | 922 / 922 | 4 / 4 | — → 3/3 |

### Browser sign-in readiness

A warm application connection still runs nine serial driver statements
for first-time student sign-in on the guarded direct path. They include
the quota, credential lookup, Better Auth’s current-ban lookup, BEGIN,
the locked account read, the eligible registry snapshot, device write,
session write and COMMIT. A cold capacity sample adds another statement.
Vercel multi-scope quota introduces BEGIN and COMMIT around the shared
atomic debit. The save and cleanup behavior relies on these transaction
boundaries. Any further consolidation must preserve account locking, current-ban
checks and rollback guarantees.

| Mode | Admin credentials / click to usable | Student credentials / click to usable |
| --- | ---: | ---: |
| Neon production build, warm sign-in connection | 1,034 / 3,386 ms | 2,623 / 3,542 ms |
| Guarded development, warm sign-in connection | 1,091 / 4,088 ms | 2,566 / 3,672 ms |
| Loopback production build | 69 / 183 ms | 64 / 172 ms |

Credential time is the sign-in HTTP handler. Browser click-to-ready also
includes the zero-SQL 428 browser setup response, cookie processing and
the destination fetch. The measured password-work phase ran roughly
44–47 ms. The admin destination on one warm-sign-in sequence still opened
a connection. Separate intentionally cold student sequences measured
9.2–10.0 seconds click to dashboard when both sign-in and destination
incurred slow checkouts. The verification process was on the workstation
and crossed regions for SQL. Keep Vercel compute and Neon together in US
East for the authorized Preview, and measure the browser path from the
student network independently. Further tune checkout or audit scheduling
only if hosted traces attribute the remaining delay to them.

Request-scoped driver diagnostics recorded query class, dispatch and
completion, and pool wait, with no SQL parameters or result values.
The sum of round trips can exceed the wall time in parallel queries.
Serialization and rendering overlap database and browser work. These
traces establish the latency critical path, but do not isolate exact
lock and rendering durations for every route. Study and sign-in retain
bounded runtime timing headers for use in Preview.


### Final student browser navigation

The final page-render lookup selects the account, bound session and
profile status in one statement. Existing Better Auth cookie validation,
device binding, expiry, and profile eligibility remain authoritative.
Student Profile and Free Typing need one database statement.
Dashboard, catalog, Results and dictation practice normally need two.
Student APIs and transaction-time guards retain their independent checks.

This comparison runs the same Chromium sidebar sequence three times
per build from a signed-in disposable fixture. Each step waits for
its heading, typing input, or visible transcript. Values are
click-to-usable in milliseconds. Study retains its independent API
lookup and is included as a comparison.

| Student workflow | Previous Neon build | Final Neon build | Final guarded development |
| --- | ---: | ---: | ---: |
| Overview | 751 | 453 | 520 |
| Typing | 501 | 263 | 323 |
| Dictations | 830 | 530 | 544 |
| Study transcript | 824 | 823 | 1349 |
| Dictation practice | 884 | 539 | 600 |
| Results | 815 | 494 | 554 |
| Profile | 518 | 248 | 308 |
| Profile after a 12.5-second pause | 1926 | 1497 | 299 |

The production-mode workstation build keeps the short production idle
policy. Its paused navigation opened a fresh database connection.
Guarded development can reuse a connection after that pause.
These medians use three short runs and variable cross-region transport.
They are not tail percentiles.

The 140 ms delayed-loopback experiment used the same fixture and build
for the candidate route checks. It measured warm Admin Overview at
297–301 ms complete, Student Dashboard at 433–436 ms complete
before the additional profile join, and Study at 286–287 ms and two
statements. The earlier three-statement Study test took 427 ms p50 at
the same simulated delay. Student credential processing on the warm
delayed connection took about 1.35 seconds for nine statements and
browser readiness arrived at 1.88 seconds in one sample.

A delayed-loopback cold sign-in reproduced the second connection.
Counter maintenance took the connection immediately after the response.
The Dashboard request arrived while that statement was active and spent
428 ms establishing another session on the delayed proxy. The trace also
captured the audit INSERT and daily retention work under the sign-in
request context. This identifies a cause of the duplicate connection
locally. Its prevalence and cost on Vercel remain unverified. Keep
the bounded audit and maintenance behavior and measure it with a
collocated Preview before changing checkout or job scheduling.

### Bounded cleanup under backlog

Each verification below ran on isolated PostgreSQL with eight
workers performing 120 quota transactions per condition. Cleanup claimed
and removed at most 500 expired rows in one statement. The existing
`AbuseBucket_resetAt_idx` served the oldest-row selector in each test.

| Expired rows | Initial table / indexes | Concurrent cleanup batch | Quota p95 without / with cleanup | Backlog after one batch | Batch p95 across complete drain |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 1,000 | 104 / 120 KiB | 9.54 ms | 48.06 / 17.63 ms | 500 | 2.61 ms |
| 10,000 | 864 / 1,368 KiB | 6.88 ms | 15.39 / 16.29 ms | 9,500 | 3.05 ms |
| 100,000 | 7,632 / 13,576 KiB | 14.94 ms | 20.18 / 16.28 ms | 99,500 | 8.86 ms |

The oldest expiry advanced from about 48 hours to 47 hours and 52
minutes per first batch. All three drains reached zero expired rows.
SQL execution for choosing 500 rows was 0.15–0.16 ms. Physical table
allocation remains after deletion for reuse and normal vacuum.
The small quota runs show no consistent latency penalty. They do not
establish a database-wide contention limit.

Traffic may trigger one shared cleanup batch per minute. Under
continuous eligible traffic it can remove up to 30,000 expired rows
per hour. With sparse traffic it runs when service resumes.
The cleanup skips locked rows, rechecks expiry, and commits its durable
claim with the delete. A rolled-back worker can be followed by another
worker, and active counters survive. Leave the separate daily
session, audit and receipt retention unchanged. Preview should monitor
expired backlog and oldest expiry along with the storage thresholds.


### Thirty-minute restricted-role soak

The main mixed workload used a production-mode build with the
classroom quota, indexed cleanup and dashboard batching in place.
It began with 1,000 students, 250 dictations and 10,000 results.
Independent clients used 1.5–5 seconds of think time and a 30-second
idle period between stages and at the end. It exercised guest Home
and About, student navigation, saved result detail, Study, practice
submissions, sign-out and sign-in and administrator reads.
Three authorized device-limit writes on a synthetic account in a
separate process during the 100-client stage completed with HTTP 200
in 155, 21 and 21 ms.

| Concurrent clients | Requests | TTFB p50 / p95 / p99 | Complete p50 / p95 / p99 | Sampled pool p95 |
| ---: | ---: | ---: | ---: | ---: |
| 12 | 1,583 | 6.23 / 12.92 / 60.56 ms | 8.05 / 17.78 / 60.63 ms | 0.1 ms |
| 32 | 4,262 | 5.47 / 11.59 / 59.01 ms | 7.35 / 16.58 / 59.50 ms | 0.1 ms |
| 50 | 6,699 | 5.28 / 11.62 / 59.02 ms | 7.19 / 16.80 / 59.06 ms | 0.1 ms |
| 100 | 13,368 | 4.96 / 11.34 / 58.99 ms | 6.74 / 16.62 / 59.08 ms | 0.1 ms |

All 25,912 operations returned expected status codes. The main process
sampled every 30 seconds. In the highest-concurrency stage RSS ranged
from 364 to 394 MiB, heap used 94–128 MiB, heap allocated 152–184 MiB,
and external memory 11–26 MiB. The busiest 30-second sample in that
stage used 6.3 CPU seconds. It observed up to 76 garbage collection
events and 111 ms of collection time per sample, and at most five
active resources. The final idle sample was approximately 368 MiB RSS
and 102 MiB heap used. Memory fluctuated inside a bounded range during
the high stage. A single 30-minute run does not establish long-term
leak freedom.

PostgreSQL samples observed a peak of three runtime connections and
zero lock waits. Counter rows peaked at 762 including the preceding
classroom workload, and expired rows peaked at 714. The final idle
sample showed 344 counters and 150 expired. Traffic-driven cleanup
can resume when traffic returns. This was a read-heavy real-time workload
with periodic writes, so the sample does not establish database capacity
for a sustained credential flood.

The later standalone cache fix and student profile join each passed
the full suite. The canonical final build also passed two additional
1,000-request runs with 100 independent clients and the restricted
role. The faster 250–1000 ms think times and fresh app process produced
aggregate p95 of 283 ms and 174 ms. Splitting the repeat by round showed
395 ms p95 across the first two rounds and 34 ms afterward. This
startup effect explains why those aggregate tails differ from the
already-active 30-minute run. The final code did not repeat the full
30-minute soak after those two narrow changes. Its loopback sign-out
sample took 11 ms with one checkout.

## Authenticated Home restoration hotfix

Baseline was the content of main at `cf556324ab87237cf71e7de273274dabeeb71ac4`.
GitHub reported a successful Vercel deploy for that revision. The live
public domain responded from Vercel. Its active alias SHA and the reported
authenticated 10–15 second incident still need hosted verification.

Chromium production builds used the same synthetic accounts and local
PostgreSQL fixture. A TCP relay added about 130 ms to each database round
trip. Ready meant the final workspace heading and sidebar were visible
after document parsing and two rendering frames. The 15 warm samples per
role and route give a directional p50 and a p95 near the largest sample.

| Existing session, 130 ms DB RTT | Before p50 / p95 | After p50 / p95 |
| --- | ---: | ---: |
| Admin through Home | 483 / 541 ms | 350 / 397 ms |
| Student through Home | 483 / 518 ms | 350 / 367 ms |
| Direct Admin Overview | 349 / 351 ms | 350 / 366 ms |
| Direct Student Dashboard | 333 / 350 ms | 350 / 367 ms |

One idle-pool sample per role after 11 seconds of inactivity yielded Admin
927 → 745 ms and Student 907 → 771 ms. Home redirect TTFB fell from
559 → 3 ms and 547 → 4 ms. The cold connection moved to the destination,
where PostgreSQL checkout was about 400 ms and two serial queries took
about 133–134 ms each. Warm Home restoration with a role preference removes
one of the three serial queries. The preference selects a redirect only.
The dashboard still authorizes the session, role and device in the database.
The first visit from an existing browser that lacks the preference uses
the authoritative Home entry before setting the preference at the workspace.

A separate read-only probe of the guarded disposable Neon endpoint used
three fresh connections per TLS negotiation mode. Standard TLS negotiation
took 1,841–2,103 ms to connect and direct TLS took 1,237–1,332 ms. The
18 driver round trips for a trivial query were 213–312 ms while PostgreSQL
reported 0.017–0.084 ms of execution. This was measured from the workstation
and includes client-to-database network cost, unlike a same-region hosted
invocation. It did not use production credentials or student data.

Fresh app processes on the same 130 ms fixture reached a hydrated, actionable
sidebar in 906 ms (Admin from Home), 914 ms (direct Admin), 892 ms (Student
from Home), and 917 ms (direct Student). These are individual samples
after an independent static readiness probe, with process launch timing
excluded. The local diagnostic Server-Timing recorded zero statements
on the role-based redirect and two statements on each dashboard. The first
dashboard checkout took 399–400 ms and its two statements took 265–267 ms.

The loopback Chromium mobile workflow reached typing readiness in 406 ms
after opening the picker and searching. An evaluated long dictation and its
version-2 worker review were usable 110 ms after clicking Finish, and the
saved comparison reached its own worker-ready marker in 95 ms. Switching between prepared Custom
passages at the five-item limit took 51 ms. These are individual samples.
