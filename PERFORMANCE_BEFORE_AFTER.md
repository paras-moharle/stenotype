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
