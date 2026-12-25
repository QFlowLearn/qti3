import { isPlainRecord } from "./value-format.js";

/** One named response variable in record or array wire form. */
export interface QtiNamedResponseInput {
  identifier: string;
  value: unknown;
}

export type QtiNamedResponsesInput =
  | Record<string, unknown>
  | readonly QtiNamedResponseInput[]
  | undefined;

/** Reject ambiguous wire payloads before applying any part of the submission. */
export function parseNamedResponseInputs(input: unknown):
  | { ok: true; entries: QtiNamedResponseInput[] }
  | {
      ok: false;
      code:
        | "response.value.invalid"
        | "response.identifier.required"
        | "response.identifier.duplicate";
      message: string;
    } {
  if (!Array.isArray(input) && !isPlainRecord(input))
    return {
      ok: false,
      code: "response.value.invalid",
      message: "Responses must be a record or a list of named values.",
    };
  const raw: readonly unknown[] = Array.isArray(input)
    ? input
    : Object.entries(input).map(([identifier, value]) => ({ identifier, value }));
  const entries: QtiNamedResponseInput[] = [];
  const seen = new Set<string>();
  for (const entry of raw) {
    if (!isPlainRecord(entry) || typeof entry.identifier !== "string" || !entry.identifier.trim()) {
      return {
        ok: false,
        code: "response.identifier.required",
        message: "Response identifiers must be non-empty strings.",
      };
    }
    const identifier = entry.identifier.trim();
    if (seen.has(identifier))
      return {
        ok: false,
        code: "response.identifier.duplicate",
        message: "Each response identifier may occur only once.",
      };
    seen.add(identifier);
    entries.push({ identifier, value: entry.value });
  }
  return { ok: true, entries };
}
