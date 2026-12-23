import type { QtiAttemptStateV1, QtiItemSession, QtiValue } from "@longsightgroup/qti3-core";

/** QTI 3 §7.19: suppressed non-adaptive review uses the original outcome defaults. */
export function feedbackPresentation(
  session: QtiItemSession,
  state: QtiAttemptStateV1,
  showFeedback: boolean | undefined,
  release: "withheld" | "released",
): {
  outcomeValue(identifier: string): QtiValue;
  modalOutcomes: Record<string, QtiValue> | undefined;
} {
  // Adaptive review retains final feedback (§7.19.3). Local processing can
  // leave partial outcomes on error, so fall back to the generated defaults.
  const suppress =
    !state.responseProcessingCompleted ||
    (state.status === "completed" && !session.item.adaptive && showFeedback === false);
  // The server strips processing and declaration defaults from adaptive XML.
  // Only the restored state carries its initial integrated guidance.
  const serverAdaptive = session.item.adaptive && !session.item.responseProcessing;
  return {
    outcomeValue: (identifier) =>
      suppress && !serverAdaptive
        ? session.initialOutcomeValue(identifier)
        : (state.outcomes[identifier] ?? null),
    modalOutcomes: release === "released" && !suppress ? state.outcomes : undefined,
  };
}
