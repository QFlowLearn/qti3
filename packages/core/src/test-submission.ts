import { itemHasExternalScore } from "./item-scoring-expectation.js";
import type { QtiSessionEnvironment } from "./session-builtins.js";
import type { QtiTestItemAttempt } from "./test-checkpoint.js";
import { testFailure, type QtiExecutableTest, type QtiTestResult } from "./test-model.js";
import { submitQtiTestAnswer, type QtiTestSession } from "./test-session.js";
import { parseTrustedItemDocument, runTrustedItemSession } from "./trusted-item-session.js";
import { isPlainRecord } from "./value-format.js";

/** Server-owned inputs. Resolve these from the authenticated attempt, never from the request. */
export interface QtiTestScoringContext {
  readonly attemptId: string;
  /** Original item XML keyed by assessment item reference. */
  readonly items: ReadonlyMap<string, string>;
  readonly sessionEnvironment?: QtiSessionEnvironment;
}

/** Grade one static item and advance a trusted linear session only on success. */
export function submitQtiTestResponses(
  test: QtiExecutableTest,
  session: QtiTestSession,
  request: unknown,
  host: QtiTestScoringContext,
): QtiTestResult<{ readonly session: QtiTestSession; readonly completed: QtiTestItemAttempt }> {
  if (session.testIdentifier !== test.identifier)
    return testFailure("session.test", "Session belongs to another test.");
  if (
    !isPlainRecord(request) ||
    !isPlainRecord(request.responses) ||
    Object.keys(request).some((key) => !["attemptId", "itemRef", "responses"].includes(key))
  )
    return testFailure(
      "submission.format",
      "Submit only the attempt ID, item reference and response record.",
    );
  if (!host.attemptId.trim() || request.attemptId !== host.attemptId)
    return testFailure("submission.attempt", "The submission belongs to a different attempt.");
  if (session.status !== "active" || request.itemRef !== session.currentItemRef)
    return testFailure("session.frontier", "Only the current unanswered item can be submitted.");
  const itemRef = session.currentItemRef;
  const itemXml = host.items.get(itemRef);
  if (!itemXml) return testFailure("submission.document", "The pinned item XML is missing.");
  const parsed = parseTrustedItemDocument(itemXml);
  if (!parsed.ok) return testFailure("submission.document", "The pinned item XML is invalid.");
  const item = parsed.parsed.document.item;
  if (
    item.adaptive ||
    item.templateProcessing ||
    !item.responseProcessing ||
    itemHasExternalScore(item) ||
    item.interactions.some((i) => i.type === "endAttempt")
  )
    return testFailure(
      "submission.unsupported",
      "This submission requires a static, automatically scored item.",
    );

  // A missing field may be a truncated submission. Explicit null represents a blank.
  const responses = request.responses;
  const identifiers = new Set(item.interactions.map((i) => i.responseIdentifier));
  if (
    !identifiers.size ||
    identifiers.has(undefined) ||
    Object.keys(responses).length !== identifiers.size ||
    Object.keys(responses).some((key) => !identifiers.has(key))
  )
    return testFailure(
      "submission.responses",
      "Supply exactly one value for each response interaction.",
    );

  const grade = runTrustedItemSession({
    itemXml,
    parsedItem: parsed.parsed,
    diagnosticPrefix: "serverScoring",
    submission: { trustedResponses: responses },
    submissionValidation: "strict",
    sessionEnvironment: host.sessionEnvironment,
    attemptStatus: "completed",
    scoring: "always",
    requireNumericScore: true,
  });
  // Failed validation and processing may contain private values or partial outcomes.
  if (!grade.ok || grade.score === null || grade.state.outcomes.SCORE !== grade.score)
    return testFailure("submission.invalid", "The item could not be graded from these responses.");
  const advanced = submitQtiTestAnswer(test, session, { itemRef, score: grade.score });
  if (!advanced.ok) return advanced;
  return {
    ok: true,
    value: {
      session: advanced.value,
      completed: { attemptId: host.attemptId, itemRef, state: grade.state },
    },
  };
}
