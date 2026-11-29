/**
 * Number of calendar days in the inclusive range `from`..`to` (a 31-day range from the 1st to the 31st is 31).
 *
 * The reports screen builds `from` at 00:00:00 and `to` at 23:59:59, so dividing the raw millisecond difference by a day
 * gives 30.99999 for that range; rounding it and adding 1 produced 32 and the chart and CSV listed the day before `from`.
 * Counting by calendar day (time of day dropped, DST-safe because of the rounding of whole days) gives the right number.
 */
export function inclusiveDays(from: Date, to: Date): number {
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const wholeDays = Math.round((startOfDay(to) - startOfDay(from)) / 86_400_000);
  return Math.max(1, wholeDays + 1);
}
