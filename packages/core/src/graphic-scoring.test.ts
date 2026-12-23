import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { validQtiDocument } from "../../../tests/fixtures/valid-qti-document.js";
import { assertQtiAttemptStateV1, createItemSession, scoreQtiItemServerSide } from "./index.js";

function grade(
  xml: string,
  response: string | string[] | null,
  expected: Record<string, number | boolean | null>,
) {
  const document = validQtiDocument(xml);
  const session = createItemSession(document);
  expect(session.respond("RESPONSE", response)).toEqual([]);
  const saved: unknown = JSON.parse(JSON.stringify(session.serialize()));
  assertQtiAttemptStateV1(saved);
  const restored = createItemSession(document, saved);
  expect(restored.serialize().responses.RESPONSE).toEqual(response);
  const result = restored.score();
  expect(result.diagnostics).toEqual([]);
  expect(result.outcomes).toMatchObject(expected);
  const server = scoreQtiItemServerSide({ itemXml: xml, trustedResponses: { RESPONSE: response } });
  expect(server.diagnostics).toEqual([]);
  expect(server.ok).toBe(true);
  expect(server.outcomes).toMatchObject(expected);
}

const regions = readFileSync(
  new URL("../../../tests/fixtures/semantic-pilots/graphic-boundaries.xml", import.meta.url),
  "utf8",
);
// The implicit closing diagonal runs from (90,90) to (10,10). The explicit
// closing vertex in qti-inside must describe the same closed boundary.
it.each([
  [null, 0, null],
  [["10 10"], 3, true],
  [["90 10"], 3, true],
  [["90 90"], 3, true],
  [["50 10"], 3, true],
  [["90 50"], 3, true],
  [["50 50"], 3, true],
  [["49 50"], -1, false],
  [["51 50"], 3, true],
  [["91 50"], 2, false],
  [["110 90"], 2, false],
  [["111 90"], -1, false],
  [["165 70"], 1, false],
  [["166 70"], -1, false],
  [["85 50", "90 50"], 3, true],
  [["91 50", "90 50", "165 70"], 6, true],
  [["165 70", "90 50", "91 50"], 6, true],
] satisfies [string[] | null, number, boolean | null][])(
  "[ASI-GRAPHIC-AREAS] scores %j after restoration",
  (points, SCORE, TRIANGLE) => {
    grade(regions, points, { SCORE, TRIANGLE });
  },
);

for (const [type, cases] of [
  [
    "graphicAssociate",
    [
      [["D C", "B A"], 1],
      [["A C", "B D"], 0],
      [["A B"], 0],
    ],
  ],
  [
    "graphicGapMatch",
    [
      [["B G2", "A G1"], 1],
      [["A G2", "B G1"], 0],
      [["A G1"], 0],
    ],
  ],
] satisfies [string, [string[], number][]][]) {
  const xml = readFileSync(
    new URL(`../../fixtures/xml/${type}-reference.xml`, import.meta.url),
    "utf8",
  );
  it.each(cases)(`${type} scores restored pairs %j`, (pairs, SCORE) =>
    grade(xml, pairs, { SCORE }),
  );
}

const circle = readFileSync(
  new URL("../../../tests/fixtures/semantic-pilots/circle-grading.xml", import.meta.url),
  "utf8",
);
// Reflect the boundary across the center. Both operators must agree for
// negative displacements, and moving one pixel outward must lose credit.
it.each([
  ["105 32", 1, true],
  ["104 32", 0, false],
  ["32 105", 1, true],
  ["32 104", 0, false],
] as const)("circle grades mirrored point %s after restoration", (point, SCORE, INSIDE) => {
  grade(circle, point, { SCORE, INSIDE });
});

it("distinguishes adjacent points when the squared radius exceeds safe integer precision", () => {
  const large = circle
    .replaceAll("200,200,193", "100000000,100000000,100000000")
    .replace('width="400" height="400"', 'width="200000000" height="200000000"');
  grade(large, "0 100000000", { SCORE: 1, INSIDE: true });
  grade(large, "0 100000001", { SCORE: 0, INSIDE: false });
});
