import type { Qti3ChoiceMapping } from "@longsightgroup/qti3-writer";
import { prepareQti12Feedback } from "./qti12-feedback.js";
import {
  qti12LabelIdentifier,
  qti12MetadataField,
  qti12ResponseIdentifiers,
} from "./qti12-classify.js";
import type { Qti12ItemClassification } from "./qti12-classify.js";
import { normalizeIdentifier } from "./text.js";
import { diagnostic } from "./diagnostics.js";
import type { QtiMigrationDiagnostic } from "./types.js";
import {
  attr,
  childElements,
  findAllDescendantsByLocalName,
  findDescendantByLocalName,
  localName,
  textOf,
  type XmlElement,
} from "./xml.js";

interface Qti12AnswerKey {
  readonly choiceMapping?: Qti3ChoiceMapping;
  readonly maximumScore?: number | undefined;
  readonly diagnostics?: readonly QtiMigrationDiagnostic[];
  readonly correct: ReadonlyMap<string, string[]>;
  readonly caseSensitive: ReadonlyMap<string, boolean>;
}
type PreparedQti12Scoring =
  | ({ readonly ok: true } & Qti12AnswerKey)
  | { readonly ok: false; readonly diagnostics: readonly QtiMigrationDiagnostic[] };

/** Accept only legacy scoring programs represented by the authoring model. */
export function prepareQti12Scoring(
  item: XmlElement,
  path: string,
  kind: Qti12ItemClassification["kind"],
): PreparedQti12Scoring {
  let sourceBank = false;
  for (let parent = item.parentNode; parent; parent = parent.parentNode) {
    if (parent.nodeName.split(":").pop()?.toLowerCase() === "objectbank") sourceBank = true;
  }
  const prepared = prepareQti12Feedback(item);
  if (!prepared.ok) return refuseScoring(path);
  const scoring = prepareScoringProgram(prepared.item, path, kind, sourceBank);
  if (!scoring.ok || !prepared.feedback) return scoring;
  return {
    ...scoring,
    diagnostics: [
      ...(scoring.diagnostics ?? []),
      diagnostic(
        "qti12_feedback_review",
        "warning",
        "Question content and scoring are retained. Source feedback remains in the original XML; configure its release and answer-specific explanations explicitly before delivery.",
        { path, sourceFormat: "qti12" },
      ),
    ],
  };
}

function prepareScoringProgram(
  item: XmlElement,
  path: string,
  kind: Qti12ItemClassification["kind"],
  sourceBank: boolean,
): PreparedQti12Scoring {
  const questionType = qti12MetadataField(item, "question_type");
  const canvasMultiple = questionType === "multiple_answers_question";
  if (canvasMultiple && kind !== "choice") return refuseScoring(path);
  const canvasChoice =
    kind === "choice" &&
    (canvasMultiple ||
      questionType === "multiple_choice_question" ||
      questionType === "true_false_question");
  const canvasText = kind === "textEntry" && questionType === "short_answer_question";
  if (canvasText) {
    const response = findDescendantByLocalName(item, "response_str");
    const fib = response && findDescendantByLocalName(response, "render_fib");
    if (
      !fib ||
      (attr(fib, "fibtype") ?? "String").toLowerCase() !== "string" ||
      Number(attr(fib, "rows") ?? 1) !== 1
    )
      return refuseScoring(path);
  }
  const canvasPercentage = canvasChoice || canvasText;
  const points = qti12MetadataField(item, "points_possible")?.trim();
  const fields = findAllDescendantsByLocalName(item, "qtimetadatafield").map((field) =>
    textOf(findDescendantByLocalName(field, "fieldlabel")).trim(),
  );
  const pointFields = fields.filter((label) => label === "points_possible").length;
  if (
    fields.filter((label) => label === "question_type").length > 1 ||
    pointFields > 1 ||
    (pointFields === 1 && points === undefined)
  )
    return refuseScoring(path);
  // An unassigned bank question still has an explicit 0..100 percentage program.
  // Retain that source scale for review; the host blocks acceptance until real points are assigned.
  const unassignedBankPoints =
    canvasChoice && sourceBank && (points === undefined || points === "");
  const maximumScore = unassignedBankPoints
    ? 100
    : canvasPercentage &&
        points &&
        /^(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?$/.test(points)
      ? Number(points)
      : undefined;
  if (canvasPercentage && (maximumScore === undefined || !Number.isFinite(maximumScore)))
    return refuseScoring(path);
  const award = canvasPercentage ? 100 : 1;
  // A generic answer key awards one point. Never silently discard a vendor scale.
  if (points !== undefined && !canvasPercentage && kind !== "essay" && kind !== "upload")
    return refuseScoring(path);
  const processing = findAllDescendantsByLocalName(item, "resprocessing");
  if (!processing.length)
    return canvasPercentage
      ? refuseScoring(path)
      : { ok: true, correct: new Map(), caseSensitive: new Map() }; // Missing keys remain subject to the explicit repair policy.
  const block = processing[0];
  if (processing.length !== 1 || !block) return refuseScoring(path);
  const children = childElements(block);
  if (children.some((child) => !["outcomes", "respcondition"].includes(localName(child))))
    return refuseScoring(path);
  const conditions = children.filter((child) => localName(child) === "respcondition");
  const canvasEssay =
    kind === "essay" &&
    (questionType === "essay_question" ||
      (qti12MetadataField(item, "cc_profile") === "cc.essay.v0p1" &&
        qti12MetadataField(item, "qmd_computerscored")?.toLowerCase() === "no"));
  if (canvasEssay || (kind === "upload" && questionType === "file_upload_question")) {
    const manualPoints = points === undefined ? undefined : Number(points);
    if (
      points !== undefined &&
      (!/^(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?$/.test(points) ||
        !Number.isFinite(manualPoints))
    )
      return refuseScoring(path);
    if (
      !supportedDefaults(block, 0) ||
      !conditions.every((condition) => {
        const conditionChildren = childElements(condition);
        if (
          conditionChildren.length !== 1 ||
          !conditionChildren[0] ||
          localName(conditionChildren[0]) !== "conditionvar"
        )
          return false;
        const predicates = childElements(conditionChildren[0]);
        const predicate = predicates[0];
        return (
          predicates.length === 1 &&
          predicate !== undefined &&
          localName(predicate) === "other" &&
          childElements(predicate).length === 0 &&
          !textOf(predicate).trim()
        );
      })
    )
      return refuseScoring(path);
    return {
      ok: true,
      correct: new Map(),
      caseSensitive: new Map(),
      maximumScore: manualPoints,
      diagnostics:
        manualPoints === undefined
          ? []
          : [
              diagnostic(
                "qti12_manual_points_review",
                "warning",
                `Manual grading is retained. Source maximum ${manualPoints} points is preserved in scorer guidance; configure the manual point ceiling in delivery.`,
                { path, sourceFormat: "qti12" },
              ),
            ],
    };
  }
  if (conditions.length === 0) {
    if (canvasPercentage || !supportedDefaults(block, 0)) return refuseScoring(path);
    return { ok: true, correct: new Map(), caseSensitive: new Map() };
  }
  if (kind === "essay" || kind === "upload" || kind === "unsupported") return refuseScoring(path);
  if (kind === "choice" && !questionType) {
    const response = findDescendantByLocalName(item, "response_lid");
    if (response && attr(response, "rcardinality")?.toLowerCase() === "multiple") {
      return additiveChoice(response, block, conditions) ?? refuseScoring(path);
    }
  }
  const condition = conditions[0];
  if (conditions.length !== 1 || !condition) return refuseScoring(path);
  if (!supportedDefaults(block, award)) return refuseScoring(path);
  if (canvasPercentage) {
    const declarations = findAllDescendantsByLocalName(block, "decvar");
    if (declarations.length !== 1 || Number(attr(declarations[0], "maxvalue")) !== 100)
      return refuseScoring(path);
  }
  const predicate = awardPredicate(condition, award);
  if (!predicate) return refuseScoring(path);
  const comparisons = canvasChoice
    ? canvasComparisons(item, predicate, canvasMultiple)
    : parseCondition(item, predicate);
  if (!comparisons || (canvasText && (comparisons.length !== 1 || !comparisons[0]?.value.trim())))
    return refuseScoring(path);
  const correct = new Map<string, string[]>();
  const caseSensitive = new Map<string, boolean>();
  for (const comparison of comparisons) {
    const answers = correct.get(comparison.identifier) ?? [];
    answers.push(comparison.value);
    correct.set(comparison.identifier, answers);
    caseSensitive.set(comparison.identifier, comparison.caseSensitive);
  }
  return {
    ok: true,
    correct,
    caseSensitive,
    maximumScore,
    diagnostics: [
      ...(canvasMultiple
        ? [
            diagnostic(
              "qti12_canvas_exact_set_review",
              "warning",
              "The Canvas XML awards full credit only for the exact answer set. Check the original quiz for partial credit or deductions before delivery.",
              { path, sourceFormat: "qti12" },
            ),
          ]
        : []),
      ...(unassignedBankPoints
        ? [
            diagnostic(
              "qti12_bank_points_unassigned",
              "warning",
              "This Canvas bank question has no assigned points. Its prompt, choices, answer key and original 0–100 percentage scoring scale are retained for review; 100 is not an assigned point ceiling. Assign points in the source bank or assessment and import again before delivery.",
              { path, sourceFormat: "qti12" },
            ),
          ]
        : []),
    ],
  };
}

// QTI 1.2 ASI §5. A multiple response can be mapped only when each
// selected label contributes independently, without early exit or clipping.
function additiveChoice(
  response: XmlElement,
  block: XmlElement,
  conditions: XmlElement[],
): PreparedQti12Scoring | undefined {
  const id = attr(response, "ident");
  const render = findDescendantByLocalName(response, "render_choice");
  const declarations = findAllDescendantsByLocalName(block, "decvar");
  const score = declarations[0];
  if (
    !id ||
    !render ||
    attr(render, "minnumber") !== null ||
    attr(render, "maxnumber") !== null ||
    declarations.length !== 1 ||
    !score ||
    !supportedDefaults(block, 0) ||
    attr(score, "vartype")?.toLowerCase() !== "decimal" ||
    attr(score, "defaultval") === null ||
    attr(score, "minvalue") !== null ||
    attr(score, "maxvalue") !== null ||
    attr(score, "cutvalue") !== null ||
    attr(score, "members") !== null
  )
    return undefined;
  const labels = new Set(
    findAllDescendantsByLocalName(render, "response_label").map((node) => attr(node, "ident")),
  );
  const points = new Map<string, number>();
  for (const condition of conditions) {
    const [predicate, action, ...extra] = childElements(condition);
    if (
      attr(condition, "continue")?.toLowerCase() !== "yes" ||
      !predicate ||
      !action ||
      extra.length ||
      localName(predicate) !== "conditionvar" ||
      localName(action) !== "setvar" ||
      childElements(action).length ||
      (attr(action, "varname") ?? "SCORE") !== "SCORE"
    )
      return undefined;
    const [comparison, ...others] = childElements(predicate);
    if (
      !comparison ||
      others.length ||
      localName(comparison) !== "varequal" ||
      childElements(comparison).length ||
      attr(comparison, "respident") !== id ||
      attr(comparison, "index") !== null ||
      (attr(comparison, "case") ?? "Yes").toLowerCase() !== "yes"
    )
      return undefined;
    const key = comparison.textContent ?? "";
    const operation = attr(action, "action")?.toLowerCase();
    const raw = textOf(action).trim();
    if (
      !key ||
      !labels.has(key) ||
      normalizeIdentifier(key) !== key ||
      points.has(key) ||
      (operation !== "add" && operation !== "subtract") ||
      !/^[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)$/.test(raw) ||
      !Number.isFinite(Number(raw))
    )
      return undefined;
    points.set(key, operation === "subtract" ? -Number(raw) : Number(raw));
  }
  const entries = Array.from(points, ([mapKey, mappedValue]) => ({ mapKey, mappedValue }));
  const correct = entries.filter((entry) => entry.mappedValue > 0).map((entry) => entry.mapKey);
  if (!correct.length) return undefined;
  return {
    ok: true,
    correct: new Map([[normalizeIdentifier(id), correct]]),
    caseSensitive: new Map(),
    choiceMapping: { defaultValue: 0, entries },
  };
}

function refuseScoring(path: string): PreparedQti12Scoring {
  return {
    ok: false,
    diagnostics: [
      diagnostic(
        "qti12_response_processing_unsupported",
        "error",
        "QTI 1.2 scoring or point metadata cannot be preserved by the supported conversion. Use an explicit zero-default answer key or independent additive multiple-choice rules.",
        { path, sourceFormat: "qti12" },
      ),
    ],
  };
}

function supportedDefaults(item: XmlElement, maximum: number): boolean {
  if (
    findAllDescendantsByLocalName(item, "outcomes").some((entry) =>
      childElements(entry).some((child) => localName(child) !== "decvar"),
    )
  )
    return false;
  return findAllDescendantsByLocalName(item, "decvar").every(
    (entry) =>
      (attr(entry, "varname") ?? "SCORE") === "SCORE" &&
      ["integer", "decimal", "scientific"].includes(
        (attr(entry, "vartype") ?? "Integer").toLowerCase(),
      ) &&
      Number(attr(entry, "defaultval") ?? "0") === 0 &&
      (attr(entry, "minvalue") === null || Number(attr(entry, "minvalue")) <= 0) &&
      (attr(entry, "maxvalue") === null || Number(attr(entry, "maxvalue")) >= maximum),
  );
}

function awardPredicate(condition: XmlElement, award: number): XmlElement | undefined {
  const children = childElements(condition);
  if (children.some((child) => !["conditionvar", "setvar"].includes(localName(child))))
    return undefined;
  const predicates = children.filter((child) => localName(child) === "conditionvar");
  const actions = children.filter((child) => localName(child) === "setvar");
  const action = actions[0];
  const predicate = predicates[0];
  if (
    predicates.length !== 1 ||
    actions.length !== 1 ||
    !action ||
    !predicate ||
    !["set", "add"].includes((attr(action, "action") ?? "Set").toLowerCase()) ||
    (attr(action, "varname") ?? "SCORE") !== "SCORE" ||
    childElements(action).length ||
    Number(textOf(action)) !== award
  )
    return undefined;
  return predicate;
}

// Canvas exports a conjunction containing one comparison per label. An omitted
// exclusion would allow extra answers, which QTI 3 match_correct would reject.
function canvasComparisons(
  item: XmlElement,
  predicate: XmlElement,
  multiple: boolean,
): PositiveComparison[] | undefined {
  const response = findDescendantByLocalName(item, "response_lid");
  const render = findDescendantByLocalName(response, "render_choice");
  const id = attr(response, "ident");
  if (
    !id ||
    !render ||
    (attr(response, "rcardinality") ?? "single").toLowerCase() !==
      (multiple ? "multiple" : "single") ||
    (multiple && (attr(render, "minnumber") !== null || attr(render, "maxnumber") !== null))
  )
    return undefined;
  const labels = new Map<string, string>();
  for (const [index, label] of findAllDescendantsByLocalName(render, "response_label").entries()) {
    const raw = attr(label, "ident");
    if (!raw || labels.has(raw)) return undefined;
    labels.set(raw, qti12LabelIdentifier(raw, index, "CHOICE"));
  }
  if (new Set(labels.values()).size !== labels.size) return undefined;
  const [root, ...extra] = childElements(predicate);
  if (!root || extra.length || (multiple && localName(root) !== "and")) return undefined;
  const terms = multiple ? childElements(root) : parsePositiveConjunction(root);
  if (!terms || (!multiple && terms.length !== 1)) return undefined;
  const keys: PositiveComparison[] = [];
  for (const term of terms) {
    const excluded = localName(term) === "not";
    const children = childElements(term);
    const test = excluded ? children[0] : term;
    if (
      !test ||
      (excluded && children.length !== 1) ||
      localName(test) !== "varequal" ||
      childElements(test).length ||
      attr(test, "respident") !== id ||
      attr(test, "index") !== null ||
      (attr(test, "case") ?? "yes").toLowerCase() !== "yes"
    )
      return undefined;
    const raw = test.textContent ?? "";
    const key = labels.get(raw);
    if (!key) return undefined;
    labels.delete(raw);
    if (!excluded)
      keys.push({
        identifier: qti12ResponseIdentifiers(id).source,
        value: key,
        caseSensitive: true,
      });
  }
  if (!keys.length || (multiple && labels.size !== 0)) return undefined;
  return keys;
}

function parseCondition(
  item: XmlElement,
  predicate: XmlElement,
): readonly PositiveComparison[] | undefined {
  const nodes = parsePositiveConjunction(predicate);
  if (!nodes) return undefined;
  const responses = ["response_lid", "response_str", "response_grp"].flatMap((tag) =>
    findAllDescendantsByLocalName(item, tag),
  );
  const comparisons = nodes.map((node) => parseComparison(node, responses));
  if (comparisons.some((entry) => entry === undefined)) return undefined;
  const parsed = comparisons.filter((entry) => entry !== undefined);
  const identifiers = new Set(parsed.map((entry) => entry.identifier));
  if (identifiers.size !== parsed.length || parsed.length !== responses.length) return undefined;
  return parsed;
}

interface PositiveComparison {
  readonly identifier: string;
  readonly value: string;
  readonly caseSensitive: boolean;
}

function parsePositiveConjunction(node: XmlElement): readonly XmlElement[] | undefined {
  const name = localName(node);
  const children = childElements(node);
  if (name === "varequal") return children.length === 0 ? [node] : undefined;
  if ((name !== "conditionvar" && name !== "and") || children.length === 0) return undefined;
  const terms = children.map(parsePositiveConjunction);
  if (terms.some((term) => term === undefined)) return undefined;
  return terms.flatMap((term) => term ?? []);
}

function parseComparison(
  node: XmlElement,
  responses: readonly XmlElement[],
): PositiveComparison | undefined {
  const identifier = attr(node, "respident");
  if (!identifier || attr(node, "index") !== null) return undefined;
  const response = responses.find((entry) => attr(entry, "ident") === identifier);
  if (!response || (attr(response, "rcardinality") ?? "Single").toLowerCase() !== "single")
    return undefined;
  const fib = findDescendantByLocalName(response, "render_fib");
  if (fib && Number(attr(fib, "rows") ?? "1") > 1) return undefined;
  // QTI 1.2 §5.7.24: varequal comparisons default to case-sensitive.
  const caseValue = (attr(node, "case") ?? "Yes").toLowerCase();
  if (caseValue !== "yes" && caseValue !== "no") return undefined;
  return {
    identifier: normalizeIdentifier(identifier),
    value: node.textContent ?? "",
    caseSensitive: caseValue === "yes",
  };
}
