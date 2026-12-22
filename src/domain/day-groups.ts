import { BUSINESS_TIME_ZONE } from "@/config/pricing";

export interface DayGroup<T> {
  /** The calendar day at the shop, as YYYY-MM-DD. */
  day: string;
  label: string;
  items: T[];
}

const dayAtShop = (date: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: BUSINESS_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);

/** Days are named from the calendar date alone, so they are handled as UTC midnights: clock changes can't shift them. */
const atMidnight = (day: string) => new Date(`${day}T00:00:00Z`);

function dayLabel(day: string, today: string): string {
  const daysAgo = Math.round((atMidnight(today).getTime() - atMidnight(day).getTime()) / 86_400_000);
  if (daysAgo === 0) return "Today";
  if (daysAgo === 1) return "Yesterday";
  const sameYear = day.slice(0, 4) === today.slice(0, 4);
  return new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", ...(sameYear ? {} : { year: "numeric" }), timeZone: "UTC" }).format(atMidnight(day));
}

/** Splits a list, already newest first, into days at the shop. The order is kept. */
export function groupByDay<T>(items: T[], at: (item: T) => string | Date, now: Date): DayGroup<T>[] {
  const today = dayAtShop(now);
  const groups = new Map<string, DayGroup<T>>();
  for (const item of items) {
    const day = dayAtShop(new Date(at(item)));
    const group = groups.get(day) ?? { day, label: dayLabel(day, today), items: [] };
    group.items.push(item);
    groups.set(day, group);
  }
  return [...groups.values()];
}
