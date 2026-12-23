import {
  parseQtiPackageFromEntries,
  type QtiPackageParseResult,
  parseQtiPackage,
  type QtiAssessmentTestPackageModel,
  type QtiStandardAlignment,
} from "@longsightgroup/qti3-core";
import { writeQti3PackageFilesResult } from "@longsightgroup/qti3-writer";

import type {
  Qti3TranscodePackageSource,
  QtiTranscodeDiagnostic,
  QtiTranscodeFile,
} from "./types.js";

export interface LoadedPackageInput {
  readonly identifier: string;
  readonly title: string;
  readonly items: readonly LoadedPackageItem[];
  readonly assets: readonly QtiTranscodeFile[];
  readonly assetOwners: ReadonlyMap<string, readonly string[]>;
  readonly assessmentTest?: QtiAssessmentTestPackageModel | undefined;
  readonly diagnostics: readonly QtiTranscodeDiagnostic[];
}

export interface LoadedPackageItem {
  readonly path: string;
  readonly xml: string;
  readonly manifestResourceIdentifier?: string | undefined;
  readonly standards: readonly QtiStandardAlignment[];
}

export function loadPackage(source: Qti3TranscodePackageSource):
  | { readonly ok: true; readonly package: LoadedPackageInput }
  | {
      readonly ok: false;
      readonly code: "invalid_source" | "malformed_package" | "missing_asset";
      readonly diagnostics: readonly QtiTranscodeDiagnostic[];
    } {
  let parsed: QtiPackageParseResult;
  let files: readonly QtiTranscodeFile[];
  if (source.kind === "authoringPackage") {
    const written = writeQti3PackageFilesResult(source.package);
    if (!written.ok) {
      const missing = written.diagnostics.every((entry) => entry.code === "package.asset.missing");
      return {
        ok: false,
        code: missing ? "missing_asset" : "invalid_source",
        diagnostics: written.diagnostics.map((entry) => ({
          code: missing ? entry.code : `source.writer.${entry.code}`,
          severity: "error",
          message: entry.message,
          path: entry.path,
        })),
      };
    }
    files = written.files;
    const encoder = new TextEncoder();
    parsed = parseQtiPackageFromEntries(
      files.map((file) => ({
        path: file.path,
        bytes: typeof file.data === "string" ? encoder.encode(file.data) : file.data,
      })),
    );
  } else {
    parsed = parseQtiPackage(source.bytes, { inflateRaw: source.inflateRaw });
    files = parsed.entries.map((entry) => ({ path: entry.path, data: entry.bytes }));
  }
  const authored = source.kind === "authoringPackage" ? source.package : undefined;
  const diagnostics = parsed.diagnostics.map<QtiTranscodeDiagnostic>((entry) => ({
    code: `source.${entry.code}`,
    severity: entry.severity,
    message: entry.message,
    path: entry.path,
  }));
  if (!parsed.ok) return { ok: false, code: "malformed_package", diagnostics };
  const filesByPath = new Map(files.map((file) => [file.path, file]));
  return {
    ok: true,
    package: {
      identifier: authored?.identifier ?? parsed.assessmentTest?.identifier ?? "ASSESSMENT",
      title:
        authored?.title ??
        authored?.identifier ??
        parsed.assessmentTest?.title ??
        parsed.assessmentTest?.identifier ??
        "Transcoded assessment",
      items: parsed.items.map((item) => ({
        path: item.href,
        xml: item.xml,
        manifestResourceIdentifier: authored ? undefined : item.manifestResourceIdentifier,
        standards: item.standards,
      })),
      assets: parsed.assets.flatMap((asset) => {
        const file = filesByPath.get(asset.href);
        return file ? [file] : [];
      }),
      assetOwners: assetOwners(parsed),
      assessmentTest: parsed.assessmentTest,
      diagnostics,
    },
  };
}

// Manifest references identify resources, while target writers need owning XML paths.
// Follow auxiliary resource dependencies without assigning another item's files to the test.
function assetOwners(parsed: QtiPackageParseResult) {
  const resources = new Map(
    parsed.manifestResources.map((resource) => [resource.identifier, resource]),
  );
  const owners = new Map<string, string[]>();
  const documents = parsed.assessmentTest ? [...parsed.items, parsed.assessmentTest] : parsed.items;
  const primary = new Set(documents.map((document) => document.manifestResourceIdentifier));
  for (const document of documents) {
    const paths = new Set(document.assetHrefs);
    const pending = new Set(
      document.manifestResourceIdentifier ? [document.manifestResourceIdentifier] : [],
    );
    for (const id of pending) {
      const resource = resources.get(id);
      if (!resource) continue;
      for (const file of resource.files) paths.add(file.href);
      for (const dependency of resource.dependencies)
        if (!primary.has(dependency)) pending.add(dependency);
    }
    for (const path of paths) {
      const list = owners.get(path) ?? [];
      list.push(document.href);
      owners.set(path, list);
    }
  }
  return owners;
}
