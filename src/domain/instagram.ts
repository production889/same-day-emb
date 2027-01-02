/** Reading Instagram's answers about the shop's own account. Pure rules: no requests, no secrets. */

/** Days the totals are asked for. Instagram's answer doesn't say which days it covered, so this is never shown as a fact. */
export const INSTAGRAM_DAYS = 28;

/** What the page may say about the period: what was asked for, not what came back. */
export const INSTAGRAM_PERIOD = {
  short: `${INSTAGRAM_DAYS} days requested`,
  note: `These totals were requested for the last ${INSTAGRAM_DAYS} days. Instagram doesn't confirm which days it counted, so they may cover less.`,
};

/** Account totals Meta lists with `period=day` and `metric_type=total_value`, in the order they are shown. */
export const INSTAGRAM_METRICS = [
  { name: "reach", label: "Accounts reached" },
  { name: "views", label: "Views" },
  { name: "accounts_engaged", label: "Accounts engaged" },
  { name: "total_interactions", label: "Interactions" },
  { name: "profile_links_taps", label: "Contact button taps" },
] as const;

export type InstagramMetric = (typeof INSTAGRAM_METRICS)[number]["name"];

export interface InstagramProfile {
  id: string;
  username: string;
  followers: number | null;
}

export interface InstagramSummary {
  username: string;
  followers: number | null;
  /** Null means Instagram gave no figure, which is not the same as zero. */
  totals: Record<InstagramMetric, number | null>;
}

export type InstagramProblem = "not-connected" | "expired" | "no-permission" | "no-account" | "busy" | "unavailable";

export const INSTAGRAM_PROBLEMS: Record<InstagramProblem, string> = {
  "not-connected": "Instagram isn't connected yet. The owner can connect it with an access token from Meta.",
  expired: "Instagram's access token has expired or was turned off. The owner needs to make a new one in Meta.",
  "no-permission": "Instagram is connected, but without permission to read these numbers. The owner needs to make a new access token that allows it.",
  "no-account": "Instagram is connected, but it isn't clear which account to show. The owner needs to add the account's ID.",
  busy: "Instagram is limiting requests right now. Try again in a while.",
  unavailable: "Instagram's numbers couldn't be loaded. Try again in a few minutes.",
};

const record = (value: unknown): Record<string, unknown> | null => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null);
const count = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null);

/** True for an Instagram account id: digits only, so it can't change the address it is put in. */
export function isAccountId(value: unknown): value is string {
  // Ids are longer than a JavaScript number can hold exactly, so only text is trusted.
  return typeof value === "string" && /^\d{1,30}$/.test(value);
}

/** One account. Null when it isn't one. */
export function readProfile(body: unknown): InstagramProfile | null {
  const found = record(body);
  if (found === null || !isAccountId(found.id)) return null;
  if (typeof found.username !== "string" || found.username === "") return null;
  return { id: found.id, username: found.username, followers: count(found.followers_count) };
}

/** The accounts in a list of them, null for one that can't be read. Null for the whole answer when it isn't a list. */
export function readProfiles(body: unknown): (InstagramProfile | null)[] | null {
  const data = record(body)?.data;
  return Array.isArray(data) ? data.map(readProfile) : null;
}

/** Each total from an insights answer. Null for the whole answer when it isn't one. */
export function readTotals(body: unknown): InstagramSummary["totals"] | null {
  const data = record(body)?.data;
  if (!Array.isArray(data)) return null;
  const totals: InstagramSummary["totals"] = { reach: null, views: null, accounts_engaged: null, total_interactions: null, profile_links_taps: null };
  for (const { name } of INSTAGRAM_METRICS) {
    const row = data.map(record).find((item) => item?.name === name);
    totals[name] = count(record(row?.total_value)?.value);
  }
  return totals;
}

/** Meta's error number, when the answer carries one. */
export function errorCode(body: unknown): number | null {
  const code = record(record(body)?.error)?.code;
  return typeof code === "number" ? code : null;
}

/** What a refused request means for the person looking at the page. */
export function problemFor(status: number, code: number | null): InstagramProblem {
  if (code === 190) return "expired";
  if (code === 10 || (code !== null && code >= 200 && code <= 299)) return "no-permission";
  if (code === 4 || code === 17 || code === 32 || code === 613 || code === 80002 || status === 429) return "busy";
  if (code === null && status === 401) return "expired";
  if (code === null && status === 403) return "no-permission";
  return "unavailable";
}
