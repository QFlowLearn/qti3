import type { QtiAssessmentItem, QtiInteraction } from "@longsightgroup/qti3-core";
import { itemMaximumScore } from "./item-score.js";

// The XML writer keeps seven decimal places in percentages. Multiplying
// the point ratio by 10^(2 + 7) must therefore give a whole number.
function percentage(points: number, maximum: number): number | undefined {
  if (!Number.isFinite(points) || Math.abs(points) > maximum) return undefined;
  if (points === 0) return 0;
  const [mark, markExponent] = points.toExponential().split("e");
  const [total, totalExponent] = maximum.toExponential().split("e");
  const digits = mark!.replace("-", "").replace(".", "");
  const divisor = total!.replace(".", "");
  const shift =
    2 + 7 + Number(markExponent) - Number(totalExponent) + divisor.length - digits.length;
  if (shift < 0) return undefined;
  const numerator = BigInt(digits) * 10n ** BigInt(shift);
  const denominator = BigInt(divisor);
  if (numerator % denominator !== 0n) return undefined;
  return (Math.sign(points) * Number(numerator / denominator)) / 1e7;
}

/** Return percentages in presentation order only for a static, bounded map_response. */
export function moodleChoiceFractions(
  item: QtiAssessmentItem,
  interaction: QtiInteraction,
): number[] | undefined {
  const processing = item.responseProcessing;
  const declaration = item.responseDeclarations[0];
  const mapping = declaration?.mapping;
  const maximum = itemMaximumScore(item);
  if (
    interaction.type !== "choice" ||
    interaction.responseIdentifier !== "RESPONSE" ||
    item.responseDeclarations.length !== 1 ||
    declaration?.identifier !== "RESPONSE" ||
    declaration.baseType !== "identifier" ||
    item.adaptive ||
    item.templateProcessing ||
    !mapping ||
    !processing ||
    ![
      "https://purl.imsglobal.org/spec/qti/v3p0/rptemplates/map_response",
      "https://purl.imsglobal.org/spec/qti/v3p0/rptemplates/map_response.xml",
    ].includes(processing.template ?? "") ||
    processing.rules.length ||
    processing.conditions.length ||
    processing.expressions?.length ||
    Number(interaction.attributes["min-choices"] ?? 0) > 0 ||
    maximum <= 0 ||
    Number(mapping.attributes["lower-bound"]) !== 0 ||
    Number(mapping.attributes["upper-bound"]) !== maximum
  )
    return undefined;
  const single = declaration.cardinality === "single";
  const limit = Number(interaction.attributes["max-choices"] ?? 1);
  if (
    !single &&
    (declaration.cardinality !== "multiple" || (limit !== 0 && limit < interaction.choices.length))
  )
    return undefined;

  const marks = new Map(mapping.entries.map((entry) => [entry.mapKey, entry.mappedValue]));
  if (marks.size !== mapping.entries.length) return undefined;
  const fractions: number[] = [];
  for (const choice of interaction.choices) {
    const fraction = percentage(marks.get(choice.identifier) ?? mapping.defaultValue, maximum);
    if (fraction === undefined || (single && fraction < 0)) return undefined;
    fractions.push(fraction);
  }
  if (single) return fractions.filter((f) => f === 100).length === 1 ? fractions : undefined;
  const positive = fractions.reduce((sum, f) => sum + Math.max(0, f), 0);
  return Math.abs(positive - 100) <= 0.0001 ? fractions : undefined;
}
