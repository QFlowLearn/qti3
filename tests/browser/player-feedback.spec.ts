import { readFileSync } from "node:fs";
import {
  createItemSession,
  parseQtiXml,
  processQtiAdaptiveItemTurn,
  validateAssessmentItem,
} from "../../packages/core/src/index.js";
import { expectNoAxeViolationsOnPlayer } from "./axe-helpers.js";
import { expect, test } from "@playwright/test";
import { buildQti3ChoiceItem, qti3TrustedXmlFragment } from "../../packages/writer/src/index.js";
import { pasteXml } from "./player-helpers.js";

test.describe("player feedback", () => {
  test("whole-response feedback separates complete answers and respects completed-review suppression", async ({
    page,
  }, testInfo) => {
    const xml = buildQti3ChoiceItem({
      identifier: "whole-response-feedback",
      title: "Whole response feedback",
      responseCardinality: "multiple",
      scoring: "map_response",
      maximumScore: 2.5,
      choices: [
        { identifier: "A", text: "Alpha" },
        { identifier: "B", text: "Beta" },
        { identifier: "C", text: "Gamma" },
      ],
      correctResponse: ["A", "B"],
      responseFeedback: {
        correct: { text: "Complete answer." },
        incorrect: {
          contentHtml: qti3TrustedXmlFragment(
            '<p>Review <a href="https://example.org/explanation">the explanation</a>.</p>',
          ),
        },
      },
    });
    await page.goto("/");
    await pasteXml(page, xml);
    const player = page.locator("qti-assessment-item-player");
    const feedback = player.locator(".qti3-feedback");
    const alpha = page.getByRole("checkbox", { name: "A. Alpha" });
    const beta = page.getByRole("checkbox", { name: "B. Beta" });
    const gamma = page.getByRole("checkbox", { name: "C. Gamma" });
    await expect(feedback).toBeHidden();
    await alpha.focus();
    await page.keyboard.press("Space");
    await beta.check();
    await page.locator("#debug-score").click();
    await expect(feedback).toHaveText("Complete answer.");
    await gamma.check();
    await page.locator("#debug-score").click();
    await expect(feedback).not.toContainText("Complete answer.");
    const link = feedback.getByRole("link", { name: "the explanation" });
    await expect(link).toHaveAttribute("href", "https://example.org/explanation");
    await link.focus();
    await expect(link).toBeFocused();
    await expect(feedback).toHaveAttribute("aria-live", "polite");
    await expectNoAxeViolationsOnPlayer(page);
    await page.screenshot({ path: testInfo.outputPath("response-feedback.png") });
    expect((await player.evaluate((element) => element.serialize()))?.outcomes.SCORE).toBe(2.5);
    // QTI completed-review suppression is separate from host-owned active exam release policy.
    await player.evaluate(async (element, sourceXml) => {
      await element.loadXml(sourceXml, { sessionControl: { showFeedback: false } });
    }, xml);
    await page.getByRole("checkbox", { name: "A. Alpha" }).check();
    await page.locator("#debug-end").click();
    const saved = await player.evaluate((element) => element.serialize());
    expect(saved?.status).toBe("completed");
    expect(saved?.outcomes.SCORE).toBe(1.25);
    expect(saved?.outcomes.RESPONSE_FEEDBACK).toBe("INCORRECT");
    await expect(feedback).toBeHidden();
    await expect(player).not.toContainText("Complete answer.");
    await expect(player.getByRole("link", { name: "the explanation" })).toHaveCount(0);
  });

  test("does not render item interactions from forbidden feedback content", async ({ page }) => {
    const valid = buildQti3ChoiceItem({
      identifier: "forbidden-feedback",
      title: "Forbidden feedback",
      responseCardinality: "single",
      choices: [
        { identifier: "A", text: "Alpha" },
        { identifier: "B", text: "Beta" },
      ],
      correctResponse: ["A"],
      feedback: {
        entries: [{ choiceIdentifier: "A", identifier: "RIGHT", text: "Safe feedback" }],
      },
    });
    const xml = valid.replace(
      "Safe feedback</qti-content-body>",
      'Safe feedback<qti-choice-interaction response-identifier="RESPONSE"><qti-simple-choice identifier="X">Forbidden</qti-simple-choice></qti-choice-interaction></qti-content-body>',
    );
    expect(xml).not.toBe(valid);
    expect(parseQtiXml(xml).diagnostics).toContainEqual(
      expect.objectContaining({ code: "feedback.interaction.forbidden" }),
    );
    await page.goto("/");
    await pasteXml(page, xml);
    await page.getByRole("radio", { name: "A. Alpha" }).check();
    await page.locator("#debug-score").click();
    const feedback = page.locator("qti-assessment-item-player .qti3-feedback");
    await expect(feedback).toContainText("Safe feedback");
    await expect(feedback.getByRole("radio")).toHaveCount(0);
    await expect(page.locator("qti-assessment-item-player").getByRole("radio")).toHaveCount(2);
  });

  test("renders rich item-level modal feedback with safe QTI content", async ({ page }) => {
    const xml = buildQti3ChoiceItem({
      identifier: "rich-modal-feedback",
      title: "Rich modal feedback",
      responseCardinality: "single",
      choices: [
        { identifier: "A", text: "Alpha" },
        { identifier: "B", text: "Beta" },
      ],
      correctResponse: ["A"],
      modalFeedback: {
        outcomes: [{ identifier: "FEEDBACK", cardinality: "single" }],
        entries: [
          {
            outcomeIdentifier: "FEEDBACK",
            identifier: "RIGHT",
            title: "Answer explanation",
            contentHtml: qti3TrustedXmlFragment(
              '<qti-content-body><p>Correct <strong>answer</strong>. Score: <qti-printed-variable identifier="SCORE"/></p></qti-content-body>',
            ),
          },
          { outcomeIdentifier: "FEEDBACK", identifier: "WRONG", text: "Try again." },
        ],
        responseProcessingXml: qti3TrustedXmlFragment(`
          <qti-response-condition>
            <qti-response-if>
              <qti-match><qti-variable identifier="RESPONSE"/><qti-correct identifier="RESPONSE"/></qti-match>
              <qti-set-outcome-value identifier="SCORE"><qti-base-value base-type="float">1</qti-base-value></qti-set-outcome-value>
              <qti-set-outcome-value identifier="FEEDBACK"><qti-base-value base-type="identifier">RIGHT</qti-base-value></qti-set-outcome-value>
            </qti-response-if>
            <qti-response-else>
              <qti-set-outcome-value identifier="SCORE"><qti-base-value base-type="float">0</qti-base-value></qti-set-outcome-value>
              <qti-set-outcome-value identifier="FEEDBACK"><qti-base-value base-type="identifier">WRONG</qti-base-value></qti-set-outcome-value>
            </qti-response-else>
          </qti-response-condition>`),
      },
    });
    await page.goto("/");
    await pasteXml(page, xml);
    await page.getByRole("radio", { name: "A. Alpha" }).check();
    await page.locator("#debug-score").click();

    const feedback = page.locator("qti-assessment-item-player .qti3-feedback");
    await expect(feedback.locator("[role=group], [aria-label]")).toHaveCount(0);
    await expect(feedback).toHaveCSS("border-width", "0px");
    await expect(feedback.locator(".qti3-feedback-title")).toHaveText("Answer explanation");
    await expect(feedback.locator("strong")).toHaveText("answer");
    await expect(feedback).toContainText("Correct answer.");
    await expect(feedback.locator(".qti3-printed-variable")).toHaveText("1");
    await expect(feedback).not.toContainText("Try again.");
  });

  test("shows every selected choice's modal feedback from writer XML", async ({ page }) => {
    const xml = buildQti3ChoiceItem({
      identifier: "multiple-choice-feedback",
      title: "Multiple choice feedback",
      responseCardinality: "multiple",
      choices: [
        { identifier: "A", text: "Alpha" },
        { identifier: "B", text: "Beta" },
        { identifier: "C", text: "Gamma" },
      ],
      correctResponse: ["A", "B"],
      feedback: {
        entries: [
          { choiceIdentifier: "A", identifier: "A_HINT", text: "Alpha feedback." },
          { choiceIdentifier: "B", identifier: "B_HINT", text: "Beta feedback." },
          { choiceIdentifier: "C", identifier: "C_HINT", text: "Gamma feedback." },
        ],
      },
    });

    await page.goto("/");
    await pasteXml(page, xml);
    await page.getByRole("checkbox", { name: "A. Alpha" }).check();
    await page.getByRole("checkbox", { name: "B. Beta" }).check();
    await page.locator("#debug-score").click();

    const feedback = page.locator("qti-assessment-item-player .qti3-feedback");
    await expect(feedback).toContainText("Alpha feedback.");
    await expect(feedback).toContainText("Beta feedback.");
    await expect(feedback).not.toContainText("Gamma feedback.");
    await expect(feedback).toHaveAttribute("aria-live", "polite");
  });

  test("renders outcome-gated modal feedback after scoring", async ({ page }) => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<qti-assessment-item xmlns="http://www.imsglobal.org/xsd/imsqtiasi_v3p0" identifier="feedback" title="feedback" time-dependent="false">
  <qti-response-declaration identifier="RESPONSE" cardinality="single" base-type="identifier">
    <qti-correct-response><qti-value>A</qti-value></qti-correct-response>
  </qti-response-declaration>
  <qti-outcome-declaration identifier="SCORE" cardinality="single" base-type="float"/>
  <qti-outcome-declaration identifier="FEEDBACK" cardinality="single" base-type="identifier"/>
  <qti-item-body>
    <qti-choice-interaction response-identifier="RESPONSE">
      <qti-simple-choice identifier="A">A</qti-simple-choice>
      <qti-simple-choice identifier="B">B</qti-simple-choice>
    </qti-choice-interaction>
  </qti-item-body>
  <qti-response-processing>
    <qti-response-condition>
      <qti-response-if>
        <qti-match>
          <qti-variable identifier="RESPONSE"/>
          <qti-correct identifier="RESPONSE"/>
        </qti-match>
        <qti-set-outcome-value identifier="FEEDBACK">
          <qti-base-value base-type="identifier">correct</qti-base-value>
        </qti-set-outcome-value>
      </qti-response-if>
      <qti-response-else>
        <qti-set-outcome-value identifier="FEEDBACK">
          <qti-base-value base-type="identifier">incorrect</qti-base-value>
        </qti-set-outcome-value>
      </qti-response-else>
    </qti-response-condition>
  </qti-response-processing>
  <qti-modal-feedback outcome-identifier="FEEDBACK" identifier="correct" show-hide="show">Correct feedback.</qti-modal-feedback>
  <qti-modal-feedback outcome-identifier="FEEDBACK" identifier="incorrect" show-hide="show">Incorrect feedback.</qti-modal-feedback>
  <qti-modal-feedback outcome-identifier="FEEDBACK" identifier="correct" show-hide="hide"><qti-content-body><p>Try a different answer.</p></qti-content-body></qti-modal-feedback>
</qti-assessment-item>`;

    await page.goto("/");
    await pasteXml(page, xml);
    await page.getByRole("radio", { name: "A" }).check();
    await page.locator("#debug-score").click();

    const feedback = page.locator("qti-assessment-item-player .qti3-feedback");
    await expect(feedback).toBeVisible();
    await expect(feedback).toContainText("Correct feedback.");
    await expect(feedback).not.toContainText("Incorrect feedback.");
    await expect(feedback).toHaveAttribute("aria-live", "polite");
    await expect(feedback).not.toContainText("Try a different answer.");

    await page.getByRole("radio", { name: "B. B", exact: true }).check();
    await page.locator("#debug-score").click();
    await expect(feedback).toContainText("Try a different answer.");
    await expect(feedback).toContainText("Incorrect feedback.");
    await expect(feedback).not.toContainText("Correct feedback.");
  });

  test("renders printed variables and body feedback from current outcomes", async ({ page }) => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<qti-assessment-item xmlns="http://www.imsglobal.org/xsd/imsqtiasi_v3p0" identifier="body-feedback" title="body-feedback" time-dependent="false">
  <qti-response-declaration identifier="RESPONSE" cardinality="single" base-type="identifier">
    <qti-correct-response><qti-value>A</qti-value></qti-correct-response>
  </qti-response-declaration>
  <qti-outcome-declaration identifier="SCORE" cardinality="single" base-type="float">
    <qti-default-value><qti-value>0</qti-value></qti-default-value>
  </qti-outcome-declaration>
  <qti-outcome-declaration identifier="FEEDBACK" cardinality="single" base-type="identifier"/>
  <qti-item-body>
    <p>Choose the correct response.</p>
    <qti-choice-interaction response-identifier="RESPONSE">
      <qti-simple-choice identifier="A">Correct</qti-simple-choice>
      <qti-simple-choice identifier="B">Incorrect</qti-simple-choice>
    </qti-choice-interaction>
    <p>Current score: <qti-printed-variable identifier="SCORE" format="%.2f"/></p>
    <qti-feedback-block outcome-identifier="FEEDBACK" identifier="correct" show-hide="show">
      <qti-content-body><p>Body feedback is now visible.</p></qti-content-body>
    </qti-feedback-block>
  </qti-item-body>
  <qti-response-processing>
    <qti-response-condition>
      <qti-response-if>
        <qti-match><qti-variable identifier="RESPONSE"/><qti-correct identifier="RESPONSE"/></qti-match>
        <qti-set-outcome-value identifier="SCORE"><qti-base-value base-type="float">1</qti-base-value></qti-set-outcome-value>
        <qti-set-outcome-value identifier="FEEDBACK"><qti-base-value base-type="identifier">correct</qti-base-value></qti-set-outcome-value>
      </qti-response-if>
    </qti-response-condition>
  </qti-response-processing>
</qti-assessment-item>`;

    await page.goto("/");
    await pasteXml(page, xml);
    await expect(
      page.locator('qti-assessment-item-player .qti3-printed-variable[data-identifier="SCORE"]'),
    ).toHaveText("0.00");
    await expect(page.locator("qti-assessment-item-player .qti3-feedback-block")).toBeHidden();
    await expect(page.getByRole("radio", { name: "A. Correct" })).toHaveCount(1);
    await expect(page.getByRole("radio", { name: "Correct", exact: true })).toHaveCount(0);

    await page.getByRole("radio", { name: "A. Correct" }).check();
    await page.locator("#debug-score").click();

    await expect(
      page.locator('qti-assessment-item-player .qti3-printed-variable[data-identifier="SCORE"]'),
    ).toHaveText("1.00");
    const block = page.locator("qti-assessment-item-player .qti3-feedback-block");
    await expect(block).toContainText("Body feedback is now visible.");
    await expect(block).toHaveCSS("border-width", "0px");
  });
});

test("loads the rich modal feedback reference from the fixture selector", async ({ page }) => {
  await page.goto("/");
  await page.locator("#fixture").selectOption("rich-modal-feedback-reference");
  await page.locator("#load-fixture").click();
  await page.getByRole("radio", { name: "A. The Sun", exact: true }).check();
  await page.locator("#debug-score").click();
  const feedback = page.locator("qti-assessment-item-player .qti3-feedback");
  await expect(feedback.getByText("Why the Sun shines", { exact: true })).toBeVisible();
  await expect(feedback.locator("strong")).toHaveText("its own light");
  await expect(feedback.locator(".qti3-printed-variable")).toHaveText("1");
  await page.getByRole("radio", { name: "B. The Moon", exact: true }).check();
  await page.locator("#debug-score").click();
  await expect(feedback.getByText("Try again", { exact: true })).toBeVisible();
  await expect(feedback).not.toContainText("Why the Sun shines");
});

test("loads multiple-choice modal feedback and updates selected explanations", async ({ page }) => {
  await page.goto("/");
  await page.locator("#fixture").selectOption("multiple-choice-modal-feedback-reference");
  await page.locator("#load-fixture").click();
  await page.getByRole("checkbox", { name: "A. The Sun", exact: true }).check();
  await page.getByRole("checkbox", { name: "B. A lit candle", exact: true }).check();
  await page.locator("#debug-score").click();
  const feedback = page.locator("qti-assessment-item-player .qti3-feedback");
  await expect(feedback).toContainText("nuclear fusion");
  await expect(feedback).toContainText("combustion");
  await expect(feedback).not.toContainText("reflects sunlight");
  await page.getByRole("checkbox", { name: "B. A lit candle", exact: true }).uncheck();
  await page.getByRole("checkbox", { name: "C. The Moon", exact: true }).check();
  await page.locator("#debug-score").click();
  await expect(feedback).toContainText("nuclear fusion");
  await expect(feedback).toContainText("reflects sunlight");
  await expect(feedback).not.toContainText("combustion");
});

function feedbackItem(adaptive: boolean, complete: boolean, templateDefault = false): string {
  const xml = `<qti-assessment-item xmlns="http://www.imsglobal.org/xsd/imsqtiasi_v3p0" identifier="feedback-policy" title="Feedback policy" adaptive="${adaptive}" time-dependent="false">
    <qti-response-declaration identifier="END" cardinality="single" base-type="boolean"/>
    <qti-outcome-declaration identifier="FEEDBACK" cardinality="single" base-type="identifier"><qti-default-value><qti-value>START</qti-value></qti-default-value></qti-outcome-declaration>
    <qti-outcome-declaration identifier="SCORE" cardinality="single" base-type="float"/>
    ${templateDefault ? '<qti-template-processing><qti-set-default-value identifier="FEEDBACK"><qti-base-value base-type="identifier">GENERATED</qti-base-value></qti-set-default-value></qti-template-processing>' : ""}
    <qti-item-body>
      <qti-feedback-block outcome-identifier="FEEDBACK" identifier="HELP" show-hide="show"><p>Scoring solution.</p></qti-feedback-block>
      <qti-feedback-block outcome-identifier="FEEDBACK" identifier="HELP" show-hide="hide"><p>Original instructions.</p></qti-feedback-block>
      <p><qti-feedback-inline outcome-identifier="FEEDBACK" identifier="${templateDefault ? "GENERATED" : "START"}" show-hide="show">Initial inline guidance.</qti-feedback-inline></p>
      <qti-end-attempt-interaction response-identifier="END" title="Submit"/>
    </qti-item-body>
    <qti-response-processing>
      <qti-set-outcome-value identifier="SCORE"><qti-sum><qti-variable identifier="SCORE"/><qti-base-value base-type="float">1</qti-base-value></qti-sum></qti-set-outcome-value>
      <qti-set-outcome-value identifier="FEEDBACK"><qti-base-value base-type="identifier">HELP</qti-base-value></qti-set-outcome-value>
      ${complete ? '<qti-set-outcome-value identifier="completionStatus"><qti-base-value base-type="identifier">completed</qti-base-value></qti-set-outcome-value>' : ""}
    </qti-response-processing>
    <qti-modal-feedback outcome-identifier="FEEDBACK" identifier="HELP" show-hide="show"><p>Useful hint.</p></qti-modal-feedback>
    <qti-modal-feedback outcome-identifier="FEEDBACK" identifier="INITIAL" show-hide="hide"><p>Post-submission alternative.</p></qti-modal-feedback>
  </qti-assessment-item>`;
  const parsed = parseQtiXml(xml);
  expect(parsed.diagnostics).toEqual([]);
  if (!parsed.document) throw new Error("Expected feedback document");
  expect(validateAssessmentItem(parsed.document).diagnostics).toEqual([]);
  return xml;
}

// QTI 3 §§2.2,2.5: restoring feedback uses saved outcomes, never another scoring invocation.
test("modal feedback survives JSON restore, saved-state load and locale rerender", async ({
  page,
}) => {
  const xml = feedbackItem(true, false);
  await page.goto("/");
  const player = page.locator("qti-assessment-item-player");
  await player.evaluate(async (element, input) => {
    await element.loadXml(input);
  }, xml);
  await expect(player.locator(".qti3-feedback")).toBeHidden();
  // A fresh saved state must not reveal a hide-mode modal just because its predicate matches.
  await player.evaluate((element) => {
    const state = element.serialize();
    if (state) element.restore(state);
  });
  await expect(player.locator(".qti3-feedback")).toBeHidden();
  await player.getByRole("button", { name: "Submit", exact: true }).click();
  await expect(player.locator(".qti3-feedback")).toContainText("Useful hint.");
  const saved = await player.evaluate((element) => element.serialize());
  expect(saved?.outcomes.SCORE).toBe(1);
  expect(saved?.responseProcessingCompleted).toBe(true);
  await player.evaluate((element, state) => {
    if (state) element.restore(JSON.parse(JSON.stringify(state)));
  }, saved);
  await expect(player.locator(".qti3-feedback")).toBeVisible();
  await expect(player.locator(".qti3-feedback")).toContainText("Useful hint.");
  await player.evaluate(
    async (element, input) => {
      await element.loadXml(input.xml, { state: input.state });
    },
    { xml, state: saved },
  );
  await expect(player.locator(".qti3-feedback")).toContainText("Useful hint.");
  await player.evaluate((element) => {
    element.setAttribute("language-of-interface", "en-US");
  });
  await expect(player.locator(".qti3-feedback")).toContainText("Useful hint.");
  expect((await player.evaluate((element) => element.serialize()))?.outcomes.SCORE).toBe(1);
  expect(
    (await player.evaluate((element) => element.serialize()))?.builtInVariables?.numAttempts,
  ).toBe(saved?.builtInVariables?.numAttempts);
  await player.evaluate((element) => element.reset());
  await expect(player.locator(".qti3-feedback")).toBeHidden();
});

// QTI 3 §7.19.2–3: suppression includes integrated feedback and restores default visibility.
for (const templateDefault of [false, true]) {
  test(`suppressed nonadaptive review uses initial feedback outcomes (template=${templateDefault})`, async ({
    page,
  }) => {
    const xml = feedbackItem(false, false, templateDefault);
    await page.goto("/");
    const player = page.locator("qti-assessment-item-player");
    await player.evaluate(async (element, input) => {
      await element.loadXml(input, { sessionControl: { showFeedback: false } });
    }, xml);
    await player.getByRole("button", { name: "Submit", exact: true }).click();
    const saved = await player.evaluate((element) => element.serialize());
    expect(saved?.status).toBe("completed");
    expect(saved?.outcomes.FEEDBACK).toBe("HELP");
    for (const phase of ["completed", "restore", "load", "rerender"]) {
      if (phase === "restore")
        await player.evaluate((element, state) => {
          if (state) element.restore(state);
        }, saved);
      if (phase === "load")
        await player.evaluate(
          async (element, input) => {
            await element.loadXml(input.xml, {
              state: input.state,
              sessionControl: { showFeedback: false },
            });
          },
          { xml, state: saved },
        );
      if (phase === "rerender")
        await player.evaluate((element) => {
          element.setAttribute("language-of-interface", "en-US");
        });
      await expect(player.getByText("Scoring solution.", { exact: true })).toBeHidden();
      await expect(player.getByText("Original instructions.", { exact: true })).toBeVisible();
      await expect(player.getByText("Initial inline guidance.", { exact: true })).toBeVisible();
      await expect(player.locator(".qti3-feedback")).toBeHidden();
      expect((await player.evaluate((element) => element.serialize()))?.outcomes.FEEDBACK).toBe(
        "HELP",
      );
    }
    await expectNoAxeViolationsOnPlayer(page);
  });
}

for (const adaptive of [false, true]) {
  test(`permitted completed review retains both feedback forms (adaptive=${adaptive})`, async ({
    page,
  }) => {
    const xml = feedbackItem(adaptive, true);
    await page.goto("/");
    const player = page.locator("qti-assessment-item-player");
    await player.evaluate(
      async (element, input) => {
        await element.loadXml(input.xml, { sessionControl: { showFeedback: !input.adaptive } });
      },
      { xml, adaptive },
    );
    await player.getByRole("button", { name: "Submit", exact: true }).click();
    await expect(player.getByText("Scoring solution.", { exact: true })).toBeVisible();
    await expect(player.getByText("Original instructions.", { exact: true })).toBeHidden();
    await expect(player.locator(".qti3-feedback")).toContainText("Useful hint.");
    await expect(player.locator(".qti3-feedback")).toBeVisible();
  });
}

// Completed review policy must apply before feedback enters the DOM or score state is published.
test("endAttempt commits review status before its only feedback render", async ({ page }) => {
  await page.goto("/");
  await pasteXml(page, feedbackItem(false, false));
  const observed = await page.locator("qti-assessment-item-player").evaluate(
    async (element, xml) => {
      await element.loadXml(xml, { sessionControl: { showFeedback: false } });
      const panel = element.querySelector(".qti3-feedback");
      if (!panel) throw new Error("Expected feedback panel");
      const observer = new MutationObserver(() => {});
      observer.observe(panel, { childList: true, subtree: true });
      const statuses: string[] = [];
      element.addEventListener("qti-score", (event) => statuses.push(event.detail.state.status), {
        once: true,
      });
      element.endAttempt();
      const inserted = observer
        .takeRecords()
        .flatMap((record) => [...record.addedNodes].map((node) => node.textContent));
      observer.disconnect();
      return { inserted, statuses, state: element.serialize() };
    },
    feedbackItem(false, false),
  );
  expect(observed.inserted).toEqual([]);
  expect(observed.statuses).toEqual(["completed"]);
  expect(observed.state?.status).toBe("completed");
});

test("failed rescore restores initial body guidance and clears modal feedback through restoration", async ({
  page,
}) => {
  const xml = `<qti-assessment-item xmlns="http://www.imsglobal.org/xsd/imsqtiasi_v3p0" identifier="failed-feedback" title="Failed feedback" time-dependent="false"><qti-response-declaration identifier="PATTERN" cardinality="single" base-type="string"/><qti-outcome-declaration identifier="FEEDBACK" cardinality="single" base-type="identifier"/><qti-outcome-declaration identifier="MATCH" cardinality="single" base-type="boolean"/><qti-item-body>
    <qti-feedback-block outcome-identifier="FEEDBACK" identifier="HELP" show-hide="show"><qti-content-body><p>Processed answer.</p></qti-content-body></qti-feedback-block>
    <p><qti-feedback-inline outcome-identifier="FEEDBACK" identifier="HELP" show-hide="hide">Enter a pattern.</qti-feedback-inline></p>
    <p>Pattern: <qti-text-entry-interaction response-identifier="PATTERN"/></p></qti-item-body><qti-response-processing><qti-set-outcome-value identifier="FEEDBACK"><qti-base-value base-type="identifier">HELP</qti-base-value></qti-set-outcome-value><qti-set-outcome-value identifier="MATCH"><qti-pattern-match pattern="{PATTERN}"><qti-base-value base-type="string">A</qti-base-value></qti-pattern-match></qti-set-outcome-value></qti-response-processing><qti-modal-feedback outcome-identifier="FEEDBACK" identifier="HELP" show-hide="show"><qti-content-body><p>Successful processing feedback.</p></qti-content-body></qti-modal-feedback></qti-assessment-item>`;
  const parsed = parseQtiXml(xml);
  expect(parsed.diagnostics).toEqual([]);
  if (!parsed.document) throw new Error("Expected item");
  expect(validateAssessmentItem(parsed.document).diagnostics).toEqual([]);
  await page.goto("/");
  await pasteXml(page, xml);
  const player = page.locator("qti-assessment-item-player");
  await player.locator("input").fill("A");
  await player.evaluate((element) => element.scoreAttempt());
  await expect(player.locator(".qti3-feedback")).toBeVisible();
  await expect(player.getByText("Processed answer.")).toBeVisible();
  await player.locator("input").fill("[");
  const failed = await player.evaluate((element) => element.scoreAttempt());
  expect(failed?.diagnostics).toContainEqual(
    expect.objectContaining({ code: "processing.pattern.syntax" }),
  );
  expect(failed?.state.responseProcessingCompleted).toBe(false);
  await expect(player.locator(".qti3-feedback")).toBeHidden();
  await expect(player.getByText("Processed answer.")).toBeHidden();
  await expect(player.getByText("Enter a pattern.")).toBeVisible();
  await player.evaluate((element, state) => {
    if (state) element.restore(state);
  }, failed?.state);
  await expect(player.locator(".qti3-feedback")).toBeHidden();
  await expect(player.getByText("Processed answer.")).toBeHidden();
  await expect(player.getByText("Enter a pattern.")).toBeVisible();
  await player.locator("input").fill("A");
  await player.evaluate((element) => element.scoreAttempt());
  await expect(player.getByText("Processed answer.")).toBeVisible();
  await expect(player.locator(".qti3-feedback")).toBeVisible();
});

const routeXml = readFileSync(
  new URL("../fixtures/semantic-pilots/feedback-template.xml", import.meta.url),
  "utf8",
);
for (const [seed, replacement, answer, prompt, guidance] of [
  ["route-1", "route-2", "South", "Take the southern trail.", "Look for the valley."],
  ["route-2", "route-1", "North", "Take the northern trail.", "Look for the ridge."],
] as const) {
  test(`restores generated ${answer} route and feedback across release and review`, async ({
    page,
  }) => {
    await page.goto("/");
    const player = page.locator("qti-assessment-item-player");
    await player.evaluate(
      async (element, input) =>
        element.loadXml(input.xml, {
          sessionOptions: { randomSeed: input.seed, presentationSeed: input.seed },
        }),
      { xml: routeXml, seed },
    );
    await expect(player.getByText(prompt)).toBeVisible();
    await expect(player.getByText(guidance)).toBeVisible();
    await player.getByRole("radio", { name: answer }).check();
    const state = await player.evaluate((element) => {
      element.endAttempt();
      return element.serialize();
    });
    if (!state) throw new Error("Missing completed attempt");
    expect(state.status).toBe("completed");
    expect(state.outcomes.SCORE).toBe(1);
    for (const [release, showFeedback] of [
      ["withheld", true],
      ["released", false],
      ["released", true],
    ] as const) {
      await player.evaluate(
        async (element, input) => {
          await element.loadXml(input.xml, {
            state: input.state,
            feedbackRelease: input.release,
            sessionControl: { showFeedback: input.showFeedback },
            sessionOptions: { randomSeed: input.replacement, presentationSeed: input.replacement },
          });
          element.restore(JSON.parse(JSON.stringify(input.state)));
        },
        { xml: routeXml, state, release, showFeedback, replacement },
      );
      await expect(player.getByText(prompt)).toBeVisible();
      await expect(player.locator(".qti3-template-block:visible")).toHaveCount(1);
      await expect(player.getByRole("radio", { name: answer })).toBeChecked();
      if (release === "withheld") {
        await expect(player.locator(".qti3-feedback-inline, .qti3-feedback-block")).toHaveCount(0);
        await expect(player.getByText("You reached the destination.")).toHaveCount(0);
      } else {
        await expect(player.getByText(guidance)).toBeVisible({ visible: !showFeedback });
        await expect(player.getByText("Route confirmed.")).toBeVisible({ visible: showFeedback });
        await expect(player.getByText("You reached the destination.")).toBeVisible({
          visible: showFeedback,
        });
      }
      expect(await player.evaluate((element) => element.serialize())).toMatchObject({
        outcomes: state.outcomes,
        templateValues: state.templateValues,
        builtInVariables: { numAttempts: 1 },
      });
    }
  });
}

const compoundXml = readFileSync(
  new URL("../fixtures/semantic-pilots/compound-adaptive.xml", import.meta.url),
  "utf8",
);

test("compound adaptive feedback follows the restored server turn and release policy", async ({
  page,
}) => {
  await page.goto("/");
  const player = page.locator("qti-assessment-item-player");
  async function present(
    turn: ReturnType<typeof processQtiAdaptiveItemTurn>,
    feedbackRelease: "released" | "withheld" = "released",
  ) {
    if (!turn.ok || !turn.candidateSafeXml || !turn.state)
      throw new Error(JSON.stringify(turn.diagnostics));
    await player.evaluate(
      async (element, input) => {
        await element.loadXml(input.xml, { feedbackRelease: input.release });
        element.restore(input.state);
      },
      { xml: turn.candidateSafeXml, state: turn.state, release: feedbackRelease },
    );
  }
  const initial = processQtiAdaptiveItemTurn({ itemXml: compoundXml });
  await present(initial);
  await expect(player.getByText("Try without a hint first.")).toBeVisible();
  await expect(player.getByText("You can still answer.")).toBeVisible();
  const wrong = processQtiAdaptiveItemTurn({
    itemXml: compoundXml,
    priorState: initial.state,
    trustedResponses: { ANSWER: "FOUR" },
  });
  await present(wrong);
  await expect(player.getByText("Try without a hint first.")).toHaveCount(0);
  await expect(player.getByText("Choose another number.")).toBeVisible();
  await expect(player.getByText("Count the factors.")).toHaveCount(0);
  const repeat = processQtiAdaptiveItemTurn({
    itemXml: compoundXml,
    priorState: wrong.state,
    trustedResponses: { ANSWER: "FOUR" },
  });
  await present(repeat);
  await expect(player.getByText("Count the factors.")).toBeVisible();
  await expect(player.getByText("Choose another number.")).toBeVisible();
  const solved = processQtiAdaptiveItemTurn({
    itemXml: compoundXml,
    priorState: repeat.state,
    trustedResponses: { ANSWER: "FIVE" },
  });
  await present(solved, "withheld");
  await expect(player.getByText("Correct answer.")).toHaveCount(0);
  await present(solved);
  await expect(player.getByText("Correct answer.")).toBeVisible();
  await expect(player.getByText("Full credit within two turns.")).toHaveCount(0);
  await expect(player.getByText("You can still answer.")).toHaveCount(0);
  await expect(player.getByText("Count the factors.")).toHaveCount(0);
  await expect(player.getByRole("radio", { name: "Five" })).toBeChecked();
  await expect(player.getByRole("radio", { name: "Five" })).toBeDisabled();
});

const generatedAdaptiveXml = readFileSync(
  new URL("../fixtures/semantic-pilots/generated-adaptive.xml", import.meta.url),
  "utf8",
);

for (const [seed, replacement, start, next, answer] of [
  ["route-1", "route-2", "5", "6", "7"],
  ["route-2", "route-1", "4", "5", "6"],
] as const) {
  test(`generated adaptive item starting at ${start} keeps its hint and grade after reload`, async ({
    page,
  }) => {
    await page.goto("/");
    const player = page.locator("qti-assessment-item-player");
    const field = player.getByLabel("Final number");
    const prompt = player.getByText(`Start at ${start} and count up twice.`);
    const hint = player.getByText(`The first step reaches ${next}.`);
    await player.evaluate(
      async (element, input) => {
        await element.loadXml(input.xml, { sessionOptions: { randomSeed: input.seed } });
      },
      { xml: generatedAdaptiveXml, seed },
    );
    await expect(prompt).toBeVisible();
    await field.fill(next);
    await player.evaluate((element) => element.endAttempt());
    await expect(player.getByText("One more step.")).toBeVisible();
    await player.getByRole("button", { name: "Request hint" }).click();
    await expect(hint).toBeVisible();

    async function reload(score: number, attempts: number) {
      const state = await player.evaluate((element) => element.serialize());
      if (!state) throw new Error("Missing generated attempt");
      expect(state).toMatchObject({
        outcomes: { SCORE: score, HELPED: true },
        builtInVariables: { numAttempts: attempts },
      });
      await page.reload();
      await player.evaluate(
        async (element, input) => {
          await element.loadXml(input.xml, {
            state: input.state,
            sessionOptions: { randomSeed: input.replacement },
          });
        },
        { xml: generatedAdaptiveXml, state, replacement },
      );
      await expect(prompt).toBeVisible();
    }
    await reload(1, 2);
    await expect(field).toHaveValue(next);
    await expect(hint).toBeVisible();
    await expect(player.getByText("One more step.")).toHaveCount(0);
    await expectNoAxeViolationsOnPlayer(page);
    await field.fill(answer);
    await player.evaluate((element) => element.endAttempt());
    await reload(2, 3);
    await expect(hint).toBeHidden();
    await expect(player.getByText("Both steps complete.")).toBeVisible();
    await expect(field).toHaveValue(answer);
    await expect(field).toBeDisabled();
  });
}

const adaptiveRoute = readFileSync(
  new URL("../fixtures/semantic-pilots/adaptive-route.xml", import.meta.url),
  "utf8",
);

for (const [randomSeed, key, prompt, hint] of [
  ["a", "SOUTH", "Find the valley.", "Go downhill."],
  ["b", "NORTH", "Find the ridge.", "Go uphill."],
] as const) {
  for (const [presentationSeed, replacement, first, second] of [
    ["a", "d", "SOUTH", "NORTH"],
    ["d", "a", "NORTH", "SOUTH"],
  ] as const) {
    test(`adaptive ${key} route restores ${first} first and releases both retry messages`, async ({
      page,
    }) => {
      const { document } = parseQtiXml(adaptiveRoute);
      if (!document) throw new Error("Missing route");
      expect(validateAssessmentItem(document).diagnostics).toEqual([]);
      const session = createItemSession(document, undefined, { randomSeed, presentationSeed });
      const labels = { NORTH: "North to the ridge", SOUTH: "South to the valley" };
      await page.goto("/");
      const player = page.locator("qti-assessment-item-player");
      let turn = processQtiAdaptiveItemTurn({
        itemXml: adaptiveRoute,
        priorState: session.serialize(),
      });
      async function load(release: "released" | "withheld" = "released") {
        expect(turn.diagnostics).toEqual([]);
        if (!turn.candidateSafeXml || !turn.state) throw new Error("Missing candidate view");
        await player.evaluate(
          async (element, input) => {
            await element.loadXml(input.xml, {
              feedbackRelease: input.release,
              sessionOptions: { presentationSeed: input.replacement },
            });
            element.restore(input.state);
          },
          { xml: turn.candidateSafeXml, state: turn.state, release, replacement },
        );
        await expect(player.getByText(prompt)).toBeVisible();
        const choices = player.getByRole("radio");
        await expect(choices.nth(0)).toHaveAccessibleName(`A. ${labels[first]}`);
        await expect(choices.nth(1)).toHaveAccessibleName(`B. ${labels[second]}`);
      }
      async function choose(path: keyof typeof labels) {
        await player.getByRole("radio", { name: labels[path] }).check();
        const response = await player.evaluate((element) => element.serialize()?.responses.PATH);
        expect(response).toBe(path);
        if (typeof response !== "string") throw new Error("Missing path");
        turn = processQtiAdaptiveItemTurn({
          itemXml: adaptiveRoute,
          priorState: JSON.parse(JSON.stringify(turn.state)),
          trustedResponses: { PATH: response },
        });
      }
      const wrong = key === "NORTH" ? "SOUTH" : "NORTH";
      const retry = player.getByText("Try another trail.");
      const guidance = player.getByText(hint);
      await load();
      await choose(wrong);
      expect(turn.score).toBe(0);
      expect(turn.candidateSafeXml).not.toContain(key === "NORTH" ? "Go downhill." : "Go uphill.");
      expect(turn.candidateSafeXml).not.toContain("Destination reached.");
      await load("withheld");
      await expect(retry).toHaveCount(0);
      await expect(guidance).toHaveCount(0);
      turn = processQtiAdaptiveItemTurn({
        itemXml: adaptiveRoute,
        priorState: JSON.parse(JSON.stringify(turn.state)),
      });
      expect(turn.state?.builtInVariables?.numAttempts).toBe(1);
      await load();
      await expect(player.getByRole("radio", { name: labels[wrong] })).toBeChecked();
      await expect(retry).toBeVisible();
      await expect(guidance).toBeVisible();
      await choose(key);
      expect(turn.score).toBe(1);
      expect(turn.state).toMatchObject({
        status: "completed",
        builtInVariables: { numAttempts: 2 },
      });
      await load();
      await expect(player.getByRole("radio", { name: labels[key] })).toBeChecked();
      await expect(retry).toHaveCount(0);
      await expect(guidance).toHaveCount(0);
      await expect(player.getByText("Destination reached.")).toBeVisible();
    });
  }
}
