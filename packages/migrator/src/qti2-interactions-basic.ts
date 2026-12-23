import { serializeQti2ContentChildren } from "./qti2-body.js";
import type {
  Qti3AuthoringItem,
  Qti3ChoiceMapping,
  Qti3GapMatchChoice,
  Qti3HottextChoice,
  Qti3InlineChoiceSlot,
  Qti3TextEntryResponse,
  Qti3TextEntryAnswer,
} from "@longsightgroup/qti3-writer";

import {
  bodyWithGapPlaceholders,
  bodyWithHottextPlaceholders,
  bodyWithInlineChoicePlaceholders,
  bodyWithTextEntryPlaceholders,
  interactionPresentation,
  interactionBodyTemplate,
  prompt,
  trusted,
} from "./qti2-body.js";
import { associableChoices, gapChoice, simpleChoices } from "./qti2-choices.js";
import { diagnostic } from "./diagnostics.js";
import {
  type Qti2Context,
  responseIdentifierFor,
  baseType,
  extendedTextFormat,
  responseCardinality,
} from "./qti2-context.js";
import { applyRepairPolicy, blockMigrationOnRepair } from "./repair-policy.js";
import {
  hasMapping,
  requireAnswerKey,
  orderedIdentifierValues,
  pairValues,
  responseValues,
} from "./qti2-response.js";
import { normalizeIdentifier } from "./text.js";
import { xmlBooleanAttribute } from "./xml-boolean.js";
import {
  attr,
  findDescendantByLocalName,
  findAllDescendantsByAnyLocalName,
  findAllDescendantsByLocalName,
  textOf,
  toNumber,
  type XmlElement,
} from "./xml.js";

function choiceMapping(declaration: XmlElement | undefined): Qti3ChoiceMapping | undefined {
  const mapping = findDescendantByLocalName(declaration, "mapping");
  if (!mapping) return undefined;
  return {
    defaultValue: toNumber(attr(mapping, "defaultValue") ?? "0") ?? NaN,
    lowerBound: toNumber(attr(mapping, "lowerBound")),
    upperBound: toNumber(attr(mapping, "upperBound")),
    entries: findAllDescendantsByLocalName(mapping, "mapentry").map((entry) => ({
      mapKey: attr(entry, "mapKey") ?? "",
      mappedValue: toNumber(attr(entry, "mappedValue")) ?? NaN,
    })),
  };
}

export function mapChoice(
  interaction: XmlElement,
  context: Qti2Context,
): Qti3AuthoringItem | undefined {
  const responseIdentifier = responseIdentifierFor(interaction);
  const declaration = context.responseDeclMap.get(responseIdentifier);
  const cardinality = (attr(declaration, "cardinality") ?? "").toLowerCase();
  const maxChoices = toNumber(attr(interaction, "maxChoices"));
  const choices = simpleChoices(interaction);
  const correctValues = orderedIdentifierValues(declaration);
  const presentation = interactionPresentation(interaction, context.body, "separate");
  if (cardinality === "ordered") {
    if (!requireAnswerKey(context, correctValues)) return undefined;
    return {
      interactionType: "order",
      identifier: context.identifier,
      title: context.title,
      ...presentation,
      responseIdentifier,
      choices,
      correctOrder: correctValues,
      shuffle: xmlBooleanAttribute(attr(interaction, "shuffle")),
      minChoices: toNumber(attr(interaction, "minChoices")),
      maxChoices,
    };
  }
  const choiceCardinality =
    cardinality === "multiple" || (maxChoices ?? 0) > 1 ? "multiple" : "single";
  const correctResponse = correctValues.filter((value) =>
    choices.some((choice) => choice.identifier === value),
  );
  if (!requireAnswerKey(context, correctResponse)) return undefined;
  const mapping = choiceMapping(declaration);
  return {
    interactionType: "choice",
    identifier: context.identifier,
    title: context.title,
    ...presentation,
    responseIdentifier,
    responseCardinality: choiceCardinality,
    choices,
    correctResponse,
    shuffle: xmlBooleanAttribute(attr(interaction, "shuffle")),
    minChoices: toNumber(attr(interaction, "minChoices")),
    maxChoices: choiceCardinality === "single" ? 1 : maxChoices,
    scoring: hasMapping(declaration) ? "map_response" : "match_correct",
    // A bounded point mapping already includes its scale. Unbounded unit weights
    // with MAXSCORE use the writer's scaling program. Fidelity checks verify both.
    choiceMapping:
      context.maximumScore === undefined || mapping?.upperBound === context.maximumScore
        ? mapping
        : undefined,
    maximumScore: context.maximumScore,
  };
}

export function mapOrder(
  interaction: XmlElement,
  context: Qti2Context,
): Qti3AuthoringItem | undefined {
  const responseIdentifier = responseIdentifierFor(interaction);
  const choices = simpleChoices(interaction);
  const correctOrder = orderedIdentifierValues(context.responseDeclMap.get(responseIdentifier));
  if (!requireAnswerKey(context, correctOrder)) return undefined;
  return {
    interactionType: "order",
    identifier: context.identifier,
    title: context.title,
    ...interactionPresentation(interaction, context.body, "separate"),
    responseIdentifier,
    choices,
    correctOrder,
    shuffle: xmlBooleanAttribute(attr(interaction, "shuffle")),
    minChoices: toNumber(attr(interaction, "minChoices")),
    maxChoices: toNumber(attr(interaction, "maxChoices")),
  };
}

function mappingScores(declaration: XmlElement | undefined) {
  return new Map(
    findAllDescendantsByLocalName(declaration, "mapentry").map((entry) => [
      attr(entry, "mapKey"),
      toNumber(attr(entry, "mappedValue")),
    ]),
  );
}

// The writer can attach weights to correct directed pairs. The fidelity gate
// rejects additional scored distractors, different bounds or altered programs.
function directedPairScoring(declaration: XmlElement | undefined) {
  const pairs = pairValues(declaration);
  if (!hasMapping(declaration))
    return { correctResponse: pairs, scoring: "match_correct" as const };
  const scores = mappingScores(declaration);
  return {
    correctResponse: pairs.map((pair) => ({
      ...pair,
      score: scores.get(`${pair.sourceIdentifier} ${pair.targetIdentifier}`),
    })),
    scoring: "map_response" as const,
  };
}

export function mapMatch(interaction: XmlElement, context: Qti2Context): Qti3AuthoringItem {
  const responseIdentifier = responseIdentifierFor(interaction);
  const sets = findAllDescendantsByLocalName(interaction, "simplematchset");
  return {
    interactionType: "match",
    identifier: context.identifier,
    title: context.title,
    ...interactionPresentation(interaction, context.body, "separate"),
    responseIdentifier,
    sources: associableChoices(sets[0], "SOURCE"),
    targets: associableChoices(sets[1], "TARGET"),
    ...directedPairScoring(context.responseDeclMap.get(responseIdentifier)),
    shuffle: xmlBooleanAttribute(attr(interaction, "shuffle")),
    minAssociations: toNumber(attr(interaction, "minAssociations")),
    maxAssociations: toNumber(attr(interaction, "maxAssociations")),
  };
}

export function mapAssociate(interaction: XmlElement, context: Qti2Context): Qti3AuthoringItem {
  const responseIdentifier = responseIdentifierFor(interaction);
  return {
    interactionType: "associate",
    identifier: context.identifier,
    title: context.title,
    ...interactionPresentation(interaction, context.body, "separate"),
    responseIdentifier,
    choices: associableChoices(interaction, "CHOICE"),
    correctResponse: pairValues(context.responseDeclMap.get(responseIdentifier)),
    shuffle: xmlBooleanAttribute(attr(interaction, "shuffle")),
    minAssociations: toNumber(attr(interaction, "minAssociations")),
    maxAssociations: toNumber(attr(interaction, "maxAssociations")),
    scoring: hasMapping(context.responseDeclMap.get(responseIdentifier))
      ? "map_response"
      : "match_correct",
  };
}

export function mapTextEntryItem(context: Qti2Context): Qti3AuthoringItem | undefined {
  const interactions = findAllDescendantsByLocalName(context.body, "textentryinteraction");
  const responses = interactions.map((entry, index): Qti3TextEntryResponse => {
    const responseIdentifier = responseIdentifierFor(entry, `RESPONSE_${index + 1}`);
    const declaration = context.responseDeclMap.get(responseIdentifier);
    if (
      attr(declaration, "cardinality") !== "single" ||
      !["string", "integer", "float"].includes(attr(declaration, "baseType") ?? "")
    ) {
      (context.blocked ??= []).push(
        diagnostic(
          "qti2_text_entry_response_type_unsupported",
          "error",
          "Text-entry migration requires a single string, integer, or float response declaration.",
          { path: context.path, sourceFormat: context.sourceFormat },
        ),
      );
    }
    return {
      responseIdentifier,
      baseType: baseType(attr(declaration, "baseType")),
      correctResponse: responseValues(declaration)[0],
      answers: textEntryAnswers(declaration, context),
    };
  });
  if (context.blocked) return undefined;
  return {
    interactionType: "textEntry",
    identifier: context.identifier,
    title: context.title,
    bodyHtml: bodyWithTextEntryPlaceholders(context.body, interactions, responseIdentifierFor),
    responses,
    maximumScore: context.maximumScore,
  };
}

export function mapExtendedText(interaction: XmlElement, context: Qti2Context): Qti3AuthoringItem {
  const responseIdentifier = responseIdentifierFor(interaction);
  const declaration = context.responseDeclMap.get(responseIdentifier);
  return {
    interactionType: "extendedText",
    identifier: context.identifier,
    title: context.title,
    ...interactionPresentation(interaction, context.body, "separate"),
    responseIdentifier,
    expectedLength: toNumber(attr(interaction, "expectedLength")),
    expectedLines: toNumber(attr(interaction, "expectedLines")),
    minStrings: toNumber(attr(interaction, "minStrings")),
    maxStrings: toNumber(attr(interaction, "maxStrings")),
    placeholderText: attr(interaction, "placeholderText") ?? undefined,
    patternMask: attr(interaction, "patternMask") ?? undefined,
    format: extendedTextFormat(attr(interaction, "format")),
    responseBaseType: baseType(attr(declaration, "baseType") ?? attr(declaration, "base-type")),
    responseCardinality: responseCardinality(attr(declaration, "cardinality")),
  };
}

export function mapInlineChoiceItem(context: Qti2Context): Qti3AuthoringItem {
  const interactions = findAllDescendantsByLocalName(context.body, "inlinechoiceinteraction");
  // Reconstruct only the writer's mapped program. The response fidelity check
  // still compares every mapping, outcome and processing rule before accepting it.
  const mapped = interactions.every((entry, index) =>
    hasMapping(context.responseDeclMap.get(responseIdentifierFor(entry, `RESPONSE_${index + 1}`))),
  );
  const slots = interactions.map((entry, index): Qti3InlineChoiceSlot => {
    const responseIdentifier = responseIdentifierFor(entry, `RESPONSE_${index + 1}`);
    const declaration = context.responseDeclMap.get(responseIdentifier);
    const correctResponse = responseValues(declaration)[0];
    const scores = mappingScores(declaration);
    return {
      responseIdentifier,
      shuffle: xmlBooleanAttribute(attr(entry, "shuffle")),
      required: xmlBooleanAttribute(attr(entry, "required")),
      options: findAllDescendantsByLocalName(entry, "inlinechoice").map((choice, choiceIndex) => ({
        identifier: normalizeIdentifier(attr(choice, "identifier"), `CHOICE_${choiceIndex + 1}`),
        contentHtml: trusted(serializeQti2ContentChildren(choice)),
        text: textOf(choice) || undefined,
        fixed: xmlBooleanAttribute(attr(choice, "fixed")),
        ...(mapped ? { score: scores.get(attr(choice, "identifier")) } : {}),
      })),
      correctResponse: correctResponse ? normalizeIdentifier(correctResponse) : undefined,
    };
  });
  return {
    interactionType: "inlineChoice",
    identifier: context.identifier,
    title: context.title,
    bodyHtml: bodyWithInlineChoicePlaceholders(context.body, interactions, responseIdentifierFor),
    slots,
    maximumScore: context.maximumScore,
    scoring: mapped ? "map_response" : "all_or_nothing",
  };
}

export function mapHottext(interaction: XmlElement, context: Qti2Context): Qti3AuthoringItem {
  const responseIdentifier = responseIdentifierFor(interaction);
  const cardinality = attr(context.responseDeclMap.get(responseIdentifier), "cardinality");
  const hottexts = findAllDescendantsByLocalName(interaction, "hottext");
  const choices = hottexts.map((hottext, index): Qti3HottextChoice => ({
    identifier: normalizeIdentifier(attr(hottext, "identifier"), `H${index + 1}`),
    contentHtml: trusted(serializeQti2ContentChildren(hottext)),
    text: textOf(hottext) || undefined,
  }));
  return {
    interactionType: "hottext",
    responseCardinality: cardinality === "multiple" ? "multiple" : "single",
    identifier: context.identifier,
    title: context.title,
    bodyHtml: bodyWithHottextPlaceholders(interaction, hottexts),
    itemBodyHtml: interactionBodyTemplate(context.body, interaction),
    promptHtml: prompt(interaction),
    responseIdentifier,
    choices,
    correctResponse: responseValues(context.responseDeclMap.get(responseIdentifier)).map((value) =>
      normalizeIdentifier(value),
    ),
    minChoices: toNumber(attr(interaction, "minChoices")),
    maxChoices: toNumber(attr(interaction, "maxChoices")),
  };
}

export function mapGapMatch(interaction: XmlElement, context: Qti2Context): Qti3AuthoringItem {
  const responseIdentifier = responseIdentifierFor(interaction);
  const choices: Qti3GapMatchChoice[] = findAllDescendantsByAnyLocalName(interaction, [
    "gaptext",
    "gapimg",
  ]).map((choice, index) => gapChoice(choice, index, context));
  const targets = findAllDescendantsByLocalName(interaction, "gap").map((gap, index) => ({
    identifier: normalizeIdentifier(attr(gap, "identifier"), `GAP_${index + 1}`),
  }));
  return {
    interactionType: "gapMatch",
    identifier: context.identifier,
    title: context.title,
    bodyHtml: bodyWithGapPlaceholders(interaction),
    itemBodyHtml: interactionBodyTemplate(context.body, interaction),
    promptHtml: prompt(interaction),
    responseIdentifier,
    choices,
    targets,
    ...directedPairScoring(context.responseDeclMap.get(responseIdentifier)),
    shuffle: xmlBooleanAttribute(attr(interaction, "shuffle")),
    minAssociations: toNumber(attr(interaction, "minAssociations")),
    // QTI 2.1 has per-choice limits but no interaction-wide limit. Omitting
    // this in QTI 3 would incorrectly cap a restored response at one pair.
    maxAssociations:
      toNumber(attr(interaction, "maxAssociations")) ??
      (context.sourceFormat === "qti21" ? 0 : undefined),
  };
}

function textEntryAnswers(
  declaration: XmlElement | undefined,
  context: Qti2Context,
): Qti3TextEntryAnswer[] {
  const correctValues = responseValues(declaration);
  const repair = applyRepairPolicy({
    needed: !correctValues.length,
    context,
    code: "qti2_text_entry_correct_response_missing",
    message: "QTI 2.x text entry interaction has no correct text value.",
    repairMessage:
      "QTI 2.x text entry response did not declare a correct value; using an empty answer.",
  });
  if (blockMigrationOnRepair(context, repair)) return [];
  if (!correctValues.length) return [{ value: "", score: 1, caseSensitive: false }];
  if (hasMapping(declaration)) {
    const answers: Qti3TextEntryAnswer[] = [];
    for (const entry of findAllDescendantsByLocalName(declaration, "mapentry")) {
      const value = attr(entry, "mapKey");
      const score = toNumber(attr(entry, "mappedValue"));
      const caseSensitive = attr(entry, "caseSensitive");
      if (
        value === null ||
        score === undefined ||
        (caseSensitive !== null && !["true", "false", "1", "0"].includes(caseSensitive))
      ) {
        (context.blocked ??= []).push(
          diagnostic(
            "qti2_text_entry_mapping_invalid",
            "error",
            "Text-entry mapping entries require a map key, finite score, and valid caseSensitive value.",
            { path: context.path, sourceFormat: context.sourceFormat },
          ),
        );
        continue;
      }
      answers.push({
        value,
        score,
        caseSensitive: caseSensitive === "true" || caseSensitive === "1",
      });
    }
    return answers;
  }
  return correctValues.map((value) => ({ value, score: 1, caseSensitive: true }));
}
