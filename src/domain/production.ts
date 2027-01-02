/**
 * Jobs on the shop floor: which department makes them, who runs them, and whether they are ready to run.
 *
 * An approved or paid quote becomes a job. A job is ready to run only when every check that applies to it
 * is done: paid, garments in, logo digitized (embroidery only), proof approved. Pure code over plain rows,
 * so it is easy to test; the database side is src/server/production-db.ts.
 */

// ---------------------------------------------------------------------------
// Departments
// ---------------------------------------------------------------------------

export const DEPARTMENTS = ["embroidery", "dtf", "screen-print"] as const;
export type Department = (typeof DEPARTMENTS)[number];

export const DEPARTMENT_LABELS: Record<Department, string> = {
  embroidery: "Embroidery",
  dtf: "DTF",
  "screen-print": "Screen printing",
};

/** Departments that take jobs today. Screen printing is defined but off until the shop runs it here. */
export const ACTIVE_DEPARTMENTS: readonly Department[] = ["embroidery", "dtf"];

export function isDepartment(value: unknown): value is Department {
  return typeof value === "string" && (DEPARTMENTS as readonly string[]).includes(value);
}

/** The department a quote's decoration method points to, or null when the quote doesn't say. */
export function suggestDepartment(decorationMethod: string | null): Department | null {
  if (decorationMethod === "embroidery") return "embroidery";
  if (decorationMethod === "dtf") return "dtf";
  return null;
}

// ---------------------------------------------------------------------------
// Settings the owner hasn't decided yet
// ---------------------------------------------------------------------------

export const DIGITIZE_TRIGGERS = ["approved", "paid"] as const;
export type DigitizeTrigger = (typeof DIGITIZE_TRIGGERS)[number];

export interface ProductionSettings {
  /** Staff id of the default person for embroidery jobs. Null: the active production person named Javier, if there is one. */
  embroideryPersonId: string | null;
  /** Staff id of the default person for DTF jobs. Null: nobody is suggested. */
  dtfPersonId: string | null;
  /** When a logo should go to the digitizer: once the quote is approved, or only once it is paid. */
  digitizeAt: DigitizeTrigger;
  /** Whether every embroidery job needs an approved proof before it runs. DTF jobs always do. */
  embroideryProofRequired: boolean;
}

export const DEFAULT_SETTINGS: ProductionSettings = {
  embroideryPersonId: null,
  dtfPersonId: null,
  digitizeAt: "paid",
  embroideryProofRequired: true,
};

/** The first name the brief gives for embroidery, used only while no embroidery person is set. */
export const EMBROIDERY_FALLBACK_FIRST_NAME = "javier";

export interface StaffOption {
  id: string;
  name: string;
  role: string;
  active: boolean;
}

/** The person suggested for a new job in this department, or null. Only active staff are ever suggested. */
export function suggestPerson(department: Department | null, settings: ProductionSettings, staff: readonly StaffOption[]): string | null {
  const active = staff.filter((person) => person.active);
  const byId = (id: string | null) => (id !== null && active.some((person) => person.id === id) ? id : null);
  if (department === "embroidery") {
    const set = byId(settings.embroideryPersonId);
    if (set !== null) return set;
    const named = active.filter((person) => firstName(person.name) === EMBROIDERY_FALLBACK_FIRST_NAME);
    // Only when the name points to one person: two people called Javier means nobody is guessed.
    return named.length === 1 ? named[0]!.id : null;
  }
  if (department === "dtf") return byId(settings.dtfPersonId);
  return null;
}

const firstName = (name: string) => name.trim().split(/\s+/)[0]?.toLowerCase() ?? "";

/** "Javier Rojas" to "Javier R." for tight table cells. */
export function shortName(name: string): string {
  const [first = "", ...rest] = name.trim().split(/\s+/);
  const last = rest.at(-1);
  return last ? `${first} ${last[0]!.toUpperCase()}.` : first;
}

// ---------------------------------------------------------------------------
// Readiness
// ---------------------------------------------------------------------------

/** What the checklist needs to know about one job. */
export interface JobFacts {
  department: Department | null;
  quoteStatus: string;
  paidAt: string | null;
  /** "customer-supplied", "we-supply" or null. */
  garmentSource: string | null;
  /** Marked by staff until purchasing is in the system. */
  garmentsOrderedAt: string | null;
  garmentsReceivedAt: string | null;
  /** True when a DST file is attached to the quote. */
  hasDst: boolean;
  proofApprovedAt: string | null;
}

export const CHECKS = ["paid", "garments", "digitized", "proof"] as const;
export type CheckKey = (typeof CHECKS)[number];

export const CHECK_LABELS: Record<CheckKey, string> = {
  paid: "Paid",
  garments: "Garments in",
  digitized: "Logo digitized",
  proof: "Proof approved",
};

export type WaitingReason =
  | "unpaid"
  | "garments-not-ordered"
  | "garments-ordered"
  | "customer-garments"
  | "digitize-after-payment"
  | "needs-dst"
  | "proof";

export interface Check {
  key: CheckKey;
  label: string;
  state: "done" | "waiting" | "not-needed";
  /** Why it is waiting, when it is. */
  reason: WaitingReason | null;
}

/** What a waiting card says, in the floor's words. */
export const WAITING_TEXT: Record<WaitingReason, string> = {
  unpaid: "Not paid yet",
  "garments-not-ordered": "Garments not ordered yet",
  "garments-ordered": "Garments ordered, not in yet",
  "customer-garments": "Customer's garments not dropped off",
  "digitize-after-payment": "Logo goes to the digitizer once paid",
  "needs-dst": "Logo at the digitizer · no DST yet",
  proof: "Customer hasn't approved the proof",
};

/** A short status for the office's table. */
export const WAITING_SHORT: Record<WaitingReason, string> = {
  unpaid: "Balance due",
  "garments-not-ordered": "Order garments",
  "garments-ordered": "Garments due",
  "customer-garments": "Garments due",
  "digitize-after-payment": "Balance due",
  "needs-dst": "At digitizer",
  proof: "Proof waiting",
};

export function proofRequired(department: Department | null, settings: ProductionSettings): boolean {
  return department !== "embroidery" || settings.embroideryProofRequired;
}

/** Whether the logo should be with the digitizer by now, under the owner's setting. */
export function digitizingDue(facts: Pick<JobFacts, "paidAt" | "quoteStatus">, settings: ProductionSettings): boolean {
  return settings.digitizeAt === "approved" ? true : facts.paidAt !== null;
}

export function checklist(facts: JobFacts, settings: ProductionSettings): Check[] {
  const check = (key: CheckKey, state: Check["state"], reason: WaitingReason | null = null): Check => ({ key, label: CHECK_LABELS[key], state, reason });
  const ownGarments = facts.garmentSource === "customer-supplied";
  return [
    facts.paidAt !== null ? check("paid", "done") : check("paid", "waiting", "unpaid"),
    facts.garmentsReceivedAt !== null
      ? check("garments", "done")
      : check("garments", "waiting", ownGarments ? "customer-garments" : facts.garmentsOrderedAt !== null ? "garments-ordered" : "garments-not-ordered"),
    facts.department !== "embroidery"
      ? check("digitized", "not-needed")
      : facts.hasDst
        ? check("digitized", "done")
        : check("digitized", "waiting", digitizingDue(facts, settings) ? "needs-dst" : "digitize-after-payment"),
    !proofRequired(facts.department, settings) ? check("proof", "not-needed") : facts.proofApprovedAt !== null ? check("proof", "done") : check("proof", "waiting", "proof"),
  ];
}

/** Ready to run only when every check that applies is done, and the job has a department. */
export function isReady(facts: JobFacts, settings: ProductionSettings): boolean {
  return facts.department !== null && checklist(facts, settings).every((item) => item.state !== "waiting");
}

/** Why a job isn't ready, in checklist order. Empty when it is. */
export function waitingOn(facts: JobFacts, settings: ProductionSettings): WaitingReason[] {
  return checklist(facts, settings).flatMap((item) => (item.reason !== null ? [item.reason] : []));
}

// ---------------------------------------------------------------------------
// Jobs as the pages see them
// ---------------------------------------------------------------------------

export type JobPhase = "waiting" | "ready" | "running" | "done";

export interface JobView {
  id: string;
  quoteId: string;
  /** Short reference for the floor: the first characters of the quote id. */
  ref: string;
  customer: string;
  title: string;
  /** The quote's needed-by date, ISO when it was given as a date. */
  due: string | null;
  department: Department | null;
  assigneeId: string | null;
  assigneeName: string | null;
  confirmed: boolean;
  phase: JobPhase;
  checks: Check[];
  waiting: WaitingReason[];
  startedAt: string | null;
  doneAt: string | null;
}

export function phaseOf(facts: JobFacts, times: { startedAt: string | null; doneAt: string | null }, settings: ProductionSettings): JobPhase {
  if (times.doneAt !== null) return "done";
  if (times.startedAt !== null) return "running";
  return isReady(facts, settings) ? "ready" : "waiting";
}

export const jobRef = (quoteId: string) => quoteId.replaceAll("-", "").slice(0, 6).toUpperCase();

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** True when the job is not done and its needed-by date is before today. */
export function isOverdue(job: Pick<JobView, "due" | "phase">, today: string): boolean {
  return job.phase !== "done" && job.due !== null && ISO_DATE.test(job.due) && job.due < today;
}

/** Soonest due first; jobs without a readable date last; then by reference so the order is stable. */
export function byDue(a: Pick<JobView, "due" | "ref">, b: Pick<JobView, "due" | "ref">): number {
  const dateA = a.due !== null && ISO_DATE.test(a.due) ? a.due : null;
  const dateB = b.due !== null && ISO_DATE.test(b.due) ? b.due : null;
  if (dateA !== dateB) {
    if (dateA === null) return 1;
    if (dateB === null) return -1;
    return dateA < dateB ? -1 : 1;
  }
  return a.ref.localeCompare(b.ref);
}

export interface JobFilter {
  department: Department | null;
  /** A staff id, or "none" for jobs nobody is assigned to. */
  person: string | null;
}

export function matchesFilter(job: Pick<JobView, "department" | "assigneeId">, filter: JobFilter): boolean {
  if (filter.department !== null && job.department !== filter.department) return false;
  if (filter.person === "none") return job.assigneeId === null;
  if (filter.person !== null && job.assigneeId !== filter.person) return false;
  return true;
}

// ---------------------------------------------------------------------------
// What a waiting job is blocked on, for the floor's filter
// ---------------------------------------------------------------------------

/** The kinds of blocker the floor can filter waiting jobs by. No choice means all of them. */
export const BLOCKERS = ["payment", "garments", "artwork"] as const;
export type Blocker = (typeof BLOCKERS)[number];

export const BLOCKER_LABELS: Record<Blocker, string> = {
  payment: "Payment",
  garments: "Garments",
  artwork: "Artwork / proof",
};

/** Which kind of blocker each waiting reason is. A logo held until payment still lacks its DST, so it is artwork. */
export const REASON_BLOCKER: Record<WaitingReason, Blocker> = {
  unpaid: "payment",
  "garments-not-ordered": "garments",
  "garments-ordered": "garments",
  "customer-garments": "garments",
  "digitize-after-payment": "artwork",
  "needs-dst": "artwork",
  proof: "artwork",
};

export function isBlocker(value: unknown): value is Blocker {
  return typeof value === "string" && (BLOCKERS as readonly string[]).includes(value);
}

/** The kinds of blocker a job is waiting on, once each, in BLOCKERS order. */
export function blockersOf(job: Pick<JobView, "waiting">): Blocker[] {
  const kinds = new Set(job.waiting.map((reason) => REASON_BLOCKER[reason]));
  return BLOCKERS.filter((kind) => kinds.has(kind));
}

/**
 * Whether a job belongs in the waiting list under a blocker filter. No filter keeps every waiting job; a filter
 * keeps a job that waits on that kind of blocker, whatever else it waits on. Jobs that aren't waiting never match.
 */
export function matchesBlocker(job: Pick<JobView, "phase" | "waiting">, blocker: Blocker | null): boolean {
  if (job.phase !== "waiting") return false;
  return blocker === null || blockersOf(job).includes(blocker);
}

/** How many waiting jobs each filter choice would show. A job on several blockers counts under each of them. */
export function blockerCounts(jobs: readonly Pick<JobView, "phase" | "waiting">[]): Record<Blocker | "all", number> {
  const waiting = jobs.filter((job) => job.phase === "waiting");
  const counts = { all: waiting.length, payment: 0, garments: 0, artwork: 0 };
  for (const job of waiting) for (const kind of blockersOf(job)) counts[kind] += 1;
  return counts;
}

// ---------------------------------------------------------------------------
// The office's Today page
// ---------------------------------------------------------------------------

export interface TodayCounts {
  openJobs: number;
  overdue: number;
  ready: number;
  running: number;
  waiting: number;
}

export function todayCounts(jobs: readonly JobView[], today: string): TodayCounts {
  const open = jobs.filter((job) => job.phase !== "done");
  return {
    openJobs: open.length,
    overdue: open.filter((job) => isOverdue(job, today)).length,
    ready: open.filter((job) => job.phase === "ready" || job.phase === "running").length,
    running: open.filter((job) => job.phase === "running").length,
    waiting: open.filter((job) => job.phase === "waiting").length,
  };
}

export type NeedKind = "confirm" | "unpaid" | "garments" | "digitize" | "proof";

export const NEED_TITLES: Record<NeedKind, string> = {
  confirm: "Confirm department and person",
  unpaid: "Unpaid balances",
  garments: "Garments not ordered",
  digitize: "Logos to digitize",
  proof: "Proofs waiting",
};

export interface Need {
  kind: NeedKind;
  jobs: JobView[];
}

/** What the office should do next, in this order. Done jobs never appear; empty groups are left out. */
export function needsYou(jobs: readonly JobView[]): Need[] {
  const open = jobs.filter((job) => job.phase !== "done").sort(byDue);
  const groups: Need[] = [
    { kind: "confirm", jobs: open.filter((job) => !job.confirmed) },
    { kind: "unpaid", jobs: open.filter((job) => job.waiting.includes("unpaid")) },
    { kind: "garments", jobs: open.filter((job) => job.waiting.includes("garments-not-ordered")) },
    { kind: "digitize", jobs: open.filter((job) => job.waiting.includes("needs-dst")) },
    { kind: "proof", jobs: open.filter((job) => job.waiting.includes("proof")) },
  ];
  return groups.filter((group) => group.jobs.length > 0);
}

/** One status per row of the Due next table: overdue wins, then the job's phase, then its first reason. */
export function rowStatus(job: JobView, today: string): { label: string; tone: "danger" | "good" | "info" | "notice" } {
  if (isOverdue(job, today)) return { label: "Overdue", tone: "danger" };
  if (job.phase === "running") return { label: "Running", tone: "info" };
  if (job.phase === "ready") return { label: "Ready to run", tone: "good" };
  const first = job.waiting[0];
  if (first === undefined) return { label: "Pick a department", tone: "notice" };
  return { label: WAITING_SHORT[first], tone: first === "needs-dst" ? "info" : "notice" };
}
