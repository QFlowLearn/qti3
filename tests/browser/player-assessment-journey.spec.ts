import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import {
  assertQtiAttemptStateV1,
  parseQtiPackage,
  parseQtiTest,
  restoreQtiTestSession,
  scoreQtiItemServerSide,
  snapshotQtiTestSession,
  startQtiTest,
  submitQtiTestAnswer,
  type QtiAttemptStateV1,
  type QtiTestResult,
} from "../../packages/core/src/index.js";
import { createStoredZip } from "../fixtures/package-zip.js";
import { waitForPlayerLoad } from "./player-helpers.js";
import { playerLocator, serializePlayer } from "./player-test-api.js";

function fixture(name: string) {
  return readFileSync(new URL(`../fixtures/semantic-pilots/${name}.xml`, import.meta.url), "utf8");
}

function assessmentPackage() {
  const items = {
    "items/final.xml": readFileSync(
      new URL("../../packages/fixtures/xml/choice-reference.xml", import.meta.url),
      "utf8",
    ),
    "items/a.xml": fixture("grades-slider"),
    "items/b.xml": fixture("fractional-dropdown"),
    "items/low.xml": fixture("grades-integer"),
    "items/mid.xml": fixture("grades-text"),
    "items/high.xml": fixture("grades-numeric"),
  };
  const manifest = `<manifest xmlns="http://www.imsglobal.org/xsd/qti/qtiv3p0/imscp_v1p1" identifier="journey">
    <resources>
      <resource identifier="test" type="imsqti_test_xmlv3p0" href="test.xml"><file href="test.xml"/></resource>
      ${Object.keys(items)
        .map(
          (href, index) =>
            `<resource identifier="resource_${index}" type="imsqti_item_xmlv3p0" href="${href}"><file href="${href}"/></resource>`,
        )
        .join("")}
    </resources>
  </manifest>`;
  const pkg = parseQtiPackage(
    createStoredZip({
      "imsmanifest.xml": manifest,
      "test.xml": fixture("assessment-routes"),
      ...items,
    }),
  );
  if (!pkg.ok || !pkg.assessmentTest) throw new Error(JSON.stringify(pkg.diagnostics));
  return { definition: unwrap(parseQtiTest(pkg.assessmentTest.xml)), items: pkg.items };
}

function unwrap<T>(result: QtiTestResult<T>): T {
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
  return result.value;
}

const journeys = [
  {
    name: "low route recovers with partial credit",
    slider: "0.4",
    first: -0.2,
    path: "LOW",
    answer: "-12",
    credit: 0.25,
    final: "A",
    total: 1.35,
    pass: true,
  },
  {
    name: "zero on the low route ends the test early",
    slider: "0.4",
    first: -0.2,
    path: "LOW",
    answer: "4",
    credit: 0,
    final: null,
    total: 0.1,
    pass: false,
  },
  {
    name: "middle route passes despite a wrong final answer",
    slider: "0",
    first: 0.25,
    path: "MID",
    answer: "salt",
    credit: 0.5,
    final: "B",
    total: 1.05,
    pass: true,
  },
  {
    name: "inclusive high cutoff leads to a penalty for zero",
    slider: "0.5",
    first: 0.5,
    path: "HIGH",
    answer: "0",
    credit: -0.5,
    final: "B",
    total: 0.3,
    pass: false,
  },
];

for (const journey of journeys) {
  test(`assessment journey: ${journey.name}`, async ({ page }) => {
    const { definition, items } = assessmentPackage();
    let session = unwrap(startQtiTest(definition));
    let completed: Record<string, unknown> = {};
    await page.goto("/");
    await waitForPlayerLoad(page);
    const player = playerLocator(page);
    function xmlFor(ref: string) {
      const item = items.find((candidate) => candidate.assessmentItemRefIdentifier === ref);
      if (!item) throw new Error(`Missing item ${ref}`);
      return item.xml;
    }

    async function open(ref: string, state?: QtiAttemptStateV1) {
      expect(session).toMatchObject({ status: "active", currentItemRef: ref });
      await player.evaluate(
        async (el, input) => {
          await el.loadXml(input.xml, { state: input.state, status: "interacting" });
        },
        { xml: xmlFor(ref), state },
      );
    }

    async function submit(expectedScore: number) {
      if (session.status !== "active") throw new Error("Test already ended");
      const itemRef = session.currentItemRef;
      const draft = await serializePlayer(page);
      if (!draft) throw new Error("No response state");
      const grade = scoreQtiItemServerSide({
        itemXml: xmlFor(itemRef),
        trustedResponses: draft.responses,
        status: "completed",
      });
      if (!grade.ok || !grade.state || grade.score === null)
        throw new Error(JSON.stringify(grade.diagnostics));
      expect(grade.score, itemRef).toBe(expectedScore);
      completed[itemRef] = grade.state;
      session = unwrap(submitQtiTestAnswer(definition, session, { itemRef, score: grade.score }));
    }

    await open("A");
    const slider = player.getByRole("slider");
    await slider.press("End");
    if (journey.slider === "0.4") await slider.press("ArrowLeft");
    if (journey.slider === "0") await slider.press("Home");
    await expect(slider).toHaveValue(journey.slider);
    await submit(journey.first);

    await open("B");
    const choices = player.locator(".qti3-inline-choice-trigger");
    await choices.first().click();
    await player.getByRole("option", { name: "Alpha" }).click();
    const suspended = await player.evaluate((el) => {
      el.suspend();
      return el.serialize();
    });
    expect(suspended).toMatchObject({ status: "suspended", responses: { FIRST: "A" } });
    const checkpoint = JSON.stringify({
      test: snapshotQtiTestSession(session),
      completed,
      draft: suspended,
    });
    await page.reload();
    await waitForPlayerLoad(page);
    const saved: { test: unknown; completed: Record<string, unknown>; draft: unknown } =
      JSON.parse(checkpoint);
    session = unwrap(restoreQtiTestSession(definition, saved.test));
    completed = saved.completed;
    expect(session.submissions).toEqual([{ itemRef: "A", score: journey.first }]);
    expect(session.outcomes.TOTAL).toBe(journey.first);
    assertQtiAttemptStateV1(saved.draft);
    await open("B", saved.draft);
    expect((await serializePlayer(page))?.builtInVariables).toMatchObject({
      numAttempts: 1,
      attemptInProgress: true,
    });
    await expect(choices.first()).toContainText("Alpha");
    await expect(choices.last()).toContainText("Choose");
    await choices.last().click();
    await player.getByRole("option", { name: "Beta" }).click();
    await submit(0.3);

    await open(journey.path);
    const field = player.locator("input");
    await field.fill(journey.answer);
    await field.blur();
    await submit(journey.credit);
    if (journey.final) {
      await open("FINAL");
      await player
        .getByRole("radio", { name: journey.final === "A" ? /Attendance records/ : /repainted/ })
        .check();
      await submit(journey.final === "A" ? 1 : 0);
    }

    const report = JSON.stringify({ test: snapshotQtiTestSession(session), completed });
    await page.reload();
    await waitForPlayerLoad(page);
    const review: { test: unknown; completed: Record<string, unknown> } = JSON.parse(report);
    const restored = unwrap(restoreQtiTestSession(definition, review.test));
    for (const result of [session, restored]) {
      expect(result).toMatchObject({
        status: "completed",
        outcomes: { TOTAL: journey.total, PASS: journey.pass },
      });
      expect(result.submissions.map((s) => s.itemRef)).toEqual([
        "A",
        "B",
        journey.path,
        ...(journey.final ? ["FINAL"] : []),
      ]);
    }
    for (const { itemRef, score } of restored.submissions) {
      const state = review.completed[itemRef];
      assertQtiAttemptStateV1(state);
      await player.evaluate(
        async (el, input) => {
          await el.loadXml(input.xml, { state: input.state, status: "completed" });
        },
        { xml: xmlFor(itemRef), state },
      );
      expect(await serializePlayer(page)).toMatchObject({
        status: "completed",
        outcomes: { SCORE: score },
        builtInVariables: { numAttempts: 1 },
      });
      await expect(
        player.locator("input:enabled, .qti3-inline-choice-trigger:enabled"),
      ).toHaveCount(0);
      if (itemRef === "A") await expect(slider).toHaveValue(journey.slider);
      else if (itemRef === "B") {
        await expect(choices.first()).toContainText("Alpha");
        await expect(choices.last()).toContainText("Beta");
      } else if (itemRef === "FINAL")
        await expect(player.getByRole("radio", { checked: true })).toHaveValue(journey.final!);
      else await expect(field).toHaveValue(journey.answer);
    }
  });
}
