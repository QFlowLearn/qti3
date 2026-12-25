import type {
  QtiMigrationDiagnostic,
  QtiMigrationDiagnosticSeverity,
  QtiMigrationResult,
  QtiMigrationSourceFormat,
} from "./types.js";

/** Only input failures are converted to migration diagnostics. */
export class MigrationInputError extends Error {
  constructor(
    readonly issue: QtiMigrationDiagnostic,
    options?: ErrorOptions,
  ) {
    super(issue.message, options);
  }
}

export function inputIssue(error: unknown): QtiMigrationDiagnostic {
  if (!(error instanceof MigrationInputError)) throw error;
  return error.issue;
}

export function diagnostic(
  code: string,
  severity: QtiMigrationDiagnosticSeverity,
  message: string,
  options: {
    readonly path?: string | undefined;
    readonly sourceFormat?: QtiMigrationSourceFormat | undefined;
  } = {},
): QtiMigrationDiagnostic {
  return { code, severity, message, ...options };
}

export function hasErrors(diagnostics: readonly QtiMigrationDiagnostic[]): boolean {
  return diagnostics.some((entry) => entry.severity === "error");
}

export function aggregateMigrationDiagnostics(
  migration: QtiMigrationResult,
  extraDiagnostics: readonly QtiMigrationDiagnostic[] = [],
): readonly QtiMigrationDiagnostic[] {
  return [
    ...migration.diagnostics,
    ...migration.items.flatMap((item) => item.diagnostics),
    ...extraDiagnostics,
  ];
}
