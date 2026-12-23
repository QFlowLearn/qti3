import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, realpath, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const qtiRoot = process.env.QTI3_EXTERNAL_QTI_DIR;
if (!qtiRoot) throw new Error("QTI3_EXTERNAL_QTI_DIR is required.");
const output =
  process.env.QTI3_CERTIFICATION_OUTPUT_DIR ??
  (await mkdtemp(join(tmpdir(), "qti3-certification-")));
await mkdir(output, { recursive: true, mode: 0o700 });
const realOutput = await realpath(output);
const relation = relative(await realpath(root), realOutput);
if (relation !== ".." && !relation.startsWith(`..${sep}`) && !isAbsolute(relation))
  throw new Error("Certification evidence must be stored outside the repository.");
const reportPath = join(realOutput, "basic-import-items.json");
const cli = join(root, "packages/cli/dist/index.js");
const args = [cli, "certification", "import-basic-items", "--qti-root", resolve(qtiRoot)];
const result = spawnSync(process.execPath, args, {
  cwd: root,
  encoding: "utf8",
  maxBuffer: 16 * 1024 * 1024,
});
await writeFile(reportPath, result.stdout, { mode: 0o600 });
await writeFile(
  join(realOutput, "runner-stderr.log"),
  result.error ? String(result.error) : result.stderr,
  { mode: 0o600 },
);
if (result.error || !result.stdout.trim())
  throw new Error(`Import evidence failed. Inspect the private reports in ${realOutput}.`);
const report = JSON.parse(result.stdout);
const notedRows = report.coverage.rows.filter((row) => row.note);
const notes = Object.groupBy(notedRows, (row) => row.note);
const { node, platform, arch } = report.identity.environment;
const summary = [
  "# Basic IMPORT item evidence",
  "",
  `Scope: ${report.targetLevel} ${report.targetCapability} — ${report.targetScope} (${report.runScope})`,
  `Collected: ${report.identity.collectedAt} on ${platform}/${arch}, Node ${node}`,
  `Candidate: ${report.identity.producer.revision ?? "unavailable"}`,
  `Clean candidate: ${report.identity.producer.clean}`,
  `Version: ${report.identity.producer.version ?? "unavailable"}`,
  `Runtime SHA-256: ${report.identity.producer.runtimeSha256 ?? "unavailable"}`,
  `Conformance revision: ${report.identity.source.revision ?? "unavailable"}`,
  `Matches reviewed source: ${report.identity.source.matchesReviewedSource}. Inputs unchanged: ${report.identity.source.inputsUnchanged}.`,
  `Checklist SHA-256: ${report.identity.source.workbookSha256 ?? "unavailable"}`,
  "",
  `Checklist rows: ${report.coverage.required} required, ${report.coverage.exercised} exercised, ${report.coverage.passed} passed, ${report.coverage.failed} failed, ${report.coverage.missing} missing.`,
  `Executed ${report.checked} cases across ${report.packages.length} packages. Reported failures: ${report.failed}.`,
  `Validator evidence: ${report.validatorEvidence?.status ?? "not supplied"}.`,
  `Human review pending for ${notedRows.length} rows with ${Object.keys(notes).length} distinct checklist notes.`,
  `Automated evidence ready: ${report.automatedEvidenceReady}.`,
  "",
  "This is local evidence, not a certification decision.",
  "",
  "## Submission clarification notes",
  "",
  ...Object.entries(notes).map(
    ([note, rows]) => `- Worksheet rows ${rows.map((row) => row.row).join(", ")} — ${note}`,
  ),
  "",
  "## Acceptance crosswalk",
  "",
  "| Worksheet row | Authored AC ID | Evidence cases | Result |",
  "| --- | --- | --- | --- |",
  ...report.coverage.rows.map(
    (row) => `| ${row.row} | ${row.originalAcId} | ${row.caseIds.join(", ")} | ${row.status} |`,
  ),
  "",
].join("\n");
await writeFile(join(realOutput, "basic-import-items-summary.md"), summary, { mode: 0o600 });
const checked = spawnSync(
  process.execPath,
  [
    cli,
    "certification",
    "check-import-report",
    "--qti-root",
    resolve(qtiRoot),
    "--saved-report",
    reportPath,
  ],
  { cwd: root, encoding: "utf8", maxBuffer: 16 * 1024 * 1024 },
);
await writeFile(join(realOutput, "report-check.json"), checked.stdout, { mode: 0o600 });
if (result.status !== 0 || checked.status !== 0)
  throw new Error(
    `The evidence is not reproducible or ready for automated evidence collection. Inspect ${realOutput}.`,
  );
console.log(`Verified private evidence: ${realOutput}`);
