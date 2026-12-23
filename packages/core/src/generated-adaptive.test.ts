import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { validQtiDocument } from "../../../tests/fixtures/valid-qti-document.js";
import {
  assertQtiAttemptStateV1,
  createItemSession,
  processQtiAdaptiveItemTurn,
  type QtiAttemptStateV1,
} from "./index.js";

const itemXml = readFileSync(
  new URL("../../../tests/fixtures/semantic-pilots/generated-adaptive.xml", import.meta.url),
  "utf8",
);
const document = validQtiDocument(itemXml);

function snapshot(state: QtiAttemptStateV1) {
  const saved: unknown = JSON.parse(JSON.stringify(state));
  assertQtiAttemptStateV1(saved);
  return saved;
}

// Six earns partial credit on the first variant and full credit on the second.
for (const [seed, replacement, start, next, answer] of [
  ["route-1", "route-2", 5, 6, 7],
  ["route-2", "route-1", 4, 5, 6],
] as const) {
  const messages = {
    PARTIAL: "One more step.",
    HELP: `The first step reaches ${next}.`,
    RETRY: "Try again.",
    SOLVED: "Both steps complete.",
  };
  type Step = [number | "hint", keyof typeof messages, number, boolean];
  const journeys: [string, Step[]][] = [
    [
      "unaided",
      [
        [next, "PARTIAL", 1, false],
        [answer, "SOLVED", 3, false],
      ],
    ],
    [
      "assisted",
      [
        [next, "PARTIAL", 1, false],
        ["hint", "HELP", 1, true],
        [0, "RETRY", 1, true],
        [answer, "SOLVED", 2, true],
      ],
    ],
  ];
  it.each(journeys)(`[ASI-GENERATED-ADAPTIVE] start ${start}, %s`, (_, steps) => {
    let session = createItemSession(document, undefined, { randomSeed: seed });
    let prior = session.serialize();

    function refresh(guide: keyof typeof messages | null) {
      const turn = processQtiAdaptiveItemTurn({ itemXml, priorState: snapshot(prior) });
      expect(turn.diagnostics).toEqual([]);
      expect(turn.state).toEqual(prior);
      const xml = turn.candidateSafeXml;
      expect(xml).toContain(`Start at ${start} and count up twice.`);
      expect(xml).not.toMatch(
        /<qti-(?:template-processing|response-processing|correct-response|default-value|printed-variable)\b/,
      );
      for (const [id, message] of Object.entries(messages)) {
        expect(xml?.includes(message)).toBe(id === guide);
      }
    }

    refresh(null);
    for (const [index, [action, guide, score, helped]] of steps.entries()) {
      const trigger = action === "hint" ? { endAttemptResponseIdentifier: "HINT" } : {};
      if (action !== "hint") expect(session.respond("ANSWER", action)).toEqual([]);
      const result = session.score(trigger);
      expect(result.diagnostics).toEqual([]);
      const turn = processQtiAdaptiveItemTurn({
        itemXml,
        priorState: snapshot(prior),
        ...trigger,
        ...(action === "hint" ? {} : { trustedResponses: { ANSWER: action } }),
      });
      expect(turn.diagnostics).toEqual([]);
      if (!turn.ok || !turn.state) throw new Error("Missing adaptive turn");
      prior = turn.state;
      expect(turn.score).toBe(score);
      const done = guide === "SOLVED";
      for (const state of [result.state, prior]) {
        expect(state).toMatchObject({
          templateValues: { START: start, NEXT: next },
          responses: { ANSWER: action === "hint" ? next : action, HINT: action === "hint" },
          outcomes: {
            SCORE: score,
            GUIDE: guide,
            HELPED: helped,
            completionStatus: done ? "completed" : "unknown",
          },
          builtInVariables: { numAttempts: index + 1 },
          status: done ? "completed" : "interacting",
        });
      }
      refresh(guide);
      if (!done) expect(session.setStatus("suspended")).toEqual([]);
      session = createItemSession(document, snapshot(session.serialize()), {
        randomSeed: replacement,
      });
      expect(session.correctResponses().ANSWER).toBe(answer);
      expect(session.serialize().outcomes).toEqual(result.state.outcomes);
    }
  });
}
