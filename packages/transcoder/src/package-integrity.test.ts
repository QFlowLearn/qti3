import { readFileSync } from "node:fs";
import { inflateRawSync } from "node:zlib";
import {
  parseQtiPackage,
  parseQtiPackageXmlTree,
  readQtiPackageZipEntries,
  readQtiPackageZipEntriesAsync,
  type QtiDiagnostic,
} from "@longsightgroup/qti3-core";
import {
  validateQti3Package,
  writeQti3PackageFilesResult,
  writeQti3PackageManifestResult,
  writeQti3PackageZip,
  writeQti3PackageZipResult,
  type Qti3PackageAuthoringInput,
} from "@longsightgroup/qti3-writer";
import { expect, it } from "vitest";
import { createDeflatedZip, createStoredZip } from "../../../tests/fixtures/package-zip.js";
import { transcodeQti3Package } from "./index.js";
import { choiceAuthoringPackage, fixtureXml } from "./transcoder.test-helpers.js";

const xml = readFileSync(
  new URL("../../../tests/fixtures/media-assets/packaged-video.xml", import.meta.url),
  "utf8",
);
const clip = Uint8Array.of(0, 255, 127, 32, 0, 123);
const assets = [
  { path: "items/media/clip.mp4", data: clip },
  { path: "items/media/poster.svg", data: '<svg xmlns="http://www.w3.org/2000/svg"/>' },
  { path: "items/captions/clip.vtt", data: "WEBVTT\n\n00:00.000 --> 00:01.000\nCafé\n" },
];
function mediaPackage(files = assets, content = xml): Qti3PackageAuthoringInput {
  return {
    identifier: "MEDIA",
    items: [
      {
        kind: "xml",
        identifier: "packaged-media",
        path: "items/video.xml",
        xml: content,
        assets: files,
      },
    ],
  };
}

it("package integrity: a one-byte media change invalidates an otherwise readable package", () => {
  const zip = Buffer.from(writeQti3PackageZip(mediaPackage()));
  const parsed = parseQtiPackage(zip);
  expect(parsed.ok).toBe(true);
  expect(parsed.assets.map((a) => a.href).toSorted()).toEqual([
    "items/captions/clip.vtt",
    "items/media/clip.mp4",
    "items/media/poster.svg",
  ]);
  const offset = zip.indexOf(clip);
  expect(offset).toBeGreaterThan(0);
  zip[offset] = 1;
  const damaged = parseQtiPackage(zip);
  expect(damaged.ok).toBe(false);
  expect(damaged.diagnostics).toContainEqual(
    expect.objectContaining({
      code: "package.zip.entry.crc",
      severity: "error",
      path: "items/media/clip.mp4",
    }),
  );
  expect(damaged.entries.map((entry) => entry.path)).not.toContain("items/media/clip.mp4");
});

it.each([
  ["stored", createStoredZip],
  ["deflated", createDeflatedZip],
] as const)(
  "package integrity: both ZIP readers verify expanded bytes with a data descriptor (%s)",
  async (_, makeZip) => {
    const zip = makeZip({ "notes.txt": "123456789" });
    const directory = zip.readUInt32LE(zip.length - 6);
    // With bit 3 set, the local checksum and sizes are deferred to the descriptor.
    const descriptor = Buffer.concat([Buffer.from([0x50, 0x4b, 0x07, 0x08]), zip.subarray(14, 26)]);
    zip.writeUInt16LE(zip.readUInt16LE(6) | 8, 6);
    zip.writeUInt16LE(zip.readUInt16LE(directory + 8) | 8, directory + 8);
    zip.fill(0, 14, 26);
    zip.writeUInt32LE(directory + descriptor.length, zip.length - 6);
    const bytes = Buffer.concat([zip.subarray(0, directory), descriptor, zip.subarray(directory)]);
    for (const valid of [true, false]) {
      const checksum = valid ? 0xcbf43926 : 0;
      bytes.writeUInt32LE(checksum, directory + 4);
      bytes.writeUInt32LE(checksum, directory + descriptor.length + 16);
      const diagnostics: QtiDiagnostic[] = [];
      const asyncDiagnostics: QtiDiagnostic[] = [];
      const sync = readQtiPackageZipEntries(
        bytes,
        {
          inflateRaw: (data, context) =>
            inflateRawSync(data, { maxOutputLength: context.maxOutputLength }),
        },
        diagnostics,
      );
      const asyncEntries = await readQtiPackageZipEntriesAsync(
        bytes,
        {
          inflateRaw: async (data, context) =>
            inflateRawSync(data, { maxOutputLength: context.maxOutputLength }),
        },
        asyncDiagnostics,
      );
      for (const entries of [sync, asyncEntries])
        expect(entries.map((entry) => Buffer.from(entry.bytes).toString())).toEqual(
          valid ? ["123456789"] : [],
        );
      for (const errors of [diagnostics, asyncDiagnostics])
        expect(errors).toMatchObject(
          valid ? [] : [{ code: "package.zip.entry.crc", severity: "error", path: "notes.txt" }],
        );
    }
  },
);

it("package integrity: reject conflicting local and central checksums", () => {
  const zip = createStoredZip({ "notes.txt": "123456789" });
  zip.writeUInt32LE(0, 14);
  const diagnostics: QtiDiagnostic[] = [];
  expect(readQtiPackageZipEntries(zip, {}, diagnostics)).toEqual([]);
  expect(diagnostics).toMatchObject([
    { code: "package.zip.localHeader.mismatch", path: "notes.txt" },
  ]);
});

for (const missing of assets) {
  it(`package integrity: reject missing ${missing.path} before writing any output`, () => {
    const input = mediaPackage(assets.filter((asset) => asset !== missing));
    const diagnostics = [{ code: "package.asset.missing", path: missing.path }];
    expect(validateQti3Package(input)).toMatchObject(diagnostics);
    for (const write of [
      writeQti3PackageManifestResult,
      writeQti3PackageFilesResult,
      writeQti3PackageZipResult,
    ]) {
      expect(write(input)).toMatchObject({ ok: false, diagnostics });
    }
  });
}

it("package integrity: preserve manifest-only attachments on both export paths", async () => {
  const input = {
    ...choiceAuthoringPackage,
    items: choiceAuthoringPackage.items.map((item) => ({
      ...item,
      path: "./items/choice.xml",
      assets: [{ path: "media/./source.txt", data: "source" }],
    })),
  };
  for (const source of [
    { kind: "zip", bytes: writeQti3PackageZip(input) },
    { kind: "authoringPackage", package: input },
  ] as const) {
    const result = await transcodeQti3Package(source, { profile: "qti21-standard@1" });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.code);
    const manifest = result.files.find((file) => file.path === "imsmanifest.xml")?.data;
    expect(manifest).toContain('<file href="items/choice.xml"/>');
    expect(manifest).toContain('<file href="media/source.txt"/>');
    const data = result.files.find((file) => file.path === "media/source.txt")?.data;
    expect(data).toEqual(source.kind === "zip" ? new TextEncoder().encode("source") : "source");
  }
});

it("package integrity: link a shared asset declared by a later resource exactly once per owner", () => {
  const input = mediaPackage();
  const packageWithSharedFiles: Qti3PackageAuthoringInput = {
    ...input,
    items: [
      {
        kind: "xml",
        path: "items/second.xml",
        identifier: "second",
        xml: xml
          .replace('identifier="packaged-media"', 'identifier="second"')
          .replace("media/clip.mp4", "media/%63lip.mp4?download=1#start"),
      },
      ...input.items,
    ],
  };
  const parsed = parseQtiPackage(writeQti3PackageZip(packageWithSharedFiles));
  expect(parsed.ok).toBe(true);
  expect(
    parsed.manifestResources.map((resource) => resource.files.map((file) => file.href).toSorted()),
  ).toEqual([
    [
      "items/captions/clip.vtt",
      "items/media/clip.mp4",
      "items/media/poster.svg",
      "items/second.xml",
    ],
    [
      "items/captions/clip.vtt",
      "items/media/clip.mp4",
      "items/media/poster.svg",
      "items/video.xml",
    ],
  ]);
  expect(
    parsed.entries
      .filter((entry) => entry.path === "items/media/clip.mp4")
      .map((entry) => entry.bytes),
  ).toEqual([clip]);
});

it("package integrity: malformed local media URLs fail before export", () => {
  const input = mediaPackage(assets, xml.replace("media/clip.mp4", "media/%ZZ.mp4"));
  expect(writeQti3PackageFilesResult(input)).toMatchObject({
    ok: false,
    diagnostics: [{ code: "package.asset.invalid", path: "items/video.xml" }],
  });
});

it("package integrity: attach dependency files only to the item that requires them", async () => {
  const bytes = createStoredZip({
    "imsmanifest.xml": `<manifest xmlns="http://www.imsglobal.org/xsd/qti/qtiv3p0/imscp_v1p1" identifier="bank">
 <resources>
 <resource identifier="first" type="imsqti_item_xmlv3p0" href="choice.xml"><file href="choice.xml"/><dependency identifierref="extra"/></resource>
 <resource identifier="second" type="imsqti_item_xmlv3p0" href="order.xml"><file href="order.xml"/></resource>
 <resource identifier="extra" type="webcontent" href="notes.txt"><file href="notes.txt"/></resource>
 </resources></manifest>`,
    "choice.xml": fixtureXml("choice"),
    "order.xml": fixtureXml("order"),
    "notes.txt": "Additional notes",
  });
  const result = await transcodeQti3Package(
    { kind: "zip", bytes },
    { profile: "qti21-standard@1" },
  );
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error(result.code);
  const manifest = result.files.find((file) => file.path === "imsmanifest.xml")?.data;
  if (typeof manifest !== "string") throw new Error("Missing target manifest");
  const parsed = parseQtiPackageXmlTree(manifest);
  expect(parsed.errors).toEqual([]);
  const resources = parsed.root?.children.find((node) => node.localName === "resources");
  expect(
    resources?.children.map((resource) =>
      resource.children
        .filter((node) => node.localName === "file")
        .map((file) => file.attributes.href),
    ),
  ).toEqual([["choice.xml", "notes.txt"], ["order.xml"]]);
});
