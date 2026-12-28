/**
 * EOS (Traction) tools for the leadership team: Scorecard, Rocks, Issues, To-dos, the Level 10 meeting,
 * the V/TO and the Accountability Chart. Pure logic only; storage is in src/server/eos-db.ts.
 */

export const MAX_TITLE = 200;

// ---------------------------------------------------------------------------
// Access: the owner sees every tool and chooses which ones each Integrator sees.
// ---------------------------------------------------------------------------

export const EOS_TOOLS = ["scorecard", "rocks", "issues", "todos", "l10", "vto", "accountability"] as const;
export type EosTool = (typeof EOS_TOOLS)[number];
export const EOS_TOOL_LABELS: Record<EosTool, string> = {
  scorecard: "Scorecard",
  rocks: "Rocks",
  issues: "Issues",
  todos: "To-dos",
  l10: "Level 10 meeting",
  vto: "V/TO",
  accountability: "Accountability Chart",
};

/** What a new Integrator sees until the owner changes it. */
export const DEFAULT_INTEGRATOR_TOOLS: readonly EosTool[] = ["todos"];

/** Stored or submitted tool names, kept only when they are tools, in the usual order. */
export function readTools(values: readonly unknown[]): EosTool[] {
  return EOS_TOOLS.filter((tool) => values.includes(tool));
}
export const MAX_BODY = 4000;

// ---------------------------------------------------------------------------
// Dates: weeks start on Monday, quarters are calendar quarters, all on the shop's calendar (YYYY-MM-DD).
// ---------------------------------------------------------------------------

const DAY = 86_400_000;
const toTime = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
const toIso = (time: number) => new Date(time).toISOString().slice(0, 10);

export const isIsoDate = (value: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(value) && toIso(toTime(value)) === value;

export function addDays(iso: string, days: number): string {
  return toIso(toTime(iso) + days * DAY);
}

/** The Monday of the week a day falls in. */
export function weekStart(iso: string): string {
  const weekday = new Date(toTime(iso)).getUTCDay(); // 0 Sunday
  return addDays(iso, -((weekday + 6) % 7));
}

/** The Monday of the week before: the week a Level 10 reviews. */
export const lastWeekOf = (today: string): string => weekStart(addDays(today, -7));

/** The Mondays of the last `count` weeks, oldest first, ending with the week of `today`. */
export function recentWeeks(today: string, count: number): string[] {
  const last = weekStart(today);
  return Array.from({ length: count }, (_, index) => addDays(last, (index - count + 1) * 7));
}

export type Quarter = `${number}-Q${1 | 2 | 3 | 4}`;

export const isQuarter = (value: string): value is Quarter => /^\d{4}-Q[1-4]$/.test(value);

export function quarterOf(iso: string): Quarter {
  return `${Number(iso.slice(0, 4))}-Q${(Math.floor((Number(iso.slice(5, 7)) - 1) / 3) + 1) as 1 | 2 | 3 | 4}`;
}

export function nextQuarter(quarter: Quarter): Quarter {
  const year = Number(quarter.slice(0, 4));
  const number = Number(quarter.slice(-1));
  return number === 4 ? `${year + 1}-Q1` : `${year}-Q${(number + 1) as 1 | 2 | 3 | 4}`;
}

export function previousQuarter(quarter: Quarter): Quarter {
  const year = Number(quarter.slice(0, 4));
  const number = Number(quarter.slice(-1));
  return number === 1 ? `${year - 1}-Q4` : `${year}-Q${(number - 1) as 1 | 2 | 3 | 4}`;
}

/** The last day of a quarter: when its Rocks are due. */
export function quarterEnd(quarter: Quarter): string {
  const year = Number(quarter.slice(0, 4));
  const number = Number(quarter.slice(-1));
  const firstOfNext = number === 4 ? `${year + 1}-01-01` : `${year}-${String(number * 3 + 1).padStart(2, "0")}-01`;
  return addDays(firstOfNext, -1);
}

export const quarterLabel = (quarter: Quarter): string => `Q${quarter.slice(-1)} ${quarter.slice(0, 4)}`;

/** "Dec 28" for a day. */
export function shortDate(iso: string): string {
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(toTime(iso)));
}

// ---------------------------------------------------------------------------
// Scorecard
// ---------------------------------------------------------------------------

export const GOAL_DIRECTIONS = ["at-least", "at-most"] as const;
export type GoalDirection = (typeof GOAL_DIRECTIONS)[number];
export const GOAL_LABELS: Record<GoalDirection, string> = { "at-least": "At least", "at-most": "At most" };

export const UNITS = ["number", "dollars", "percent"] as const;
export type Unit = (typeof UNITS)[number];
export const UNIT_LABELS: Record<Unit, string> = { number: "Number", dollars: "Dollars", percent: "Percent" };

export interface Measurable {
  id: string;
  title: string;
  /** The person accountable for the number: a staff id or "owner". */
  who: string;
  goal: number;
  direction: GoalDirection;
  unit: Unit;
}

/** Whether a week's number met its goal. Null when nothing was entered. */
export function onGoal(measurable: Pick<Measurable, "goal" | "direction">, value: number | null): boolean | null {
  if (value === null) return null;
  return measurable.direction === "at-least" ? value >= measurable.goal : value <= measurable.goal;
}

export function formatValue(value: number, unit: Unit): string {
  const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(value);
  if (unit === "dollars") return value < 0 ? `-$${number.slice(1)}` : `$${number}`;
  return unit === "percent" ? `${number}%` : number;
}

export function goalText(measurable: Pick<Measurable, "goal" | "direction" | "unit">): string {
  return `${measurable.direction === "at-least" ? "≥" : "≤"} ${formatValue(measurable.goal, measurable.unit)}`;
}

/** "1,250", "$1,250.50", "85%" or "" typed into a cell, as a number. Undefined when it can't be one. */
export function readNumber(typed: string): number | null | undefined {
  const cleaned = typed.trim().replace(/[$,%\s]/g, "");
  if (cleaned === "") return null;
  if (!/^-?\d+(\.\d+)?$/.test(cleaned)) return undefined;
  const value = Number(cleaned);
  return Number.isFinite(value) && Math.abs(value) < 1e12 ? value : undefined;
}

// ---------------------------------------------------------------------------
// Rocks
// ---------------------------------------------------------------------------

export const ROCK_STATUSES = ["on-track", "off-track", "done", "not-done"] as const;
export type RockStatus = (typeof ROCK_STATUSES)[number];
export const ROCK_LABELS: Record<RockStatus, string> = { "on-track": "On track", "off-track": "Off track", done: "Done", "not-done": "Not done" };

/** "3 of 5 done (60%)" for the quarter. EOS aims for 80% or more. */
export function rockCompletion(statuses: RockStatus[]): { done: number; total: number; percent: number | null } {
  const done = statuses.filter((status) => status === "done").length;
  return { done, total: statuses.length, percent: statuses.length === 0 ? null : Math.round((done / statuses.length) * 100) };
}

// ---------------------------------------------------------------------------
// To-dos and issues
// ---------------------------------------------------------------------------

/** A to-do is due seven days after it is made, as in EOS. */
export const TODO_DAYS = 7;

export interface TodoState {
  due: string;
  doneOn: string | null;
}

export const isTodoLate = (todo: TodoState, today: string): boolean => todo.doneOn === null && todo.due < today;

/**
 * The to-do completion rate for the week before a meeting: of the to-dos due in the 7 days up to `today`,
 * how many were done by their due date. EOS aims for 90% or more. Null when none were due.
 */
export function todoCompletion(todos: TodoState[], today: string): { done: number; total: number; percent: number | null } {
  const from = addDays(today, -TODO_DAYS);
  const due = todos.filter((todo) => todo.due > from && todo.due <= today);
  const done = due.filter((todo) => todo.doneOn !== null && todo.doneOn <= todo.due).length;
  return { done, total: due.length, percent: due.length === 0 ? null : Math.round((done / due.length) * 100) };
}

export const ISSUE_LISTS = ["short-term", "long-term"] as const;
export type IssueList = (typeof ISSUE_LISTS)[number];
export const ISSUE_LIST_LABELS: Record<IssueList, string> = { "short-term": "This quarter", "long-term": "Long-term" };

// ---------------------------------------------------------------------------
// Level 10 meeting
// ---------------------------------------------------------------------------

export const L10_AGENDA = [
  { key: "segue", label: "Segue", minutes: 5, help: "Each person shares one personal and one business best from the week." },
  { key: "scorecard", label: "Scorecard", minutes: 5, help: "Read each number: on or off. Anything off drops to the Issues list." },
  { key: "rocks", label: "Rock review", minutes: 5, help: "Each Rock: on track or off track. Off-track Rocks drop to the Issues list." },
  { key: "headlines", label: "Customer and employee headlines", minutes: 5, help: "Good and bad news in one sentence. Anything to discuss drops to the Issues list." },
  { key: "todos", label: "To-do list", minutes: 5, help: "Each to-do: done or not done. Aim for 90% done." },
  { key: "ids", label: "IDS", minutes: 60, help: "Pick the top three issues. Identify, Discuss, Solve, one at a time, most important first." },
  { key: "conclude", label: "Conclude", minutes: 5, help: "Recap new to-dos, decide on any messages to send, and rate the meeting 1 to 10." },
] as const;

export const L10_MINUTES = L10_AGENDA.reduce((total, part) => total + part.minutes, 0);

/** A meeting rating, 1 to 10. Null when it can't be one. */
export function readRating(typed: string): number | null {
  const value = Number(typed.trim());
  return Number.isInteger(value) && value >= 1 && value <= 10 ? value : null;
}

export function averageRating(ratings: number[]): number | null {
  if (ratings.length === 0) return null;
  return Math.round((ratings.reduce((total, rating) => total + rating, 0) / ratings.length) * 10) / 10;
}

// ---------------------------------------------------------------------------
// V/TO
// ---------------------------------------------------------------------------

export const VTO_FIELDS = [
  { key: "core-values", side: "vision", label: "Core values", help: "Three to seven rules for how everyone here behaves. One per line." },
  { key: "core-focus", side: "vision", label: "Core focus", help: "Purpose, cause or passion, and the niche: what the business does best." },
  { key: "ten-year-target", side: "vision", label: "10-year target", help: "One big, long-range goal." },
  { key: "target-market", side: "vision", label: "Marketing strategy: target market", help: "Who the ideal customer is: where they are, what they are like, what they need." },
  { key: "three-uniques", side: "vision", label: "Marketing strategy: three uniques", help: "Three things that set the shop apart, together." },
  { key: "proven-process", side: "vision", label: "Marketing strategy: proven process", help: "The steps every customer goes through, from first contact to delivery." },
  { key: "guarantee", side: "vision", label: "Marketing strategy: guarantee", help: "The promise to customers, if there is one." },
  { key: "three-year-picture", side: "traction", label: "3-year picture", help: "Date, revenue, profit, measurables, and what the shop looks like then." },
  { key: "one-year-plan", side: "traction", label: "1-year plan", help: "Date, revenue, profit, measurables, and three to seven goals for the year." },
  { key: "quarterly-rocks", side: "traction", label: "Quarterly Rocks", help: "Company Rocks for this quarter are kept on the Rocks page." },
] as const;

export type VtoKey = (typeof VTO_FIELDS)[number]["key"];
export const VTO_KEYS = VTO_FIELDS.map((field) => field.key) as VtoKey[];

// ---------------------------------------------------------------------------
// Accountability Chart
// ---------------------------------------------------------------------------

export interface Seat {
  id: string;
  title: string;
  /** Who sits in the seat, as typed. Empty while it is open. */
  person: string;
  /** Five or so roles, one per line. */
  duties: string;
  parentId: string | null;
  position: number;
}

export interface SeatNode extends Seat {
  children: SeatNode[];
}

/** Seats as a tree. A seat whose parent is missing, or that would loop back on itself, goes at the top. */
export function seatTree(seats: Seat[]): SeatNode[] {
  const byId = new Map(seats.map((seat) => [seat.id, { ...seat, children: [] as SeatNode[] }]));
  const roots: SeatNode[] = [];
  const reachesItself = (seat: Seat): boolean => {
    const seen = new Set<string>([seat.id]);
    let parent = seat.parentId;
    while (parent !== null) {
      if (seen.has(parent)) return true;
      seen.add(parent);
      parent = byId.get(parent)?.parentId ?? null;
    }
    return false;
  };
  for (const node of byId.values()) {
    const parent = node.parentId === null ? undefined : byId.get(node.parentId);
    if (parent && !reachesItself(node)) parent.children.push(node);
    else roots.push(node);
  }
  const sort = (nodes: SeatNode[]) => {
    nodes.sort((a, b) => a.position - b.position || a.title.localeCompare(b.title));
    nodes.forEach((node) => sort(node.children));
  };
  sort(roots);
  return roots;
}

/** The seats a seat may report to: any but itself and those under it. */
export function possibleParents(seats: Seat[], id: string): Seat[] {
  const under = new Set<string>([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const seat of seats) {
      if (seat.parentId !== null && under.has(seat.parentId) && !under.has(seat.id)) {
        under.add(seat.id);
        grew = true;
      }
    }
  }
  return seats.filter((seat) => !under.has(seat.id));
}

export const splitLines = (text: string): string[] =>
  text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "");
