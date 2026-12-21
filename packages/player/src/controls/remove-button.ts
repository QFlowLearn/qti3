import { trashIcon } from "../icons.js";
import type { PlayerMessageResolver } from "../player-message-resolver.js";

export function removeButton(
  label: string | null,
  messages: PlayerMessageResolver,
  ariaLabelKey: "removePair" | "removeOrderedChoice" = "removePair",
): HTMLButtonElement {
  const safeLabel = label?.trim() || messages.message("remove");
  return createRemoveButton(
    messages.message(ariaLabelKey, { label: safeLabel }),
    messages.message("remove"),
  );
}

export function matchRemoveButton(
  index: number,
  messages: PlayerMessageResolver,
  inline = false,
): HTMLButtonElement {
  const label = messages.message("matchRemovePair", { index });
  return createRemoveButton(label, label, inline ? "qti3-match-clear" : undefined);
}

function createRemoveButton(
  label: string,
  title: string,
  className = "qti3-icon-button qti3-remove-button",
) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = className;
  button.title = title;
  button.setAttribute("aria-label", label);
  button.append(trashIcon());
  return button;
}
