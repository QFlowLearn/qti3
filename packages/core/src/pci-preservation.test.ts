import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { validQtiDocument } from "../../../tests/fixtures/valid-qti-document.js";
import {
  assertQtiAttemptStateV1,
  createItemSession,
  processQtiAdaptiveItemTurn,
  scoreQtiItemServerSide,
  isQtiPortableCustomStateValue,
  readQtiPortableCustomStateValue,
  type QtiAttemptStateV1,
  type QtiPortableCustomStateValue,
} from "./index.js";

const xml = readFileSync(
  new URL("../../fixtures/xml/portableCustom-reference.xml", import.meta.url),
  "utf8",
);
const adaptive = xml.replace('time-dependent="false"', 'adaptive="true" time-dependent="false"');
function roundTrip(state: QtiAttemptStateV1) {
  const saved: unknown = JSON.parse(JSON.stringify(state));
  assertQtiAttemptStateV1(saved);
  return saved;
}

it.each(
  [null, false, 0, "", [], {}, [{ points: [1, null, 0], undo: false }]].map((value) => ({ value })),
)("PCI replay: $value stays separate from the response", ({ value }) => {
  const document = validQtiDocument(xml);
  const session = createItemSession(document);
  expect(session.interactionState("RESPONSE")).toBeUndefined();
  expect(session.respond("RESPONSE", "A")).toEqual([]);
  expect(session.setInteractionState("RESPONSE", value)).toEqual([]);
  expect(session.setStatus("suspended")).toEqual([]);
  const restored = createItemSession(document, roundTrip(session.serialize()));
  expect(restored.interactionState("RESPONSE")).toEqual(value);
  expect(restored.presentationResponse("RESPONSE")).toBe("A");
  const scored = restored.score();
  expect(scored.diagnostics).toEqual([]);
  expect(scored.outcomes.SCORE).toBe(1);
  expect(scored.state.builtInVariables?.numAttempts).toBe(1);
  expect(createItemSession(document, roundTrip(scored.state)).interactionState("RESPONSE")).toEqual(
    value,
  );
  const server = scoreQtiItemServerSide({
    itemXml: xml,
    trustedResponses: { RESPONSE: "A" },
    trustedInteractionStates: { RESPONSE: value },
  });
  expect(server.ok).toBe(true);
  expect(server.score).toBe(1);
  expect(server.state?.interactionStates).toEqual({ RESPONSE: value });
});

it("PCI replay: snapshots and host-owned objects cannot mutate a resumed session", () => {
  const document = validQtiDocument(xml);
  const session = createItemSession(document);
  const point = { x: 5 };
  const input = { path: [point], undo: [point] };
  expect(session.setInteractionState("RESPONSE", input)).toEqual([]);
  point.x = 10;
  const saved = roundTrip(session.serialize());
  const resumed = createItemSession(document, saved);
  const copy = resumed.interactionState("RESPONSE");
  for (const value of [
    copy,
    saved.interactionStates?.RESPONSE,
    resumed.serialize().interactionStates?.RESPONSE,
  ]) {
    expect(value).toEqual({ path: [{ x: 5 }], undo: [{ x: 5 }] });
    if (value && typeof value === "object" && !Array.isArray(value)) value.path = null;
  }
  expect(resumed.interactionState("RESPONSE")).toEqual({ path: [{ x: 5 }], undo: [{ x: 5 }] });
});

it("PCI adaptive saves do not rescore or consume another turn", () => {
  validQtiDocument(adaptive);
  const draft = processQtiAdaptiveItemTurn({
    itemXml: adaptive,
    trustedInteractionStates: { RESPONSE: { step: 1 } },
  });
  expect(draft.diagnostics).toEqual([]);
  expect(draft.ok).toBe(true);
  if (!draft.state) throw new Error("Missing draft");
  expect(draft.state.responseProcessingCompleted).toBe(false);
  expect(draft.state.builtInVariables?.attemptInProgress).toBe(true);
  expect(draft.state.responses).toEqual({});
  const next = processQtiAdaptiveItemTurn({
    itemXml: adaptive,
    priorState: roundTrip(draft.state),
    trustedInteractionStates: { RESPONSE: false },
  });
  expect(next.state?.interactionStates).toEqual({ RESPONSE: false });
  if (!next.state) throw new Error("Missing draft update");
  const scored = processQtiAdaptiveItemTurn({
    itemXml: adaptive,
    priorState: roundTrip(next.state),
    trustedResponses: { RESPONSE: "A" },
  });
  expect(scored.score).toBe(1);
  expect(scored.state?.builtInVariables?.numAttempts).toBe(1);
  expect(scored.state?.interactionStates).toEqual({ RESPONSE: false });
  if (!scored.state) throw new Error("Missing scored state");
  const refresh = processQtiAdaptiveItemTurn({
    itemXml: adaptive,
    priorState: roundTrip(scored.state),
  });
  expect(refresh.state).toEqual(scored.state);
});

it("PCI rejects invalid JSON without overwriting a usable snapshot", () => {
  const document = validQtiDocument(xml);
  const session = createItemSession(document);
  session.setInteractionState("RESPONSE", { cursor: 3 });
  const before = roundTrip(session.serialize());
  const cycle: Record<string, QtiPortableCustomStateValue> = {};
  cycle.self = cycle;
  for (const value of [NaN, { x: Infinity }, cycle]) {
    expect(isQtiPortableCustomStateValue(value)).toBe(false);
    expect(session.setInteractionState("RESPONSE", value)).toContainEqual(
      expect.objectContaining({ severity: "error", code: "session.interactionState.value" }),
    );
    expect(session.serialize()).toEqual(before);
  }
});

it("PCI state reader retains arbitrary JSON field names", () => {
  const value: unknown = JSON.parse('{"__proto__":{"step":2},"constructor":false}');
  expect(readQtiPortableCustomStateValue(value)).toStrictEqual(value);
});

it.each([
  ["value", { RESPONSE: { step: NaN } }],
  ["identifier", { UNKNOWN: { step: 1 } }],
] as const)("PCI rejects invalid trusted state %s before applying the answer", (reason, states) => {
  const session = createItemSession(validQtiDocument(adaptive));
  session.respond("RESPONSE", "A");
  session.setInteractionState("RESPONSE", { step: 1 });
  const before = roundTrip(session.serialize());
  const result = processQtiAdaptiveItemTurn({
    itemXml: adaptive,
    priorState: before,
    trustedResponses: { RESPONSE: "B" },
    trustedInteractionStates: states,
  });
  expect(result.ok).toBe(false);
  expect(result.diagnostics).toContainEqual(
    expect.objectContaining({ code: `adaptiveTurn.interactionState.${reason}`, severity: "error" }),
  );
  expect(result.state).toEqual(before);
});

it("PCI replay: two independent widgets preserve distinct state and answers", () => {
  const pair = xml
    .replace(
      "<qti-outcome-declaration",
      '<qti-response-declaration identifier="NOTES" cardinality="single" base-type="string"/><qti-outcome-declaration',
    )
    .replace(
      "</qti-item-body>",
      `<qti-portable-custom-interaction response-identifier="NOTES" custom-interaction-type-identifier="urn:qti3:test:notes" module="notes">
    <qti-prompt>Notes</qti-prompt><qti-interaction-modules><qti-interaction-module id="notes" primary-path="modules/notes"/></qti-interaction-modules><qti-interaction-markup><div>Notes</div></qti-interaction-markup></qti-portable-custom-interaction></qti-item-body>`,
    )
    .replace(
      /<qti-response-processing template="[^"]+"\/>/,
      `<qti-response-processing>
    <qti-response-condition><qti-response-if>
      <qti-match><qti-variable identifier="RESPONSE"/><qti-correct identifier="RESPONSE"/></qti-match>
      <qti-set-outcome-value identifier="SCORE"><qti-base-value base-type="float">1</qti-base-value></qti-set-outcome-value>
    </qti-response-if></qti-response-condition>
  </qti-response-processing>`,
    );
  const document = validQtiDocument(pair);
  const session = createItemSession(document);
  session.respond("RESPONSE", "A");
  session.respond("NOTES", "scratch");
  session.setInteractionState("NOTES", { selection: [2, 5] });
  session.setInteractionState("RESPONSE", { cursor: 1 });
  const resumed = createItemSession(document, roundTrip(session.serialize()));
  expect(resumed.setInteractionState("RESPONSE", null)).toEqual([]);
  const scored = resumed.score();
  expect(scored.diagnostics).toEqual([]);
  expect(scored.state.interactionStates).toEqual({ RESPONSE: null, NOTES: { selection: [2, 5] } });
  expect(scored.state.responses).toEqual({ RESPONSE: "A", NOTES: "scratch" });
  expect(scored.outcomes.SCORE).toBe(1);
});

it("PCI rejects a malformed answer without replacing widget progress", () => {
  const session = createItemSession(validQtiDocument(adaptive));
  session.setInteractionState("RESPONSE", { step: 1 });
  const saved = roundTrip(session.serialize());
  const result = processQtiAdaptiveItemTurn({
    itemXml: adaptive,
    priorState: saved,
    trustedResponses: { RESPONSE: NaN },
    trustedInteractionStates: { RESPONSE: { step: 2 } },
  });
  expect(result.ok).toBe(false);
  expect(result.diagnostics).toContainEqual(
    expect.objectContaining({ code: "adaptiveTurn.response.value", severity: "error" }),
  );
  expect(result.state).toEqual(saved);
});
