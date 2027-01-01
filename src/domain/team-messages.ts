/** Messages between people on the team, inside the back office. Never sent to a customer or shown to the AI. */

export type ThreadKind = "shop" | "direct" | "group";

export const SHOP_THREAD_NAME = "Whole shop";
export const MAX_MESSAGE = 2000;
export const MAX_GROUP_NAME = 60;

/** One one-on-one conversation per pair of people, whoever starts it: "a|b" in a fixed order. */
export function directKey(a: string, b: string): string {
  return [a, b].sort().join("|");
}

/** What a conversation is called in the list and above it. */
export function threadTitle(thread: { kind: ThreadKind; name: string | null; others: string[] }): string {
  if (thread.kind === "shop") return SHOP_THREAD_NAME;
  if (thread.name) return thread.name;
  if (thread.others.length === 0) return "Just you";
  if (thread.others.length <= 3) return thread.others.join(", ");
  return `${thread.others.slice(0, 3).join(", ")} and ${thread.others.length - 3} more`;
}

/** What someone typed, tidied. Empty when there's nothing to send. */
export function cleanMessage(typed: string): string {
  return typed.replace(/\r/g, "").trim().slice(0, MAX_MESSAGE);
}

export function cleanGroupName(typed: string): string | null {
  const name = typed.replace(/\s+/g, " ").trim().slice(0, MAX_GROUP_NAME);
  return name === "" ? null : name;
}

/** A thread id from the address bar, or null. */
export function threadId(value: string | undefined | null): string | null {
  return value && /^\d{1,15}$/.test(value) ? value : null;
}

/** "Messages" with the unread count in front of the page's own title, so it shows on the browser tab. */
export function titleWithCount(title: string, unread: number): string {
  const plain = title.replace(/^\(\d+\) /, "");
  return unread > 0 ? `(${unread}) ${plain}` : plain;
}
