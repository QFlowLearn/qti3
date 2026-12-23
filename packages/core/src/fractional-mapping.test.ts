import { expect, it } from "vitest";
import { validQtiDocument } from "../../../tests/fixtures/valid-qti-document.js";
import {
  assertQtiAttemptStateV1,
  createItemSession,
  type QtiDocument,
  type QtiItemSession,
} from "./index.js";

// QTI 3.0.1 ASI §§7.22–23, 5.46 and 5.119. The same multiple response
// must yield the same tolerance decision and rounded grade in any click order.
function item(point: boolean) {
  const declaration = point
    ? `<qti-area-mapping default-value="-0.45" lower-bound="0">
    <qti-area-map-entry shape="rect" coords="0,0,20,20" mapped-value="0.1"/>
    <qti-area-map-entry shape="rect" coords="30,0,50,20" mapped-value="0.2"/>
    <qti-area-map-entry shape="rect" coords="60,0,80,20" mapped-value="0.3"/>
  </qti-area-mapping>`
    : `<qti-mapping default-value="-0.45" lower-bound="0">
    <qti-map-entry map-key="A" mapped-value="0.1"/>
    <qti-map-entry map-key="B" mapped-value="0.2"/>
    <qti-map-entry map-key="C" mapped-value="0.3"/>
  </qti-mapping>`;
  const interaction = point
    ? `<qti-select-point-interaction response-identifier="RESPONSE" max-choices="4">
    <img src="targets.png" width="100" height="100" alt="Select the targets"/>
  </qti-select-point-interaction>`
    : `<qti-choice-interaction response-identifier="RESPONSE" max-choices="4">
    <qti-simple-choice identifier="A">Alpha</qti-simple-choice>
    <qti-simple-choice identifier="B">Beta</qti-simple-choice>
    <qti-simple-choice identifier="C">Gamma</qti-simple-choice>
    <qti-simple-choice identifier="D">Delta</qti-simple-choice>
  </qti-choice-interaction>`;
  return validQtiDocument(`<qti-assessment-item xmlns="http://www.imsglobal.org/xsd/imsqtiasi_v3p0" identifier="fractions" title="Fractional credit" adaptive="false" time-dependent="false">
    <qti-response-declaration identifier="RESPONSE" cardinality="multiple" base-type="${point ? "point" : "identifier"}">${declaration}</qti-response-declaration>
    <qti-outcome-declaration identifier="RAW" cardinality="single" base-type="float"/>
    <qti-outcome-declaration identifier="SCORE" cardinality="single" base-type="float"/>
    <qti-outcome-declaration identifier="IN_RANGE" cardinality="single" base-type="boolean"/>
    <qti-item-body>${interaction}</qti-item-body>
    <qti-response-processing>
      <qti-set-outcome-value identifier="RAW"><qti-${point ? "map-response-point" : "map-response"} identifier="RESPONSE"/></qti-set-outcome-value>
      <qti-set-outcome-value identifier="SCORE"><qti-round-to rounding-mode="decimalPlaces" figures="1"><qti-variable identifier="RAW"/></qti-round-to></qti-set-outcome-value>
      <qti-set-outcome-value identifier="IN_RANGE"><qti-equal tolerance-mode="absolute" tolerance="0.1"><qti-base-value base-type="float">0.5</qti-base-value><qti-variable identifier="RAW"/></qti-equal></qti-set-outcome-value>
    </qti-response-processing>
  </qti-assessment-item>`);
}

function resume(document: QtiDocument, session: QtiItemSession) {
  const saved: unknown = JSON.parse(JSON.stringify(session.serialize()));
  assertQtiAttemptStateV1(saved);
  return createItemSession(document, saved);
}

for (const [kind, a, b, c, d] of [
  ["choice", "A", "B", "C", "D"],
  ["point", "10 10", "40 10", "70 10", "90 90"],
] as const) {
  it.each([
    { response: null, raw: 0, score: 0, inRange: false },
    { response: [], raw: 0, score: 0, inRange: false },
    { response: [d], raw: 0, score: 0, inRange: false },
    { response: [a, c], raw: 0.4, score: 0.4, inRange: true },
    { response: [a, b, c], raw: 0.6, score: 0.6, inRange: true },
    { response: [b, c, a], raw: 0.6, score: 0.6, inRange: true },
    { response: [a, b, c, d], raw: 0.15, score: 0.2, inRange: false },
    { response: [b, c, a, d], raw: 0.15, score: 0.2, inRange: false },
  ])(
    `fractional ${kind} mapping survives JSON restoration: $response`,
    ({ response, raw, score, inRange }) => {
      const document = item(kind === "point");
      const session = createItemSession(document);
      expect(session.respond("RESPONSE", response)).toEqual([]);
      const expected = { SCORE: score, IN_RANGE: inRange, RAW: raw };
      for (const attempt of [session, resume(document, session)]) {
        const result = attempt.score();
        expect(result.diagnostics).toEqual([]);
        expect(result.outcomes).toMatchObject(expected);
        expect(resume(document, attempt).serialize().outcomes).toMatchObject(expected);
      }
    },
  );
}
