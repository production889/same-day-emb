import { dueState } from "./quote-queue";

const TONE = {
  overdue: "text-danger",
  today: "text-notice",
  soon: "text-notice",
  later: "text-slate",
} as const;

/** How close a needed-by date is: overdue, due today, due soon. Nothing for a missing or unreadable date. */
export function DueBadge({ date, today }: { date: string | null; today: string }) {
  const due = dueState(date, today);
  if (due.kind === "none" || due.kind === "unreadable") return null;
  return (
    <p className={`mt-0.5 flex items-center gap-1.5 text-sm font-medium ${TONE[due.kind]}`}>
      {due.kind === "overdue" || due.kind === "today" || due.kind === "soon" ? <span aria-hidden="true" className="size-1.5 rounded-full bg-current" /> : null}
      {due.label}
    </p>
  );
}
