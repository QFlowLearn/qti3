import { readFileSync } from "node:fs";
import {
  assertQtiAttemptStateV1,
  createItemSession,
  scoreQtiItemServerSide,
  type QtiItemSession,
  type QtiValue,
} from "@longsightgroup/qti3-core";
import { expect, it } from "vitest";
import { validQtiDocument } from "../../../tests/fixtures/valid-qti-document.js";
import { transcodeQti3Item } from "../../transcoder/src/index.js";
import { migrateMoodleXmlToQti3, migrateQtiItemToQti3 } from "./index.js";

const mixed = readFileSync(
  new URL("../../../tests/fixtures/semantic-pilots/composite.xml", import.meta.url),
  "utf8",
);
const profiles = ["qti21-standard@1", "qti22-standard@1"] as const;
type Grade = [QtiValue, QtiValue, number];
function saved(session: QtiItemSession) {
  const state: unknown = JSON.parse(JSON.stringify(session.serialize()));
  assertQtiAttemptStateV1(state);
  return state;
}
function checkItem(xml: string, ids: [string, string], grades: Grade[], key?: string) {
  const document = validQtiDocument(xml);
  if (key !== undefined) expect(document.item.responseDeclarations[0]?.correctResponse).toBe(key);
  const [left, right] = ids;
  for (const [a, b, expected] of grades) {
    const session = createItemSession(document);
    expect(session.respond(left, a)).toEqual([]);
    const restored = createItemSession(document, saved(session));
    expect(restored.respond(right, b)).toEqual([]);
    const grade = { SCORE: expected, MAXSCORE: 4 };
    const result = restored.score();
    expect(result.diagnostics).toEqual([]);
    expect(result.outcomes).toMatchObject(grade);
    const replay = createItemSession(document, saved(restored));
    expect(replay.serialize().outcomes).toMatchObject(grade);
    expect(replay.score().outcomes).toMatchObject(grade);
    const server = scoreQtiItemServerSide({
      itemXml: xml,
      trustedResponses: { [right]: b, [left]: a },
    });
    expect(server.ok).toBe(true);
    expect(server.outcomes).toMatchObject(grade);
  }
  return document;
}

// The author awards one point for state, two for temperature and a bonus only for both.
it("composite bonus requires both answers and disappears when either is cleared", () => {
  const document = checkItem(
    mixed,
    ["STATE", "TEMP"],
    [
      [null, null, 0],
      ["ICE", null, 1],
      ["STEAM", null, 0],
      [null, 0, 2],
      [null, 100, 0],
      ["ICE", 0, 4],
      ["ICE", 100, 1],
      ["STEAM", 0, 2],
      ["STEAM", 100, 0],
    ],
  );
  const attempt = createItemSession(document);
  for (const [id, value, score] of [
    ["TEMP", 0, 2],
    ["STATE", "ICE", 4],
    ["TEMP", null, 1],
    ["TEMP", 0, 4],
    ["STATE", null, 2],
    ["TEMP", null, 0],
  ] as const) {
    expect(attempt.respond(id, value)).toEqual([]);
    expect(attempt.score().outcomes.SCORE).toBe(score);
  }
});

function exchange(xml: string, profile: (typeof profiles)[number]) {
  const exported = transcodeQti3Item({ kind: "xml", xml }, { profile });
  if (!exported.ok) throw new Error(JSON.stringify(exported.diagnostics));
  return exported.xml;
}

it.each(profiles)("rejects partial migration of a mixed bonus program through %s", (profile) => {
  const xml = exchange(mixed, profile);
  for (const repairPolicy of ["none", "safe"] as const) {
    const result = migrateQtiItemToQti3({ xml }, { repairPolicy });
    expect(result.xml).toBeUndefined();
    expect(result.authoringItem).toBeUndefined();
    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({
        severity: "error",
        code: "qti2_composite_interactions_unsupported",
      }),
    );
  }
});

function cloze(body: string) {
  return `<quiz><question type="cloze"><name><text>Compound</text></name><questiontext format="html"><text><![CDATA[<p>${body}</p>]]></text></questiontext><defaultgrade>4</defaultgrade></question></quiz>`;
}

const examples: { name: string; body: string; key: string; grades: Grade[] }[] = [
  {
    name: "text and number",
    body: "{3:SAC:%50%part~=full~%10%hint} then {1:NUMERICAL:=3:0}",
    key: "full",
    grades: [
      [null, null, 0],
      ["part", null, 1.5],
      [null, 3, 1],
      ["part", 3, 2.5],
      ["full", 3, 4],
      ["FULL", 3, 1],
      ["full", 4, 3],
      ["other", 4, 0],
      ["hint", null, 0.3],
    ],
  },
  {
    name: "dropdowns",
    body: "{3:MC:%50%part~=full~wrong} then {1:MC:=yes~no}",
    key: "OPTION_2",
    grades: [
      [null, null, 0],
      ["OPTION_1", null, 1.5],
      [null, "OPTION_1", 1],
      ["OPTION_1", "OPTION_1", 2.5],
      ["OPTION_2", "OPTION_1", 4],
      ["OPTION_2", "OPTION_2", 3],
      ["OPTION_3", "OPTION_2", 0],
    ],
  },
];
it.each(examples)(
  "composite Cloze $name preserves keys, fractions and total across exchange",
  ({ body, key, grades }) => {
    const item = migrateMoodleXmlToQti3({ xml: cloze(body) }).items[0];
    if (!item.xml) throw new Error(JSON.stringify(item.diagnostics));
    function check(xml: string) {
      checkItem(xml, ["RESPONSE_1", "RESPONSE_2"], grades, key);
    }
    check(item.xml);
    expect(item.sourceMetadata.maximumScore).toBe(4);
    for (const profile of profiles) {
      const xml = exchange(item.xml, profile);
      for (const repairPolicy of ["none", "safe"] as const) {
        const imported = migrateQtiItemToQti3({ xml }, { repairPolicy });
        if (!imported.xml) throw new Error(JSON.stringify(imported.diagnostics));
        check(imported.xml);
      }
    }
  },
);

it.each([
  "{3:SA:%50%partial} and {1:SA:=full}",
  "{3:SA:=yes} and {1:SA:}",
  "{3:SA:=yes} and {1:MC:=yes~no}",
])("never drops or reweights an unsupported blank in %s", (body) => {
  const xml = cloze(body).replace("<defaultgrade>4</defaultgrade>", "");
  for (const repairPolicy of ["none", "safe"] as const) {
    const item = migrateMoodleXmlToQti3({ xml }, { repairPolicy }).items[0];
    expect(item.xml).toBeUndefined();
    expect(item.diagnostics).toContainEqual(
      expect.objectContaining({ severity: "error", code: "lms_scoring_not_preserved" }),
    );
  }
});

it.each(examples)(
  "derives the $name maximum from weights without a header and rejects changed totals",
  ({ body }) => {
    const xml = cloze(body).replace("<defaultgrade>4</defaultgrade>", "");
    const item = migrateMoodleXmlToQti3({ xml }).items[0];
    expect(item.sourceMetadata.maximumScore).toBe(4);
    if (!item.xml) throw new Error("Expected a scored item");
    const exported = exchange(item.xml, profiles[1]);
    const changed = exported.replace(
      "<defaultValue><value>4</value></defaultValue>",
      "<defaultValue><value>8</value></defaultValue>",
    );
    expect(changed).not.toBe(exported);
    for (const repairPolicy of ["none", "safe"] as const) {
      const result = migrateQtiItemToQti3({ xml: changed }, { repairPolicy });
      expect(result.xml).toBeUndefined();
      expect(result.diagnostics.some((d) => d.severity === "error")).toBe(true);
    }
  },
);
