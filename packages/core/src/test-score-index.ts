import { decimal, decimalUnits, type Decimal } from "./processing-decimal.js";
import type { QtiExecutableTest } from "./test-model.js";
import type { QtiTestSubmission } from "./test-processing.js";

type History = readonly QtiTestSubmission[];
export type TestTotals = ReadonlyMap<string | undefined, Decimal | null>;

interface TestIndex {
  positions: ReadonlyMap<string, { sectionIndex: number; itemIndex: number }>;
  initial: TestTotals;
  categories: ReadonlyMap<string, readonly string[]>;
  totals: WeakMap<History, TestTotals>;
}

// Validation freezes the definition. Tests with the same identifier can still
// have different revisions, so share indexes only by definition identity.
const indexes = new WeakMap<QtiExecutableTest, TestIndex>();

export function testIndex(test: QtiExecutableTest): TestIndex {
  const cached = indexes.get(test);
  if (cached) return cached;
  const positions = new Map<string, { sectionIndex: number; itemIndex: number }>();
  // Only store totals used by simple assignments, never every authored category.
  const initial = new Map<string | undefined, Decimal | null>();
  for (const { expression } of test.outcomeProcessing) {
    if (expression.type !== "sum" || expression.expressions.length !== 1) continue;
    const child = expression.expressions[0];
    if (child?.type === "testVariables") initial.set(child.includeCategory, null);
  }
  const categories = new Map<string, readonly string[]>();
  for (const [index, section] of test.sections.entries()) {
    for (const [itemIndex, item] of section.items.entries()) {
      positions.set(item.identifier, { sectionIndex: index, itemIndex });
      categories.set(item.identifier, [...new Set(item.categories)]);
    }
  }
  const result: TestIndex = { positions, initial, categories, totals: new WeakMap() };
  indexes.set(test, result);
  return result;
}

function accumulate(
  totals: Map<string | undefined, Decimal | null>,
  index: TestIndex,
  submission: QtiTestSubmission,
) {
  if (!totals.size) return;
  const term = decimal(submission.score);
  // The unfiltered total uses undefined. Each tracked key starts at QTI NULL, distinct from zero.
  for (const key of [undefined, ...(index.categories.get(submission.itemRef) ?? [])]) {
    const prior = totals.get(key);
    if (prior === undefined) continue;
    if (prior === null) totals.set(key, term);
    else {
      const exponent = Math.min(prior.exponent, term.exponent);
      const coefficient = decimalUnits(prior, exponent) + decimalUnits(term, exponent);
      totals.set(key, { coefficient, exponent });
    }
  }
}

/** Keep no links to earlier sessions. A copied history has no cached totals. */
export function appendTestScore(
  index: TestIndex,
  history: History,
  submission: QtiTestSubmission,
): History | undefined {
  const previous = index.totals.get(history);
  if (!previous && history.some((entry) => !Number.isFinite(entry.score))) return undefined;
  const totals = new Map(previous ?? index.initial);
  const entries = previous
    ? [...history]
    : history.map((entry) => {
        accumulate(totals, index, entry);
        return Object.freeze({ ...entry });
      });
  const next = Object.freeze({ itemRef: submission.itemRef, score: submission.score });
  entries.push(next);
  accumulate(totals, index, next);
  index.totals.set(Object.freeze(entries), totals);
  return entries;
}
