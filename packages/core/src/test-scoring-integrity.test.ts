import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { validQtiDocument } from "../../../tests/fixtures/valid-qti-document.js";
import { requireTestResult } from "../../../tests/fixtures/test-result.js";
import {
  buildQtiDeliverySafeXml,
  parseQtiTest,
  scoreQtiItemServerSide,
  startQtiTest,
  submitQtiTestResponses,
  materializeQtiItemSubmission,
} from "./index.js";

const choice = readFileSync(
  new URL("../../fixtures/xml/choice-reference.xml", import.meta.url),
  "utf8",
);

it.each([
  [
    "duplicate responses",
    [
      { identifier: "RESPONSE", value: "B" },
      { identifier: " RESPONSE ", value: "A" },
    ],
    "response.identifier.duplicate",
  ],
  ["missing identifier", [{ value: "A" }], "response.identifier.required"],
  ["null entry", [null], "response.identifier.required"],
  ["invalid envelope", 42, "response.value.invalid"],
  ["null envelope", null, "response.value.invalid"],
])("rejects %s before materializing a grade", (_, payload, code) => {
  validQtiDocument(choice);
  const input = { itemXml: choice, trustedResponses: JSON.parse(JSON.stringify(payload)) };
  expect(scoreQtiItemServerSide(input)).toMatchObject({ ok: false, score: null });
  const result = materializeQtiItemSubmission(input);
  expect(result).toMatchObject({
    ok: false,
    score: null,
    responseVariables: [],
    outcomeVariables: [],
  });
  expect(result.diagnostics).toContainEqual(expect.objectContaining({ code, severity: "error" }));
});

function pilot(name: string) {
  return readFileSync(
    new URL(`../../../tests/fixtures/semantic-pilots/${name}.xml`, import.meta.url),
    "utf8",
  );
}
const test = requireTestResult(parseQtiTest(pilot("assessment-routes")));
const initial = requireTestResult(startQtiTest(test));
const attemptId = "attempt-17";
const host = {
  attemptId,
  items: new Map([
    ["A", choice],
    ["B", pilot("fractional-dropdown")],
  ]),
};
const request = { attemptId, itemRef: "A", responses: { RESPONSE: "B" } };

it.each<[string, unknown, string]>([
  ["client score", { ...request, score: 99 }, "submission.format"],
  ["client XML", { ...request, itemXml: choice }, "submission.format"],
  ["client state", { ...request, existingState: { outcomes: { SCORE: 99 } } }, "submission.format"],
  ["other attempt", { ...request, attemptId: "other" }, "submission.attempt"],
  ["later item", { ...request, itemRef: "B" }, "session.frontier"],
  ["missing response", { ...request, responses: {} }, "submission.responses"],
  [
    "forged outcome",
    { ...request, responses: { ...request.responses, SCORE: 99 } },
    "submission.responses",
  ],
  [
    "forged duration",
    { ...request, responses: { ...request.responses, duration: 9 } },
    "submission.responses",
  ],
  ["wrong cardinality", { ...request, responses: { RESPONSE: ["A", "B"] } }, "submission.invalid"],
  [
    "unknown identifier",
    { ...request, responses: { RESPONSE: "PRIVATE_ANSWER" } },
    "submission.invalid",
  ],
])("rejects %s without a score or route change", (_, payload, code) => {
  const result = submitQtiTestResponses(test, initial, payload, host);
  expect(result).toMatchObject({
    ok: false,
    diagnostics: [{ code: `test.${code}`, severity: "error" }],
  });
  expect(result).not.toHaveProperty("value");
  expect(JSON.stringify(result)).not.toContain("PRIVATE_ANSWER");
  expect(initial).toMatchObject({
    currentItemRef: "A",
    submissions: [],
    outcomes: { TOTAL: null },
  });
});

it("uses the server key, preserves a wrong zero and routes only after the complete second submission", () => {
  const first = requireTestResult(submitQtiTestResponses(test, initial, request, host));
  expect(first.completed.state).toMatchObject({
    status: "completed",
    responses: { RESPONSE: "B" },
    outcomes: { SCORE: 0 },
  });
  expect(first.session).toMatchObject({
    currentItemRef: "B",
    submissions: [{ itemRef: "A", score: 0 }],
  });
  expect(submitQtiTestResponses(test, first.session, request, host)).toMatchObject({
    ok: false,
    diagnostics: [{ code: "test.session.frontier" }],
  });
  const partial = { attemptId, itemRef: "B", responses: { FIRST: "A" } };
  expect(submitQtiTestResponses(test, first.session, partial, host)).toMatchObject({
    ok: false,
    diagnostics: [{ code: "test.submission.responses" }],
  });
  const next = requireTestResult(
    submitQtiTestResponses(
      test,
      first.session,
      { ...partial, responses: { FIRST: "A", SECOND: "B" } },
      host,
    ),
  );
  expect(next.session).toMatchObject({
    currentItemRef: "LOW",
    outcomes: { TOTAL: 0.3, PASS: false },
    submissions: [
      { itemRef: "A", score: 0 },
      { itemRef: "B", score: 0.3 },
    ],
  });
  const blank = requireTestResult(
    submitQtiTestResponses(
      test,
      first.session,
      { ...partial, responses: { FIRST: "A", SECOND: null } },
      host,
    ),
  );
  expect(blank.session.outcomes.TOTAL).toBe(0.1);
});

it("rejects a repeated choice even when it fits the selection count", () => {
  const xml = readFileSync(
    new URL("../../fixtures/xml/multiple-choice-modal-feedback-reference.xml", import.meta.url),
    "utf8",
  );
  validQtiDocument(xml);
  const source = { attemptId, items: new Map([["A", xml]]) };
  const answer = (ids: string[]) =>
    submitQtiTestResponses(
      test,
      initial,
      { ...request, responses: { LIGHT_SOURCES: ids } },
      source,
    );
  expect(requireTestResult(answer(["B", "A"])).session.outcomes.TOTAL).toBe(2);
  expect(answer(["A", "A"])).toMatchObject({
    ok: false,
    diagnostics: [{ code: "test.submission.invalid" }],
  });
});

it("requires authoritative scoring XML and never substitutes a default grade", () => {
  const delivery = buildQtiDeliverySafeXml(choice);
  if (!delivery.ok || !delivery.xml) throw new Error("Missing delivery XML");
  for (const xml of [
    delivery.xml,
    pilot("adaptive"),
    readFileSync(new URL("../../fixtures/xml/extendedText-reference.xml", import.meta.url), "utf8"),
  ]) {
    expect(
      submitQtiTestResponses(test, initial, request, { attemptId, items: new Map([["A", xml]]) }),
    ).toMatchObject({ ok: false, diagnostics: [{ code: "test.submission.unsupported" }] });
  }
});

it("uses the host duration and never accepts a hidden response declaration from the client", () => {
  const xml = choice
    .replace('time-dependent="false"', 'time-dependent="true"')
    .replace(
      '<qti-outcome-declaration identifier="SCORE"',
      '<qti-response-declaration identifier="INTERNAL" cardinality="single" base-type="float"/><qti-outcome-declaration identifier="SCORE"',
    )
    .replace(
      /<qti-response-processing [^>]+\/>/,
      '<qti-response-processing><qti-set-outcome-value identifier="SCORE"><qti-variable identifier="duration"/></qti-set-outcome-value></qti-response-processing>',
    );
  validQtiDocument(xml);
  const trusted = {
    attemptId,
    items: new Map([["A", xml]]),
    sessionEnvironment: { duration: 4.25 },
  };
  expect(
    requireTestResult(submitQtiTestResponses(test, initial, request, trusted)).session.outcomes
      .TOTAL,
  ).toBe(4.25);
  expect(
    submitQtiTestResponses(test, initial, { ...request, responses: { INTERNAL: 9 } }, trusted),
  ).toMatchObject({ ok: false, diagnostics: [{ code: "test.submission.responses" }] });
});

it("a missing computed score cannot advance the test as a zero", () => {
  const xml = choice.replace(
    /<qti-response-processing [^>]+\/>/,
    '<qti-response-processing><qti-set-outcome-value identifier="SCORE"><qti-null/></qti-set-outcome-value></qti-response-processing>',
  );
  validQtiDocument(xml);
  const result = submitQtiTestResponses(test, initial, request, {
    attemptId,
    items: new Map([["A", xml]]),
  });
  expect(result).toMatchObject({ ok: false, diagnostics: [{ code: "test.submission.invalid" }] });
  expect(result).not.toHaveProperty("value");
});
