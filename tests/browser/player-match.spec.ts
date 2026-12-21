import { expect, test } from "@playwright/test";
import { interactionFixtures } from "../../packages/fixtures/src/index.js";
import { expectNoAxeViolationsOnPlayer } from "./axe-helpers.js";
import { assignMatch, expectResponse, loadFixture } from "./player-helpers.js";

test.describe("player match interactions", () => {
  test("creates match pairs", async ({ page }) => {
    await page.goto("/");

    await loadFixture(page, "match");
    await expect(page.locator("qti-assessment-item-player .qti3-match-selector")).toBeVisible();
    await expect(page.locator("qti-assessment-item-player .qti3-pair-selector")).toHaveCount(0);
    await expect(page.locator("qti-assessment-item-player .qti3-match-source-bank")).toContainText(
      "Mulched beds stayed moist two days longer after watering.",
    );
    await expect(page.locator("qti-assessment-item-player .qti3-match-source")).toHaveCount(4);
    await expect(page.locator("qti-assessment-item-player .qti3-match-target")).toHaveCount(4);
    const matchStyles = await page.locator("qti-assessment-item-player").evaluate((player) => {
      const source = player.querySelector<HTMLElement>(".qti3-match-source");
      const target = player.querySelector<HTMLElement>(".qti3-match-target");
      if (!source || !target) throw new Error("Missing match source or target.");
      const sourceStyle = getComputedStyle(source);
      const targetStyle = getComputedStyle(target);
      return {
        sourceBackground: sourceStyle.backgroundColor,
        sourceBorder: sourceStyle.borderColor,
        sourceColor: sourceStyle.color,
        targetBackground: targetStyle.backgroundColor,
        targetBorder: targetStyle.borderColor,
        targetColor: targetStyle.color,
      };
    });
    expect(matchStyles.targetBorder).toBe(matchStyles.sourceBorder);
    expect(matchStyles.targetBackground).toBe(matchStyles.sourceBackground);
    expect(matchStyles.targetColor).toBe(matchStyles.sourceColor);
    await assignMatch(page, "A", "G1");
    await expectResponse(page, ["A G1"]);
    await expect(
      page.locator("qti-assessment-item-player .qti3-pair-chip-label").first(),
    ).toHaveText(
      "Mulched beds stayed moist two days longer after watering.→Mulch helped reduce water loss from the soil.",
    );
  });
});

test("numbers follow both endpoints through reuse, removal and partial completion", async ({
  page,
}) => {
  await page.goto("/gallery.html#match");
  const player = page.locator("qti-assessment-item-player");
  await player.locator(".qti3-match-source").first().waitFor();
  const fixture = interactionFixtures.find((item) => item.interactionType === "match")!;
  await player.evaluate(
    (element, xml) => element.loadXml(xml),
    fixture.xml.replaceAll('match-max="1"', 'match-max="2"'),
  );
  await assignMatch(page, "B", "G1");
  await player.locator('[data-choice-identifier="A"]').click();
  await expect(player.locator(".qti3-match-cue")).toHaveCount(0);
  await player.locator('[data-choice-identifier="G1"]').click();
  await assignMatch(page, "A", "G3");
  await expect(player.locator(".qti3-match-progress")).toHaveText("3 associations made.");
  const source = player.locator(".qti3-match-source").first();
  const target = player.locator('.qti3-match-target[data-choice-identifier="G1"]');
  await expect(source.locator(".qti3-match-number")).toHaveText(["2", "3"]);
  await expect(target.locator(".qti3-match-number")).toHaveText(["1", "2"]);
  await expect(target).toHaveAccessibleName(/^1 2 Mulch helped/);
  await expect(target).toHaveAccessibleDescription(/Uncovered beds.*Mulched beds/);
  await player.locator(".qti3-pair-list .qti3-remove-button").first().click();
  await expect(source.locator(".qti3-match-number")).toHaveText(["2", "3"]);
  await expect(target.locator(".qti3-match-number")).toHaveText(["2"]);
  await expect(player.locator(".qti3-match-source").nth(1)).toHaveAccessibleName(/^Uncovered beds/);
  await page.getByRole("button", { name: "Completed" }).click();
  await expect(player.locator(".qti3-pair-chip")).toHaveCount(2);
  await expect(player.locator(".qti3-pair-list .qti3-remove-button").first()).toBeHidden();
  await expect(player.locator(".qti3-match-source").nth(1)).toBeVisible();
  await expect(source).toBeHidden();
  await expect(target).toBeHidden();
  await expect(player.locator(".qti3-match-source").nth(1)).toBeDisabled();
});

test("undo restores both displaced matches and completion keeps the replacement", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/gallery.html#match");
  const player = page.locator("qti-assessment-item-player");
  const undo = player.getByRole("button", { name: "Undo", exact: true });
  await expect(player.locator(".qti3-match-target")).toHaveText([
    /Light exposure/,
    /Mulch helped/,
    /This maintenance/,
    /Bare soil/,
  ]);
  await assignMatch(page, "A", "G1");
  await assignMatch(page, "B", "G2");
  await assignMatch(page, "B", "G1");
  await expectResponse(page, ["B G1"]);
  await expect(player.getByRole("status")).toHaveText(
    /^New pair 1\. Uncovered beds.*Mulch helped.*2 matches became 1$/,
  );
  await expect(undo).toBeInViewport();
  await player.getByText("2 matches became 1", { exact: true }).click();
  await expect(player.locator("details li")).toHaveCount(2);
  await undo.click();
  await expectResponse(page, ["A G1", "B G2"]);
  await expect(undo).toBeHidden();
  await expect(player.getByRole("status")).toHaveText("Previous matches restored.");
  await player.locator('[data-choice-identifier="G1"]').click();
  await player.locator('[data-choice-identifier="C"]').click();
  await expect(undo).toBeVisible();
  await page.getByRole("button", { name: "Completed" }).click();
  await expectResponse(page, ["B G2", "C G1"]);
  await expect(player.getByRole("status")).toBeEmpty();
  await expect(
    player.locator(".qti3-pair-list, .qti3-unmatched-heading").first(),
  ).toHaveAccessibleName("Match selected pairs");
  await expect(undo).toBeHidden();
  await expect(player.locator(".qti3-match-clear:visible")).toHaveCount(0);
});

test("phone removal works from either end and preserves the other match", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto("/gallery.html#match");
  const player = page.locator("qti-assessment-item-player");
  const fixture = interactionFixtures.find((item) => item.interactionType === "match")!;
  await player.locator(".qti3-match-source").first().waitFor();
  await player.evaluate(
    (element, xml) => element.loadXml(xml),
    fixture.xml.replaceAll('match-max="1"', 'match-max="2"'),
  );
  await assignMatch(page, "A", "G1");
  await assignMatch(page, "A", "G3");
  const row = player
    .locator(".qti3-match-option")
    .filter({ has: page.locator('[data-choice-identifier="A"]') });
  const removeSecond = row.getByRole("button", { name: "Remove pair 2", exact: true });
  await expect(removeSecond).toHaveAccessibleDescription(/^Light exposure/);
  await removeSecond.click();
  await expectResponse(page, ["A G1"]);
  await expect(row.locator(".qti3-match-source")).toBeFocused();
  await player.locator(".qti3-match-target-bank .qti3-match-clear").click();
  await expect(player.locator(".qti3-match-number")).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});

test("reassignment, undo and removal keep unaffected pair numbers through review", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 640 });
  await page.goto("/gallery.html#match");
  await page.locator('[data-preset="answered"]').click();
  const player = page.locator("qti-assessment-item-player");
  const option = (id: string) => player.locator(`[data-choice-identifier="${id}"]`);
  const number = (id: string) => option(id).locator(".qti3-match-number");
  const list = player.locator(".qti3-pair-list .qti3-match-number");
  const progress = player.locator(".qti3-match-progress");
  await expect(progress).toHaveText("4 of 4 matched");
  await expect(list).toHaveText(["1", "2", "3", "4"]);
  await option("A").click();
  await expect(option("A")).toHaveAccessibleDescription(/^Selected for matching/);
  await expect(player.getByRole("status")).toHaveText(/^Selected for matching Mulched beds/);
  await option("G2").scrollIntoViewIfNeeded();
  await expect(player.locator(".qti3-match-preview")).toBeInViewport({ ratio: 1 });
  await expect(player.locator(".qti3-match-preview")).toContainText("Mulched beds");
  await option("G3").click();
  await expect(number("B")).toHaveText("2");
  await expect(number("G2")).toHaveText("2");
  await expect(number("D")).toHaveText("4");
  await expect(list).toHaveText(["1", "2", "4"]);
  await expect(progress).toHaveText("3 of 4 matched");
  await player.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(number("C")).toHaveText("3");
  await expect(progress).toHaveText("4 of 4 matched");
  await expect(number("G3")).toHaveText("3");
  await player.locator(".qti3-pair-list .qti3-remove-button").first().click();
  await expect(list).toHaveText(["2", "3", "4"]);
  await expect(progress).toHaveText("3 of 4 matched");
  await page.locator('[data-preset="completed"]').click();
  await expect(list).toHaveText(["2", "3", "4"]);
  await expect(progress).toBeVisible();
  await expect(progress).toHaveText("3 of 4 matched");
  await expect(player.getByRole("heading", { name: "Unmatched observations" })).toBeVisible();
  await expect(player.getByRole("heading", { name: "Unused interpretations" })).toBeVisible();
  await expect(option("A")).toBeVisible();
  await expect(option("G1")).toBeVisible();
});

test("empty Match gives one instruction and honors an authored minimum and message", async ({
  page,
}) => {
  await page.goto("/gallery.html#match");
  const finish = page.getByRole("button", { name: "Completed" });
  const player = page.locator("qti-assessment-item-player");
  await player.locator(".qti3-match-source").first().waitFor();
  await finish.click();
  await expect(page.getByRole("alert")).toHaveText([
    "Match at least one observation with an interpretation.",
  ]);
  const fixture = interactionFixtures.find((item) => item.interactionType === "match")!;
  const xml = fixture.xml.replace(
    'max-associations="4"',
    'min-associations="2" max-associations="4"',
  );
  await player.evaluate((el, value) => el.loadXml(value), xml);
  await assignMatch(page, "A", "G1");
  await finish.click();
  await expect(page.getByRole("alert")).toHaveText(["Make at least 2 matches."]);
  await player.evaluate(
    (el, value) => el.loadXml(value),
    xml.replace(
      'min-associations="2"',
      'min-associations="2" data-min-selections-message="Connect two observations."',
    ),
  );
  await finish.click();
  await expect(page.getByRole("alert")).toHaveText(["Connect two observations."]);
});

test("short phone keeps the pending option and all four counterparts separate in either direction", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/gallery.html#match");
  const player = page.locator("qti-assessment-item-player");
  await expect(player.getByRole("heading", { name: "Observations", exact: true })).toBeVisible();
  await expect(player.getByRole("heading", { name: "Interpretations", exact: true })).toBeVisible();
  const progress = player.locator(".qti3-match-progress");
  await expect(progress).toHaveText("0 of 4 matched");
  await assignMatch(page, "A", "G1");
  await expect(progress).toHaveText("1 of 4 matched");
  for (const id of ["A", "G2"]) {
    await page.locator('[data-preset="answered"]').click();
    const pending = player.locator(`[data-choice-identifier="${id}"]`);
    await pending.click();
    const preview = player.locator(".qti3-match-preview");
    await expect(preview).toBeInViewport({ ratio: 1 });
    await expect(preview).toContainText(await pending.locator(".qti3-match-label").innerText());
    await expect(preview.locator(".qti3-match-number")).toHaveText(id === "A" ? "1" : "2");
    const rows = await player
      .locator(".qti3-match-option")
      .evaluateAll((elements) =>
        elements
          .map((element) => element.getBoundingClientRect())
          .map(({ top, bottom }) => ({ top, bottom })),
      );
    for (let i = 1; i < rows.length; i++)
      expect(rows[i]!.top).toBeGreaterThanOrEqual(rows[i - 1]!.bottom);
    const options = player.locator(id === "A" ? ".qti3-match-target" : ".qti3-match-source");
    for (const option of await options.all()) await expect(option).toBeInViewport({ ratio: 1 });
    await pending.click();
    await expect(player.locator("[data-pending]")).toHaveCount(0);
    await expect(progress).toHaveText("4 of 4 matched");
  }
});

test("both endpoints remain visible immediately after a phone match", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/gallery.html#match");
  const observation = page.locator('[data-choice-identifier="A"]');
  const interpretation = page.locator('[data-choice-identifier="G2"]');
  for (const [first, second] of [
    [observation, interpretation],
    [interpretation, observation],
  ] as const) {
    await page.locator("#reset").click();
    await first.click();
    await expect(page.locator(".qti3-match-preview .qti3-match-number")).toHaveCount(0);
    await second.click();
    await expectResponse(page, ["A G2"]);
    const preview = page.locator(".qti3-match-preview[data-confirmed]");
    await expect(preview).toContainText(await first.locator(".qti3-match-label").innerText());
    await expect(preview).toBeInViewport({ ratio: 1 });
    await expect(second).toBeInViewport({ ratio: 1 });
  }
});

test("removing a pair and undoing it keeps completion, review and the restored numbers in sync", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/gallery.html#match");
  const finish = page.getByRole("button", { name: /^Completed\b/ });
  const player = page.locator("qti-assessment-item-player");
  const undo = player.getByRole("button", { name: "Undo", exact: true });
  const remove = player.locator(".qti3-pair-list .qti3-remove-button");
  await expect(finish).toHaveAccessibleName("Completed 0/4");
  await page.locator('[data-preset="answered"]').click();
  await expect(finish).toHaveAccessibleName("Completed 4/4");
  const controls = player.getByRole("button", { name: "Remove pair 2", exact: true });
  await expect(controls).toHaveCount(3);
  for (const control of await controls.all()) {
    await expect(control).toHaveAttribute("title", "Remove pair 2");
    await expect(control.locator("svg.qti3-trash-icon")).toBeVisible();
  }
  await expect(remove.nth(1)).toHaveAccessibleDescription(
    "Uncovered beds had more weeds by the third week. — Bare soil may need more frequent weeding.",
  );
  await remove.nth(1).click();
  await expect(finish).toHaveAccessibleName("Completed 3/4");
  await expect(undo).toBeFocused();
  await expect(player.getByRole("status")).toHaveText(/^1 match removed Uncovered beds/);
  await undo.click();
  await expect(remove.nth(1)).toBeFocused();
  await expectResponse(page, ["A G1", "B G2", "C G3", "D G4"]);
  await expect(finish).toHaveAccessibleName("Completed 4/4");
  const source = player.locator('[data-choice-identifier="B"]');
  await source.press("Delete");
  await undo.click();
  await expect(source).toBeFocused();
  await expect(source.locator(".qti3-match-number")).toHaveText("2");
  await player.locator(".qti3-match-target-bank .qti3-match-clear").first().click();
  await undo.click();
  await expectResponse(page, ["A G1", "B G2", "C G3", "D G4"]);
  await assignMatch(page, "A", "G1");
  await expect(undo).toBeVisible();
  await expect(finish).toHaveAccessibleName("Completed 3/4");
  await finish.click();
  await expect(undo).toBeHidden();
  await expect(player.locator(".qti3-match-progress")).toHaveText("3 of 4 matched");
  await expect(player.locator(".qti3-match-progress")).toBeVisible();
  await expect(page.locator("#reset")).toBeInViewport();
  await page.locator("#reset").click();
  await expect(finish).toHaveAccessibleName("Completed 0/4");
  await assignMatch(page, "A", "G1");
  await remove.first().click();
  await expect(page.getByRole("button", { name: "Unanswered", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(finish).toHaveAccessibleName("Completed 0/4");
  await undo.click();
  await expect(page.getByRole("button", { name: "Answered", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.getByLabel("Interaction", { exact: true }).selectOption("choice");
  await expect(finish).toHaveAccessibleName("Completed");
});

test("pending match explains removal and single or double replacement before committing", async ({
  page,
}) => {
  await page.goto("/gallery.html#match");
  const option = (id: string) => page.locator(`[data-choice-identifier="${id}"]`);
  await assignMatch(page, "A", "G1");
  await assignMatch(page, "B", "G2");
  await option("G2").press("Space");
  await expect(option("A")).toHaveAccessibleName(/Pairs 1 and 2 become one$/);
  await expect(page.locator(".qti3-match-shared-change")).toContainText(
    "If pairs merge, 1 of 4 will remain matched",
  );
  await expect(option("A").locator(".qti3-match-cue")).toHaveText("Pairs 1 and 2 become one");
  await expect(page.locator(".qti3-match-announcement")).toHaveText(
    /Observation 2 unmatched. Uncovered beds/,
  );
  await expect(option("B")).toHaveAccessibleName(/Remove pair 2$/);
  await expect(option("C")).toHaveAccessibleName(/Replace pair 2$/);
  await expectResponse(page, ["A G1", "B G2"]);
  await option("G2").press("Space");
  await expect(page.locator(".qti3-match-cue, .qti3-match-shared-change")).toHaveCount(0);
  await option("C").click();
  await expect(option("G1")).toHaveAccessibleName(/Replace pair 1$/);
  await expect(option("G3").locator(".qti3-match-cue")).toHaveCount(0);
  await page.getByRole("button", { name: /^Completed/ }).click();
  await expect(page.locator(".qti3-match-preview,.qti3-match-cue")).toHaveCount(0);
});

test("desktop cues keep the banks aligned and let full consequences wrap above the list", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/gallery.html#match");
  const option = (id: string) => page.locator(`[data-choice-identifier="${id}"]`);
  await assignMatch(page, "A", "G1");
  await assignMatch(page, "B", "G2");
  const listTop = () =>
    page
      .locator(".qti3-pair-list")
      .evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
  const before = await listTop();
  await option("C").click();
  expect(Math.abs((await listTop()) - before)).toBeLessThan(4);
  await option("A").click();
  await expect(option("G2")).toHaveAccessibleName(/Pairs 1 and 2 become one$/);
  const warning = option("G2").locator(".qti3-match-displaced");
  await expect(warning).toHaveText(
    "Observation 2 unmatched. Uncovered beds had more weeds by the third week.",
  );
  expect(
    await warning.evaluate(
      (el) => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight,
    ),
  ).toBe(true);
  expect(
    await warning.evaluate((el) => el.getBoundingClientRect().bottom + window.scrollY),
  ).toBeLessThan(await listTop());
  expect(
    Math.abs((await option("A").boundingBox())!.y - (await option("G3").boundingBox())!.y),
  ).toBeLessThan(2);
  await option("G2").click();
  await expect(page.locator(".qti3-match-outcome")).toHaveText("1 of 4 matched");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expectResponse(page, ["A G1", "B G2"]);
  await expect(page.locator(".qti3-match-outcome")).toBeHidden();
});

test("short phone keeps a double replacement in view alongside the new count in either direction", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/gallery.html#match");
  const option = (id: string) => page.locator(`[data-choice-identifier="${id}"]`);
  for (const [first, second] of [
    ["A", "G2"],
    ["G2", "A"],
  ] as const) {
    await page.locator('[data-preset="answered"]').click();
    await option(first).click();
    const destination = option(second);
    const warning =
      first === "A"
        ? destination.locator(".qti3-match-cue")
        : page.locator(".qti3-match-shared-change");
    await expect(warning).toContainText("3 of 4 will remain matched");
    await expect(page.locator(".qti3-match-progress")).toHaveText("Currently 4 of 4 matched");
    await expect(warning.locator(".qti3-match-displaced")).toHaveText(
      "Observation 2 unmatched. Uncovered beds had more weeds by the third week.",
    );
    await expect(page.locator(".qti3-match-displaced")).toHaveCount(first === "A" ? 3 : 1);
    if (first === "A")
      await expect(destination).toHaveAccessibleName(/3 of 4 will remain matched.*Observation 2/);
    else {
      await expect(page.locator(".qti3-match-announcement")).toHaveText(
        /3 of 4 will remain matched.*Observation 2/,
      );
      for (const id of ["A", "C", "D"])
        await expect(option(id)).not.toHaveAccessibleName(/Observation/);
    }
    await expectNoAxeViolationsOnPlayer(page);
    await expect(page.locator(".qti3-match-clear:visible")).toHaveCount(1);
    await expect(
      option(first)
        .locator("..")
        .getByRole("button", {
          name: first === "A" ? "Remove pair 1" : "Remove pair 2",
          exact: true,
        }),
    ).toBeVisible();
    const top = () => destination.evaluate((el) => el.getBoundingClientRect().top);
    const before = await top();
    await destination.click();
    await expect(page.locator(".qti3-match-outcome")).toHaveText("3 of 4 matched");
    await expect(page.locator(".qti3-match-notice")).toBeInViewport({ ratio: 1 });
    await expect(destination).toBeInViewport({ ratio: 1 });
    expect(Math.abs((await top()) - before)).toBeLessThan(8);
    const beforeUndo = await top();
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    await expect(destination).toBeFocused();
    expect(Math.abs((await top()) - beforeUndo)).toBeLessThan(2);
    await expect(page.locator(".qti3-match-progress")).toHaveText("4 of 4 matched");
  }
});

test("Undo restores the original preview at the top of the page and in a scrolling player", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/gallery.html#match");
  const player = page.locator("qti-assessment-item-player");
  const observation = player.locator('[data-choice-identifier="A"]');
  const preview = player.locator(".qti3-match-preview");
  for (const embedded of [false, true]) {
    if (embedded) {
      await page.addStyleTag({ content: "#preview {height:430px; overflow:auto}" });
      // Start the embedded case independently of the previous page scroll.
      await page.evaluate(() => window.scrollTo(0, 0));
    }
    await page.locator('[data-preset="answered"]').click();
    await player.locator('[data-choice-identifier="G3"]').click();
    await observation.click();
    const top = () => observation.evaluate((el) => el.getBoundingClientRect().top);
    const before = await top();
    await player.getByRole("button", { name: "Undo", exact: true }).click();
    await expect(observation).toBeFocused();
    await expect(observation).toBeInViewport({ ratio: 1 });
    await expect(preview.locator(".qti3-match-number")).toHaveText("1");
    await expect(preview).toContainText("Mulch helped reduce water loss from the soil.");
    if (!embedded) expect(Math.abs((await top()) - before)).toBeLessThan(2);
    else {
      expect(await page.evaluate(() => window.scrollY)).toBe(0);
      expect(await top()).toBeGreaterThanOrEqual(
        await preview.evaluate((el) => el.getBoundingClientRect().bottom),
      );
    }
  }
});

test("Match undo shortcuts restore the edited choice without changing normal Tab navigation", async ({
  page,
}) => {
  await page.goto("/gallery.html#match");
  const player = page.locator("qti-assessment-item-player");
  const option = (id: string) => player.locator(`[data-choice-identifier="${id}"]`);
  const undo = player.getByRole("button", { name: "Undo", exact: true });
  for (const [width, key] of [
    [1280, "Control+z"],
    [390, "Meta+z"],
  ] as const) {
    await page.setViewportSize({ width, height: 844 });
    await page.locator('[data-preset="answered"]').click();
    await option("G2").press("Space");
    await option("A").press("Space");
    await expect(undo).toHaveAttribute("aria-keyshortcuts", "Control+Z Meta+Z");
    await expect(option("A")).toBeFocused();
    await page.keyboard.press(key);
    await expect(undo).toBeHidden();
    await expectResponse(page, ["A G1", "B G2", "C G3", "D G4"]);
    await expect(option("A")).toBeFocused();
    await option("A").press("Delete");
    await page.keyboard.press("Control+Shift+z");
    await expect(undo).toBeVisible();
    await page.locator("#reset").press(key);
    await expect(undo).toBeVisible();
    await option("A").focus();
    await page.keyboard.press("Tab");
    await expect(player.locator(".qti3-match-notice summary")).toBeFocused();
    await page.keyboard.press(key);
    await expect(option("A")).toBeFocused();
    await expect(undo).toBeHidden();
    await expectResponse(page, ["A G1", "B G2", "C G3", "D G4"]);
  }
});

test("undoing the first match clears the answer and returns focus in both directions", async ({
  page,
}) => {
  await page.goto("/gallery.html#match");
  const player = page.locator("qti-assessment-item-player");
  const undo = player.getByRole("button", { name: "Undo", exact: true });
  for (const [first, second, width, key] of [
    ["A", "G2", 320, ""],
    ["G2", "A", 390, "Meta+z"],
    ["C", "G3", 1280, "Control+z"],
  ] as const) {
    await page.setViewportSize({ width, height: width === 320 ? 568 : 844 });
    const destination = player.locator(`[data-choice-identifier="${second}"]`);
    await player.locator(`[data-choice-identifier="${first}"]`).click();
    await destination.click();
    await expect(undo).toBeInViewport({ ratio: 1 });
    await expect(undo).toHaveAccessibleDescription(/^New pair 1/);
    await expect(player.locator(".qti3-match-progress")).toHaveText("1 of 4 matched");
    if (key) await destination.press(key);
    else await undo.click();
    await expect(destination).toBeFocused();
    await expectResponse(page, []);
    await expect(player.getByRole("status")).toHaveText("1 match removed");
    await expect(undo).toBeHidden();
    await expect(player.locator(".qti3-match-number")).toHaveCount(0);
    await expect(page.locator('[data-preset="unanswered"]')).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  }
});

test("undoing a new match in a vacated slot preserves the surviving pair number", async ({
  page,
}) => {
  await page.goto("/gallery.html#match");
  await assignMatch(page, "A", "G1");
  await assignMatch(page, "B", "G2");
  await page.locator(".qti3-pair-list .qti3-remove-button").first().click();
  await assignMatch(page, "C", "G3");
  const undo = page.getByRole("button", { name: "Undo", exact: true });
  await expect(undo).toHaveAccessibleDescription(/^New pair 1/);
  await undo.click();
  await expectResponse(page, ["B G2"]);
  await expect(page.locator(".qti3-pair-list .qti3-match-number")).toHaveText("2");
  await expect(undo).toBeHidden();
  await assignMatch(page, "D", "G4");
  await page.locator('[data-preset="completed"]').click();
  await expect(undo).toBeHidden();
  await expectResponse(page, ["B G2", "D G4"]);
});

for (const width of [320, 1280]) {
  test(`Match keyboard navigation and heading Undo at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 320 ? 568 : 900 });
    await page.goto("/gallery.html#match");
    const option = (id: string) => page.locator(`[data-choice-identifier="${id}"]`);
    const undo = page.locator(".qti3-match-target-bank .qti3-match-heading .qti3-match-undo");
    await option("A").press("Space");
    await expect(option("G3")).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(option("G1")).toBeFocused();
    await page.keyboard.press("Enter");
    await expectResponse(page, ["A G1"]);
    await expect(undo).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(option("A")).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(option("B")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(option("G1")).toBeFocused();
    await expect(page.locator("button[data-pending]")).toHaveCount(0);
    await expectResponse(page, ["A G1"]);
    await option("B").press("Enter");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Space");
    await expectResponse(page, ["B G1"]);
    await expect(undo).toBeVisible();
    await expect(page.locator(".qti3-match-notice summary")).toBeVisible();
    await page.keyboard.press("Control+z");
    await expectResponse(page, ["A G1"]);
    await expect(undo).toHaveCount(0);
  });
}
