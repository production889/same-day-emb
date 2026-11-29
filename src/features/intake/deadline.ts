import type { TimeOfDay } from "@/domain/project";

export const DEADLINE_PRESETS = ["today", "tomorrow", "three-days", "custom"] as const;
export type DeadlinePreset = (typeof DEADLINE_PRESETS)[number];

export const DEADLINE_PRESET_LABELS: Record<DeadlinePreset, string> = {
  today: "Today",
  tomorrow: "Tomorrow",
  "three-days": "In 3 days",
  custom: "Pick a date",
};

export const TIME_OF_DAY_LABELS: Record<TimeOfDay, string> = {
  morning: "Morning",
  midday: "Midday",
  "end-of-day": "End of day",
};

const PRESET_OFFSET_DAYS: Record<Exclude<DeadlinePreset, "custom">, number> = {
  today: 0,
  tomorrow: 1,
  "three-days": 3,
};

/** Furthest date the picker accepts. Longer lead times are not "rush". */
export const MAX_DEADLINE_DAYS_AHEAD = 180;

/** Local-calendar YYYY-MM-DD (not UTC — a deadline is a local date). */
export function toIsoDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function addDays(date: Date, days: number): Date {
  const next = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  next.setDate(next.getDate() + days);
  return next;
}

export function isRealIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number) as [number, number, number];
  const date = new Date(year, month - 1, day);
  return (
    date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day
  );
}

export function resolveDeadlineDate(
  preset: DeadlinePreset,
  customDate: string,
  today: Date,
): string | null {
  if (preset === "custom") return isRealIsoDate(customDate) ? customDate : null;
  return toIsoDate(addDays(today, PRESET_OFFSET_DAYS[preset]));
}

export function formatDeadline(isoDate: string, timeOfDay: TimeOfDay | null): string {
  const [year, month, day] = isoDate.split("-").map(Number) as [number, number, number];
  const formatted = new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
  }).format(new Date(year, month - 1, day));
  return timeOfDay ? `${formatted}, ${TIME_OF_DAY_LABELS[timeOfDay].toLowerCase()}` : formatted;
}
