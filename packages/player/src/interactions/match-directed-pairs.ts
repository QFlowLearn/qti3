import type { QtiChoice, QtiInteraction, QtiValue } from "@longsightgroup/qti3-core";
import type { PlayerMessageResolver } from "../player-message-resolver.js";
import { createMatchDirectedPairList } from "./match-directed-pair-list.js";
import {
  createMatchDirectedPairState,
  type MatchDirectedPairState,
} from "./match-directed-pair-state.js";

export { directedPairKey, parseDirectedPair } from "./match-directed-pair-state.js";

export type MatchDirectedPairSelection = MatchDirectedPairState & {
  pairList: HTMLUListElement;
  renderPairs: () => void;
  numberFor: (pair: string) => number;
};

export function createMatchDirectedPairSelection(
  interaction: QtiInteraction,
  update: (value: QtiValue) => void,
  selectedPairs: string[],
  sources: QtiChoice[],
  targets: QtiChoice[],
  messages: PlayerMessageResolver,
  pairListAriaLabel: string,
  afterPairsChange: () => void,
  onListRemove: (pair: string, index: number) => void,
): MatchDirectedPairSelection {
  // Numbers belong to the rendered attempt. Keep QTI response order and identifiers intact.
  let numbers = new Map(selectedPairs.map((pair, index) => [pair, index + 1]));
  let previousNumbers = numbers;
  const numberFor = (pair: string) => numbers.get(pair)!;

  const list = createMatchDirectedPairList(
    pairListAriaLabel,
    messages,
    sources,
    targets,
    selectedPairs,
    numberFor,
    onListRemove,
  );

  const state = createMatchDirectedPairState({
    interaction,
    update,
    selectedPairs,
    validationHost: list.pairList,
    onChanged: () => {
      previousNumbers = numbers;
      const current = new Set(selectedPairs);
      numbers = new Map([...numbers].filter(([pair]) => current.has(pair)));
      const used = new Set(numbers.values());
      let next = 1;
      for (const pair of current) {
        if (numbers.has(pair)) continue;
        while (used.has(next)) next++;
        numbers.set(pair, next++);
      }
      afterPairsChange();
      list.render();
    },
  });

  return {
    ...state,
    numberFor,
    undoChange() {
      numbers = previousNumbers;
      state.undoChange();
    },
    pairList: list.pairList,
    renderPairs: list.render,
  };
}
