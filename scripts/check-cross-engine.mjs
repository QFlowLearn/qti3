import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium, firefox, webkit } from "@playwright/test";
import { exercise } from "../tests/engines/session.mjs";

const root = new URL("../", import.meta.url);
const cases = [];
function single(fixture, responses, expected) {
  cases.push({ fixture, seed: "route-1", steps: [{ responses, expected }] });
}
for (const [response, SCORE, EXACT, CONTAINS] of [
  ["ICE", 2, false, true],
  ["ice", 2, true, true],
  ["dry ICE", 1, false, true],
  ["ıce", 0, false, false],
  [null, 0, null, null],
])
  single("locale-grading", { RESPONSE: response }, { SCORE, EXACT, CONTAINS });
for (const [seed, correct, wrong, order] of [
  ["route-1", "SOUTH", "NORTH", ["NORTH", "SOUTH"]],
  ["route-2", "NORTH", "SOUTH", ["SOUTH", "NORTH"]],
]) {
  cases.push({
    fixture: "feedback-template",
    seed,
    order,
    steps: [
      { responses: { RESPONSE: wrong }, expected: { SCORE: 0, GUIDE: "WRONG" } },
      { responses: { RESPONSE: correct }, expected: { SCORE: 1, GUIDE: "RIGHT" } },
    ],
  });
}
for (const [seed, first, answer] of [
  ["route-1", 6, 7],
  ["route-2", 5, 6],
]) {
  cases.push({
    fixture: "generated-adaptive",
    seed,
    steps: [
      { responses: { ANSWER: first }, expected: { SCORE: 1, GUIDE: "PARTIAL" } },
      { hint: true, expected: { SCORE: 1, GUIDE: "HELP" } },
      {
        responses: { ANSWER: answer },
        expected: { SCORE: 2, GUIDE: "SOLVED", completionStatus: "completed" },
      },
    ],
  });
}
single("advanced-processing", { ESTIMATE: 0.35 }, { SCORE: 1, ERROR: 0.1, BAND: "CLOSE" });
single("advanced-processing", { ESTIMATE: 0.45 }, { SCORE: 1, ERROR: 0.1, BAND: "CLOSE" });
single(
  "graphic-boundaries",
  { RESPONSE: ["90 50", "91 50", "165 70"] },
  { SCORE: 6, TRIANGLE: true },
);
single("mixed-relations", { PAIRS: ["B Y"], SEQUENCE: ["B", "C", "A"] }, { SCORE: 2.7 });
// 95² + 168² = 193². Include the two neighboring image pixels.
for (const [point, SCORE, INSIDE] of [
  ["294 368", 1, true],
  ["295 368", 1, true],
  ["296 368", 0, false],
]) {
  single("circle-grading", { RESPONSE: point }, { SCORE, INSIDE });
}
single("grades-text", { RESPONSE: " salt " }, { SCORE: -0.25 });

const fixtures = {};
for (const { fixture } of cases) {
  fixtures[fixture] ??= await readFile(
    new URL(`tests/fixtures/semantic-pilots/${fixture}.xml`, root),
    "utf8",
  );
}
const input = { fixtures, cases };
const baseline = exercise(input);
function drafts(results) {
  return results.map(({ turns }) => turns.map((turn) => turn.draft));
}
function verify(engine, results) {
  assert.equal(results.length, cases.length, engine);
  for (const [index, { fixture, seed, steps, order }] of cases.entries()) {
    const label = `${engine} ${fixture} seed=${seed} case=${index + 1}`;
    const result = results[index];
    if (order)
      assert.deepEqual(
        result.initial.presentation.orders["0:choice:RESPONSE:choices"],
        order,
        label,
      );
    for (const [turn, { expected }] of steps.entries()) {
      const { outcomes } = result.turns[turn].scored;
      for (const [name, value] of Object.entries(expected)) {
        assert.equal(
          outcomes[name],
          value,
          `${label} turn=${turn + 1} ${name}: expected ${value}, got ${outcomes[name]}`,
        );
      }
    }
    if (results !== baseline) assert.deepEqual(result, baseline[index], label);
  }
  console.log(`${engine}: ${cases.length} cases passed`);
}

verify("Node", baseline);
const replay = { ...input, drafts: drafts(baseline) };
function compare(engine, { local, restored }) {
  verify(engine, local);
  verify(`Node → ${engine}`, restored);
  verify(`${engine} → Node`, exercise({ ...input, drafts: drafts(local) }));
}

const deno = spawnSync(
  "deno",
  ["run", "--no-config", "--no-prompt", "--cached-only", "tests/engines/deno.mjs"],
  {
    cwd: fileURLToPath(root),
    encoding: "utf8",
    input: JSON.stringify(replay),
  },
);
if (deno.error) throw deno.error;
if (deno.status !== 0) throw new Error(deno.stderr);
compare("Deno", JSON.parse(deno.stdout));

// Supply only the runner and built core modules, without starting a public server.
for (const engine of [chromium, firefox, webkit]) {
  const browser = await engine.launch();
  try {
    for (const locale of ["en-US", "tr-TR"]) {
      const page = await browser.newPage({ locale });
      await page.route("**/*", async (route) => {
        const { pathname } = new URL(route.request().url());
        if (pathname === "/")
          return route.fulfill({ contentType: "text/html", body: "<!doctype html>" });
        if (
          pathname !== "/tests/engines/session.mjs" &&
          !/^\/packages\/core\/dist\/[\w-]+\.js$/.test(pathname)
        )
          return route.abort();
        return route.fulfill({
          contentType: "text/javascript",
          path: fileURLToPath(new URL(pathname.slice(1), root)),
        });
      });
      await page.goto("http://qti.test/");
      assert.equal(await page.evaluate(() => navigator.language), locale, engine.name());
      const results = await page.evaluate(async (payload) => {
        const runner = await import("/tests/engines/session.mjs");
        return runner.runBoth(payload);
      }, replay);
      compare(`${engine.name()} ${locale}`, results);
      await page.close();
    }
  } finally {
    await browser.close();
  }
}
