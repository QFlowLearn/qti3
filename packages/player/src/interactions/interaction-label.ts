import type { QtiInteraction } from "@longsightgroup/qti3-core";
import { readableType } from "../interaction-support.js";
import type { PlayerMessageResolver } from "../player-message-resolver.js";

// Blanks in one sentence can inherit identical context, even across interaction types.
export function inlineBlankLabels(
  interactions: readonly QtiInteraction[],
  messages: PlayerMessageResolver,
) {
  const groups = new Map<string, QtiInteraction[]>();
  for (const interaction of interactions) {
    if (interaction.type !== "inlineChoice" && interaction.type !== "textEntry") continue;
    const label =
      interaction.attributes["aria-label"]?.trim() ||
      interaction.prompt ||
      interaction.contextText ||
      (interaction.type === "textEntry"
        ? messages.message("textResponseLabel")
        : interactionLabel(interaction));
    const group = groups.get(label) ?? [];
    group.push(interaction);
    groups.set(label, group);
  }
  const labels = new Map<QtiInteraction, string>();
  for (const [label, group] of groups) {
    for (const [index, interaction] of group.entries()) {
      labels.set(
        interaction,
        group.length === 1
          ? label
          : messages.message("inlineBlankPosition", {
              label,
              position: index + 1,
              total: group.length,
            }),
      );
    }
  }
  return labels;
}

export function interactionLabel(interaction: QtiInteraction): string {
  return interaction.prompt ?? interaction.contextText ?? readableType(interaction.type);
}

export function qtiSharedClassNames(value: string | undefined): string[] {
  return (value ?? "").split(/\s+/).filter((className) => className.startsWith("qti-"));
}
