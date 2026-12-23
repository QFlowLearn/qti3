import type { QtiInteraction } from "@longsightgroup/qti3-core";
import { itemMaximumScore } from "./item-score.js";
import type { NormalizedQti3Item } from "./source.js";
import type { QtiTranscodeDiagnostic } from "./types.js";

/** Both native short-answer writers emit case-sensitive keys without the source map. */
export function textEntryScoreWarnings(
  source: NormalizedQti3Item,
  interaction: QtiInteraction | undefined,
  profile: "canvas" | "moodle.xml",
): QtiTranscodeDiagnostic[] {
  if (interaction?.type !== "textEntry") return [];
  const declaration = source.item.responseDeclarations.find(
    (entry) => entry.identifier === interaction.responseIdentifier,
  );
  const mapping = declaration?.mapping;
  if (!mapping) return [];
  const [key] = mapping.entries;
  if (
    declaration.baseType === "string" &&
    mapping.defaultValue === 0 &&
    mapping.entries.length === 1 &&
    key &&
    key.mapKey === declaration.correctResponse &&
    key.mappedValue === itemMaximumScore(source.item) &&
    !["false", "0"].includes(key.attributes["case-sensitive"] ?? "")
  )
    return [];
  return [
    {
      code: `profile.${profile}.scoring.text_entry_rebuilt`,
      severity: "warning",
      path: source.sourcePath,
      message:
        "The exported short answer uses a case-sensitive text key for full credit. Review alternate answers, partial credit and numeric comparisons in the destination before delivery.",
    },
  ];
}
