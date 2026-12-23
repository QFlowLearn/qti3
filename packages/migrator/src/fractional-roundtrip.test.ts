import { readFileSync } from "node:fs";
import {
  assertQtiAttemptStateV1,
  createItemSession,
  type QtiItemSession,
} from "@longsightgroup/qti3-core";
import { expect, it } from "vitest";
import { validQtiDocument } from "../../../tests/fixtures/valid-qti-document.js";
import { transcodeQti3Item } from "../../transcoder/src/index.js";
import { migrateQtiItemToQti3 } from "./index.js";

// QTI 2.1 §8.2 and QTI 3.0.1 ASI §7.22: the authored processing
// adds each non-null mapped response, including negative distractors.
const profiles = ["qti21-standard@1", "qti22-standard@1"] as const;
const xml = readFileSync(
  new URL("../../../tests/fixtures/semantic-pilots/fractional-dropdown.xml", import.meta.url),
  "utf8",
);

function snapshot(session: QtiItemSession) {
  const saved: unknown = JSON.parse(JSON.stringify(session.serialize()));
  assertQtiAttemptStateV1(saved);
  return saved;
}

function exportItem(profile: (typeof profiles)[number]) {
  const exported = transcodeQti3Item({ kind: "xml", xml }, { profile });
  if (!exported.ok) throw new Error(JSON.stringify(exported.diagnostics));
  return exported.xml;
}

const grades = [
  [null, null, 0],
  ["A", null, 0.1],
  ["B", null, -0.2],
  [null, "A", -0.1],
  [null, "B", 0.2],
  ["B", "A", -0.3],
  ["A", "A", 0],
  ["B", "B", 0],
  ["A", "B", 0.3],
] as const;

for (const profile of profiles) {
  it.each(grades)(
    `preserves fractional dropdown grades across ${profile} and saved attempts: %s + %s earns %s`,
    (first, second, expected) => {
      const original = validQtiDocument(xml);
      const migrated = migrateQtiItemToQti3(
        { kind: "xml", xml: exportItem(profile) },
        { repairPolicy: "none", unsupportedPolicy: "diagnostic" },
      );
      expect(migrated.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
      if (!migrated.xml) throw new Error("Missing round-tripped item");
      for (const document of [original, validQtiDocument(migrated.xml)]) {
        const session = createItemSession(document);
        expect(session.respond("FIRST", first)).toEqual([]);
        const saved = snapshot(session);
        for (const attempt of [session, createItemSession(document, saved)]) {
          expect(attempt.respond("SECOND", second)).toEqual([]);
          const result = attempt.score();
          expect(result.diagnostics).toEqual([]);
          expect(result.outcomes.SCORE).toBe(expected);
          const resumed = createItemSession(document, snapshot(attempt));
          expect(resumed.serialize().outcomes.SCORE).toBe(expected);
          expect(resumed.score().outcomes.SCORE).toBe(expected);
        }
      }
    },
  );
}

// Clamping the first penalty to zero would turn B+B from 0 into 0.2.
// A writer that cannot retain this lower bound must never emit an altered item.
it.each(profiles)("rejects a lost dropdown penalty bound in %s", (profile) => {
  const exported = exportItem(profile);
  const bounded = exported.replace(
    '<mapping defaultValue="0">',
    '<mapping defaultValue="0" lowerBound="0">',
  );
  expect(bounded).not.toBe(exported);
  for (const repairPolicy of ["none", "safe"] as const) {
    const migrated = migrateQtiItemToQti3(
      { kind: "xml", xml: bounded },
      { repairPolicy, unsupportedPolicy: "diagnostic" },
    );
    expect(migrated.xml).toBeUndefined();
    expect(migrated.authoringItem).toBeUndefined();
    expect(migrated.diagnostics).toContainEqual(
      expect.objectContaining({ code: "qti2_response_mapping_not_preserved", severity: "error" }),
    );
  }
});
