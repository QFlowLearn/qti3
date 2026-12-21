import type { QtiChoice, QtiInteraction, QtiValue } from "@longsightgroup/qti3-core";
import { missingChoicesMessage, responseGroup, valueToStrings } from "../interaction-support.js";
import type { PlayerMessageResolver } from "../player-message-resolver.js";
import {
  appendChoiceVisual,
  sourceChoices,
  targetChoices,
  tokenButton,
  tokenRegion,
} from "./shared.js";
import { associationMaximumResponses, choiceMatchMaximum } from "../response-limits.js";
import { matchRemoveButton } from "../controls/remove-button.js";
import { checkboxToggleIcon } from "../icons.js";
import { createQtiInteractionRegionMarkers } from "../player/interaction-regions.js";
import { matchNumber } from "./match-directed-pair-list.js";
import { createMatchDirectedPairSelection, parseDirectedPair } from "./match-directed-pairs.js";
import { createMatchDirectedPairState } from "./match-directed-pair-state.js";
import {
  appendSharedVocabularyChoicesLayout,
  interactionClassNames,
  sharedVocabularyChoicesLayout,
} from "./shared-vocabulary.js";

export function renderMatchResponse(
  interaction: QtiInteraction,
  update: (value: QtiValue) => void,
  currentValue: QtiValue,
  messages: PlayerMessageResolver,
): HTMLElement {
  const sources = sourceChoices(interaction);
  const targets = targetChoices(interaction);
  if (sources.length === 0 || targets.length === 0) {
    const group = responseGroup();
    group.append(missingChoicesMessage(interaction));
    return group;
  }

  const selectedPairs: string[] = valueToStrings(currentValue);
  if (interactionClassNames(interaction).includes("qti-match-tabular")) {
    return renderTabularMatchResponse(
      interaction,
      update,
      selectedPairs,
      messages,
      sources,
      targets,
    );
  }

  return renderTokenBankMatchResponse(
    interaction,
    update,
    selectedPairs,
    messages,
    sources,
    targets,
  );
}

function renderTokenBankMatchResponse(
  interaction: QtiInteraction,
  update: (value: QtiValue) => void,
  selectedPairs: string[],
  messages: PlayerMessageResolver,
  sources: QtiChoice[],
  targets: QtiChoice[],
): HTMLElement {
  const group = responseGroup();
  const regions = createQtiInteractionRegionMarkers(interaction);
  let selectedSource: QtiChoice | undefined;
  let selectedTarget: QtiChoice | undefined;
  let draggedSource: string | undefined;

  const selector = document.createElement("div");
  selector.className = "qti3-match-selector";
  const sharedVocabularyLayout = sharedVocabularyChoicesLayout(interaction);
  const sourceRegion = tokenRegion(messages.message("matchSourcesBank"));
  sourceRegion.classList.add("qti3-match-source-bank");
  const targetRegion = tokenRegion(messages.message("matchTargetsBank"));
  targetRegion.classList.add("qti3-match-target-bank");

  const progress = document.createElement("span");
  progress.className = "qti3-match-progress";
  progress.setAttribute("aria-live", "polite");
  progress.setAttribute("aria-atomic", "true");

  function bankHeading(region: HTMLElement, title: string, review: string) {
    const header = document.createElement("div");
    header.className = "qti3-match-heading";
    const heading = document.createElement("h4");
    heading.textContent = title;
    header.append(heading);
    if (region === sourceRegion) header.append(progress);
    const unmatched = document.createElement("h4");
    unmatched.className = "qti3-unmatched-heading";
    unmatched.textContent = review;
    region.append(header, unmatched);
  }
  bankHeading(
    sourceRegion,
    messages.message("matchSourcesBank"),
    messages.message("matchUnmatchedSources"),
  );
  bankHeading(
    targetRegion,
    messages.message("matchTargetsBank"),
    messages.message("matchUnusedTargets"),
  );

  // An association limit is a ceiling, not a required number of answers.
  const showSourceTotal =
    sources.every((choice) => choiceMatchMaximum(choice) === 1) &&
    (associationMaximumResponses(interaction) ?? Infinity) >= sources.length &&
    targets.reduce((sum, choice) => sum + (choiceMatchMaximum(choice) ?? Infinity), 0) >=
      sources.length;

  function progressLabel(count: number) {
    return showSourceTotal
      ? messages.message("matchProgress", { count, total: sources.length })
      : messages.message("associationsMade", { count });
  }

  const sourceLabels = new Map(sources.map((choice) => [choice.identifier, choice.text]));
  const targetLabels = new Map(targets.map((choice) => [choice.identifier, choice.text]));

  const notice = document.createElement("div");
  notice.className = "qti3-match-notice";
  const details = document.createElement("details");
  const summary = document.createElement("summary");
  const outcome = document.createElement("span");
  outcome.className = "qti3-match-outcome";
  const removed = document.createElement("ul");
  details.append(summary, removed);
  const announcement = document.createElement("span");
  announcement.className = "qti-visually-hidden qti3-match-announcement";
  announcement.setAttribute("role", "status");
  const undo = document.createElement("button");
  undo.className = "qti3-match-undo";
  undo.type = "button";
  undo.textContent = messages.message("matchUndo");
  undo.setAttribute("aria-keyshortcuts", "Control+Z Meta+Z");
  undo.title = `${undo.textContent} (Ctrl+Z / ⌘Z)`;
  undo.hidden = true;
  const feedback = document.createElement("div");
  feedback.append(details, outcome);
  notice.append(feedback);

  function describePair(pair: string) {
    const [source, target] = parseDirectedPair(pair);
    return messages.message("associationPairLabel", {
      source: sourceLabels.get(source) || source,
      target: targetLabels.get(target) || target,
    });
  }

  const preview = document.createElement("div");
  preview.className = "qti3-match-preview";
  preview.setAttribute("aria-hidden", "true");

  function showPreview(
    choice: QtiChoice,
    opposite: HTMLElement,
    numbers: number[],
    confirmed = false,
  ) {
    if (sharedVocabularyLayout) return;
    const label = document.createElement("span");
    if (choice.text) label.textContent = choice.text;
    else appendChoiceVisual(label, choice);
    preview.replaceChildren(label);
    preview.toggleAttribute("data-confirmed", confirmed);
    if (numbers.length) {
      const badges = document.createElement("span");
      badges.className = "qti3-match-numbers";
      badges.append(...numbers.map(matchNumber));
      preview.prepend(badges);
    }
    opposite.prepend(preview);
  }

  function changePreview(source: QtiChoice, target: QtiChoice) {
    const plan = pairs.previewPair(source, target);
    if (!plan.accepted) return undefined;
    const [index, other] = plan.displaced.map(pairs.numberFor).toSorted((a, b) => a - b);
    if (index === undefined) return undefined;
    if (other !== undefined) {
      const label = messages.message("matchReplaceBoth", { index, other: String(other) });
      // A reusable source can keep other matches even after losing this pair.
      for (const displacedPair of plan.displaced) {
        const [id] = parseDirectedPair(displacedPair);
        if (plan.nextPairs.some((pair) => parseDirectedPair(pair)[0] === id)) continue;
        const text = sourceLabels.get(id);
        if (text)
          return {
            label,
            result: showSourceTotal
              ? messages.message("matchRemaining", {
                  count: plan.nextPairs.length,
                  total: sources.length,
                })
              : messages.message("matchMergeResult", {
                  result: progressLabel(plan.nextPairs.length),
                }),
            preview: messages.message("matchDisplacedSource", {
              index: pairs.numberFor(displacedPair),
              source: text,
            }),
          };
      }
      return { label };
    }
    return {
      label: messages.message(
        plan.displaced[0] === pairs.pairFor(source, target)
          ? "matchRemovePair"
          : "matchReplacePair",
        { index },
      ),
    };
  }

  const sharedChange = document.createElement("div");
  sharedChange.className = "qti3-match-shared-change";

  const syncPressed = () => {
    sharedChange.remove();
    preview.remove();
    const matches = selectedPairs.map((pair) => {
      const [source, target] = parseDirectedPair(pair);
      return {
        source,
        target,
        pair,
        description: describePair(pair),
        number: pairs.numberFor(pair),
      };
    });
    function syncBank(region: HTMLElement, side: "source" | "target", pending?: QtiChoice) {
      const labels = side === "source" ? sourceLabels : targetLabels;
      const choices = side === "source" ? sources : targets;
      const dragged = draggedSource
        ? sources.find((choice) => choice.identifier === draggedSource)
        : undefined;
      for (const [i, button] of region
        .querySelectorAll<HTMLButtonElement>(".qti3-token")
        .entries()) {
        const identifier = button.dataset.choiceIdentifier ?? "";
        const related = matches
          .filter((match) => match[side] === identifier)
          .toSorted((a, b) => a.number - b.number);
        const active = identifier === pending?.identifier;

        button.toggleAttribute("data-pending", active);
        const description = related.map((match) => match.description);
        const choice = choices[i]!;
        const source = side === "source" ? choice : (dragged ?? selectedSource);
        const target = side === "target" ? choice : dragged ? undefined : selectedTarget;
        const change = source && target ? changePreview(source, target) : undefined;
        const cue = change?.label;
        button.querySelector(".qti3-match-cue")?.remove();
        if (cue) {
          const hint = document.createElement("span");
          hint.className = "qti3-match-cue";

          hint.textContent = cue;
          if (change.preview) {
            // Starting with an interpretation displaces the same observation for every merge.
            const shared = side === "source";
            if (!shared || sharedChange.parentElement !== region) {
              const container = shared ? sharedChange : hint;
              const result = document.createElement("strong");
              result.textContent =
                shared && showSourceTotal
                  ? messages.message("matchMergeResult", { result: change.result })
                  : change.result;
              const displaced = document.createElement("span");
              displaced.className = "qti3-match-displaced";
              displaced.textContent = change.preview;
              container.replaceChildren(result, " ", displaced);
              if (shared) region.prepend(sharedChange);
            }
          }
          button.querySelector(".qti3-match-label")!.append(hint);
        }
        if (active) description.unshift(messages.message("matchPending"));
        if (description.length) button.setAttribute("aria-description", description.join(" "));
        else button.removeAttribute("aria-description");
        const numbers = related.map((match) => match.number);
        if (active) showPreview(pending, side === "source" ? targetRegion : sourceRegion, numbers);
        const label = labels.get(identifier);
        if (label) {
          const name = [...numbers, label].join(" ");
          if (cue) button.dataset.matchName = name;
          else delete button.dataset.matchName;
          // Keep the visible choice and cue together at the start for voice control.
          const parts =
            side === "target" && change?.preview
              ? [name, change.result, change.preview, cue]
              : [name, cue];
          button.setAttribute("aria-label", parts.filter(Boolean).join(" "));
        }
        button.setAttribute("aria-pressed", String(numbers.length > 0 || active));
        button.toggleAttribute("data-paired", numbers.length > 0);
        button.querySelector(".qti3-match-numbers")?.remove();
        const row = button.parentElement!;
        row.querySelector(".qti3-match-actions")?.remove();
        if (!numbers.length) continue;
        const badges = document.createElement("span");
        badges.className = "qti3-match-numbers";
        badges.append(...numbers.map(matchNumber));
        button.prepend(badges);
        if ((selectedSource || selectedTarget) && !active) continue;
        const actions = document.createElement("span");
        actions.className = "qti3-match-actions";
        for (const match of related) {
          const remove = matchRemoveButton(match.number, messages, true);
          const counterpart =
            side === "source" ? targetLabels.get(match.target) : sourceLabels.get(match.source);
          if (counterpart) remove.setAttribute("aria-description", counterpart);
          if (related.length > 1) remove.prepend(matchNumber(match.number));
          remove.addEventListener("click", () => {
            button.focus();
            showUndo(pairs.removePair(match.pair), button);
          });
          actions.append(remove);
        }
        row.append(actions);
      }
    }
    const pending = selectedSource ?? selectedTarget;
    syncBank(sourceRegion, "source", selectedSource);
    syncBank(targetRegion, "target", selectedTarget);
    const current = progressLabel(selectedPairs.length);
    const text = selector.querySelector(".qti3-match-displaced")
      ? messages.message("matchCurrentProgress", { result: current })
      : current;
    if (text !== current) progress.dataset.current = current;
    else delete progress.dataset.current;
    if (progress.textContent !== text) progress.textContent = text;
    // Group descriptions are not consistently spoken on entry. Announce once per selection.
    announcement.textContent = pending
      ? [
          messages.message("matchPending"),
          pending.text,
          sharedChange.parentElement && sharedChange.textContent,
        ]
          .filter(Boolean)
          .join(" ")
      : "";
  };

  const clearSelection = () => {
    selectedSource = undefined;
    selectedTarget = undefined;
  };

  const pairs = createMatchDirectedPairSelection(
    interaction,
    update,
    selectedPairs,
    sources,
    targets,
    messages,
    messages.message("matchSelectedPairsList"),
    () => {
      undo.hidden = true;
      undo.remove();
      notice.remove();
      clearSelection();
      syncPressed();
    },
    (pair, index) => {
      showUndo(pairs.removePair(pair), index);
      undo.focus();
    },
  );

  // Keep the shortcut local to this item and leave native editing shortcuts alone.
  group.addEventListener("keydown", (event) => {
    if (
      event.defaultPrevented ||
      event.isComposing ||
      event.altKey ||
      event.shiftKey ||
      event.ctrlKey === event.metaKey ||
      event.key.toLowerCase() !== "z" ||
      !undo.isConnected ||
      undo.disabled ||
      !(event.target instanceof HTMLElement) ||
      !event.target.matches("button, summary") ||
      event.target.isContentEditable
    )
      return;
    event.preventDefault();
    undo.click();
  });

  let undoAnchor: HTMLButtonElement | number;
  undo.addEventListener("click", () => {
    const anchor = undoAnchor;
    const previous =
      typeof anchor === "number"
        ? anchor
        : {
            button: anchor,
            top: anchor.getBoundingClientRect().top,
            bank: preview.hasAttribute("data-confirmed") ? preview.parentElement : null,
          };
    pairs.undoChange();
    announcement.textContent = feedback.hidden
      ? messages.message("matchRemoved", { count: 1 })
      : messages.message("matchRestored");
    if (typeof previous === "number") {
      pairs.pairList.querySelectorAll<HTMLButtonElement>(".qti3-remove-button")[previous]?.focus();
      return;
    }
    const { button, bank, top } = previous;
    if (bank?.contains(button)) restorePartnerPreview(button, bank);
    restoreMatchFocus(button, top);
  });

  function restorePartnerPreview(button: HTMLButtonElement, bank: HTMLElement) {
    const isSource = bank === sourceRegion;
    const related = selectedPairs.filter(
      (pair) => parseDirectedPair(pair)[isSource ? 0 : 1] === button.dataset.choiceIdentifier,
    );
    // A reusable choice may have more than one partner. Never single one out.
    if (related.length !== 1) return;
    const pair = related[0]!;
    const id = parseDirectedPair(pair)[isSource ? 1 : 0];
    const partner = (isSource ? targets : sources).find((choice) => choice.identifier === id);
    if (partner) showPreview(partner, bank, [pairs.numberFor(pair)], true);
  }

  function stackedBanks() {
    return (
      !sharedVocabularyLayout &&
      sourceRegion.getBoundingClientRect().bottom <= targetRegion.getBoundingClientRect().top
    );
  }

  function togglePair(source: QtiChoice, target: QtiChoice, button: HTMLButtonElement) {
    const first =
      selectedSource === source && selectedTarget === target
        ? button.classList.contains("qti3-match-target")
          ? source
          : target
        : undefined;
    const previousTop =
      first && stackedBanks() && selector.querySelector(".qti3-match-displaced")
        ? button.getBoundingClientRect().top
        : undefined;
    const result = pairs.togglePair(source, target);
    if (!result.accepted) return;
    const pair = pairs.pairFor(source, target);
    const added = selectedPairs.includes(pair);
    if (added && first) {
      showPreview(
        first,
        first === source ? targetRegion : sourceRegion,
        [pairs.numberFor(pair)],
        true,
      );
    }
    const newPair = added
      ? messages.message("matchNewPair", {
          index: pairs.numberFor(pair),
          source: source.text || source.identifier,
          target: target.text || target.identifier,
        })
      : undefined;
    showUndo(result.displaced, button, newPair);
    if (added && previousTop !== undefined) {
      restoreMatchFocus(button, previousTop);
      if (notice.isConnected) notice.scrollIntoView({ block: "nearest" });
    } else if (added && first && stackedBanks()) button.scrollIntoView({ block: "nearest" });
  }

  function showUndo(changed: string[], anchor: HTMLButtonElement | number, newPair?: string) {
    if (!changed.length && newPair === undefined) return;
    undoAnchor = anchor;
    undo.hidden = false;
    feedback.hidden = !changed.length;
    if (newPair !== undefined && typeof anchor !== "number") {
      // Keep Undo in one place across columns, or beside the active bank on phones.
      const bank = stackedBanks() ? anchor.closest(".qti3-token-region")! : targetRegion;
      bank.querySelector(".qti3-match-heading")!.append(undo);
      undo.setAttribute("aria-description", newPair);
      if (!changed.length) {
        announcement.textContent = newPair;
        return;
      }
    } else {
      undo.removeAttribute("aria-description");
      notice.append(undo);
    }
    const key = newPair === undefined ? "matchRemoved" : "matchReplaced";
    const descriptions = changed.map(describePair);
    details.open = false;
    summary.textContent = messages.message(key, { count: descriptions.length });
    outcome.textContent = key === "matchReplaced" && changed.length > 1 ? progress.textContent : "";
    removed.replaceChildren(
      ...descriptions.map((description) => {
        const item = document.createElement("li");
        item.textContent = description;
        return item;
      }),
    );
    if (typeof anchor === "number") pairs.pairList.before(notice);
    else {
      // Keep the option stack intact when its end is in view. In long banks keep details local.
      const bank = anchor.closest(".qti3-token-region")!;
      if (bank === sourceRegion && outcome.textContent && stackedBanks() && preview.isConnected)
        preview.after(notice);
      else if (
        key === "matchReplaced" &&
        bank.getBoundingClientRect().bottom <= bank.ownerDocument.documentElement.clientHeight
      )
        bank.append(notice);
      else anchor.parentElement!.after(notice);
    }
    announcement.textContent =
      newPair === undefined
        ? [summary.textContent, ...descriptions].join(" ")
        : [newPair, summary.textContent].join(" ");
    notice.scrollIntoView({ block: "nearest" });
  }

  function showPending(event: MouseEvent, opposite: HTMLElement) {
    syncPressed();
    if (preview.isConnected && stackedBanks()) {
      opposite.scrollIntoView({ block: "nearest" });
      preview.scrollIntoView({ block: "nearest" });
    }
    if (!event.detail && (selectedSource || selectedTarget)) {
      opposite.querySelector<HTMLButtonElement>(".qti3-token:enabled")?.focus();
    }
  }

  selector.addEventListener("keydown", (event) => {
    if (
      event.defaultPrevented ||
      event.isComposing ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey
    )
      return;
    const button = event.target;
    if (
      !(button instanceof HTMLButtonElement) ||
      !button.matches(".qti3-match-option > .qti3-token")
    )
      return;
    // Holding Enter across the focus change must not commit a pair.
    if (event.key === "Enter" && event.repeat) event.preventDefault();
    if (event.key === "Escape") {
      const pending = selector.querySelector<HTMLButtonElement>("button[data-pending]");
      if (!pending) return;
      event.preventDefault();
      clearSelection();
      syncPressed();
      pending.focus();
      return;
    }
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    const choices = Array.from(
      button
        .closest(".qti3-token-region")!
        .querySelectorAll<HTMLButtonElement>(".qti3-token:enabled"),
    );
    event.preventDefault();
    choices[choices.indexOf(button) + (event.key === "ArrowDown" ? 1 : -1)]?.focus();
  });

  function appendOption(region: HTMLElement, button: HTMLButtonElement) {
    const row = document.createElement("div");
    row.className = "qti3-match-option";
    const label = document.createElement("span");
    label.className = "qti3-match-label";
    label.append(...button.childNodes);
    button.append(label);
    row.append(button);
    region.append(row);
  }

  for (const source of sources) {
    const button = tokenButton(source);
    regions.source(button, source);
    button.classList.add("qti3-match-source");
    button.draggable = true;
    button.addEventListener("dragstart", (event) => {
      draggedSource = source.identifier;
      event.dataTransfer?.setData("text/plain", source.identifier);
      event.dataTransfer?.setDragImage(button, 8, 8);
      syncPressed();
    });
    button.addEventListener("dragend", () => {
      draggedSource = undefined;
      syncPressed();
    });
    button.addEventListener("click", (event) => {
      selectedSource = selectedSource === source ? undefined : source;
      if (selectedSource && selectedTarget) togglePair(source, selectedTarget, button);
      else showPending(event, targetRegion);
    });
    button.addEventListener("keydown", (event) => {
      if (event.key !== "Delete" && event.key !== "Backspace") return;
      event.preventDefault();
      showUndo(pairs.removePairsForSource(source), button);
    });
    appendOption(sourceRegion, button);
  }

  for (const target of targets) {
    const button = tokenButton(target);
    regions.target(button, target.identifier);
    button.classList.add("qti3-match-target");
    button.addEventListener("dragover", (event) => {
      event.preventDefault();
      button.classList.add("qti3-drop-target");
    });
    button.addEventListener("dragleave", () => button.classList.remove("qti3-drop-target"));
    button.addEventListener("drop", (event) => {
      event.preventDefault();
      button.classList.remove("qti3-drop-target");
      const id = event.dataTransfer?.getData("text/plain") || draggedSource;
      const source = sources.find((choice) => choice.identifier === id);
      if (source) togglePair(source, target, button);
    });
    button.addEventListener("click", (event) => {
      selectedTarget = selectedTarget === target ? undefined : target;
      if (selectedSource && selectedTarget) togglePair(selectedSource, target, button);
      else showPending(event, sourceRegion);
    });
    button.addEventListener("keydown", (event) => {
      if (event.key !== "Delete" && event.key !== "Backspace") return;
      event.preventDefault();
      showUndo(pairs.removePairsForTarget(target), button);
    });
    appendOption(targetRegion, button);
  }

  appendSharedVocabularyChoicesLayout(selector, sourceRegion, targetRegion, sharedVocabularyLayout);
  syncPressed();
  pairs.renderPairs();
  group.append(selector, pairs.pairList, announcement);
  return group;
}

// Undo can resize the phone preview and rewrap earlier choices. Keep the
// original choice in place within the player host's own scrolling area.
function restoreMatchFocus(button: HTMLButtonElement, previousTop: number) {
  button.focus({ preventScroll: true });
  const delta = button.getBoundingClientRect().top - previousTop;
  if (delta) {
    const doc = button.ownerDocument;
    let scroller = button.parentElement;
    while (scroller && scroller !== doc.scrollingElement) {
      if (
        scroller.scrollHeight > scroller.clientHeight &&
        /^(auto|scroll|overlay)$/.test(getComputedStyle(scroller).overflowY)
      )
        break;
      scroller = scroller.parentElement;
    }
    (scroller ?? doc.scrollingElement)?.scrollBy({ top: delta, behavior: "instant" });
  }
  button.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
}

function renderTabularMatchResponse(
  interaction: QtiInteraction,
  update: (value: QtiValue) => void,
  selectedPairs: string[],
  messages: PlayerMessageResolver,
  sources: QtiChoice[],
  targets: QtiChoice[],
): HTMLElement {
  const group = responseGroup();
  const regions = createQtiInteractionRegionMarkers(interaction);
  const classNames = new Set(interactionClassNames(interaction));
  const headerHidden = classNames.has("qti-header-hidden");
  const firstColumnHeader = interaction.attributes["data-first-column-header"] ?? "";
  const tableId = stableDomId(interaction.responseIdentifier ?? "match");

  const summary = document.createElement("p");
  summary.className = "qti3-selection-summary";
  summary.setAttribute("aria-live", "polite");

  const table = document.createElement("table");
  table.className = "qti3-match-table";
  if (headerHidden) table.classList.add("qti-header-hidden");

  const syncPressed = () => {
    for (const button of table.querySelectorAll<HTMLButtonElement>(".qti3-match-table-cell")) {
      const sourceIdentifier = button.dataset.sourceIdentifier ?? "";
      const targetIdentifier = button.dataset.targetIdentifier ?? "";
      button.setAttribute(
        "aria-pressed",
        selectedPairs.includes(`${sourceIdentifier} ${targetIdentifier}`) ? "true" : "false",
      );
    }
  };

  const updateSummary = () => {
    summary.textContent =
      selectedPairs.length > 0
        ? messages.message("associationsMade", { count: selectedPairs.length })
        : messages.message("noAssociationsMade");
  };

  const pairs = createMatchDirectedPairState({
    interaction,
    update,
    selectedPairs,
    validationHost: group,
    onChanged: () => {
      syncPressed();
      updateSummary();
    },
  });

  if (!headerHidden) {
    const thead = document.createElement("thead");
    const headerRow = document.createElement("tr");
    const corner = document.createElement("th");
    corner.scope = "col";
    corner.textContent = firstColumnHeader;
    headerRow.append(corner);
    targets.forEach((target, index) => {
      const header = document.createElement("th");
      header.scope = "col";
      header.id = `${tableId}-target-${index}`;
      header.setAttribute("aria-label", target.text);
      appendChoiceVisual(header, target);
      headerRow.append(header);
    });
    thead.append(headerRow);
    table.append(thead);
  }

  const tbody = document.createElement("tbody");
  sources.forEach((source, sourceIndex) => {
    const row = document.createElement("tr");
    const rowHeader = document.createElement("th");
    rowHeader.scope = "row";
    rowHeader.id = `${tableId}-source-${sourceIndex}`;
    rowHeader.setAttribute("aria-label", source.text);
    appendChoiceVisual(rowHeader, source);
    row.append(rowHeader);

    targets.forEach((target, targetIndex) => {
      const cell = document.createElement("td");
      cell.setAttribute(
        "headers",
        headerHidden ? rowHeader.id : `${rowHeader.id} ${tableId}-target-${targetIndex}`,
      );
      const button = document.createElement("button");
      button.type = "button";
      button.className = "qti3-token qti3-match-table-cell";
      button.dataset.sourceIdentifier = source.identifier;
      button.dataset.targetIdentifier = target.identifier;
      regions.control(button);
      button.setAttribute(
        "aria-label",
        messages.message("associationPairLabel", {
          source: source.text,
          target: target.text,
        }),
      );
      button.append(checkboxToggleIcon());
      button.addEventListener("click", () => {
        pairs.togglePair(source, target);
      });
      button.addEventListener("keydown", (event) => {
        if (event.key !== "Delete" && event.key !== "Backspace") return;
        event.preventDefault();
        pairs.removePair(pairs.pairFor(source, target));
      });
      cell.append(button);
      row.append(cell);
    });
    tbody.append(row);
  });
  table.append(tbody);

  syncPressed();
  updateSummary();
  group.append(summary, table);
  return group;
}

function stableDomId(value: string): string {
  return `qti3-match-${value.replace(/[^A-Za-z0-9_-]/g, "-")}`;
}
