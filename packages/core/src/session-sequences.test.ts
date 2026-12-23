import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import {
  createItemSession,
  parseQtiXml,
  validateAssessmentItem,
  assertQtiAttemptStateV1,
} from "./index.js";

// QTI 3.0.1 ASI §§2.2,2.5: adaptive completion and repeated attempts.
// Independent model: each accepted scoring turn earns 1; finish permanently closes.
const xml = readFileSync(
  new URL("../../../tests/fixtures/semantic-pilots/adaptive.xml", import.meta.url),
  "utf8",
);
const actions = ["respond", "begin", "score", "finish", "suspend", "restore"] as const;
type Action = (typeof actions)[number];
// Exhaustive bounded enumeration: no random seed or sampled path can hide a failure.
// Shortest sequences run first, and the full sequence is the test's replay identifier.
function sequences(depth: number): Action[][] {
  let level: Action[][] = [[]];
  const result: Action[][] = [];
  for (let length = 1; length <= depth; length++) {
    level = level.flatMap((prefix) => actions.map((action) => [...prefix, action]));
    result.push(...level);
  }
  return result;
}
const depth = process.env.QTI3_EXTENDED_SEMANTICS === "1" ? 5 : 3;
it.each(sequences(depth).map((sequence) => [sequence.join(" → "), sequence] as const))(
  "[ASI-ADAPTIVE-SEQUENCES] adaptive model: %s",
  (_name, sequence) => {
    const parsed = parseQtiXml(xml);
    expect(parsed.diagnostics).toEqual([]);
    if (!parsed.document) throw new Error("Missing independent item fixture");
    expect(validateAssessmentItem(parsed.document).diagnostics).toEqual([]);
    let clock = 0;
    const environment = { now: () => clock };
    let session = createItemSession(parsed.document, undefined, environment);
    let activeMs = 0;
    let suspended = false;
    let pending = false;
    let closed = false;
    let earned = 0;
    for (const action of sequence) {
      clock += 1001;
      if (!closed && !suspended) activeMs += 1001;
      const before = session.serialize();
      expect(before.builtInVariables?.duration).toBe(activeMs / 1000);
      if (action === "restore") {
        const saved: unknown = JSON.parse(JSON.stringify(before));
        assertQtiAttemptStateV1(saved);
        clock += 5000; // Time without a running session is excluded.
        session = createItemSession(parsed.document, saved, environment);
        expect(session.serialize()).toEqual(before);
        continue;
      }
      let diagnostics;
      switch (action) {
        case "respond":
          diagnostics = session.respond("FINISH", false);
          break;
        case "begin":
          diagnostics = session.beginAttempt();
          break;
        case "suspend":
          diagnostics = session.setStatus("suspended");
          break;
        case "score":
          diagnostics = session.score().diagnostics;
          break;
        case "finish":
          diagnostics = session.score({ endAttemptResponseIdentifier: "FINISH" }).diagnostics;
          break;
      }
      if (closed) {
        expect(diagnostics).toContainEqual(
          expect.objectContaining({ code: "session.completed", severity: "error" }),
        );
        expect(session.serialize()).toEqual(before);
      } else {
        expect(diagnostics).toEqual([]);
        suspended = action === "suspend";
        if (action === "respond" || action === "begin") pending = true;
        if (action === "score" || action === "finish") {
          earned++;
          pending = false;
          expect(session.serialize().outcomes).toMatchObject({
            COUNT: earned,
            TIME: activeMs / 1000,
          });
        }
        if (action === "finish") closed = true;
      }
      // Each scored turn consumes one attempt. Repeated edits share one pending attempt.
      const state = session.serialize();
      expect(state.builtInVariables).toMatchObject({
        numAttempts: earned + Number(pending),
        attemptInProgress: pending,
        duration: activeMs / 1000,
      });
      expect(state.outcomes.SCORE).toBe(earned);
      expect(state.status).toBe(closed ? "completed" : suspended ? "suspended" : "interacting");
    }
  },
);

it.each(["uninterrupted", "serialize", "restore"])(
  "timed attempts: %s at 100 ms intervals",
  (mode) => {
    const { document } = parseQtiXml(xml);
    if (!document) throw new Error("Missing timed item");
    let time = 0;
    const environment = { now: () => time };
    let session = createItemSession(document, undefined, environment);
    expect(session.beginAttempt()).toEqual([]);
    for (time = 100; time < 1000; time += 100) {
      if (mode === "uninterrupted") continue;
      const snapshot = session.serialize();
      if (mode === "restore") {
        const saved: unknown = JSON.parse(JSON.stringify(snapshot));
        assertQtiAttemptStateV1(saved);
        session = createItemSession(document, saved, environment);
      }
    }
    const before = session.serialize();
    expect(before.builtInVariables?.duration).toBe(1);
    const invalid = session.score({ endAttemptResponseIdentifier: "UNKNOWN" });
    expect(invalid.diagnostics).toContainEqual(
      expect.objectContaining({ code: "session.endAttempt.identifier", severity: "error" }),
    );
    expect(invalid.state).toEqual(before);
    expect(session.serialize()).toEqual(before);
    const result = session.score();
    expect(result.diagnostics).toEqual([]);
    expect(result.outcomes).toMatchObject({ TIME: 1, COUNT: 1, SCORE: 1 });
  },
);

it.each([
  [1.001, 1.001],
  [1.0009999999999997, 1],
  [0.0009999999999999998, 0],
  [0.001, 0.001],
])("host duration %s reports %s seconds at millisecond precision", (duration, expected) => {
  const { document } = parseQtiXml(xml);
  if (!document) throw new Error("Missing timed item");
  const result = createItemSession(document, undefined, { duration }).score();
  expect(result.diagnostics).toEqual([]);
  expect(result.outcomes.TIME).toBe(expected);
});

it("keeps completed adaptive time frozen when the host clock is no longer available", () => {
  const { document } = parseQtiXml(xml);
  if (!document) throw new Error("Missing timed item");
  let clock = 20.9;
  const session = createItemSession(document, undefined, { now: () => clock });
  clock = 21.4;
  expect(session.beginAttempt()).toEqual([]);
  clock = 21.9;
  const finished = session.score({ endAttemptResponseIdentifier: "FINISH" });
  expect(finished.diagnostics).toEqual([]);
  expect(finished.outcomes.TIME).toBe(0.001);
  clock = NaN;
  expect(session.serialize()).toEqual(finished.state);
});
