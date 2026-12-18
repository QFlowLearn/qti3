const VISUALLY_HIDDEN_FOCUSABLE_CLIP = `
  position: absolute;
  overflow: hidden;
  clip: rect(1px, 1px, 1px, 1px);
  clip-path: inset(50%);
  inline-size: 1px;
  block-size: 1px;
  width: 1px;
  height: 1px;
  min-inline-size: 0;
  min-block-size: 0;
  min-width: 0;
  min-height: 0;
  margin: -1px;
  padding: 0;
  border: 0;
  line-height: 1px;
  white-space: nowrap;
`;

const VISUALLY_HIDDEN_FOCUSABLE_OVERLAY = `
  position: absolute;
  inset: 0;
  inline-size: 100%;
  block-size: 100%;
  width: 100%;
  height: 100%;
  margin: 0;
  padding: 0;
  border: 0;
  background: transparent;
  color: transparent;
  opacity: 0;
  overflow: visible;
  line-height: inherit;
  white-space: inherit;
`;

export const CHOICE_HOTTEXT_PLAYER_STYLES = `
.qti3-choice-group {
  container-type: inline-size;
}

.qti3-choice-list {
  display: grid;
  gap: 0.625rem;
  inline-size: 100%;
  grid-template-columns: minmax(0, var(--qti3-choice-width, var(--qti3-measure)));
}

.qti3-choice-list[data-qti-orientation="horizontal"],
.qti3-choice-list[data-qti-stacking] {
  max-inline-size: 100%;
  grid-template-columns: repeat(var(--qti3-choice-columns), minmax(0, 1fr));
}

.qti3-choice-list[data-qti-orientation="vertical"][data-qti-stacking] {
  grid-auto-flow: column;
  grid-template-rows: repeat(var(--qti3-choice-rows), auto);
}

/* Collapse multi-column choice layouts when the choice group is narrower than ~544px. */
@container (inline-size < 34rem) {
  .qti3-choice-list[data-qti-orientation="horizontal"],
  .qti3-choice-list[data-qti-stacking] {
    grid-auto-flow: row;
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: none;
  }
}

.qti3-choice-option {
  --choice-accent: var(--qti3-choice-accent, var(--qti3-emphasis));
  position: relative;
  display: grid;
  grid-template-columns: auto auto minmax(0, 1fr);
  gap: var(--qti3-space);
  align-items: start;
  inline-size: 100%;
  box-sizing: border-box;
  min-block-size: 2.75rem;
  padding: 0.875rem 1rem;
  border: 1px solid var(--qti3-choice-border, var(--qti3-line));
  border-radius: var(--qti3-corner);
  background: var(--qti3-control-surface);
  color: var(--qti3-ink);
  line-height: 1.5;
  cursor: pointer;
}

@container (inline-size < 34rem) {
  .qti3-choice-option {
    gap: 0.5rem;
    padding: 0.75rem;
  }
}

.qti3-choice-option:where(:hover:has(input:enabled)) {
  background: var(--qti3-control-surface-hover);
  border-color: light-dark(#919ead, #a1afbf);
}

.qti3-choice-option:has(input:disabled) {
  cursor: default;
}

.qti3-choice.qti-labels-none .qti3-choice-option,
.qti3-choice.qti-input-control-hidden .qti3-choice-option {
  grid-template-columns: auto minmax(0, 1fr);
}

.qti3-choice.qti-input-control-hidden.qti-labels-none .qti3-choice-option {
  grid-template-columns: minmax(0, 1fr);
}

.qti3-choice.qti-input-control-hidden .qti3-choice-option input {
  ${VISUALLY_HIDDEN_FOCUSABLE_CLIP}
}

.qti3-choice.qti-input-control-hidden .qti3-choice-option:has(input:focus),
.qti3-choice-option:has(input:focus-visible) {
  outline: 3px solid var(--qti3-ring);
  outline-offset: 3px;
}

.qti3-player .qti3-choice-option input:focus-visible {
  outline: none;
}

.qti3-choice-option input {
  margin: 0;
  margin-block-start: 0.1875rem;
  min-block-size: 0;
  inline-size: 1.125rem;
  block-size: 1.125rem;
  accent-color: var(--choice-accent);
  cursor: inherit;
}

.qti3-choice-label {
  min-inline-size: 1.25rem;
  font-weight: 600;
}

@media (forced-colors: none) {
  .qti3-choice:not(.qti-selections-dark, .qti-unselected-hidden)
    .qti3-choice-option:not([data-selected="true"]) .qti3-choice-label {
    color: light-dark(#526174, #c2cdda);
  }
}

.qti3-choice.qti-writing-orientation-vertical-rl .qti3-choice-list,
.qti3-choice.qti-writing-orientation-vertical-lr .qti3-choice-list {
  writing-mode: vertical-rl;
  align-items: start;
}

.qti3-choice.qti-writing-orientation-vertical-lr .qti3-choice-list {
  writing-mode: vertical-lr;
}

.qti3-choice.qti-writing-orientation-vertical-rl .qti3-choice-label,
.qti3-choice.qti-writing-orientation-vertical-lr .qti3-choice-label {
  text-orientation: upright;
}

.qti3-choice-text {
  min-inline-size: 0;
  overflow-wrap: anywhere;
  text-wrap: pretty;
}

.qti3-choice-option[data-selected="true"] {
  background: var(--qti3-choice-selected-bg, var(--qti3-selection));
  border-color: var(--choice-accent);
  box-shadow: inset 0 0 0 1px var(--choice-accent);
}

.qti3-choice-option[data-selected="true"] .qti3-choice-label {
  color: var(--choice-accent);
}

@media (forced-colors: active) {
  .qti3-choice-option[data-selected="true"] {
    border-color: Highlight;
    background: Highlight;
    color: HighlightText;
  }

  .qti3-choice-option[data-selected="true"] .qti3-choice-label {
    color: inherit;
  }

  .qti3-choice-option:has(input:focus-visible) {
    outline-color: Highlight;
  }
}

.qti3-choice.qti-selections-light .qti3-choice-option:not([data-selected="true"]) {
  border-color: color-mix(in srgb, Highlight 35%, CanvasText);
  background: color-mix(in srgb, Highlight 12%, Canvas);
}

.qti3-choice.qti-selections-dark .qti3-choice-option:not([data-selected="true"]) {
  border-color: Highlight;
  background: color-mix(in srgb, Highlight 28%, Canvas);
  color: color-mix(in srgb, CanvasText 72%, Highlight);
  opacity: 0.86;
}

.qti3-choice.qti-unselected-hidden
  .qti3-choice-option:not([data-selected="true"]):not(:has(input:focus-visible)) {
  border-color: transparent;
  background: transparent;
  color: inherit;
  opacity: 0.68;
}

.qti3-hottext-group {
  max-inline-size: 58rem;
}

.qti3-hottext-passage {
  margin-block: 0;
  font-size: 1.05rem;
  line-height: 1.75;
}

.qti3-hottext-token {
  display: inline;
  margin-inline: 0.1rem;
  padding: 0.12rem 0.28rem;
  border: 1px solid CanvasText;
  border-radius: 0.2rem;
  background: var(--qti3-control-surface);
  color: LinkText;
  font: inherit;
  text-decoration: underline;
  text-decoration-thickness: 0.08em;
  text-underline-offset: 0.16em;
  cursor: pointer;
}

.qti3-hottext-token[data-selected="true"] {
  background: var(--qti3-selection);
  color: var(--qti3-selection-text);
  border-color: var(--qti3-emphasis);
  text-decoration-color: var(--qti3-emphasis);
}

.qti3-hottext-inline-control {
  position: relative;
  display: inline;
}

.qti3-hottext.qti-input-control-hidden .qti3-hottext-visible-text {
  pointer-events: none;
}

.qti3-hottext.qti-input-control-hidden .qti3-hottext-token {
  ${VISUALLY_HIDDEN_FOCUSABLE_OVERLAY}
}

.qti3-hottext.qti-input-control-hidden .qti3-hottext-token:focus + .qti3-hottext-visible-text {
  outline: 3px solid var(--qti3-ring);
  outline-offset: 2px;
}

.qti3-hottext.qti-input-control-hidden
  .qti3-hottext-token[data-selected="true"]
  + .qti3-hottext-visible-text {
  background: var(--qti3-selection);
  color: var(--qti3-selection-text);
  border-color: var(--qti3-emphasis);
}

.qti3-hottext.qti-input-control-hidden.qti-unselected-hidden
  .qti3-hottext-token:not([data-selected="true"]):not(:focus):not(:focus-visible)
  + .qti3-hottext-visible-text {
  color: inherit;
  background: transparent;
  text-decoration-color: transparent;
}

.qti3-hottext.qti-input-control-hidden.qti-unselected-hidden
  .qti3-hottext-token:not([data-selected="true"]):focus
  + .qti3-hottext-visible-text,
.qti3-hottext.qti-input-control-hidden.qti-unselected-hidden
  .qti3-hottext-token:not([data-selected="true"]):focus-visible
  + .qti3-hottext-visible-text {
  text-decoration: underline;
  text-decoration-thickness: 0.08em;
  text-underline-offset: 0.16em;
}

.qti3-hottext.qti-unselected-hidden
  .qti3-hottext-token:not([data-selected="true"]):not(:focus):not(:focus-visible) {
  border-color: transparent;
  background: transparent;
  color: inherit;
  text-decoration-color: transparent;
}

@media (forced-colors: active) {
  .qti3-choice.qti-selections-light .qti3-choice-option:not([data-selected="true"]),
  .qti3-choice.qti-selections-dark .qti3-choice-option:not([data-selected="true"]),
  .qti3-choice.qti-unselected-hidden
    .qti3-choice-option:not([data-selected="true"]):not(:has(input:focus-visible)),
  .qti3-hottext.qti-input-control-hidden .qti3-hottext-token,
  .qti3-hottext.qti-unselected-hidden
    .qti3-hottext-token:not([data-selected="true"]):not(:focus):not(:focus-visible) {
    border-color: CanvasText;
    background: var(--qti3-control-surface);
  }

  .qti3-choice.qti-selections-light .qti3-choice-option:not([data-selected="true"]),
  .qti3-choice.qti-selections-dark .qti3-choice-option:not([data-selected="true"]),
  .qti3-choice.qti-unselected-hidden
    .qti3-choice-option:not([data-selected="true"]):not(:has(input:focus-visible)) {
    color: CanvasText;
  }

  .qti3-hottext.qti-input-control-hidden .qti3-hottext-token,
  .qti3-hottext.qti-unselected-hidden
    .qti3-hottext-token:not([data-selected="true"]):not(:focus):not(:focus-visible) {
    color: LinkText;
    text-decoration-color: LinkText;
  }

  .qti3-choice-option[data-selected="true"],
  .qti3-hottext-token[data-selected="true"] {
    background: Highlight;
    color: HighlightText;
  }

  .qti3-hottext-token[data-selected="true"] {
    text-decoration-color: HighlightText;
  }

  .qti3-hottext.qti-input-control-hidden .qti3-hottext-token {
    position: static;
    display: inline;
    inset: auto;
    overflow: visible;
    clip: auto;
    clip-path: none;
    inline-size: auto;
    block-size: auto;
    width: auto;
    height: auto;
    min-inline-size: 0;
    min-block-size: 0;
    min-width: 0;
    min-height: 0;
    margin-inline: 0.1rem;
    margin-block: 0;
    padding: 0.12rem 0.28rem;
    border: 1px solid CanvasText;
    opacity: 1;
    line-height: normal;
    white-space: normal;
  }

  .qti3-hottext.qti-input-control-hidden .qti3-hottext-visible-text {
    display: none;
  }
}
`.trim();
