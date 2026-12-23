# @longsightgroup/qti3-a11y

Accessibility contracts and proof metadata for qti3 QTI 3 item interactions.

This package describes the keyboard, focus, accessible-name, validation-message, and
assistive-technology expectations used by qti3 tests and release checks.

## Install

```sh
npm install @longsightgroup/qti3-a11y
```

## Use

```ts
import {
  a11yContracts,
  accessibilityProofMatrix,
  manualAssistiveTechnologyScripts,
} from "@longsightgroup/qti3-a11y";

console.log(a11yContracts);
console.log(accessibilityProofMatrix);
console.log(manualAssistiveTechnologyScripts);
```

## Scope

- Interaction-level accessibility contracts.
- Keyboard model expectations for supported interactions.
- Manual assistive-technology scripts for VoiceOver, NVDA, and JAWS.
- Proof metadata used by browser and release checks.

## Checking keyboard and screen reader behavior

From the repository root, run `pnpm exec playwright test -g @keyboard-journey` to check
focus, accessible names, state changes and saved responses in Chromium, Firefox and
WebKit. The Chromium axe suite also scans the open inline listbox.

For speech checks, start `pnpm dev` and open the printed URL with the browser and
screen reader listed in `manualAssistiveTechnologyScripts`. Load the reference fixtures
and follow the procedure for that screen reader. In Safari, Option+Tab reaches buttons
when Tab skips them.

| Fixture            | Listen for                                                               | Check focus                                                                    |
| ------------------ | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------ |
| `inlineChoice`     | Distinct blank positions and the selected answer when reopening the list | Escape returns to the button. Tab leaves the list without changing the answer. |
| `associate`        | Both endpoints when adding and removing a pair                           | Removing the last pair returns to its source.                                  |
| `graphicAssociate` | The association count after each change                                  | Removing the first of two pairs reaches the remaining Remove button.           |

Record the fixture, OS, browser and screen reader versions, navigation mode, exact
keystrokes, speech heard and final focus location. Use synthetic answers. A passing
browser run leaves spoken output unverified until someone listens with the named
screen reader.

See the main repository README for the support matrix and release notes:
https://github.com/QFlowLearn/qti3
