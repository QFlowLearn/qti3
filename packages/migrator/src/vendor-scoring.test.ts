import { createStoredZip } from "../../../tests/fixtures/package-zip.js";
import {
  createItemSession,
  scoreQtiItemServerSide,
  type QtiValue,
} from "@longsightgroup/qti3-core";
import { expect, it } from "vitest";
import { validQtiDocument } from "../../../tests/fixtures/valid-qti-document.js";
import { transcodeQti3Item, transcodeQti3Package } from "../../transcoder/src/index.js";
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

// Canvas exports answer IDs as strings, including purely numeric IDs.
const numericCanvas = canvasChoiceXml("2.5")
  .replace("Which city is in France?", "Which city is in Germany?")
  .replace('ident="A"', 'ident="101"')
  .replace('ident="B"', 'ident="202"')
  .replace(">A</varequal>", ">202</varequal>");
const excludeFirst = '<not><varequal respident="response1">101</varequal></not>';
const multipleCanvas = numericCanvas
  .replace("multiple_choice_question", "multiple_answers_question")
  .replace('rcardinality="Single"', 'rcardinality="Multiple"')
  .replace("Which city is in Germany?", "Which cities are outside France?")
  .replace(
    "</render_choice>",
    '<response_label ident="303"><material><mattext>Rome</mattext></material></response_label></render_choice>',
  )
  .replace("<conditionvar>", `<conditionvar><and>${excludeFirst}`)
  .replace(
    "</conditionvar>",
    '<varequal respident="response1">303</varequal></and></conditionvar>',
  );

const first = "CHOICE_1",
  second = "CHOICE_2",
  third = "CHOICE_3";
const canvasCases: [string, string, Grade[]][] = [
  [
    "numeric single-answer key",
    numericCanvas,
    [
      [null, 0],
      [first, 0],
      [second, 2.5],
    ],
  ],
  [
    "true/false key",
    numericCanvas
      .replaceAll("response1", "1888")
      .replace("multiple_choice_question", "true_false_question")
      .replace("Which city is in Germany?", "Berlin is in France.")
      .replace(">Paris<", ">True<")
      .replace(">Berlin<", ">False<"),
    [
      [null, 0],
      [first, 0],
      [second, 2.5],
    ],
  ],
  [
    "multiple-answer exact set",
    multipleCanvas,
    [
      [null, 0],
      [[first], 0],
      [[second], 0],
      [[third], 0],
      [[first, second], 0],
      [[first, third], 0],
      [[second, third], 2.5],
      [[third, second], 2.5],
      [[first, second, third], 0],
    ],
  ],
];

it.each(canvasCases)(
  "preserves the Canvas %s through both quiz profiles",
  async (_, xml, grades) => {
    for (const repairPolicy of ["none", "safe"] as const) {
      const item = (await migrateQtiToQti3({ xml }, { repairPolicy })).items[0];
      if (!item.xml) throw new Error(JSON.stringify(item.diagnostics));
      checkGrades(item.xml, 2.5, grades);
      if (xml === multipleCanvas)
        expect(item.diagnostics).toContainEqual(
          expect.objectContaining({ code: "qti12_canvas_exact_set_review", severity: "warning" }),
        );
      for (const profile of ["canvas-classic-quizzes@1", "canvas-new-quizzes@1"] as const) {
        const out = transcodeQti3Item({ kind: "xml", xml: item.xml }, { profile });
        if (!out.ok) throw new Error(JSON.stringify(out.diagnostics));
        const restored = (await migrateQtiToQti3({ xml: out.xml }, { repairPolicy })).items[0];
        if (!restored.xml) throw new Error(JSON.stringify(restored.diagnostics));
        checkGrades(restored.xml, 2.5, grades);
      }
    }
  },
);

it.each([
  [
    "duplicate question type",
    multipleCanvas.replace(
      "</qtimetadata>",
      "<qtimetadatafield><fieldlabel>question_type</fieldlabel><fieldentry>multiple_choice_question</fieldentry></qtimetadatafield></qtimetadata>",
    ),
  ],
  ["normalized ID collision", multipleCanvas.replaceAll("303", "CHOICE_2")],
  ["missing exclusion", multipleCanvas.replace(excludeFirst, "")],
  ["contradictory comparison", multipleCanvas.replace(">101</varequal>", ">202</varequal>")],
  ["wrong response", multipleCanvas.replace('respident="response1"', 'respident="other"')],
  ["indexed comparison", multipleCanvas.replace("<varequal ", '<varequal index="1" ')],
  ["changed percentage", multipleCanvas.replace(">100</setvar>", ">75</setvar>")],
  ["unknown single-answer key", numericCanvas.replace(">202</varequal>", ">999</varequal>")],
])("rejects a Canvas %s without guessing a grade", async (_, xml) => {
  for (const repairPolicy of ["none", "safe"] as const) {
    const item = (await migrateQtiToQti3({ xml }, { repairPolicy })).items[0];
    expect(item.xml).toBeUndefined();
    expect(item.diagnostics).toContainEqual(
      expect.objectContaining({ code: "qti12_response_processing_unsupported", severity: "error" }),
    );
  }
});

it.each(["canvas-classic-quizzes@1", "canvas-new-quizzes@1"] as const)(
  "reports lost weights and reimports the exact-set rule actually emitted by %s",
  async (profile) => {
    const source = migrateMoodleXmlToQti3({ xml: moodle("2.5", ["70", "30", "-50"]) }).items[0].xml;
    if (!source) throw new Error("Missing weighted question");
    checkGrades(source, 2.5, [
      [[a], 1.75],
      [[a, c], 0.5],
      [[a, b], 2.5],
    ]);
    const out = transcodeQti3Item({ kind: "xml", xml: source }, { profile });
    if (!out.ok) throw new Error(JSON.stringify(out.diagnostics));
    expect(out.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: "profile.canvas.scoring.choice_rebuilt",
          severity: "warning",
        }),
        expect.objectContaining({
          code: "profile.canvas.scoring.multiple_answers_review",
          severity: "warning",
        }),
      ]),
    );
    const restored = (await migrateQtiToQti3({ xml: out.xml }, { repairPolicy: "none" })).items[0];
    if (!restored.xml) throw new Error(JSON.stringify(restored.diagnostics));
    checkGrades(restored.xml, 2.5, [
      [[a], 0],
      [[a, c], 0],
      [[a, b], 2.5],
      [[a, b, c], 0],
    ]);
  },
);

function moodle(points: string, percentages: string[], single = false) {
  return `<quiz><question type="multichoice"><name><text>Weights</text></name><questiontext format="html"><text>Choose</text></questiontext><defaultgrade>${points}</defaultgrade><single>${single}</single>${percentages.map((fraction, i) => `<answer fraction="${fraction}"><text>Choice ${i + 1}</text></answer>`).join("")}</question></quiz>`;
}

const a = "OPTION_1",
  b = "OPTION_2",
  c = "OPTION_3";
function checkMoodleExchange(points: number, fractions: string[], grades: Grade[], single = false) {
  const source = migrateMoodleXmlToQti3({ xml: moodle(String(points), fractions, single) })
    .items[0];
  expect(source.diagnostics).toEqual([]);
  if (!source.xml) throw new Error("Missing imported question");
  checkExchange(source.xml, points, grades);
  const out = transcodeQti3Item({ kind: "xml", xml: source.xml }, { profile: "moodle-xml@1" });
  if (!out.ok) throw new Error(JSON.stringify(out.diagnostics));
  expect(out.xml.match(/<answer fraction="([^"]+)"/g)).toEqual(
    fractions.map((weight) => `<answer fraction="${weight}"`),
  );
  expect(out.diagnostics.map((d) => d.code)).not.toContain(
    "profile.moodle.xml.scoring.choice_rebuilt",
  );
  for (const repairPolicy of ["none", "safe"] as const) {
    const restored = migrateMoodleXmlToQti3({ xml: out.xml }, { repairPolicy }).items[0];
    expect(restored.diagnostics).toEqual([]);
    if (!restored.xml) throw new Error("Missing reimported question");
    checkGrades(restored.xml, points, grades);
  }
  return source.xml;
}

// Moodle question/type/multichoice/question.php, qtype_multichoice_multi_question::grade_response.
// Sum selected fractions, then clamp the total to [0,1] before applying defaultgrade.
it("preserves unequal Moodle credit and deducts before flooring the total", () => {
  checkMoodleExchange(
    2.5,
    ["70", "30", "-50"],
    [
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
    ],
  );
});

it("keeps authored fractions distinct even near equal shares", () => {
  checkMoodleExchange(
    10,
    ["49.99999", "50.00001", "0"],
    [
      [[a], 4.999999],
      [[b], 5.000001],
      [[a, b], 10],
    ],
  );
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
  checkMoodleExchange(
    3,
    ["33.33334", "33.33334", "33.33334"],
    [
      [[a], 1.0000002],
      [[a, b], 2.0000004],
      [[a, b, c], 3],
    ],
  );
});

it("applies cancelling decimal awards before the zero floor", () => {
  checkMoodleExchange(
    0.3,
    ["10", "20", "70", "-30"],
    [
      [[a], 0.03],
      [[b], 0.06],
      [[a, b, "OPTION_4"], 0],
      [[a, b, c], 0.3],
    ],
  );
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

it("keeps the full-credit single-answer key when a partial answer precedes it", () => {
  const xml = checkMoodleExchange(
    2.5,
    ["40", "100", "0"],
    [
      [null, 0],
      [a, 1],
      [b, 2.5],
      [c, 0],
    ],
    true,
  );
  expect(createItemSession(validQtiDocument(xml)).correctResponses().RESPONSE).toBe(b);
});

it("preserves mapped marks by identifier in the Moodle question bank when entries are reordered", async () => {
  const source = migrateMoodleXmlToQti3({ xml: moodle("2.5", ["70", "30", "-50"]) }).items[0]?.xml;
  if (!source) throw new Error("Missing mapped choice");
  const xml = source.replace(/(<qti-map-entry [^>]+\/>)(\s+)(<qti-map-entry [^>]+\/>)/, "$3$2$1");
  validQtiDocument(xml);
  const result = await transcodeQti3Package(
    {
      kind: "authoringPackage",
      package: {
        identifier: "BANK",
        title: "Bank",
        items: [{ kind: "xml", identifier: "Weights", path: "items/weights.xml", xml }],
      },
    },
    { profile: "moodle-xml@1" },
  );
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
  const bank = result.files.find((file) => file.path === "moodle_questions.xml")?.data;
  if (typeof bank !== "string") throw new Error("Missing question bank");
  const restored = migrateMoodleXmlToQti3({ xml: bank }).items[0]?.xml;
  if (!restored) throw new Error("Missing reimported question");
  checkGrades(restored, 2.5, [
    [[a, c], 0.5],
    [[b, c], 0],
  ]);
});

it.each([
  ["a deduction beyond XML precision", 'mapped-value="-1.25"', 'mapped-value="-1.2500000001"'],
  ["negative scores", 'lower-bound="0"', 'lower-bound="-2.5"'],
  ["a lower ceiling", 'upper-bound="2.5"', 'upper-bound="2"'],
  ["a selection cap", 'max-choices="0"', 'max-choices="2"'],
])("discloses rebuilt Moodle grades for %s", (_, before, after) => {
  const xml = migrateMoodleXmlToQti3({
    xml: moodle("2.5", ["70", "30", "-50"]),
  }).items[0]?.xml?.replace(before, after);
  if (!xml) throw new Error("Missing mapped choice");
  validQtiDocument(xml);
  const out = transcodeQti3Item({ kind: "xml", xml }, { profile: "moodle-xml@1" });
  expect(out.ok).toBe(true);
  expect(out.diagnostics).toContainEqual(
    expect.objectContaining({
      code: "profile.moodle.xml.scoring.choice_rebuilt",
      severity: "warning",
    }),
  );
});

function moodleEntry(type: string, full: string, partial: string, tolerance = "0") {
  const range = type === "numerical" ? `<tolerance>${tolerance}</tolerance>` : "";
  return `<quiz><question type="${type}"><name><text>Result</text></name>
 <questiontext format="html"><text>Enter the result</text></questiontext>
 <defaultgrade>0.1</defaultgrade>${type === "shortanswer" ? "<usecase>0</usecase>" : ""}
 <answer fraction="70"><text>${partial}</text>${range}</answer>
 <answer fraction="100"><text>${full}</text>${range}</answer></question></quiz>`;
}

it.each<[string, string, string, Grade[]]>([
  [
    "shortanswer",
    "NaCl",
    "Salt",
    [
      ["nacl", 0.1],
      ["SALT", 0.07],
      ["water", 0],
      [null, 0],
    ],
  ],
  [
    "numerical",
    "0",
    "-2.5",
    [
      [0, 0.1],
      [-2.5, 0.07],
      [-2.4999, 0],
      [null, 0],
    ],
  ],
])(
  "retains Moodle %s maximum and decimal partial credit through QTI exchange",
  (type, full, partial, grades) => {
    const item = migrateMoodleXmlToQti3({ xml: moodleEntry(type, full, partial) }).items[0];
    expect(item.diagnostics).toEqual([]);
    checkExchange(item.xml, 0.1, grades);
  },
);

const canvasText = `<questestinterop><item ident="TEXT" title="Result"><itemmetadata><qtimetadata>
 <qtimetadatafield><fieldlabel>question_type</fieldlabel><fieldentry>short_answer_question</fieldentry></qtimetadatafield>
 <qtimetadatafield><fieldlabel>points_possible</fieldlabel><fieldentry>0.25</fieldentry></qtimetadatafield>
 </qtimetadata></itemmetadata><presentation><material><mattext>Enter the result</mattext></material>
 <response_str ident="RESPONSE" rcardinality="Single"><render_fib fibtype="String" rows="1"/></response_str></presentation>
 <resprocessing><outcomes><decvar varname="SCORE" vartype="Decimal" minvalue="0" maxvalue="100"/></outcomes>
 <respcondition continue="No"><conditionvar><varequal respident="RESPONSE" case="Yes">NaCl</varequal></conditionvar>
 <setvar action="Set" varname="SCORE">100</setvar></respcondition></resprocessing></item></questestinterop>`;

it("preserves fractional Canvas short-answer points through both quiz profiles", async () => {
  const grades: Grade[] = [
    ["NaCl", 0.25],
    ["nacl", 0],
    ["salt", 0],
    [null, 0],
  ];
  for (const repairPolicy of ["none", "safe"] as const) {
    const item = (await migrateQtiToQti3({ xml: canvasText }, { repairPolicy })).items[0];
    if (!item.xml) throw new Error(JSON.stringify(item.diagnostics));
    checkGrades(item.xml, 0.25, grades);
    for (const profile of ["canvas-classic-quizzes@1", "canvas-new-quizzes@1"] as const) {
      const out = transcodeQti3Item({ kind: "xml", xml: item.xml }, { profile });
      if (!out.ok) throw new Error(JSON.stringify(out.diagnostics));
      const restored = (await migrateQtiToQti3({ xml: out.xml }, { repairPolicy })).items[0];
      if (!restored.xml) throw new Error(JSON.stringify(restored.diagnostics));
      checkGrades(restored.xml, 0.25, grades);
    }
  }
});

it.each(["canvas-classic-quizzes@1", "canvas-new-quizzes@1", "moodle-xml@1"] as const)(
  "discloses lost alternate marks in %s and checks the exported grades",
  async (profile) => {
    const source = migrateMoodleXmlToQti3({ xml: moodleEntry("shortanswer", "NaCl", "Salt") })
      .items[0];
    if (!source.xml) throw new Error(JSON.stringify(source.diagnostics));
    const out = transcodeQti3Item({ kind: "xml", xml: source.xml }, { profile });
    if (!out.ok) throw new Error(JSON.stringify(out.diagnostics));
    const item =
      profile === "moodle-xml@1"
        ? migrateMoodleXmlToQti3({ xml: out.xml }).items[0]
        : (await migrateQtiToQti3({ xml: out.xml })).items[0];
    if (!item.xml) throw new Error(JSON.stringify(item.diagnostics));
    checkGrades(item.xml, 0.1, [
      ["NaCl", 0.1],
      ["nacl", 0],
      ["Salt", 0],
    ]);
    expect(out.diagnostics).toContainEqual(
      expect.objectContaining({
        severity: "warning",
        code:
          profile === "moodle-xml@1"
            ? "profile.moodle.xml.scoring.text_entry_rebuilt"
            : "profile.canvas.scoring.text_entry_rebuilt",
      }),
    );
  },
);

it.each([
  ["partial percentage", canvasText.replace(">100</setvar>", ">70</setvar>")],
  ["numeric comparison", canvasText.replace('fibtype="String"', 'fibtype="Decimal"')],
  ["foreign response", canvasText.replace('respident="RESPONSE"', 'respident="OTHER"')],
  ["missing text", canvasText.replace(">NaCl<", "><")],
])("rejects a Canvas short answer with %s", async (_, xml) => {
  for (const repairPolicy of ["none", "safe"] as const) {
    const item = (await migrateQtiToQti3({ xml }, { repairPolicy })).items[0];
    expect(item.xml).toBeUndefined();
    expect(item.diagnostics).toContainEqual(
      expect.objectContaining({ severity: "error", code: "qti12_response_processing_unsupported" }),
    );
  }
});

it("refuses to reduce a Moodle tolerance range to a single exact value", () => {
  for (const repairPolicy of ["none", "safe"] as const) {
    const item = migrateMoodleXmlToQti3(
      { xml: moodleEntry("numerical", "0", "-2.5", "0.01") },
      { repairPolicy },
    ).items[0];
    expect(item.xml).toBeUndefined();
    expect(item.diagnostics).toContainEqual(
      expect.objectContaining({ severity: "error", code: "lms_scoring_not_preserved" }),
    );
  }
});

it.each(["Canvas", "Moodle"])(
  "retains the %s short-answer key when all awards are zero",
  async (platform) => {
    const item =
      platform === "Canvas"
        ? (await migrateQtiToQti3({ xml: canvasText.replace(">0.25<", ">0<") })).items[0]
        : migrateMoodleXmlToQti3({
            xml: moodleEntry("shortanswer", "NaCl", "Salt").replace(">0.1<", ">0<"),
          }).items[0];
    if (!item.xml) throw new Error(JSON.stringify(item.diagnostics));
    expect(validQtiDocument(item.xml).item.responseDeclarations[0].correctResponse).toBe("NaCl");
    checkGrades(item.xml, 0, [
      ["NaCl", 0],
      ["Salt", 0],
      [null, 0],
    ]);
  },
);

function newQuizzesPackage(sidecar: string, declared?: string) {
  return {
    filename: "new-quizzes.zip",
    bytes: createStoredZip({
      "imsmanifest.xml": `<manifest><resources><resource identifier="QUIZ" type="imsqti_xmlv1p2"><file href="QUIZ/QUIZ.xml"/></resource></resources></manifest>`,
      "QUIZ/assessment_qti.xml":
        '<questestinterop><assessment ident="QUIZ"><section/></assessment></questestinterop>',
      "non_cc_assessments/QUIZ.xml.qti": sidecar,
      ...(declared ? { "QUIZ/QUIZ.xml": declared } : {}),
    }),
  };
}

it("recovers the scored Canvas New Quizzes assessment only with safe repair", async () => {
  const input = newQuizzesPackage(canvasChoiceXml("4"));
  const strict = await migrateQtiToQti3(input);
  expect(strict.items).toHaveLength(0);
  expect(strict.diagnostics).toContainEqual(
    expect.objectContaining({ code: "package_item_missing", severity: "error" }),
  );
  const repaired = await migrateQtiToQti3(input, { repairPolicy: "safe" });
  expect(repaired.diagnostics).toContainEqual(
    expect.objectContaining({
      code: "canvas_assessment_recovered",
      path: "non_cc_assessments/QUIZ.xml.qti",
    }),
  );
  expect(repaired.items).toHaveLength(1);
  checkExchange(repaired.items[0]?.xml, 4, [
    ["A", 4],
    ["B", 0],
  ]);
});

it("rejects a different Canvas assessment even when its filename matches", async () => {
  const result = await migrateQtiToQti3(
    newQuizzesPackage(canvasChoiceXml().replace('ident="QUIZ"', 'ident="OTHER"')),
    { repairPolicy: "safe" },
  );
  expect(result.items).toHaveLength(0);
  expect(result.diagnostics).toContainEqual(
    expect.objectContaining({ code: "package_item_missing", severity: "error" }),
  );
});

it("uses the declared Canvas assessment once when both copies exist", async () => {
  const result = await migrateQtiToQti3(
    newQuizzesPackage(canvasChoiceXml("9"), canvasChoiceXml("2")),
    { repairPolicy: "safe" },
  );
  expect(result.items).toHaveLength(1);
  checkExchange(result.items[0]?.xml, 2, [
    ["A", 2],
    ["B", 0],
  ]);
});
