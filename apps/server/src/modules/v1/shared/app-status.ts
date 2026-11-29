/**
 * App lifecycle shared by the apps module and the operator console (M9).
 *
 * The status list is the contract: a developer never sets `status` directly.
 * Publication is automatic when a release passes its checks (task 8);
 * suspension and revocation are operator actions (task 14), and a revoked app
 * is final. Keeping the table here lets both modules agree without importing
 * each other (ADR 007).
 */

export const APP_STATUSES = ["DRAFT", "PUBLISHED", "SUSPENDED", "REVOKED"] as const;
export type AppStatus = (typeof APP_STATUSES)[number];

const APP_TRANSITIONS: Record<AppStatus, readonly AppStatus[]> = {
  DRAFT: ["PUBLISHED", "REVOKED"],
  PUBLISHED: ["SUSPENDED", "REVOKED"],
  SUSPENDED: ["PUBLISHED", "REVOKED"],
  REVOKED: [],
};

export const canTransitionAppStatus = (from: AppStatus, to: AppStatus) =>
  from !== to && APP_TRANSITIONS[from].includes(to);

export const isAppStatus = (value: string): value is AppStatus =>
  (APP_STATUSES as readonly string[]).includes(value);
