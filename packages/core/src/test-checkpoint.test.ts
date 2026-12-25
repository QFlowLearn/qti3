import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { requireTestResult } from "../../../tests/fixtures/test-result.js";
import { validQtiDocument } from "../../../tests/fixtures/valid-qti-document.js";
import {
  createItemSession,
  parseQtiTest,
  restoreQtiTestCheckpoint,
  submitQtiTestAnswer,
  type QtiTestCheckpointV1,
} from "./index.js";

function fixture(name: string) {
  return readFileSync(
    new URL(`../../../tests/fixtures/semantic-pilots/${name}.xml`, import.meta.url),
    "utf8",
  );
}
const test = requireTestResult(parseQtiTest(fixture("assessment-routes")));
const a = validQtiDocument(fixture("grades-slider"));
const b = validQtiDocument(fixture("fractional-dropdown"));
const low = validQtiDocument(fixture("grades-integer"));
const attemptId = "attempt-7";
const expected = {
  attemptId,
  revision: "rev-3",
  items: new Map([
    ["A", a],
    ["B", b],
    ["LOW", low],
  ]),
};

function checkpoint() {
  const first = createItemSession(a);
  expect(first.respond("RESPONSE", 0.4)).toEqual([]);
  expect(first.score().outcomes.SCORE).toBe(-0.2);
  first.setStatus("completed");
  const second = createItemSession(b);
  expect(second.respond("FIRST", "A")).toEqual([]);
  second.setStatus("suspended");
  return {
    schema: "qti3.test-checkpoint.v1",
    attemptId,
    revision: "rev-3",
    test: { version: 1, testIdentifier: "routes", submissions: [{ itemRef: "A", score: -0.2 }] },
    currentItemRef: "B",
    completed: [{ attemptId, itemRef: "A", state: first.serialize() }],
    draft: { attemptId, itemRef: "B", state: second.serialize() },
  } as const satisfies QtiTestCheckpointV1;
}

it("resumes a partial response without counting it twice or sharing the stored records", () => {
  const saved = checkpoint();
  const recovered = requireTestResult(restoreQtiTestCheckpoint(test, saved, expected));
  expect(recovered.session).toMatchObject({
    status: "active",
    currentItemRef: "B",
    outcomes: { TOTAL: -0.2 },
  });
  if (!recovered.draft) throw new Error("Missing current response");
  saved.draft.state.responses.FIRST = "B";
  saved.completed[0].state.outcomes.SCORE = 9;
  expect(recovered.completed[0]?.state.outcomes.SCORE).toBe(-0.2);
  const second = createItemSession(b, recovered.draft.state);
  second.setStatus("interacting");
  expect(second.respond("SECOND", "B")).toEqual([]);
  const scored = second.score();
  expect(scored.state.builtInVariables?.numAttempts).toBe(1);
  const score = scored.outcomes.SCORE;
  expect(score).toBe(0.3);
  if (typeof score !== "number") throw new Error("Missing score");
  const next = requireTestResult(
    submitQtiTestAnswer(test, recovered.session, { itemRef: "B", score }),
  );
  expect(next).toMatchObject({ currentItemRef: "LOW", outcomes: { TOTAL: 0.1 } });
});

it("distinguishes a save between items from a lost draft field", () => {
  const saved = checkpoint();
  const next = requireTestResult(
    restoreQtiTestCheckpoint(test, { ...saved, draft: null }, expected),
  );
  expect(next).toMatchObject({
    draft: null,
    session: { currentItemRef: "B", outcomes: { TOTAL: -0.2 } },
  });
});

const saved = checkpoint();
it("checks the candidate against trusted host context and requires the pinned document", () => {
  expect(
    restoreQtiTestCheckpoint(test, saved, { ...expected, candidateIdentifier: "another" }),
  ).toMatchObject({ ok: false, diagnostics: [{ code: "test.checkpoint.item" }] });
  expect(
    restoreQtiTestCheckpoint(test, saved, { ...expected, items: new Map([["A", a]]) }),
  ).toMatchObject({ ok: false, diagnostics: [{ code: "test.checkpoint.document" }] });
});
const done = saved.completed[0];
const draft = saved.draft;
const history = saved.test;
it("accepts a zero-point final submission at early exit and refuses an orphan draft", () => {
  const second = createItemSession(b, draft.state);
  second.setStatus("interacting");
  second.respond("SECOND", "B");
  expect(second.score().outcomes.SCORE).toBe(0.3);
  second.setStatus("completed");
  const last = createItemSession(low);
  last.respond("RESPONSE", 4);
  expect(last.score().outcomes.SCORE).toBe(0);
  last.setStatus("completed");
  const finished = {
    ...saved,
    currentItemRef: null,
    draft: null,
    test: {
      ...history,
      submissions: [
        ...history.submissions,
        { itemRef: "B", score: 0.3 },
        { itemRef: "LOW", score: 0 },
      ],
    },
    completed: [
      done,
      { attemptId, itemRef: "B", state: second.serialize() },
      { attemptId, itemRef: "LOW", state: last.serialize() },
    ],
  } satisfies QtiTestCheckpointV1;
  expect(
    requireTestResult(restoreQtiTestCheckpoint(test, JSON.stringify(finished), expected)),
  ).toMatchObject({
    session: { status: "completed", outcomes: { TOTAL: 0.1, PASS: false } },
    draft: null,
  });
  expect(restoreQtiTestCheckpoint(test, { ...finished, draft }, expected)).toMatchObject({
    ok: false,
    diagnostics: [{ code: "test.checkpoint.draft" }],
  });
});
const context = { ...draft.state.builtInVariables?.context, testIdentifier: "another-test" };
it.each<[string, unknown, string]>([
  ["truncated JSON", JSON.stringify(saved).slice(0, -1), "checkpoint.json"],
  ["unknown version", { ...saved, schema: "next" }, "checkpoint.format"],
  ["missing draft field", { ...saved, draft: undefined }, "checkpoint.format"],
  ["another attempt", { ...saved, attemptId: "other" }, "checkpoint.attempt"],
  ["another revision", { ...saved, revision: "v1" }, "checkpoint.revision"],
  [
    "another assessment",
    { ...saved, test: { ...history, testIdentifier: "other" } },
    "session.snapshot",
  ],
  [
    "another attempt's review",
    { ...saved, completed: [{ ...done, attemptId: "other" }] },
    "checkpoint.item",
  ],
  [
    "another attempt's draft",
    { ...saved, draft: { ...draft, attemptId: "other" } },
    "checkpoint.item",
  ],
  [
    "another test's context",
    {
      ...saved,
      draft: {
        ...draft,
        state: { ...draft.state, builtInVariables: { ...draft.state.builtInVariables, context } },
      },
    },
    "checkpoint.item",
  ],
  [
    "draft on a skipped branch",
    { ...saved, draft: { ...draft, itemRef: "HIGH" } },
    "checkpoint.item",
  ],
  ["wrong item document", { ...saved, draft: { ...draft, state: done.state } }, "checkpoint.state"],
  [
    "invalid choice",
    {
      ...saved,
      draft: { ...draft, state: { ...draft.state, responses: { FIRST: "private-answer" } } },
    },
    "checkpoint.state",
  ],
  [
    "malformed review",
    { ...saved, completed: [{ ...done, state: { ...done.state, validationMessages: null } }] },
    "checkpoint.state",
  ],
  [
    "unsubmitted completed draft",
    {
      ...saved,
      draft: {
        ...draft,
        state: { ...draft.state, status: "completed", builtInVariables: undefined },
      },
    },
    "checkpoint.draft",
  ],
  [
    "missing grade",
    { ...saved, test: { ...history, submissions: [{ itemRef: "A" }] } },
    "session.submission",
  ],
  [
    "null grade",
    { ...saved, test: { ...history, submissions: [{ itemRef: "A", score: null }] } },
    "session.submission",
  ],
  ["missing completed item", { ...saved, completed: [] }, "checkpoint.history"],
  ["duplicate completed item", { ...saved, completed: [done, done] }, "checkpoint.history"],
  [
    "lost final submission",
    { ...saved, test: { ...history, submissions: [] }, completed: [], draft: null },
    "checkpoint.history",
  ],
  [
    "unprocessed result",
    {
      ...saved,
      completed: [{ ...done, state: { ...done.state, responseProcessingCompleted: false } }],
    },
    "checkpoint.submission",
  ],
  [
    "conflicting grade",
    { ...saved, test: { ...history, submissions: [{ itemRef: "A", score: 0 }] } },
    "checkpoint.submission",
  ],
])("rejects %s without publishing partial progress", (_, input, code) => {
  const result = restoreQtiTestCheckpoint(
    test,
    typeof input === "string" ? input : JSON.stringify(input),
    expected,
  );
  expect(result).toMatchObject({
    ok: false,
    diagnostics: [{ severity: "error", code: `test.${code}` }],
  });
  expect(result).not.toHaveProperty("value");
  expect(JSON.stringify(result)).not.toContain("private-answer");
});

it("does not treat an essay's default zero as a submitted grade", () => {
  const xml = readFileSync(
    new URL("../../fixtures/xml/extendedText-reference.xml", import.meta.url),
    "utf8",
  ).replace(
    'external-scored="human"/>',
    'external-scored="human"><qti-default-value><qti-value>0</qti-value></qti-default-value></qti-outcome-declaration>',
  );
  const essay = validQtiDocument(xml);
  const item = createItemSession(essay);
  expect(item.respond("RESPONSE", "Use mulch")).toEqual([]);
  expect(item.score().outcomes.SCORE).toBe(0);
  item.setStatus("completed");
  const result = restoreQtiTestCheckpoint(
    test,
    {
      ...saved,
      test: { ...history, submissions: [{ itemRef: "A", score: 0 }] },
      completed: [{ attemptId, itemRef: "A", state: item.serialize() }],
    },
    { ...expected, items: new Map(expected.items).set("A", essay) },
  );
  expect(result).toMatchObject({
    ok: false,
    diagnostics: [{ code: "test.checkpoint.submission" }],
  });
});
