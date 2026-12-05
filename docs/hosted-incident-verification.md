# Hosted production incident verification

**Status: blocked at isolated Preview.** The live deployment metadata, historical request logs and a small public-page comparison were collected read-only. New authenticated hosted tests require an explicitly authorized candidate Preview with verified isolation. No deployment or hosted data mutation occurred.

## Required environment

Use the approved isolated Preview procedure in the database rollout runbook. Pin the final candidate revision, use Vercel function region `iad1` to match observed production, and record the ingress region for each run. Use a separate disposable database, matching its region and connection strategy to production, separate auth secrets and origins, synthetic students and admins, deployment protection and restricted runtime credentials. Use the migration owner for migrations only. Enable `STENO_INCIDENT_TIMING=1` only on the Preview during capture. [Database rollout and isolated Preview procedure](../DATABASE_ROLLOUT.md#exact-isolated-preview-procedure-for-a-later-authorized-deployment)

## Capture and correlate

1. In a clean Chromium profile disable extensions and collect DevTools HAR, Performance traces and a default Chromium NetLog without raw bytes or credentials. Repeat in clean Firefox and on a second network. Record connection reuse, DNS, TCP/TLS, stream readiness, browser queueing, request send, response start and finish. Keep raw authenticated captures private and export only durations, route templates, deployment revision and request IDs. Do not collect cookies, response or request bodies, query payloads or private transcripts into the report.
2. Capture existing valid sessions for both roles. Open Home in a new tab after idle, verify the complete 307 or internal route chain, then measure direct dashboard and warm repeats. Separately label cold browser, cold function and newly acquired DB connection. Use provider logs and driver timing to support the labels. Sample direct and Home return on the previous release too where it can be reproduced in the same isolated environment.
3. Compare the provider request start with browser request start using UTC timestamps and `x-vercel-id`. For Home and Dashboard, use `x-steno-workspace-trace` to join the proxy and the session and dashboard app phases. Use browser navigation events to match the Home and Dashboard requests across the redirect. For sign-out compare `x-request-id` and browser `stenotype:logout` with `Logout entered` and `Logout finished`. Compare request, runtime and invocation durations where available with application, database checkout, statement count and driver timing. Record response download and time from the last relevant response to a usable control. Designate unavailable timings explicitly.
4. Repeat cold and warm sign-in, every admin and student sidebar destination, individual comparison and device pages, Study, dictation save, administrator mutations, and logout. Verify the heading and enabled controls, real authorized data or saved results, and correct signed-in or signed-out destination before recording readiness. For logout with an active draft, readiness means the authoritative outcome and exact copyable text are visible. Inject lost response, failed network, cross-tab sign-in, refresh and repeated clicks only on disposable Preview fixtures. Inspect HTTP status, draft retention and session revocation independently.
5. Use at least 5 independently labeled cold samples per high-priority workflow and 20 warm samples per reported workflow where practical. Report sample counts, p50, p95, maximum and failures for HTTP, TTFB, blocked time and click-to-usable, with application time and SQL/checkout alongside. Preserve failed requests in the failure denominator, and report censored and absent measurements separately. Avoid load against production.

| Gate | Goal | Status |
| --- | --- | --- |
| Warm sign-in | Click to usable workspace under 2 seconds | Preview pending |
| Warm protected navigation | Click to usable under 800 ms, including real role-specific content | Preview pending |
| Authenticated restore | Home redirect and direct Dashboard cold and warm, with no unexplained 10–20 second stalls | Production incident open |
| Warm logout | Under 1 second, with authoritative revoke and recoverable lost/slow responses | Local recovery tested separately. Preview pending |
| Browser and connection comparison | Clean Chromium and Firefox on at least two networks, including slow static resource breakdown | Guest-only same-network sample completed. Authenticated comparison pending |

Do not promote on the basis of local timings or isolated best-case requests.
