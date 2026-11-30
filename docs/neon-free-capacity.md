# Neon Free operating limits and projections

Neon's current Free limits are 1 GB of PostgreSQL storage and 100
CU-hours per project per month, 5 GB of public transfer per project
per month, and 10 branches per project. Organization-wide PostgreSQL
storage is capped at 20 GB. Free computes suspend after 5 idle minutes.
Compute and transfer exhaustion can suspend service until the next
billing period. Storage exhaustion can reject writes. StenoType has
no path to change the plan. [Neon plan limits](https://neon.com/docs/introduction/plans)

## What is measured

The owner reported PostgreSQL 18.7 and a migration size change from
8,768 to 8,856 KiB. The 28 KiB compressed backup does not estimate online
storage. At 2,000 attempts with 309-byte mean typed text and a 276-byte
shared reference, the copied-reference layout used 1,761,280 bytes and
the shared-reference layout 1,400,832 bytes, saving 360,448 bytes
(20.47%). A unique short passage per attempt may increase overhead.
Known snapshots share the exact text. Unknown legacy references remain
unknown. Three small-clone SQL plans executed at 0.113, 0.055 and 0.039 ms
for admin recent, student history and published catalog respectively.

These measurements do not include connection, cold-start, application
or network latency. No representative production workload, compute bill
or egress was measured. Neon project accounting covers branch and
history usage beyond the SQL database-size signal. Treat the planning
model below as a conservative starting point and revisit after the first
full month. Watch the Console at least weekly and before cutover
without adding polling from the application. Use approximately 80
CU-hours and 4 GB public egress as operating alerts, with room for
backups and verification. A sustained open activity window can exhaust
compute despite excellent SQL execution times. Review bulk history
reads and backups if transfer grows. No upgrade is automated.

## Planning model

Each student retains one result per practiced dictation. Repeating a
practice replaces that row. Free and custom practice remain local.

The table shows result storage alone at full participation, based on
approximately **2.65 KB per retained row** in an earlier isolated
fixture. Multiply by the fraction of pairs practiced for a lower
occupancy projection. Units are decimal MB.

A separate local fixture with 1,000 registered students, 500 dictations and
12,000 saved results measured 18.8 MB for the result table and its indexes
(about 1.57 KB per row) at a mean typed text length of 1,085 bytes. Its
transcript-like text is synthetic and compressible. The table below keeps
the higher planning allowance. At 50% participation, 1,000 students and
300 dictations would retain 150,000 rows, or roughly 398 MB at that allowance,
before references, history and write churn.

| Students | 100 dictations | 200 dictations | 300 dictations | 500 dictations |
| ---: | ---: | ---: | ---: | ---: |
| 50 | 13 | 27 | 40 | 66 |
| 100 | 27 | 53 | 80 | 133 |
| 250 | 66 | 133 | 199 | 331 |
| 500 | 133 | 265 | 398 | 663 |
| 1,000 | 265 | 530 | 795 | 1,325 |

The projections exclude account and login data, shared transcript
revisions, creation receipts, dead tuples, free space inside relations,
verification branches and provider restore history. Typed text at the
high end of supported lengths can increase the mean per row. At 1,000
students and 300 dictations, full participation would already use
roughly 795 MB for results alone. The default database write guard
restricts storage growth at 80% of its 1 GB budget.

Repeated replacement still causes physical writes. Normal autovacuum
lets PostgreSQL reuse space. A result deletion removes the live record,
and its ticket cutoff uses one small temporary row per affected pair.
Deletion does not immediately reclaim space in provider snapshots or
backup copies.

At 0.25 CU, 100 CU-hours covers roughly 400 awake hours per month,
including the idle tail. Project usage includes all branches. Check
storage, compute and transfer in the Neon Console weekly and during
onboarding. Review at 70% before adding more cohorts. Avoid monitoring
polls that keep compute awake.

## Growth policy and controls

- The application samples PostgreSQL storage on demand, caches it per
  instance for five minutes by default, and takes the higher of that
  percentage and the optional manually supplied Neon project percentage.
  On cold instances more than one sample can occur. This is an advisory
  headroom guard with concurrent overshoot, not a hard storage quota.
  Check Neon Console separately and keep the configured SQL budget
  conservative when other branches or migration copies are active.
- **50%** displays a warning on the admin overview. **70%** asks for urgent
  review. **80%** pauses new stored attempts, new dictations, transcript
  edits, new accounts and optional login audit inserts. Existing attempt
  replay, sign-in, sign-out, views, revocation and operational maintenance
  remain available subject to remaining provider resources. An unsaved
  result returns HTTP 503 and the typing client retains the text for
  retry in the current tab. There is no writing retry on a background
  schedule and no paid upgrade path.
- Ordinary traffic schedules maintenance after the response. The
  per-process throttle, durable database gate and advisory transaction lock
  coordinate a daily default. Each batch prunes at most 1,000 expired login
  events and up to 100 each of expired sessions, quota buckets, temporary
  non-application verification rows and result deletion cutoffs. There is
  no scheduled wake-up. Session reads, logout and local practice continue
  without a shared quota write.
- Login audit retention defaults to **30 days** for students and detached
  records and **90 days** for events linked to a current administrator
  account. Permanent account deletion removes its linked events. Login
  auditing is best effort and capacity-gated.
- **One result per pair** is retained until replaced or explicitly deleted.
  An administrator can delete an individual result. Its cutoff blocks old
  tickets for eight hours, and the cleanup batch removes the expired marker.
  See [saved results and maintenance](single-saved-result.md) for lifecycle,
  overrides and release ordering.
- **Legacy archive and official references remain retained**. The
  archive may contain typed text. Choose explicit operator-access and
  retention rules. No automatic deletion or compaction runs. Ordinary
  row deletion can leave space reusable within PostgreSQL without
  immediately shrinking provider usage. Avoid routine full rewrites
  because they require headroom and locks.

## Access path review

- Server-rendered student pages share request-cached identity and active
  profile resolution. Browser API calls still authorize separately.
  Cookie caching remains disabled so session revocation takes effect.
- Attempt submission does a scoped replay read, capacity gate when the
  sample is stale, cross-instance quota update, narrow reference lookup,
  and a transaction to insert the shared reference if absent and write
  the score. Matching retries replay the saved result, including the original
  transcript. A conflicting payload or superseded ticket is rejected. Review this cost under actual concurrency
  before trading transaction integrity for fewer operations.
- Admin dictation listings omit transcripts. The student catalog keeps
  only metadata. History pages select bounded numeric fields and use
  existing student recency and dictation lookup indexes. Global result
  order, published catalog order, and filters need measured plans before
  adding or dropping indexes. Elapsed time, final typed text and saved
  score remain for reproducibility. No intermediate input state is
  written.
- Retain the five-connection per-instance pool and use the pooled Neon
  endpoint for serverless runtime if measured connections require it.
  Use the direct endpoint for migrations and backups. Keep app and DB
  regions aligned. No capacity polling, background connection, or
  keepalive is added. Use the Console to track **project** CU-hours and
  egress and to spot query activity preventing suspend.
