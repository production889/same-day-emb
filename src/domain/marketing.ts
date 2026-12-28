/**
 * Marketing videos and how far along each one is. Pure rules; the database side is src/server/marketing-db.ts.
 *
 *   not-started -> filming -> editing -> scheduled -> posted
 *
 * The stages, and grouping by month, follow the "Content Planner" sheet this replaced.
 */

import { parseCsv } from "./customer-import";
import { businessToday } from "./pricing";

export const VIDEO_STATUSES = ["not-started", "filming", "editing", "scheduled", "posted"] as const;
export type VideoStatus = (typeof VIDEO_STATUSES)[number];

export const VIDEO_LABELS: Record<VideoStatus, string> = {
  "not-started": "Not started",
  filming: "Filming",
  editing: "Editing",
  scheduled: "Schedule post",
  posted: "Posted",
};

export const PLATFORMS = ["Instagram", "TikTok", "YouTube", "SDE Facebook"] as const;
export const STYLES = ["Trendy", "Production", "Educational", "Sales", "Style", "BTS", "Interviews", "Carousels"] as const;

export const MAX_TITLE = 200;
export const MAX_CAPTION = 5000;

export interface VideoDetails {
  title: string;
  link: string | null;
  status: VideoStatus;
  /** The month it is planned for, as "2026-12". Null for older posts kept without one. */
  month: string | null;
  postedOn: string | null;
  /** The day it should be posted by. */
  due: string | null;
  /** Who does the next step. Anyone, with a login or not. */
  assignedTo: string | null;
  styles: string[];
  people: string[];
  platforms: string[];
  caption: string | null;
  onScreen: string | null;
}

/** The stage after this one, or null once posted. */
export const nextStatus = (status: VideoStatus): VideoStatus | null => VIDEO_STATUSES[VIDEO_STATUSES.indexOf(status) + 1] ?? null;

export const isMonth = (value: string): boolean => /^20\d{2}-(0[1-9]|1[0-2])$/.test(value);

/** As in the sheet, a posted video counts in the month it went out, and otherwise in the month it is planned for. */
export const monthOf = (video: Pick<VideoDetails, "month" | "postedOn">): string | null => video.postedOn?.slice(0, 7) ?? video.month;

/** "December 2026", or "Older posts" for none. */
export function monthLabel(month: string | null): string {
  if (month === null) return "Older posts";
  return new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-01T00:00:00Z`));
}

/** Past its due date and still not posted. The due date itself is not late. */
export const isLate = (video: Pick<VideoDetails, "status" | "due">, today: string): boolean => video.due !== null && video.due < today && video.status !== "posted";

/** Soonest due first, then the ones without a date in the order they came. */
export const byDue = <T extends Pick<VideoDetails, "due">>(videos: T[]): T[] => [...videos].sort((a, b) => (a.due ?? "9999").localeCompare(b.due ?? "9999"));

/**
 * "12 days in this stage", counted on the shop's calendar. When it was already in the stage before anyone
 * recorded it, only the least it can be is known: "12+ days". Null when there is nothing true to say yet.
 */
export function timeInStage(video: { status: VideoStatus; stageSince: string; stageExact: boolean }, now: Date = new Date()): string | null {
  if (video.status === "posted") return null;
  const day = (date: Date) => Date.parse(`${businessToday(date)}T00:00:00Z`);
  const days = Math.max(0, Math.round((day(now) - day(new Date(video.stageSince))) / 86_400_000));
  if (days === 0) return video.stageExact ? "In this stage since today" : null;
  return `${days}${video.stageExact ? "" : "+"} ${days === 1 && video.stageExact ? "day" : "days"} in this stage`;
}

/** The name as it is already written, so "juliet" and "Juliet" stay one person. Null when empty. */
export function sameName(typed: string, known: string[]): string | null {
  const name = clean(typed).slice(0, 60);
  // A dash would be read as "nobody" by the board's filter.
  return name.replace(/-/g, "") === "" ? null : (known.find((other) => other.toLowerCase() === name.toLowerCase()) ?? name);
}

export type StatusCounts = Record<VideoStatus, number>;

export function countByStatus(videos: Array<Pick<VideoDetails, "status">>): StatusCounts {
  const counts: StatusCounts = { "not-started": 0, filming: 0, editing: 0, scheduled: 0, posted: 0 };
  for (const video of videos) counts[video.status] += 1;
  return counts;
}

/** Every month that has videos, plus the ones given, oldest first. Older posts come first of all. */
export function byMonth(videos: Array<Pick<VideoDetails, "status" | "month" | "postedOn">>, always: string[] = []): Array<{ month: string | null; total: number; counts: StatusCounts }> {
  const months = [...new Set([...always, ...videos.map(monthOf)])].sort((a, b) => (a ?? "").localeCompare(b ?? ""));
  return months.map((month) => {
    const inMonth = videos.filter((video) => monthOf(video) === month);
    return { month, total: inMonth.length, counts: countByStatus(inMonth) };
  });
}

/** Only web addresses become links, so nothing typed can run in the page. Null when it isn't one. */
export function webLink(typed: string): string | null {
  try {
    const url = new URL(typed.trim());
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
}

/** Invisible characters the sheet's drop-downs leave in empty cells, and doubled spaces. */
const clean = (text: string | undefined) => (text ?? "").replace(/[\u200B-\u200D\uFEFF]/g, "").replace(/\s+/g, " ").trim();

/** "JR, Juliet,, jr" to ["JR", "Juliet"]. */
export function splitList(typed: string): string[] {
  const seen = new Map<string, string>();
  for (const item of typed.split(",").map((part) => clean(part).slice(0, 40))) if (item !== "" && !seen.has(item.toLowerCase())) seen.set(item.toLowerCase(), item);
  return [...seen.values()].slice(0, 20);
}

// ---------------------------------------------------------------------------
// Bringing the sheet in
// ---------------------------------------------------------------------------

const SHEET_STATUSES: Record<string, VideoStatus> = {
  "": "not-started",
  "not started": "not-started",
  filming: "filming",
  editing: "editing",
  "schedule post": "scheduled",
  scheduled: "scheduled",
  posted: "posted",
};
const SHEET_PLATFORMS: Record<string, string> = { tiktok: "TikTok", yt: "YouTube", youtube: "YouTube", instagram: "Instagram", "sde facebook": "SDE Facebook", "same day facebook": "SDE Facebook" };
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

/** "JAvier" and "javier" to "Javier". Initials like JR stay as they are. */
const personName = (name: string) => (name.length <= 3 && name === name.toUpperCase() ? name : name.charAt(0).toUpperCase() + name.slice(1).toLowerCase());

/** "12/5/2026", "Dec 5, 2026" or "2026-12-05" to "2026-12-05". Null when it isn't a full date. */
export function sheetDate(text: string): string | null {
  const numbers = (found: RegExpExecArray | null, order: [number, number, number]) => (found === null ? null : order.map((place) => Number(found[place])));
  const words = /^([a-z]{3,9})\.? (\d{1,2}),? (\d{4})$/i.exec(text);
  const [year = 0, month = 0, day = 0] =
    numbers(/^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text), [1, 2, 3]) ??
    numbers(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text), [3, 1, 2]) ??
    (words ? [Number(words[3]), MONTHS.findIndex((name) => name.startsWith((words[1] ?? "").toLowerCase())) + 1, Number(words[2])] : []);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (month < 1 || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return date.toISOString().slice(0, 10);
}

export interface SheetPlan {
  videos: VideoDetails[];
  /** Rows brought in with something left out, in words. */
  warnings: string[];
}

/**
 * Reads one Content Planner tab saved as CSV. Rows belong to the month heading above them. Null when the
 * file doesn't have the planner's columns.
 */
export function readPlanner(csv: string): SheetPlan | null {
  const raw = parseCsv(csv);
  const rows = raw.map((row) => row.map(clean));
  const head = rows.findIndex((row) => row.some((cell) => /^video links?$/i.test(cell)) && row.some((cell) => /^status$/i.test(cell)));
  const heads = rows[head];
  if (heads === undefined) return null;
  const column = (name: RegExp) => heads.findIndex((cell) => name.test(cell));
  // The first column's heading differs between the tabs ("Context", "r"), so it is found by place.
  const at = { title: 0, link: column(/^video links?$/i), style: column(/^style$/i), people: column(/^actors?$/i), status: column(/^status$/i), posted: column(/^date posted$/i), platforms: column(/^platforms?$/i), caption: column(/^bottom captions?$/i), onScreen: column(/^on screen captions?$/i) };

  const videos: VideoDetails[] = [];
  const warnings: string[] = [];
  let month: string | null = null;
  for (const [index, row] of rows.entries()) {
    if (index <= head) continue;
    const cell = (name: keyof typeof at) => (at[name] === -1 ? "" : (row[at[name]] ?? ""));
    // Captions keep their line breaks.
    const longText = (name: "caption" | "onScreen") => (cell(name) === "" ? null : (raw[index]?.[at[name]] ?? "").trim().slice(0, MAX_CAPTION));
    const title = cell("title");
    const typedLink = cell("link");
    if (title === "" && typedLink === "") continue;
    const alone = row.every((value, place) => place === at.title || value === "");
    const heading = /^[^a-z0-9]*([a-z]+) (20\d{2})$/i.exec(title);
    const headingMonth = MONTHS.indexOf((heading?.[1] ?? "").toLowerCase());
    if (alone && heading && headingMonth !== -1) {
      month = `${heading[2]}-${String(headingMonth + 1).padStart(2, "0")}`;
      continue;
    }
    if (alone && /^older posts\b/i.test(title)) {
      month = null;
      continue;
    }
    // The row of download tools at the top of the sheet.
    if (/^insta downloader\b/i.test(title)) continue;

    const name = title.slice(0, MAX_TITLE) || "Untitled video";
    const where = title === "" && typedLink !== "" ? `${name} (${typedLink.slice(0, 80)})` : name;
    const link = webLink(typedLink);
    if (typedLink !== "" && link === null) warnings.push(`${where}: the link isn't a web address, so it was left out.`);
    const typedStatus = cell("status").toLowerCase().replace(/\.$/, "");
    const status = SHEET_STATUSES[typedStatus];
    if (status === undefined) warnings.push(`${where}: the status "${cell("status")}" isn't one of the stages, so it is set to Not started.`);
    const postedOn = sheetDate(cell("posted"));
    if (cell("posted") !== "" && postedOn === null) warnings.push(`${where}: the date "${cell("posted")}" couldn't be read, so it was left out.`);
    else if (postedOn !== null && status !== "posted") warnings.push(`${where}: it has a date posted but isn't marked posted, so the date was left out.`);
    videos.push({
      title: name,
      link,
      status: status ?? "not-started",
      month,
      postedOn: status === "posted" ? postedOn : null,
      due: null,
      assignedTo: null,
      styles: splitList(cell("style")),
      people: splitList(cell("people")).map(personName),
      platforms: splitList(splitList(cell("platforms")).map((platform) => SHEET_PLATFORMS[platform.toLowerCase()] ?? platform).join(",")),
      caption: longText("caption"),
      onScreen: longText("onScreen"),
    });
  }
  return { videos, warnings };
}

/** The videos not already there. The same link is the same video; without a link, the same name is. */
export function onlyNew<T extends Pick<VideoDetails, "title" | "link">>(videos: T[], known: Array<Pick<VideoDetails, "title" | "link">>): T[] {
  const keyOf = (video: Pick<VideoDetails, "title" | "link">) => video.link ?? video.title.toLowerCase();
  const seen = new Set(known.map(keyOf));
  return videos.filter((video) => {
    const key = keyOf(video);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
