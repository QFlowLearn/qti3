import { isQtiAttemptStateV1 } from "./attempt-state.js";
import { itemHasExternalScore } from "./item-scoring-expectation.js";
import { createItemSession } from "./session.js";
import { testFailure, type QtiExecutableTest, type QtiTestResult } from "./test-model.js";
import {
  restoreQtiTestSession,
  type QtiTestSession,
  type QtiTestSessionSnapshot,
} from "./test-session.js";
import type { QtiAttemptStateV1, QtiDocument } from "./types.js";
import { isPlainRecord } from "./value-format.js";

/** Stamp each item when saving it so a record from another attempt cannot be mixed in. */
export interface QtiTestItemAttempt {
  readonly attemptId: string;
  readonly itemRef: string;
  readonly state: QtiAttemptStateV1;
}

/** Full host save for linear tests with individual numeric SCORE submissions. */
export interface QtiTestCheckpointV1 {
  readonly schema: "qti3.test-checkpoint.v1";
  readonly attemptId: string;
  readonly revision: string;
  readonly test: QtiTestSessionSnapshot;
  readonly currentItemRef: string | null;
  readonly completed: readonly QtiTestItemAttempt[];
  readonly draft: QtiTestItemAttempt | null;
}

export interface QtiRecoveredTest {
  readonly session: QtiTestSession;
  readonly completed: readonly QtiTestItemAttempt[];
  readonly draft: QtiTestItemAttempt | null;
}

/** Reconcile saved records with the host's pinned documents. Does not authenticate or rescore answers. */
export function restoreQtiTestCheckpoint(
  test: QtiExecutableTest,
  input: unknown,
  expected: {
    readonly attemptId: string;
    readonly revision: string;
    readonly candidateIdentifier?: string;
    readonly items: ReadonlyMap<string, QtiDocument>;
  },
): QtiTestResult<QtiRecoveredTest> {
  if (typeof input === "string") {
    try {
      input = JSON.parse(input);
    } catch {
      return testFailure("checkpoint.json", "The saved assessment is not complete JSON.");
    }
  }
  if (
    !isPlainRecord(input) ||
    input.schema !== "qti3.test-checkpoint.v1" ||
    !Array.isArray(input.completed) ||
    !Object.hasOwn(input, "draft") ||
    Object.keys(input).some(
      (key) =>
        ![
          "schema",
          "attemptId",
          "revision",
          "test",
          "completed",
          "draft",
          "currentItemRef",
        ].includes(key),
    )
  )
    return testFailure("checkpoint.format", "Invalid assessment checkpoint.");
  if (!expected.attemptId.trim() || input.attemptId !== expected.attemptId)
    return testFailure(
      "checkpoint.attempt",
      "The saved assessment belongs to a different attempt.",
    );
  if (!expected.revision.trim() || input.revision !== expected.revision)
    return testFailure(
      "checkpoint.revision",
      "The saved assessment requires a different revision.",
    );

  const replay = restoreQtiTestSession(test, input.test);
  if (!replay.ok) return replay;
  const session = replay.value;
  const current = session.status === "active" ? session.currentItemRef : null;
  if (input.currentItemRef !== current || input.completed.length !== session.submissions.length)
    return testFailure(
      "checkpoint.history",
      "Saved progress does not match the submitted answers.",
    );

  function recover(
    raw: unknown,
    itemRef: string,
    score: number | null,
  ): QtiTestResult<QtiTestItemAttempt> {
    if (!isPlainRecord(raw) || raw.itemRef !== itemRef || raw.attemptId !== expected.attemptId)
      return testFailure(
        "checkpoint.item",
        "Saved item does not match the assessment attempt or route.",
      );
    const document = expected.items.get(itemRef);
    if (!document)
      return testFailure("checkpoint.document", "The pinned item document is missing.");
    const state = raw.state;
    if (!isQtiAttemptStateV1(state) || state.itemIdentifier !== document.item.identifier)
      return testFailure("checkpoint.state", "Invalid or mismatched saved item state.");
    const context = state.builtInVariables?.context;
    if (
      (context?.testIdentifier && context.testIdentifier !== test.identifier) ||
      (expected.candidateIdentifier !== undefined &&
        context?.candidateIdentifier !== expected.candidateIdentifier)
    )
      return testFailure("checkpoint.item", "The saved item belongs to another test or candidate.");
    if (
      score !== null &&
      (itemHasExternalScore(document.item) ||
        state.status !== "completed" ||
        !state.responseProcessingCompleted ||
        state.outcomes.SCORE !== score)
    )
      return testFailure(
        "checkpoint.submission",
        "A submitted item is incomplete or disagrees with its recorded score.",
      );
    if (score === null && state.status !== "suspended")
      return testFailure("checkpoint.draft", "The unfinished item must be suspended.");
    try {
      const restored = createItemSession(document, state).serialize();
      if (restored.status !== state.status)
        return testFailure("checkpoint.state", "The item cannot resume in its saved status.");
      return { ok: true, value: { attemptId: expected.attemptId, itemRef, state: restored } };
    } catch {
      return testFailure(
        "checkpoint.state",
        "The saved attempt is incompatible with the pinned item.",
      );
    }
  }

  const completed: QtiTestItemAttempt[] = [];
  for (const [index, submission] of session.submissions.entries()) {
    const result = recover(input.completed[index], submission.itemRef, submission.score);
    if (!result.ok) return result;
    completed.push(result.value);
  }
  let draft: QtiTestItemAttempt | null = null;
  if (input.draft !== null) {
    if (current === null)
      return testFailure("checkpoint.draft", "A completed assessment cannot contain a draft.");
    const result = recover(input.draft, current, null);
    if (!result.ok) return result;
    draft = result.value;
  }
  return { ok: true, value: { session, completed, draft } };
}
