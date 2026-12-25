import { BUSINESS_TIME_ZONE } from "@/config/pricing";
import { DEPARTMENT_LABELS, shortName, type JobView } from "@/domain/production";

/** Pieces the Today page, the floor and the quote page share. */

export const TONE_CLASSES = {
  danger: "bg-danger/15 text-danger",
  good: "bg-lime/15 text-lime",
  info: "bg-raised text-foreground",
  notice: "bg-notice/15 text-notice",
} as const;

export function Pill({ tone, children }: { tone: keyof typeof TONE_CLASSES; children: React.ReactNode }) {
  return <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-sm font-semibold whitespace-nowrap ${TONE_CLASSES[tone]}`}>{children}</span>;
}

export function departmentName(job: Pick<JobView, "department">): string {
  return job.department === null ? "Not set" : DEPARTMENT_LABELS[job.department];
}

/** "Javier E.", with "suggested" while nobody has confirmed it. */
export function assigneeText(job: Pick<JobView, "assigneeName" | "confirmed">): string {
  if (job.assigneeName === null) return job.confirmed ? "Nobody" : "No suggestion";
  return job.confirmed ? shortName(job.assigneeName) : `${shortName(job.assigneeName)} (suggested)`;
}

/** "Dec 18" for a date, the words as given otherwise, "No date" for none. */
export function shortDay(iso: string | null): string {
  if (iso === null || iso.trim() === "") return "No date";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));
}

/** "Monday, December 21" on the shop's calendar. */
export function longToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: BUSINESS_TIME_ZONE }).format(now);
}

export function greeting(now: Date = new Date()): string {
  const hour = Number(new Intl.DateTimeFormat("en-US", { hour: "numeric", hourCycle: "h23", timeZone: BUSINESS_TIME_ZONE }).format(now));
  return hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
}
