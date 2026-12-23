import {
  createItemSession,
  scoreQtiItemServerSide,
  type QtiValue,
} from "@longsightgroup/qti3-core";
import { expect, it } from "vitest";
import { validQtiDocument } from "../../../tests/fixtures/valid-qti-document.js";
import { transcodeQti3Item } from "../../transcoder/src/index.js";
import { canvasChoiceXml } from "./canvas-export-fixture.js";
import { migrateMoodleXmlToQti3, migrateQtiItemToQti3, migrateQtiToQti3 } from "./index.js";

type Grade = [QtiValue, number];

function checkGrades(xml: string, maximum: number, grades: Grade[]) {
  const document = validQtiDocument(xml);
  for (const [response, expected] of grades) {
    const session = createItemSession(document);
    session.respond("RESPONSE", response);
    expect(session.score().outcomes).toMatchObject({
      SCORE: expected,
      MAXSCORE: maximum,
    });
    expect(
      scoreQtiItemServerSide({ itemXml: xml, trustedResponses: { RESPONSE: response } }),
    ).toMatchObject({ ok: true, score: expected });
  }
}

function checkExchange(xml: string | undefined, maximum: number, grades: Grade[]) {
  if (!xml) throw new Error("Missing item");
  checkGrades(xml, maximum, grades);
  for (const profile of ["qti21-standard@1", "qti22-standard@1"] as const) {
    const out = transcodeQti3Item({ kind: "xml", xml }, { profile });
    if (!out.ok) throw new Error(JSON.stringify(out.diagnostics));
    for (const repairPolicy of ["safe", "none"] as const) {
      const item = migrateQtiItemToQti3({ xml: out.xml }, { repairPolicy });
      expect(item.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
      checkGrades(item.xml, maximum, grades);
    }
  }
}

it.each([0, 0.25, 2.5, 10])(
  "scales Canvas 100 percent exactly once to %s points",
  async (maximum) => {
    const result = await migrateQtiToQti3({ xml: canvasChoiceXml(String(maximum)) });
    checkExchange(result.items[0]?.xml, maximum, [
      ["A", maximum],
      ["B", 0],
      [null, 0],
    ]);
  },
);

const unrecognizedScale = canvasChoiceXml("8")
  .replace("multiple_choice_question", "other_vendor")
  .replace(">100</setvar>", ">1</setvar>");
it.each([
  ["unrecognized point scale", unrecognizedScale],
  ["unsupported percentage award", canvasChoiceXml().replace(">100</setvar>", ">75</setvar>")],
  [
    "ambiguous point scale",
    canvasChoiceXml().replace(
      "</qtimetadata>",
      "<qtimetadatafield><fieldlabel>points_possible</fieldlabel><fieldentry>9</fieldentry></qtimetadatafield></qtimetadata>",
    ),
  ],
])("refuses legacy %s under both repair policies", async (_, xml) => {
  for (const repairPolicy of ["none", "safe"] as const) {
    const result = await migrateQtiToQti3({ xml }, { repairPolicy });
    expect(result.items[0]?.xml).toBeUndefined();
    expect(result.items[0]?.diagnostics).toContainEqual(
      expect.objectContaining({ severity: "error", code: "qti12_response_processing_unsupported" }),
    );
  }
});

function moodle(points: string, percentages: string[]) {
  return `<quiz><question type="multichoice"><name><text>Weights</text></name><questiontext format="html"><text>Choose</text></questiontext><defaultgrade>${points}</defaultgrade><single>false</single>${percentages.map((fraction, i) => `<answer fraction="${fraction}"><text>Choice ${i + 1}</text></answer>`).join("")}</question></quiz>`;
}

const a = "OPTION_1",
  b = "OPTION_2",
  c = "OPTION_3";
// Moodle question/type/multichoice/question.php, qtype_multichoice_multi_question::grade_response.
// Sum selected fractions, then clamp the total to [0,1] before applying defaultgrade.
it("preserves unequal Moodle credit and deducts before flooring the total", () => {
  const result = migrateMoodleXmlToQti3({ xml: moodle("2.5", ["70", "30", "-50"]) });
  expect(result.items[0]?.diagnostics).toEqual([]);
  checkExchange(result.items[0]?.xml, 2.5, [
    [null, 0],
    [[], 0],
    [[a], 1.75],
    [[b], 0.75],
    [[c], 0],
    [[a, b], 2.5],
    [[a, c], 0.5],
    [[c, a], 0.5],
    [[b, c], 0],
    [[a, b, c], 1.25],
  ]);
});

it("keeps authored fractions distinct even near equal shares", () => {
  const result = migrateMoodleXmlToQti3({ xml: moodle("10", ["49.99999", "50.00001", "0"]) });
  checkExchange(result.items[0]?.xml, 10, [
    [[a], 4.999999],
    [[b], 5.000001],
    [[a, b], 10],
  ]);
});

it.each([
  ["overallocated", ["80", "30"]],
  ["underallocated", ["20", "30"]],
  ["invalid percentage", ["100", "0x0"]],
])("refuses %s Moodle weights", (_, weights) => {
  for (const repairPolicy of ["none", "safe"] as const) {
    const item = migrateMoodleXmlToQti3({ xml: moodle("3", weights) }, { repairPolicy }).items[0];
    expect(item.xml).toBeUndefined();
    expect(item.diagnostics).toContainEqual(
      expect.objectContaining({ severity: "error", code: "lms_scoring_not_preserved" }),
    );
  }
});

it("caps a rounded Moodle total without rounding the individual choices", () => {
  const item = migrateMoodleXmlToQti3({ xml: moodle("3", ["33.33334", "33.33334", "33.33334"]) })
    .items[0];
  checkExchange(item.xml, 3, [
    [[a], 1.0000002],
    [[a, b], 2.0000004],
    [[a, b, c], 3],
  ]);
});

it("applies cancelling decimal awards before the zero floor", () => {
  const item = migrateMoodleXmlToQti3({ xml: moodle("0.3", ["10", "20", "70", "-30"]) }).items[0];
  checkExchange(item.xml, 0.3, [
    [[a], 0.03],
    [[b], 0.06],
    [[a, b, "OPTION_4"], 0],
    [[a, b, c], 0.3],
  ]);
});

it("rejects conflicting Moodle mark declarations", () => {
  const xml = moodle("2", ["50", "50", "0"]).replace(
    "<single>",
    "<defaultgrade>5</defaultgrade><single>",
  );
  const item = migrateMoodleXmlToQti3({ xml }).items[0];
  expect(item.xml).toBeUndefined();
  expect(item.diagnostics).toContainEqual(
    expect.objectContaining({ severity: "error", code: "lms_scoring_not_preserved" }),
  );
});
