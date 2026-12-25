import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { basename, join } from "node:path";
import {
  createItemSession,
  parseQtiXml,
  scoreQtiItemServerSide,
  validateAssessmentItem,
} from "../packages/core/dist/index.js";
import { migrateMoodleXmlToQti3, migrateQtiToQti3 } from "../packages/migrator/dist/index.js";

// Reviewed against the source answer keys, not the migrated correct responses.
// Each supported question is worth one point. The first identifier earns it.
const boolean = ["true_choice", "false_choice"];
const moodleFalse = ["OPTION_2", "OPTION_1"];
const canvas = [
  {
    path: "spec/fixtures/migration/quiz_qti.zip",
    sha256: "596aaf5e0c8905ece6e313706f422ff3b012cf7ed2c48b929a731fc2b408b418",
    answers: [["CHOICE_1", "CHOICE_2", "CHOICE_3", "CHOICE_4"]],
  },
  {
    path: "spec/lib/cc/qti/fixtures/nq_common_cartridge_export.zip",
    sha256: "98953d550190316d20d56de813d991e79bfa9aef2a07dd2cc591c64c4bf313ac",
    recover: true,
    answers: [
      boolean,
      [
        "d248b69e_9d24_404c_82bf_2509448a345d",
        "a721763_15fe_4f36_b4de_7b98f38cdbbe",
        "f9ec82_1256_4f0a_90eb_ffa4fba63508",
        "fba969_700a_4de9_8581_b5b15868f1d9",
      ],
    ],
  },
  {
    path: "gems/plugins/qti_exporter/spec_canvas/fixtures/qti/lti_qti_new_quizzes.zip",
    sha256: "75d5dcf8757fb2b8ab646f1bad108d4dfea5b53bfe1e9c114009746e54f71750",
    recover: true,
    answers: [boolean],
  },
];
const moodle = [
  {
    path: "question/format/xml/tests/fixtures/multichoice.xml",
    sha256: "cb8c6c4b08c2e5c4b62d4aaea06a52174efe44debffb4cf2b15aeffd834afe46",
    answers: [["OPTION_2", "OPTION_1", "OPTION_3", "OPTION_4"]],
  },
  {
    path: "question/format/xml/tests/fixtures/truefalse.xml",
    sha256: "1ec182367f06bbc57240d1ba7bddc3e95be4d827e41ec430195b4271d898b283",
    answers: [moodleFalse, ["OPTION_1", "OPTION_2"]],
  },
  {
    path: "question/format/xml/tests/fixtures/multianswer.xml",
    sha256: "382c4c2f261958447a2f6720e85581fa90ffeaa38f25c8c5271cceb37017549b",
    answers: [null],
  },
];

async function readFixture(variable, fixture) {
  assert(
    process.env[variable],
    `Set ${variable} to the upstream checkout (see docs/semantic-testing.md)`,
  );
  const bytes = await readFile(join(process.env[variable], fixture.path));
  assert.equal(
    createHash("sha256").update(bytes).digest("hex"),
    fixture.sha256,
    `Upstream fixture changed: ${fixture.path}`,
  );
  return bytes;
}

function checkItems(result, fixture, expectContentLoss) {
  assert.equal(result.items.length, fixture.answers.length, fixture.path);
  for (const [index, answers] of fixture.answers.entries()) {
    const { xml, diagnostics } = result.items[index];
    const context = `${fixture.path} item ${index + 1}`;
    const codes = new Set(diagnostics.map((d) => d.severity + " " + d.code));
    const expected = new Set();
    if (expectContentLoss) expected.add("warning lms_content_not_preserved");
    if (!answers) expected.add("error lms_scoring_not_preserved");
    assert.deepEqual(codes, expected, context);
    if (!answers) {
      assert.equal(typeof xml, "undefined", context);
      continue;
    }
    assert(xml, context);
    const parsed = parseQtiXml(xml);
    assert(parsed.ok && validateAssessmentItem(parsed.document).ok, context);
    for (const response of [...answers, null]) {
      const score = response === answers[0] ? 1 : 0;
      const session = createItemSession(parsed.document);
      session.respond("RESPONSE", response);
      const { SCORE, MAXSCORE } = session.score().outcomes;
      assert.deepEqual([SCORE, MAXSCORE], [score, 1], context);
      const server = scoreQtiItemServerSide({
        itemXml: xml,
        trustedResponses: { RESPONSE: response },
      });
      assert(server.ok && server.score === score, context);
    }
  }
  console.log("Passed", fixture.path);
}

for (const fixture of canvas) {
  const input = {
    filename: basename(fixture.path),
    bytes: await readFixture("QTI3_CANVAS_LMS_DIR", fixture),
  };
  const strict = await migrateQtiToQti3(input, { repairPolicy: "none" });
  if (fixture.recover) {
    assert.equal(strict.items.length, 0);
    assert.equal(
      strict.diagnostics.filter((d) => d.code === "package_item_missing" && d.severity === "error")
        .length,
      fixture.answers.length,
    );
  }
  const result = fixture.recover ? await migrateQtiToQti3(input, { repairPolicy: "safe" }) : strict;
  assert.deepEqual(
    result.diagnostics.map((d) => d.severity + " " + d.code),
    [
      "warning assessment_test_structure_not_migrated",
      ...(fixture.recover ? fixture.answers.map(() => "warning canvas_assessment_recovered") : []),
    ],
  );
  checkItems(result, fixture, false);
}
for (const fixture of moodle) {
  const bytes = await readFixture("QTI3_MOODLE_DIR", fixture);
  const result = migrateMoodleXmlToQti3({ xml: bytes.toString("utf8") });
  assert.equal(result.diagnostics.length, 0);
  checkItems(result, fixture, true);
}
