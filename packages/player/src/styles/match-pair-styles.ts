export const MATCH_PAIR_PLAYER_STYLES = `
.qti3-pair-selector {
  display: grid;
  gap: var(--qti3-space);
  grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr));
  align-items: start;
}

.qti3-match-selector {
  container-type: inline-size;
  display: grid;
  gap: 1.5rem;
  inline-size: 100%;
  max-inline-size: 72rem;
  box-sizing: border-box;
}

.qti3-match-selector:not(.qti3-choices-layout) {
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 18rem), 1fr));
  gap: 1rem;
}

.qti3-match-source-bank,
.qti3-match-target-bank {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  align-content: start;
}

.qti3-token.qti3-match-source,
.qti3-token.qti3-match-target {
  justify-content: flex-start;
  text-align: start;
  min-inline-size: 0;
  min-block-size: 2.75rem;
  padding: var(--qti3-match-padding, 0.8125em) 0.75rem;
  white-space: normal;
  overflow-wrap: anywhere;
  box-sizing: border-box;
}

.qti3-match-option {
  display: flex;
  align-items: stretch;
  min-inline-size: 0;
}

.qti3-match-actions,
[data-status="completed"] .qti3-match-notice,
[data-status="completed"] .qti3-match-option:has([data-paired]) {
  display: none;
}

.qti3-match-notice {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  background: var(--qti3-control-surface-hover);
  color: var(--qti3-ink);
  padding: 0.5rem 0.75rem;
  border-radius: var(--qti3-corner);
  font-size: 0.9375em;
  overflow-wrap: anywhere;
}

.qti3-match-notice summary {
  cursor: pointer;
  padding-block: 0.625rem;
  font-weight: 500;
}

.qti3-match-notice:has(.qti3-match-outcome:not(:empty)) summary {
  padding-block: 0.125rem;
}
.qti3-match-outcome {
  color: var(--qti3-emphasis);
  font-weight: 600;
}

.qti3-match-notice ul {
  margin: 0;
  padding-inline-start: 1.25rem;
}

.qti3-match-notice button,
.qti3-match-heading > .qti3-match-undo {
  flex: none;
  align-self: flex-start;
  white-space: nowrap;
  margin-inline-start: auto;
  min-block-size: 2.75rem;
  min-inline-size: 2.75rem;
  color: var(--qti3-emphasis);
  font-weight: 600;

  cursor: pointer;
  border: 0;
  background: transparent;
}

.qti3-match-heading > .qti3-match-undo {
  font-size: 0.9375em;
  align-self: center;
  margin-block: -0.5rem;
  margin-inline-start: 0;
}

@container (inline-size < 37rem) {
  .qti3-match-actions {
    position: relative;
    display: grid;
    align-items: center;
    border: 2px solid var(--qti3-emphasis);
    border-inline-start: none;
    border-start-end-radius: var(--qti3-corner);
    border-end-end-radius: var(--qti3-corner);
    background: var(--qti3-selection);
  }
  .qti3-match-actions::before {
    content: "";
    position: absolute;
    inset-block: 0.625rem;
    inset-inline-start: 0;
    border-inline-start: 1px solid color-mix(in srgb, var(--qti3-emphasis) 32%, transparent);
    pointer-events: none;
  }
  .qti3-match-option > .qti3-token[data-paired][aria-pressed="true"]:has(+ .qti3-match-actions) {
    border-start-end-radius: 0;
    border-end-end-radius: 0;
    border-inline-end: none;
    box-shadow: none;
    border-width: 2px;
    border-inline-end-width: 0;
    padding-block: calc(var(--qti3-match-padding, 0.8125em) - 1px);
    padding-inline: calc(0.75rem - 1px) 0.125rem;
  }
  /* Retain the text measure when inactive removal buttons leave the bank. */
  .qti3-match-option > .qti3-token[data-paired]:only-child {
    padding-inline-end: calc(2.75rem + 0.125rem + 1px);
  }
  .qti3-token[data-paired]:only-child .qti3-match-cue {
    margin-inline-end: -2.125rem;
  }
  .qti3-match-target-bank:has(.qti3-match-displaced) .qti3-token[data-paired]:only-child {
    padding-inline-end: 0.75rem;
  }
  .qti3-match-target-bank:has(.qti3-match-displaced) .qti3-token[data-paired]:only-child .qti3-match-cue {
    margin-inline-end: 0;
  }
  .qti3-match-option:has([data-paired]):has(.qti3-token:focus) {
    outline: 3px solid var(--qti3-ring);
    outline-offset: 2px;
    border-radius: var(--qti3-corner);
  }
  .qti3-match-option > .qti3-token[data-paired]:focus {
    outline: none;
  }
  .qti3-match-clear {
    display: flex;
    justify-content: center;
    align-items: center;
    gap: 0.25rem;
    color: var(--qti3-emphasis);
    border: none;
    min-block-size: 2.75rem;
    inline-size: auto;
    min-inline-size: 2.75rem;
    padding-inline: 0.25rem;
    background: transparent;
    cursor: pointer;
  }
  .qti3-match-clear:hover {
    background: var(--qti3-control-surface-hover);
  }
}

.qti3-match-option > .qti3-token {
  flex: 1;
  border-color: var(--qti3-control-border-color);
  background: var(--qti3-control-surface);
  color: var(--qti3-ink);
  font-weight: 400;
  cursor: pointer;
}

.qti3-match-option > .qti3-token:enabled[aria-pressed="false"]:hover {
  border-color: var(--qti3-emphasis);
  background: var(--qti3-control-surface-hover);
}

.qti3-match-selector .qti3-token[aria-pressed="true"] {
  background: var(--qti3-selection);
  color: var(--qti3-selection-text);
  border-color: var(--qti3-emphasis);
  box-shadow: inset 0 0 0 1px var(--qti3-emphasis);
}

.qti3-unmatched-heading {
  display: none;
}

.qti3-player:not([data-status="completed"]) .qti3-match-option > .qti3-token[data-pending] {
  background: var(--qti3-emphasis);
  color: var(--qti3-control-surface);
  font-weight: 600;
}

.qti3-token[data-pending] .qti3-match-number {
  background: var(--qti3-control-surface);
  color: var(--qti3-emphasis);
}

.qti3-match-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 0.25rem 0.75rem;
  min-block-size: 1.75rem;
}

.qti3-match-heading h4 {
  margin: 0;
  font-size: 1em;
  font-weight: 600;
}

.qti3-match-progress {
  color: var(--qti3-emphasis);
  font-size: 0.875em;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

[data-status="completed"] .qti3-match-heading {
  display: none;
}

.qti3-match-label {
  min-inline-size: 0;
}

/* Use the row's vertical padding for the first line of the action cue. */
.qti3-match-option > .qti3-token:has(.qti3-match-cue) {
  --qti3-match-padding: 0.3125em;
}

.qti3-match-cue {
  display: block;
  line-height: calc(1 / 0.875);
  font-size: 0.875em;
  font-weight: 600;
  color: var(--qti3-emphasis);
}

.qti3-match-shared-change {
  background: var(--qti3-control-surface-hover);
  border-radius: var(--qti3-corner);
  padding: 0.5rem 0.75rem;
  font-size: 0.875em;
  color: var(--qti3-emphasis);
  overflow-wrap: anywhere;
}

.qti3-match-cue:has(.qti3-match-displaced),
.qti3-match-shared-change {
  line-height: 1.3;
}

.qti3-match-cue strong,
.qti3-match-shared-change strong {
  font-weight: 500;
  color: var(--qti3-ink);
}

.qti3-match-displaced {
  display: block;
  white-space: normal;
  font-weight: 400;
  color: var(--qti3-ink);
}

.qti3-match-preview {
  display: none;
}

@container (inline-size < 37rem) {
  .qti3-token:has(.qti3-match-displaced) .qti3-match-numbers {
    align-self: flex-start;
  }
  .qti3-match-cue:has(.qti3-match-displaced) {
    margin-inline-start: -2.125rem;
  }
  .qti3-match-cue:has(.qti3-match-displaced),
  .qti3-match-shared-change {
    line-height: 1.2;
  }
  .qti3-match-preview {
    position: sticky;
    inset-block-start: 0;
    z-index: 1;
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.5rem 0.75rem;
    font-size: 0.875em;
    line-height: 1.35;
    /* Swapping a two-line preview for one line on Undo keeps the same footprint. */
    box-sizing: border-box;
    min-block-size: calc(2lh + 1rem);
    overflow-wrap: anywhere;
    background: var(--qti3-emphasis);
    color: var(--qti3-control-surface);
    border-radius: var(--qti3-corner);
    scroll-margin-block: 0.375rem;
  }
  .qti3-match-preview .qti3-match-numbers {
    margin-inline-end: 0;
  }
  .qti3-match-preview:not([data-confirmed]) .qti3-match-number {
    background: var(--qti3-control-surface);
    color: var(--qti3-emphasis);
  }
  .qti3-match-preview > span:last-child {
    display: -webkit-box;
    -webkit-line-clamp: 3;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .qti3-match-preview img {
    max-block-size: 4rem;
    max-inline-size: 100%;
    object-fit: contain;
  }
  .qti3-token-region:has(.qti3-match-preview) {
    scroll-margin-block: 0.375rem;
  }
  /* Leave space for the result without moving the chosen row on confirmation. */
  .qti3-token-region:has(.qti3-match-cue) {
    scroll-margin-block-end: 5rem;
  }
  .qti3-match-preview[data-confirmed] {
    background: var(--qti3-selection);
    color: var(--qti3-selection-text);
  }
  .qti3-match-selector .qti3-token-region:has(.qti3-match-preview) .qti3-token {
    scroll-margin-block-start: 5rem;
    scroll-margin-block-end: 0.5rem;
  }
}

@media (forced-colors: active) {
  .qti3-match-option > .qti3-token[data-pending] {
    border-style: dashed;
  }
}

.qti3-match-numbers {
  display: grid;
  gap: 0.25rem;
  margin-inline-end: 0.625rem;
  flex: none;
}

.qti3-match-number {
  display: inline-grid;
  place-items: center;
  min-inline-size: 1.5rem;
  min-block-size: 1.5rem;
  border-radius: 50%;
  background: var(--qti3-emphasis);
  color: var(--qti3-control-surface);
  font-size: 0.875rem;
  font-weight: 700;
  line-height: 1;
}

@media (forced-colors: active) {
  .qti3-match-number {
    border: 1px solid CanvasText;
  }
}

.qti3-match .qti3-pair-list {
  padding-inline-start: 0;
  margin-block-end: 0;
}

.qti3-match .qti3-pair-chip {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  width: auto;
  padding: 0.375rem 0.5rem 0.375rem 0.75rem;
  border-color: var(--qti3-line);
  background: var(--qti3-control-surface);
  color: var(--qti3-ink);
}

.qti3-match .qti3-pair-chip-label {
  display: grid;
  grid-template-columns: minmax(0,1fr) auto minmax(0,1fr);
  gap: var(--qti3-space);
  overflow-wrap: anywhere;
  font-size: 0.9375em;
}

.qti3-match .qti3-remove-button {
  border-color: transparent;
  border-radius: var(--qti3-corner);
  inline-size: 2.75rem;
  block-size: 2.75rem;
}

/* Review the pairs first. Keep unused options available for comparison. */
[data-status="completed"] .qti3-match .qti3-response-group:has(> .qti3-match-selector) {
  display: grid;
  gap: 1rem;
}

[data-status="completed"] .qti3-match .qti3-match-progress {
  margin: 0;
  font-size: 1em;
}

[data-status="completed"] .qti3-match .qti3-pair-list {
  margin: 0;
}

[data-status="completed"] .qti3-match .qti3-pair-chip {
  grid-template-columns: auto minmax(0, 1fr);
  padding: 0.875rem;
  gap: 0.75rem;
}

[data-status="completed"] .qti3-match .qti3-pair-chip-label {
  font-size: 1em;
}

[data-status="completed"] .qti3-match .qti3-remove-button,
[data-status="completed"] .qti3-match .qti3-pair-list:empty,
[data-status="completed"] .qti3-match-selector .qti3-token-region:not(:has(.qti3-token:not([data-paired]))),
[data-status="completed"] .qti3-match-selector:not(:has(.qti3-token:not([data-paired]))) {
  display: none;
}

[data-status="completed"] .qti3-unmatched-heading {
  display: block;
  margin: 0;
  font-size: 1em;
  font-weight: 600;
}

[data-status="completed"] .qti3-match-selector .qti3-token:disabled {
  background: transparent;
  border-color: transparent;
  border-radius: 0;
  color: var(--qti3-ink);
  box-shadow: none;
  cursor: default;
  font-size: 0.9375em;
  font-weight: 400;
  padding: 0.25rem 0;
  border: none;
  min-block-size: auto;
}

[data-status="completed"] .qti3-match-selector {
  margin-block-start: 0;
}

[data-status="completed"] .qti3-match-selector:not(.qti3-choices-layout) {
  grid-template-columns: minmax(0, 1fr);
}

[data-status="completed"] .qti3-match-selector:not(.qti3-choices-layout):has(.qti3-match-source:not([data-paired])) .qti3-match-target-bank {
  border-block-start: 1px solid var(--qti3-line);
  padding-block-start: 1rem;
}

@container (inline-size < 38rem) {
  .qti3-match .qti3-pair-chip-label {
    grid-template-columns: minmax(0,1fr);
    gap: 0.25rem;
  }
  .qti3-match .qti3-pair-chip-label > :first-child {
    font-weight: 600;
  }
  .qti3-match .qti3-pair-arrow {
    display: none;
  }
}

@media (forced-colors: active) {
  .qti3-token.qti3-match-source,
  .qti3-token.qti3-match-target {
    border-color: ButtonText;
    background: ButtonFace;
    color: ButtonText;
  }
}

.qti3-region-label {
  flex-basis: 100%;
  font-size: 0.9rem;
  font-weight: 700;
}

.qti3-match-table {
  --qti3-match-table-source-column-width: clamp(8rem, 24%, 14rem);
  inline-size: 100%;
  max-inline-size: 72rem;
  table-layout: fixed;
  border-collapse: collapse;
  border: 1px solid CanvasText;
}

.qti3-match-table th:first-child {
  inline-size: var(--qti3-match-table-source-column-width);
}

.qti3-match-table th,
.qti3-match-table td {
  padding: 0.45rem;
  border: 1px solid CanvasText;
  text-align: center;
  vertical-align: middle;
}

.qti3-match-table th {
  background: ButtonFace;
  color: ButtonText;
  font-weight: 700;
  overflow-wrap: anywhere;
}

.qti3-match-table tbody th {
  text-align: start;
}

.qti3-match-table-cell {
  display: inline-grid;
  place-items: center;
  inline-size: 100%;
  min-block-size: 2.5rem;
  padding: 0.35rem;
  cursor: pointer;
}

.qti3-match-table-check-icon {
  inline-size: 1.35rem;
  block-size: 1.35rem;
  color: currentColor;
}

.qti3-match-table-check-box {
  fill: Canvas;
  stroke: currentColor;
  stroke-width: 2;
  vector-effect: non-scaling-stroke;
}

.qti3-match-table-check-mark {
  fill: none;
  stroke: currentColor;
  stroke-width: 2.75;
  stroke-linecap: round;
  stroke-linejoin: round;
  opacity: 0;
  vector-effect: non-scaling-stroke;
}

.qti3-match-table-cell[aria-pressed="true"] .qti3-match-table-check-box {
  fill: Highlight;
  stroke: Highlight;
}

.qti3-match-table-cell[aria-pressed="true"] .qti3-match-table-check-mark {
  color: HighlightText;
  opacity: 1;
}

@media (forced-colors: active) {
  .qti3-match-table,
  .qti3-match-table th,
  .qti3-match-table td {
    border-color: CanvasText;
  }

  .qti3-match-table th {
    background: ButtonFace;
    color: ButtonText;
  }
}
`.trim();
