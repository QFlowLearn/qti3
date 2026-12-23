import type { QtiAssessmentItem, QtiInteraction } from "@longsightgroup/qti3-core";

import { itemMaximumScore } from "./item-score.js";
import type { QtiTranscodeDiagnostic, QtiTranscodeScoringDisposition } from "./types.js";

/** Native profiles that rebuild choice scoring instead of copying response processing. */
export type NativeChoiceScoreProfile = "qti12" | "canvas" | "moodle";

const choiceRebuildWarning = {
  qti12: {
    code: "profile.qti12.scoring.choice_rebuilt",
    message:
      "QTI 1.2 choice scoring is rebuilt as all-or-nothing: a fully correct answer set earns one point. Authored point maxima, partial-credit mappings and custom response processing are not copied. Review scoring in the destination.",
  },
  canvas: {
    code: "profile.canvas.scoring.choice_rebuilt",
    message:
      "Canvas choice scoring is rebuilt as all-or-nothing: a fully correct answer set earns 100% of the exported question maximum. Authored partial-credit mappings and custom response processing are not copied. Review scoring in the destination.",
  },
  moodle: {
    code: "profile.moodle.xml.scoring.choice_rebuilt",
    message:
      "Moodle choice scoring is rebuilt from the answer key: correct answers receive equal point fractions, and multiple-answer wrong answers deduct points. Authored mappings and custom response processing are not copied. Review scoring in the destination.",
  },
} as const satisfies Record<
  NativeChoiceScoreProfile,
  { readonly code: string; readonly message: string }
>;

/**
 * Warn when an automatic native choice export replaces authored scoring.
 * Standard one-point match_correct is reproducible. Moodle multiple-answer is not:
 * wrong answers are rebuilt as point deductions.
 */
export function choiceScoreReconstructionWarnings(input: {
  readonly item: QtiAssessmentItem;
  readonly interaction: QtiInteraction | undefined;
  readonly scoring: QtiTranscodeScoringDisposition;
  readonly profile: NativeChoiceScoreProfile;
  readonly path?: string | undefined;
}): readonly QtiTranscodeDiagnostic[] {
  const interaction = input.interaction;
  if (interaction?.type !== "choice" || input.scoring !== "automatic") return [];
  const diagnostics: QtiTranscodeDiagnostic[] = [];
  if (!reproducesNativeChoiceScore(input.item, interaction, input.profile)) {
    const warning = choiceRebuildWarning[input.profile];
    diagnostics.push({
      code: warning.code,
      severity: "warning",
      message: warning.message,
      path: input.path,
    });
  }
  if (input.profile === "canvas" && interaction.responseCardinality === "multiple") {
    diagnostics.push({
      code: "profile.canvas.scoring.multiple_answers_review",
      severity: "warning",
      path: input.path,
      message:
        "The XML requires an exact answer set. Classic Quizzes awards partial credit with deductions. In New Quizzes, check that Exact Match is selected if you want all-or-nothing grading.",
    });
  }
  return diagnostics;
}

function reproducesNativeChoiceScore(
  item: QtiAssessmentItem,
  interaction: QtiInteraction,
  profile: NativeChoiceScoreProfile,
): boolean {
  if (profile === "moodle" && interaction.responseCardinality === "multiple") return false;
  return itemMaximumScore(item) === 1 && usesChoiceTemplate(item, "match_correct");
}

/** Inline rules can override the template and generated keys can vary by attempt. */
export function usesChoiceTemplate(
  item: QtiAssessmentItem,
  name: "match_correct" | "map_response",
): boolean {
  const processing = item.responseProcessing;
  const url = `https://purl.imsglobal.org/spec/qti/v3p0/rptemplates/${name}`;
  return (
    item.interactions.length === 1 &&
    item.interactions[0]?.responseIdentifier === "RESPONSE" &&
    item.responseDeclarations.length === 1 &&
    item.responseDeclarations[0]?.identifier === "RESPONSE" &&
    !item.adaptive &&
    !item.templateProcessing &&
    processing !== undefined &&
    (processing.template === url || processing.template === url + ".xml") &&
    processing.rules.length === 0 &&
    processing.conditions.length === 0 &&
    (processing.expressions?.length ?? 0) === 0
  );
}
