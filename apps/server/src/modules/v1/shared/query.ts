/**
 * Query helpers shared by the read routes (M9 task 11).
 *
 * `days` is the one window parameter: 1–90 days, 30 by default. Parsing it in
 * one place keeps analytics and crashes on the same rule.
 */

import { z } from "zod";

/** The read window shared by analytics and crashes: 1–90 days, 30 default. */
export const WINDOW_DAYS = { default: 30, min: 1, max: 90 } as const;

export function clampDays(value: number): number {
  if (!Number.isFinite(value)) return WINDOW_DAYS.default;
  const whole = Math.trunc(value);
  return Math.min(WINDOW_DAYS.max, Math.max(WINDOW_DAYS.min, whole));
}

export const daysQuery = z.coerce
  .number()
  .int()
  .min(WINDOW_DAYS.min)
  .max(WINDOW_DAYS.max)
  .default(WINDOW_DAYS.default);

export function daysFrom(url: URL): number {
  return daysQuery.parse(url.searchParams.get("days") ?? undefined);
}

/** A query object without empty values, so `?action=` means "no filter". */
export function queryObject(url: URL): Record<string, string> {
  const value: Record<string, string> = {};
  for (const [key, entry] of url.searchParams) {
    if (entry !== "") value[key] = entry;
  }
  return value;
}
