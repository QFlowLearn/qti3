import { readFileSync } from "node:fs";
import {
  createItemSession,
  scoreQtiItemServerSide,
  type QtiValue,
} from "@longsightgroup/qti3-core";
import { expect, it } from "vitest";
import { validQtiDocument } from "../../../tests/fixtures/valid-qti-document.js";
import { transcodeQti3Item, transcodeQti3Package } from "../../transcoder/src/index.js";
import { migrateMoodleXmlToQti3, migrateQtiItemToQti3 } from "./index.js";
import { parseXml, serializeNode } from "./xml.js";

const relations = readFileSync(
  new URL("../../../tests/fixtures/semantic-pilots/mixed-relations.xml", import.meta.url),
  "utf8",
);
const standard = ["qti21-standard@1", "qti22-standard@1"] as const;
const policies = ["none", "safe"] as const;

function checkGrades(xml: string, cases: [Record<string, QtiValue>, number][]) {
  const document = validQtiDocument(xml);
  for (const [responses, expected] of cases) {
    const session = createItemSession(document);
    for (const [id, value] of Object.entries(responses))
      expect(session.respond(id, value)).toEqual([]);
    const result = session.score();
    expect(result.diagnostics).toEqual([]);
    expect(result.outcomes.SCORE).toBe(expected);
    const server = scoreQtiItemServerSide({ itemXml: xml, trustedResponses: responses });
    expect(server.ok).toBe(true);
    expect(server.score).toBe(expected);
  }
  return document.item;
}

it("mixed matching and ordering keep distinct weights despite shared choice names", () => {
  const ordered = ["B", "C", "A"];
  checkGrades(relations, [
    [{ PAIRS: null, SEQUENCE: null }, 0],
    [{ PAIRS: ["A X"], SEQUENCE: ["B", "A", "C"] }, 0.3],
    [{ PAIRS: ["B Y"], SEQUENCE: ordered }, 2.7],
    [{ PAIRS: ["A Y", "B X"], SEQUENCE: ordered }, 2],
    [{ PAIRS: ["B Y", "A X"], SEQUENCE: ordered }, 3],
    [{ PAIRS: ["A X", "B Y"], SEQUENCE: null }, 1],
  ]);
});

it.each(standard)("mixed %s export retains both rules and refuses partial reimport", (profile) => {
  const result = transcodeQti3Item({ kind: "xml", xml: relations }, { profile });
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
  const doc = parseXml(result.xml, profile);
  const nodes = (name: string) => Array.from(doc.getElementsByTagName(name));
  expect(
    nodes("mapEntry").map((n) => [n.getAttribute("mapKey"), n.getAttribute("mappedValue")]),
  ).toEqual([
    ["A X", "0.3"],
    ["B Y", "0.7"],
  ]);
  expect(nodes("mapResponse").map((n) => n.getAttribute("identifier"))).toEqual(["PAIRS"]);
  expect(nodes("correct").map((n) => n.getAttribute("identifier"))).toEqual(["SEQUENCE"]);
  expect(nodes("matchInteraction")[0]?.getAttribute("responseIdentifier")).toBe("PAIRS");
  expect(nodes("orderInteraction")[0]?.getAttribute("responseIdentifier")).toBe("SEQUENCE");
  expect(
    Array.from(nodes("correctResponse")[0]!.getElementsByTagName("value"), (n) => n.textContent),
  ).toEqual(["B", "C", "A"]);
  const sum = nodes("sum")[0]!;
  expect(sum.getElementsByTagName("variable")[0]?.getAttribute("identifier")).toBe("SCORE");
  expect(sum.getElementsByTagName("baseValue")[0]?.textContent).toBe("2");
  expect(nodes("outcomeDeclaration")[0]?.getAttribute("normalMaximum")).toBe("3");
  for (const repairPolicy of policies) {
    const imported = migrateQtiItemToQti3({ xml: result.xml }, { repairPolicy });
    expect(imported.xml).toBeUndefined();
    expect(imported.authoringItem).toBeUndefined();
    expect(imported.diagnostics).toContainEqual(
      expect.objectContaining({
        severity: "error",
        code: "qti2_composite_interactions_unsupported",
      }),
    );
  }
});

const cloze = `<quiz><question type="cloze"><name><text>Water</text></name><questiontext format="html"><text><![CDATA[<p>{2:SAC:=ice~%50%solid} at {1:NUMERICAL:=0:0} Celsius or {3:NUMERICAL:=32:0} Fahrenheit.</p>]]></text></questiontext><defaultgrade>6</defaultgrade></question></quiz>`;

function checkWater(xml: string) {
  const item = checkGrades(xml, [
    [{ RESPONSE_1: null, RESPONSE_2: null, RESPONSE_3: null }, 0],
    [{ RESPONSE_1: "ICE", RESPONSE_2: 0, RESPONSE_3: null }, 1],
    [{ RESPONSE_1: "ice", RESPONSE_2: 32, RESPONSE_3: 0 }, 2],
    [{ RESPONSE_1: null, RESPONSE_2: null, RESPONSE_3: 32 }, 3],
    [{ RESPONSE_1: "solid", RESPONSE_2: 0, RESPONSE_3: 32 }, 5],
    [{ RESPONSE_1: "ice", RESPONSE_2: 0, RESPONSE_3: 32 }, 6],
  ]);
  expect(
    item.responseDeclarations.map((d) => [d.identifier, d.baseType, d.correctResponse]),
  ).toEqual([
    ["RESPONSE_1", "string", "ice"],
    ["RESPONSE_2", "float", 0],
    ["RESPONSE_3", "float", 32],
  ]);
  expect(item.outcomeDeclarations.find((d) => d.identifier === "MAXSCORE")?.defaultValue).toBe(6);
}

it.each(standard)("mixed text and numbers bind by identifier through %s", (profile) => {
  const item = migrateMoodleXmlToQti3({ xml: cloze }).items[0];
  if (!item.xml) throw new Error(JSON.stringify(item.diagnostics));
  checkWater(item.xml);
  const result = transcodeQti3Item({ kind: "xml", xml: item.xml }, { profile });
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
  // Declaration order is independent of the order of the blanks in the prompt.
  const doc = parseXml(result.xml, profile);
  const declarations = doc.getElementsByTagName("responseDeclaration");
  doc.documentElement.insertBefore(declarations[2]!, declarations[0]!);
  const xml = serializeNode(doc.documentElement);
  for (const repairPolicy of policies) {
    const imported = migrateQtiItemToQti3({ xml }, { repairPolicy });
    if (!imported.xml) throw new Error(JSON.stringify(imported.diagnostics));
    checkWater(imported.xml);
  }
});

const legacy = ["qti12-standard@1", "canvas-classic-quizzes@1", "canvas-new-quizzes@1"] as const;
const compositeCode = "profile.qti12.scoring.composite_rebuilt";

it.each(legacy)("mixed choice and numeric bonus loss reaches both mappings for %s", (profile) => {
  const xml = readFileSync(
    new URL("../../../tests/fixtures/semantic-pilots/composite.xml", import.meta.url),
    "utf8",
  );
  const item = transcodeQti3Item({ kind: "xml", xml }, { profile });
  if (!item.ok) throw new Error(JSON.stringify(item.diagnostics));
  expect(item.report.mappings.map((m) => m.sourceInteraction)).toEqual(["choice", "textEntry"]);
  for (const mapping of item.report.mappings)
    expect(mapping.diagnosticCodes).toContain(compositeCode);
});

it.each(legacy)(
  "mixed scoring downgrade reaches item and package receipts for %s",
  async (profile) => {
    const path = "items/relations.xml";
    const code = compositeCode;
    const item = transcodeQti3Item({ kind: "xml", xml: relations, sourcePath: path }, { profile });
    if (!item.ok) throw new Error(JSON.stringify(item.diagnostics));
    expect(item.diagnostics.filter((d) => d.code === code)).toEqual([
      expect.objectContaining({ severity: "warning", path }),
    ]);
    expect(item.report.fidelity).toBe("lossy");
    expect(item.report.mappings.map((m) => m.sourceInteraction)).toEqual(["match", "order"]);
    for (const mapping of item.report.mappings) {
      expect(mapping.fidelity).toBe("lossy");
      expect(mapping.diagnosticCodes).toContain(code);
    }
    const result = await transcodeQti3Package(
      {
        kind: "authoringPackage",
        package: {
          identifier: "MIX",
          title: "Mixed",
          items: [{ kind: "xml", identifier: "relations", path, xml: relations }],
        },
      },
      { profile },
    );
    if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({ code, severity: "warning" }),
    );
    expect(
      result.files.find((f) => f.path.startsWith("assets/generated/") && f.path.endsWith(".json"))
        ?.data,
    ).toContain(code);
  },
);
