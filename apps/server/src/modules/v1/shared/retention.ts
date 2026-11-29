/**
 * Retention arithmetic shared by the prune job and its tests (ADR 033).
 * Keeping the cutoff a pure function makes "which rows does the job delete"
 * testable without a database or a clock.
 */

export const DAY_MS = 86_400_000;

export function retentionCutoff(now: Date, days: number): Date {
  return new Date(now.getTime() - days * DAY_MS);
}
