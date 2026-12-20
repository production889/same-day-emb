/**
 * What a customer's deadline actually means (stage 3, docs/ORDER_STATE.md).
 *
 * "Before Dec 25" and "by Dec 25" are different promises: the first must be in hand on Dec 24 at the
 * latest. The customer's words are kept as said, and the latest acceptable date is worked out
 * separately. Anything that can't be read for sure is marked for a question rather than guessed.
 */

export type DeadlineKind = "by" | "before" | "on" | "asap" | "unknown";

export interface DeadlineTerms {
  /** The customer's words, unchanged. */
  said: string;
  kind: DeadlineKind;
  /** The date the customer named (YYYY-MM-DD), or null. */
  namedDate: string | null;
  /** Whether the named date itself is acceptable. Null when there is no named date. */
  boundary: "inclusive" | "exclusive" | null;
  /** The last date the order may be in hand. */
  latestAcceptable: string | null;
  /** "hard" when they said it must be met, "preferred" when they gave a backup or said ideally. */
  firmness: "hard" | "preferred" | "unknown";
  /** A later date they would accept if the preferred one can't be met. */
  backup: { said: string; latestAcceptable: string } | null;
  /** The time zone the dates are in: the one they named, else the shop's. */
  timeZone: string;
  timeZoneStated: boolean;
  /** Things to ask before the deadline can be relied on. Empty when it is clear. */
  clarify: string[];
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

const ZONES: Array<[RegExp, string]> = [
  [/\b(pacific|pst|pdt|pt)\b/i, "America/Los_Angeles"],
  [/\b(mountain|mst|mdt|mt)\b/i, "America/Denver"],
  [/\b(central|cst|cdt|ct)\b/i, "America/Chicago"],
  [/\b(eastern|est|edt|et)\b/i, "America/New_York"],
];

/** Holidays whose date people mean differently: Christmas may mean the 24th or the 25th. */
const AMBIGUOUS_HOLIDAYS = /\b(christmas|xmas|thanksgiving|new year'?s|easter|memorial day|labor day|black friday)\b/i;

function iso(year: number, month: number, day: number): string | null {
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return date.toISOString().slice(0, 10);
}

export function addDaysIso(isoDate: string, days: number): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** The first date in the text: 2026-12-25, 12/25, 12/25/2026, Dec 25, December 25th. A date with no year is the next one on or after today. */
export function findDate(text: string, todayIso: string): string | null {
  const isoMatch = /\b(\d{4})-(\d{2})-(\d{2})\b/.exec(text);
  if (isoMatch) return iso(Number(isoMatch[1]), Number(isoMatch[2]), Number(isoMatch[3]));

  const thisYear = Number(todayIso.slice(0, 4));
  const nextOnOrAfter = (month: number, day: number): string | null => {
    const candidate = iso(thisYear, month, day);
    if (candidate === null) return null;
    return candidate >= todayIso ? candidate : iso(thisYear + 1, month, day);
  };

  const slash = /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/.exec(text);
  if (slash) {
    const month = Number(slash[1]);
    const day = Number(slash[2]);
    if (slash[3] === undefined) return nextOnOrAfter(month, day);
    const year = Number(slash[3].length === 2 ? `20${slash[3]}` : slash[3]);
    return iso(year, month, day);
  }

  const named = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b(?:,?\s*(\d{4}))?/i.exec(text);
  if (named) {
    const month = MONTHS.indexOf((named[1] ?? "").slice(0, 3).toLowerCase()) + 1;
    const day = Number(named[2]);
    return named[3] === undefined ? nextOnOrAfter(month, day) : iso(Number(named[3]), month, day);
  }
  return null;
}

function kindOf(text: string): DeadlineKind {
  if (/\b(asap|as soon as possible|right away|rush it)\b/i.test(text)) return "asap";
  if (/\b(before|prior to|ahead of)\b/i.test(text)) return "before";
  if (/\b(by|no later than|at the latest|latest)\b/i.test(text)) return "by";
  if (/\b(on|for)\b/i.test(text)) return "on";
  return "unknown";
}

function latestFor(kind: DeadlineKind, date: string): string {
  return kind === "before" ? addDaysIso(date, -1) : date;
}

/**
 * Reads a deadline as the customer wrote it. The result is a reading for the order state, never a
 * promise: whether the date can be met is decided by `checkTiming`.
 */
export function readDeadline(said: string, todayIso: string, shopTimeZone: string): DeadlineTerms {
  const zone = ZONES.find(([pattern]) => pattern.test(said));
  const clarify: string[] = [];
  // "the 20th, or the 23rd at the latest" / "ideally Dec 20, Dec 23 at the latest": a preferred date and a backup.
  const [first, second] = splitBackup(said);

  const firstKind = kindOf(first);
  // A preferred date given with a backup ("Dec 20, Dec 23 at the latest") is a target to meet by.
  const kind = firstKind === "unknown" && second !== null ? "by" : firstKind;
  const namedDate = findDate(first, todayIso);
  if (AMBIGUOUS_HOLIDAYS.test(said) && namedDate === null) clarify.push("which date they mean by the holiday, and whether it must arrive before it or by it");
  if (kind === "asap") clarify.push("the latest date that still works for them, since ASAP has no date");
  if (kind !== "asap" && namedDate === null && !clarify.length) clarify.push("the date they need it in hand");
  if (namedDate !== null && namedDate < todayIso) clarify.push("the date, because it has already passed");
  if (kind === "unknown" && namedDate !== null) clarify.push("whether the date itself is acceptable or it must arrive before it");

  let backup: DeadlineTerms["backup"] = null;
  if (second !== null) {
    const backupDate = findDate(second, todayIso);
    const backupKind = kindOf(second);
    if (backupDate !== null) backup = { said: second.trim(), latestAcceptable: latestFor(backupKind === "unknown" ? "by" : backupKind, backupDate) };
  }

  const boundary = namedDate === null ? null : kind === "before" ? "exclusive" : kind === "by" || kind === "on" ? "inclusive" : null;
  const latestAcceptable = namedDate === null || kind === "unknown" ? null : latestFor(kind, namedDate);
  const preferred = backup !== null || /\b(ideally|preferably|hopefully|if possible|would be nice)\b/i.test(said);
  const hard = /\b(must|need(ed)? (it )?by|has to|absolutely|no later than|hard deadline|event is)\b/i.test(said);

  return {
    said,
    kind,
    namedDate,
    boundary,
    latestAcceptable,
    firmness: preferred ? "preferred" : hard ? "hard" : "unknown",
    backup,
    timeZone: zone?.[1] ?? shopTimeZone,
    timeZoneStated: zone !== undefined,
    clarify,
  };
}

function splitBackup(said: string): [string, string | null] {
  const match = /^(.*?)(?:,?\s*\b(?:or|but|otherwise|worst case|backup)\b)(.*)$/i.exec(said);
  if (match && findDate(match[2] ?? "", "1970-01-01") !== null) return [match[1] ?? said, match[2] ?? null];
  // "Dec 20, Dec 23 at the latest"
  const latest = /^(.*?),\s*([^,]*\bat the latest\b.*)$/i.exec(said);
  if (latest) return [latest[1] ?? said, latest[2] ?? null];
  return [said, null];
}

// ---------------------------------------------------------------------------
// Can it be met?
// ---------------------------------------------------------------------------

/**
 * The shop's production calendar. Every value is null until the owner supplies it; with any needed value
 * missing, timing stays unconfirmed and goes to staff. Nothing here may be guessed.
 */
export interface ProductionCalendar {
  /** Working days from an approved order with artwork to ready, by method. */
  leadDays: { embroidery: number | null; dtf: number | null };
  /** Orders approved after this local hour (0-23) start the next day. */
  dailyCutoffHour: number | null;
  /** Extra days when the shop orders the blanks. */
  blankDeliveryDays: number | null;
  /** Shipping days in transit, when shipping. */
  shippingDays: number | null;
  /** When the figures above were last confirmed (YYYY-MM-DD). Older than `staleAfterDays` counts as unknown. */
  confirmedOn: string | null;
  staleAfterDays: number;
}

export interface TimingInput {
  terms: DeadlineTerms | null;
  methods: Array<"embroidery" | "dtf">;
  shopSupplies: boolean;
  fulfillment: "pickup" | "shipping" | null;
  /** Stock is confirmed for every garment the shop supplies. */
  stockConfirmed: boolean;
  todayIso: string;
  /** The local hour now, in the shop's time zone. */
  hourNow: number;
}

export type TimingResult =
  | { status: "feasible"; earliestReady: string; latestAcceptable: string }
  | { status: "not-feasible"; earliestReady: string; latestAcceptable: string }
  | { status: "unconfirmed"; reasons: string[] };

/** Whether the deadline can be met from the calendar. Missing or stale data gives "unconfirmed", never a promise. */
export function checkTiming(input: TimingInput, calendar: ProductionCalendar): TimingResult {
  const reasons: string[] = [];
  const { terms } = input;
  if (terms === null) reasons.push("no deadline yet");
  else {
    if (terms.clarify.length > 0) reasons.push(...terms.clarify.map((item) => `ask ${item}`));
    if (terms.latestAcceptable === null) reasons.push("no latest acceptable date");
  }
  if (calendar.confirmedOn === null) reasons.push("production calendar not set by the owner");
  else if (addDaysIso(calendar.confirmedOn, calendar.staleAfterDays) < input.todayIso) reasons.push("production calendar out of date");
  if (input.methods.length === 0) reasons.push("decoration method unknown");
  const leads = input.methods.map((method) => calendar.leadDays[method]);
  if (leads.some((lead) => lead === null)) reasons.push("lead time not set for every method");
  if (calendar.dailyCutoffHour === null) reasons.push("daily cutoff not set");
  if (input.shopSupplies && !input.stockConfirmed) reasons.push("garment stock not confirmed");
  if (input.shopSupplies && calendar.blankDeliveryDays === null) reasons.push("blank delivery time not set");
  if (input.fulfillment === null) reasons.push("pickup or shipping not chosen");
  if (input.fulfillment === "shipping" && calendar.shippingDays === null) reasons.push("shipping time not set");
  if (reasons.length > 0 || terms === null || terms.latestAcceptable === null) return { status: "unconfirmed", reasons };

  const startsTomorrow = input.hourNow >= (calendar.dailyCutoffHour ?? 0);
  const days =
    (startsTomorrow ? 1 : 0) +
    Math.max(...leads.map((lead) => lead ?? 0)) +
    (input.shopSupplies ? (calendar.blankDeliveryDays ?? 0) : 0) +
    (input.fulfillment === "shipping" ? (calendar.shippingDays ?? 0) : 0);
  // Calendar days: weekends and holidays are not modelled yet, so a feasible answer is still for staff to confirm.
  const earliestReady = addDaysIso(input.todayIso, days);
  return earliestReady <= terms.latestAcceptable
    ? { status: "feasible", earliestReady, latestAcceptable: terms.latestAcceptable }
    : { status: "not-feasible", earliestReady, latestAcceptable: terms.latestAcceptable };
}
