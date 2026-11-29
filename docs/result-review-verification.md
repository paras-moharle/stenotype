# Result review and release verification

The reference comparison lives below the score table. Free and custom
practice display reached text first. A collapsed disclosure gives the
remaining token count and the muted suffix. The score table still counts
all omitted words and punctuation in Missed, including that suffix.
The disclosure does not start a run or contact the server.

The display uses the same start-anchored token alignment as the score.
An equal or substituted reference token establishes reach. Earlier
deletions are missed, while trailing deletions are not reached. The existing
rule treats final punctuation as missed when the last reference word was
reached. Inserted tokens are separately identified as extra and cannot
extend the reached boundary. The presentation does not infer reach from
the length of the typed string. A partially typed or ambiguous word uses
the existing whole-token substitution rather than guessing which of its
letters were intended. Repeated words and entirely incorrect input follow
the deterministic alignment, and the result cannot establish the typist's
intent. An empty attempt has no reached reference.

Dictation comparisons show the complete authorized transcript, including
trailing omissions, in one keyboard-focusable reading area. A historical
result uses the same comparison and its saved reference. The result
table, scoring formulas, worker and server persistence were kept.

Custom practice currently has an elapsed clock and no selectable time
limit. Its input is sanitized and validated against the same minimum
and maximum before application, and its results stay local. The offline
suite covers empty input, normalization, length rejection, exact scoring
at the supported maximum and persistence gating. Real browser acceptance
of login, opening and cancelling the editor, long custom completion and
cross-mode switching remains pending disposable credentials.
Dictation discovery, playback, auth lifecycle, persistence, historical
ownership and admin editing still require authenticated acceptance.
No live player was exercised in this pass.

## Test inventory

The preceding 205-to-196 pass-count drop equals the replacement of 14
passage cases with five consolidated cases. The worktree's pre-overhaul
offline log also contains the two cases for Full-to-30 restoration and
avoiding the displayed text that were absent from HEAD's 12-test file.
There was no change in the test discovery command. The new gated 60-second
browser case explains the skip count rising from 12 to 13.

The five consolidated checks cover bank/category validity, typeability,
sanitizer stability, deterministic seeding, invalid seed, repeat avoidance
and full/short restoration. They add metadata, lexical similarity, timer
eligibility, storage failures and 3,000 balanced Mixed selections. The old
50–100-word restriction and targetWords filter and invalid-target API tests
were retired because those contracts were replaced by the length-aware
architecture. This review adds three reference-presentation unit cases,
one custom maximum-length case and one browser review regression.

## Remaining manual acceptance

Use the [CI guide](ci.md#local-runs) for the supported automated workflows.
For manual acceptance, cover a completed untimed custom result, long live
and historical dictation results, cross-mode switching, native mobile IME
and unavailable YouTube videos. Use an approved isolated database.
The [production runbook](production-database-release.md) governs cutover.
