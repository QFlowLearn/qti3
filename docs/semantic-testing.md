# Semantic testing pilots

These pilots exercise execution routing, adaptive attempt sequences, and QTI 1.2 choice
migration. They extend the independent-oracle rules in [spec regression testing](spec-regression-testing.md).
They do not establish complete QTI conformance or replace browser, schema, and external certification checks.

## Deterministic PR checks

`pnpm test:semantic` runs the focused suites. They also run under `pnpm verify`.

- [Response domains](../packages/core/src/response-domains.test.ts) and
  [mapping](../packages/core/src/processing-mapping.test.ts) connect the information model
  to declaration validation, submitted responses and explicit scoring expectations.
- [Package integrity](../packages/transcoder/src/package-integrity.test.ts) covers stored and
  deflated ZIP checksums, shared media, missing files and attachment ownership across authored
  and zipped inputs. A one-byte change must invalidate an otherwise readable package.
- Execution acceptance checks twelve unsupported features both with and without a declared
  outcome, through both public parser entry points. Existing positive cases check fixed delivery
  and default outcome initialization. Diagnostic codes and severity must agree; source offsets
  correctly change when XML changes.
- [Assessment routes](../packages/core/src/assessment-routes.test.ts) checks each submission
  against explicit next items, category scores, totals and pass decisions, both live and
  after JSON replay. Cases cover strict and inclusive cutoffs, penalties, competing branch
  rules, early exit, invalid navigation and a suspended item with an uncommitted response.
- [Assessment recovery](../packages/core/src/test-checkpoint.test.ts) checks truncated
  saves, mismatched attempts and revisions, missing submissions and conflicting marks.
  A genuine zero can end the test early. An ungraded essay default cannot.
- [Scoring integrity](../packages/core/src/test-scoring-integrity.test.ts) checks that
  candidate requests cannot supply scores, XML, saved state, hidden responses or time.
  Rejected submissions leave the route unchanged. Wrong answers can earn zero, while a
  missing computed grade blocks advancement.
- [Full assessment journeys](../tests/browser/player-assessment-journey.spec.ts) run a
  packaged linear test with individual submission. The browser receives redacted XML and
  the server grades each response against the original package. The host recovers the test snapshot, completed
  item states and a half-answered item together. After reload, only submitted marks
  count. Four journeys check all three branches, early exit, final totals and pass
  decisions, then reload again to check the recorded answers in read-only review.
  Chromium, Firefox and WebKit run each route using keyboard input. The test host
  focuses the player at item boundaries and handles submission, suspension and navigation.
  Tab must reach the first response, move between blanks, leave the item and skip
  disabled review controls. Checks cover accessible names, restored selection, Escape
  and focus return, with axe scans on active items, the open listbox and review.
- Adaptive sessions enumerate every sequence of one to three actions from respond, begin,
  score, finish, suspend, and restore (258 sequences). An independently authored XML fixture
  awards one point per accepted processing turn and completes only on finish. The test model
  tracks completed turns, one pending attempt, suspension, closure and active milliseconds.
  Each step advances a host clock by 1,001 ms. Processing reads both duration and attempt count.
  Restoration crosses JSON and the public state validator, with a five-second gap offline.
  Suspended, offline and completed time must be excluded. Rejected actions must preserve
  serialized state. The fixture also runs through the pinned official schema gate.
- Timed attempts compare uninterrupted scoring with saves and JSON restores every 100 ms.
  Duration retains fractional milliseconds in saved state and truncates to whole milliseconds
  when read by scoring rules. Host-supplied durations exercise both sides of that boundary.
- [PCI preservation](../packages/core/src/pci-preservation.test.ts) checks independent
  widget state and response values through suspension, JSON restore, scoring and adaptive
  saves. Coverage includes multiple widgets, explicit null, nested objects, invalid updates
  and mutation of snapshots. Chromium checks remount, reset and completed review.
- [Attempt corruption](../packages/core/src/attempt-corruption.test.ts) starts from an actual
  suspended draft and changes one part at a time. The tests distinguish malformed state from
  item-specific failures, including unavailable choices, invalid matching pairs, missing grades
  and incompatible presentation orders. Incomplete drafts can still resume below the submission
  minimum. Chromium verifies that rejected restores leave the live selection intact.
- [Compound adaptive feedback](../packages/core/src/compound-adaptive.test.ts) uses
  seven explicit turn sequences. It checks prior answers, repeated mistakes, hints,
  the full-credit threshold and third-turn completion in local and server sessions.
  Each refresh must preserve the attempt count, outcomes and candidate-visible text.
  Chromium loads the server XML and restores its state to check initial guidance,
  simultaneous messages, withheld feedback, release and completed review.
- [Generated adaptive items](../packages/core/src/generated-adaptive.test.ts) ask candidates
  to count up twice from four or five. Six earns full credit from four and partial credit
  from five. The assisted path retains that partial mark through a hint and a wrong answer,
  then awards two points instead of three. Local sessions resume with the opposite seed.
  Server turns refresh from JSON and must print the original numbers and only current feedback.
  [Chromium](../tests/browser/player-feedback.spec.ts) reloads both variants after the hint
  and after completion, checking the accessible input, visible guidance and saved grade.
- [Adaptive routes](../tests/fixtures/semantic-pilots/adaptive-route.xml) cross two generated
  keys with both choice orders. [Chromium](../tests/browser/player-feedback.spec.ts) sends the
  player's selected identifier to the trusted turn processor. A refresh with a different
  presentation seed must retain the order, selection and attempt count. Releasing feedback
  reveals both the retry message and the route-specific hint. Solving clears both.
- [Generated feedback](../packages/core/src/feedback-template.test.ts) follows two seeded
  variants through fresh, edited, scored, cleared and completed states with and without
  suspension. JSON restores supply the opposite seed. The prompt, key, effective guidance,
  shuffle order, score and feedback history must stay consistent. Chromium checks visible
  feedback under host withholding, suppressed review and release in
  [player-feedback.spec.ts](../tests/browser/player-feedback.spec.ts).
- Choice migration covers all combinations of two source response identifiers, two shuffle
  settings, three correct answers, and three pinned positions (36 cases). Each case exercises
  eight presentation seeds and every valid single response, including unanswered. The source
  scoring program explicitly awards one point for its named answer. Migration normalizes the
  response identifier to RESPONSE. Grade expectations never come from the migrated answer key.
  Tests validate migrated items and preserve presentation through JSON restoration with a
  different supplied seed. Both pinned correct answers and pinned distractors are covered.
- [Multiple-response migration](../packages/migrator/src/multiple-response.test.ts) checks
  all 16 subsets of four options plus null, including reversed selections and JSON restoration.
  The independent tables cover QTI 1.2 additive and subtractive points, QTI 2.1 and 2.2
  bounded penalties and exact matches. Both repair policies must retain grades through both
  standard export profiles and refuse unsupported control flow.
- [Composite scoring](../packages/migrator/src/composite-scoring.test.ts) checks a
  [choice and numeric item](../tests/fixtures/semantic-pilots/composite.xml) with
  independent marks and a joint bonus across all nine correct, incorrect and
  unanswered combinations. [Chromium](../tests/browser/player-dom-behavior.spec.ts)
  checks numeric zero after restore, partial submission policy and removal of the
  bonus when an answer is cleared. QTI 2 reimport
  must refuse this mixed program intact. Supported Cloze items exercise weighted
  text, numeric and dropdown blanks, alternate answers, partial credit, declared
  maxima, server scoring and JSON restoration before and after scoring.
- [Mixed migration](../packages/migrator/src/mixed-migration.test.ts) checks a six-point
  Moodle Cloze item with one text field and two numeric fields through both standard QTI 2
  profiles. Reordering declarations must leave each key, weight and grade attached to its
  own field. A separate matching and ordering item uses overlapping choice names, distinct
  pair weights and a sequence bonus. QTI 2 exports retain both rules and reimport refuses
  partial conversion. QTI 1.2 and Canvas receipts flag rebuilt scoring for both interactions.
- [Vendor scoring](../packages/migrator/src/vendor-scoring.test.ts) verifies Canvas
  percentage conversion and Moodle choice grading against explicit grades and
  maxima, including zero-point items, fractional marks, deductions, and rounded weights.
  The Canvas cases exercise numeric IDs, true/false keys and every subset of a
  three-choice exact-set question through both Canvas profiles. A weighted source
  checks the downgrade warning and the grades actually encoded by the export.
  Canvas short answers exercise a single full-credit text key with a fractional
  maximum. Both platforms retain the key on zero-point questions. Moodle short
  answers and exact numeric entries carry a 0.07 partial award on a 0.1-point item
  through QTI 2.1 and 2.2. Native short-answer exports check the warning and the
  changed grades for a case-insensitive key with a partially correct alternative.
  These checks exercise XML exchange without a live LMS installation.
  The Moodle cases check QTI 2.1, QTI 2.2 and Moodle XML reimport under both repair
  policies. They score every subset of a 70%, 30%, −50% question and distinguish
  a partially correct single answer from the full-credit key. A question-bank export
  checks that reordering mapping entries leaves each award on its own answer.
  Moodle expectations
  follow [the multiple-answer grader](https://github.com/moodle/moodle/blob/MOODLE_405_STABLE/question/type/multichoice/question.php#L486-L495).
- [Cross-platform packages](../packages/migrator/src/cross-platform.test.ts) exercise
  all nine ordered pairs of Moodle XML, Canvas Classic and Canvas New Quizzes.
  Each run starts with the same synthetic Moodle bank. Cross-profile routes also
  return to the first profile. The tests read Canvas ZIPs and Moodle question-bank
  XML, check literal comparisons and HTML examples, and grade every answer subset
  locally and on the server. Each item whose grade changes must have its own
  scoring warning. The generated JSON must carry the same per-item choice
  receipts as the API, including signed point values, bounds and the exported
  percentages or exact-match maximum. For example, after 70%, 30%, −50% becomes an exact-set rule
  in Canvas XML, returning to Moodle yields 50%, 50%, −100%. The source weights
  cannot be inferred from the exact set. This matrix checks qti3 conversions only.
- [Graphical scoring](../packages/core/src/graphic-scoring.test.ts) checks polygon
  edges and vertices, overlapping shapes, one award per mapped area, and repeated
  scoring through restored sessions and the server API. Graphic association pairs
  are unordered while graphic gap placements retain their source and target.
  [Browser tests](../tests/browser/player-graphic.spec.ts) exercise pointer priority,
  keyboard order, scaled images, and target and marker placement in RTL layouts.
- [Advanced response processing](../packages/core/src/advanced-processing.test.ts)
  grades estimates of the mean of 0.1 and 0.7. Absolute errors of 0.05 round to 0.1,
  so 0.35 and 0.45 both earn one point. Nearby answers, a cleared response, inclusive
  score thresholds and exclusive band thresholds are checked through serialized rules,
  JSON restoration and server scoring. Additional cases cover undefined math results,
  significant figures, three-valued logic and sample versus population statistics.
- Fractional choice and point mappings exercise inclusive tolerance endpoints and a decimal
  rounding tie. The same selected answers must earn the same score in different orders, both
  before and after JSON restoration. Mapping, sum and subtraction use common decimal units.
  Statistics accumulate sums and sums of squares in integer units before division.
  Standard deviation scales the variance before taking the square root to avoid losing
  representable results to intermediate overflow or underflow. These are engine choices
  for decimal inputs. QTI float results still have finite precision.
- The [weighted dropdown fixture](../tests/fixtures/semantic-pilots/fractional-dropdown.xml)
  goes through QTI 2.1 and 2.2 export and reimport. The grade table covers all nine combinations
  of A, B and unanswered across two slots. Tests resume after the first response and after scoring,
  then score again. An unsupported lower bound must produce a diagnostic under both repair policies.

The [interaction grade tables](../packages/migrator/src/interaction-grades.test.ts) check weighted
matching and gap-match, all six permutations of a three-choice order, significant whitespace and
case in text, integer and float responses, and a stepped slider. Each grade is checked on the
source and after QTI 2.1 and 2.2 export and reimport. Sessions cross JSON before and after scoring,
then rescore and clear the answer. QTI 2.1 gap-match carries per-choice limits only. On reimport,
the interaction must still accept a completed multi-gap response.

Two additional items exercise an inclusive lower and exclusive upper tolerance boundary and a
bounded slider mapping. The QTI 2 output must retain the grading parameters. Until the authoring
model can represent those rules, migration must report the loss and return no altered item.

The existing migration scoring-fidelity suite also runs in the pilot command. It checks explicit
source grades and refusal of unpreserved scoring programs under both normal and safe repair.

The [synthetic challenge collection](../tests/fixtures/challenges/README.md) also runs in this
command. It combines bounded partial credit across multiple responses and adaptive hints,
penalties, retries, feedback, and completion. Literal grade tables and step-by-step journey
expectations remain independent of the implementation. Each scenario also runs with JSON
restoration at action boundaries; the exact fixture XML is registered in the official schema gate.

The existing Playwright test `restored adaptive completion locks responses and reports rejected
host mutations` in `tests/browser/player-lifecycle.spec.ts` covers browser locks and events.
It remains part of the full release check; Node sequences make no DOM claim.

## Cross-engine scoring and restoration

After `pnpm build`, run `pnpm check:cross-engine` with Deno 2 and the Playwright
Chromium, Firefox and WebKit browsers installed. The release check runs this gate.
It loads the same built core modules in every runtime. Deno runs offline with no
extra permissions. Playwright serves the local modules directly to each browser
in both English (US) and Turkish locales.

The [case table](../scripts/check-cross-engine.mjs) specifies grades and selected
outcomes independently of the runtime comparison. The [session runner](../tests/engines/session.mjs)
checks uninterrupted attempts and JSON draft transfers in both directions between
Node and each other runtime. The gate compares generated keys, shuffled orders,
responses, outcomes and full serialized state at each turn, including a hint and
a correction. The examples include decimal rounding, point geometry, weighted
matching, ordering and text. The comparison covers core behavior only.

Case-insensitive string and substring scoring use locale-independent lowercase
conversion, consistent with mapped string keys. This prevents the host locale from
changing the grade for `ICE`. For circular areas the point offset (95, 168) has
squared distance 37,249, exactly the square of 193. Comparing squared distances
keeps the point on the included boundary across engines.

## Large assessment benchmark

Build the workspace, then run each size in a separate Node process.

```sh
pnpm build
pnpm benchmark:assessment 100
pnpm benchmark:assessment 1000
pnpm benchmark:assessment 5000
```

The [benchmark](../scripts/benchmark-assessment.mjs) accepts positive multiples of four.
It uses 20-item sections, distinct slider item XML and a repeating sequence of negative,
partial, full and zero marks. Each block contributes 1.3 points overall and 0.3 to
the entry category. Each run checks both totals, completion and exact session replay.
The schema gate includes a 1,000-item version of the generated assessment.

After a 40-item warmup the report gives medians across three runs. Parsing includes
test startup. Grading covers sequential `submitQtiTestResponses` calls, including item
XML parsing, validation, scoring and navigation. Replay includes JSON decoding and
`restoreQtiTestSession`. The snapshot contains committed scores only. Browser rendering,
network requests, storage and retention of completed item states are outside the measurement.

Peak RSS is the process high-water mark across all runs. The heap delta compares live
heap after forced garbage collection before and after the three runs. It includes runtime
caches and may be negative. Compare results with the same Node version and machine
under similar load. These measurements are diagnostic and have no CI timing threshold.

The route suite also checks a single 2,000-item section with large cancelling scores
and small fractional awards. A copied history must recover the exact total even when
an intermediate numeric outcome has already rounded away a fraction.

## Semantic mutation gate

`pnpm check:semantic-mutations /tmp/semantic-mutations.json` first requires every pilot test
in a temporary source copy to pass. It then makes the following changes one at a time.

- accept duplicate response identifiers or bypass strict validation of candidate answers
- round the first point outside a large circle onto its boundary
- exclude the right edge of a mapped polygon
- use binary subtraction or binary accumulation of the mean before rounding an error
- omit the scoring loss warning for exactly two automatically scored interactions
- omit generated values when materializing adaptive prompts and hints
- allow unlimited associations in a single response, accept incompatible mapping types,
  ignore pair direction or count duplicate mapped values twice
- bypass ZIP checksums, ignore missing media or drop manifest-only attachments
- sum assessment points in binary, reverse branch priority, branch early or lose the last saved score
- use a partial answer as a Cloze key, round a blank weight in binary or omit the second blank
- hide a deduction in a conversion receipt or label rebuilt scoring as preserved
- interpret literal Canvas content or Moodle choice labels as HTML markup
- accept a missing Canvas exclusion or sum Canvas item maxima in binary
- replace a fractional Canvas short-answer award with one point or multiply Moodle
  text-entry weights in binary
- discard an unknown vendor scale, drop a Moodle deduction on import or export,
  assign weights by entry position or scale mapped points twice
- grade an ordered response as an unordered set
- assign one point to every correct directed pair
- limit a restored QTI 2.1 gap-match response to one pair
- drop case sensitivity or an upper score bound during export
- add fractional mapping values using intermediate binary rounding
- replace mapped dropdown scores with zero
- ignore declared outcomes when choosing test execution
- score a state-only PCI save, discard widget progress or expose the live widget state
- trust cached visibility, reset a missing grade, ignore corrupt presentation or reopen a completed attempt
- replace the generation seed on restore
- retain only the first feedback identifier or forget adaptive history during restoration
- substitute scored feedback for the generated default
- discard the successful processing marker
- reverse legacy subtraction or ignore early exit
- remove the default choice penalty or clamp negative option points to zero
- accumulate binary rounding errors on frequent saves
- drop a millisecond when truncating host duration
- count suspended time
- forget an in-progress attempt on restore
- allow mutations after adaptive completion
- discard restored outcomes
- invent the first choice as the migrated answer key
- discard imported shuffle
- discard pinned-choice attributes
- ignore mapping upper bounds in the partial-credit challenge
- retain non-adaptive outcomes between scoring invocations
- reset adaptive outcomes between scoring invocations
- retain a stale hint trigger when another action submits the item

The [ten-question challenge collection](../packages/fixtures/CHALLENGES.md) adds nine faults:
discard template answer keys, include an excluded tolerance boundary, shift ordered indexes,
drop default mapping penalties, ignore string case policy, count overlapping target areas,
include an excluded lookup boundary, use population variance for sample variance, and ignore
an adaptive stage's exit rule. These faults must fail assertions in the new collection.

Each fault must produce a failure in its designated behavioral suite, with the same collected
cases as the baseline. Skips, collection errors, timeouts, and a changed mutation anchor fail the
check. A surviving fault fails the gate. The optional JSON report records the actual failing
case names; these are replay inputs, not a coverage percentage. Dependencies are reused, but
source edits occur only in the temporary copy, removed on exit.

`pnpm release:check` includes this gate, so ordinary PR CI runs it. When production code changes
shape, review the fault's meaning and update its exact source anchor. Do not remove a surviving
fault just to make CI pass. A syntactically invalid fault is an invalid experiment, not evidence
of regression protection.

## Extended scheduled checks and reproduction

The nightly and manually dispatchable `Extended semantic tests` workflow runs:

```sh
QTI3_EXTENDED_SEMANTICS=1 pnpm test:semantic
```

This enumerates all sequences up to length five (9,330 sequences) and uses 64 presentation seeds.
The workflow uploads test results and mutation evidence. Sequence names contain the complete
ordered replay. Migration assertion messages contain the source parameters, presentation seed,
and response. Run a sequence again with Vitest's `-t` filter and the same extended setting.

Sequences are enumerated shortest first, so the report includes shorter failing cases where
available; there is no automatic general-purpose shrinker. Seed loops report the first failing
seed within each matrix case. Keep a minimized permanent regression whenever a new defect is
found, even if generation also detects it.

## Next boundaries

The bounded pilots deliberately do not model all session behavior. Further migration
cases could cover additional vendor-specific point scales. Register new precise spec claims
in the existing conformance ledger rather than creating a second support catalog. Review expected behavior
separately from implementation changes; automated generation cannot establish that its oracle
is correct.

## Upstream Canvas and Moodle exports

The optional `check:lms-exports` check reads unmodified fixtures from local checkouts of
[Canvas LMS](https://github.com/instructure/canvas-lms/tree/25c60382c74c8246128dd55785bd0d835126afd9)
and [Moodle](https://github.com/moodle/moodle/tree/0faa1175fe5ebf78846290eb1ade54cde9288639).
Use the linked revisions or checkouts with identical fixture bytes. The
[runner](../scripts/check-lms-exports.mjs) pins each file by SHA-256. Review the original
answer keys, point values and expected losses before updating a digest. Keep upstream
files outside this repository.

```sh
pnpm build
QTI3_CANVAS_LMS_DIR=/path/to/canvas-lms QTI3_MOODLE_DIR=/path/to/moodle pnpm check:lms-exports
```

The Canvas quiz ZIP imports directly. Two New Quizzes archives declare missing assessment
files. Strict migration must report those files. With `repairPolicy: "safe"`, the migrator
can use a matching assessment from `non_cc_assessments` and must report each recovery.
All three archives still lose assessment structure. The Moodle XML banks cover multiple
choice and both true/false keys with content-loss warnings. The Cloze question must
report scoring loss and produce no graded item.

For all seven supported questions, the check validates QTI 3 and grades each option and
a blank response through both session and server scoring. These are upstream fixtures,
not live LMS imports. The synthetic Canvas cases in `vendor-scoring.test.ts` run in normal
CI without either checkout.
