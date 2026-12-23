import { describe, expect, it } from "vitest";
import { parsePortableCustomEvent, scalarString } from "./portable-custom-support.js";

describe("portable-custom-support", () => {
  it("stringifies scalar response values only", () => {
    expect(scalarString("A")).toBe("A");
    expect(scalarString(null)).toBe("");
    expect(scalarString(["A"])).toBe("");
  });

  it("parses portable custom response events", () => {
    const responseEvent = new CustomEvent("qti3-portable-custom-response", {
      detail: { value: "A" },
    });
    expect(parsePortableCustomEvent(responseEvent)?.value).toBe("A");

    const stateEvent = new CustomEvent("qti3-portable-custom-state", {
      detail: { state: { count: 2 } },
    });
    expect(parsePortableCustomEvent(stateEvent)?.state).toEqual({ count: 2 });

    const validityEvent = new CustomEvent("qti3-portable-custom-validity", {
      detail: { valid: false, message: "Invalid" },
    });
    expect(parsePortableCustomEvent(validityEvent)?.validity).toEqual({
      valid: false,
      message: "Invalid",
    });
  });

  it("validates portable custom state shapes", () => {
    const event = (state: unknown) =>
      new CustomEvent("qti3-portable-custom-state", { detail: { state } });
    const nested = { nested: ["a", 1, true, null] };
    expect(parsePortableCustomEvent(event(nested))).toEqual({ state: nested });
    expect(parsePortableCustomEvent(event(() => undefined))).toBeUndefined();
    expect(parsePortableCustomEvent(event(null))).toEqual({ state: null });
  });
});
