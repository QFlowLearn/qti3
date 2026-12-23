import { readFileSync } from "node:fs";
import {
  assertQtiAttemptStateV1,
  createItemSession,
  type QtiDocument,
  type QtiItemSession,
  type QtiValue,
} from "@longsightgroup/qti3-core";
import { expect, it } from "vitest";
import { validQtiDocument } from "../../../tests/fixtures/valid-qti-document.js";
import { transcodeQti3Item } from "../../transcoder/src/index.js";
import { parseXml, findDescendantByLocalName, attr } from "./xml.js";
import { migrateQtiItemToQti3 } from "./index.js";

// QTI 3.0.1 ASI §§5.88, 7.22 and the standard match_correct / map_response
// templates. The literal grades are independent of both conversion directions.
// Directed pairs have distinct roles, but their order in a multiple response is immaterial.
type Grade = [response: QtiValue, score: number];
const pairs: Grade[] = [
  [null, 0],
  [[], 0],
  [["A X"], 0.3],
  [["B Y"], 0.7],
  [["A Y", "B X"], 0],
  [["A X", "B Y"], 1],
  [["B Y", "A X"], 1],
];
const tables: Record<string, Grade[]> = {
  match: pairs,
  gap: pairs,
  order: [
    [null, 0],
    [[], 0],
    [["B", "C"], 0],
    [["A", "B", "C"], 0],
    [["A", "C", "B"], 0],
    [["B", "A", "C"], 0],
    [["B", "C", "A"], 1],
    [["C", "A", "B"], 0],
    [["C", "B", "A"], 0],
  ],
  text: [
    [null, 0],
    ["", 0],
    ["NaCl", 1],
    ["nacl", 0],
    ["salt", 0.5],
    ["SALT", 0.5],
    [" salt ", -0.25],
    [" salt", 0],
  ],
  integer: [
    [null, 0],
    [12, 1],
    [-12, 0.25],
    [0, 0],
    [13, 0],
  ],
  numeric: [
    [null, 0],
    [0, -0.5],
    [0.2, 0.25],
    [0.3, 1],
    [0.30000000000000004, 0],
  ],
  slider: [
    [null, 0],
    [0.4, -0.2],
    [0, 0.25],
    [0.1, 0],
    [0.3, 1],
    [0.5, 0.5],
  ],
};
const profiles = ["qti21-standard@1", "qti22-standard@1"] as const;

function source(kind: string) {
  return readFileSync(
    new URL(`../../../tests/fixtures/semantic-pilots/grades-${kind}.xml`, import.meta.url),
    "utf8",
  );
}

function exportValidated(kind: string, profile: (typeof profiles)[number]) {
  const xml = source(kind);
  validQtiDocument(xml);
  const exported = transcodeQti3Item({ kind: "xml", xml }, { profile });
  if (!exported.ok) throw new Error(JSON.stringify(exported.diagnostics));
  return exported.xml;
}

function restore(document: QtiDocument, attempt: QtiItemSession) {
  const saved: unknown = JSON.parse(JSON.stringify(attempt.serialize()));
  assertQtiAttemptStateV1(saved);
  return createItemSession(document, saved, { presentationSeed: "new-seed" });
}

function expectScore(session: QtiItemSession, expected: number) {
  const result = session.score();
  expect(result.diagnostics).toEqual([]);
  expect(result.outcomes.SCORE).toBe(expected);
}

function checkGrade(document: QtiDocument, response: QtiValue, expected: number) {
  const session = createItemSession(document, undefined, { presentationSeed: "original" });
  expect(session.respond("RESPONSE", response)).toEqual([]);
  const resumed = restore(document, session);
  expect(resumed.presentation()).toEqual(session.presentation());
  for (const attempt of [session, resumed]) {
    expectScore(attempt, expected);
    const scored = restore(document, attempt);
    expect(scored.serialize().outcomes.SCORE).toBe(expected);
    expectScore(scored, expected);
    expect(scored.respond("RESPONSE", null)).toEqual([]);
    expectScore(scored, 0);
  }
}

for (const [kind, grades] of Object.entries(tables)) {
  it.each(grades)(
    `source ${kind} response %j earns %s across JSON restoration`,
    (response, expected) => {
      checkGrade(validQtiDocument(source(kind)), response, expected);
    },
  );
  for (const profile of profiles) {
    it.each(grades)(`round-trip ${kind} via ${profile}: %j earns %s`, (response, expected) => {
      const xml = exportValidated(kind, profile);
      const result = migrateQtiItemToQti3(
        { kind: "xml", xml },
        { repairPolicy: "none", unsupportedPolicy: "diagnostic" },
      );
      expect(result.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
      if (!result.xml) throw new Error("Missing migrated item");
      checkGrade(validQtiDocument(result.xml), response, expected);
    });
  }
}

// ASI §5.46: the lower endpoint is included and the upper endpoint excluded.
// A migration that replaces this predicate with a single key changes the grade.
const nonPortable = [
  {
    kind: "tolerance",
    code: "qti2_response_processing_not_preserved",
    grades: [
      [null, 0],
      [0.19999999999999998, 0],
      [0.2, 1],
      [0.3, 1],
      [0.39999999999999997, 1],
      [0.4, 0],
    ],
  },
  {
    kind: "capped",
    code: "qti2_response_mapping_not_preserved",
    grades: [
      [null, 0],
      [0.3, 0.75],
      [0.4, -0.1],
      [0.5, 0.5],
    ],
  },
] satisfies { kind: string; code: string; grades: Grade[] }[];

for (const { kind, code, grades } of nonPortable) {
  it.each(grades)(
    `source ${kind} response %j earns %s across JSON restoration`,
    (response, expected) => {
      checkGrade(validQtiDocument(source(kind)), response, expected);
    },
  );
  it.each(profiles)(
    `preserves ${kind} in %s and prevents a silent grading downgrade on reimport`,
    (profile) => {
      const xml = exportValidated(kind, profile);
      const root = parseXml(xml, profile).documentElement;
      if (kind === "capped") {
        const mapping = findDescendantByLocalName(root, "mapping");
        expect(attr(mapping, "lowerBound")).toBe("-0.1");
        expect(attr(mapping, "upperBound")).toBe("0.75");
      } else {
        const equal = findDescendantByLocalName(root, "equal");
        expect(attr(equal, "toleranceMode")).toBe("absolute");
        expect(attr(equal, "tolerance")).toBe("0.1");
        expect(attr(equal, "includeUpperBound")).toBe("false");
      }
      for (const repairPolicy of ["none", "safe"] as const) {
        const result = migrateQtiItemToQti3(
          { kind: "xml", xml },
          { repairPolicy, unsupportedPolicy: "diagnostic" },
        );
        expect(result.diagnostics).toContainEqual(
          expect.objectContaining({ severity: "error", code }),
        );
        expect(result.xml).toBeUndefined();
        expect(result.authoringItem).toBeUndefined();
      }
    },
  );
}
