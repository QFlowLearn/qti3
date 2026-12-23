import type { QtiChoice } from "@longsightgroup/qti3-core";
import { choiceSelector } from "../interaction-support.js";
import { matchRemoveButton, removeButton } from "../controls/remove-button.js";
import type { PlayerMessageResolver } from "../player-message-resolver.js";
import { choiceVisualNodes, hasRichChoiceContent } from "./shared.js";

export interface AssociationPairEndpoint {
  choice: QtiChoice | undefined;
  label: string;
}

export interface AssociationPairChipOptions {
  source: AssociationPairEndpoint;
  target: AssociationPairEndpoint;
  messages: PlayerMessageResolver;
  directed?: boolean;
  pairNumber?: number;
  onRemove: () => void;
}

export function createAssociationPairChip(options: AssociationPairChipOptions): HTMLLIElement {
  const { source, target, messages, onRemove } = options;
  const item = document.createElement("li");
  item.className = "qti3-pair-chip";
  const text = document.createElement("span");
  if (options.directed) {
    text.className = "qti3-pair-chip-label";
    const from = document.createElement("span");
    const to = document.createElement("span");
    appendPairChoiceVisual(from, source);
    appendPairChoiceVisual(to, target);
    const arrow = document.createElement("span");
    arrow.className = "qti3-pair-arrow";
    arrow.setAttribute("aria-hidden", "true");
    arrow.textContent = "→";
    text.append(from, arrow, to);
  } else {
    appendAssociationPairLabelVisual(text, source, target);
  }
  const remove =
    options.pairNumber === undefined
      ? removeButton(
          messages.message("associationPairLabel", { source: source.label, target: target.label }),
          messages,
        )
      : matchRemoveButton(options.pairNumber, messages);
  if (options.pairNumber !== undefined) {
    // Tab navigation skips the two statements preceding the list's remove control.
    remove.setAttribute("aria-description", `${source.label} — ${target.label}`);
  }
  remove.addEventListener("click", onRemove);
  item.append(text, remove);
  return item;
}

function appendAssociationPairLabelVisual(
  parent: HTMLElement,
  source: AssociationPairEndpoint,
  target: AssociationPairEndpoint,
): void {
  parent.className = "qti3-pair-chip-label";
  appendPairChoiceVisual(parent, source);
  parent.append(document.createTextNode(" to "));
  appendPairChoiceVisual(parent, target);
}

function appendPairChoiceVisual(parent: HTMLElement, endpoint: AssociationPairEndpoint): void {
  if (endpoint.choice && (hasRichChoiceContent(endpoint.choice) || endpoint.choice.asset?.data)) {
    parent.append(
      ...choiceVisualNodes(endpoint.choice).filter(
        (node) => node.nodeType !== Node.TEXT_NODE || Boolean(node.textContent?.trim()),
      ),
    );
    return;
  }
  parent.append(document.createTextNode(endpoint.label));
}

// Removing a pair rebuilds every chip. Keep the same slot, then the previous
// one, and return to the source when no removal controls remain.
export function removeFocusedPair(
  list: HTMLElement,
  bank: HTMLElement,
  source: string,
  remove: () => void,
) {
  const buttons = () => Array.from(list.querySelectorAll("button"));
  const index = buttons().findIndex((button) => button.matches(":focus"));
  remove();
  if (index < 0) return;
  const remaining = buttons();
  const next =
    remaining[index] ??
    remaining.at(-1) ??
    bank.querySelector<HTMLButtonElement>(`button${choiceSelector(source)}`);
  next?.focus();
}
