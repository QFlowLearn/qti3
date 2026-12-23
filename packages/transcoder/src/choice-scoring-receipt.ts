import type { QtiAssessmentItem } from "@longsightgroup/qti3-core";
import { usesChoiceTemplate } from "./choice-score-policy.js";
import { itemMaximumScore } from "./item-score.js";
import type { QtiTranscodeChoiceScoring, QtiTranscodeDiagnostic } from "./types.js";

type Source = QtiTranscodeChoiceScoring["source"];

function sourceRule(item: QtiAssessmentItem): Source {
  if (usesChoiceTemplate(item, "match_correct")) return { rule: "match-correct", correctPoints: 1 };
  const mapping = item.responseDeclarations[0]?.mapping;
  if (!mapping || !usesChoiceTemplate(item, "map_response")) return { rule: "custom" };
  const marks = new Map(mapping.entries.map((entry) => [entry.mapKey, entry.mappedValue]));
  const points = item.interactions[0]!.choices.map(
    (choice) => marks.get(choice.identifier) ?? mapping.defaultValue,
  );
  const lowerBound = Number(mapping.attributes["lower-bound"]);
  const upperBound = Number(mapping.attributes["upper-bound"]);
  return {
    rule: "point-mapping",
    points: points.toSorted((a, b) => a - b),
    ...(Number.isFinite(lowerBound) ? { lowerBound } : {}),
    ...(Number.isFinite(upperBound) ? { upperBound } : {}),
  };
}

function describeSource(source: Source): string {
  if (source.rule === "custom") return "The original scoring rules were replaced.";
  if (source.rule === "match-correct")
    return "The original item awards one point for an exact match.";
  const awards = [...new Set(source.points.filter((value) => value > 0))];
  const penalties = [...new Set(source.points.filter((value) => value < 0).map(Math.abs))];
  const parts = [];
  if (awards.length) parts.push(`awarded ${pointList(awards)}`);
  if (penalties.length) parts.push(`deducted ${pointList(penalties)}`);
  return parts.length
    ? `Individual choices originally ${parts.join(" and ")}.`
    : "All choices originally mapped to zero points.";
}

function pointList(values: number[]): string {
  return `${values.join(" or ")} ${values.length === 1 && values[0] === 1 ? "point" : "points"}`;
}

export function choiceScoringReceipt(
  item: QtiAssessmentItem,
  profile: "canvas-classic-quizzes@1" | "canvas-new-quizzes@1" | "moodle-xml@1",
  percentages: readonly number[] | undefined,
  diagnostics: readonly QtiTranscodeDiagnostic[],
): QtiTranscodeChoiceScoring {
  const source = sourceRule(item);
  const maximumPoints = itemMaximumScore(item);
  const maximum = pointList([maximumPoints]);
  const multiple = item.interactions[0]?.responseCardinality === "multiple";
  const rebuilt = diagnostics.some((d) => d.code.endsWith(".scoring.choice_rebuilt"));
  const status = rebuilt ? "rebuilt" : "preserved";
  if (profile === "moodle-xml@1") {
    if (!percentages) throw new Error("Missing exported Moodle choice percentages");
    const sorted = percentages.toSorted((a, b) => a - b);
    const summary = rebuilt
      ? `${describeSource(source)} Moodle now uses ${sorted.map((value) => value + "%").join(", ")} of the ${maximumPoints}-point maximum.`
      : `Moodle keeps the original scoring with a maximum of ${maximum}.`;
    return {
      source,
      status,
      exported: { rule: "answer-percentages", maximumPoints, percentages: sorted },
      summary,
      ...(rebuilt
        ? {
            review: multiple
              ? "Review the answer percentages in Moodle and try a response that includes a wrong choice."
              : "Check the full-credit answer and any partial credit in Moodle.",
          }
        : {}),
    };
  }
  const summary = `${rebuilt ? describeSource(source) + " " : ""}The Canvas XML awards ${maximum} for an exact match and zero otherwise.`;
  const review = multiple
    ? profile === "canvas-classic-quizzes@1"
      ? "Classic Quizzes can award partial credit. Preview a partial response and check deductions for wrong choices."
      : "Check the grading setting in New Quizzes. Select Exact Match to follow the XML."
    : rebuilt
      ? "Check the correct answer and point value in Canvas before publishing."
      : undefined;
  return {
    source,
    status,
    exported: { rule: "exact-match", maximumPoints },
    summary,
    ...(review ? { review } : {}),
  };
}
