import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import {
  type QtiTestItemAttempt,
  type QtiTestCheckpointV1,
  parseQtiPackage,
  parseQtiTest,
  restoreQtiTestCheckpoint,
  buildQtiDeliverySafeXml,
  snapshotQtiTestSession,
  startQtiTest,
  submitQtiTestResponses,
  type QtiAttemptStateV1,
  type QtiTestResult,
} from "../../packages/core/src/index.js";
import { createStoredZip } from "../fixtures/package-zip.js";
import { expectNoAxeViolationsOnPlayer } from "./axe-helpers.js";
import { tabKey, waitForPlayerLoad } from "./player-helpers.js";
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
  const title = `assessment journey: ${journey.name}`;
  test(title, { tag: "@keyboard-journey" }, async ({ page, browserName }) => {
    const { definition, items } = assessmentPackage();
    let session = unwrap(startQtiTest(definition));
    const attemptId = "journey-1";
    const revision = "routes-1";
    const originals = new Map<string, string>();
    const documents = new Map(
      items.map((item) => {
        if (!item.assessmentItemRefIdentifier || !item.document)
          throw new Error("Missing package item");
        originals.set(item.assessmentItemRefIdentifier, item.xml);
        return [item.assessmentItemRefIdentifier, item.document] as const;
      }),
    );
    const expected = { attemptId, revision, items: documents };
    let completed: QtiTestItemAttempt[] = [];
    function save(draft: QtiTestItemAttempt | null) {
      return JSON.stringify({
        schema: "qti3.test-checkpoint.v1",
        attemptId,
        revision,
        test: snapshotQtiTestSession(session),
        currentItemRef: session.status === "active" ? session.currentItemRef : null,
        completed,
        draft,
      } satisfies QtiTestCheckpointV1);
    }
    await page.goto("/");
    await waitForPlayerLoad(page);
    const player = playerLocator(page);
    const tab = tabKey(browserName);
    // The host hands focus to the player on navigation. Tab must reach the actual response control.
    async function enterPlayer(label: string) {
      await expectNoAxeViolationsOnPlayer(page, label);
      await player.evaluate((el) => {
        el.tabIndex = -1;
        el.focus();
      });
      await expect(player).toBeFocused();
      await page.keyboard.press(tab);
    }

    async function expectFocusOutsidePlayer() {
      await expect(player.locator(":focus")).toHaveCount(0);
      await expect(player).not.toBeFocused();
    }

    function deliveryXml(ref: string) {
      const original = originals.get(ref);
      if (!original) throw new Error("Missing original");
      const delivery = buildQtiDeliverySafeXml(original);
      if (!delivery.ok || !delivery.xml) throw new Error(JSON.stringify(delivery.diagnostics));
      expect(delivery.xml).not.toMatch(/<qti-(correct-response|mapping|response-processing)\b/);
      return delivery.xml;
    }

    async function open(ref: string, state?: QtiAttemptStateV1) {
      expect(session).toMatchObject({ status: "active", currentItemRef: ref });
      await player.evaluate(
        async (el, input) => {
          await el.loadXml(input.xml, { state: input.state, status: "interacting" });
        },
        { xml: deliveryXml(ref), state },
      );
      await enterPlayer(state ? "resumed " + ref : ref);
    }

    async function submit(expectedScore: number) {
      if (session.status !== "active") throw new Error("Test already ended");
      const itemRef = session.currentItemRef;
      await page.keyboard.press(tab);
      await expectFocusOutsidePlayer();
      const draft = await serializePlayer(page);
      if (!draft) throw new Error("No response state");
      const result = unwrap(
        submitQtiTestResponses(
          definition,
          session,
          { attemptId, itemRef, responses: draft.responses },
          { attemptId, items: originals },
        ),
      );
      expect(result.completed.state.outcomes.SCORE, itemRef).toBe(expectedScore);
      completed.push(result.completed);
      session = result.session;
    }

    await open("A");
    const slider = player.getByRole("slider");
    await expect(slider).toBeFocused();
    await expect(slider).toHaveAccessibleName("Slider response");
    await page.keyboard.press("End");
    if (journey.slider === "0.4") await page.keyboard.press("ArrowLeft");
    if (journey.slider === "0") await page.keyboard.press("Home");
    await expect(slider).toHaveValue(journey.slider);
    await submit(journey.first);

    await open("B");
    const choices = player.locator(".qti3-inline-choice-trigger");
    await expect(choices.first()).toBeFocused();
    await expect(choices.first()).toHaveAccessibleName(/^Blank 1 of 2.*Choose/);
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    await expect(player.getByRole("option", { name: "Alpha" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(choices.first()).toBeFocused();
    const suspended = await player.evaluate((el) => {
      el.suspend();
      return el.serialize();
    });
    expect(suspended).toMatchObject({ status: "suspended", responses: { FIRST: "A" } });
    if (!suspended) throw new Error("Missing draft");
    const checkpoint = save({ attemptId, itemRef: "B", state: suspended });
    await page.reload();
    await waitForPlayerLoad(page);
    const saved = unwrap(restoreQtiTestCheckpoint(definition, checkpoint, expected));
    session = saved.session;
    completed = [...saved.completed];
    expect(session.submissions).toEqual([{ itemRef: "A", score: journey.first }]);
    expect(session.outcomes.TOTAL).toBe(journey.first);
    if (!saved.draft) throw new Error("Lost the suspended item");
    await open("B", saved.draft.state);
    expect((await serializePlayer(page))?.builtInVariables).toMatchObject({
      numAttempts: 1,
      attemptInProgress: true,
    });
    await expect(choices.first()).toBeFocused();
    await expect(choices.first()).toHaveAccessibleName(/^Blank 1 of 2.*Alpha$/);
    await page.keyboard.press("ArrowDown");
    await expect(player.getByRole("option", { name: "Alpha", selected: true })).toBeFocused();
    await page.keyboard.press("End");
    await page.keyboard.press("Escape");
    await expect(choices.first()).toBeFocused();
    await expect(choices.first()).toHaveAttribute("aria-expanded", "false");
    await expect(choices.first()).toHaveAccessibleName(/^Blank 1 of 2.*Alpha$/);
    await page.keyboard.press(tab);
    await expect(choices.last()).toBeFocused();
    await expect(choices.last()).toHaveAccessibleName(/^Blank 2 of 2.*Choose/);
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("End");
    await expect(player.getByRole("option", { name: "Beta" })).toBeFocused();
    await expectNoAxeViolationsOnPlayer(page, "resumed listbox");
    await page.keyboard.press("Enter");
    await expect(choices.last()).toBeFocused();
    await expect(choices.last()).toHaveAccessibleName(/^Blank 2 of 2.*Beta$/);
    await submit(0.3);

    await open(journey.path);
    const field = player.locator("input");
    await expect(field).toBeFocused();
    await expect(field).toHaveAccessibleName(/Enter the result/);
    await page.keyboard.type(journey.answer);
    await expect(field).toHaveValue(journey.answer);
    await submit(journey.credit);
    if (journey.final) {
      await open("FINAL");
      await expect(player.getByRole("radio", { name: /Attendance records/ })).toBeFocused();
      await page.keyboard.press(journey.final === "A" ? "Space" : "ArrowDown");
      const selected = player.getByRole("radio", {
        name: journey.final === "A" ? /Attendance records/ : /repainted/,
      });
      await expect(selected).toBeFocused();
      await expect(selected).toBeChecked();
      await submit(journey.final === "A" ? 1 : 0);
    }

    const report = save(null);
    await page.reload();
    await waitForPlayerLoad(page);
    const review = unwrap(restoreQtiTestCheckpoint(definition, report, expected));
    const restored = review.session;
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
    for (const [index, { itemRef, state }] of review.completed.entries()) {
      const { score } = restored.submissions[index];
      await player.evaluate(
        async (el, input) => {
          await el.loadXml(input.xml, { state: input.state, status: "completed" });
        },
        { xml: deliveryXml(itemRef), state },
      );
      await enterPlayer("review " + itemRef);
      await expectFocusOutsidePlayer();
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
        await expect(choices.first()).toHaveAccessibleName(/^Blank 1 of 2.*Alpha$/);
        await expect(choices.last()).toHaveAccessibleName(/^Blank 2 of 2.*Beta$/);
        await expect(choices.first()).toContainText("Alpha");
        await expect(choices.last()).toContainText("Beta");
      } else if (itemRef === "FINAL")
        await expect(player.getByRole("radio", { checked: true })).toHaveValue(journey.final!);
      else await expect(field).toHaveValue(journey.answer);
    }
  });
}
