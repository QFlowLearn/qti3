import { isCatalogRequestDisabled } from "../catalog-request-state.js";

export function syncAttemptAvailability(
  root: ParentNode,
  options: { completed: boolean; status: string; host?: HTMLElement },
): void {
  if (options.host) {
    options.host.dataset.status = options.status;
  }

  const article = root.querySelector<HTMLElement>(".qti3-player");
  if (article) article.dataset.status = options.status;

  // Keep the reading order of the review in sync with its visual order.
  if (options.completed) {
    for (const selector of root.querySelectorAll<HTMLElement>(".qti3-match-selector")) {
      const group = selector.parentElement;
      const pairs = group?.querySelector(":scope > .qti3-pair-list");
      group?.querySelector(".qti3-match-undo")?.remove();
      group?.querySelector(".qti3-match-notice")?.remove();
      const progress = selector.querySelector<HTMLElement>(".qti3-match-progress");
      if (progress?.dataset.current) {
        progress.textContent = progress.dataset.current;
        delete progress.dataset.current;
      }
      if (pairs && progress) selector.before(progress, pairs);
      group?.querySelector(".qti3-match-announcement")?.replaceChildren();
      selector.querySelector(".qti3-match-shared-change")?.remove();
      selector.querySelector(".qti3-match-preview")?.remove();
      for (const cue of selector.querySelectorAll(".qti3-match-cue")) {
        const button = cue.closest("button");
        if (button?.dataset.matchName) {
          button.setAttribute("aria-label", button.dataset.matchName);
          delete button.dataset.matchName;
        }
        cue.remove();
      }
      for (const pending of selector.querySelectorAll("[data-pending]")) {
        pending.removeAttribute("data-pending");
        pending.removeAttribute("aria-description");
        pending.setAttribute("aria-pressed", String(pending.hasAttribute("data-paired")));
      }
    }
  }

  const catalogRequestsDisabled = isCatalogRequestDisabled(options.status, options.completed);
  for (const control of root.querySelectorAll<HTMLButtonElement>(".qti3-catalog-request")) {
    control.disabled = catalogRequestsDisabled;
  }

  for (const control of root.querySelectorAll<
    HTMLButtonElement | HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
  >(
    ".qti3-interaction button, .qti3-interaction input, .qti3-interaction select, .qti3-interaction textarea",
  )) {
    control.disabled = options.completed || control.dataset.responseDisabled === "true";
  }

  for (const element of root.querySelectorAll<HTMLElement>(
    ".qti3-interaction [tabindex]:not(button):not(input):not(select):not(textarea)",
  )) {
    if (options.completed) {
      element.dataset.previousTabIndex = element.getAttribute("tabindex") ?? "0";
      element.tabIndex = -1;
      element.setAttribute("aria-disabled", "true");
    } else {
      const previous = element.dataset.previousTabIndex;
      if (previous !== undefined) {
        element.tabIndex = Number(previous);
        delete element.dataset.previousTabIndex;
      }
      element.removeAttribute("aria-disabled");
    }
  }
}
