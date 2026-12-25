import { ConvexError } from "convex/values";

// Loan dates are calendar days as "YYYY-MM-DD" strings, start and end both
// included. Strings in this form sort the same way as the dates they name.

export const MAX_LOAN_DAYS = 30;

/** Today in UTC as "YYYY-MM-DD". Only call from mutations and actions. */
export function todayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

export function assertIsoDate(value: string, field: string) {
  const ok =
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
  if (!ok) throw new ConvexError(`${field} must be a date like 2027-01-31.`);
}

/** The date `days` after (or before, if negative) a "YYYY-MM-DD" date. */
export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

/** Number of days in the range, both ends included. */
export function daysInRange(start: string, end: string): number {
  const ms = Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`);
  return Math.round(ms / 86_400_000) + 1;
}

/** True if two inclusive ranges share at least one day. */
export function rangesOverlap(
  a: { startDate: string; endDate: string },
  b: { startDate: string; endDate: string },
): boolean {
  return a.startDate <= b.endDate && b.startDate <= a.endDate;
}
