import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { validQtiDocument } from "../../../tests/fixtures/valid-qti-document.js";
import {
  assertQtiAttemptStateV1,
  createItemSession,
  scoreQtiItemServerSide,
  serializeResponseProcessing,
} from "./index.js";

const xml = readFileSync(
  new URL("../../../tests/fixtures/semantic-pilots/advanced-processing.xml", import.meta.url),
  "utf8",
);
const item = validQtiDocument(xml);
const processing = serializeResponseProcessing(item.item.responseProcessing!);
if (!processing.ok || !processing.xml) throw new Error(JSON.stringify(processing.diagnostics));
const replayXml = xml.replace(
  /<qti-response-processing>[\s\S]*<\/qti-response-processing>/,
  processing.xml,
);
const replay = validQtiDocument(replayXml);

// Both 0.35 and 0.45 are exactly five hundredths from 0.4. After rounding
// their absolute errors both must receive one point. Adjacent values must not snap to a tie.
it.each([
  [0.4, 0, 2, "FULL"],
  [0.3499999999999999, 0.1, 1, "CLOSE"],
  [0.35, 0.1, 1, "CLOSE"],
  [0.3500000000000001, 0, 2, "FULL"],
  [0.4499999999999999, 0, 2, "FULL"],
  [0.45, 0.1, 1, "CLOSE"],
  [0.4500000000000001, 0.1, 1, "CLOSE"],
  [0.55, 0.2, 0, "RETRY"],
  [0, 0.4, 0, "RETRY"],
  [null, null, 0, "RETRY"],
] as const)(
  "[ASI-ESTIMATE] grade for %s survives processing serialization and restore",
  (estimate, error, score, band) => {
    const expected = { ERROR: error, SCORE: score, BAND: band };
    const session = createItemSession(item);
    if (estimate === null) {
      expect(session.respond("ESTIMATE", 0.4)).toEqual([]);
      expect(session.score().outcomes.SCORE).toBe(2);
    }
    expect(session.respond("ESTIMATE", estimate)).toEqual([]);
    const result = session.score();
    expect(result.diagnostics).toEqual([]);
    expect(result.outcomes).toMatchObject(expected);
    const saved: unknown = JSON.parse(JSON.stringify(session.serialize()));
    assertQtiAttemptStateV1(saved);
    const restored = createItemSession(replay, saved);
    expect(restored.serialize().outcomes).toMatchObject(expected);
    expect(restored.score().outcomes).toMatchObject(expected);
    const server = scoreQtiItemServerSide({
      itemXml: replayXml,
      trustedResponses: { ESTIMATE: estimate },
    });
    expect(server.diagnostics).toEqual([]);
    expect(server.ok).toBe(true);
    expect(server.outcomes).toMatchObject(expected);
  },
);

function numericItem(expression: string) {
  return validQtiDocument(`<qti-assessment-item xmlns="http://www.imsglobal.org/xsd/imsqtiasi_v3p0" identifier="calculation" title="Calculation" time-dependent="false">
    <qti-outcome-declaration identifier="SCORE" cardinality="single" base-type="float"/>
    <qti-item-body><p>Calculate the result.</p></qti-item-body>
    <qti-response-processing>
      <qti-set-outcome-value identifier="SCORE">${expression}</qti-set-outcome-value>
    </qti-response-processing>
  </qti-assessment-item>`);
}
function floatValue(value: number) {
  return `<qti-base-value base-type="float">${value}</qti-base-value>`;
}

// For 0.1 and 0.7 the deviations are -0.3 and +0.3. Adding a common
// offset must not change their spread. Permuting readings cannot affect the mean.
it.each([
  ["mean", [0.1, 0.7], 0.4],
  ["mean", [0.1, 0.2, 0.3], 0.2],
  ["mean", [1e16, 3, -1e16], 1],
  ["mean", [-1e16, 1e16, 3], 1],
  ["mean", [1e308, 1e308], 1e308],
  ["sampleVariance", [0.1, 0.7], 0.18],
  ["popVariance", [0.1, 0.7], 0.09],
  ["popVariance", [1000000.1, 1000000.7], 0.09],
  ["sampleVariance", [0.1, 0.2, 0.3], 0.01],
  ["sampleSD", [0.1, 0.2, 0.3], 0.1],
  ["popSD", [1000000.1, 1000000.7], 0.3],
  ["popSD", [-1e200, 1e200], 1e200],
  ["popSD", [-1e-200, 1e-200], 1e-200],
] satisfies [string, number[], number][])("[ASI-STATISTICS] %s of %j", (name, values, expected) => {
  const document = numericItem(
    `<qti-stats-operator name="${name}"><qti-multiple>${values.map(floatValue).join("")}</qti-multiple></qti-stats-operator>`,
  );
  const result = createItemSession(document).score();
  expect(result.diagnostics).toEqual([]);
  expect(result.outcomes.SCORE).toBe(expected);
});

it.each([
  [`<qti-divide>${floatValue(1)}${floatValue(0)}</qti-divide>`, null],
  [`<qti-math-operator name="ln">${floatValue(-1)}</qti-math-operator>`, null],
  [`<qti-math-operator name="ln">${floatValue(1)}</qti-math-operator>`, 0],
  [`<qti-power>${floatValue(-1)}${floatValue(0.5)}</qti-power>`, null],
  [floatValue(9.995), 10],
  [floatValue(-1.255), -1.26],
] as const)(
  "significant figures preserve undefined results and decimal ties: %s",
  (operand, expected) => {
    const document = numericItem(
      `<qti-round-to rounding-mode="significantFigures" figures="3">${operand}</qti-round-to>`,
    );
    const result = createItemSession(document).score();
    expect(result.diagnostics).toEqual([]);
    expect(result.outcomes.SCORE).toBe(expected);
  },
);

// QTI 3.0.1 §2.11.3.1. A missing fourth observation matters only if it
// can change whether the three-out-of-four requirement is met.
it.each([
  [true, true, false, null],
  [true, false, false, false],
  [true, true, true, true],
] as const)("[ASI-ANY-N] three-of-four with %s, %s, %s and NULL", (a, b, c, expected) => {
  const operands = [a, b, c]
    .map((value) => `<qti-base-value base-type="boolean">${value}</qti-base-value>`)
    .join("");
  const document =
    validQtiDocument(`<qti-assessment-item xmlns="http://www.imsglobal.org/xsd/imsqtiasi_v3p0" identifier="threshold" title="Threshold" time-dependent="false">
    <qti-outcome-declaration identifier="PASSED" cardinality="single" base-type="boolean"/>
    <qti-item-body><p>Three observations must pass.</p></qti-item-body>
    <qti-response-processing>
      <qti-set-outcome-value identifier="PASSED">
        <qti-any-n min="3" max="4">${operands}<qti-null/></qti-any-n>
      </qti-set-outcome-value>
    </qti-response-processing>
  </qti-assessment-item>`);
  const result = createItemSession(document).score();
  expect(result.diagnostics).toEqual([]);
  expect(result.outcomes.PASSED).toBe(expected);
});
