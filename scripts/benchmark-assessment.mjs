import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  parseQtiTest,
  startQtiTest,
  submitQtiTestResponses,
  restoreQtiTestSession,
  snapshotQtiTestSession,
} from "../packages/core/dist/index.js";
import { largeAssessmentXml } from "../tests/fixtures/large-assessment.mjs";

const count = Number(process.argv[2] ?? 1000);
assert(
  Number.isSafeInteger(count) && count > 0 && count % 4 === 0,
  "Supply a positive multiple of four",
);
const xml = readFileSync(
  new URL("../tests/fixtures/semantic-pilots/grades-slider.xml", import.meta.url),
  "utf8",
);
const answers = [0.4, 0.5, 0.3, 0.1];
function unwrap(result) {
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
  return result.value;
}

function run(size) {
  const source = largeAssessmentXml(size);
  const items = new Map(
    Array.from({ length: size }, (_, i) => [
      `I${i}`,
      xml.replace('identifier="grades_slider"', `identifier="item_${i}"`),
    ]),
  );
  const host = { attemptId: "performance", items };
  const start = performance.now();
  const test = unwrap(parseQtiTest(source));
  let session = unwrap(startQtiTest(test));
  const ready = performance.now();
  for (let i = 0; i < size; i++) {
    const request = {
      attemptId: host.attemptId,
      itemRef: `I${i}`,
      responses: { RESPONSE: answers[i % 4] },
    };
    session = unwrap(submitQtiTestResponses(test, session, request, host)).session;
  }
  const graded = performance.now();
  const snapshot = JSON.stringify(snapshotQtiTestSession(session));
  const beforeReplay = performance.now();
  const restored = unwrap(restoreQtiTestSession(test, JSON.parse(snapshot)));
  const end = performance.now();
  assert.equal(session.status, "completed");
  assert.equal(session.submissions.length, size);
  assert.deepEqual(session.outcomes, { TOTAL: (size * 13) / 40, ENTRY: (size * 3) / 40 });
  assert.deepEqual(restored, session);
  return {
    parseMs: ready - start,
    gradeMs: graded - ready,
    replayMs: end - beforeReplay,
    snapshotBytes: Buffer.byteLength(snapshot),
  };
}

run(40);
global.gc();
const baseline = process.memoryUsage().heapUsed;
const samples = [];
for (let i = 0; i < 3; i++) {
  samples.push(run(count));
  global.gc();
}
const heapDelta = process.memoryUsage().heapUsed - baseline;
const median = (key) => samples.map((sample) => sample[key]).toSorted((a, b) => a - b)[1];
console.log(
  JSON.stringify(
    {
      node: process.version,
      items: count,
      parseMs: median("parseMs"),
      gradeMs: median("gradeMs"),
      itemsPerSecond: (count * 1000) / median("gradeMs"),
      replayMs: median("replayMs"),
      snapshotBytes: median("snapshotBytes"),
      peakRssMiB: process.resourceUsage().maxRSS / 1024,
      postGcHeapDeltaMiB: heapDelta / 2 ** 20,
    },
    null,
    2,
  ),
);
