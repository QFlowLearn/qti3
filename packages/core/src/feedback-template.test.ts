import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { validQtiDocument } from "../../../tests/fixtures/valid-qti-document.js";
import { assertQtiAttemptStateV1, createItemSession, visibleModalFeedback } from "./index.js";

const xml = readFileSync(
  new URL("../../../tests/fixtures/semantic-pilots/feedback-template.xml", import.meta.url),
  "utf8",
);

// The two replay seeds exercise opposite routes. The visible instruction, initial
// guidance and answer must agree throughout the lifetime of each generated item.
for (const [seed, replacement, right, wrong] of [
  ["route-1", "route-2", "SOUTH", "NORTH"],
  ["route-2", "route-1", "NORTH", "SOUTH"],
] as const) {
  it.each([false, true])(`feedback replay: ${right} route, suspended=%s`, (suspended) => {
    const document = validQtiDocument(xml);
    let session = createItemSession(document, undefined, {
      randomSeed: seed,
      presentationSeed: seed,
    });
    const presentation = session.presentation();
    expect(presentation.ok).toBe(true);

    function checkpoint(guide: string, score: number, attempts: number, completed: boolean) {
      if (suspended && !completed) expect(session.setStatus("suspended")).toEqual([]);
      const saved: unknown = JSON.parse(JSON.stringify(session.serialize()));
      assertQtiAttemptStateV1(saved);
      session = createItemSession(document, saved, {
        randomSeed: replacement,
        presentationSeed: replacement,
      });
      const state = session.serialize();
      expect(state).toEqual(saved);
      expect(state.templateValues?.ROUTE).toBe(right);
      expect(session.presentation()).toEqual(presentation);
      expect(session.correctResponses().RESPONSE).toBe(right);
      expect(session.initialOutcomeValue("GUIDE")).toBe(right);
      expect(state.outcomes).toMatchObject({ GUIDE: guide, SCORE: score });
      expect(state.builtInVariables?.numAttempts).toBe(attempts);
      expect(state.responseProcessingCompleted).toBe(guide !== right);
      expect(
        visibleModalFeedback(document.item, state.outcomes).map((entry) => entry.identifier),
      ).toEqual(guide === right ? [] : [guide]);
    }

    checkpoint(right, 0, 0, false);
    expect(session.respond("RESPONSE", wrong)).toEqual([]);
    checkpoint(right, 0, 1, false);
    expect(session.score().diagnostics).toEqual([]);
    checkpoint("WRONG", 0, 1, false);
    // An edit starts another attempt but does not trigger new feedback.
    expect(session.respond("RESPONSE", right)).toEqual([]);
    checkpoint("WRONG", 0, 2, false);
    expect(session.presentationResponse("RESPONSE")).toBe(right);
    expect(session.score().diagnostics).toEqual([]);
    checkpoint("RIGHT", 1, 2, false);
    expect(session.respond("RESPONSE", null)).toEqual([]);
    expect(session.score().diagnostics).toEqual([]);
    expect(session.setStatus("completed")).toEqual([]);
    checkpoint("WRONG", 0, 3, true);
  });
}
