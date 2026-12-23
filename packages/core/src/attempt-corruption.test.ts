import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { validQtiDocument } from "../../../tests/fixtures/valid-qti-document.js";
import {
  assertQtiAttemptStateV1,
  createItemSession,
  isQtiAttemptStateV1,
  processQtiAdaptiveItemTurn,
} from "./index.js";

// The candidate can select two of A/B/C. The generated clone never offers D.
const xml = `<qti-assessment-item xmlns="http://www.imsglobal.org/xsd/imsqtiasi_v3p0" identifier="resume" title="Resume" adaptive="true" time-dependent="false">
  <qti-response-declaration identifier="RESPONSE" cardinality="multiple" base-type="identifier">
    <qti-correct-response><qti-value>A</qti-value><qti-value>B</qti-value></qti-correct-response>
  </qti-response-declaration>
  <qti-outcome-declaration identifier="SCORE" cardinality="single" base-type="float"/>
  <qti-template-declaration identifier="VISIBLE" cardinality="single" base-type="identifier"/>
  <qti-template-processing>
    <qti-set-template-value identifier="VISIBLE"><qti-base-value base-type="identifier">C</qti-base-value></qti-set-template-value>
  </qti-template-processing>
  <qti-item-body>
    <qti-choice-interaction response-identifier="RESPONSE" min-choices="2" max-choices="2" shuffle="true">
      <qti-simple-choice identifier="A">Alpha</qti-simple-choice>
      <qti-simple-choice identifier="B">Beta</qti-simple-choice>
      <qti-simple-choice identifier="C" template-identifier="VISIBLE" show-hide="show">Gamma</qti-simple-choice>
      <qti-simple-choice identifier="D" template-identifier="VISIBLE" show-hide="show">Delta</qti-simple-choice>
    </qti-choice-interaction>
  </qti-item-body>
  <qti-response-processing template="https://purl.imsglobal.org/spec/qti/v3p0/rptemplates/match_correct"/>
</qti-assessment-item>`;

function draft() {
  const document = validQtiDocument(xml);
  const session = createItemSession(document, undefined, { presentationSeed: "saved" });
  expect(session.respond("RESPONSE", ["A"])).toEqual([]);
  expect(session.setStatus("suspended")).toEqual([]);
  const saved: unknown = JSON.parse(JSON.stringify(session.serialize()));
  assertQtiAttemptStateV1(saved);
  return { document, saved };
}

it("restores an unfinished selection below the submission minimum without a new attempt", () => {
  const { document, saved } = draft();
  const resumed = createItemSession(document, saved);
  expect(resumed.serialize()).toEqual(saved);
  expect(resumed.respond("RESPONSE", ["B", "A"])).toEqual([]);
  const result = resumed.score();
  expect(result.diagnostics).toEqual([]);
  expect(result.outcomes.SCORE).toBe(1);
  expect(result.state.builtInVariables?.numAttempts).toBe(1);
});

it.each([
  ["unknown choice", ["X"]],
  ["duplicate choice", ["A", "A"]],
  ["above maximum", ["A", "B", "C"]],
  ["hidden choice with stale template cache", ["D"]],
] as const)("corrupt choice: %s", (_label, answer) => {
  const { document, saved } = draft();
  saved.responses.RESPONSE = [...answer];
  if (answer[0] === "D") saved.templateValues = { VISIBLE: "D" };
  expect(isQtiAttemptStateV1(saved)).toBe(true);
  expect(() => createItemSession(document, saved)).toThrow(/Cannot restore response RESPONSE/);
  const result = processQtiAdaptiveItemTurn({
    itemXml: xml,
    priorState: saved,
    trustedResponses: { RESPONSE: ["A", "B"] },
  });
  expect(result).toMatchObject({ ok: false, state: null, score: null });
  expect(result.candidateSafeXml).toBeUndefined();
  expect(result.diagnostics).toContainEqual(
    expect.objectContaining({ code: "adaptiveTurn.state.restore", severity: "error" }),
  );
});

it.each([
  { answer: ["X A"] },
  { answer: ["A Z"] },
  { answer: ["A X", "A Y"] },
  { answer: ["A X", "B X"] },
])("corrupt matching: $answer", ({ answer }) => {
  const document = validQtiDocument(
    readFileSync(
      new URL("../../../tests/fixtures/semantic-pilots/grades-match.xml", import.meta.url),
      "utf8",
    ),
  );
  const session = createItemSession(document);
  expect(session.respond("RESPONSE", ["A X"])).toEqual([]);
  const state = session.serialize();
  expect(createItemSession(document, state).serialize()).toEqual(state);
  state.responses.RESPONSE = answer;
  expect(() => createItemSession(document, state)).toThrow(/Cannot restore response RESPONSE/);
});

it.each([
  ["missing diagnostics", { validationMessages: undefined }],
  [
    "malformed source",
    {
      validationMessages: [
        { code: "bad", severity: "error", message: "bad", source: { line: "one" } },
      ],
    },
  ],
  ["blank response identifier", { responses: { "": ["A"] } }],
  ["completed but still active", { status: "completed" }],
  ["blank item identifier", { itemIdentifier: "  " }],
] as const)("corrupt state: %s", (_label, patch) => {
  const { saved } = draft();
  const invalid: unknown = JSON.parse(JSON.stringify({ ...saved, ...patch }));
  expect(isQtiAttemptStateV1(invalid)).toBe(false);
  expect(() => assertQtiAttemptStateV1(invalid)).toThrow();
  const result = processQtiAdaptiveItemTurn({ itemXml: xml, priorState: invalid });
  expect(result).toMatchObject({ ok: false, state: null, score: null });
  expect(result.diagnostics).toContainEqual(
    expect.objectContaining({ code: "adaptiveTurn.state.value", severity: "error" }),
  );
});

it("rejects a corrupt saved permutation before processing a trusted turn", () => {
  const { saved } = draft();
  const order = Object.values(saved.presentation?.orders ?? {})[0];
  if (!order) throw new Error("Missing shuffled choices");
  saved.presentation = {
    schema: "qti3.presentation.v1",
    orders: { ...saved.presentation?.orders, unknown: order },
  };
  const result = processQtiAdaptiveItemTurn({
    itemXml: xml,
    priorState: saved,
    trustedResponses: { RESPONSE: ["A", "B"] },
  });
  expect(result).toMatchObject({ ok: false, state: null, score: null });
  expect(result.diagnostics).toContainEqual(
    expect.objectContaining({ code: "presentation.state.incompatible", severity: "error" }),
  );
});

it("rejects a missing scored outcome instead of resetting earned credit", () => {
  const { document, saved } = draft();
  const session = createItemSession(document, saved);
  expect(session.respond("RESPONSE", ["A", "B"])).toEqual([]);
  const scored = session.score();
  expect(scored.outcomes.SCORE).toBe(1);
  expect(createItemSession(document, scored.state).serialize().outcomes.SCORE).toBe(1);
  delete scored.state.outcomes.SCORE;
  expect(() => createItemSession(document, scored.state)).toThrow(/missing outcome SCORE/);
  const result = processQtiAdaptiveItemTurn({ itemXml: xml, priorState: scored.state });
  expect(result).toMatchObject({ ok: false, state: null, score: null });
});

it("rejects a selection when the generated route hides every choice", () => {
  const document = validQtiDocument(
    xml
      .replace('min-choices="2"', 'min-choices="0"')
      .replace(">C</qti-base-value>", ">NONE</qti-base-value>")
      .replaceAll(
        /<qti-simple-choice identifier="([AB])">/g,
        '<qti-simple-choice identifier="$1" template-identifier="VISIBLE" show-hide="show">',
      ),
  );
  const saved = createItemSession(document, undefined, { presentationSeed: "empty" }).serialize();
  expect(createItemSession(document, saved).serialize()).toEqual(saved);
  saved.responses.RESPONSE = ["C"];
  expect(() => createItemSession(document, saved)).toThrow(/Cannot restore response RESPONSE/);
});
