import { expect, test, type Locator } from "@playwright/test";
import { interactionFixtures } from "../../packages/fixtures/src/index.js";
import { expectNoAxeViolationsOnPlayer } from "./axe-helpers.js";

test.describe.configure({ mode: "parallel" });

test.use({
  viewport: { width: 1280, height: 1100 },
  colorScheme: "light",
  reducedMotion: "reduce",
});

async function compare(preview: Locator, name: string) {
  const player = preview.locator("qti-assessment-item-player");
  expect(await player.evaluate((el) => el.scrollWidth - el.clientWidth), name).toBeLessThanOrEqual(
    0,
  );
  // Native controls and system fonts have platform-specific metrics.
  if (process.platform === "darwin") await expect(preview).toHaveScreenshot(name + ".png");
}

for (const fixture of interactionFixtures) {
  for (const width of ["Desktop", "Mobile"]) {
    test(`gallery ${fixture.interactionType} at ${width} width`, async ({ page }) => {
      await page.goto("/gallery.html#" + fixture.interactionType);
      const preview = page.locator("#preview");
      const player = preview.locator("qti-assessment-item-player");
      const name = fixture.interactionType + "-" + width.toLowerCase();
      await page.getByRole("button", { name: width, exact: true }).click();
      await expect(preview).toHaveCSS("width", width === "Mobile" ? "390px" : "800px");
      await expect(player).toHaveAttribute("data-status", "initialized");
      expect(await player.evaluate((el) => el.serialize()?.itemIdentifier)).toBe(fixture.id);
      await compare(preview, name + "-unanswered");

      await page.getByRole("button", { name: "Reset response" }).focus();
      await page.keyboard.press("Tab");
      expect(await player.evaluate((el) => el.contains(document.activeElement))).toBe(true);
      await compare(preview, name + "-focus");

      await page.getByRole("button", { name: "Answered", exact: true }).click();
      await expect(player).toHaveAttribute("data-status", "interacting");
      const responses = await player.evaluate((el) => el.serialize()?.responses);
      if (fixture.interactionType === "drawing")
        await expect(player.locator("polyline")).toBeVisible();
      else expect(responses).toMatchObject(fixture.attempts[0]!.responses);
      await compare(preview, name + "-answered");

      const dark = page.getByRole("button", { name: "Dark mode" });
      await dark.click();
      await expect(player).toHaveCSS("color-scheme", "dark");
      await compare(preview, name + "-dark");
      if (width === "Desktop") await expectNoAxeViolationsOnPlayer(page, name);
      await dark.click();
      await page.getByRole("button", { name: /^Completed\b/ }).click();
      await expect(player).toHaveAttribute("data-status", "completed");
      await expect(
        player.locator("input:enabled, button:enabled, select:enabled, textarea:enabled"),
      ).toHaveCount(0);
      await compare(preview, name + "-completed");
    });
  }
}

test("host theme follows the player across interactions and reset restores editing", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/gallery.html");
  const current = page.locator("#links a[aria-current]");
  await expect(current).toHaveText("Choice");
  await expect(current).toHaveCSS("box-shadow", "none");
  await expect(current).toHaveCSS("border-width", "0px");
  await expect(current).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(page.locator("qti-assessment-item-player")).toHaveCSS("color-scheme", "dark");
  await page.getByRole("button", { name: "Dark mode" }).click();
  await expect(page.locator("qti-assessment-item-player")).toHaveCSS("color-scheme", "light");
  await page.addStyleTag({
    content: `
    qti-assessment-item-player {
      --qti3-accent: #075945;
      --qti3-selected-bg: #edfffa;
      --qti3-radius: 12px;
      --qti3-prompt-size: 24px;
    }`,
  });
  const preview = page.locator("#preview");
  await page.getByRole("button", { name: "Answered", exact: true }).click();
  await page.getByRole("button", { name: "Completed" }).click();
  const radio = preview.getByRole("radio").first();
  await expect(radio).toBeDisabled();
  const row = preview.locator("label").filter({ has: page.getByRole("radio", { checked: true }) });
  await expect(row).toHaveCSS("background-color", "rgb(237, 255, 250)");
  await expect(row).toHaveCSS("border-color", "rgb(7, 89, 69)");
  await page.getByRole("button", { name: "Reset response" }).click();
  await expect(radio).toBeEnabled();
  await expect(radio).not.toBeChecked();
  await page.getByRole("link", { name: "Extended text" }).click();
  await expect(current).toHaveText("Extended text");
  await expect(current).toHaveCSS("box-shadow", "none");
  await expect(preview.getByRole("textbox")).toHaveCSS("border-radius", "12px");
  await expect(preview.getByRole("heading")).toHaveCSS("font-size", "24px");
  await page.setViewportSize({ width: 360, height: 800 });
  await page.getByLabel("Interaction", { exact: true }).selectOption("choice");
  await expect(radio).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
});

test("Completed locks and scores the visitor’s answer without loading the example", async ({
  page,
}) => {
  await page.goto("/gallery.html#choice");
  const player = page.locator("qti-assessment-item-player");
  const answer = player.getByRole("radio", { name: /^B\. The library/ });
  await answer.check();
  await page.getByRole("button", { name: "Completed" }).click();
  await expect(answer).toBeChecked();
  await expect(answer).toBeDisabled();
  expect(await player.evaluate((el) => el.serialize()?.outcomes.SCORE)).toBe(0);
  await page.getByRole("button", { name: "Unanswered" }).click();
  await expect(answer).toBeEnabled();
  await expect(player.getByRole("radio", { checked: true })).toHaveCount(0);
});
