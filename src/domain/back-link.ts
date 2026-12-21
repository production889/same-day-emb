/**
 * Where a back office form returns to after it saves. Only a page of the back office on this site:
 * never another site, never a protocol-relative address.
 */
const BACK = /^\/admin(?:\/[\w-]+)*\/?(?:\?[\w=&%.-]*)?(?:#[\w-]+)?$/;

export function safeBackLink(value: unknown, fallback: string): string {
  return typeof value === "string" && value.length <= 300 && BACK.test(value) ? value : fallback;
}

/** Adds or replaces one query value, keeping any #anchor at the end. */
export function withParam(path: string, key: string, value: string): string {
  const [beforeHash, hash] = path.split("#", 2) as [string, string | undefined];
  const [base, query = ""] = beforeHash.split("?", 2) as [string, string | undefined];
  const params = new URLSearchParams(query);
  params.set(key, value);
  return `${base}?${params.toString()}${hash ? `#${hash}` : ""}`;
}
