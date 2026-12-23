import {
  assertQtiAttemptStateV1,
  createItemSession,
  type QtiValue,
} from "@longsightgroup/qti3-core";
import { expect, it } from "vitest";
import { validQtiDocument } from "../../../tests/fixtures/valid-qti-document.js";
import { transcodeQti3Item } from "../../transcoder/src/index.js";
import { migrateQtiItemToQti3 } from "./index.js";

const ids = ["A", "B", "C", "D"];
// Independent grades for each subset. C deducts credit, D is unmapped.
// Columns: additive, bounded with a default penalty, exact match.
const grades: [QtiValue, number, number, number][] = [
  [null, 0, 0, 0],
  [[], 0, 0, 0],
  [["A"], 0.3, 0.3, 0],
  [["B"], 0.7, 0.7, 0],
  [["C"], -0.5, -0.25, 0],
  [["D"], 0, -0.1, 0],
  [["A", "B"], 1, 0.8, 1],
  [["A", "C"], -0.2, -0.2, 0],
  [["A", "D"], 0.3, 0.2, 0],
  [["B", "C"], 0.2, 0.2, 0],
  [["B", "D"], 0.7, 0.6, 0],
  [["C", "D"], -0.5, -0.25, 0],
  [["A", "B", "C"], 0.5, 0.5, 0],
  [["A", "B", "D"], 1, 0.8, 0],
  [["A", "C", "D"], -0.2, -0.25, 0],
  [["B", "C", "D"], 0.2, 0.1, 0],
  [["A", "B", "C", "D"], 0.5, 0.4, 0],
];
const legacy = `<item ident="weighted" title="Weighted"><presentation><response_lid ident="R" rcardinality="Multiple"><render_choice shuffle="Yes">
${ids.map((id) => `<response_label ident="${id}"><material><mattext>${id}</mattext></material></response_label>`).join("")}
</render_choice></response_lid></presentation><resprocessing>
<outcomes><decvar varname="SCORE" vartype="Decimal" defaultval="0"/></outcomes>
${[
  ["A", "0.3"],
  ["B", "0.7"],
  ["C", "-0.5"],
]
  .map(
    ([key, value]) =>
      `<respcondition continue="Yes"><conditionvar><varequal respident="R">${key}</varequal></conditionvar><setvar action="Add" varname="SCORE">${value}</setvar></respcondition>`,
  )
  .join("")}
</resprocessing></item>`;

function source(version: string, exact = false) {
  return `<assessmentItem xmlns="http://www.imsglobal.org/xsd/imsqti_v2p${version}" identifier="weighted" title="Weighted" adaptive="false" timeDependent="false">
  <responseDeclaration identifier="RESPONSE" cardinality="multiple" baseType="identifier"><correctResponse><value>A</value><value>B</value></correctResponse>
  ${
    exact
      ? ""
      : `<mapping defaultValue="-0.1" lowerBound="-0.25" upperBound="0.8">
  <mapEntry mapKey="C" mappedValue="-0.5"/><mapEntry mapKey="B" mappedValue="0.7"/><mapEntry mapKey="A" mappedValue="0.3"/></mapping>`
  }</responseDeclaration>
  <outcomeDeclaration identifier="SCORE" cardinality="single" baseType="float"/>
  <itemBody><choiceInteraction responseIdentifier="RESPONSE" maxChoices="4" shuffle="true">${ids.map((id) => `<simpleChoice identifier="${id}">${id}</simpleChoice>`).join("")}</choiceInteraction></itemBody>
  <responseProcessing template="http://www.imsglobal.org/question/qti_v2p${version}/rptemplates/${exact ? "match_correct" : "map_response"}"/></assessmentItem>`;
}

function migrate(xml: string, repairPolicy: "none" | "safe") {
  const result = migrateQtiItemToQti3({ xml }, { repairPolicy, unsupportedPolicy: "diagnostic" });
  expect(result.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
  if (!result.xml) throw new Error("Missing migrated XML");
  return result.xml;
}
for (const [label, xml, column] of [
  ["1.2 additive", legacy, 1],
  [
    "1.2 subtract",
    legacy.replace('action="Add" varname="SCORE">-0.5', 'action="Subtract" varname="SCORE">0.5'),
    1,
  ],
  ["2.1 bounded", source("1"), 2],
  ["2.2 bounded", source("2"), 2],
  ["2.1 exact", source("1", true), 3],
  ["2.2 exact", source("2", true), 3],
] as const) {
  it.each(["none", "safe"] as const)(`multiple response ${label} with %s repair`, (repair) => {
    const migrated = migrate(xml, repair);
    const versions = [migrated];
    for (const profile of ["qti21-standard@1", "qti22-standard@1"] as const) {
      const exported = transcodeQti3Item({ kind: "xml", xml: migrated }, { profile });
      if (!exported.ok) throw new Error(JSON.stringify(exported.diagnostics));
      versions.push(migrate(exported.xml, repair));
    }
    for (const version of versions) {
      const document = validQtiDocument(version);
      for (const row of grades) {
        const answer = row[0];
        const session = createItemSession(document, undefined, { presentationSeed: 1 });
        expect(session.respond("RESPONSE", answer)).toEqual([]);
        const saved: unknown = JSON.parse(JSON.stringify(session.serialize()));
        assertQtiAttemptStateV1(saved);
        const resumed = createItemSession(document, saved, { presentationSeed: 2 });
        expect(resumed.presentation()).toEqual(session.presentation());
        function checkScore(selection: QtiValue) {
          const result = resumed.score();
          expect(result.diagnostics).toEqual([]);
          expect(result.state.responses.RESPONSE).toEqual(selection);
          expect(result.outcomes.SCORE).toBe(row[column]);
        }
        checkScore(answer);
        if (Array.isArray(answer) && answer.length > 1) {
          const reversed = answer.toReversed();
          expect(resumed.respond("RESPONSE", reversed)).toEqual([]);
          checkScore(reversed);
        }
      }
    }
  });
}

it.each([
  [
    "scaled source",
    legacy.replace(
      "<presentation>",
      "<itemmetadata><qtimetadata><qtimetadatafield><fieldlabel>points_possible</fieldlabel><fieldentry>10</fieldentry></qtimetadatafield></qtimetadata></itemmetadata><presentation>",
    ),
  ],
  ["restricted selection", legacy.replace("<render_choice ", '<render_choice maxnumber="2" ')],
  ["stop on match", legacy.replace('continue="Yes"', 'continue="No"')],
  ["overwriting credit", legacy.replace('action="Add"', 'action="Set"')],
  ["bounded legacy", legacy.replace('defaultval="0"', 'minvalue="0" defaultval="0"')],
  ["indexed predicate", legacy.replace("<varequal ", '<varequal index="1" ')],
  ["unknown label", legacy.replace(">C</varequal>", ">X</varequal>")],
  ["repeated key", legacy.replace(">C</varequal>", ">B</varequal>")],
  ["nonzero initial score", legacy.replace('defaultval="0"', 'defaultval="1"')],
])("refuses multiple response %s", (_label, xml) => {
  for (const repairPolicy of ["none", "safe"] as const) {
    const result = migrateQtiItemToQti3({ xml }, { repairPolicy, unsupportedPolicy: "diagnostic" });
    expect(result.xml).toBeUndefined();
    expect(result.authoringItem).toBeUndefined();
    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({ code: "qti12_response_processing_unsupported", severity: "error" }),
    );
  }
});

it.each(["1", "2"])("rejects QTI 2.%s custom rules despite a usable mapping", (version) => {
  const xml = source(version).replace(
    "/></assessmentItem>",
    '><setOutcomeValue identifier="SCORE"><baseValue baseType="float">-5</baseValue></setOutcomeValue></responseProcessing></assessmentItem>',
  );
  for (const repairPolicy of ["none", "safe"] as const) {
    const result = migrateQtiItemToQti3({ xml }, { repairPolicy, unsupportedPolicy: "diagnostic" });
    expect(result.xml).toBeUndefined();
    expect(result.authoringItem).toBeUndefined();
    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({
        code: "qti2_response_processing_not_preserved",
        severity: "error",
      }),
    );
  }
});
