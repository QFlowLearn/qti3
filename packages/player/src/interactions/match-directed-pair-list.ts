import type { QtiChoice } from "@longsightgroup/qti3-core";
import type { PlayerMessageResolver } from "../player-message-resolver.js";
import { createAssociationPairChip } from "./pair-chip.js";
import { parseDirectedPair } from "./match-directed-pair-state.js";

export function matchNumber(number: number): HTMLElement {
  const badge = document.createElement("span");
  badge.className = "qti3-match-number";
  badge.textContent = `${number} `;
  return badge;
}

export function createMatchDirectedPairList(
  pairListAriaLabel: string,
  messages: PlayerMessageResolver,
  sources: QtiChoice[],
  targets: QtiChoice[],
  selectedPairs: string[],
  numberFor: (pair: string) => number,
  onRemove: (pair: string, index: number) => void,
): {
  pairList: HTMLUListElement;
  render: () => void;
} {
  const pairList = document.createElement("ul");
  pairList.className = "qti3-pair-list";
  pairList.setAttribute("aria-label", pairListAriaLabel);

  const render = () => {
    pairList.replaceChildren(
      ...selectedPairs
        .toSorted((a, b) => numberFor(a) - numberFor(b))
        .map((pair, index) => {
          const [source, target] = parseDirectedPair(pair);
          const sourceChoice = sources.find((choice) => choice.identifier === source);
          const targetChoice = targets.find((choice) => choice.identifier === target);
          const chip = createAssociationPairChip({
            directed: true,
            pairNumber: numberFor(pair),
            source: {
              choice: sourceChoice,
              label: sourceChoice?.text || source,
            },
            target: {
              choice: targetChoice,
              label: targetChoice?.text || target,
            },
            messages,
            onRemove: () => onRemove(pair, index),
          });
          chip.prepend(matchNumber(numberFor(pair)));
          return chip;
        }),
    );
  };

  return { pairList, render };
}
