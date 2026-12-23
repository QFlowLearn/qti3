import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { requireTestResult } from "../../../tests/fixtures/test-result.js";
import { validQtiDocument } from "../../../tests/fixtures/valid-qti-document.js";
import {
  assertQtiAttemptStateV1,
  createItemSession,
  parseQtiTest,
  restoreQtiTestSession,
  snapshotQtiTestSession,
  startQtiTest,
  submitQtiTestAnswer,
  type QtiTestSession,
} from "./index.js";

function fixture(name: string) {
  return readFileSync(
    new URL(`../../../tests/fixtures/semantic-pilots/${name}.xml`, import.meta.url),
    "utf8",
  );
}
const test = requireTestResult(parseQtiTest(fixture("assessment-routes")));

function resume(session: QtiTestSession) {
  const saved: unknown = JSON.parse(JSON.stringify(snapshotQtiTestSession(session)));
  expect(saved).toEqual({ version: 1, testIdentifier: "routes", submissions: session.submissions });
  const restored = requireTestResult(restoreQtiTestSession(test, saved));
  expect(restored).toStrictEqual(session);
  return restored;
}

type Step = [
  item: string,
  score: number,
  next: string | null,
  entry: number,
  path: number | null,
  total: number,
  pass: boolean,
];
const routes: Record<string, Step[]> = {
  "strict cutoff falls through": [
    ["A", 0.1, "B", 0.1, null, 0.1, false],
    ["B", 0.2, "LOW", 0.3, null, 0.3, false],
    ["LOW", 0.4, "FINAL", 0.3, 0.4, 0.7, false],
    ["FINAL", 0.3, null, 0.3, 0.4, 1, true],
  ],
  "inclusive cutoff takes the first matching branch": [
    ["A", 0.1, "B", 0.1, null, 0.1, false],
    ["B", 0.7, "HIGH", 0.8, null, 0.8, false],
    ["HIGH", -0.2, "FINAL", 0.8, -0.2, 0.6, false],
    ["FINAL", 0.4, null, 0.8, -0.2, 1, true],
  ],
  "penalty reverses a provisional pass before early exit": [
    ["A", 1, "B", 1, null, 1, true],
    ["B", -0.7, "LOW", 0.3, null, 0.3, false],
    ["LOW", 0, null, 0.3, 0, 0.3, false],
  ],
  "genuine credit above the cutoff goes to standard": [
    ["A", 0.1, "B", 0.1, null, 0.1, false],
    ["B", 0.2000000000000001, "MID", 0.3000000000000001, null, 0.3000000000000001, false],
    ["MID", 0.1, "FINAL", 0.3000000000000001, 0.1, 0.4000000000000001, false],
    ["FINAL", 0, null, 0.3000000000000001, 0.1, 0.4000000000000001, false],
  ],
};

for (const [name, steps] of Object.entries(routes)) {
  it(`assessment route: ${name}`, () => {
    let session = requireTestResult(startQtiTest(test));
    expect(session.outcomes).toEqual({ ENTRY: null, PATH: null, TOTAL: null, PASS: null });
    const history = [];
    for (const [itemRef, score, next, ENTRY, PATH, TOTAL, PASS] of steps) {
      expect(session).toMatchObject({ status: "active", currentItemRef: itemRef });
      const submission = { itemRef, score };
      const restored = resume(session);
      session = requireTestResult(submitQtiTestAnswer(test, session, submission));
      expect(requireTestResult(submitQtiTestAnswer(test, restored, submission))).toStrictEqual(
        session,
      );
      history.push(submission);
      expect(session.submissions).toEqual(history);
      expect(session.outcomes).toEqual({ ENTRY, PATH, TOTAL, PASS });
      expect(session.status === "active" ? session.currentItemRef : null).toBe(next);
    }
    expect(resume(session).status).toBe("completed");
  });
}

it("assessment suspension keeps the current item draft out of committed scores", () => {
  const initial = requireTestResult(startQtiTest(test));
  const active = requireTestResult(
    submitQtiTestAnswer(test, initial, { itemRef: "A", score: 0.1 }),
  );
  const document = validQtiDocument(fixture("fractional-dropdown"));
  const item = createItemSession(document);
  expect(item.respond("SECOND", "B")).toEqual([]);
  expect(item.setStatus("suspended")).toEqual([]);
  const draft: unknown = JSON.parse(JSON.stringify(item.serialize()));
  assertQtiAttemptStateV1(draft);
  const restored = resume(active);
  expect(restored).toMatchObject({ currentItemRef: "B", outcomes: { TOTAL: 0.1 } });
  const resumed = createItemSession(document, draft);
  expect(resumed.serialize()).toMatchObject({ status: "suspended", responses: { SECOND: "B" } });
  const result = resumed.score();
  expect(result.diagnostics).toEqual([]);
  const score = result.outcomes.SCORE;
  expect(score).toBe(0.2);
  if (typeof score !== "number") throw new Error("Missing item score");
  const answer = { itemRef: "B", score };
  const advanced = requireTestResult(submitQtiTestAnswer(test, restored, answer));
  expect(advanced).toMatchObject({ currentItemRef: "LOW", outcomes: { TOTAL: 0.3 } });
  expect(submitQtiTestAnswer(test, advanced, answer)).toMatchObject({
    ok: false,
    diagnostics: [{ code: "test.session.frontier" }],
  });
});

it("assessment navigation rejects skips, repeats, alternate branches and answers after EXIT_TEST", () => {
  let session = requireTestResult(startQtiTest(test));
  for (const [invalid, current] of [
    ["B", "A"],
    ["A", "B"],
    ["HIGH", "LOW"],
    ["FINAL", null],
  ] as const) {
    const saved = snapshotQtiTestSession(session);
    const answer = { itemRef: invalid, score: 1 };
    const error = { ok: false, diagnostics: [{ code: "test.session.frontier" }] };
    expect(submitQtiTestAnswer(test, session, answer)).toMatchObject(error);
    expect(
      restoreQtiTestSession(test, { ...saved, submissions: [...saved.submissions, answer] }),
    ).toMatchObject(error);
    expect(snapshotQtiTestSession(session)).toEqual(saved);
    if (current)
      session = requireTestResult(
        submitQtiTestAnswer(test, session, { itemRef: current, score: 0 }),
      );
  }
});

it("assessment replay rejects a saved branch that contradicts the entry total", () => {
  const snapshot = {
    version: 1,
    testIdentifier: "routes",
    submissions: [
      { itemRef: "A", score: 0.1 },
      { itemRef: "B", score: 0.2 },
      { itemRef: "MID", score: 1 },
    ],
  };
  expect(restoreQtiTestSession(test, snapshot)).toMatchObject({
    ok: false,
    diagnostics: [{ code: "test.session.frontier" }],
  });
});
