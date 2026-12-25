#!/usr/bin/env node
import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { cp, mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// Curated semantic faults, not a line-coverage score. Anchors must match exactly;
// drift, timeouts, missing tests and import failures never count as killed mutants.
const mutants = [
  {
    id: "round-away-adjacent-circle-pixel",
    file: "packages/core/src/processing-mapping.ts",
    before: "Number.isSafeInteger(squared)",
    after: "Number.isInteger(squared)",
    occurrences: 1,
    witness: "distinguishes adjacent points",
  },
  {
    id: "exclude-polygon-right-edge",
    file: "packages/core/src/processing-mapping.ts",
    before: "point.x <= Math.max(xi, xj)",
    after: "point.x < Math.max(xi, xj)",
    occurrences: 1,
    witness: "[ASI-GRAPHIC-AREAS]",
  },
  {
    id: "binary-subtraction-before-rounding",
    file: "packages/core/src/processing-evaluator-numeric.ts",
    before: "sumDecimals([values[0]!, -values[1]!])",
    after: "values[0]! - values[1]!",
    occurrences: 1,
    witness: "[ASI-ESTIMATE]",
  },
  {
    id: "binary-mean-before-grading",
    file: "packages/core/src/processing-operators.ts",
    before: 'return decimalStatistics(values, "mean");',
    after: "return values.reduce((sum, value) => sum + value, 0) / values.length;",
    occurrences: 1,
    witness: "[ASI-ESTIMATE]",
  },
  {
    id: "omit-two-response-scoring-loss",
    file: "packages/transcoder/src/qti12/index.ts",
    before: 'responses.filter((response) => response.scoring === "automatic").length > 1',
    after: 'responses.filter((response) => response.scoring === "automatic").length > 2',
    occurrences: 1,
    witness: "mixed scoring downgrade",
  },
  {
    id: "allow-single-unlimited-pairs",
    file: "packages/core/src/validation-interactions.ts",
    before: "cardinalities: maximum === 1 ?",
    after: "cardinalities: maximum <= 1 ?",
    occurrences: 1,
    witness: "[ASI-PAIR-CAPACITY]",
  },
  {
    id: "allow-duration-mapping",
    file: "packages/core/src/validation.ts",
    before: 'declaration.baseType === "file" || declaration.baseType === "duration"',
    after: 'declaration.baseType === "file"',
    occurrences: 1,
    witness: "[ASI-MAP-DOMAIN]",
  },
  {
    id: "allow-record-mapping",
    file: "packages/core/src/validation.ts",
    before: 'if (declaration.cardinality === "record") {',
    after: "if (false) {",
    occurrences: 1,
    witness: "[ASI-MAP-RECORD]",
  },
  {
    id: "allow-nonpoint-area-mapping",
    file: "packages/core/src/validation.ts",
    before: 'declaration.baseType !== "point" || declaration.cardinality === "record"',
    after: 'declaration.cardinality === "record"',
    occurrences: 1,
    witness: "[ASI-AREA-DOMAIN]",
  },
  {
    id: "ignore-pair-direction",
    file: "packages/core/src/parser-values.ts",
    before: 'baseType === "pair" ? parts.toSorted() : parts',
    after: "parts.toSorted()",
    occurrences: 1,
    witness: "[ASI-MAP-DIRECTION]",
  },
  {
    id: "repeat-mapped-credit",
    file: "packages/core/src/processing-mapping.ts",
    before: "sumDecimals(distinct.map(",
    after: "sumDecimals(response.map(",
    occurrences: 1,
    witness: "[ASI-MAP-DISTINCT]",
  },
  {
    id: "skip-zip-checksum",
    file: "packages/core/src/qti-package-zip.ts",
    before: "if (zipCrc32(expanded) !== entry.crc32)",
    after: "if (false)",
    occurrences: 1,
    witness: "package integrity: a one-byte media change",
  },
  {
    id: "ignore-missing-media",
    file: "packages/writer/src/package-build.ts",
    before: "for (const href of discovered.hrefs)",
    after: "for (const href of [])",
    occurrences: 1,
    witness: "package integrity: reject missing items/captions",
  },
  {
    id: "lose-manifest-attachments",
    file: "packages/transcoder/src/package-load.ts",
    before: "for (const file of resource.files) paths.add(file.href);",
    after: "",
    occurrences: 1,
    witness: "package integrity: preserve manifest-only attachments",
  },
  {
    id: "assessment-binary-sum",
    file: "packages/core/src/test-score-index.ts",
    before: "totals.set(key, { coefficient, exponent });",
    after:
      "totals.set(key, decimal(Number(prior.coefficient) * 10 ** prior.exponent + submission.score));",
    occurrences: 1,
    witness: "assessment route: strict cutoff",
  },
  {
    id: "reverse-branch-priority",
    file: "packages/core/src/test-session.ts",
    before: "for (const branch of section.branches) {",
    after: "for (const branch of section.branches.toReversed()) {",
    occurrences: 1,
    witness: "assessment route: inclusive cutoff",
  },
  {
    id: "branch-before-section-end",
    file: "packages/core/src/test-session.ts",
    before: "if (nextItem) return",
    after: "if (nextItem && section.branches.length === 0) return",
    occurrences: 1,
    witness: "assessment route: penalty reverses",
  },
  {
    id: "omit-last-saved-answer",
    file: "packages/core/src/test-session.ts",
    before: "for (const raw of input.submissions) {",
    after: "for (const raw of input.submissions.slice(0, -1)) {",
    occurrences: 1,
    witness: "assessment suspension",
  },
  {
    id: "accept-foreign-item-attempt",
    file: "packages/core/src/test-checkpoint.ts",
    before: "raw.attemptId !== expected.attemptId",
    after: "false",
    occurrences: 1,
    witness: "another attempt's draft",
  },
  {
    id: "ignore-checkpoint-grade-mismatch",
    file: "packages/core/src/test-checkpoint.ts",
    before: "state.outcomes.SCORE !== score",
    after: "false",
    occurrences: 1,
    witness: "conflicting grade",
  },
  {
    id: "last-duplicate-response-wins",
    file: "packages/core/src/response-input.ts",
    before: "if (seen.has(identifier))",
    after: "if (false)",
    occurrences: 1,
    witness: "rejects duplicate responses",
  },
  {
    id: "accept-out-of-domain-submission",
    file: "packages/core/src/test-submission.ts",
    before: 'submissionValidation: "strict"',
    after: 'submissionValidation: "trusted"',
    occurrences: 1,
    witness: "rejects unknown identifier without a score",
  },
  {
    id: "feedback-first-identifier-only",
    file: "packages/core/src/identifier-visibility.ts",
    before: "value.includes(identifier)",
    after: "value[0] === identifier",
    occurrences: 1,
    witness: "compound adaptive: first answer",
  },
  {
    id: "forget-adaptive-history",
    file: "packages/core/src/session.ts",
    before: "Object.assign(outcomes, priorOutcomes);",
    after: "if (!document.item.adaptive) Object.assign(outcomes, priorOutcomes);",
    occurrences: 1,
    witness: "compound adaptive: hint before correction",
  },
  {
    id: "cloze-partial-key",
    file: "packages/migrator/src/lms/cloze.ts",
    before: "correctResponse: parsed.answers[fullCredit]!.text",
    after: "correctResponse: parsed.answers[0]!.text",
    occurrences: 1,
    witness: "composite Cloze text and number",
  },
  {
    id: "cloze-binary-weight",
    file: "packages/migrator/src/lms/cloze.ts",
    before: "scaledPoints(parsed.weight, answer.score)",
    after: "parsed.weight * answer.score",
    occurrences: 2,
    witness: "composite Cloze text and number",
  },
  {
    id: "composite-drop-second-blank",
    file: "packages/writer/src/text-entry.ts",
    before: "const conditions = scoredResponses",
    after: "const conditions = scoredResponses.slice(0, 1)",
    occurrences: 1,
    witness: "composite Cloze text and number",
  },
  {
    id: "receipt-hide-deduction",
    file: "packages/transcoder/src/choice-scoring-receipt.ts",
    before: "points: points.toSorted",
    after: "points: points.map(Math.abs).toSorted",
    occurrences: 1,
    witness: "package grades: Moodle via Classic",
  },
  {
    id: "receipt-claim-preserved",
    file: "packages/transcoder/src/choice-scoring-receipt.ts",
    before: 'rebuilt ? "rebuilt" : "preserved"',
    after: '"preserved"',
    occurrences: 1,
    witness: "package grades: Classic via Moodle",
  },
  {
    id: "canvas-literal-content-as-html",
    file: "packages/transcoder/src/rich-content-html.ts",
    before: "return escapeXmlText(node.text);",
    after: "return node.text;",
    occurrences: 1,
    witness: "package grades: Classic repeat",
  },
  {
    id: "moodle-literal-answer-as-html",
    file: "packages/transcoder/src/moodle-xml.ts",
    before: "moodleAnswer(escapeXmlText(answer.text), answer.fraction)",
    after: "moodleAnswer(answer.text, answer.fraction)",
    occurrences: 1,
    witness: "package grades: Moodle repeat",
  },
  {
    id: "canvas-drop-exclusion",
    file: "packages/migrator/src/qti12-scoring.ts",
    before: "multiple && labels.size !== 0",
    after: "false",
    occurrences: 1,
    witness: "rejects a Canvas missing exclusion",
  },
  {
    id: "canvas-binary-total",
    file: "packages/transcoder/src/package-canvas.ts",
    before: "sumQtiPoints(itemPoints)",
    after: "itemPoints.reduce((a, b) => a + b, 0)",
    occurrences: 1,
    witness: "preserves 0.1 and 0.2",
  },
  {
    id: "canvas-short-answer-unit-credit",
    file: "packages/migrator/src/qti12-mappers.ts",
    before: "score: maximumScore ?? 1",
    after: "score: 1",
    occurrences: 1,
    witness: "preserves fractional Canvas short-answer points",
  },
  {
    id: "moodle-binary-answer-credit",
    file: "packages/migrator/src/lms/moodle.ts",
    before: "scaledPoints(points, credit)",
    after: "points * credit",
    occurrences: 1,
    witness: "retains Moodle numerical maximum",
  },
  {
    id: "discard-vendor-scale",
    file: "packages/migrator/src/qti12-scoring.ts",
    before: 'points !== undefined && !canvasPercentage && kind !== "essay" && kind !== "upload"',
    after: "false",
    occurrences: 1,
    witness: "refuses legacy unrecognized point scale",
  },
  {
    id: "moodle-export-entry-order",
    file: "packages/transcoder/src/moodle-choice-scoring.ts",
    before: "marks.get(choice.identifier)",
    after: "mapping.entries[fractions.length]?.mappedValue",
    occurrences: 1,
    witness: "preserves mapped marks by identifier",
  },
  {
    id: "moodle-export-drop-deduction",
    file: "packages/transcoder/src/moodle-choice-scoring.ts",
    before: "fractions.push(fraction)",
    after: "fractions.push(Math.max(0, fraction))",
    occurrences: 1,
    witness: "preserves unequal Moodle credit",
  },
  {
    id: "discard-moodle-penalty",
    file: "packages/migrator/src/lms/moodle.ts",
    before: "scaledPoints(points, option.fraction)",
    after: "scaledPoints(points, Math.max(0, option.fraction))",
    occurrences: 1,
    witness: "preserves unequal Moodle credit",
  },
  {
    id: "rescale-mapped-points",
    file: "packages/writer/src/choice.ts",
    before: "input.choiceMapping ? undefined : input.maximumScore",
    after: "input.maximumScore",
    occurrences: 1,
    witness: "preserves unequal Moodle credit",
  },
  {
    id: "score-widget-progress",
    file: "packages/core/src/trusted-item-session.ts",
    before: "diagnostics.push(...session.setInteractionState(identifier, state));",
    after:
      "diagnostics.push(...session.setInteractionState(identifier, state)); appliedSubmission = true;",
    occurrences: 1,
    witness: "PCI adaptive saves",
  },
  {
    id: "discard-restored-widget-state",
    file: "packages/core/src/session.ts",
    before: "clonePortableCustomStateRecord(priorState?.interactionStates ?? {})",
    after: "clonePortableCustomStateRecord({})",
    occurrences: 1,
    witness: "PCI replay:",
  },
  {
    id: "expose-widget-state-reference",
    file: "packages/core/src/session.ts",
    before: "return state === undefined ? undefined : clonePortableCustomState(state);",
    after: "return state;",
    occurrences: 1,
    witness: "PCI replay: snapshots",
  },
  {
    id: "restore-cached-choice-domain",
    file: "packages/core/src/session.ts",
    before: "assertRestoredSelections(document, priorResponses, templateValues)",
    after: "assertRestoredSelections(document, priorResponses, priorState.templateValues ?? {})",
    occurrences: 1,
    witness: "corrupt choice: hidden choice",
  },
  {
    id: "restore-missing-grade",
    file: "packages/core/src/attempt-state.ts",
    before: "priorState.responseProcessingCompleted &&",
    after: "false &&",
    occurrences: 1,
    witness: "rejects a missing scored outcome",
  },
  {
    id: "restore-invalid-permutation",
    file: "packages/core/src/trusted-item-session.ts",
    before: "if (priorState?.presentation)",
    after: "if (false)",
    occurrences: 1,
    witness: "rejects a corrupt saved permutation",
  },
  {
    id: "restore-closed-attempt-in-progress",
    file: "packages/core/src/attempt-state.ts",
    before: 'value.status === "completed" && builtIns.attemptInProgress',
    after: "false",
    occurrences: 1,
    witness: "corrupt state: completed but still active",
  },
  {
    id: "drop-adaptive-template-values",
    file: "packages/core/src/adaptive-turn.ts",
    before: "templateValues: sessionResult.state.templateValues ?? {}",
    after: "templateValues: {}",
    occurrences: 1,
    witness: "[ASI-GENERATED-ADAPTIVE]",
  },
  {
    id: "replace-template-seed",
    file: "packages/core/src/session.ts",
    before: "priorState?.templateProcessing?.seed ?? options.randomSeed",
    after: "options.randomSeed",
    occurrences: 1,
    witness: "feedback replay:",
  },
  {
    id: "restore-feedback-as-default",
    file: "packages/core/src/session.ts",
    before: "return cloneValue(defaultOutcomes[identifier] ?? null);",
    after: "return cloneValue(outcomes[identifier] ?? null);",
    occurrences: 1,
    witness: "feedback replay:",
  },
  {
    id: "forget-feedback-trigger",
    file: "packages/core/src/session.ts",
    before: "priorState?.responseProcessingCompleted ?? false",
    after: "false",
    occurrences: 1,
    witness: "feedback replay:",
  },
  {
    id: "legacy-subtraction-sign",
    file: "packages/migrator/src/qti12-scoring.ts",
    before: 'operation === "subtract" ? -Number(raw) : Number(raw)',
    after: "Number(raw)",
    occurrences: 1,
    witness: "multiple response 1.2 subtract",
  },
  {
    id: "legacy-early-exit",
    file: "packages/migrator/src/qti12-scoring.ts",
    before: 'attr(condition, "continue")?.toLowerCase() !== "yes"',
    after: "false",
    occurrences: 1,
    witness: "refuses multiple response stop on match",
  },
  {
    id: "choice-default-penalty",
    file: "packages/migrator/src/qti2-interactions-basic.ts",
    before: 'defaultValue: toNumber(attr(mapping, "defaultValue") ?? "0") ?? NaN',
    after: "defaultValue: 0",
    occurrences: 1,
    witness: "multiple response 2.1 bounded",
  },
  {
    id: "choice-negative-marking",
    file: "packages/writer/src/choice.ts",
    before: 'mapped-value="${mappedValue}"',
    after: 'mapped-value="${Math.max(0, mappedValue)}"',
    occurrences: 1,
    witness: "multiple response 1.2 additive",
  },
  {
    id: "save-frequency-drift",
    file: "packages/core/src/session-builtins.ts",
    before: "advanceSeconds(state.duration, previousTime, current)",
    after: "state.duration + (current - previousTime) / 1000",
    occurrences: 1,
    witness: "timed attempts:",
  },
  {
    id: "duration-truncation",
    file: "packages/core/src/session-builtins.ts",
    before: "truncateToMilliseconds(state.duration)",
    after: "Math.floor(state.duration * 1000) / 1000",
    occurrences: 1,
    witness: "host duration",
  },
  {
    id: "count-suspended-time",
    file: "packages/core/src/session.ts",
    before: 'status !== "suspended" && status !== "completed"',
    after: 'status !== "completed"',
    occurrences: 1,
    witness: "adaptive model:",
  },
  {
    id: "forget-pending-attempt",
    file: "packages/core/src/session-builtins.ts",
    before: "prior?.attemptInProgress ?? false",
    after: "false",
    occurrences: 1,
    witness: "adaptive model:",
  },
  {
    id: "unordered-grading",
    file: "packages/core/src/processing-values.ts",
    before: "if (ordered)",
    after: "if (false)",
    occurrences: 1,
    witness: "source order response",
  },
  {
    id: "lost-directed-credit",
    file: "packages/migrator/src/qti2-interactions-basic.ts",
    before: "score: scores.get(`${pair.sourceIdentifier} ${pair.targetIdentifier}`)",
    after: "score: 1",
    occurrences: 1,
    witness: "round-trip match via",
  },
  {
    id: "gap-restored-limit",
    file: "packages/migrator/src/qti2-interactions-basic.ts",
    before: 'context.sourceFormat === "qti21" ? 0 : undefined',
    after: 'context.sourceFormat === "qti21" ? 1 : undefined',
    occurrences: 1,
    witness: "round-trip gap via qti21",
  },
  {
    id: "export-text-case",
    file: "packages/transcoder/src/qti2-semantic.ts",
    before: 'caseSensitive: entry.attributes["case-sensitive"]',
    after: "caseSensitive: undefined",
    occurrences: 1,
    witness: "round-trip text via",
  },
  {
    id: "export-score-cap",
    file: "packages/transcoder/src/qti2-semantic.ts",
    before: 'upperBound: mapping.attributes["upper-bound"]',
    after: "upperBound: undefined",
    occurrences: 1,
    witness: "preserves capped in",
  },

  {
    id: "fractional-mapping-order",
    file: "packages/core/src/processing-decimal.ts",
    before: "if (!values.every(Number.isFinite))",
    after: "if (values.length > 0)",
    occurrences: 1,
    witness: "fractional choice mapping survives",
  },
  {
    id: "dropdown-lost-weight",
    file: "packages/migrator/src/qti2-interactions-basic.ts",
    before: 'score: scores.get(attr(choice, "identifier"))',
    after: "score: 0",
    occurrences: 1,
    witness: "preserves fractional dropdown grades",
  },
  {
    id: "collection-template-answer",
    file: "packages/core/src/session.ts",
    before:
      "evaluation.correctResponses[rule.identifier] = normalizeValueForCardinality(\n      value,",
    after:
      "evaluation.correctResponses[rule.identifier] = normalizeValueForCardinality(\n      null,",
    occurrences: 1,
    witness: "challenge collection: challenge-garden:",
  },
  {
    id: "collection-tolerance-boundary",
    file: "packages/core/src/processing-equality.ts",
    before: "tolerance.includeLower ? delta >= minimum : delta > minimum",
    after: "true ? delta >= minimum : delta > minimum",
    occurrences: 1,
    witness: "challenge collection: challenge-sensor:",
  },
  {
    id: "collection-order-index",
    file: "packages/core/src/processing-evaluator-collection.ts",
    before: "return values[n - 1] ?? null;",
    after: "return values[n] ?? null;",
    occurrences: 1,
    witness: "challenge collection: challenge-flight-order:",
  },
  {
    id: "collection-mapping-penalty",
    file: "packages/core/src/processing-mapping.ts",
    before: "return entry?.mappedValue ?? mapping.defaultValue;",
    after: "return entry?.mappedValue ?? 0;",
    occurrences: 1,
    witness: "challenge collection: challenge-planet-types:",
  },
  {
    id: "collection-string-case",
    file: "packages/core/src/processing-mapping.ts",
    before:
      'const caseSensitive = parseXmlBoolean(candidate.attributes["case-sensitive"]) ?? false;',
    after: "const caseSensitive = false;",
    occurrences: 1,
    witness: "challenge collection: challenge-unicode:",
  },
  {
    id: "collection-area-priority",
    file: "packages/core/src/processing-mapping.ts",
    before: "// Authored priority applies even when this area was already counted.\n      break;",
    after: "// Fault: overlapping areas all score.",
    occurrences: 1,
    witness: "challenge collection: challenge-target:",
  },
  {
    id: "collection-lookup-boundary",
    file: "packages/core/src/processing-mapping.ts",
    before: "candidate.includeBoundary !== false && numeric === candidate.sourceValue",
    after: "numeric === candidate.sourceValue",
    occurrences: 1,
    witness: "challenge collection: challenge-lab-badge:",
  },
  {
    id: "collection-sample-variance",
    file: "packages/core/src/processing-operators.ts",
    before: 'return decimalStatistics(values, "variance", true);',
    after: 'return decimalStatistics(values, "variance");',
    occurrences: 1,
    witness: "challenge collection: challenge-weather-statistics:",
  },
  {
    id: "collection-stage-exit",
    file: "packages/core/src/session.ts",
    before: 'if (rule.type === "exitResponse") return true;',
    after: 'if (rule.type === "exitResponse") continue;',
    occurrences: 1,
    witness: "challenge collection: challenge-mission:",
  },
  {
    id: "challenge-mapping-upper-bound",
    file: "packages/core/src/processing-mapping.ts",
    before: "if (upper !== undefined) clamped = Math.min(clamped, upper);",
    after: "if (upper !== undefined) clamped = clamped;",
    occurrences: 1,
    witness: "challenge partial credit:",
  },
  {
    id: "challenge-nonadaptive-reset",
    file: "packages/core/src/session.ts",
    before: "if (!document.item.adaptive) {",
    after: "if (false) {",
    occurrences: 1,
    witness: "challenge partial credit:",
  },
  {
    id: "challenge-adaptive-retention",
    file: "packages/core/src/session.ts",
    before: "if (!document.item.adaptive) {",
    after: "if (true) {",
    occurrences: 1,
    witness: "challenge adaptive:",
  },
  {
    id: "challenge-stale-hint-trigger",
    file: "packages/core/src/session.ts",
    before: "responses[identifier] = identifier === scoreOptions.endAttemptResponseIdentifier;",
    after:
      "if (identifier === scoreOptions.endAttemptResponseIdentifier) responses[identifier] = true;",
    occurrences: 1,
    witness: "challenge adaptive:",
  },
  {
    id: "restored-outcomes",
    file: "packages/core/src/session.ts",
    before: "Object.assign(outcomes, priorOutcomes);",
    after: "Object.assign(outcomes, {});",
    occurrences: 1,
    witness: "adaptive model:",
  },
  {
    id: "import-answer-key",
    file: "packages/migrator/src/qti12-mappers.ts",
    before: "const rawCorrect = correct.get(source) ?? [];",
    after: 'const rawCorrect = ["A"];',
    occurrences: 1,
    witness: "choice fidelity:",
  },
  {
    id: "outcome-default-routing",
    file: "packages/core/src/test-parser.ts",
    before: "test.outcomeDeclarations.length > 0 ||",
    after: "false ||",
    occurrences: 1,
    witness: "[ASI-TEST-DEFAULT-OUTCOME]",
  },
  {
    id: "adaptive-completion-guard",
    file: "packages/core/src/session.ts",
    before: "if (closed) return [completedDiagnostic()];",
    after: "if (false) return [completedDiagnostic()];",
    occurrences: 1,
    witness: "adaptive model:",
  },
  {
    id: "import-shuffle",
    file: "packages/migrator/src/qti12-mappers.ts",
    before: "shuffle: choiceShuffle(response),",
    after: "shuffle: false,",
    occurrences: 2,
    witness: "choice fidelity:",
  },
  {
    id: "import-pinned-choice",
    file: "packages/migrator/src/qti12-mappers.ts",
    before: 'fixed: attr(label, "rshuffle")?.toLowerCase() === "no",',
    after: "fixed: false,",
    occurrences: 2,
    witness: "choice fidelity:",
  },
];
const files = [
  "packages/fixtures/src/challenges.test.ts",
  "packages/core/src/challenge-items.test.ts",
  "packages/core/src/compound-adaptive.test.ts",
  "packages/core/src/generated-adaptive.test.ts",
  "packages/core/src/advanced-processing.test.ts",
  "packages/core/src/graphic-scoring.test.ts",
  "packages/core/src/test-execution-profile.test.ts",
  "packages/core/src/assessment-routes.test.ts",
  "packages/core/src/test-checkpoint.test.ts",
  "packages/core/src/test-scoring-integrity.test.ts",
  "packages/core/src/response-domains.test.ts",
  "packages/core/src/processing-mapping.test.ts",
  "packages/transcoder/src/package-integrity.test.ts",
  "packages/transcoder/src/canvas-point-precision.test.ts",
  "packages/core/src/session-sequences.test.ts",
  "packages/core/src/feedback-template.test.ts",
  "packages/core/src/fractional-mapping.test.ts",
  "packages/core/src/attempt-corruption.test.ts",
  "packages/core/src/pci-preservation.test.ts",
  "packages/migrator/src/fractional-roundtrip.test.ts",
  "packages/migrator/src/interaction-grades.test.ts",
  "packages/migrator/src/multiple-response.test.ts",
  "packages/migrator/src/vendor-scoring.test.ts",
  "packages/migrator/src/cross-platform.test.ts",
  "packages/migrator/src/composite-scoring.test.ts",
  "packages/migrator/src/mixed-migration.test.ts",
  "packages/migrator/src/choice-semantic-matrix.test.ts",
  "packages/migrator/src/scoring-fidelity.test.ts",
];
const root = fileURLToPath(new URL("..", import.meta.url));
const temporary = await mkdtemp(join(tmpdir(), "qti3-semantic-mutations-"));
const evidence = [];
try {
  // Copy current sources, including uncommitted work, without ever editing the checkout.
  for (const name of [
    "packages",
    "tests",
    "examples",
    "vitest.config.ts",
    "package.json",
    "tsconfig.json",
    "tsconfig.base.json",
  ]) {
    await cp(join(root, name), join(temporary, name), {
      recursive: true,
      filter: (path) => !["node_modules", "dist", ".vite"].includes(basename(path)),
    });
  }
  await symlink(join(root, "node_modules"), join(temporary, "node_modules"), "dir");
  for (const name of await readdir(join(root, "packages"))) {
    const dependencies = join(root, "packages", name, "node_modules");
    if (existsSync(dependencies))
      await symlink(dependencies, join(temporary, "packages", name, "node_modules"), "dir");
  }
  const baseline = await run("baseline");
  if (
    baseline.exit !== 0 ||
    baseline.report.success !== true ||
    baseline.tests.length === 0 ||
    baseline.tests.some((test) => test.status !== "passed")
  )
    throw new Error("Semantic baseline failed; fix it before evaluating mutants.");
  const names = baseline.tests.map((test) => test.fullName).toSorted();
  for (const mutant of mutants) {
    const path = join(temporary, mutant.file);
    const original = await readFile(path, "utf8");
    if (original.split(mutant.before).length - 1 !== mutant.occurrences)
      throw new Error(`Mutation anchor drift: ${mutant.id}. Review the fault definition.`);
    let result;
    try {
      await writeFile(path, original.replaceAll(mutant.before, mutant.after));
      result = await run(mutant.id);
    } finally {
      await writeFile(path, original);
    }
    const sameTests =
      JSON.stringify(result.tests.map((test) => test.fullName).toSorted()) ===
      JSON.stringify(names);
    const failures = result.tests.filter((test) => test.status === "failed");
    const killed =
      sameTests &&
      result.exit === 1 &&
      result.tests.every((test) => ["passed", "failed"].includes(test.status)) &&
      failures.some((test) => test.fullName.includes(mutant.witness));
    evidence.push({
      id: mutant.id,
      status: killed ? "killed" : "survived-or-invalid",
      failures: failures.map((test) => test.fullName),
    });
    console.log(
      `${mutant.id}: ${killed ? "killed" : "SURVIVED OR INVALID"} (${failures.length} failing cases)`,
    );
  }
  const output = process.argv[2];
  if (output)
    await writeFile(
      resolve(output),
      JSON.stringify({ baselineCases: names.length, mutants: evidence }, null, 2) + "\n",
    );
  if (evidence.some((entry) => entry.status !== "killed"))
    throw new Error("Semantic mutation gate failed; review the report.");
} finally {
  await rm(temporary, { recursive: true, force: true });
}

async function run(name) {
  const reportPath = join(temporary, `${name}.json`);
  const processResult = spawnSync(
    process.execPath,
    [
      join(root, "node_modules/vitest/vitest.mjs"),
      "run",
      ...files,
      "--reporter=json",
      `--outputFile=${reportPath}`,
    ],
    {
      cwd: temporary,
      encoding: "utf8",
      timeout: 120_000,
      maxBuffer: 10 * 1024 * 1024,
      env: { ...process.env, QTI3_EXTENDED_SEMANTICS: "0" },
    },
  );
  if (processResult.error || processResult.signal)
    throw new Error(
      `Mutation run ${name} did not complete: ${processResult.error ?? processResult.signal}`,
    );
  let report;
  try {
    report = JSON.parse(await readFile(reportPath, "utf8"));
  } catch {
    throw new Error(`Missing mutation report for ${name}: ${processResult.stderr}`);
  }
  if (!Array.isArray(report.testResults)) throw new Error(`Invalid report for ${name}`);
  const tests = report.testResults.flatMap((file) => {
    if (!Array.isArray(file.assertionResults) || file.assertionResults.length === 0)
      throw new Error(`Test collection failed for ${name}: ${file.message}`);
    return file.assertionResults;
  });
  return { exit: processResult.status, report, tests };
}
