// The remex day. A day starts at 4:00 local time, so late night belongs to the
// day before: 2026-12-10 at 01:30 is still the day 2026-12-09.

/** A remex day as "YYYY-MM-DD", such as "2026-12-09". */
export type Day = string & { readonly __brand: "Day" };

/** The local hour when a new day starts. */
export const DAY_START_HOUR = 4;

/** What time it is. Passed in, so tests set the time. */
export interface Clock {
  now(): Date;
}

export const systemClock: Clock = { now: () => new Date() };

const pad = (n: number) => String(n).padStart(2, "0");

/** The calendar date of `date` in local time, as "YYYY-MM-DD". */
function localDate(date: Date): Day {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` as Day;
}

/** The remex day that `time` belongs to. */
export function dayOf(time: Date): Day {
  // Step back by a calendar day, not by 24 hours, so a change to or from
  // summer time cannot move the day.
  if (time.getHours() >= DAY_START_HOUR) return localDate(time);
  return localDate(new Date(time.getFullYear(), time.getMonth(), time.getDate() - 1));
}

/** Days from `from` to `to`: daysBetween("2026-12-09", "2026-12-11") -> 2. Negative when `to` is earlier. */
export function daysBetween(from: Day, to: Day): number {
  const utc = (day: Day) => Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)));
  return Math.round((utc(to) - utc(from)) / 86_400_000);
}

/** The day `count` days before `day`: daysBefore("2026-12-11", 6) -> "2026-12-05". */
export function daysBefore(day: Day, count: number): Day {
  return localDate(new Date(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)) - count, 12));
}

/** Whether `day` is one of the `count` days up to `today`, today included. */
export function withinDays(day: Day, today: Day, count: number): boolean {
  const ago = daysBetween(day, today);
  return ago >= 0 && ago < count;
}

/** "today", "yesterday", or "14 days ago". */
export function daysAgoLine(day: Day, today: Day): string {
  const days = daysBetween(day, today);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  return `${days} days ago`;
}

/** The local time as "HH:MM", such as "09:10". */
export function clockTime(time: Date): string {
  return `${pad(time.getHours())}:${pad(time.getMinutes())}`;
}

/**
 * When `day` starts and when it ends, as local times: 4:00 on its date, and
 * 4:00 on the next date. The end is the start of the next day, not part of it.
 */
export function dayRange(day: Day): { from: Date; to: Date } {
  const [y, m, d] = [Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10))];
  return { from: new Date(y, m, d, DAY_START_HOUR), to: new Date(y, m, d + 1, DAY_START_HOUR) };
}
