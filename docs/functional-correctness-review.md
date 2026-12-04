# Functional correctness review

Earlier alignment tests emphasized full passages and ordinary edits. Those examples cannot reliably distinguish a positional partial alignment from a global search that rewards words at the far end of a long reference. Independent oracle checks detected both a deliberate restoration of global token alignment and a separate fault charging the untouched tail to attempted accuracy.

The preflight-pinned database contained zero dictations beginning with the reported prefix. The authorized recovery-copy runbook requires operator-supplied access, and a separate authorized recovery connection was unavailable. Tests use the reported opening and sentence with a synthetic continuation. The exact production text is outside the reproduced evidence.

## Requirement-to-test matrix

| Area | Actual check and expected outcome | Evidence |
| --- | --- | --- |
| Guest, public navigation and login | Home and About render guest state, guest input is actionable, and sign-in routes to the correct role. | Responsive page sweep, Chromium/Firefox playback, authenticated HTTP suite |
| Session restore and logout | Home lands in the registered role. Logging out reaches usable login after revocation. | Neon Chromium timings, cross-engine playback and session HTTP tests |
| Free practice | First key lands once, caret and timing remain stable through edits, focus, rotation and restart. | Chromium timer, focus, long typing and mobile cases |
| Custom practice | Prepared text survives cancelled navigation and mode changes. Selection, editing, reorder, blind preview and Next Passage retain draft protection. | Chromium Custom and queue regression, local-only storage contracts |
| Dictation picker and Library | Search returns published metadata, selection keeps ID, title and ticket aligned, and blind practice lacks reference text. | Chromium catalog regression and Firefox playback with a matching draft excluded |
| Scoring | Check exact matches, unrelated openings, repeated distant words, partial prefixes, middle skips, extras, substitutions, case, apostrophes, hyphens and long passages. | Independent positions/counts in unit tests, versioned worker parity and deliberate fault checks |
| Dictation evaluation | Early Finish leaves the exact editable draft. A lost response after an authoritative 200 recovers the same attempt using the same submission. | New Chromium coverage and deliberate lost-response playback in Chromium and Firefox |
| Immediate and saved results | Exact typed spaces survive review. Stored result uses its scoring version and immutable reference. Saved view signals comparison-ready. | Chromium result checks, HTTP snapshot/replay checks and scoring tests |
| Student Profile and history | Real account info displays and usable Back/Forward works. No invalid term/description grouping after fix. | Chromium/Firefox playback and focused axe rerun |
| Five admin routes | Overview, Students, Dictations, Results and Login history render at the requested widths. Filters and actions work with keyboard in representative states. | 35 responsive admin observations, Neon navigation and Chromium filter/action case |
| Admin data changes | Authorized student/dictation operations respect revision, session and data guards. Concurrent, deleted and stale operations retain their transactional behavior. | HTTP and PostgreSQL cases and restricted-role playback |
| Draft and session recovery | Cancelled navigation, cross-tab sign-in, expired session and obsolete revision leave data available to copy or continue. | Existing Chromium integrated history and session cases |
| All transient/error permutations | Representative retry, timeout, stale, cancelled and ambiguous modes were exercised. Exhaustive admin form combinations, physical iOS/real Safari and screen-reader use remain unverified. | Scope limit of the current matrix |

## Confirmed findings

- **High, premature submit.** The client previously froze the draft and offered retry even when the exact same immutable payload would fail minimum time or character validation. Shared validation now keeps the editor active, and the API independently enforces the rules.
- **High, evaluation latency.** Student API eligibility now travels with the existing authorized session lookup. Avoided result reads preserve serialized mutations, replays and immutable references.
- **Serious accessibility, Profile.** Axe found one invalid definition list and four incorrectly grouped term or description nodes. The terms and descriptions now sit directly in their grouping element, preserving the visible rows. The focused rerun passed.

[Scoring cases](../tests/dictation-scoring.test.mjs) · [Early validation](../tests/dictation-submission-validation.test.mjs) · [Worker parity](../tests/typing-worker.test.mjs) · [Chromium scenarios](../tests/typing-ui-browser.test.mjs)
