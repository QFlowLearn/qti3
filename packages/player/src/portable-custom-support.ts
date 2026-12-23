import { isQtiPortableCustomStateValue, isQtiValue } from "@longsightgroup/qti3-core";
import type {
  QtiInteraction,
  QtiPortableCustomDefinition,
  QtiPortableCustomStateValue,
  QtiValue,
} from "@longsightgroup/qti3-core";

export function scalarString(value: QtiValue): string {
  if (value === null || Array.isArray(value) || typeof value === "object") return "";
  return String(value);
}

export function portableCustomDefinitionFromAttributes(
  interaction: QtiInteraction,
): QtiPortableCustomDefinition {
  return {
    responseIdentifier: interaction.responseIdentifier,
    customInteractionTypeIdentifier: interaction.attributes["custom-interaction-type-identifier"],
    module: interaction.attributes.module,
    interactionMarkup: [],
    templateVariables: [],
    contextVariables: [],
    stylesheets: [],
    dataAttributes: Object.fromEntries(
      Object.entries(interaction.attributes).filter(([name]) => name.startsWith("data-")),
    ),
    attributes: interaction.attributes,
    source: interaction.source,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

interface PortableCustomUpdate {
  value?: QtiValue;
  state?: QtiPortableCustomStateValue;
  validity?: { valid: boolean; message?: string | undefined };
}

// Validate the whole update before writing either half. Only explicit null clears a value.
export function parsePortableCustomEvent(event: Event): PortableCustomUpdate | undefined {
  if (!("detail" in event)) return undefined;
  const detail = event.detail;
  if (event.type === "qti3-portable-custom-state" && (!isRecord(detail) || !("state" in detail)))
    return undefined;
  if (event.type === "qti3-portable-custom-validity" && (!isRecord(detail) || !("valid" in detail)))
    return undefined;
  if (
    !isRecord(detail) ||
    !("value" in detail || "response" in detail || "state" in detail || "valid" in detail)
  ) {
    return isQtiValue(detail) ? { value: detail } : undefined;
  }
  const update: PortableCustomUpdate = {};
  if ("value" in detail || "response" in detail) {
    const value = "value" in detail ? detail.value : detail.response;
    if (!isQtiValue(value)) return undefined;
    update.value = value;
  }
  if ("state" in detail) {
    if (!isQtiPortableCustomStateValue(detail.state)) return undefined;
    update.state = detail.state;
  }
  if ("valid" in detail) {
    if (typeof detail.valid !== "boolean") return undefined;
    update.validity = {
      valid: detail.valid,
      message: typeof detail.message === "string" ? detail.message : undefined,
    };
  }
  return update;
}
