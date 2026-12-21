/**
 * The bookkeeping and tax to-do list on the Finance tab. Pure: give it today's date (business time zone,
 * YYYY-MM-DD) and the tasks already marked done, and it lists what is due around now.
 *
 * Dates checked 2026-12-21:
 * - California sales and use tax, quarterly filers: return and payment due the last day of the month after
 *   the quarter (CDTFA). Quarterly prepay filers also prepay on the 24th of the first two months.
 * - Form 1099-NEC to contractors and the IRS: January 31. For payments made in 2026 on, only contractors
 *   paid $2,000 or more in the year need one (it was $600 before).
 * - Estimated tax for a calendar-year C corporation (federal Form 1120-W, California Form 100-ES):
 *   the 15th of April, June, September and December.
 * - Corporate return for a calendar-year C corporation (federal Form 1120, California Form 100): April 15.
 * A due date on a weekend or holiday moves to the next business day; this list shows the calendar date.
 * If the business becomes an S corporation the tax dates change: ask the tax preparer.
 */

export type FinanceCadence = "weekly" | "monthly" | "quarterly" | "yearly";

export interface FinanceTaskDefinition {
  key: string;
  title: string;
  detail: string;
  cadence: FinanceCadence;
}

export const FINANCE_TASKS: readonly FinanceTaskDefinition[] = [
  {
    key: "categorize",
    title: "Categorize new bank and card transactions in QuickBooks",
    detail: "Banking › For review. Give each transaction a category, or match it to an invoice or bill. Ask before guessing on Zelles to people.",
    cadence: "weekly",
  },
  {
    key: "reconcile",
    title: "Reconcile last month's statements",
    detail: "Checking, savings and each credit card: match QuickBooks to the statement's ending balance.",
    cadence: "monthly",
  },
  {
    key: "sales-tax",
    title: "File and pay the California sales tax return",
    detail: "CDTFA online services. Covers the quarter that just ended. On quarterly prepay, prepayments are also due on the 24th.",
    cadence: "quarterly",
  },
  {
    key: "estimated-tax",
    title: "Pay corporate estimated tax (federal and California)",
    detail: "For a C corporation. Confirm the amount with the tax preparer.",
    cadence: "quarterly",
  },
  {
    key: "1099-nec",
    title: "Send 1099-NEC forms to contractors",
    detail: "Every contractor paid $2,000 or more last year (digitizers, designers, outside shops). Collect a W-9 from each first.",
    cadence: "yearly",
  },
  {
    key: "tax-return",
    title: "Corporate tax return due (federal 1120, California 100)",
    detail: "Send the tax preparer last year's books after December is reconciled. An extension moves the return, not the payment.",
    cadence: "yearly",
  },
];

export type FinanceTaskStatus = "done" | "overdue" | "due-soon" | "upcoming";

export interface FinanceTask {
  key: string;
  /** Which week, month, quarter or year this is for, e.g. "2026-W51", "2026-11", "2026-Q4", "2026". */
  period: string;
  periodLabel: string;
  title: string;
  detail: string;
  due: string;
  daysLeft: number;
  status: FinanceTaskStatus;
}

/** Days ahead counted as "due soon". */
export const DUE_SOON_DAYS = 14;

const DAY_MS = 86_400_000;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function toDate(iso: string): Date {
  const parsed = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) throw new Error(`Not a date: ${iso}`);
  return parsed;
}
const iso = (date: Date) => date.toISOString().slice(0, 10);
const ymd = (year: number, month: number, day: number) => iso(new Date(Date.UTC(year, month - 1, day)));
const addDays = (date: Date, days: number) => new Date(date.getTime() + days * DAY_MS);
/** Last day of a month (1-12). */
const monthEnd = (year: number, month: number) => ymd(year, month + 1, 0);
const daysBetween = (from: string, to: string) => Math.round((toDate(to).getTime() - toDate(from).getTime()) / DAY_MS);

/** ISO week: the week's Monday and its "YYYY-Www" label. */
function isoWeek(date: Date): { monday: Date; id: string } {
  const weekday = (date.getUTCDay() + 6) % 7;
  const monday = addDays(date, -weekday);
  const thursday = addDays(monday, 3);
  const year = thursday.getUTCFullYear();
  const week = Math.floor((thursday.getTime() - Date.UTC(year, 0, 1)) / DAY_MS / 7) + 1;
  return { monday, id: `${year}-W${String(week).padStart(2, "0")}` };
}

interface Occurrence {
  period: string;
  periodLabel: string;
  due: string;
}

/** Each task's occurrences from a few months back to a few months ahead, so missed ones still show. */
function occurrences(task: FinanceTaskDefinition, today: Date): Occurrence[] {
  const year = today.getUTCFullYear();
  const found: Occurrence[] = [];
  switch (task.cadence) {
    case "weekly": {
      // This week and the two before, due each Friday.
      for (const back of [2, 1, 0]) {
        const { monday, id } = isoWeek(addDays(today, -7 * back));
        found.push({ period: id, periodLabel: `Week of ${MONTHS[monday.getUTCMonth()]} ${monday.getUTCDate()}`, due: iso(addDays(monday, 4)) });
      }
      break;
    }
    case "monthly": {
      // Statements for the month before, due on the 10th.
      for (let back = 3; back >= 0; back -= 1) {
        const dueMonth = new Date(Date.UTC(year, today.getUTCMonth() - back + 1, 1));
        const statement = new Date(Date.UTC(dueMonth.getUTCFullYear(), dueMonth.getUTCMonth() - 1, 1));
        const sy = statement.getUTCFullYear();
        const sm = statement.getUTCMonth() + 1;
        found.push({
          period: `${sy}-${String(sm).padStart(2, "0")}`,
          periodLabel: `${MONTHS[sm - 1]} ${sy}`,
          due: ymd(dueMonth.getUTCFullYear(), dueMonth.getUTCMonth() + 1, 10),
        });
      }
      break;
    }
    case "quarterly": {
      for (const y of [year - 1, year, year + 1]) {
        for (const q of [1, 2, 3, 4]) {
          if (task.key === "sales-tax") {
            // Return for the quarter, due the last day of the month after it ends.
            const lastMonth = q * 3;
            const dueYear = lastMonth === 12 ? y + 1 : y;
            const dueMonth = lastMonth === 12 ? 1 : lastMonth + 1;
            found.push({ period: `${y}-Q${q}`, periodLabel: `Q${q} ${y}`, due: monthEnd(dueYear, dueMonth) });
          } else {
            // Estimated tax installments: Apr 15, Jun 15, Sep 15, Dec 15 of the tax year.
            const month = [4, 6, 9, 12][q - 1] ?? 4;
            found.push({ period: `${y}-Q${q}`, periodLabel: `${ordinal(q)} payment for ${y}`, due: ymd(y, month, 15) });
          }
        }
      }
      break;
    }
    case "yearly": {
      for (const y of [year - 1, year, year + 1]) {
        // Both yearly tasks are for the year before the due date.
        const due = task.key === "1099-nec" ? ymd(y, 1, 31) : ymd(y, 4, 15);
        found.push({ period: String(y - 1), periodLabel: `${y - 1} tax year`, due });
      }
      break;
    }
  }
  return found;
}

function ordinal(n: number): string {
  return ["1st", "2nd", "3rd", "4th"][n - 1] ?? `${n}th`;
}

/** How far back a missed task keeps showing, and how far ahead a task appears. */
const WINDOW: Record<FinanceCadence, { back: number; ahead: number }> = {
  weekly: { back: 14, ahead: 7 },
  monthly: { back: 75, ahead: 31 },
  quarterly: { back: 75, ahead: 75 },
  yearly: { back: 75, ahead: 120 },
};

export const doneKey = (key: string, period: string) => `${key}:${period}`;

/**
 * The to-do list for today: missed tasks first, then by due date. A done task stays on the list (marked done)
 * until its due date has passed. `done` holds doneKey(key, period) for each task marked done.
 */
export function financeTasks(today: string, done: ReadonlySet<string>): FinanceTask[] {
  const todayDate = toDate(today);
  const tasks: FinanceTask[] = [];
  for (const definition of FINANCE_TASKS) {
    const window = WINDOW[definition.cadence];
    for (const occurrence of occurrences(definition, todayDate)) {
      const daysLeft = daysBetween(today, occurrence.due);
      if (daysLeft < -window.back || daysLeft > window.ahead) continue;
      const isDone = done.has(doneKey(definition.key, occurrence.period));
      if (isDone && daysLeft < 0) continue;
      const status: FinanceTaskStatus = isDone ? "done" : daysLeft < 0 ? "overdue" : daysLeft <= DUE_SOON_DAYS ? "due-soon" : "upcoming";
      tasks.push({ key: definition.key, period: occurrence.period, periodLabel: occurrence.periodLabel, title: definition.title, detail: definition.detail, due: occurrence.due, daysLeft, status });
    }
  }
  const rank: Record<FinanceTaskStatus, number> = { overdue: 0, "due-soon": 1, upcoming: 2, done: 3 };
  return tasks.sort((a, b) => rank[a.status] - rank[b.status] || a.due.localeCompare(b.due) || a.key.localeCompare(b.key));
}

/** True when (key, period) is a task the list would show today, so a form can't mark made-up tasks. */
export function isListedTask(today: string, key: string, period: string): boolean {
  return financeTasks(today, new Set()).some((task) => task.key === key && task.period === period);
}
