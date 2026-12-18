import { interactionFixtures } from "@longsightgroup/qti3-fixtures";
import { defineQtiAssessmentItemPlayer } from "@longsightgroup/qti3-player";

defineQtiAssessmentItemPlayer();

function element(id: string): HTMLElement {
  const target = document.getElementById(id);
  if (!target) throw new Error(`Missing gallery element #${id}`);
  return target;
}
const pickerElement = element("picker");
if (!(pickerElement instanceof HTMLSelectElement))
  throw new Error("Expected an interaction picker.");
const picker = pickerElement;
const preview = element("preview");
const theme = element("theme");
const links = element("links");
const error = element("error");
const presets = document.querySelectorAll<HTMLButtonElement>("[data-preset]");
const widths = document.querySelectorAll<HTMLButtonElement>("[data-width]");

for (const fixture of interactionFixtures) {
  const type = fixture.interactionType;
  if (!type) throw new Error(`Missing interaction for ${fixture.id}`);
  const label =
    type[0]!.toUpperCase() +
    type.slice(1).replace(/[A-Z]/g, (letter) => " " + letter.toLowerCase());
  const link = document.createElement("a");
  link.href = "#" + type;
  link.textContent = label;
  links.append(link);
  picker.add(new Option(label, type));
}

function markPreset(preset: string) {
  for (const button of presets)
    button.setAttribute("aria-pressed", String(button.dataset.preset === preset));
}

async function show(preset: string) {
  const type = location.hash.slice(1) || "choice";
  const fixture = interactionFixtures.find((item) => item.interactionType === type);
  if (!fixture) throw new Error("Unknown interaction. Choose an item from the gallery.");
  picker.value = type;
  element("current").textContent = picker.selectedOptions[0]!.text;
  for (const link of links.querySelectorAll("a")) {
    if (link.hash === "#" + type) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  const player = document.createElement("qti-assessment-item-player");
  preview.replaceChildren(player);
  await player.loadXml(fixture.xml);
  const initial = player.serialize();
  if (!initial) throw new Error(`Unable to load ${fixture.id}`);
  if (preset !== "unanswered") {
    const attempt = fixture.attempts[0];
    if (!attempt) throw new Error(`No example response for ${fixture.id}`);
    // The drawing fixture tests an empty file response. Supply a stroke around Collect.
    const responses =
      type === "drawing"
        ? { RESPONSE: "#165ea8:240 39 284 52 304 90 282 123 236 137 190 122 175 86 192 51 240 39" }
        : attempt.responses;
    player.restore({ ...initial, status: "interacting", responses });
    if (preset === "completed")
      player.endAttempt({ endAttemptResponseIdentifier: attempt.endAttemptResponseIdentifier });
  }
  const status = player.serialize()?.status;
  if (
    status !==
    (preset === "unanswered" ? "initialized" : preset === "answered" ? "interacting" : "completed")
  )
    throw new Error(`Cannot show the ${preset} preset for ${fixture.id}.`);
  markPreset(preset);
  player.addEventListener("qti-responsechange", () => markPreset(""));
  player.addEventListener("qti-endattempt", () => markPreset("completed"));
}

function load(preset = "unanswered") {
  error.hidden = true;
  show(preset).catch((cause: unknown) => {
    preview.replaceChildren();
    markPreset("");
    error.textContent = cause instanceof Error ? cause.message : String(cause);
    error.hidden = false;
  });
}
function setWidth(width: string) {
  preview.classList.toggle("mobile", width === "mobile");
  for (const button of widths)
    button.setAttribute("aria-pressed", String(button.dataset.width === width));
}
for (const button of widths)
  button.addEventListener("click", () => setWidth(button.dataset.width!));
for (const button of presets) button.addEventListener("click", () => load(button.dataset.preset));
element("reset").addEventListener("click", () => load());
theme.addEventListener("click", () =>
  theme.setAttribute("aria-pressed", String(document.documentElement.classList.toggle("dark"))),
);
picker.addEventListener("change", () => {
  location.hash = picker.value;
});
window.addEventListener("hashchange", () => load());
setWidth("desktop");
load();
