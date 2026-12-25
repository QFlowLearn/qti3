import { decodeUtf8 } from "@longsightgroup/qti3-core";
import type { MigratableManifest, MigratableManifestResource, MigrationEntry } from "./source.js";
import { diagnostic, inputIssue } from "./diagnostics.js";
import type { QtiMigrationDiagnostic, QtiMigrationSourceFormat } from "./types.js";
import { attr, findAllDescendantsByLocalName, localName, parseXml } from "./xml.js";

function migrationEntryForHref(
  entriesByPath: ReadonlyMap<string, MigrationEntry>,
  href: string,
): MigrationEntry | undefined {
  return entriesByPath.get(href) ?? entriesByPath.get(href.replace(/^\.\//, ""));
}

export function selectPackageItemHrefs(
  sourceFormat: QtiMigrationSourceFormat,
  manifest: MigratableManifest,
  entriesByPath: ReadonlyMap<string, MigrationEntry>,
  diagnostics: QtiMigrationDiagnostic[] = [],
): readonly string[] {
  if (sourceFormat === "qti12") return qti12ItemHrefs(manifest, entriesByPath, diagnostics);
  return resourceHrefs(manifest.resources, "item");
}

function qti12ItemHrefs(
  manifest: MigratableManifest,
  entriesByPath: ReadonlyMap<string, MigrationEntry>,
  diagnostics: QtiMigrationDiagnostic[],
): readonly string[] {
  const resourcesByIdentifier = new Map(
    manifest.resources.map((resource) => [resource.identifier, resource]),
  );
  const selected: string[] = [];
  const selectedSet = new Set<string>();
  const embedded: string[] = [];
  let hasItemRefs = false;

  for (const resource of manifest.resources) {
    if (!resource.href || resource.kind !== "qti12-container") continue;
    const entry = migrationEntryForHref(entriesByPath, resource.href);
    if (!entry?.text) continue;
    let root;
    try {
      root = parseXml(entry.text, resource.href).documentElement;
    } catch (error) {
      diagnostics.push({ ...inputIssue(error), sourceFormat: "qti12" });
      continue;
    }
    const itemRefs = findAllDescendantsByLocalName(root, "itemref");
    if (localName(root) !== "questestinterop") continue;
    if (findAllDescendantsByLocalName(root, "item").length > 0) embedded.push(resource.href);
    hasItemRefs ||= itemRefs.length > 0;

    for (const itemRef of itemRefs) {
      const linkRefIdentifier = attr(itemRef, "linkrefid") ?? undefined;
      let href;
      try {
        href = resolveQti12ItemHref(linkRefIdentifier, resourcesByIdentifier, entriesByPath);
      } catch (error) {
        diagnostics.push({ ...inputIssue(error), sourceFormat: "qti12" });
        continue;
      }
      if (!href) {
        diagnostics.push(
          diagnostic(
            "package_itemref_unresolved",
            "error",
            linkRefIdentifier
              ? `Cannot resolve itemref ${linkRefIdentifier} to a QTI item resource.`
              : "QTI itemref is missing linkrefid.",
            { path: resource.href, sourceFormat: "qti12" },
          ),
        );
      } else if (!selectedSet.has(href)) {
        selectedSet.add(href);
        selected.push(href);
      }
    }
  }

  if (hasItemRefs) return selected;
  return unique([...embedded, ...resourceHrefs(manifest.resources, "item")]);
}

function resolveQti12ItemHref(
  linkRefIdentifier: string | undefined,
  resourcesByIdentifier: ReadonlyMap<string, MigratableManifestResource>,
  entriesByPath: ReadonlyMap<string, MigrationEntry>,
): string | undefined {
  if (!linkRefIdentifier) return undefined;
  const resource = resourcesByIdentifier.get(linkRefIdentifier);
  if (!resource?.href || (resource.kind !== "item" && resource.kind !== "qti12-container")) {
    return undefined;
  }
  return containsItemXml(entriesByPath, resource.href) ? resource.href : undefined;
}

function containsItemXml(
  entriesByPath: ReadonlyMap<string, MigrationEntry>,
  href: string,
): boolean {
  const entry = migrationEntryForHref(entriesByPath, href);
  if (!entry?.text) return true;
  const root = parseXml(entry.text, href).documentElement;
  return localName(root) === "item" || findAllDescendantsByLocalName(root, "item").length > 0;
}

function resourceHrefs(
  resources: readonly MigratableManifestResource[],
  kind: MigratableManifestResource["kind"],
): readonly string[] {
  return resources.flatMap((resource) =>
    resource.kind === kind && resource.href ? [resource.href] : [],
  );
}

function unique(values: readonly string[]): readonly string[] {
  return [...new Set(values)];
}

// New Quizzes can declare ID/ID.xml but ship only a Common Cartridge
// placeholder and a separate, scored assessment outside the manifest.
export function canvasAssessmentCopy(
  entry: MigrationEntry | undefined,
  identifier: string,
): string | undefined {
  if (!entry) return undefined;
  try {
    const xml = decodeUtf8(entry.bytes);
    const root = parseXml(xml, entry.path).documentElement;
    const assessments = findAllDescendantsByLocalName(root, "assessment");
    const assessment = assessments[0];
    if (
      localName(root) !== "questestinterop" ||
      assessments.length !== 1 ||
      !assessment ||
      assessment.parentNode !== root ||
      attr(assessment, "ident") !== identifier
    )
      return undefined;
    const items = findAllDescendantsByLocalName(root, "item");
    if (
      items.length &&
      items.length === findAllDescendantsByLocalName(assessment, "item").length &&
      !findAllDescendantsByLocalName(root, "itemref").length
    )
      return xml;
    return undefined;
  } catch {
    // An unreadable copy cannot replace the missing resource.
    return undefined;
  }
}
