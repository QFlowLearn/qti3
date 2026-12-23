import { createItemSession, scoreQtiItemServerSide } from "@longsightgroup/qti3-core";
import { expect, it } from "vitest";
import { validQtiDocument } from "../../../tests/fixtures/valid-qti-document.js";
import { transcodeQti3Package } from "../../transcoder/src/index.js";
import { migrateMoodleXmlToQti3, migrateQtiToQti3 } from "./index.js";

// Synthetic MIT-licensed bank. The HTML examples are literal answer text.
const bank = `<quiz>
  <question type="multichoice">
    <name><text>Weighted</text></name>
    <questiontext format="plain_text"><text>Select the true comparisons using &lt;.</text></questiontext>
    <defaultgrade>2.5</defaultgrade><single>false</single>
    <answer fraction="70" format="plain_text"><text>2 &lt; 4</text></answer>
    <answer fraction="30" format="plain_text"><text>3 &lt; 5</text></answer>
    <answer fraction="-50" format="plain_text"><text>6 &lt; 5</text></answer>
  </question>
  <question type="multichoice">
    <name><text>Literal</text></name>
    <questiontext format="plain_text"><text>Choose the bold HTML example.</text></questiontext>
    <defaultgrade>0.3</defaultgrade><single>true</single>
    <answer fraction="40" format="plain_text"><text>&lt;i&gt;A &amp; B&lt;/i&gt;</text></answer>
    <answer fraction="0" format="plain_text"><text>A &amp; B</text></answer>
    <answer fraction="100" format="plain_text"><text>&lt;b&gt;A &amp; B&lt;/b&gt;</text></answer>
  </question>
</quiz>`;

const moodle = "moodle-xml@1";
const classic = "canvas-classic-quizzes@1";
const modern = "canvas-new-quizzes@1";
type Profile = typeof moodle | typeof classic | typeof modern;
type Item = {
  identifier: string;
  xml?: string | undefined;
  diagnostics: readonly { code: string; severity: string }[];
};

const subsets = [[], [0], [1], [2], [0, 1], [0, 2], [1, 2], [0, 1, 2]];
// Independent point tables in subset order. A trip back cannot recover discarded weights.
const weighted = [0, 1.75, 0.75, 0, 2.5, 0.5, 0, 1.25];
const exact = [0, 0, 0, 0, 2.5, 0, 0, 0];
const equalShares = [0, 1.25, 1.25, 0, 2.5, 0, 0, 0];

function verifyBank(items: readonly Item[], grades: number[], partial: number) {
  expect(items.map((item) => item.identifier).toSorted()).toEqual(["Literal", "Weighted"]);
  return items.map((item) => {
    expect(item.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
    if (!item.xml) throw new Error(JSON.stringify(item.diagnostics));
    const xml = item.xml;
    const document = validQtiDocument(xml);
    const multiple = item.identifier === "Weighted";
    expect(document.item.bodyText).toContain(
      multiple ? "Select the true comparisons using <." : "Choose the bold HTML example.",
    );
    const labels = multiple
      ? ["2 < 4", "3 < 5", "6 < 5"]
      : ["<i>A & B</i>", "A & B", "<b>A & B</b>"];
    const choices = document.item.interactions[0]!.choices;
    expect(choices.map((c) => c.text)).toEqual(labels);
    const scores = multiple ? grades : [0, partial, 0, 0.3];
    for (const [index, selection] of (multiple ? subsets : subsets.slice(0, 4)).entries()) {
      const ids = selection.map((i) => choices[i]!.identifier);
      const response = multiple ? ids : (ids[0] ?? null);
      const session = createItemSession(document);
      expect(session.respond("RESPONSE", response)).toEqual([]);
      const outcomes = session.score().outcomes;
      const server = scoreQtiItemServerSide({
        itemXml: xml,
        trustedResponses: { RESPONSE: response },
      });
      expect({ outcomes, server }).toMatchObject({
        outcomes: { SCORE: scores[index], MAXSCORE: multiple ? 2.5 : 0.3 },
        server: { ok: true, score: scores[index] },
      });
    }
    return {
      kind: "xml" as const,
      xml,
      identifier: item.identifier,
      path: `items/${item.identifier}.xml`,
    };
  });
}

type Stage = [profile: Profile, grades: number[], partial: number];
const original: Stage = [moodle, weighted, 0.12];
const rebuilt: Stage = [moodle, equalShares, 0];
const classicQuiz: Stage = [classic, exact, 0];
const newQuiz: Stage = [modern, exact, 0];

const routes: [string, Stage[]][] = [
  ["Moodle repeat", [original, original]],
  ["Classic repeat", [classicQuiz, classicQuiz]],
  ["New Quizzes repeat", [newQuiz, newQuiz]],
  ["Classic via New Quizzes", [classicQuiz, newQuiz, classicQuiz]],
  ["New Quizzes via Classic", [newQuiz, classicQuiz, newQuiz]],
  ["Moodle via Classic", [original, classicQuiz, rebuilt]],
  ["Moodle via New Quizzes", [original, newQuiz, rebuilt]],
  ["Classic via Moodle", [classicQuiz, rebuilt, classicQuiz]],
  ["New Quizzes via Moodle", [newQuiz, rebuilt, newQuiz]],
];

it.each(routes)("package grades: %s", async (_, stages) => {
  let items = verifyBank(migrateMoodleXmlToQti3({ xml: bank }).items, weighted, 0.12);
  let previous = original;
  for (const stage of stages) {
    const [profile, grades, partial] = stage;
    const out = await transcodeQti3Package(
      { kind: "authoringPackage", package: { identifier: "Practice", title: "Practice", items } },
      { profile },
    );
    if (!out.ok) throw new Error(JSON.stringify(out.diagnostics));
    const receiptFile = out.files.find(
      (file) => file.path.startsWith("assets/generated/") && file.path.endsWith(".json"),
    );
    if (typeof receiptFile?.data !== "string") throw new Error("Missing conversion receipt");
    const receipt: unknown = JSON.parse(receiptFile.data);
    expect(receipt).toMatchObject({
      schema: "qti3.transcode-report.v1",
      profile,
      items: out.reports.map(({ identifier, mappings }) => ({
        identifier,
        mappings: mappings.map(({ choiceScoring }) => ({ choiceScoring })),
      })),
    });
    const weightedReport = out.reports.find((r) => r.identifier === "Weighted")?.mappings[0]
      ?.choiceScoring;
    const literalReport = out.reports.find((r) => r.identifier === "Literal")?.mappings[0]
      ?.choiceScoring;
    expect(weightedReport?.exported).toEqual(
      profile === moodle
        ? {
            rule: "answer-percentages",
            maximumPoints: 2.5,
            percentages: grades === weighted ? [-50, 30, 70] : [-100, 50, 50],
          }
        : { rule: "exact-match", maximumPoints: 2.5 },
    );
    expect(literalReport?.exported.maximumPoints).toBe(0.3);
    if (previous === original) {
      expect(weightedReport?.source).toEqual({
        rule: "point-mapping",
        points: [-1.25, 0.75, 1.75],
        lowerBound: 0,
        upperBound: 2.5,
      });
      expect(literalReport?.source).toEqual({
        rule: "point-mapping",
        points: [0, 0.12, 0.3],
        lowerBound: 0,
        upperBound: 0.3,
      });
      if (profile === moodle) {
        expect(weightedReport?.status).toBe("preserved");
        expect(literalReport?.status).toBe("preserved");
      } else {
        expect(weightedReport?.review).toContain(
          profile === classic ? "Classic Quizzes" : "New Quizzes",
        );
        expect(weightedReport?.summary).toContain("1.25");
        expect(weightedReport?.summary).toContain("2.5");
      }
    }
    const changed = [];
    if (previous[1].some((score, i) => score !== grades[i])) changed.push("Weighted");
    if (previous[2] !== partial) changed.push("Literal");
    for (const identifier of changed) {
      const report = out.reports.find((r) => r.identifier === identifier);
      expect(report?.fidelity).toBe("lossy");
      expect(report?.mappings[0]?.choiceScoring).toMatchObject({
        status: "rebuilt",
        review: expect.stringMatching(/\S/),
      });
      expect(report?.diagnosticCodes).toContain(
        profile === moodle
          ? "profile.moodle.xml.scoring.choice_rebuilt"
          : "profile.canvas.scoring.choice_rebuilt",
      );
    }
    if (profile === moodle) {
      const xml = out.files.find((file) => file.path === "moodle_questions.xml")?.data;
      if (typeof xml !== "string") throw new Error("Missing Moodle bank");
      items = verifyBank(
        migrateMoodleXmlToQti3({ xml }, { repairPolicy: "none" }).items,
        grades,
        partial,
      );
    } else {
      const result = await migrateQtiToQti3(
        { filename: "quiz.zip", bytes: out.zip },
        { repairPolicy: "none" },
      );
      items = verifyBank(result.items, grades, partial);
    }
    previous = stage;
  }
});
