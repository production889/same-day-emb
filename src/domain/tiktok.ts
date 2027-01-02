/** Reading TikTok's answers about the shop's own account. Pure rules: no requests, no secrets. */

import { businessToday } from "./pricing";

/** What the owner agrees to on TikTok: the account's name, its totals, and its public videos. All read only. */
export const TIKTOK_SCOPES = { name: "user.info.basic", totals: "user.info.stats", videos: "video.list" } as const;

/** How many of the newest videos are shown. */
export const TIKTOK_VIDEOS = 5;

/** Account totals TikTok gives with `user.info.stats`, in the order they are shown. Each is the count right now. */
export const TIKTOK_TOTALS = [
  { name: "follower_count", label: "Followers" },
  { name: "likes_count", label: "Likes on all videos" },
  { name: "video_count", label: "Public videos" },
  { name: "following_count", label: "Following" },
] as const;

/** Counts TikTok gives for each video with `video.list`. Each is for the video's whole life so far. */
export const TIKTOK_VIDEO_COUNTS = [
  { name: "view_count", label: "Views" },
  { name: "like_count", label: "Likes" },
  { name: "comment_count", label: "Comments" },
  { name: "share_count", label: "Shares" },
] as const;

/** These answers have no dates, so the page must never say they cover a week or a month. */
export const TIKTOK_PERIOD = "These are running totals, not figures for a period. TikTok doesn't give this connection a 28-day view.";

type Counts<Name extends string> = Record<Name, number | null>;
export type TikTokTotals = Counts<(typeof TIKTOK_TOTALS)[number]["name"]>;

export interface TikTokVideo {
  id: string;
  title: string;
  /** The day it was posted, in the shop's time zone. */
  postedOn: string | null;
  link: string | null;
  /** Null means TikTok gave no figure, which is not the same as zero. */
  counts: Counts<(typeof TIKTOK_VIDEO_COUNTS)[number]["name"]>;
}

/** Null for a part TikTok hasn't allowed. */
export interface TikTokSummary {
  name: string | null;
  totals: TikTokTotals | null;
  videos: TikTokVideo[] | null;
}

export type TikTokProblem = "not-connected" | "approval" | "expired" | "app" | "busy" | "unavailable";

export const TIKTOK_PROBLEMS: Record<TikTokProblem, string> = {
  "not-connected": "TikTok isn't connected yet. Only the owner can connect it, and TikTok has to approve the shop's app first unless it's being tried in TikTok's sandbox.",
  approval: "TikTok needs to approve this. The connection works, but it isn't allowed to read these numbers. The app needs TikTok's approval for them, and then the owner has to connect again.",
  expired: "TikTok's connection has expired or was turned off. The owner needs to connect it again.",
  app: "TikTok doesn't accept the app's details. The owner needs to check the app's key and secret.",
  busy: "TikTok is limiting requests right now. Try again in a while.",
  unavailable: "TikTok's numbers couldn't be loaded. Try again in a few minutes.",
};

/** What each permission is for, in the order the connection page lists them. */
export const TIKTOK_PERMISSIONS = [
  { scope: TIKTOK_SCOPES.name, label: "The account's name" },
  { scope: TIKTOK_SCOPES.totals, label: "Followers, likes and the other totals" },
  { scope: TIKTOK_SCOPES.videos, label: "Public videos and their counts" },
] as const;

/** How connecting or disconnecting went. In the page's address, so each has to be safe for anyone to send. */
export const TIKTOK_NOTICES = {
  connected: { good: true, text: "TikTok is connected." },
  cancelled: { good: false, text: "Nothing was connected, because it wasn't agreed to on TikTok." },
  mismatch: { good: false, text: "Nothing was connected. This sign-in wasn't started here, or took longer than 10 minutes. Start again." },
  refused: { good: false, text: "Nothing was connected. TikTok refused the sign-in. Check the app's permissions, return address, key and secret, then start again." },
  failed: { good: false, text: "Nothing was connected, because something went wrong. Start again in a few minutes." },
  disconnected: { good: true, text: "TikTok is disconnected." },
  "already-disconnected": { good: false, text: "There was nothing left to disconnect here. If TikTok didn't confirm an earlier disconnect, also remove the app in the TikTok account's settings." },
  "still-connected": { good: false, text: "TikTok wasn't disconnected, because its saved sign-in couldn't be reached. Try again in a minute." },
  "disconnected-here": { good: false, text: "TikTok is disconnected here, but TikTok didn't confirm it. Also remove the app in the TikTok account's settings." },
} as const;
export type TikTokNotice = keyof typeof TIKTOK_NOTICES;

/** What the page says, going by what is true now: another tab may have connected or disconnected since. */
export function tiktokNotice(name: string | undefined, connected: boolean): { good: boolean; text: string } | null {
  if (name === undefined || !Object.hasOwn(TIKTOK_NOTICES, name)) return null;
  const notice = name as TikTokNotice;
  if (connected) {
    if (notice === "disconnected" || notice === "already-disconnected") return null;
    if (notice === "disconnected-here") return { good: false, text: "TikTok didn't confirm ending the earlier connection. If that was a different account, also remove the app in its TikTok settings." };
  } else {
    if (notice === "connected") return null;
    if (notice === "still-connected") return TIKTOK_NOTICES["already-disconnected"];
  }
  return TIKTOK_NOTICES[notice];
}

/** What came back from TikTok's sign-in page. Only used after checking that the sign-in was started here. */
export function readReturn(params: URLSearchParams): { code: string } | { notice: TikTokNotice } {
  const error = params.get("error");
  if (error !== null) return { notice: error === "access_denied" ? "cancelled" : "refused" };
  const code = params.get("code");
  return code !== null && code !== "" && code.length <= 2000 ? { code } : { notice: "refused" };
}

const record = (value: unknown): Record<string, unknown> | null => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null);
const count = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null);
const text = (value: unknown): string | null => (typeof value === "string" && value.trim() !== "" ? value.trim() : null);

function readCounts<Name extends string>(from: Record<string, unknown>, names: readonly { name: Name }[]): Counts<Name> {
  return Object.fromEntries(names.map(({ name }) => [name, count(from[name])])) as Counts<Name>;
}

/** The account's name and totals. Null when the answer has no account in it. */
export function readUser(body: unknown): { name: string | null; totals: TikTokTotals } | null {
  const user = record(record(record(body)?.data)?.user);
  return user === null ? null : { name: text(user.display_name), totals: readCounts(user, TIKTOK_TOTALS) };
}

/** Only a link to TikTok itself is kept. */
function tiktokLink(value: unknown): string | null {
  if (typeof value !== "string" || !URL.canParse(value)) return null;
  const url = new URL(value);
  return url.protocol === "https:" && (url.hostname === "tiktok.com" || url.hostname.endsWith(".tiktok.com")) ? url.href : null;
}

/** TikTok counts seconds. Anything that isn't a date gives none. */
function postedOn(value: unknown): string | null {
  const seconds = count(value);
  return seconds === null || seconds === 0 || seconds > 8.64e12 ? null : businessToday(new Date(seconds * 1000));
}

/** The videos, in the order TikTok lists them. Null when it isn't a list, or has videos but none can be read. */
export function readVideos(body: unknown): TikTokVideo[] | null {
  const videos = record(record(body)?.data)?.videos;
  if (!Array.isArray(videos)) return null;
  const readable = videos.flatMap((item) => {
    const video = record(item);
    const id = text(video?.id);
    if (video === null || id === null) return [];
    return [{ id, title: text(video.title) ?? text(video.video_description) ?? "Untitled video", postedOn: postedOn(video.create_time), link: tiktokLink(video.share_url), counts: readCounts(video, TIKTOK_VIDEO_COUNTS) }];
  });
  return readable.length === 0 && videos.length > 0 ? null : readable;
}

/** TikTok's error name, such as `access_token_invalid`. Null when the answer carries none. `ok` means no error. */
export function errorCode(body: unknown): string | null {
  const error = record(body)?.error;
  const code = typeof error === "string" ? error : record(error)?.code;
  // Only a plain name is kept, so nothing else TikTok sends can reach a log.
  return typeof code === "string" && /^[a-z_]{1,60}$/.test(code) ? code : null;
}

/** What a refused request for numbers means for the person looking at the page. */
export function problemFor(status: number, code: string | null): TikTokProblem {
  if (code === "access_token_invalid") return "expired";
  if (code === "scope_not_authorized" || code === "scope_permission_missed") return "approval";
  if (code === "rate_limit_exceeded" || status === 429) return "busy";
  return "unavailable";
}

/** What a refused sign-in means. */
export function signInProblemFor(status: number, code: string | null): TikTokProblem {
  if (code === "invalid_grant") return "expired";
  if (code === "invalid_client" || code === "unauthorized_client") return "app";
  if (code === "rate_limit_exceeded" || status === 429) return "busy";
  return "unavailable";
}

export interface TikTokTokens {
  access: string;
  /** Null when TikTok sent none, so the one just used still stands. */
  refresh: string | null;
  /** How long the access token lasts. 0 when TikTok didn't say, so it is replaced before the next use. */
  seconds: number;
  scopes: string[];
}

/** A successful sign-in. Null when it isn't one. */
export function readTokens(body: unknown): TikTokTokens | null {
  const found = record(body);
  const access = text(found?.access_token);
  if (found === null || access === null) return null;
  // The tokens are kept even without a lifetime: the refresh token before these may already have stopped working.
  const seconds = Math.min(count(found.expires_in) ?? 0, 365 * 86_400);
  return { access, refresh: text(found.refresh_token), seconds, scopes: (text(found.scope) ?? "").split(",").map((scope) => scope.trim()).filter(Boolean) };
}
