# Stabilization regression test report

## Stabilization baseline gates

| Gate | Result |
| --- | --- |
| TypeScript and ESLint | Passed |
| Frozen install, Prisma generation and production build | Passed |
| Prerender manifest | Home ISR 60 seconds. About and legacy Typing static. Sign in and protected routes dynamic. |
| Offline tests | 207 passed, 19 environment-gated skips |
| PostgreSQL | 3 passed, including the legacy upgrade fixture |
| Authenticated HTTP | 4 passed |
| Chromium smoke | 4 passed |
| Extended Chromium | 11 passed with 3× CPU and 80 ms network latency |
| Restricted capacity | 1 passed |
| Migration status, drift and integrity | Passed on the fresh local database, restored verification clone and pinned disposable clone as applicable |
| Dependency audit | Zero advisories |
| Secret scan and Git whitespace | Passed |

The 19 offline skips are the 3 PostgreSQL, 4 authenticated HTTP, 11
Chromium and 1 capacity tests. All ran in their respective suites.
Chromium smoke is a focused subset of the extended suite. The legacy
fixture was inserted after a normal initial Prisma migration, followed
by the remaining migrations.

## Load and fault checks

The loopback service processed 1,440 page requests across 30 variants and
840 mixed requests across 42 variants on each representative database,
with zero unexpected statuses. The 500-student data had 500 dictations
and 5,000 synthetic saved rows. The 1,000-student data had 250 dictations
and 10,000 saved rows. Peak worker concurrency was 12. Twenty account
switch cycles passed for each dataset.

| Dataset and request group | TTFB p50 / p95 / p99 ms | Total p50 / p95 / p99 ms |
| --- | ---: | ---: |
| 500 students, pages | 15.32 / 34.15 / 65.12 | 35.69 / 102.32 / 131.75 |
| 500 students, mixed | 13.81 / 26.16 / 35.42 | 26.50 / 100.03 / 110.41 |
| 1,000 students, pages | 18.66 / 42.87 / 58.78 | 38.31 / 106.07 / 138.72 |
| 1,000 students, mixed | 14.14 / 28.11 / 36.02 | 26.44 / 99.99 / 113.86 |

All four same-address classroom batches passed at both scales. One
hundred students yielded 100 HTTP 200 responses. On the 1,000-student
fixture that cohort had p50 148.34 ms, p95 250.36 ms and p99 265.30 ms.
A distributed attack simulation against one account produced 20 HTTP
401s then 429. Varying ordinary forwarded headers and email at one
platform source produced 24 HTTP 401s then 429.

The browser exercised superseded search, failed deletion and reconfirmation,
filter history, unsaved typing departure, cross-tab sign-in, session
recovery feedback, transcript loading, device policy changes and
keyboard popover behavior. Fifty-four admin and 52 student transitions
and 30 dictation departure cycles succeeded. A separate fault test canceled
12 study requests, verified database-outage 503 and recovery 200,
confirmed an aborted submission retry with one saved result, rejected an
in-flight revoked submission with 403, and observed one successful device
policy change among eight competing updates. Two simultaneous first sign-ins
in the same Chromium profile left one device and one session.

## Page and viewport coverage

Chromium captured 70 full-route screenshots over 390, 768, 1366, 1920 and
3840 px viewports with zero horizontal overflow. Routes included Home,
About, Sign in, all five student sidebar sections, all five admin sections
and Admin result detail. Additional browser coverage included permanent
and per-dictation student results, practice workspace, legacy typing
redirect, device management and narrow dialog controls. The extended suite
checked theme persistence, contrast, keyboard focus, first-key capture,
caret, scoring colors and mobile orientation.

Phone and desktop emulation use Chromium. Firefox, WebKit, real mobile
assistive technology and browser-history paths without cancelable navigation
require follow-up. The current draft guard handles cancelable traversals and
document unload warnings. A browser can suppress native warnings. The
remaining manual decision is whether to add account-scoped draft recovery
for those cases. Hosted testing also needs sustained production-like
network and heap capture.

## Post-stabilization independent gate

The extra PostgreSQL test makes 20 environment-gated cases out of 227.
All dedicated runs passed with zero skips: 4 PostgreSQL, 4 authorized HTTP,
11 extended Chromium (including the 4-case smoke subset), and 1 restricted
capacity test. The offline run passed 207 and gated the 20 dedicated cases.
TypeScript, ESLint, production build, dependency audit, secret scan, migration
status, drift and integrity checks also passed. Tests use isolated loopback data, including a synthetic legacy fixture
and a database whose restricted app role differs from its migration owner.

Independent Playwright checks ran in Chromium 158, Firefox 159 and WebKit
27.2. Each covered Home, About, legacy redirect, student enrollment,
workspace navigation, study dialog, saved result rendered from the
fixture, administrator routes, mobile width, first character, guarded
departure and cross-tab logout. Each also exercised explicit second
submit with Web Locks removed, a cleared first-setup cookie, and an
authenticated HTTPS password change that preserved the browser registration
while clearing the session. The browser binaries and temporary libraries
were installed outside the workspace and system settings were untouched.
Full end-to-end feature coverage beyond these focused checks is provided
by Chromium. Mobile Safari, physical device background termination,
YouTube playback/fullscreen and live assistive technology still need
representative device testing.

### NAV-02 and draft recovery verdict

With interception disabled, a same-document history back/forward sequence
lost the test draft in all three engines. A forced dirty-tab close also
lost the text. Chromium preserved the exact draft when the native refresh
warning was canceled. Killing the temporary Chromium process and
relaunching its profile did not recover the draft. The existing confirmation preserved the input on ordinary
canceled navigation and the cross-tab logout notice preserved the current
draft in the open document. A process death or mobile memory eviction
cannot be depended on to run an unload callback.

Keep the current guards. Do not add plain localStorage or sessionStorage
recovery for protected input on shared computers. The current release keeps drafts in memory and accepts that
unsaved text can be lost if the browser cannot ask first. A future opt-in
enhancement could prototype a bounded, server-authorized checkpoint
encrypted at rest, bound to the account, exact session and editor nonce.
Persist typed text only, using an inactivity debounce and a periodic
checkpoint. Exclude restricted reference text, assessment tickets and
elapsed clocks. Erase on explicit discard or logout, reject after
revocation and expire automatically. Allow the user to copy or reopen
checkpoints as untimed practice, never resume them as scored attempts.
Test overwrites, browser process death, offline and out-of-order writes,
same-browser account switching, revocation, expiration and deletion
before enabling the feature. Abrupt offline termination may lose
keystrokes after the last acknowledged checkpoint.


## Final focused gate

The offline run passed 207 of 229 cases and gated 22. Dedicated runs passed
all six PostgreSQL cases, four authenticated HTTP cases, eleven extended
Chromium cases (including four smoke cases), and one restricted capacity
case. TypeScript, ESLint, production build, migration status and schema drift
checks passed. The dashboard legacy test now exercises the production query
against the pre-migration fixture and confirms a different profile sees no
results. Home prerenders with 60-second ISR. About and the legacy Typing
redirect remain static. Physical devices and real Safari were outside this gate.

The protected input stays in the live page only. Cancelable departure keeps
the exact text and attempt state. Session expiry and temporary unavailability
retain the draft in the current document. Confirmation explicitly discards it.
Cross-account session changes can preserve a copy in the previous guarded
document without making it available to the new account or submitting it.
Forced tab closure, process failure and noncancelable history can lose it.
The preceding recovery design is a future opt-in untimed-practice feature.


The final focused header and workspace runs passed in Chromium 158,
Firefox 159 and WebKit 27.2 at 390 × 844. They exercised guest
hydration without a session request, an actual CSP frame block, the
Permissions-Policy header, first character capture, exact draft text
after a cancelled departure, explicit discard and role redirects.
The Firefox cache regression used the same browser profile before and
after sign-in and returned to Student Dashboard without reload.
The headless engine results leave physical devices, real Safari and
assistive technology to separate verification.

Tests on the final student projection explicitly changed a synthetic
profile to inactive while its session remained present. Both public
entry and the private page denied access, as did the student API.
The 4-, 12- and 24-hour session renewal checks, locked-session
revocation, ownership, device limits, signed tickets and saved-result
behavior passed through the existing dedicated suites. The canonical
production build and all three prerender manifest checks passed.
The restricted runtime cannot create schema objects, read the
migration ledger or update immutable references. All 11 migrations
were current and Prisma reported no drift. Dependency audit found
zero advisories.
