# Stabilization security verification

## Sign-in budgets at the stabilization baseline and browser identity

The direct Vercel path uses the platform client-address header. The public
route applies a shared allowance of 160 requests per address per five
minutes, 20 per normalized account per five minutes, and a block after 24
incorrect-credential responses for one address within five minutes.
Better Auth retains a process-local allowance of 120 per ten seconds.
Ordinary forwarded-address headers are ignored in the local simulation.
Identical responses for setup and quota checks cover known and unknown
account identifiers. The address rule requires a valid platform header in
the Vercel runtime. Actual upstream overwrite and CDN behavior remain
Preview checks. [Vercel request headers](https://vercel.com/docs/headers/request-headers)

The incorrect-credential budget counts completed failures. Concurrent
requests already admitted are bounded by the total address and account
allowances. A distributed campaign spanning distinct addresses and accounts
still benefits from upstream abuse controls. Setup responses allocate a browser
cookie with no account lookup, device row or session. Browsers with Web
Locks coordinate initial sign-ins and cookie-writing requests across tabs.
Use HTTPS or localhost for the supported first-time automatic retry.
The cookie remains a bearer credential for a browser profile.

HTTP checks covered a device-only guest request, expired or wrong session
tokens, device mismatch, two finite slots, 1–10 editable policy, Unlimited,
reset/removal, failed enrollment rollback, and preserved active session on
rejected registration. User-agent metadata updates browser/OS display
labels only. First setup requires a 428 cookie response and the locked retry
does not reuse a stale response across accounts.

## Write ordering and access policy

Administrator operations retain request admission, same-origin checks,
and target-specific validation. The transaction locks the acting session
after target operations. If revocation commits first, all target writes
and audit entries roll back. If the write wins the session lock it commits
before the invalidation. The session-revocation endpoint checks the actor
under ordered account locks before deleting the target session, including
when the administrator explicitly revokes their own session.

The local HTTP suite exercised role separation, direct management endpoint
blocking, cross-origin rejection, signed-ticket integrity, cross-student
ticket rejection, publication changes, historical reference pinning,
result replacement/replay and deletion cutoffs. The fault test verified
student logout while a submission was queued, returning 403 with the
previous saved result intact. Repository history secret scan and dependency
audit passed. Full edge-cache isolation, production forwarded headers,
TLS cookie behavior and end-to-end rollback across deployed revisions
remain hosted checks. CSP remains in report-only mode.

## Independent post-stabilization findings

Two consecutive batches of 100 different valid logins at the same test
address across two application processes yielded 100 successes, then
60 successes and 40 HTTP 429 responses. The first batch and second batch
shared the five-minute PostgreSQL window. Shifting clients between the
two processes did not reset it. After 24 completed wrong-password
responses, 12 corrected credentials at that address were also throttled.
Forty-eight overlapping wrong-password requests could all be admitted
before enough failures completed. The absolute admission and per-account
caps still apply. Thirty cookie-setup requests returned 428 and created
zero device records.

The correction prevents an already capped account from consuming more
shared allowance once its cap is observable. It keeps the 160 address,
20 account, 24 completed failure and Better Auth 120/10-second limits.
Concurrent account admissions can still spend the address allowance
before their account charge loses a race. A noisy shared address can
still deny service to classmates. Pause or stagger first-time classroom
batches where the tested sustained group exceeds 160 in five minutes.
If 200 within one window is mandatory, agree on a separately bounded
classroom admission design and measure its failure and backend budget
on Preview. A known browser cookie alone cannot waive credential checks
or act as an institutional trust signal.

The independent HTTP tests checked the stale-tab conflict without a cookie
clear or a password change. The separate-runtime rehearsal also confirmed
that an old-style unbound student session is denied by the current app.
This establishes browser-cookie binding. A valid copied cookie pair is
still a bearer credential until expiry or revocation. User-agent-derived
labels are descriptive and carry no authentication authority.

## CSP and browser isolation

Chromium, Firefox and WebKit observed no violation in the sampled guest
flow with the current report-only policy. A controlled enforcement trial
with `script-src 'self'` blocked inline scripts and prevented the typing
root from hydrating in every engine. A nonce policy needs dynamic rendering
in the current Next.js design. Inline HTML includes the theme bootstrap
and Next.js Flight data, so hashing the theme script alone is insufficient.
CSP remains **report-only**. Evaluate an enforcing non-script subset
separately, retain report-only script telemetry and test build-specific
hashes or nonce-based dynamic routes before a broader policy. Preserve
guest ISR when choosing that approach.
[Next.js CSP guide](https://nextjs.org/docs/app/guides/content-security-policy)

The app opens YouTube through external links. It does not ship an embedded
player or control its permissions or fullscreen experience. SAMEORIGIN
frame protection, nosniff, strict-origin-when-cross-origin and the current
HSTS header remain configured. There is no Permissions-Policy header in
the candidate. Accepted HTTPS cookies in the three-engine loopback trial
had the expected Secure, HttpOnly, SameSite and path attributes. This
local result uses a test certificate and does not verify Vercel TLS or CDN
behavior. Raw session-token JSON is removed from the permitted auth routes.
Preview must verify private HTML, RSC, cookies and recovery across real
accounts and edge caches.

The shared limiter stores expired counters until operational maintenance
removes them. Each maintenance pass deletes at most 100 counters and the
default shared claim is daily. Sustained creation of more distinct buckets
than the cleanup rate can grow the backlog. Track expired-row count and
oldest expiry on the isolated Preview and size a bounded maintenance cadence
before assuming the default suits an institutional rollout.


## Final classroom admission policy

Vercel admission debits the normalized account (20), account plus address
(4) and address (320) in a five-minute window. Each verification consumes
its allowance before the password check. The PostgreSQL transaction makes
all three updates or rolls all three back. Keys are acquired in a stable order
and are HMAC digests. A capped pair cannot consume a classmate’s address
allowance. Known accounts with wrong passwords and unknown accounts both
receive the same 401 body and run Better Auth’s password-work path. A browser
cookie never increases an allowance or bypasses verification.

The address-wide 24-completed-failures switch is retired. It allowed a noisy
individual to stop every classmate and lagged concurrent bad guesses. The
process/address backstop is 240 requests per ten seconds. Each runtime admits
at most 128 simultaneous sign-in requests to the quota and credential path.
Shared limits apply across runtimes. Local platforms without a trusted
address use the shared account quota and process-local backstop. Vercel mode
requires a single valid platform address. Quota rejections send a conservative
five-minute Retry-After and transient process saturation sends one second.
Cookie setup returns 428 before allocating a registry row or doing SQL work.

An isolated two-process workload admitted 100 simultaneous valid credentials
on one worker, 40 legitimate wrong-password responses and the next 100 valid
credentials from the same address in one five-minute window. A contested
account/address pair admitted four requests and rejected eight. A classmate
could still sign in. An additional 50-account spray remained in the aggregate
address budget and a user corrected their password afterward. The integration
suite verified address and account exhaustion roll back other quota debits.

A source rotating both account identifiers and addresses still spreads its
work. Each source can exhaust its own shared allowance, and a classroom can
reach the process burst or aggregate ceiling during sustained abuse. The
absolute concurrent bound is per runtime. The measured throughput is on
loopback and supplies no hosted capacity promise. Verify trusted address
provenance and measure a limited classroom cohort on protected Preview.

## Final browser header policy

The enforcement policy blocks plugin objects, frames loaded by the app,
third-party form submissions and third-party document bases. It retains
same-origin embedding protection. Geolocation, camera, microphone, payment
and USB are declined through Permissions-Policy where the browser implements
those directives. Clipboard use stays available for practice. YouTube links
open an external page. Script and resource restrictions remain in the
report-only header, with no default-src fallback in enforcement. A script
injection would still rely on the application’s escaping and other safeguards.
Enforcement of a strict script policy remains a separate change with a static
build and hydration compatibility gate.


## Standalone browser cache regression

Firefox reused guest Home after login with zero network transfer.
An HTTP client using the very same signed session received the student
redirect. The standalone Next response previously forwarded its long
stale-while-revalidate lifetime to the browser. Next regenerates the
App Router Vary header, so the attempted cookie variation was
discarded. The verified correction requires browser revalidation of
Home, About and the Typing redirect on standalone servers. The build
manifest still records Home at 60-second ISR and the other routes as
static. Keep Vercel’s ISR response processing and verify its actual
headers and isolation on Preview.
[Vercel browser cache header behavior](https://vercel.com/docs/caching/cache-control-headers)
