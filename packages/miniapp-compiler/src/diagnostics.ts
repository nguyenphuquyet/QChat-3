/**
 * Compiler diagnostics. Every diagnostic names the file, the 1-based line and
 * column, a registry error code and an explanation, as section 6 requires.
 */

import type { ErrorCode } from "@qchat/miniapp-contracts";

export interface SourceLocation {
  file: string;
  line: number;
  column: number;
  offset: number;
}

/**
 * A diagnostic is an error unless it is explicitly a warning. Warnings are
 * collected so a caller can see them, but they never fail a build: a value
 * that cannot be rendered (WXML_RENDER_WARNING) must not stop the other pages
 * or the package from being produced.
 */
export type DiagnosticSeverity = "error" | "warning";

export interface Diagnostic {
  code: ErrorCode;
  message: string;
  file: string;
  line: number;
  column: number;
  severity?: DiagnosticSeverity;
}

export type CompileResult<T> =
  | { ok: true; value: T; diagnostics: Diagnostic[] }
  | { ok: false; diagnostics: Diagnostic[] };

export function diagnostic(code: ErrorCode, message: string, at: SourceLocation, severity?: DiagnosticSeverity): Diagnostic {
  return {
    code,
    message,
    file: at.file,
    line: at.line,
    column: at.column,
    severity: severity ?? (code === "WXML_RENDER_WARNING" ? "warning" : "error"),
  };
}

export function hasErrors(diagnostics: readonly Diagnostic[]): boolean {
  return diagnostics.some((entry) => (entry.severity ?? "error") === "error");
}

export function formatDiagnostic(entry: Diagnostic): string {
  return `${entry.file}:${entry.line}:${entry.column} ${entry.code} ${entry.message}`;
}
