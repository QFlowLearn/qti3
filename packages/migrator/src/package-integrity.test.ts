import { scoreQtiItemServerSide } from "@longsightgroup/qti3-core";
import { expect, it } from "vitest";
import { createStoredZip } from "../../../tests/fixtures/package-zip.js";
import { validQtiDocument } from "../../../tests/fixtures/valid-qti-document.js";
import { canvasChoiceXml } from "./canvas-export-fixture.js";
import { migrateQtiToQti3, migrateQtiToQti3Package } from "./index.js";

function archive(files: Record<string, string>) {
  return { filename: "quiz.zip", bytes: createStoredZip(files) };
}

function quiz(reference: string, extra = "", other = canvasChoiceXml("8")) {
  return archive({
    "imsmanifest.xml": `<manifest><resources>
      <resource identifier="TEST" type="imsqti_xmlv1p2" href="test.xml"/>
      <resource identifier="GOOD" type="imsqti_item_xmlv1p2" href="good.xml"/>
      ${extra}
    </resources></manifest>`,
    "test.xml": `<questestinterop><assessment ident="TEST"><section ident="S">
      <itemref linkrefid="GOOD"/>${reference}
    </section></assessment></questestinterop>`,
    "good.xml": canvasChoiceXml("3"),
    "other.xml": other,
  });
}

const target = '<resource identifier="OTHER" type="imsqti_item_xmlv1p2" href="other.xml"/>';
const ref = '<itemref linkrefid="OTHER"/>';

it("exports a complete assessment without including undeclared XML", async () => {
  const result = await migrateQtiToQti3Package(quiz(""));
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error("Expected valid package");
  expect(result.package.items.map((item) => item.path)).toEqual(["good.xml"]);
});

it.each([
  ["absent linkrefid", quiz("<itemref/>"), "package_itemref_unresolved", "test.xml"],
  [
    "a generated-looking link with no declared resource ID",
    quiz('<itemref linkrefid="RESOURCE_3"/>', target.replace('identifier="OTHER"', "")),
    "package_itemref_unresolved",
    "test.xml",
  ],
  ["unknown resource", quiz(ref), "package_itemref_unresolved", "test.xml"],
  [
    "ambiguous identifier",
    quiz(ref, target + target.replace("other.xml", "good.xml")),
    "manifest_resource_duplicate",
    "imsmanifest.xml",
  ],
  [
    "non-item resource",
    quiz(ref, target.replace("imsqti_item_xmlv1p2", "webcontent")),
    "package_itemref_unresolved",
    "test.xml",
  ],
  [
    "empty assessment",
    quiz(ref, target, "<questestinterop/>"),
    "package_itemref_unresolved",
    "test.xml",
  ],
  [
    "malformed item",
    quiz(ref, target, "<item><presentation></item>"),
    "source_xml_invalid",
    "other.xml",
  ],
] as const)(
  "keeps valid marks for review but blocks incomplete packages with %s",
  async (_, input, code, path) => {
    const review = await migrateQtiToQti3(input, { repairPolicy: "safe" });
    const xmls = review.items.flatMap((item) => (item.xml ? [item.xml] : []));
    expect(xmls).toHaveLength(1);
    const itemXml = xmls[0]!;
    validQtiDocument(itemXml);
    expect(scoreQtiItemServerSide({ itemXml, trustedResponses: { RESPONSE: "A" } })).toMatchObject({
      ok: true,
      score: 3,
    });
    const failure = expect.objectContaining({ severity: "error", code, path });
    expect(review.diagnostics).toContainEqual(failure);
    const result = await migrateQtiToQti3Package(input, { repairPolicy: "safe" });
    expect(result.ok).toBe(false);
    expect(result.diagnostics).toContainEqual(failure);
  },
);

const damaged = archive({ "imsmanifest.xml": "<manifest/>" });
damaged.bytes[damaged.bytes.indexOf("<manifest/>") + 1] ^= 1;
it.each([
  [
    "truncated archive",
    { filename: "truncated.zip", bytes: damaged.bytes.subarray(0, 9) },
    "package.zip.centralDirectory.missing",
    undefined,
  ],
  [
    "missing manifest",
    archive({ "good.xml": canvasChoiceXml() }),
    "manifest_missing",
    "imsmanifest.xml",
  ],
  [
    "duplicate-only manifest",
    archive({
      "imsmanifest.xml": `<manifest><resources>${target}${target}</resources></manifest>`,
    }),
    "manifest_resource_duplicate",
    "imsmanifest.xml",
  ],
  [
    "missing resource path",
    archive({
      "imsmanifest.xml":
        '<manifest><resources><resource identifier="Q" type="imsqti_item_xmlv2p1"/></resources></manifest>',
    }),
    "manifest_resource_href_missing",
    "imsmanifest.xml",
  ],
  ["corrupt ZIP entry", damaged, "package.zip.entry.crc", "imsmanifest.xml"],
  [
    "malformed manifest",
    archive({ "imsmanifest.xml": "<manifest><resources></manifest>" }),
    "source_xml_invalid",
    "imsmanifest.xml",
  ],
  [
    "wrong manifest root",
    archive({
      "imsmanifest.xml": '<metadata><resource type="imsqti_xmlv1p2" href="good.xml"/></metadata>',
      "good.xml": canvasChoiceXml(),
    }),
    "manifest_root_invalid",
    "imsmanifest.xml",
  ],
] as const)("returns a diagnostic and no package for a %s", async (_, input, code, path) => {
  const result = await migrateQtiToQti3Package(input);
  expect(result.ok).toBe(false);
  expect(result.diagnostics).toContainEqual(
    expect.objectContaining({ severity: "error", code, path }),
  );
});
