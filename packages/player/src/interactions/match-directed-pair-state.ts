import type { QtiChoice, QtiInteraction, QtiValue } from "@longsightgroup/qti3-core";
import { reportMaximumResponseExceeded } from "../inline-validation.js";
import {
  associationMaximumResponses,
  choiceMatchLimitExceeded,
  choiceMatchMaximum,
  directedPairChoiceUseCount,
} from "../response-limits.js";

export function directedPairKey(source: QtiChoice, target: QtiChoice): string {
  return `${source.identifier} ${target.identifier}`;
}

export function parseDirectedPair(pair: string): [string, string] {
  const [source, target] = pair.split(" ");
  return [source ?? "", target ?? ""];
}

export type TogglePairResult =
  | { accepted: true; displaced: string[] }
  | { accepted: false; reason: "maximum" | "matchMax" };

type PairPreview =
  | { accepted: true; displaced: string[]; nextPairs: string[] }
  | Extract<TogglePairResult, { accepted: false }>;

export type MatchDirectedPairState = {
  undoChange: () => void;
  removePair: (pair: string) => string[];
  removePairsForSource: (source: QtiChoice) => string[];
  removePairsForTarget: (target: QtiChoice) => string[];
  previewPair: (source: QtiChoice, target: QtiChoice) => PairPreview;
  togglePair: (source: QtiChoice, target: QtiChoice) => TogglePairResult;
  pairFor: (source: QtiChoice, target: QtiChoice) => string;
};

export type CreateMatchDirectedPairStateOptions = {
  interaction: QtiInteraction;
  update: (value: QtiValue) => void;
  selectedPairs: string[];
  validationHost: HTMLElement;
  onChanged?: () => void;
};

export function createMatchDirectedPairState(
  options: CreateMatchDirectedPairStateOptions,
): MatchDirectedPairState {
  const { interaction, update, selectedPairs, validationHost, onChanged } = options;
  const maximum = associationMaximumResponses(interaction);

  const commit = () => {
    if (interaction.responseCardinality === "single") update(selectedPairs[0] ?? null);
    else update([...selectedPairs]);
  };

  let previousPairs: string[] | undefined;
  const finishMutation = (previous?: string[]) => {
    previousPairs = previous;
    onChanged?.();
    commit();
  };

  const replacePairs = (nextPairs: string[]) => {
    selectedPairs.splice(0, selectedPairs.length, ...nextPairs);
  };

  const pairFor = (source: QtiChoice, target: QtiChoice) => directedPairKey(source, target);

  const removeWhere = (matches: (pair: string) => boolean) => {
    const removed = selectedPairs.filter(matches);
    if (!removed.length) return removed;
    const previous = [...selectedPairs];
    replacePairs(previous.filter((pair) => !matches(pair)));
    finishMutation(previous);
    return removed;
  };

  const removePair = (pair: string) => removeWhere((existing) => existing === pair);
  const removePairsForSource = (source: QtiChoice) =>
    removeWhere((pair) => pair.startsWith(`${source.identifier} `));
  const removePairsForTarget = (target: QtiChoice) =>
    removeWhere((pair) => pair.endsWith(` ${target.identifier}`));

  const previewPair = (source: QtiChoice, target: QtiChoice): PairPreview => {
    const pair = pairFor(source, target);
    if (selectedPairs.includes(pair)) {
      return {
        accepted: true,
        displaced: [pair],
        nextPairs: selectedPairs.filter((entry) => entry !== pair),
      };
    }
    let nextPairs = interaction.responseCardinality === "single" ? [] : [...selectedPairs];
    if (choiceMatchMaximum(source) === 1) {
      nextPairs = nextPairs.filter((entry) => !entry.startsWith(`${source.identifier} `));
    }
    if (choiceMatchMaximum(target) === 1) {
      nextPairs = nextPairs.filter((entry) => !entry.endsWith(` ${target.identifier}`));
    }
    if (
      maximum !== undefined &&
      nextPairs.length >= maximum &&
      interaction.responseCardinality !== "single"
    ) {
      return { accepted: false, reason: "maximum" };
    }
    nextPairs.push(pair);
    if (
      choiceMatchLimitExceeded(source, directedPairChoiceUseCount(source, nextPairs, "either")) ||
      choiceMatchLimitExceeded(target, directedPairChoiceUseCount(target, nextPairs, "either"))
    ) {
      return { accepted: false, reason: "matchMax" };
    }
    const displaced = selectedPairs.filter((existing) => !nextPairs.includes(existing));
    return { accepted: true, displaced, nextPairs };
  };

  const togglePair = (source: QtiChoice, target: QtiChoice): TogglePairResult => {
    const result = previewPair(source, target);
    if (!result.accepted) {
      if (result.reason === "maximum" && maximum !== undefined)
        reportMaximumResponseExceeded(validationHost, interaction, maximum);
      return result;
    }
    const previous = [...selectedPairs];
    replacePairs(result.nextPairs);
    finishMutation(previous);
    return { accepted: true, displaced: result.displaced };
  };

  return {
    undoChange() {
      if (!previousPairs) return;
      replacePairs(previousPairs);
      finishMutation();
    },
    removePair,
    removePairsForSource,
    removePairsForTarget,
    previewPair,
    togglePair,
    pairFor,
  };
}
