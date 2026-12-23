# `@longsightgroup/qti3-transcoder`

Profile-driven QTI 3 to QTI 1.2, QTI 2.1, and QTI 2.2 transcoding.

Every operation requires an explicit, versioned profile. The package does not detect an LMS or
silently select a compatibility mode.

```ts
import { transcodeQti3Item } from "@longsightgroup/qti3-transcoder";

const result = transcodeQti3Item(
  { kind: "xml", xml: qti3Xml, sourcePath: "items/question.xml" },
  { profile: "qti21-standard@1" },
);
```

Node-only evidence tooling is available from the explicit
`@longsightgroup/qti3-transcoder/evidence` entry point. The main entry point has no Node runtime
dependency.

The standards profiles are `qti12-standard@1`, `qti21-standard@1`, and
`qti22-standard@1`. `canvas-classic-quizzes@1` is a separate, source-backed Canvas Classic
Quizzes dialect; it is never selected implicitly. See [Canvas Classic profile](./CANVAS_CLASSIC.md)
for its package conventions, interaction policies, and release evidence contract.
`canvas-new-quizzes@1` is a distinct source-derived Canvas New Quizzes direct-import profile whose
live product-import status is explicitly unverified. See
[Canvas New Quizzes profile](./CANVAS_NEW_QUIZZES.md). `moodle-xml@1` targets Moodle's first-party
question-bank XML importer rather than its legacy Blackboard compatibility path. See
[Moodle XML profile](./MOODLE_XML.md).
`blackboard-question-banks@1` targets Blackboard Learn's QTI 2.1 question-bank importer. See the
[Blackboard question-bank profile](./BLACKBOARD_QTI21.md).
`brightspace-course-import@1` targets the QTI 2.1 path under Brightspace course import. See the
[Brightspace course-import profile](./BRIGHTSPACE_QTI21.md). QTI 1.2 and vendor conversions use
declared, diagnosed fallbacks when the selected destination cannot represent an interaction
natively.

Typed authoring input and parsed XML both normalize through the core `QtiAssessmentItem` semantic
model. Interaction mappers are executable and exhaustive over the core registry. QTI 2.1 and 2.2
share semantic mappers but have separate wire serializers; QTI 1.2 owns explicit native and
fallback response/scoring mappings. Composite items produce one mapping report per interaction.

QTI 2 graphic exports project `img` and `picture` assets to legacy `object` elements, including
Position Object backgrounds. Responsive sources use the fallback image and emit
`target.image.responsive_sources_omitted`, marking the conversion as lossy.

When a vendor profile replaces an inline interaction with an essay fallback, the serializer lifts
the fallback out of inline containers. Surrounding text and formatting remain in document order,
and split wrappers retain each authored ID only once.

Package transcoding preserves safe source paths, assessment-test section structure, item
dependencies, and per-resource asset ownership. Generated reports use deterministic
`assets/generated/<sha256>.json` paths.

`pnpm check:transcoder-support` executes every profile/interaction case and compares the result
with the committed evidence hashes. `pnpm check:transcoder-xsd` validates every QTI profile cell
against the vendored, SHA-256-locked schema closure. Moodle XML is a proprietary vendor format and
is validated against its runtime semantic contract. Recorded product imports may supplement this
evidence, but they are not required by `pnpm release:check`.

## Multiple scored interactions

Standard QTI 1.2 and both Canvas profiles rebuild automatic scoring separately for
each interaction. With two or more automatically scored interactions, the export
remains available and the item and package reports record
`profile.qti12.scoring.composite_rebuilt`. Each affected mapping is marked lossy.
Check the destination weights, maximum and any bonus requiring multiple answers
before assigning the item. Prefer the original QTI 3 item when those rules matter.

Canvas and Moodle short-answer exports rebuild automatic grading from a
case-sensitive text key. Check `profile.canvas.scoring.text_entry_rebuilt` or
`profile.moodle.xml.scoring.text_entry_rebuilt` for mappings that can lose
alternate answers, partial credit, case handling or numeric comparisons.
Review those rules in the destination before delivery.

## Native choice scoring

QTI 1.2 and Canvas reconstruct choice scoring as all-or-nothing; standard QTI 1.2
awards one point, while Canvas emits a percentage with native question maxima.
[Moodle XML](./MOODLE_XML.md) preserves bounded choice mappings when the point
awards can be expressed exactly as answer percentages. For other automatic
choice conversions it rebuilds fractions from the answer key.
Conversion warnings mark that reconstruction as lossy in each affected item and
packaged report. Ordinary single-question, one-point standard matching has no extra
warning; Moodle multiple-answer matching still needs review. A usable export does
not establish that destination grades preserve an authored partial-credit policy.

### Choice scoring receipts

For a single automatically graded choice interaction exported to Canvas Classic,
Canvas New Quizzes or Moodle XML, read `result.report.mappings[0].choiceScoring`.
Package results expose the same field in `result.reports` and in the generated
`qti3.transcode-report.v1` JSON under `items[].mappings[]`. It is optional.
Other conversions still have the usual fidelity, scoring disposition and diagnostic
codes. An absent receipt makes no claim about grade preservation.

- `summary` describes the conversion. Display `review` when present, including
  when a destination setting can change the way the XML is graded.
- `status` describes the XML conversion. `preserved` means the exporter recognized
  and retained the scoring policy. `rebuilt` means the exporter constructed a
  replacement from the key. Some individual marks may still agree.
- `source` describes a standard one-point match, a static point mapping with
  optional bounds, or `custom` when the exporter cannot establish either rule.
  Signed points are contributions before applying bounds.
- `exported` records the question maximum and the exact-match rule or the
  percentages written to Moodle XML. Numbers are sorted independently, with
  repetitions, so the lists do not associate grades with specific answer IDs.

For example, a 2.5-point question with weights of 70%, 30% and −50% has
`source.points` of `[-1.25, 0.75, 1.75]`. Moodle XML retains these as
`exported.percentages` of `[-50, 30, 70]`. Canvas XML replaces them with an
exact match worth 2.5 points. Review the destination's grading settings before
delivery. The receipt does not verify a live LMS import.
