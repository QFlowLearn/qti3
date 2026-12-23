import { decimal, decimalUnits } from "./processing-decimal.js";
import type { QtiBuiltInVariables, QtiDiagnostic, QtiSessionContext, QtiValue } from "./types.js";

export interface QtiSessionEnvironment {
  /** Host context, resolved before template processing. Unspecified fields are empty strings. */
  context?: Partial<QtiSessionContext> | undefined;
  /** Accumulated item-session seconds supplied by a scoring host. */
  duration?: number | undefined;
  /** Monotonic milliseconds supplied by a delivery host; suspension time is excluded. */
  now?: (() => number) | undefined;
}

// Align the clock readings and persisted seconds before subtraction. Repeated
// saves must not turn ten 100 ms intervals into 0.9999999999999999 seconds.
function advanceSeconds(seconds: number, previousMs: number, currentMs: number): number {
  const elapsed = decimal(seconds);
  elapsed.exponent += 3;
  const start = decimal(previousMs);
  const end = decimal(currentMs);
  const unit = Math.min(elapsed.exponent, start.exponent, end.exponent);
  const total = decimalUnits(elapsed, unit) + decimalUnits(end, unit) - decimalUnits(start, unit);
  return Number(`${total}e${unit - 3}`);
}

// Truncate only when processing reads duration. Multiplying 1.001 by 1000
// in binary first would drop a whole millisecond.
function truncateToMilliseconds(seconds: number): number {
  const { coefficient, exponent } = decimal(seconds);
  if (exponent >= -3) return seconds;
  return Number(coefficient / 10n ** BigInt(-3 - exponent)) / 1000;
}

export function createSessionBuiltIns(
  prior: QtiBuiltInVariables | undefined,
  options: QtiSessionEnvironment,
  report: (diagnostic: QtiDiagnostic) => void,
) {
  const state: QtiBuiltInVariables = {
    numAttempts: prior?.numAttempts ?? 0,
    attemptInProgress: prior?.attemptInProgress ?? false,
    duration: options.duration ?? prior?.duration ?? (options.now ? 0 : null),
    context: {
      candidateIdentifier:
        options.context?.candidateIdentifier ?? prior?.context.candidateIdentifier ?? "",
      testIdentifier: options.context?.testIdentifier ?? prior?.context.testIdentifier ?? "",
      environmentIdentifier:
        options.context?.environmentIdentifier ?? prior?.context.environmentIdentifier ?? "",
    },
  };
  let previousTime = options.now?.();
  let timingValid =
    state.duration === null || (Number.isFinite(state.duration) && state.duration >= 0);
  if (!timingValid) state.duration = null;

  function captureTime(active: boolean): void {
    if (!options.now) return;
    const current = options.now();
    if (
      !Number.isFinite(current) ||
      previousTime === undefined ||
      !Number.isFinite(previousTime) ||
      current < previousTime
    ) {
      timingValid = false;
      state.duration = null;
    } else if (active && state.duration !== null && current !== previousTime) {
      state.duration = advanceSeconds(state.duration, previousTime, current);
    }
    previousTime = current;
  }

  function duration(): QtiValue {
    if (state.duration !== null && timingValid) return truncateToMilliseconds(state.duration);
    report({
      code: timingValid ? "session.duration.unavailable" : "session.duration.invalid",
      severity: "error",
      message: timingValid
        ? "Reading duration requires host-supplied accumulated seconds or a monotonic clock."
        : "Duration requires finite non-negative seconds and a monotonic finite clock.",
    });
    return null;
  }

  return { state, captureTime, duration };
}

export function builtInVariableBaseType(
  identifier: string,
): "integer" | "float" | "identifier" | undefined {
  if (identifier === "numAttempts") return "integer";
  if (identifier === "duration") return "float";
  if (identifier === "completionStatus") return "identifier";
  return undefined;
}
