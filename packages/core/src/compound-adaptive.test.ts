import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { validQtiDocument } from "../../../tests/fixtures/valid-qti-document.js";
import {
  assertQtiAttemptStateV1,
  createItemSession,
  processQtiAdaptiveItemTurn,
  visibleModalFeedback,
  type QtiAdaptiveTurnResult,
  type QtiAttemptStateV1,
} from "./index.js";

const itemXml = readFileSync(
  new URL("../../../tests/fixtures/semantic-pilots/compound-adaptive.xml", import.meta.url),
  "utf8",
);
const document = validQtiDocument(itemXml);

type Answer = "FOUR" | "SIX" | "FIVE";
type Step = [
  action: Answer | "HINT",
  last: Answer | null,
  helped: boolean,
  score: number,
  guide: string[],
];
const wrong: Step = ["FOUR", "FOUR", false, 0, ["RETRY"]];
const hint: Step = ["HINT", null, true, 0, ["HELP"]];
const early = ["CLOSED", "SOLVED", "EARLY"];
const solved = ["CLOSED", "SOLVED"];
const limit = ["CLOSED", "LIMIT"];
// The second turn isolates the score boundary. The third isolates the attempt limit.
// Automatic help for a repeated answer carries no requested-hint penalty.
const journeys: [string, Step[]][] = [
  ["first answer", [["FIVE", null, false, 2, early]]],
  ["revision before the deadline", [wrong, ["FIVE", "FOUR", false, 2, early]]],
  ["hint before correction", [hint, ["FIVE", null, true, 1, solved]]],
  [
    "repeated wrong answer then success",
    [wrong, ["FOUR", "FOUR", false, 0, ["RETRY", "HELP"]], ["FIVE", "FOUR", false, 2, solved]],
  ],
  [
    "changed answer then exhaustion",
    [wrong, ["SIX", "SIX", false, 0, ["RETRY"]], ["FOUR", "SIX", false, 0, limit]],
  ],
  [
    "hint retains previous answer",
    [wrong, ["HINT", "FOUR", true, 0, ["HELP"]], ["FIVE", "FOUR", true, 1, solved]],
  ],
  [
    "last turn hint cannot bypass closure",
    [hint, ["FOUR", "FOUR", true, 0, ["RETRY"]], ["HINT", "FOUR", true, 0, limit]],
  ],
];

const messages = {
  START: "Try without a hint first.",
  HELP: "Count the factors.",
  RETRY: "Choose another number.",
  SOLVED: "Correct answer.",
  EARLY: "Full credit within two turns.",
  LIMIT: "No more turns.",
};

function candidate(turn: QtiAdaptiveTurnResult, guide: string[]) {
  expect(turn.diagnostics).toEqual([]);
  expect(turn.ok).toBe(true);
  if (!turn.candidateSafeXml || !turn.state) throw new Error("Expected a materialized turn");
  const xml = turn.candidateSafeXml;
  expect(xml).not.toMatch(/<qti-(?:response-processing|correct-response|default-value)\b/);
  for (const [id, message] of Object.entries(messages)) {
    expect(xml.includes(message)).toBe(guide.includes(id));
  }
  expect(xml.includes("You can still answer.")).toBe(!guide.includes("CLOSED"));
  return turn.state;
}
function snapshot(state: QtiAttemptStateV1) {
  const saved: unknown = JSON.parse(JSON.stringify(state));
  assertQtiAttemptStateV1(saved);
  return saved;
}
it.each(journeys)("compound adaptive: %s", (_name, steps) => {
  let session = createItemSession(document);
  let prior = candidate(processQtiAdaptiveItemTurn({ itemXml }), ["START"]);
  for (const [index, [action, last, helped, score, guide]] of steps.entries()) {
    const trigger = action === "HINT" ? { endAttemptResponseIdentifier: "HINT" } : {};
    if (action !== "HINT") expect(session.respond("ANSWER", action)).toEqual([]);
    const result = session.score(trigger);
    expect(result.diagnostics).toEqual([]);
    const turn = processQtiAdaptiveItemTurn({
      itemXml,
      priorState: snapshot(prior),
      ...trigger,
      ...(action === "HINT" ? {} : { trustedResponses: { ANSWER: action } }),
    });
    prior = candidate(turn, guide);
    const expected = {
      SCORE: score,
      LAST: last,
      HELPED: helped,
      GUIDE: guide,
      completionStatus: index === steps.length - 1 ? "completed" : "unknown",
    };
    for (const state of [result.state, prior]) {
      expect(state.outcomes).toMatchObject(expected);
      expect(state.builtInVariables?.numAttempts).toBe(index + 1);
      expect(state.responses.HINT).toBe(action === "HINT");
      expect(state.responseProcessingCompleted).toBe(true);
      expect(state.status).toBe(index === steps.length - 1 ? "completed" : "interacting");
      expect(
        visibleModalFeedback(document.item, state.outcomes).map((entry) => entry.identifier),
      ).toEqual(guide.filter((id) => ["RETRY", "SOLVED", "EARLY", "LIMIT"].includes(id)));
    }
    const refresh = processQtiAdaptiveItemTurn({ itemXml, priorState: snapshot(prior) });
    expect(candidate(refresh, guide)).toEqual(prior);
    session = createItemSession(document, snapshot(result.state));
    expect(session.serialize().outcomes).toMatchObject(expected);
  }
  const before = session.serialize();
  expect(session.score({ endAttemptResponseIdentifier: "HINT" }).diagnostics).toContainEqual(
    expect.objectContaining({ code: "session.completed" }),
  );
  expect(session.serialize()).toEqual(before);
  const rejected = processQtiAdaptiveItemTurn({
    itemXml,
    priorState: prior,
    trustedResponses: { ANSWER: "SIX" },
  });
  expect(rejected.ok).toBe(false);
  expect(rejected.candidateSafeXml).toBeUndefined();
});
